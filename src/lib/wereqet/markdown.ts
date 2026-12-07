export type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; label: string; href: string }
  | { kind: "bold-italic"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "strike"; text: string }
  | { kind: "highlight"; text: string };

export type MarkdownBlock =
  | { kind: "heading"; level: 1 | 2 | 3; text: string; lineIndex: number }
  | { kind: "checklist"; checked: boolean; text: string; indent: number; lineIndex: number }
  | { kind: "bullet"; text: string; indent: number; lineIndex: number }
  | { kind: "ordered"; marker: string; text: string; indent: number; lineIndex: number }
  | { kind: "quote"; text: string; lineIndex: number }
  | { kind: "hr"; lineIndex: number }
  | { kind: "code-block"; lang: string; code: string; lineIndex: number }
  | { kind: "blank"; lineIndex: number }
  | { kind: "line"; text: string; lineIndex: number };

export type MarkdownFormatAction =
  | "bold"
  | "italic"
  | "code"
  | "strike"
  | "heading"
  | "bullet"
  | "quote"
  | "checklist";

const SAFE_URL_RE = /^https?:\/\/[^\s<>()]+$/i;
const FENCE_OPEN_RE = /^\s*```([a-zA-Z0-9_-]*)\s*$/;
const FENCE_CLOSE_RE = /^\s*```\s*$/;
const HEADING_RE = /^(#{1,3})\s+(.+)$/;
const CHECKLIST_RE = /^(\s*)-\s*\[([ xX])\]\s*(.*)$/;
const BULLET_RE = /^(\s*)[-*•]\s+(.+)$/;
const ORDERED_RE = /^(\s*)(\d+)[.)]\s+(.+)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/;

// Single-pass safe inline tokenizer (no raw HTML, strict https?:// links)
const INLINE_RE =
  /(`[^`\n]+`)|(\[([^\]\n]+)\]\((https?:\/\/[^\s)<>]+)\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|(\*\*\*[^*\n]+?\*\*\*)|(\*\*[^*\n]+?\*\*)|(~~[^~\n]+?~~)|(==[^=\n]+?==)|(\*[^*\s][^*\n]*?\*|\*[^*\s]\*)|((?:^|[\s(])_[^_\s][^_\n]*?_(?=$|[\s.,;:!?)]))/g;

export function isSafeHttpUrl(url: string): boolean {
  return SAFE_URL_RE.test(url.trim());
}

export function parseInlineMarkdown(text: string): InlineToken[] {
  if (!text) return [];
  const tokens: InlineToken[] = [];
  let lastIndex = 0;

  INLINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_RE.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) {
      tokens.push({ kind: "text", text: text.slice(lastIndex, start) });
    }

    if (match[1]) {
      tokens.push({ kind: "code", text: match[1].slice(1, -1) });
    } else if (match[2] && match[3] && match[4] && isSafeHttpUrl(match[4])) {
      tokens.push({ kind: "link", label: match[3], href: match[4] });
    } else if (match[5] && isSafeHttpUrl(match[5])) {
      tokens.push({ kind: "link", label: match[5], href: match[5] });
    } else if (match[6]) {
      tokens.push({ kind: "bold-italic", text: match[6].slice(3, -3) });
    } else if (match[7]) {
      tokens.push({ kind: "bold", text: match[7].slice(2, -2) });
    } else if (match[8]) {
      tokens.push({ kind: "strike", text: match[8].slice(2, -2) });
    } else if (match[9]) {
      tokens.push({ kind: "highlight", text: match[9].slice(2, -2) });
    } else if (match[10]) {
      tokens.push({ kind: "italic", text: match[10].slice(1, -1) });
    } else if (match[11]) {
      const raw = match[11];
      const lead = raw[0] === "_" ? "" : raw[0];
      if (lead) tokens.push({ kind: "text", text: lead });
      const inner = lead ? raw.slice(2, -1) : raw.slice(1, -1);
      tokens.push({ kind: "italic", text: inner });
    } else {
      tokens.push({ kind: "text", text: match[0] });
    }

    lastIndex = INLINE_RE.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: "text", text: text.slice(lastIndex) });
  }

  return tokens;
}

export function stripInlineMarkdown(text: string): string {
  return parseInlineMarkdown(text)
    .map((t) => (t.kind === "link" ? t.label : t.text))
    .join("");
}

export function parseMarkdownBlocks(text: string, startLine = 0): MarkdownBlock[] {
  const lines = text.split("\n");
  const blocks: MarkdownBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineIndex = startLine + i;

    const fenceOpen = FENCE_OPEN_RE.exec(line);
    if (fenceOpen) {
      const lang = fenceOpen[1] || "";
      const codeLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && !FENCE_CLOSE_RE.test(lines[j])) {
        codeLines.push(lines[j]);
        j++;
      }
      blocks.push({
        kind: "code-block",
        lang,
        code: codeLines.join("\n"),
        lineIndex,
      });
      i = j < lines.length ? j : lines.length - 1;
      continue;
    }

    if (!line.trim()) {
      blocks.push({ kind: "blank", lineIndex });
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push({ kind: "hr", lineIndex });
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      blocks.push({
        kind: "heading",
        level: heading[1].length as 1 | 2 | 3,
        text: heading[2].trim(),
        lineIndex,
      });
      continue;
    }

    const check = CHECKLIST_RE.exec(line);
    if (check) {
      blocks.push({
        kind: "checklist",
        checked: check[2].toLowerCase() === "x",
        text: check[3],
        indent: Math.min(2, Math.floor(check[1].length / 2)),
        lineIndex,
      });
      continue;
    }

    const bullet = BULLET_RE.exec(line);
    if (bullet) {
      blocks.push({
        kind: "bullet",
        text: bullet[2],
        indent: Math.min(2, Math.floor(bullet[1].length / 2)),
        lineIndex,
      });
      continue;
    }

    const ordered = ORDERED_RE.exec(line);
    if (ordered) {
      blocks.push({
        kind: "ordered",
        marker: `${ordered[2]}.`,
        text: ordered[3],
        indent: Math.min(2, Math.floor(ordered[1].length / 2)),
        lineIndex,
      });
      continue;
    }

    const quote = QUOTE_RE.exec(line);
    if (quote) {
      blocks.push({
        kind: "quote",
        text: quote[1],
        lineIndex,
      });
      continue;
    }

    blocks.push({ kind: "line", text: line, lineIndex });
  }

  return blocks;
}

export function wrapSelection(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder: string,
): { value: string; selectionStart: number; selectionEnd: number } {
  const s = Math.max(0, Math.min(value.length, start));
  const e = Math.max(s, Math.min(value.length, end));
  const selected = value.slice(s, e);

  // Unwrap if already wrapped tightly around selection
  if (
    s >= before.length &&
    value.slice(s - before.length, s) === before &&
    value.slice(e, e + after.length) === after
  ) {
    const nextValue =
      value.slice(0, s - before.length) + selected + value.slice(e + after.length);
    return {
      value: nextValue,
      selectionStart: s - before.length,
      selectionEnd: e - before.length,
    };
  }

  const inner = selected || placeholder;
  const nextValue = value.slice(0, s) + before + inner + after + value.slice(e);
  return {
    value: nextValue,
    selectionStart: s + before.length,
    selectionEnd: s + before.length + inner.length,
  };
}

export function toggleLinePrefix(
  value: string,
  start: number,
  end: number,
  prefix: string,
): { value: string; selectionStart: number; selectionEnd: number } {
  const lineStart = value.lastIndexOf("\n", Math.max(0, start) - 1) + 1;
  const lineEndIdx = value.indexOf("\n", Math.max(start, end));
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const segment = value.slice(lineStart, lineEnd);
  const lines = segment.split("\n");
  const allHave = lines.every((l) => l.startsWith(prefix));
  const nextLines = lines.map((l) => (allHave ? l.slice(prefix.length) : `${prefix}${l}`));
  const replaced = nextLines.join("\n");
  const nextValue = value.slice(0, lineStart) + replaced + value.slice(lineEnd);
  const delta = replaced.length - segment.length;
  return {
    value: nextValue,
    selectionStart: Math.max(lineStart, start + (allHave ? -prefix.length : prefix.length)),
    selectionEnd: Math.max(lineStart, end + delta),
  };
}

export function applyMarkdownFormat(
  value: string,
  start: number,
  end: number,
  action: MarkdownFormatAction,
): { value: string; selectionStart: number; selectionEnd: number } {
  switch (action) {
    case "bold":
      return wrapSelection(value, start, end, "**", "**", "bold");
    case "italic":
      return wrapSelection(value, start, end, "*", "*", "italic");
    case "code":
      return wrapSelection(value, start, end, "`", "`", "code");
    case "strike":
      return wrapSelection(value, start, end, "~~", "~~", "text");
    case "heading":
      return toggleLinePrefix(value, start, end, "## ");
    case "bullet":
      return toggleLinePrefix(value, start, end, "- ");
    case "quote":
      return toggleLinePrefix(value, start, end, "> ");
    case "checklist":
      return toggleLinePrefix(value, start, end, "- [ ] ");
  }
}

export function continueMarkdownListOnEnter(
  value: string,
  caret: number,
): { value: string; caret: number } | null {
  const lineStart = value.lastIndexOf("\n", caret - 1) + 1;
  const beforeCaret = value.slice(lineStart, caret);

  const checkMatch = /^(\s*-\s*\[)[ xX](\]\s*)(.*)$/.exec(beforeCaret);
  if (checkMatch) {
    const hasContent = checkMatch[3].trim().length > 0;
    if (!hasContent) {
      return { value: value.slice(0, lineStart) + value.slice(caret), caret: lineStart };
    }
    const indent = beforeCaret.slice(0, beforeCaret.indexOf("-"));
    const insertion = `\n${indent}- [ ] `;
    return {
      value: value.slice(0, caret) + insertion + value.slice(caret),
      caret: caret + insertion.length,
    };
  }

  const bulletMatch = /^(\s*[-*]\s+)(.*)$/.exec(beforeCaret);
  if (bulletMatch) {
    const hasContent = bulletMatch[2].trim().length > 0;
    if (!hasContent) {
      return { value: value.slice(0, lineStart) + value.slice(caret), caret: lineStart };
    }
    const insertion = `\n${bulletMatch[1]}`;
    return {
      value: value.slice(0, caret) + insertion + value.slice(caret),
      caret: caret + insertion.length,
    };
  }

  const orderedMatch = /^(\s*)(\d+)([.)]\s+)(.*)$/.exec(beforeCaret);
  if (orderedMatch) {
    const hasContent = orderedMatch[4].trim().length > 0;
    if (!hasContent) {
      return { value: value.slice(0, lineStart) + value.slice(caret), caret: lineStart };
    }
    const nextNum = Number(orderedMatch[2]) + 1;
    const insertion = `\n${orderedMatch[1]}${nextNum}${orderedMatch[3]}`;
    return {
      value: value.slice(0, caret) + insertion + value.slice(caret),
      caret: caret + insertion.length,
    };
  }

  return null;
}
