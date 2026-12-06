import {
  createId,
  PAPER_TONE_MAP,
  PAPER_TONES,
  type ClusterMeta,
  type Note,
  type PaperTone,
} from "./types.ts";

export const SNAP_PREVIEW_RADIUS = 48;
export const SNAP_CAPTURE_RADIUS = 28;
export const SEAM_GAP = 6;

const DRAG_PER_16MS = 0.945;
const CLUSTER_STIFFNESS = 240;
const CLUSTER_DAMPING = 22;
const SNAP_SPRING_STIFFNESS = 340;
const SNAP_SPRING_DAMPING = 26;
const GATHER_SPRING_STIFFNESS = 460;
const GATHER_SPRING_DAMPING = 30;

export interface BodyState {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  rx: number;
  ry: number;
  angle: number;
  flutterYaw: number;
  w: number;
  h: number;
  tone: PaperTone;
  pinned: boolean;
  clusterId: string | null;
  flutterPhase: number;
  snapCooldown: number;
  /** Spring settle target after a magnetic snap, cluster settle, or Group swoop */
  snapTargetX: number | null;
  snapTargetY: number | null;
  /** True when settling via brisk Group-by-color swoop spring */
  gatherSpring: boolean;
}

export interface OverlapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MagneticCandidate {
  sourceId: string;
  targetId: string;
  edge: "left" | "right" | "top" | "bottom" | "overlap";
  gap: number;
  strength: number; // 0..1
  snapX: number;
  snapY: number;
  /** Seam segment in world coordinates for Canvas 2D magnetic arc */
  ax1: number;
  ay1: number;
  ax2: number;
  ay2: number;
  bx1: number;
  by1: number;
  bx2: number;
  by2: number;
  /** Overlap region in world coordinates when edge === "overlap" */
  overlapRect?: OverlapRect;
}

export type AirEffect =
  | {
      type: "snap";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "bond";
      x: number;
      y: number;
      w: number;
      h: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "peel";
      x: number;
      y: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "swoop";
      x: number;
      y: number;
      vx: number;
      vy: number;
      length: number;
      age: number;
      maxAge: number;
      phase: number;
    };

export interface DragSample {
  x: number;
  y: number;
  t: number;
}

export interface ActiveDrag {
  leadId: string;
  /** Offset from pointer (world) to lead note top-left */
  grabOffsetX: number;
  grabOffsetY: number;
  startWorldX: number;
  startWorldY: number;
  /** Siblings following via spring physics when dragging a cluster or multi-selection */
  siblings: Map<string, { offsetX: number; offsetY: number; isClusterSibling: boolean }>;
  samples: DragSample[];
  peeled: boolean;
  multiSelect: boolean;
}

export interface PositionCommit {
  id: string;
  x: number;
  y: number;
  clusterId?: string | null;
}

export interface PhysicsCallbacks {
  onCommitPositions: (updates: PositionCommit[]) => void;
  onClusterChanged: (
    noteIds: string[],
    newClusterId: string | null,
    removedClusterIds?: string[],
  ) => void;
  onGroupLayout?: (
    updates: PositionCommit[],
    clusters: Record<string, ClusterMeta>,
  ) => void;
  onFlickLaunch: (noteId: string, speed: number) => void;
  onSnap: (intensity: number, sourceId: string, targetId: string) => void;
  onPeel: (noteId: string) => void;
  onGather?: (movedCount: number) => void;
}

export function computePaperShadow(z: number, isNight: boolean): string {
  const clamped = Math.max(0, Math.min(1.15, z));
  const rgb = isNight ? "8, 6, 4" : "58, 44, 28";
  const lx = isNight ? 0.25 : 1.0;
  const ly = isNight ? 1.35 : 1.15;

  const contactAlpha = (isNight ? 0.34 : 0.11) * Math.max(0.18, 1 - clamped * 0.72);
  const contactBlur = 2 + clamped * 4;
  const contactY = 1 + clamped * 2;

  const ox = lx * (1.8 + clamped * 26);
  const oy = ly * (3.2 + clamped * 32);
  const blur = 8 + clamped * 34;
  const spread = -1 + clamped * 2.5;
  const elevAlpha = isNight ? 0.36 + clamped * 0.22 : 0.1 + clamped * 0.12;

  return `0 ${contactY.toFixed(1)}px ${contactBlur.toFixed(1)}px rgba(${rgb}, ${contactAlpha.toFixed(3)}), ${ox.toFixed(1)}px ${oy.toFixed(1)}px ${blur.toFixed(1)}px ${spread.toFixed(1)}px rgba(${rgb}, ${elevAlpha.toFixed(3)})`;
}

export function formatPaperTransform(
  body: BodyState,
  reducedMotion: boolean,
): string {
  const scale = 1 + Math.min(1, body.z) * 0.045;
  const yaw = body.angle + (reducedMotion ? 0 : body.flutterYaw);

  if (
    body.z < 0.002 &&
    Math.abs(body.vx) < 0.5 &&
    Math.abs(body.vy) < 0.5 &&
    Math.abs(body.rx) < 0.05 &&
    Math.abs(body.ry) < 0.05
  ) {
    return `translate(${Math.round(body.x)}px, ${Math.round(body.y)}px) rotate(${yaw.toFixed(2)}deg)`;
  }

  if (reducedMotion || (Math.abs(body.rx) < 0.05 && Math.abs(body.ry) < 0.05)) {
    return `translate3d(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px, 0) rotate(${yaw.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
  }

  return `translate3d(${body.x.toFixed(2)}px, ${body.y.toFixed(2)}px, ${(body.z * 28).toFixed(1)}px) rotateX(${body.rx.toFixed(2)}deg) rotateY(${body.ry.toFixed(2)}deg) rotateZ(${yaw.toFixed(2)}deg) scale(${scale.toFixed(4)})`;
}

export class PaperPhysicsEngine {
  public bodies = new Map<string, BodyState>();
  public activeDrag: ActiveDrag | null = null;
  public activeCue: MagneticCandidate | null = null;
  public effects: AirEffect[] = [];
  public reducedMotion = false;
  public time = 0;

  private pendingCommit = false;
  private callbacks: PhysicsCallbacks;

  constructor(callbacks: PhysicsCallbacks) {
    this.callbacks = callbacks;
  }

  public syncFromNotes(notes: Note[]): void {
    const seen = new Set<string>();
    for (const note of notes) {
      seen.add(note.id);
      const existing = this.bodies.get(note.id);
      if (existing) {
        existing.pinned = note.pinned;
        existing.clusterId = note.clusterId;
        existing.angle = note.angle;
        existing.tone = note.tone;
        existing.w = note.width;
        const isMoving =
          this.activeDrag?.leadId === note.id ||
          this.activeDrag?.siblings.has(note.id) ||
          Math.hypot(existing.vx, existing.vy) > 6 ||
          existing.snapTargetX !== null;
        if (!isMoving) {
          existing.x = note.x;
          existing.y = note.y;
        }
      } else {
        this.bodies.set(note.id, this.createBodyFromNote(note));
      }
    }

    for (const id of this.bodies.keys()) {
      if (!seen.has(id)) {
        this.bodies.delete(id);
      }
    }
  }

  /**
   * Unconditionally halts active motion/springs and snaps all bodies to the exact
   * restored note state (used by Undo/Redo so mid-flight motion never overrides history).
   */
  public resetToNotes(notes: Note[]): void {
    this.activeDrag = null;
    this.activeCue = null;
    this.effects = [];
    this.pendingCommit = false;

    const seen = new Set<string>();
    for (const note of notes) {
      seen.add(note.id);
      const existing = this.bodies.get(note.id);
      if (existing) {
        existing.x = note.x;
        existing.y = note.y;
        existing.vx = 0;
        existing.vy = 0;
        existing.z = 0;
        existing.vz = 0;
        existing.rx = 0;
        existing.ry = 0;
        existing.flutterYaw = 0;
        existing.angle = note.angle;
        existing.tone = note.tone;
        existing.w = note.width;
        existing.pinned = note.pinned;
        existing.clusterId = note.clusterId;
        existing.snapCooldown = 0;
        existing.snapTargetX = null;
        existing.snapTargetY = null;
        existing.gatherSpring = false;
      } else {
        this.bodies.set(note.id, this.createBodyFromNote(note));
      }
    }

    for (const id of this.bodies.keys()) {
      if (!seen.has(id)) {
        this.bodies.delete(id);
      }
    }
  }

  private createBodyFromNote(note: Note): BodyState {
    return {
      id: note.id,
      x: note.x,
      y: note.y,
      vx: 0,
      vy: 0,
      z: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      angle: note.angle,
      flutterYaw: 0,
      w: note.width,
      h: 132,
      tone: note.tone,
      pinned: note.pinned,
      clusterId: note.clusterId,
      flutterPhase: Math.random() * Math.PI * 2,
      snapCooldown: 0,
      snapTargetX: null,
      snapTargetY: null,
      gatherSpring: false,
    };
  }

  public updateBodyDimensions(id: string, w: number, h: number): void {
    const body = this.bodies.get(id);
    if (!body) return;
    if (w > 20) body.w = w;
    if (h > 20) body.h = h;
  }

  /** Returns live rounded positions for all bodies (used by export/share/unload). */
  public getPositionsSnapshot(): PositionCommit[] {
    const updates: PositionCommit[] = [];
    for (const b of this.bodies.values()) {
      updates.push({
        id: b.id,
        x: Math.round(b.x * 10) / 10,
        y: Math.round(b.y * 10) / 10,
        clusterId: b.clusterId,
      });
    }
    return updates;
  }

  public flushCommit(): void {
    if (this.pendingCommit) {
      this.pendingCommit = false;
      this.commitAllPositions();
    }
  }

  /** Soft toss-in lift when creating a brand new note (suppressed from accidental auto-clustering). */
  public tossInNote(id: string): void {
    const body = this.bodies.get(id);
    if (!body) return;
    body.snapCooldown = 1.1;
    if (!this.reducedMotion) {
      body.z = 0.55;
      body.vz = -0.5;
      body.ry = -6;
      body.rx = 4;
    }
  }

  /** Keyboard nudge for accessibility; supports single or multi-selected notes and checks magnetic snap/overlap. */
  public nudgeNotes(ids: string[], dx: number, dy: number): void {
    const groupSet = new Set<string>();
    for (const id of ids) {
      const body = this.bodies.get(id);
      if (!body) continue;
      groupSet.add(body.id);
      if (body.clusterId) {
        for (const other of this.bodies.values()) {
          if (other.clusterId === body.clusterId) {
            groupSet.add(other.id);
          }
        }
      }
    }
    if (groupSet.size === 0) return;

    const updates: PositionCommit[] = [];
    for (const id of groupSet) {
      const m = this.bodies.get(id);
      if (!m) continue;
      m.x += dx;
      m.y += dy;
      m.snapTargetX = null;
      m.snapTargetY = null;
      m.gatherSpring = false;
      updates.push({ id: m.id, x: m.x, y: m.y });
    }

    if (groupSet.size === 1) {
      const [onlyId] = groupSet;
      const only = this.bodies.get(onlyId);
      if (only) {
        const match = this.findMagneticMatch(only, groupSet, groupSet);
        if (match && match.gap <= SNAP_CAPTURE_RADIUS) {
          this.commitSnap(only, match, 0.7);
          return;
        }
      }
    }

    this.callbacks.onCommitPositions(updates);
  }

  public nudgeNote(id: string, dx: number, dy: number): void {
    this.nudgeNotes([id], dx, dy);
  }

  /**
   * Snappily groups only lonely (unclustered) notes by paper tone, leaving all existing
   * multi-note clusters completely untouched:
   * - Pinned lonely notes stay anchored in place and pull loose same-color notes to them.
   * - Unpinned lonely notes with >= 2 of the same tone gather into tidy clusters in open space.
   * - A single lonely note with no same-color partner stays undisturbed.
   */
  public groupByTone(
    viewportCenter: { x: number; y: number },
    existingClusters: Record<string, ClusterMeta> = {},
  ): number {
    this.activeDrag = null;
    this.activeCue = null;

    const allBodies = Array.from(this.bodies.values());
    if (allBodies.length === 0) return 0;

    // 1. Identify existing multi-note clusters (>= 2 members) and keep them untouched
    const clusterCounts = new Map<string, number>();
    for (const b of allBodies) {
      if (b.clusterId) {
        clusterCounts.set(b.clusterId, (clusterCounts.get(b.clusterId) ?? 0) + 1);
      }
    }

    const preservedClusterIds = new Set<string>();
    for (const [cid, count] of clusterCounts) {
      if (count >= 2) preservedClusterIds.add(cid);
    }

    const targets = new Map<string, { x: number; y: number; clusterId: string | null }>();
    const nextClusters: Record<string, ClusterMeta> = {};
    const occupied: Array<{ x: number; y: number; w: number; h: number }> = [];

    for (const cid of preservedClusterIds) {
      nextClusters[cid] = existingClusters[cid]
        ? { ...existingClusters[cid] }
        : { id: cid, label: "" };
    }

    const lonelyBodies: BodyState[] = [];
    for (const b of allBodies) {
      if (b.clusterId && preservedClusterIds.has(b.clusterId)) {
        // Already in a group — keep completely untouched!
        targets.set(b.id, { x: b.x, y: b.y, clusterId: b.clusterId });
        occupied.push({ x: b.x, y: b.y, w: b.w, h: b.h });
      } else {
        lonelyBodies.push(b);
      }
    }

    if (lonelyBodies.length < 2) return 0;

    // 2. Partition lonely notes by paper tone
    const byTone = new Map<PaperTone, BodyState[]>();
    for (const toneInfo of PAPER_TONES) {
      byTone.set(toneInfo.id, []);
    }
    for (const b of lonelyBodies) {
      const list = byTone.get(b.tone);
      if (list) list.push(b);
      else byTone.set(b.tone, [b]);
    }

    // Reserve bounding boxes of lone singleton colors & pinned lonely notes so new groups avoid them
    for (const members of byTone.values()) {
      if (members.length === 1) {
        const solo = members[0];
        targets.set(solo.id, { x: solo.x, y: solo.y, clusterId: null });
        occupied.push({ x: solo.x, y: solo.y, w: solo.w, h: solo.h });
      } else if (members.length >= 2) {
        for (const m of members) {
          if (m.pinned) {
            occupied.push({ x: m.x, y: m.y, w: m.w, h: m.h });
          }
        }
      }
    }

    const overlapsOccupied = (x: number, y: number, w: number, h: number, pad = 16): boolean => {
      for (const r of occupied) {
        if (
          x - pad < r.x + r.w &&
          x + w + pad > r.x &&
          y - pad < r.y + r.h &&
          y + h + pad > r.y
        ) {
          return true;
        }
      }
      return false;
    };

    const layoutClusterLocal = (
      members: BodyState[],
    ): {
      positions: Map<string, { x: number; y: number }>;
      totalW: number;
      totalH: number;
    } => {
      const positions = new Map<string, { x: number; y: number }>();
      const cols = members.length <= 1 ? 1 : 2;
      const colWidths: number[] = Array(cols).fill(0);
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

      const colY = Array(cols).fill(0);
      for (let i = 0; i < members.length; i++) {
        const b = members[i];
        let col = 0;
        if (cols > 1 && colY[1] < colY[0]) {
          col = 1;
        }
        positions.set(b.id, { x: colX[col], y: colY[col] });
        colY[col] += b.h + SEAM_GAP;
      }

      const totalW = Math.max(0, accumX - SEAM_GAP);
      const totalH = Math.max(0, Math.max(...colY) - SEAM_GAP);
      return { positions, totalW, totalH };
    };

    const freeToneGroups: Array<{ tone: PaperTone; members: BodyState[] }> = [];
    let anyGroupable = false;

    // 3. First handle lonely color groups that have a pinned anchor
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
        // Only pinned notes of this tone exist — leave them untouched where tacked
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

      if (unpinned.length > 0) {
        const { positions, totalW, totalH } = layoutClusterLocal(unpinned);
        const candidates = [
          { ox: anchor.x + anchor.w + SEAM_GAP, oy: anchor.y },
          { ox: anchor.x - totalW - SEAM_GAP, oy: anchor.y },
          { ox: anchor.x, oy: anchor.y + anchor.h + SEAM_GAP },
          { ox: anchor.x, oy: anchor.y - totalH - SEAM_GAP },
        ];
        let chosen = candidates[0];
        for (const cand of candidates) {
          if (!overlapsOccupied(cand.ox, cand.oy, totalW, totalH, 6)) {
            chosen = cand;
            break;
          }
        }
        for (const u of unpinned) {
          const rel = positions.get(u.id)!;
          const tx = Math.round(chosen.ox + rel.x);
          const ty = Math.round(chosen.oy + rel.y);
          targets.set(u.id, { x: tx, y: ty, clusterId });
          occupied.push({ x: tx, y: ty, w: u.w, h: u.h });
        }
      }
    }

    if (!anyGroupable) return 0;

    // 4. Place unanchored lonely color clusters into open desk space near viewportCenter
    if (freeToneGroups.length > 0) {
      freeToneGroups.sort((a, b) => b.members.length - a.members.length);

      const CLUSTER_GAP_X = 52;
      const CLUSTER_GAP_Y = 64;

      for (const grp of freeToneGroups) {
        const { positions, totalW, totalH } = layoutClusterLocal(grp.members);
        // Prefer centroid of the group's own notes (clamped near viewportCenter) so notes don't fly needlessly far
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

        // Try natural spots (own centroid, viewport center, then spiral offsets) until non-overlapping
        const spotCandidates: Array<{ x: number; y: number }> = [
          { x: baseX, y: baseY },
          { x: vpX, y: vpY },
        ];
        for (let ring = 1; ring <= 6; ring++) {
          const stepX = (totalW + CLUSTER_GAP_X) * ring;
          const stepY = (totalH + CLUSTER_GAP_Y) * ring;
          spotCandidates.push(
            { x: vpX + stepX, y: vpY },
            { x: vpX - stepX, y: vpY },
            { x: vpX, y: vpY + stepY },
            { x: vpX, y: vpY - stepY },
            { x: vpX + stepX, y: vpY + stepY },
            { x: vpX - stepX, y: vpY + stepY },
            { x: vpX + stepX, y: vpY - stepY },
            { x: vpX - stepX, y: vpY - stepY },
          );
        }

        let origin = spotCandidates[0];
        for (const cand of spotCandidates) {
          if (!overlapsOccupied(cand.x, cand.y, totalW, totalH, 16)) {
            origin = cand;
            break;
          }
        }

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
    }

    // 5. Apply brisk gather springs + swoop air streamlines only to newly grouped lonely notes
    let movedCount = 0;
    const layoutUpdates: PositionCommit[] = [];

    for (const body of allBodies) {
      const target = targets.get(body.id);
      if (!target) continue;

      const wasInPreservedCluster = Boolean(
        body.clusterId && preservedClusterIds.has(body.clusterId),
      );
      body.clusterId = target.clusterId;

      const dist = Math.hypot(target.x - body.x, target.y - body.y);

      if (!wasInPreservedCluster && dist > 2 && !body.pinned) {
        movedCount++;
        if (this.reducedMotion) {
          body.x = target.x;
          body.y = target.y;
          body.vx = 0;
          body.vy = 0;
          body.snapTargetX = null;
          body.snapTargetY = null;
          body.gatherSpring = false;
        } else {
          body.snapTargetX = target.x;
          body.snapTargetY = target.y;
          body.gatherSpring = true;
          const ux = (target.x - body.x) / dist;
          const uy = (target.y - body.y) / dist;
          const kick = Math.min(480, dist * 1.15);
          body.vx = ux * kick;
          body.vy = uy * kick;
          body.z = Math.max(body.z, Math.min(0.65, 0.25 + dist / 900));
          body.vz = 0.5;

          this.effects.push({
            type: "swoop",
            x: body.x + body.w * 0.5,
            y: body.y + body.h * 0.5,
            vx: ux * (720 + Math.min(420, dist)),
            vy: uy * (720 + Math.min(420, dist)),
            length: Math.min(130, 55 + dist * 0.22),
            age: 0,
            maxAge: 0.34,
            phase: body.flutterPhase,
          });
        }
      } else if (!wasInPreservedCluster) {
        body.snapTargetX = null;
        body.snapTargetY = null;
        body.gatherSpring = false;
      }

      layoutUpdates.push({
        id: body.id,
        x: target.x,
        y: target.y,
        clusterId: target.clusterId,
      });
    }

    this.callbacks.onGroupLayout?.(layoutUpdates, nextClusters);
    this.callbacks.onGather?.(movedCount);
    this.pendingCommit = true;
    return movedCount;
  }

  public startDrag(
    noteId: string,
    worldX: number,
    worldY: number,
    altKey: boolean,
    extraSelectedIds?: ReadonlySet<string>,
  ): void {
    const body = this.bodies.get(noteId);
    if (!body) return;

    body.vx = 0;
    body.vy = 0;
    body.snapTargetX = null;
    body.snapTargetY = null;
    body.gatherSpring = false;

    const isMultiSelect = Boolean(
      extraSelectedIds && extraSelectedIds.size > 1 && extraSelectedIds.has(noteId),
    );

    let peeled = false;
    if (altKey && body.clusterId && !isMultiSelect) {
      this.peelBodyFromCluster(body);
      peeled = true;
    }

    const siblings = new Map<
      string,
      { offsetX: number; offsetY: number; isClusterSibling: boolean }
    >();

    const followIds = new Set<string>();
    if (body.clusterId) {
      for (const other of this.bodies.values()) {
        if (other.id !== body.id && other.clusterId === body.clusterId) {
          followIds.add(other.id);
        }
      }
    }

    if (isMultiSelect && extraSelectedIds) {
      for (const selId of extraSelectedIds) {
        if (selId === body.id) continue;
        const selBody = this.bodies.get(selId);
        if (!selBody) continue;
        followIds.add(selId);
        if (selBody.clusterId) {
          for (const other of this.bodies.values()) {
            if (other.id !== body.id && other.clusterId === selBody.clusterId) {
              followIds.add(other.id);
            }
          }
        }
      }
    }

    for (const id of followIds) {
      const other = this.bodies.get(id);
      if (!other) continue;
      other.snapTargetX = null;
      other.snapTargetY = null;
      other.gatherSpring = false;
      siblings.set(other.id, {
        offsetX: other.x - body.x,
        offsetY: other.y - body.y,
        isClusterSibling: Boolean(body.clusterId && other.clusterId === body.clusterId),
      });
    }

    this.activeDrag = {
      leadId: noteId,
      grabOffsetX: worldX - body.x,
      grabOffsetY: worldY - body.y,
      startWorldX: worldX,
      startWorldY: worldY,
      siblings,
      samples: [{ x: worldX, y: worldY, t: performance.now() }],
      peeled,
      multiSelect: isMultiSelect,
    };
  }

  public moveDrag(worldX: number, worldY: number): void {
    const drag = this.activeDrag;
    if (!drag) return;
    const lead = this.bodies.get(drag.leadId);
    if (!lead) return;

    const now = performance.now();
    const prev = drag.samples[drag.samples.length - 1];
    const dt = Math.max(4, now - prev.t) / 1000;
    const instVx = (worldX - prev.x) / dt;
    const instVy = (worldY - prev.y) / dt;

    lead.x = worldX - drag.grabOffsetX;
    lead.y = worldY - drag.grabOffsetY;
    lead.vx = instVx;
    lead.vy = instVy;

    drag.samples.push({ x: worldX, y: worldY, t: now });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 85) {
      drag.samples.shift();
    }

    // Firm-tug peel check when dragging a single note in a cluster
    if (!drag.multiSelect && drag.siblings.size > 0 && !drag.peeled && lead.clusterId) {
      const speed = Math.hypot(instVx, instVy);
      const totalDist = Math.hypot(
        worldX - drag.startWorldX,
        worldY - drag.startWorldY,
      );

      let maxLag = 0;
      let hasPinnedSibling = false;
      for (const [sibId, off] of drag.siblings) {
        const sib = this.bodies.get(sibId);
        if (!sib) continue;
        const targetX = lead.x + off.offsetX;
        const targetY = lead.y + off.offsetY;
        const lag = Math.hypot(targetX - sib.x, targetY - sib.y);
        if (lag > maxLag) maxLag = lag;
        if (sib.pinned) hasPinnedSibling = true;
      }

      const sharpTug = speed > 1450 && totalDist > 48 && maxLag > 34;
      const pinnedTug = hasPinnedSibling && maxLag > 64;

      if (sharpTug || pinnedTug) {
        this.peelBodyFromCluster(lead);
        drag.siblings.clear();
        drag.peeled = true;
      }
    }
  }

  public endDrag(): void {
    const drag = this.activeDrag;
    if (!drag) return;
    this.activeDrag = null;

    const lead = this.bodies.get(drag.leadId);
    if (!lead) return;

    const now = performance.now();
    const recent = drag.samples.filter((s) => now - s.t <= 80);
    let vx = 0;
    let vy = 0;
    if (recent.length >= 2) {
      const first = recent[0];
      const last = recent[recent.length - 1];
      const dt = Math.max(0.012, (last.t - first.t) / 1000);
      vx = (last.x - first.x) / dt;
      vy = (last.y - first.y) / dt;
    }

    const maxSpeed = 2300;
    const speed = Math.hypot(vx, vy);
    if (speed > maxSpeed) {
      const scale = maxSpeed / speed;
      vx *= scale;
      vy *= scale;
    }
    const clampedSpeed = Math.min(speed, maxSpeed);

    const groupIds = new Set<string>([lead.id, ...drag.siblings.keys()]);
    let anyPinnedInGroup = lead.pinned;
    for (const sibId of drag.siblings.keys()) {
      if (this.bodies.get(sibId)?.pinned) {
        anyPinnedInGroup = true;
        break;
      }
    }

    // Immediate magnetic snap (gentle drop) OR overlap stack bond (gentle/moderate drop)
    if (clampedSpeed < 450 && !drag.multiSelect) {
      const match = this.findGroupMagneticMatch(groupIds);
      if (
        match &&
        ((match.edge === "overlap" && clampedSpeed < 450) ||
          (match.edge !== "overlap" &&
            clampedSpeed < 220 &&
            match.gap <= SNAP_CAPTURE_RADIUS))
      ) {
        this.commitGroupSnap(groupIds, match, 0.78);
        this.activeCue = null;
        return;
      }
    }

    // Launch into aerodynamic flight
    if (clampedSpeed >= 180 && !anyPinnedInGroup) {
      if (drag.siblings.size === 0) {
        lead.vx = vx;
        lead.vy = vy;
        if (!this.reducedMotion) {
          lead.z = Math.max(lead.z, Math.min(0.95, 0.35 + clampedSpeed / 2200));
          lead.vz = Math.min(1.4, 0.35 + clampedSpeed / 1200);
        }
        this.callbacks.onFlickLaunch(lead.id, clampedSpeed);
      } else {
        const clusterFactor = 0.56;
        lead.vx = vx * clusterFactor;
        lead.vy = vy * clusterFactor;
        if (!this.reducedMotion) {
          lead.z = Math.max(lead.z, 0.32);
          lead.vz = 0.25;
        }
        for (const [sibId, off] of drag.siblings) {
          const b = this.bodies.get(sibId);
          if (!b) continue;
          if (off.isClusterSibling) {
            b.x = lead.x + off.offsetX;
            b.y = lead.y + off.offsetY;
          }
          b.vx = vx * clusterFactor;
          b.vy = vy * clusterFactor;
          if (!this.reducedMotion) {
            b.z = Math.max(b.z, 0.32);
            b.vz = 0.25;
          }
        }
        this.callbacks.onFlickLaunch(lead.id, clampedSpeed * 0.75);
      }
      this.pendingCommit = true;
    } else {
      lead.vx = 0;
      lead.vy = 0;
      let anySpringSettling = false;
      for (const [sibId, off] of drag.siblings) {
        const sib = this.bodies.get(sibId);
        if (!sib) continue;
        if (sib.pinned) {
          sib.vx = 0;
          sib.vy = 0;
          continue;
        }
        const targetX = lead.x + off.offsetX;
        const targetY = lead.y + off.offsetY;
        if (Math.hypot(targetX - sib.x, targetY - sib.y) > 0.75) {
          sib.snapTargetX = targetX;
          sib.snapTargetY = targetY;
          sib.gatherSpring = false;
          sib.vx *= 0.35;
          sib.vy *= 0.35;
          anySpringSettling = true;
        } else {
          sib.x = targetX;
          sib.y = targetY;
          sib.vx = 0;
          sib.vy = 0;
        }
      }
      if (anySpringSettling) {
        this.pendingCommit = true;
      } else {
        this.commitAllPositions();
      }
    }

    this.activeCue = null;
  }

  public peelNote(noteId: string): void {
    const body = this.bodies.get(noteId);
    if (!body || !body.clusterId) return;
    this.peelBodyFromCluster(body);
    body.vx = (Math.random() - 0.5) * 140;
    body.vy = -120;
    if (!this.reducedMotion) {
      body.z = 0.35;
      body.vz = 0.3;
    }
    this.pendingCommit = true;
  }

  private peelBodyFromCluster(body: BodyState): void {
    const oldClusterId = body.clusterId;
    if (!oldClusterId) return;

    body.clusterId = null;
    body.snapCooldown = 0.45;

    const remaining = Array.from(this.bodies.values()).filter(
      (b) => b.clusterId === oldClusterId,
    );
    const removedClusters: string[] = [];
    if (remaining.length <= 1) {
      for (const r of remaining) {
        r.clusterId = null;
      }
      removedClusters.push(oldClusterId);
      this.callbacks.onClusterChanged(
        [body.id, ...remaining.map((r) => r.id)],
        null,
        removedClusters,
      );
    } else {
      this.callbacks.onClusterChanged([body.id], null);
    }

    this.effects.push({
      type: "peel",
      x: body.x + body.w * 0.5,
      y: body.y + body.h * 0.5,
      age: 0,
      maxAge: 0.38,
    });
    this.callbacks.onPeel(body.id);
  }

  public step(dtSec: number): boolean {
    const dt = Math.min(0.04, Math.max(0.001, dtSec));
    this.time += dt;

    let anyMotion = false;
    const drag = this.activeDrag;

    // 1. Update drag lead + spring-following cluster/multi-select siblings
    if (drag) {
      anyMotion = true;
      const lead = this.bodies.get(drag.leadId);
      if (lead) {
        const targetZ = this.reducedMotion ? 0.15 : 0.48;
        lead.z += (targetZ - lead.z) * Math.min(1, dt * 16);
        lead.vz = 0;

        if (!this.reducedMotion) {
          const targetRy = Math.max(-14, Math.min(14, lead.vx * 0.009));
          const targetRx = Math.max(-10, Math.min(10, -lead.vy * 0.007));
          lead.rx += (targetRx - lead.rx) * Math.min(1, dt * 14);
          lead.ry += (targetRy - lead.ry) * Math.min(1, dt * 14);
        }

        for (const [sibId, offset] of drag.siblings) {
          const sib = this.bodies.get(sibId);
          if (!sib) continue;
          if (sib.pinned) {
            sib.z += (0 - sib.z) * Math.min(1, dt * 12);
            continue;
          }
          const tx = lead.x + offset.offsetX;
          const ty = lead.y + offset.offsetY;
          const ax = (tx - sib.x) * CLUSTER_STIFFNESS - sib.vx * CLUSTER_DAMPING;
          const ay = (ty - sib.y) * CLUSTER_STIFFNESS - sib.vy * CLUSTER_DAMPING;
          sib.vx += ax * dt;
          sib.vy += ay * dt;
          sib.x += sib.vx * dt;
          sib.y += sib.vy * dt;

          const sibTargetZ = this.reducedMotion ? 0.12 : 0.36;
          sib.z += (sibTargetZ - sib.z) * Math.min(1, dt * 12);
          if (!this.reducedMotion) {
            const tRy = Math.max(-11, Math.min(11, sib.vx * 0.008));
            const tRx = Math.max(-8, Math.min(8, -sib.vy * 0.006));
            sib.rx += (tRx - sib.rx) * Math.min(1, dt * 12);
            sib.ry += (tRy - sib.ry) * Math.min(1, dt * 12);
          }
        }

        if (!drag.multiSelect) {
          const groupIds = new Set<string>([lead.id, ...drag.siblings.keys()]);
          this.activeCue = this.findGroupMagneticMatch(groupIds);
        } else {
          this.activeCue = null;
        }
      }
    } else {
      this.activeCue = null;
    }

    // 2. Free-flight aerodynamics, gravity, snap/gather springs, and mid-flight magnetic catch
    let anyFreeGliding = false;
    const dragFactor = Math.pow(DRAG_PER_16MS, dt * 60);

    for (const body of this.bodies.values()) {
      if (body.snapCooldown > 0) {
        body.snapCooldown = Math.max(0, body.snapCooldown - dt);
        anyMotion = true;
      }

      if (drag && (drag.leadId === body.id || drag.siblings.has(body.id))) {
        continue;
      }

      // Spring settle into snapped or Group-by-color position
      if (body.snapTargetX !== null && body.snapTargetY !== null) {
        const dx = body.snapTargetX - body.x;
        const dy = body.snapTargetY - body.y;
        const stiffness = body.gatherSpring ? GATHER_SPRING_STIFFNESS : SNAP_SPRING_STIFFNESS;
        const damping = body.gatherSpring ? GATHER_SPRING_DAMPING : SNAP_SPRING_DAMPING;

        const ax = dx * stiffness - body.vx * damping;
        const ay = dy * stiffness - body.vy * damping;
        body.vx += ax * dt;
        body.vy += ay * dt;
        body.x += body.vx * dt;
        body.y += body.vy * dt;

        const dist = Math.hypot(dx, dy);
        if (!this.reducedMotion && body.gatherSpring) {
          const targetZ = Math.min(0.5, dist / 520);
          body.z += (targetZ - body.z) * Math.min(1, dt * 14);
          const targetRy = Math.max(-14, Math.min(14, body.vx * 0.01));
          const targetRx = Math.max(-10, Math.min(10, -body.vy * 0.008));
          body.rx += (targetRx - body.rx) * Math.min(1, dt * 14);
          body.ry += (targetRy - body.ry) * Math.min(1, dt * 14);
        } else {
          body.z += (0 - body.z) * Math.min(1, dt * 14);
          body.rx += (0 - body.rx) * Math.min(1, dt * 14);
          body.ry += (0 - body.ry) * Math.min(1, dt * 14);
        }

        if (dist < 0.6 && Math.hypot(body.vx, body.vy) < 6) {
          body.x = body.snapTargetX;
          body.y = body.snapTargetY;
          body.vx = 0;
          body.vy = 0;
          body.z = 0;
          body.vz = 0;
          body.rx = 0;
          body.ry = 0;
          body.snapTargetX = null;
          body.snapTargetY = null;
          body.gatherSpring = false;
          this.pendingCommit = true;
        } else {
          anyMotion = true;
          anyFreeGliding = true;
        }
        continue;
      }

      const speed = Math.hypot(body.vx, body.vy);
      if (speed > 2.5 || body.z > 0.004 || Math.abs(body.vz) > 0.01) {
        anyMotion = true;
        if (speed > 10 || body.z > 0.01) {
          anyFreeGliding = true;
        }

        body.x += body.vx * dt;
        body.y += body.vy * dt;
        body.vx *= dragFactor;
        body.vy *= dragFactor;

        if (!this.reducedMotion) {
          const aeroLift = Math.min(1.6, speed * 0.0014);
          const gravity = 2.65;
          body.vz += (aeroLift - gravity) * dt;
          body.z += body.vz * dt;
          if (body.z <= 0) {
            body.z = 0;
            if (body.vz < -0.9 && speed > 90) {
              body.vz = -body.vz * 0.16;
            } else {
              body.vz = 0;
            }
          } else if (body.z > 1.0) {
            body.z = 1.0;
            if (body.vz > 0) body.vz *= 0.4;
          }

          const targetRy = Math.max(-14, Math.min(14, body.vx * 0.011));
          const targetRx = Math.max(-10, Math.min(10, -body.vy * 0.009));
          body.rx += (targetRx - body.rx) * Math.min(1, dt * 11);
          body.ry += (targetRy - body.ry) * Math.min(1, dt * 11);
        } else {
          body.z = 0;
          body.vz = 0;
          body.rx = 0;
          body.ry = 0;
        }

        // Mid-flight magnetic catch (edge snap OR overlap stack bond!)
        if (!body.clusterId && body.snapCooldown <= 0 && speed > 18 && speed < 1180) {
          const exclude = new Set([body.id]);
          const match = this.findMagneticMatch(body, exclude, exclude);
          if (match) {
            if (!this.activeCue || match.strength > this.activeCue.strength) {
              this.activeCue = match;
            }
            const canCatchOverlap =
              match.edge === "overlap" && (speed <= 320 || match.strength >= 0.72);
            const canCatchEdge =
              match.edge !== "overlap" && match.gap <= SNAP_CAPTURE_RADIUS + 4;
            if (canCatchOverlap || canCatchEdge) {
              const intensity = Math.max(0.45, Math.min(1, 0.55 + speed / 1200));
              this.commitSnap(body, match, intensity);
              continue;
            }
          }
        }

        // Final touchdown: if resting on top of another note, bond them!
        if (speed <= 4.5 && body.z <= 0.004 && Math.abs(body.vz) <= 0.05) {
          body.vx = 0;
          body.vy = 0;
          body.z = 0;
          body.vz = 0;
          if (!body.clusterId && body.snapCooldown <= 0) {
            const exclude = new Set([body.id]);
            const landingMatch = this.findMagneticMatch(body, exclude, exclude);
            if (landingMatch && landingMatch.edge === "overlap") {
              this.commitSnap(body, landingMatch, 0.72);
            }
          }
        }
      } else if (
        Math.abs(body.rx) > 0.05 ||
        Math.abs(body.ry) > 0.05 ||
        Math.abs(body.flutterYaw) > 0.05
      ) {
        anyMotion = true;
        body.rx *= Math.max(0, 1 - dt * 12);
        body.ry *= Math.max(0, 1 - dt * 12);
        body.flutterYaw *= Math.max(0, 1 - dt * 10);
      } else {
        body.rx = 0;
        body.ry = 0;
        body.flutterYaw = 0;
      }
    }

    // 3. Advance Canvas 2D visual effects
    if (this.effects.length > 0) {
      anyMotion = true;
      for (let i = this.effects.length - 1; i >= 0; i--) {
        const eff = this.effects[i];
        eff.age += dt;
        if (eff.type === "swoop") {
          eff.x += eff.vx * dt;
          eff.y += eff.vy * dt;
        }
        if (eff.age >= eff.maxAge) {
          this.effects.splice(i, 1);
        }
      }
    }

    // 4. Commit settled positions back to React state / persistence
    if (this.pendingCommit && !drag && !anyFreeGliding) {
      this.pendingCommit = false;
      this.commitAllPositions();
    }

    return anyMotion;
  }

  private commitAllPositions(): void {
    this.callbacks.onCommitPositions(this.getPositionsSnapshot());
  }

  public findGroupMagneticMatch(groupIds: Set<string>): MagneticCandidate | null {
    let bestOverlap: MagneticCandidate | null = null;
    let bestEdge: MagneticCandidate | null = null;

    for (const id of groupIds) {
      const body = this.bodies.get(id);
      if (!body) continue;
      const cand = this.findMagneticMatch(body, groupIds, groupIds);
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

  public findMagneticMatch(
    source: BodyState,
    excludeIds: Set<string>,
    groupIds: Set<string> = excludeIds,
  ): MagneticCandidate | null {
    const aL = source.x;
    const aR = source.x + source.w;
    const aT = source.y;
    const aB = source.y + source.h;
    const aArea = Math.max(1, source.w * source.h);

    // 1. Direct overlap check: notes dropped on top of each other stick right in place!
    let bestOverlap: MagneticCandidate | null = null;
    let bestOverlapArea = 0;

    for (const target of this.bodies.values()) {
      if (excludeIds.has(target.id)) continue;

      const bL = target.x;
      const bR = target.x + target.w;
      const bT = target.y;
      const bB = target.y + target.h;

      const ox1 = Math.max(aL, bL);
      const oy1 = Math.max(aT, bT);
      const ox2 = Math.min(aR, bR);
      const oy2 = Math.min(aB, bB);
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

    if (bestOverlap) {
      return bestOverlap;
    }

    // 2. Non-overlapping parallel edge snap checks
    let best: MagneticCandidate | null = null;

    for (const target of this.bodies.values()) {
      if (excludeIds.has(target.id)) continue;

      const bL = target.x;
      const bR = target.x + target.w;
      const bT = target.y;
      const bB = target.y + target.h;

      const vTop = Math.max(aT, bT);
      const vBot = Math.min(aB, bB);
      const vOverlap = vBot - vTop;
      const minH = Math.min(source.h, target.h);

      if (vOverlap >= minH * 0.32) {
        // Source right -> Target left
        const gapRL = Math.abs(aR - bL);
        if (gapRL <= SNAP_PREVIEW_RADIUS) {
          let snapY = source.y;
          if (Math.abs(aT - bT) <= 18) snapY = bT;
          else if (Math.abs(aB - bB) <= 18) snapY = bB - source.h;
          const snapX = bL - source.w - SEAM_GAP;
          if (
            !this.wouldGroupOverlapAny(
              groupIds,
              snapX - source.x,
              snapY - source.y,
              excludeIds,
            )
          ) {
            if (!best || gapRL < best.gap) {
              best = {
                sourceId: source.id,
                targetId: target.id,
                edge: "right",
                gap: gapRL,
                strength: Math.max(0, Math.min(1, 1 - gapRL / SNAP_PREVIEW_RADIUS)),
                snapX,
                snapY,
                ax1: aR,
                ay1: vTop + 10,
                ax2: aR,
                ay2: vBot - 10,
                bx1: bL,
                by1: vTop + 10,
                bx2: bL,
                by2: vBot - 10,
              };
            }
          }
        }

        // Source left -> Target right
        const gapLR = Math.abs(aL - bR);
        if (gapLR <= SNAP_PREVIEW_RADIUS) {
          let snapY = source.y;
          if (Math.abs(aT - bT) <= 18) snapY = bT;
          else if (Math.abs(aB - bB) <= 18) snapY = bB - source.h;
          const snapX = bR + SEAM_GAP;
          if (
            !this.wouldGroupOverlapAny(
              groupIds,
              snapX - source.x,
              snapY - source.y,
              excludeIds,
            )
          ) {
            if (!best || gapLR < best.gap) {
              best = {
                sourceId: source.id,
                targetId: target.id,
                edge: "left",
                gap: gapLR,
                strength: Math.max(0, Math.min(1, 1 - gapLR / SNAP_PREVIEW_RADIUS)),
                snapX,
                snapY,
                ax1: aL,
                ay1: vTop + 10,
                ax2: aL,
                ay2: vBot - 10,
                bx1: bR,
                by1: vTop + 10,
                bx2: bR,
                by2: vBot - 10,
              };
            }
          }
        }
      }

      const hLeft = Math.max(aL, bL);
      const hRight = Math.min(aR, bR);
      const hOverlap = hRight - hLeft;
      const minW = Math.min(source.w, target.w);

      if (hOverlap >= minW * 0.32) {
        // Source bottom -> Target top
        const gapBT = Math.abs(aB - bT);
        if (gapBT <= SNAP_PREVIEW_RADIUS) {
          let snapX = source.x;
          if (Math.abs(aL - bL) <= 18) snapX = bL;
          else if (Math.abs(aR - bR) <= 18) snapX = bR - source.w;
          const snapY = bT - source.h - SEAM_GAP;
          if (
            !this.wouldGroupOverlapAny(
              groupIds,
              snapX - source.x,
              snapY - source.y,
              excludeIds,
            )
          ) {
            if (!best || gapBT < best.gap) {
              best = {
                sourceId: source.id,
                targetId: target.id,
                edge: "bottom",
                gap: gapBT,
                strength: Math.max(0, Math.min(1, 1 - gapBT / SNAP_PREVIEW_RADIUS)),
                snapX,
                snapY,
                ax1: hLeft + 10,
                ay1: aB,
                ax2: hRight - 10,
                ay2: aB,
                bx1: hLeft + 10,
                by1: bT,
                bx2: hRight - 10,
                by2: bT,
              };
            }
          }
        }

        // Source top -> Target bottom
        const gapTB = Math.abs(aT - bB);
        if (gapTB <= SNAP_PREVIEW_RADIUS) {
          let snapX = source.x;
          if (Math.abs(aL - bL) <= 18) snapX = bL;
          else if (Math.abs(aR - bR) <= 18) snapX = bR - source.w;
          const snapY = bB + SEAM_GAP;
          if (
            !this.wouldGroupOverlapAny(
              groupIds,
              snapX - source.x,
              snapY - source.y,
              excludeIds,
            )
          ) {
            if (!best || gapTB < best.gap) {
              best = {
                sourceId: source.id,
                targetId: target.id,
                edge: "top",
                gap: gapTB,
                strength: Math.max(0, Math.min(1, 1 - gapTB / SNAP_PREVIEW_RADIUS)),
                snapX,
                snapY,
                ax1: hLeft + 10,
                ay1: aT,
                ax2: hRight - 10,
                ay2: aT,
                bx1: hLeft + 10,
                by1: bB,
                bx2: hRight - 10,
                by2: bB,
              };
            }
          }
        }
      }
    }

    return best;
  }

  private wouldGroupOverlapAny(
    groupIds: Set<string>,
    dx: number,
    dy: number,
    excludeIds: Set<string>,
  ): boolean {
    const pad = 3;
    for (const memberId of groupIds) {
      const m = this.bodies.get(memberId);
      if (!m) continue;
      const mx = m.x + dx;
      const my = m.y + dy;
      for (const b of this.bodies.values()) {
        if (excludeIds.has(b.id)) continue;
        if (
          mx + pad < b.x + b.w &&
          mx + m.w - pad > b.x &&
          my + pad < b.y + b.h &&
          my + m.h - pad > b.y
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private commitSnap(
    source: BodyState,
    match: MagneticCandidate,
    intensity: number,
  ): void {
    this.commitGroupSnap(new Set([source.id]), match, intensity);
  }

  private commitGroupSnap(
    groupIds: Set<string>,
    match: MagneticCandidate,
    intensity: number,
  ): void {
    const source = this.bodies.get(match.sourceId);
    const target = this.bodies.get(match.targetId);
    if (!source || !target) return;

    const dx = match.snapX - source.x;
    const dy = match.snapY - source.y;

    const oldClusterIds = new Set<string>();
    const targetClusterId = target.clusterId ?? source.clusterId ?? createId("c");
    const updatedNoteIds: string[] = [];

    if (!target.clusterId) {
      target.clusterId = targetClusterId;
      updatedNoteIds.push(target.id);
    }

    for (const id of groupIds) {
      const b = this.bodies.get(id);
      if (!b) continue;
      if (b.clusterId && b.clusterId !== targetClusterId) {
        oldClusterIds.add(b.clusterId);
      }
      b.clusterId = targetClusterId;
      b.snapTargetX = b.x + dx;
      b.snapTargetY = b.y + dy;
      b.gatherSpring = false;
      b.vx *= match.edge === "overlap" ? 0.12 : 0.22;
      b.vy *= match.edge === "overlap" ? 0.12 : 0.22;
      updatedNoteIds.push(b.id);
    }

    if (oldClusterIds.size > 0) {
      for (const b of this.bodies.values()) {
        if (b.clusterId && oldClusterIds.has(b.clusterId)) {
          b.clusterId = targetClusterId;
          updatedNoteIds.push(b.id);
        }
      }
    }

    if (match.edge === "overlap" && match.overlapRect) {
      this.effects.push({
        type: "bond",
        x: match.overlapRect.x,
        y: match.overlapRect.y,
        w: match.overlapRect.w,
        h: match.overlapRect.h,
        age: 0,
        maxAge: 0.42,
      });
    } else {
      this.effects.push({
        type: "snap",
        x1: match.bx1,
        y1: match.by1,
        x2: match.bx2,
        y2: match.by2,
        age: 0,
        maxAge: 0.42,
      });
    }

    this.callbacks.onClusterChanged(
      updatedNoteIds,
      targetClusterId,
      Array.from(oldClusterIds),
    );
    this.callbacks.onSnap(intensity, source.id, target.id);
    this.pendingCommit = true;
  }
}
