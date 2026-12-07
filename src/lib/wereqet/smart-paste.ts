import { NOTE_TEXT_MAX_LENGTH } from "./types.ts";

export const MAX_SMART_PASTE_ITEMS = 24;

export type SmartPasteKind = "headings" | "list" | "paragraphs";

export interface SmartPasteResult {
  kind: SmartPasteKind;
  items: string[];
}

const HEADING_RE = /^#{1,3}\s+\S/;
const CHECKLIST_RE = /^\s*[-*•]\s+(\[[ xX]\]\s+.+)$/;
const BULLET_OR_NUMBERED_RE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;
const FENCE_RE = /^\s*```/;

function sanitizeItems(rawItems: string[]): string[] {
  return rawItems
    .map((item) => item.trim().slice(0, NOTE_TEXT_MAX_LENGTH))
    .filter((item) => item.length > 0);
}

function splitByHeadings(lines: string[]): string[] | null {
  let inFence = false;
  let headingCount = 0;
  const sections: string[][] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      current.push(line);
      continue;
    }
    if (!inFence && HEADING_RE.test(line)) {
      headingCount++;
      if (current.some((l) => l.trim().length > 0)) {
        sections.push(current);
      }
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.some((l) => l.trim().length > 0)) {
    sections.push(current);
  }

  if (headingCount < 2) return null;
  return sanitizeItems(sections.map((sec) => sec.join("\n")));
}

function splitByList(lines: string[]): string[] | null {
  let inFence = false;
  const items: string[] = [];
  let currentLines: string[] | null = null;
  let leadingProseLines = 0;

  for (const line of lines) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence;
      return null; // Don't tear apart fenced code/diagram blocks as list items
    }
    if (inFence) continue;

    const trimmed = line.trim();
    if (!trimmed) continue;

    const checklistMatch = line.match(CHECKLIST_RE);
    const bulletMatch = !checklistMatch ? line.match(BULLET_OR_NUMBERED_RE) : null;

    // Only treat top-level (indent <= 1 space) list markers as new paper sheets
    const leadingSpaces = line.length - line.trimStart().length;
    if ((checklistMatch || bulletMatch) && leadingSpaces <= 1) {
      if (currentLines) items.push(currentLines.join("\n"));
      const content = checklistMatch ? `- ${checklistMatch[1].trim()}` : bulletMatch![1].trim();
      currentLines = [content];
    } else if (currentLines && leadingSpaces >= 2) {
      // Nested continuation / sub-bullet stays on the parent sheet
      currentLines.push(trimmed);
    } else if (!currentLines && leadingProseLines < 1) {
      // Allow a single short header line above a bullet list
      leadingProseLines++;
    } else {
      return null;
    }
  }

  if (currentLines) items.push(currentLines.join("\n"));
  if (items.length < 2) return null;
  return sanitizeItems(items);
}

function splitByParagraphs(text: string): string[] | null {
  if (FENCE_RE.test(text) || text.includes("\n```")) return null;
  const blocks = sanitizeItems(text.split(/\n\s*\n+/));
  return blocks.length >= 2 ? blocks : null;
}

/**
 * Detects whether pasted plain text naturally splits into 2–24 discrete paper notes
 * (Markdown heading sections, bullet/checklist/numbered lists, or blank-line paragraphs).
 * Never splits inside fenced code/Mermaid diagram blocks.
 */
export function detectSmartPaste(rawText: string): SmartPasteResult | null {
  const normalized = rawText.replace(/\r\n?/g, "\n").trim();
  if (!normalized || !normalized.includes("\n")) return null;

  const lines = normalized.split("\n");

  const headingItems = splitByHeadings(lines);
  if (headingItems && headingItems.length >= 2 && headingItems.length <= MAX_SMART_PASTE_ITEMS) {
    return { kind: "headings", items: headingItems };
  }

  const listItems = splitByList(lines);
  if (listItems && listItems.length >= 2 && listItems.length <= MAX_SMART_PASTE_ITEMS) {
    return { kind: "list", items: listItems };
  }

  const paragraphItems = splitByParagraphs(normalized);
  if (
    paragraphItems &&
    paragraphItems.length >= 2 &&
    paragraphItems.length <= MAX_SMART_PASTE_ITEMS
  ) {
    return { kind: "paragraphs", items: paragraphItems };
  }

  return null;
}
