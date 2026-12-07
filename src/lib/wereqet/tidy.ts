import { getNoteHeight } from "./board-geometry.ts";
import type { Note } from "./types.ts";

export type TidyMode = "grid" | "row" | "column";

export interface TidyPlacement {
  id: string;
  x: number;
  y: number;
  angle: number;
}

/**
 * Computes a clean, non-overlapping grid, row, or column layout for a set of notes
 * centered around their existing visual centroid, preserving subtle paper angles.
 */
export function computeTidyLayout(
  notes: Note[],
  measuredHeights: Map<string, number>,
  mode: TidyMode = "grid",
  gap = 14,
): TidyPlacement[] {
  if (notes.length < 2) return [];

  const dims = notes.map((n) => ({
    note: n,
    w: n.width,
    h: getNoteHeight(n.id, measuredHeights),
  }));

  // Preserve visual center of the group so sheets tidy cleanly in place
  let sumCx = 0;
  let sumCy = 0;
  for (const item of dims) {
    sumCx += item.note.x + item.w * 0.5;
    sumCy += item.note.y + item.h * 0.5;
  }
  const groupCenterX = sumCx / dims.length;
  const groupCenterY = sumCy / dims.length;

  // Sort in natural reading order to preserve user's rough spatial intent
  const sorted = [...dims].sort((a, b) => {
    if (mode === "row") return a.note.x - b.note.x || a.note.y - b.note.y;
    if (mode === "column") return a.note.y - b.note.y || a.note.x - b.note.x;
    const bandA = Math.round(a.note.y / 84);
    const bandB = Math.round(b.note.y / 84);
    return bandA - bandB || a.note.x - b.note.x;
  });

  const cols =
    mode === "row"
      ? sorted.length
      : mode === "column"
        ? 1
        : Math.min(4, Math.ceil(Math.sqrt(sorted.length)));
  const rows = Math.ceil(sorted.length / cols);

  const colWidths = new Array<number>(cols).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);

  for (let i = 0; i < sorted.length; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    colWidths[col] = Math.max(colWidths[col], sorted[i].w);
    rowHeights[row] = Math.max(rowHeights[row], sorted[i].h);
  }

  const colOffsets = new Array<number>(cols).fill(0);
  for (let c = 1; c < cols; c++) {
    colOffsets[c] = colOffsets[c - 1] + colWidths[c - 1] + gap;
  }
  const rowOffsets = new Array<number>(rows).fill(0);
  for (let r = 1; r < rows; r++) {
    rowOffsets[r] = rowOffsets[r - 1] + rowHeights[r - 1] + gap;
  }

  const totalW = colOffsets[cols - 1] + colWidths[cols - 1];
  const totalH = rowOffsets[rows - 1] + rowHeights[rows - 1];
  const originX = groupCenterX - totalW * 0.5;
  const originY = groupCenterY - totalH * 0.5;

  return sorted.map((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      id: item.note.id,
      x: Math.round(originX + colOffsets[col]),
      y: Math.round(originY + rowOffsets[row]),
      angle: Number((((i % 3) - 1) * 0.45).toFixed(2)),
    };
  });
}
