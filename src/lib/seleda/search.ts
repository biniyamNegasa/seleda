import { noteHasPeleDiagram } from "./pele.ts";
import { PAPER_TONE_MAP, type Board, type Note, type PaperTone } from "./types.ts";

export interface ParsedSearchQuery {
  raw: string;
  terms: string[];
  isTodo: boolean;
  isDone: boolean;
  isDiagram: boolean;
  isPinned: boolean;
  isImage: boolean;
  tones: Set<PaperTone>;
  isEmpty: boolean;
}

export interface SearchNoteMatch {
  boardId: string;
  boardName: string;
  isCurrentBoard: boolean;
  note: Note;
  clusterLabel: string;
  toneLabel: string;
}

const UNCHECKED_RE = /^\s*-\s*\[\s\]/m;
const CHECKED_RE = /^\s*-\s*\[[xX]\]/m;

export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const tokens = raw.trim().split(/\s+/).filter(Boolean);
  const terms: string[] = [];
  const tones = new Set<PaperTone>();
  let isTodo = false;
  let isDone = false;
  let isDiagram = false;
  let isPinned = false;
  let isImage = false;

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (lower === "is:todo") {
      isTodo = true;
    } else if (lower === "is:done") {
      isDone = true;
    } else if (lower === "is:diagram") {
      isDiagram = true;
    } else if (lower === "is:pinned") {
      isPinned = true;
    } else if (lower === "is:image") {
      isImage = true;
    } else if (lower.startsWith("tone:")) {
      const candidate = lower.slice(5) as PaperTone;
      if (Object.prototype.hasOwnProperty.call(PAPER_TONE_MAP, candidate)) {
        tones.add(candidate);
      }
    } else {
      terms.push(lower);
    }
  }

  const isEmpty =
    terms.length === 0 &&
    tones.size === 0 &&
    !isTodo &&
    !isDone &&
    !isDiagram &&
    !isPinned &&
    !isImage;

  return { raw: raw.trim(), terms, isTodo, isDone, isDiagram, isPinned, isImage, tones, isEmpty };
}

export function toggleQueryToken(raw: string, token: string): string {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  const lowerTarget = token.toLowerCase();
  const exists = parts.some((p) => p.toLowerCase() === lowerTarget);
  const next = exists
    ? parts.filter((p) => p.toLowerCase() !== lowerTarget)
    : [...parts, token];
  return next.join(" ");
}

export function noteMatchesQuery(
  note: Note,
  board: Board,
  parsed: ParsedSearchQuery,
  includeBoardName = false,
): boolean {
  if (parsed.isEmpty) return true;
  if (parsed.isTodo && !UNCHECKED_RE.test(note.text)) return false;
  if (parsed.isDone && !CHECKED_RE.test(note.text)) return false;
  if (parsed.isDiagram && !noteHasPeleDiagram(note.text)) return false;
  if (parsed.isPinned && !note.pinned) return false;
  if (parsed.isImage && !note.image) return false;
  if (parsed.tones.size > 0 && !parsed.tones.has(note.tone)) return false;

  if (parsed.terms.length === 0) return true;

  const clusterLabel = note.clusterId ? (board.clusters[note.clusterId]?.label?.trim() ?? "") : "";
  const toneLabel = PAPER_TONE_MAP[note.tone]?.label ?? note.tone;
  const haystack = [
    note.text,
    note.image?.alt ?? "",
    clusterLabel,
    toneLabel,
    includeBoardName ? board.name : "",
  ]
    .join("\n")
    .toLowerCase();

  return parsed.terms.every((term) => haystack.includes(term));
}

export function searchAcrossBoards(
  boards: Board[],
  activeBoardId: string,
  rawQuery: string,
): SearchNoteMatch[] {
  const parsed = parseSearchQuery(rawQuery);
  const orderedBoards = [...boards].sort((a, b) => {
    if (a.id === activeBoardId) return -1;
    if (b.id === activeBoardId) return 1;
    return b.updatedAt - a.updatedAt;
  });

  const results: SearchNoteMatch[] = [];
  for (const board of orderedBoards) {
    const isCurrentBoard = board.id === activeBoardId;
    for (const note of board.notes) {
      if (!noteMatchesQuery(note, board, parsed, !isCurrentBoard)) continue;
      results.push({
        boardId: board.id,
        boardName: board.name,
        isCurrentBoard,
        note,
        clusterLabel: note.clusterId ? (board.clusters[note.clusterId]?.label?.trim() ?? "") : "",
        toneLabel: PAPER_TONE_MAP[note.tone]?.label ?? note.tone,
      });
    }
  }
  return results;
}

export function getSpotlightMatchingNoteIds(board: Board, rawQuery: string): Set<string> | null {
  const parsed = parseSearchQuery(rawQuery);
  if (parsed.isEmpty) return null;
  const matched = new Set<string>();
  for (const note of board.notes) {
    if (noteMatchesQuery(note, board, parsed, false)) {
      matched.add(note.id);
    }
  }
  return matched;
}
