import {
  createId,
  PAPER_TONE_MAP,
  PAPER_TONES,
  type ClusterMeta,
  type PaperTone,
} from "../types.ts";
import { rectsIntersect } from "./geometry.ts";
import { SEAM_GAP, type BodyState, type RectBox } from "./types.ts";

export interface GroupByTonePlan {
  targets: Map<string, { x: number; y: number; clusterId: string | null }>;
  nextClusters: Record<string, ClusterMeta>;
  preservedClusterIds: Set<string>;
}

function layoutClusterLocal(members: BodyState[]): {
  positions: Map<string, { x: number; y: number }>;
  totalW: number;
  totalH: number;
} {
  const positions = new Map<string, { x: number; y: number }>();
  const cols = members.length <= 1 ? 1 : 2;
  const colWidths = Array<number>(cols).fill(0);
  for (let i = 0; i < members.length; i++) {
    const col = i % cols;
    colWidths[col] = Math.max(colWidths[col], members[i].w);
  }

  const colX: number[] = [];
  let accumX = 0;
  for (let c = 0; c < cols; c++) {
    colX.push(accumX);
    accumX += colWidths[c] + SEAM_GAP;
  }

  const colY = Array<number>(cols).fill(0);
  for (const b of members) {
    const col = cols > 1 && colY[1] < colY[0] ? 1 : 0;
    positions.set(b.id, { x: colX[col], y: colY[col] });
    colY[col] += b.h + SEAM_GAP;
  }

  return {
    positions,
    totalW: Math.max(0, accumX - SEAM_GAP),
    totalH: Math.max(0, Math.max(...colY) - SEAM_GAP),
  };
}

/**
 * Computes target positions & cluster assignments for grouping only lonely (unclustered)
 * notes by paper tone, leaving all existing multi-note clusters completely untouched.
 */
export function computeGroupByTonePlan(
  allBodies: BodyState[],
  viewportCenter: { x: number; y: number },
  existingClusters: Record<string, ClusterMeta> = {},
): GroupByTonePlan | null {
  if (allBodies.length === 0) return null;

  // 1. Identify existing multi-note clusters (>= 2 members) and preserve them untouched
  const clusterCounts = new Map<string, number>();
  for (const b of allBodies) {
    if (b.clusterId) {
      clusterCounts.set(b.clusterId, (clusterCounts.get(b.clusterId) ?? 0) + 1);
    }
  }

  const preservedClusterIds = new Set<string>();
  const nextClusters: Record<string, ClusterMeta> = {};
  for (const [cid, count] of clusterCounts) {
    if (count >= 2) {
      preservedClusterIds.add(cid);
      nextClusters[cid] = existingClusters[cid]
        ? { ...existingClusters[cid] }
        : { id: cid, label: "" };
    }
  }

  const targets = new Map<string, { x: number; y: number; clusterId: string | null }>();
  const occupied: RectBox[] = [];
  const lonelyBodies: BodyState[] = [];

  for (const b of allBodies) {
    if (b.clusterId && preservedClusterIds.has(b.clusterId)) {
      targets.set(b.id, { x: b.x, y: b.y, clusterId: b.clusterId });
      occupied.push({ x: b.x, y: b.y, w: b.w, h: b.h });
    } else {
      lonelyBodies.push(b);
    }
  }

  if (lonelyBodies.length < 2) return null;

  // 2. Partition lonely notes by paper tone
  const byTone = new Map<PaperTone, BodyState[]>(
    PAPER_TONES.map((t) => [t.id, [] as BodyState[]]),
  );
  for (const b of lonelyBodies) {
    const list = byTone.get(b.tone);
    if (list) list.push(b);
    else byTone.set(b.tone, [b]);
  }

  // Reserve bounding boxes of lone singleton colors & pinned lonely notes
  for (const members of byTone.values()) {
    if (members.length === 1) {
      const solo = members[0];
      targets.set(solo.id, { x: solo.x, y: solo.y, clusterId: null });
      occupied.push({ x: solo.x, y: solo.y, w: solo.w, h: solo.h });
    } else if (members.length >= 2) {
      for (const m of members) {
        if (m.pinned) occupied.push({ x: m.x, y: m.y, w: m.w, h: m.h });
      }
    }
  }

  const overlapsOccupied = (box: RectBox, pad = 16): boolean =>
    occupied.some((r) => rectsIntersect(box, r, pad));

  const freeToneGroups: Array<{ tone: PaperTone; members: BodyState[] }> = [];
  let anyGroupable = false;

  // 3. Handle lonely color groups that have a pinned anchor
  for (const [tone, members] of byTone) {
    if (members.length < 2) continue;
    const pinned = members.filter((b) => b.pinned);
    const unpinned = members.filter((b) => !b.pinned);

    if (pinned.length === 0) {
      anyGroupable = true;
      freeToneGroups.push({ tone, members });
      continue;
    }

    if (unpinned.length === 0) {
      for (const p of pinned) {
        targets.set(p.id, { x: p.x, y: p.y, clusterId: null });
      }
      continue;
    }

    anyGroupable = true;
    const anchor = [...pinned].sort((a, b) => a.y - b.y || a.x - b.x)[0];
    const clusterId = createId("c");
    nextClusters[clusterId] = {
      id: clusterId,
      label: PAPER_TONE_MAP[tone]?.label ?? tone,
    };

    for (const p of pinned) {
      targets.set(p.id, { x: p.x, y: p.y, clusterId });
    }

    const { positions, totalW, totalH } = layoutClusterLocal(unpinned);
    const candidates = [
      { ox: anchor.x + anchor.w + SEAM_GAP, oy: anchor.y },
      { ox: anchor.x - totalW - SEAM_GAP, oy: anchor.y },
      { ox: anchor.x, oy: anchor.y + anchor.h + SEAM_GAP },
      { ox: anchor.x, oy: anchor.y - totalH - SEAM_GAP },
    ];
    const chosen =
      candidates.find((c) => !overlapsOccupied({ x: c.ox, y: c.oy, w: totalW, h: totalH }, 6)) ??
      candidates[0];

    for (const u of unpinned) {
      const rel = positions.get(u.id)!;
      const tx = Math.round(chosen.ox + rel.x);
      const ty = Math.round(chosen.oy + rel.y);
      targets.set(u.id, { x: tx, y: ty, clusterId });
      occupied.push({ x: tx, y: ty, w: u.w, h: u.h });
    }
  }

  if (!anyGroupable) return null;

  // 4. Place unanchored lonely color clusters into open desk space
  freeToneGroups.sort((a, b) => b.members.length - a.members.length);
  const CLUSTER_GAP_X = 52;
  const CLUSTER_GAP_Y = 64;

  for (const grp of freeToneGroups) {
    const { positions, totalW, totalH } = layoutClusterLocal(grp.members);
    let gx = 0;
    let gy = 0;
    for (const m of grp.members) {
      gx += m.x + m.w * 0.5;
      gy += m.y + m.h * 0.5;
    }
    gx /= grp.members.length;
    gy /= grp.members.length;

    const baseX = Math.round(gx - totalW * 0.5);
    const baseY = Math.round(gy - totalH * 0.5);
    const vpX = Math.round(viewportCenter.x - totalW * 0.5);
    const vpY = Math.round(viewportCenter.y - totalH * 0.5);

    const spots: Array<{ x: number; y: number }> = [
      { x: baseX, y: baseY },
      { x: vpX, y: vpY },
    ];
    for (let ring = 1; ring <= 6; ring++) {
      const sx = (totalW + CLUSTER_GAP_X) * ring;
      const sy = (totalH + CLUSTER_GAP_Y) * ring;
      spots.push(
        { x: vpX + sx, y: vpY },
        { x: vpX - sx, y: vpY },
        { x: vpX, y: vpY + sy },
        { x: vpX, y: vpY - sy },
        { x: vpX + sx, y: vpY + sy },
        { x: vpX - sx, y: vpY + sy },
        { x: vpX + sx, y: vpY - sy },
        { x: vpX - sx, y: vpY - sy },
      );
    }

    const origin =
      spots.find((c) => !overlapsOccupied({ x: c.x, y: c.y, w: totalW, h: totalH }, 16)) ??
      spots[0];

    const clusterId = createId("c");
    nextClusters[clusterId] = {
      id: clusterId,
      label: PAPER_TONE_MAP[grp.tone]?.label ?? grp.tone,
    };

    for (const m of grp.members) {
      const rel = positions.get(m.id)!;
      const tx = Math.round(origin.x + rel.x);
      const ty = Math.round(origin.y + rel.y);
      targets.set(m.id, { x: tx, y: ty, clusterId });
      occupied.push({ x: tx, y: ty, w: m.w, h: m.h });
    }
  }

  return { targets, nextClusters, preservedClusterIds };
}
