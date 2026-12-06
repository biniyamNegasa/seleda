import { detectType, render as peleRender, type DiagramType } from "pele";

export type NoteSegment =
  | { kind: "text"; text: string; startLine: number }
  | { kind: "diagram"; code: string; key: string };

export type PeleRenderOutput =
  | { ok: true; svg: string; width: number; height: number; type: DiagramType }
  | { ok: false; error: string };

const FENCE_OPEN_RE = /^```(?:mermaid|pele)\s*$/i;
const FENCE_CLOSE_RE = /^```\s*$/;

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
  try {
    const res = peleRender(trimmed, {
      responsive: true,
      padding: 8,
      fontSize: 13,
      fontFamily: "Geist Variable, Noto Sans Ethiopic, system-ui, sans-serif",
      fontFamilyMono: "Geist Mono Variable, ui-monospace, monospace",
      idPrefix,
      links: true,
    });
    return {
      ok: true,
      svg: res.svg,
      width: res.width,
      height: res.height,
      type: res.type,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Syntax incomplete";
    return { ok: false, error: msg.split("\n")[0].slice(0, 120) };
  }
}

/**
 * Produces a standalone SVG with resolved inline CSS variables so offscreen Canvas 2D
 * PNG snapshot export renders Pele diagrams with exact warm paper & espresso ink colors.
 */
export function renderPeleDiagramForCanvas(
  code: string,
  paperFill: string,
  isNight: boolean,
): { svg: string; width: number; height: number } | null {
  const res = renderPeleDiagram(code, "pele_exp");
  if (!res.ok) return null;

  const accent = isNight ? "#c46c44" : "#b85a3a";
  const styleBlock = `<style>
    svg {
      --pele-bg: ${paperFill};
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

  // Inject explicit width/height and inline theme variables right after opening <svg ...>
  const withDims = res.svg
    .replace(/<svg\b([^>]*)>/, `<svg$1 width="${Math.ceil(res.width)}" height="${Math.ceil(res.height)}">${styleBlock}`);

  return { svg: withDims, width: res.width, height: res.height };
}
