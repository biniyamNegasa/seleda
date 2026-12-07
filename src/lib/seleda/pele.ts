import type { DiagramType } from "pele";

type PeleModule = typeof import("pele");

export type NoteSegment =
  | { kind: "text"; text: string; startLine: number }
  | { kind: "diagram"; code: string; key: string };

export type PeleRenderOutput =
  | { ok: true; svg: string; width: number; height: number; type: DiagramType }
  | { ok: false; error: string; pending?: boolean };

const FENCE_OPEN_RE = /^```(?:mermaid|pele)\s*$/i;
const FENCE_CLOSE_RE = /^```\s*$/;

export const MAX_PELE_DIAGRAM_CHARS = 6000;
export const MAX_PELE_DIAGRAM_LINES = 120;
const RENDER_CACHE_MAX = 120;

const renderCache = new Map<string, PeleRenderOutput>();

let loadedPele: PeleModule | null = null;
let peleLoadPromise: Promise<PeleModule> | null = null;

/** Lazily loads the `pele` diagram compiler chunk once and caches it for synchronous renders. */
export function preloadPele(): Promise<PeleModule> {
  if (loadedPele) return Promise.resolve(loadedPele);
  if (!peleLoadPromise) {
    peleLoadPromise = import("pele").then((mod) => {
      loadedPele = mod;
      return mod;
    });
  }
  return peleLoadPromise;
}

export function isPeleLoaded(): boolean {
  return loadedPele !== null;
}

/**
 * Lightweight zero-dependency detector matching Pele's supported Mermaid diagram headers,
 * so plain-text boards never pay to bundle or parse the full `pele` compiler upfront.
 */
const STANDALONE_DIAGRAM_PATTERNS: readonly RegExp[] = [
  /^\s*(?:flowchart-elk|flowchart|graph)\b/,
  /^\s*sequenceDiagram\b/,
  /^\s*classDiagram\b/,
  /^\s*stateDiagram(?:-v2)?\b/,
  /^\s*erDiagram\b/,
  /^\s*gantt\b/,
  /^\s*pie\b/,
  /^\s*mindmap\b/,
  /^\s*timeline\b/,
  /^\s*gitGraph\b/,
  /^\s*journey\b/,
  /^\s*quadrantChart\b/,
  /^\s*requirement(?:Diagram)?\b/,
  /^\s*(?:C4Context|C4Container|C4Component|C4Dynamic|C4Deployment)\b/,
  /^\s*(?:sankey|packet|xychart|block|ishikawa|architecture|kanban|treemap|eventmodeling|info)(?:-beta)?\b/i,
  /^\s*(?:agentflow|swimlane|treeView|radar|venn|wardley|cynefin|usecase|railroad(?:-(?:ebnf|abnf|peg))?)-beta\b/i,
];

function stripLeadingCommentsAndFrontmatter(text: string): string {
  let s = text.trimStart();
  if (s.startsWith("---")) {
    const end = s.indexOf("\n---", 3);
    if (end !== -1) s = s.slice(end + 4).trimStart();
  }
  while (s.startsWith("%%")) {
    const nl = s.indexOf("\n");
    s = nl === -1 ? "" : s.slice(nl + 1).trimStart();
  }
  return s;
}

function looksLikeStandaloneDiagram(text: string): boolean {
  const cleaned = stripLeadingCommentsAndFrontmatter(text);
  if (!cleaned) return false;
  if (loadedPele) {
    try {
      return loadedPele.detectType(text) !== null;
    } catch {
      return false;
    }
  }
  return STANDALONE_DIAGRAM_PATTERNS.some((re) => re.test(cleaned));
}

function sanitizeIdPrefix(prefix: string): string {
  const clean = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  return clean || "pele";
}

const DISALLOWED_SVG_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "form",
  "input",
  "textarea",
  "button",
  "audio",
  "video",
  "a",
  "use",
  "image",
  "animate",
  "animatemotion",
  "animatetransform",
  "set",
  "handler",
]);

/**
 * Defense-in-depth SVG sanitizer for untrusted `#b=` share URLs and imported JSON boards.
 * Strips dangerous elements (`<script>`, `<foreignObject>`, `<a>`, `<use>`, `<image>`,
 * SMIL `<animate>`/`<set>`, etc.), all `on*` event attributes, external/script URLs, and
 * unsafe CSS expressions while preserving safe static Pele vector markup.
 */
export function sanitizePeleSvg(rawSvg: string): string {
  if (!rawSvg || !rawSvg.trimStart().startsWith("<svg")) return "";

  let out = rawSvg
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  for (const tag of DISALLOWED_SVG_TAGS) {
    if (tag === "a") {
      out = out.replace(/<a\b[^>]*>/gi, "").replace(/<\/a>/gi, "");
      continue;
    }
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi");
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    out = out.replace(pairRe, "").replace(selfRe, "");
  }

  out = out.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)(\s[^>]*?)?(\s*\/?)>/g, (_full, tagName, attrs, close) => {
    const lowerTag = String(tagName).toLowerCase();
    if (DISALLOWED_SVG_TAGS.has(lowerTag)) return "";
    if (!attrs) return `<${tagName}${close}>`;

    const safeAttrs: string[] = [];
    const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(attrs)) !== null) {
      const name = m[1];
      const lowerName = name.toLowerCase();
      const rawVal = m[2] ?? m[3] ?? m[4] ?? "";

      if (
        lowerName.startsWith("on") ||
        lowerName === "href" ||
        lowerName === "xlink:href" ||
        lowerName === "src" ||
        lowerName === "formaction" ||
        lowerName === "xmlns:xlink"
      ) {
        continue;
      }

      const normalized = rawVal.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
      if (
        normalized.includes("javascript:") ||
        normalized.includes("vbscript:") ||
        normalized.includes("data:") ||
        normalized.includes("expression(") ||
        normalized.includes("@import") ||
        /url\s*\(\s*['"]?\s*(?:https?:|\/\/|data:|javascript:)/i.test(rawVal)
      ) {
        continue;
      }

      safeAttrs.push(`${name}="${rawVal.replace(/"/g, "&quot;")}"`);
    }

    return `<${tagName}${safeAttrs.length > 0 ? ` ${safeAttrs.join(" ")}` : ""}${close}>`;
  });

  return out;
}

/**
 * Parses a note's plain text into prose/checklist segments and Pele diagram blocks.
 * Supports both fenced ```mermaid / ```pele blocks (even unclosed while live-typing)
 * and standalone notes whose text starts with a valid Mermaid/Pele diagram declaration.
 */
export function parseNoteSegments(text: string): NoteSegment[] {
  if (!text.trim()) return [{ kind: "text", text, startLine: 0 }];

  const lines = text.split("\n");
  const segments: NoteSegment[] = [];
  let textBuf: string[] = [];
  let textStartLine = 0;
  let inFence = false;
  let fenceBuf: string[] = [];
  let diagramCount = 0;

  const flushText = () => {
    if (textBuf.length > 0) {
      segments.push({ kind: "text", text: textBuf.join("\n"), startLine: textStartLine });
      textBuf = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inFence && FENCE_OPEN_RE.test(line.trim())) {
      flushText();
      inFence = true;
      fenceBuf = [];
      continue;
    }

    if (inFence && FENCE_CLOSE_RE.test(line.trim())) {
      const code = fenceBuf.join("\n").trim();
      if (code) segments.push({ kind: "diagram", code, key: `d${diagramCount++}` });
      inFence = false;
      fenceBuf = [];
      textStartLine = i + 1;
      continue;
    }

    if (inFence) {
      fenceBuf.push(line);
    } else {
      if (textBuf.length === 0) textStartLine = i;
      textBuf.push(line);
    }
  }

  if (inFence) {
    const code = fenceBuf.join("\n").trim();
    if (code) segments.push({ kind: "diagram", code, key: `d${diagramCount++}` });
  } else {
    flushText();
  }

  if (diagramCount === 0) {
    const trimmed = text.trim();
    if (looksLikeStandaloneDiagram(trimmed)) {
      return [{ kind: "diagram", code: trimmed, key: "d0" }];
    }
  }

  return segments;
}

export function noteHasPeleDiagram(text: string): boolean {
  return parseNoteSegments(text).some((s) => s.kind === "diagram");
}

export function renderPeleDiagram(code: string, idPrefix = "pele"): PeleRenderOutput {
  const trimmed = code.trim();
  if (!trimmed) return { ok: false, error: "Empty diagram" };
  if (trimmed.length > MAX_PELE_DIAGRAM_CHARS) {
    return { ok: false, error: `Diagram exceeds ${MAX_PELE_DIAGRAM_CHARS} character safety limit` };
  }
  if (trimmed.split("\n").length > MAX_PELE_DIAGRAM_LINES) {
    return { ok: false, error: `Diagram exceeds ${MAX_PELE_DIAGRAM_LINES} line safety limit` };
  }

  const safePrefix = sanitizeIdPrefix(idPrefix);
  const cacheKey = `${safePrefix}\0${trimmed}`;
  const cached = renderCache.get(cacheKey);
  if (cached) {
    renderCache.delete(cacheKey);
    renderCache.set(cacheKey, cached);
    return cached;
  }

  if (!loadedPele) {
    return { ok: false, pending: true, error: "Loading diagram renderer…" };
  }

  let output: PeleRenderOutput;
  try {
    const res = loadedPele.render(trimmed, {
      responsive: true,
      padding: 8,
      fontSize: 13,
      fontFamily: "Geist Variable, Noto Sans Ethiopic, system-ui, sans-serif",
      fontFamilyMono: "Geist Mono Variable, ui-monospace, monospace",
      idPrefix: safePrefix,
      links: false,
    });
    const cleanSvg = sanitizePeleSvg(res.svg);
    output = cleanSvg
      ? { ok: true, svg: cleanSvg, width: res.width, height: res.height, type: res.type }
      : { ok: false, error: "Diagram produced empty SVG" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Syntax incomplete";
    output = { ok: false, error: msg.split("\n")[0].slice(0, 120) };
  }

  if (renderCache.size >= RENDER_CACHE_MAX) {
    const oldest = renderCache.keys().next().value;
    if (oldest !== undefined) renderCache.delete(oldest);
  }
  renderCache.set(cacheKey, output);
  return output;
}

export async function renderPeleDiagramAsync(
  code: string,
  idPrefix = "pele",
): Promise<PeleRenderOutput> {
  await preloadPele();
  return renderPeleDiagram(code, idPrefix);
}

/**
 * Produces a standalone XML-valid SVG with resolved inline CSS variables so offscreen
 * Canvas 2D PNG snapshot export renders Pele diagrams with exact warm paper & espresso ink colors.
 */
export function renderPeleDiagramForCanvas(
  code: string,
  paperFill: string,
  isNight: boolean,
): { svg: string; width: number; height: number } | null {
  const res = renderPeleDiagram(code, "pele_exp");
  if (!res.ok) return null;

  const safePaperFill = /^#[0-9a-fA-F]{3,8}$/.test(paperFill) ? paperFill : "#fbf7ec";
  const accent = isNight ? "#c46c44" : "#a54c2e";
  const styleBlock = `<style>
    svg {
      --pele-bg: ${safePaperFill};
      --pele-fg: #241f1a;
      --pele-muted: #5a5045;
      --pele-line: #3b3228;
      --pele-surface: rgba(255, 252, 245, 0.72);
      --pele-surface-alt: rgba(36, 31, 26, 0.06);
      --pele-border: rgba(64, 52, 38, 0.34);
      --pele-accent: ${accent};
      --pele-font: system-ui, -apple-system, sans-serif;
      --pele-radius: 5px;
      --pele-series-1: #b85a3a;
      --pele-series-2: #4f7750;
      --pele-series-3: #4b6c8c;
      --pele-series-4: #a8832c;
      --pele-series-5: #9c586d;
      --pele-series-6: #6b5b4b;
    }
  </style>`;

  const w = Math.max(1, Math.ceil(res.width));
  const h = Math.max(1, Math.ceil(res.height));
  const withDims = res.svg.replace(/<svg\b([^>]*)>/, (_full, attrs: string) => {
    const stripped = attrs
      .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
      .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
    const xmlnsAttr = /\bxmlns\s*=/i.test(stripped) ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${xmlnsAttr}${stripped} width="${w}" height="${h}">${styleBlock}`;
  });

  return { svg: withDims, width: res.width, height: res.height };
}

export async function renderPeleDiagramForCanvasAsync(
  code: string,
  paperFill: string,
  isNight: boolean,
): Promise<{ svg: string; width: number; height: number } | null> {
  await preloadPele();
  return renderPeleDiagramForCanvas(code, paperFill, isNight);
}
