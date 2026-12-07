import {
  SEAM_GAP,
  SNAP_PREVIEW_RADIUS,
  type BodyState,
  type MagneticCandidate,
  type RectBox,
} from "./types.ts";

/** Axis-aligned bounding box intersection test with optional padding (negative shrinks). */
export function rectsIntersect(a: RectBox, b: RectBox, pad = 0): boolean {
  return (
    a.x - pad < b.x + b.w &&
    a.x + a.w + pad > b.x &&
    a.y - pad < b.y + b.h &&
    a.y + a.h + pad > b.y
  );
}

/** Checks if translating `groupIds` by `(dx, dy)` would collide with any non-excluded body. */
export function wouldGroupOverlapAny(
  bodies: Map<string, BodyState>,
  groupIds: ReadonlySet<string>,
  dx: number,
  dy: number,
  excludeIds: ReadonlySet<string>,
): boolean {
  const pad = -3;
  for (const memberId of groupIds) {
    const m = bodies.get(memberId);
    if (!m) continue;
    const shifted: RectBox = { x: m.x + dx, y: m.y + dy, w: m.w, h: m.h };
    for (const b of bodies.values()) {
      if (excludeIds.has(b.id)) continue;
      if (rectsIntersect(shifted, b, pad)) return true;
    }
  }
  return false;
}

function alignAlongAxis(aStart: number, aSize: number, bStart: number, bSize: number): number {
  if (Math.abs(aStart - bStart) <= 18) return bStart;
  if (Math.abs(aStart + aSize - (bStart + bSize)) <= 18) return bStart + bSize - aSize;
  return aStart;
}

/**
 * Finds the best overlap-bond or magnetic edge-snap candidate for `source` against all
 * other bodies. Uses an inflated AABB broad-phase pre-filter so 100+ note boards stay fast.
 */
export function findMagneticMatch(
  bodies: Map<string, BodyState>,
  source: BodyState,
  excludeIds: ReadonlySet<string>,
  groupIds: ReadonlySet<string> = excludeIds,
): MagneticCandidate | null {
  const aL = source.x;
  const aR = source.x + source.w;
  const aT = source.y;
  const aB = source.y + source.h;
  const aArea = Math.max(1, source.w * source.h);

  // Broad-phase AABB filter: collect only bodies within SNAP_PREVIEW_RADIUS
  const nearby: BodyState[] = [];
  for (const target of bodies.values()) {
    if (excludeIds.has(target.id)) continue;
    if (rectsIntersect(source, target, SNAP_PREVIEW_RADIUS)) {
      nearby.push(target);
    }
  }
  if (nearby.length === 0) return null;

  // 1. Direct overlap check: notes dropped on top of each other stick right in place
  let bestOverlap: MagneticCandidate | null = null;
  let bestOverlapArea = 0;

  for (const target of nearby) {
    const ox1 = Math.max(aL, target.x);
    const oy1 = Math.max(aT, target.y);
    const ox2 = Math.min(aR, target.x + target.w);
    const oy2 = Math.min(aB, target.y + target.h);
    const ow = ox2 - ox1;
    const oh = oy2 - oy1;

    if (ow > 14 && oh > 14) {
      const area = ow * oh;
      const minArea = Math.min(aArea, Math.max(1, target.w * target.h));
      const ratio = area / minArea;
      if (ratio >= 0.08 && area > bestOverlapArea) {
        bestOverlapArea = area;
        bestOverlap = {
          sourceId: source.id,
          targetId: target.id,
          edge: "overlap",
          gap: 0,
          strength: Math.max(0.65, Math.min(1, 0.55 + ratio)),
          snapX: source.x,
          snapY: source.y,
          ax1: ox1,
          ay1: oy1,
          ax2: ox2,
          ay2: oy2,
          bx1: ox1,
          by1: oy1,
          bx2: ox2,
          by2: oy2,
          overlapRect: { x: ox1, y: oy1, w: ow, h: oh },
        };
      }
    }
  }

  if (bestOverlap) return bestOverlap;

  // 2. Data-driven 4-direction parallel edge snap checks
  let best: MagneticCandidate | null = null;

  const tryEdge = (
    target: BodyState,
    edge: "right" | "left" | "bottom" | "top",
    gap: number,
    snapX: number,
    snapY: number,
    ax1: number,
    ay1: number,
    ax2: number,
    ay2: number,
    bx1: number,
    by1: number,
    bx2: number,
    by2: number,
  ) => {
    if (gap > SNAP_PREVIEW_RADIUS) return;
    if (best && gap >= best.gap) return;
    if (wouldGroupOverlapAny(bodies, groupIds, snapX - source.x, snapY - source.y, excludeIds)) {
      return;
    }
    best = {
      sourceId: source.id,
      targetId: target.id,
      edge,
      gap,
      strength: Math.max(0, Math.min(1, 1 - gap / SNAP_PREVIEW_RADIUS)),
      snapX,
      snapY,
      ax1,
      ay1,
      ax2,
      ay2,
      bx1,
      by1,
      bx2,
      by2,
    };
  };

  for (const target of nearby) {
    const bL = target.x;
    const bR = target.x + target.w;
    const bT = target.y;
    const bB = target.y + target.h;

    const vTop = Math.max(aT, bT);
    const vBot = Math.min(aB, bB);
    if (vBot - vTop >= Math.min(source.h, target.h) * 0.32) {
      const snapY = alignAlongAxis(source.y, source.h, bT, target.h);
      tryEdge(
        target,
        "right",
        Math.abs(aR - bL),
        bL - source.w - SEAM_GAP,
        snapY,
        aR,
        vTop + 10,
        aR,
        vBot - 10,
        bL,
        vTop + 10,
        bL,
        vBot - 10,
      );
      tryEdge(
        target,
        "left",
        Math.abs(aL - bR),
        bR + SEAM_GAP,
        snapY,
        aL,
        vTop + 10,
        aL,
        vBot - 10,
        bR,
        vTop + 10,
        bR,
        vBot - 10,
      );
    }

    const hLeft = Math.max(aL, bL);
    const hRight = Math.min(aR, bR);
    if (hRight - hLeft >= Math.min(source.w, target.w) * 0.32) {
      const snapX = alignAlongAxis(source.x, source.w, bL, target.w);
      tryEdge(
        target,
        "bottom",
        Math.abs(aB - bT),
        snapX,
        bT - source.h - SEAM_GAP,
        hLeft + 10,
        aB,
        hRight - 10,
        aB,
        hLeft + 10,
        bT,
        hRight - 10,
        bT,
      );
      tryEdge(
        target,
        "top",
        Math.abs(aT - bB),
        snapX,
        bB + SEAM_GAP,
        hLeft + 10,
        aT,
        hRight - 10,
        aT,
        hLeft + 10,
        bB,
        hRight - 10,
        bB,
      );
    }
  }

  return best;
}

export function findGroupMagneticMatch(
  bodies: Map<string, BodyState>,
  groupIds: ReadonlySet<string>,
): MagneticCandidate | null {
  let bestOverlap: MagneticCandidate | null = null;
  let bestEdge: MagneticCandidate | null = null;

  for (const id of groupIds) {
    const body = bodies.get(id);
    if (!body) continue;
    const cand = findMagneticMatch(bodies, body, groupIds, groupIds);
    if (!cand) continue;
    if (cand.edge === "overlap") {
      if (!bestOverlap || cand.strength > bestOverlap.strength) {
        bestOverlap = cand;
      }
    } else if (!bestEdge || cand.gap < bestEdge.gap) {
      bestEdge = cand;
    }
  }

  return bestOverlap ?? bestEdge;
}

/**
 * Finds the nearest collision-free top-left origin around `preferredCenter` for a box of size
 * `(boxW, boxH)` so newly spawned notes/templates never land on top of existing sheets or
 * trigger accidental overlap-clustering.
 */
export function findCollisionFreeOrigin(
  boxW: number,
  boxH: number,
  preferredCenterX: number,
  preferredCenterY: number,
  obstacles: readonly RectBox[],
  gap = 28,
): { x: number; y: number } {
  const collides = (x: number, y: number) => {
    const box: RectBox = { x, y, w: boxW, h: boxH };
    return obstacles.some((o) => rectsIntersect(box, o, gap));
  };

  const startX = Math.round(preferredCenterX - boxW * 0.5);
  const startY = Math.round(preferredCenterY - boxH * 0.5);
  if (!collides(startX, startY)) return { x: startX, y: startY };

  const stepX = Math.max(72, Math.round(boxW * 0.35));
  const stepY = Math.max(64, Math.round(boxH * 0.4));
  let best: { x: number; y: number; dist: number } | undefined;

  for (let ring = 1; ring <= 14; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        const cx = startX + dx * stepX;
        const cy = startY + dy * stepY;
        if (!collides(cx, cy)) {
          const dist = Math.hypot(
            cx + boxW * 0.5 - preferredCenterX,
            cy + boxH * 0.5 - preferredCenterY,
          );
          if (!best || dist < best.dist) {
            best = { x: cx, y: cy, dist };
          }
        }
      }
    }
    if (best !== undefined) return { x: best.x, y: best.y };
  }

  const maxBottom = obstacles.reduce((acc, o) => Math.max(acc, o.y + o.h), startY);
  return { x: startX, y: Math.round(maxBottom + gap + 12) };
}
