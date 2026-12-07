import { computeConnectorGeometry } from "./air-renderer.ts";
import type { Board, ClusterMeta, Connector, InkStroke, Note } from "./types.ts";

export const DEFAULT_NOTE_HEIGHT = 136;

export function getNoteHeight(
  noteId: string,
  measuredHeights?: ReadonlyMap<string, number>,
  fallback = DEFAULT_NOTE_HEIGHT,
): number {
  return measuredHeights?.get(noteId) ?? fallback;
}

export interface CollapsedStackLayout {
  clusterGroups: Map<string, Note[]>;
  collapsedLeadByNoteId: Map<string, string>;
  stackLeadCounts: Map<string, number>;
  hiddenNoteIds: Set<string>;
}

/** Shared collapsed-stack lead computation used by live board rendering and PNG export. */
export function computeCollapsedStacks(
  notes: readonly Note[],
  clusters: Readonly<Record<string, ClusterMeta>>,
): CollapsedStackLayout {
  const clusterGroups = new Map<string, Note[]>();
  for (const n of notes) {
    if (!n.clusterId) continue;
    const list = clusterGroups.get(n.clusterId) ?? [];
    list.push(n);
    clusterGroups.set(n.clusterId, list);
  }

  const collapsedLeadByNoteId = new Map<string, string>();
  const stackLeadCounts = new Map<string, number>();
  const hiddenNoteIds = new Set<string>();

  for (const [cid, members] of clusterGroups) {
    if (members.length < 2 || !clusters[cid]?.collapsed) continue;
    let lead = members[0];
    for (const m of members) if (m.zOrder > lead.zOrder) lead = m;
    stackLeadCounts.set(lead.id, members.length);
    for (const m of members) {
      collapsedLeadByNoteId.set(m.id, lead.id);
      if (m.id !== lead.id) hiddenNoteIds.add(m.id);
    }
  }

  return { clusterGroups, collapsedLeadByNoteId, stackLeadCounts, hiddenNoteIds };
}

export interface ClusterViewItem {
  id: string;
  label: string;
  count: number;
  collapsed: boolean;
  x: number;
  y: number;
}

export interface VisibleConnectorItem {
  connector: Connector;
  midX: number;
  midY: number;
}

export function computeBoardView(
  board: Pick<Board, "notes" | "clusters" | "connectors">,
  measuredHeights?: ReadonlyMap<string, number>,
) {
  const notesById = new Map(board.notes.map((n) => [n.id, n]));
  const { clusterGroups, collapsedLeadByNoteId, stackLeadCounts, hiddenNoteIds } =
    computeCollapsedStacks(board.notes, board.clusters);

  const multiNoteClusters: ClusterViewItem[] = [];
  const clusteredIds = new Set<string>();
  const notesUnderClusterLabel = new Set<string>();

  for (const [id, list] of clusterGroups) {
    if (list.length < 2) continue;
    clusteredIds.add(id);
    const collapsed = Boolean(board.clusters[id]?.collapsed);
    let lead = list[0];
    for (const n of list) if (n.zOrder > lead.zOrder) lead = n;
    const minX = collapsed ? lead.x : Math.min(...list.map((n) => n.x));
    const minY = collapsed ? lead.y : Math.min(...list.map((n) => n.y));
    multiNoteClusters.push({
      id,
      label: board.clusters[id]?.label ?? "",
      count: list.length,
      collapsed,
      x: minX,
      y: minY,
    });
    if (collapsed) {
      notesUnderClusterLabel.add(lead.id);
    } else {
      for (const n of list) {
        if (n.y - minY <= 28 && n.x - minX <= 220) notesUnderClusterLabel.add(n.id);
      }
    }
  }

  const visibleConnectors: VisibleConnectorItem[] = [];
  for (const conn of board.connectors ?? []) {
    const fromId = collapsedLeadByNoteId.get(conn.fromId) ?? conn.fromId;
    const toId = collapsedLeadByNoteId.get(conn.toId) ?? conn.toId;
    if (fromId === toId) continue;
    const fromNote = notesById.get(fromId);
    const toNote = notesById.get(toId);
    if (!fromNote || !toNote) continue;
    const geom = computeConnectorGeometry(
      {
        x: fromNote.x,
        y: fromNote.y,
        w: fromNote.width,
        h: fromNote.height ?? getNoteHeight(fromNote.id, measuredHeights),
      },
      {
        x: toNote.x,
        y: toNote.y,
        w: toNote.width,
        h: toNote.height ?? getNoteHeight(toNote.id, measuredHeights),
      },
    );
    visibleConnectors.push({ connector: conn, midX: geom.midX, midY: geom.midY });
  }

  return {
    multiNoteClusters,
    clusteredIds,
    notesUnderClusterLabel,
    collapsedLeadByNoteId,
    stackLeadCounts,
    hiddenInStackIds: hiddenNoteIds,
    visibleConnectors,
  };
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Computes world bounding box spanning notes and optional ink strokes. */
export function computeContentBounds(
  notes: readonly Note[],
  strokes: readonly InkStroke[] = [],
  options?: {
    measuredHeights?: ReadonlyMap<string, number>;
    getNotePos?: (note: Note) => { x: number; y: number; w?: number; h?: number };
    noteTopPad?: number;
    strokePad?: number;
    defaultHeight?: number;
  },
): WorldBounds | null {
  if (notes.length === 0 && strokes.length === 0) return null;
  const topPad = options?.noteTopPad ?? 0;
  const strokePad = options?.strokePad ?? 0;
  const defaultH = options?.defaultHeight ?? DEFAULT_NOTE_HEIGHT;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of notes) {
    const pos = options?.getNotePos?.(n);
    const x = pos?.x ?? n.x;
    const y = pos?.y ?? n.y;
    const w = pos?.w ?? n.width;
    const h = pos?.h ?? n.height ?? getNoteHeight(n.id, options?.measuredHeights, defaultH);
    if (x < minX) minX = x;
    if (y - topPad < minY) minY = y - topPad;
    if (x + w > maxX) maxX = x + w;
    if (y + h > maxY) maxY = y + h;
  }

  for (const s of strokes) {
    for (const [px, py] of s.points) {
      if (px - strokePad < minX) minX = px - strokePad;
      if (py - strokePad < minY) minY = py - strokePad;
      if (px + strokePad > maxX) maxX = px + strokePad;
      if (py + strokePad > maxY) maxY = py + strokePad;
    }
  }

  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function perpendicularDistanceSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
}

/**
 * Simplifies freehand ink strokes with minimum-distance dedup + iterative Ramer–Douglas–Peucker
 * so saved localStorage JSON, share URLs, and Canvas redraws stay lean with imperceptible error.
 */
export function simplifyStrokePoints(
  points: ReadonlyArray<[number, number]>,
  epsilon = 1.15,
): Array<[number, number]> {
  const roundPt = ([x, y]: [number, number]): [number, number] => [
    Math.round(x * 10) / 10,
    Math.round(y * 10) / 10,
  ];
  if (points.length <= 2) return points.map(roundPt);

  const minDistSq = (epsilon * 0.65) ** 2;
  const deduped: Array<[number, number]> = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = deduped[deduped.length - 1];
    if ((points[i][0] - prev[0]) ** 2 + (points[i][1] - prev[1]) ** 2 >= minDistSq) {
      deduped.push(points[i]);
    }
  }
  deduped.push(points[points.length - 1]);
  if (deduped.length <= 2) return deduped.map(roundPt);

  const keep = new Uint8Array(deduped.length);
  keep[0] = 1;
  keep[deduped.length - 1] = 1;
  const epsSq = epsilon * epsilon;
  const stack: Array<[number, number]> = [[0, deduped.length - 1]];

  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const [ax, ay] = deduped[start];
    const [bx, by] = deduped[end];
    let maxDistSq = 0;
    let index = start;
    for (let i = start + 1; i < end; i++) {
      const dSq = perpendicularDistanceSq(deduped[i][0], deduped[i][1], ax, ay, bx, by);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        index = i;
      }
    }
    if (maxDistSq > epsSq) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }

  const out: Array<[number, number]> = [];
  for (let i = 0; i < deduped.length; i++) if (keep[i]) out.push(roundPt(deduped[i]));
  return out;
}
