import { detectType, render as peleRender, type DiagramType } from "pele";

export type NoteSegment =
  | { kind: "text"; text: string; startLine: number }
  | { kind: "diagram"; code: string; key: string };

export type PeleRenderOutput =
  | { ok: true; svg: string; width: number; height: number; type: DiagramType }
  | { ok: false; error: string };

const FENCE_OPEN_RE = /^```(?:mermaid|pele)\s*$/i;
const FENCE_CLOSE_RE = /^```\s*$/;

export const MAX_PELE_DIAGRAM_CHARS = 6000;
export const MAX_PELE_DIAGRAM_LINES = 120;
const RENDER_CACHE_MAX = 120;

const renderCache = new Map<string, PeleRenderOutput>();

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
  if (!rawSvg || !rawSvg.trimStart().startsWith("<svg")) {
    return "";
  }

  // Strip XML processing instructions, DOCTYPE, CDATA, comments
  let out = rawSvg
    .replace(/<\?[\s\S]*?\?>/g, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  // Remove any disallowed paired tags and their contents completely (except <a> where we unwrap or strip)
  for (const tag of DISALLOWED_SVG_TAGS) {
    if (tag === "a") {
      // Unwrap <a>...</a> so visible node shapes/labels remain without clickable navigation
      out = out.replace(/<a\b[^>]*>/gi, "").replace(/<\/a>/gi, "");
      continue;
    }
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi");
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    out = out.replace(pairRe, "").replace(selfRe, "");
  }

  // Sanitize attributes on remaining tags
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

      // Drop all event handlers and hyperlink/resource attributes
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

      // Drop dangerous URI schemes or CSS injection vectors in any attribute value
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

      const escapedVal = rawVal.replace(/"/g, "&quot;");
      safeAttrs.push(`${name}="${escapedVal}"`);
    }

    const joined = safeAttrs.length > 0 ? ` ${safeAttrs.join(" ")}` : "";
    return `<${tagName}${joined}${close}>`;
  });

  return out;
}

/**
 * Parses a note's plain text into prose/checklist segments and Pele diagram blocks.
 * Supports both fenced ```mermaid / ```pele blocks (even unclosed while live-typing)
 * and standalone notes whose text starts with a valid Mermaid/Pele diagram declaration.
 */
export function parseNoteSegments(text: string): NoteSegment[] {
  if (!text.trim()) {
    return [{ kind: "text", text, startLine: 0 }];
  }

  const lines = text.split("\n");
  const segments: NoteSegment[] = [];
  let textBuf: string[] = [];
  let textStartLine = 0;
  let inFence = false;
  let fenceBuf: string[] = [];
  let diagramCount = 0;

  const flushText = () => {
    if (textBuf.length > 0) {
      segments.push({
        kind: "text",
        text: textBuf.join("\n"),
        startLine: textStartLine,
      });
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
      if (code) {
        segments.push({
          kind: "diagram",
          code,
          key: `d${diagramCount++}`,
        });
      }
      inFence = false;
      fenceBuf = [];
      textStartLine = i + 1;
      continue;
    }

    if (inFence) {
      fenceBuf.push(line);
    } else {
      if (textBuf.length === 0) {
        textStartLine = i;
      }
      textBuf.push(line);
    }
  }

  // Handle unclosed fence while the user is actively typing
  if (inFence) {
    const code = fenceBuf.join("\n").trim();
    if (code) {
      segments.push({
        kind: "diagram",
        code,
        key: `d${diagramCount++}`,
      });
    }
  } else {
    flushText();
  }

  // If no fenced blocks were found, check if the entire note is raw Mermaid/Pele syntax
  if (diagramCount === 0) {
    const trimmed = text.trim();
    try {
      if (detectType(trimmed) !== null) {
        return [{ kind: "diagram", code: trimmed, key: "d0" }];
      }
    } catch {
      // Ignore detection errors
    }
  }

  return segments;
}

export function noteHasPeleDiagram(text: string): boolean {
  return parseNoteSegments(text).some((s) => s.kind === "diagram");
}

export function renderPeleDiagram(code: string, idPrefix = "pele"): PeleRenderOutput {
  const trimmed = code.trim();
  if (!trimmed) {
    return { ok: false, error: "Empty diagram" };
  }
  if (trimmed.length > MAX_PELE_DIAGRAM_CHARS) {
    return {
      ok: false,
      error: `Diagram exceeds ${MAX_PELE_DIAGRAM_CHARS} character safety limit`,
    };
  }
  if (trimmed.split("\n").length > MAX_PELE_DIAGRAM_LINES) {
    return {
      ok: false,
      error: `Diagram exceeds ${MAX_PELE_DIAGRAM_LINES} line safety limit`,
    };
  }

  const safePrefix = sanitizeIdPrefix(idPrefix);
  const cacheKey = `${safePrefix}\0${trimmed}`;
  const cached = renderCache.get(cacheKey);
  if (cached) {
    // Refresh LRU order
    renderCache.delete(cacheKey);
    renderCache.set(cacheKey, cached);
    return cached;
  }

  let output: PeleRenderOutput;
  try {
    const res = peleRender(trimmed, {
      responsive: true,
      padding: 8,
      fontSize: 13,
      fontFamily: "Geist Variable, Noto Sans Ethiopic, system-ui, sans-serif",
      fontFamilyMono: "Geist Mono Variable, ui-monospace, monospace",
      idPrefix: safePrefix,
      links: false,
    });
    const cleanSvg = sanitizePeleSvg(res.svg);
    if (!cleanSvg) {
      output = { ok: false, error: "Diagram produced empty SVG" };
    } else {
      output = {
        ok: true,
        svg: cleanSvg,
        width: res.width,
        height: res.height,
        type: res.type,
      };
    }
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

  // Replace existing width/height attributes on opening <svg ...> (avoid duplicate XML attributes!)
  const w = Math.max(1, Math.ceil(res.width));
  const h = Math.max(1, Math.ceil(res.height));
  const withDims = res.svg.replace(/<svg\b([^>]*)>/, (_full, attrs: string) => {
    const stripped = attrs
      .replace(/\s+\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
      .replace(/\s+\bheight\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
    const hasXmlns = /\bxmlns\s*=/i.test(stripped);
    const xmlnsAttr = hasXmlns ? "" : ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${xmlnsAttr}${stripped} width="${w}" height="${h}">${styleBlock}`;
  });

  return { svg: withDims, width: res.width, height: res.height };
}
