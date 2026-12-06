import { createId, type Note } from "./types.ts";

export const SNAP_PREVIEW_RADIUS = 48;
export const SNAP_CAPTURE_RADIUS = 28;
export const SEAM_GAP = 6;

const DRAG_PER_16MS = 0.945;
const CLUSTER_STIFFNESS = 240;
const CLUSTER_DAMPING = 22;
const SNAP_SPRING_STIFFNESS = 340;
const SNAP_SPRING_DAMPING = 26;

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
  pinned: boolean;
  clusterId: string | null;
  flutterPhase: number;
  snapCooldown: number;
  /** Spring settle target after a magnetic snap or cluster settle */
  snapTargetX: number | null;
  snapTargetY: number | null;
}

export interface MagneticCandidate {
  sourceId: string;
  targetId: string;
  edge: "left" | "right" | "top" | "bottom";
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
      type: "peel";
      x: number;
      y: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "gust";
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
  onFlickLaunch: (noteId: string, speed: number) => void;
  onSnap: (intensity: number, sourceId: string, targetId: string) => void;
  onPeel: (noteId: string) => void;
  onGust: (strength: number) => void;
}

export function computePaperShadow(z: number, isNight: boolean): string {
  const clamped = Math.max(0, Math.min(1.15, z));
  const rgb = isNight ? "8, 6, 4" : "58, 44, 28";
  const lx = isNight ? 0.25 : 1.0;
  const ly = isNight ? 1.35 : 1.15;

  // Tight contact shadow that softens as paper lifts
  const contactAlpha = (isNight ? 0.34 : 0.11) * Math.max(0.18, 1 - clamped * 0.72);
  const contactBlur = 2 + clamped * 4;
  const contactY = 1 + clamped * 2;

  // Directional soft elevated shadow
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
  public breezeEnabled = false;
  public reducedMotion = false;
  public time = 0;

  private breezeStreamTimer = 0;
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
        existing.w = note.width;
        // Only overwrite x/y if not actively being dragged or gliding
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
        this.bodies.set(note.id, {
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
          pinned: note.pinned,
          clusterId: note.clusterId,
          flutterPhase: Math.random() * Math.PI * 2,
          snapCooldown: 0,
          snapTargetX: null,
          snapTargetY: null,
        });
      }
    }

    for (const id of this.bodies.keys()) {
      if (!seen.has(id)) {
        this.bodies.delete(id);
      }
    }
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

  /** Immediately commits any uncommitted positions (e.g., when turning off Breeze or switching boards). */
  public flushCommit(): void {
    if (this.pendingCommit) {
      this.pendingCommit = false;
      this.commitAllPositions();
    }
  }

  /** Soft toss-in lift when creating a brand new note. */
  public tossInNote(id: string): void {
    const body = this.bodies.get(id);
    if (!body) return;
    if (!this.reducedMotion) {
      body.z = 0.55;
      body.vz = -0.5;
      body.ry = -6;
      body.rx = 4;
    }
  }

  /** Keyboard nudge for accessibility; supports single or multi-selected notes and checks magnetic snap. */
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

    // Collect cluster siblings for lead note
    const followIds = new Set<string>();
    if (body.clusterId) {
      for (const other of this.bodies.values()) {
        if (other.id !== body.id && other.clusterId === body.clusterId) {
          followIds.add(other.id);
        }
      }
    }

    // If multi-selecting, also include all other selected notes & their cluster siblings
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
    // Keep last ~85ms of samples
    while (drag.samples.length > 2 && now - drag.samples[0].t > 85) {
      drag.samples.shift();
    }

    // Firm-tug peel check when dragging a single note in a cluster (not multi-select)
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

    // Compute release velocity from recent samples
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

    // Check immediate magnetic snap on gentle drop (when not multi-selecting unrelated notes)
    if (clampedSpeed < 220 && !drag.multiSelect) {
      const match = this.findGroupMagneticMatch(groupIds);
      if (match && match.gap <= SNAP_CAPTURE_RADIUS) {
        this.commitGroupSnap(groupIds, match, 0.78);
        this.activeCue = null;
        return;
      }
    }

    // Launch into aerodynamic flight (don't tear a cluster away from a pinned member)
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
        // Snap siblings into exact relative alignment before launching so cluster seams stay crisp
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
            // Pull slightly closer toward exact seam offset while gliding together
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
        // Spring-settle lagging siblings cleanly back to their exact offset relative to lead
        const targetX = lead.x + off.offsetX;
        const targetY = lead.y + off.offsetY;
        if (Math.hypot(targetX - sib.x, targetY - sib.y) > 0.75) {
          sib.snapTargetX = targetX;
          sib.snapTargetY = targetY;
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
    // Give a gentle pop-away nudge so the peel feels tactile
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

  /** Groups non-dragged bodies by clusterId (singletons for unclustered notes) so clusters move cohesively. */
  private buildCohesiveGroups(drag: ActiveDrag | null): BodyState[][] {
    const clustered = new Map<string, BodyState[]>();
    const groups: BodyState[][] = [];

    for (const body of this.bodies.values()) {
      if (drag && (drag.leadId === body.id || drag.siblings.has(body.id))) {
        continue;
      }
      if (body.clusterId) {
        const list = clustered.get(body.clusterId);
        if (list) list.push(body);
        else clustered.set(body.clusterId, [body]);
      } else {
        groups.push([body]);
      }
    }

    for (const list of clustered.values()) {
      groups.push(list);
    }
    return groups;
  }

  public applyWindGust(
    originX: number,
    originY: number,
    dirX: number,
    dirY: number,
    strength = 1.0,
    corridorRadius = 900,
  ): void {
    const len = Math.hypot(dirX, dirY) || 1;
    const ux = dirX / len;
    const uy = dirY / len;
    const s = Math.max(0.35, Math.min(1.5, strength));

    const groups = this.buildCohesiveGroups(this.activeDrag);
    let movedAny = false;

    for (const group of groups) {
      // If any sheet in a cluster is pinned, the cluster stays anchored!
      if (group.some((b) => b.pinned)) continue;

      let cx = 0;
      let cy = 0;
      for (const b of group) {
        cx += b.x + b.w * 0.5;
        cy += b.y + b.h * 0.5;
      }
      cx /= group.length;
      cy /= group.length;

      const dist = Math.hypot(cx - originX, cy - originY);
      const falloff =
        corridorRadius > 0 ? Math.max(0.28, 1 - dist / (corridorRadius * 1.6)) : 1;

      const massFactor = group.length > 1 ? 0.55 : 1.0;
      const impulse = (520 + Math.random() * 240) * s * falloff * massFactor;
      const jitter = (Math.random() - 0.5) * 90;
      const dvx = ux * impulse - uy * jitter;
      const dvy = uy * impulse + ux * jitter;

      for (const body of group) {
        body.vx += dvx;
        body.vy += dvy;
        body.snapTargetX = null;
        body.snapTargetY = null;

        if (!this.reducedMotion) {
          body.z = Math.max(body.z, 0.25 + 0.35 * s * massFactor);
          body.vz = Math.max(body.vz, 0.45 * s * massFactor);
        }
      }
      movedAny = true;
    }

    if (movedAny) {
      this.pendingCommit = true;
    }

    // Spawn graceful Canvas 2D air streamlines
    if (!this.reducedMotion) {
      const count = Math.round(9 + s * 6);
      const perpX = -uy;
      const perpY = ux;
      for (let i = 0; i < count; i++) {
        const spread = (Math.random() - 0.5) * 620;
        const back = -240 - Math.random() * 180;
        this.effects.push({
          type: "gust",
          x: originX + ux * back + perpX * spread,
          y: originY + uy * back + perpY * spread,
          vx: ux * (780 + Math.random() * 440) * s,
          vy: uy * (780 + Math.random() * 440) * s,
          length: 90 + Math.random() * 110,
          age: 0,
          maxAge: 0.55 + Math.random() * 0.32,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    this.callbacks.onGust(Math.min(1, s));
  }

  public step(dtSec: number, viewportCenterWorld?: { x: number; y: number }): boolean {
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

    // 2. Ambient Breeze mode (clusters drift together cohesively!)
    if (this.breezeEnabled && !this.reducedMotion) {
      anyMotion = true;
      const windX =
        34 + 22 * Math.sin(this.time * 0.68) + 12 * Math.cos(this.time * 1.75);
      const windY =
        -8 + 16 * Math.cos(this.time * 0.52) + 8 * Math.sin(this.time * 1.35);

      let cxSum = 0;
      let cySum = 0;
      let count = 0;
      for (const b of this.bodies.values()) {
        cxSum += b.x;
        cySum += b.y;
        count++;
      }
      const centerX = viewportCenterWorld?.x ?? (count ? cxSum / count : 0);
      const centerY = viewportCenterWorld?.y ?? (count ? cySum / count : 0);

      const groups = this.buildCohesiveGroups(drag);
      for (const group of groups) {
        const anchored = group.some((b) => b.pinned);
        if (anchored) {
          for (const body of group) {
            body.flutterYaw = Math.sin(this.time * 5.2 + body.flutterPhase) * 0.35;
          }
          continue;
        }

        // Compute shared group centroid & phase so clustered notes stay snapped together
        let gx = 0;
        let gy = 0;
        for (const b of group) {
          gx += b.x;
          gy += b.y;
        }
        gx /= group.length;
        gy /= group.length;

        const groupPhase = group[0].flutterPhase;
        const mass = group.length > 1 ? 0.38 : 1.0;
        const localGust = 0.72 + 0.35 * Math.sin(this.time * 1.4 + groupPhase);

        let dvx = windX * localGust * mass * dt * 1.2;
        let dvy = windY * localGust * mass * dt * 1.2;

        // Soft invisible desk-edge return breeze if drifting far from view
        const dxCenter = gx - centerX;
        const dyCenter = gy - centerY;
        const distCenter = Math.hypot(dxCenter, dyCenter);
        if (distCenter > 880) {
          const pull = (distCenter - 880) * 0.45 * mass;
          dvx -= (dxCenter / distCenter) * pull * dt;
          dvy -= (dyCenter / distCenter) * pull * dt;
        }

        for (const body of group) {
          body.vx += dvx;
          body.vy += dvy;

          const phase = body.flutterPhase;
          const flutterTargetZ =
            (0.055 + 0.045 * Math.sin(this.time * 2.1 + phase)) * mass;
          if (body.z < flutterTargetZ) {
            body.z += (flutterTargetZ - body.z) * Math.min(1, dt * 4);
          }
          body.flutterYaw = Math.sin(this.time * 2.6 + phase) * 1.15 * mass;
          body.rx +=
            (Math.sin(this.time * 3.1 + phase) * 2.4 * mass - body.rx) *
            Math.min(1, dt * 6);
          body.ry +=
            (Math.cos(this.time * 2.5 + phase) * 3.0 * mass - body.ry) *
            Math.min(1, dt * 6);
        }
        this.pendingCommit = true;
      }

      // Spawn subtle ambient breeze streamlines
      this.breezeStreamTimer -= dt;
      if (this.breezeStreamTimer <= 0 && viewportCenterWorld) {
        this.breezeStreamTimer = 0.36 + Math.random() * 0.32;
        this.effects.push({
          type: "gust",
          x: viewportCenterWorld.x - 540 + (Math.random() - 0.5) * 320,
          y: viewportCenterWorld.y + (Math.random() - 0.5) * 580,
          vx: windX * 4.5 + 140,
          vy: windY * 4.5,
          length: 75 + Math.random() * 70,
          age: 0,
          maxAge: 1.35 + Math.random() * 0.65,
          phase: Math.random() * Math.PI * 2,
        });
      }
    }

    // 3. Free-flight aerodynamics, gravity, snap springs, and mid-flight magnetic catch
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

      // Spring settle into a snapped or aligned position
      if (body.snapTargetX !== null && body.snapTargetY !== null) {
        const dx = body.snapTargetX - body.x;
        const dy = body.snapTargetY - body.y;
        const ax = dx * SNAP_SPRING_STIFFNESS - body.vx * SNAP_SPRING_DAMPING;
        const ay = dy * SNAP_SPRING_STIFFNESS - body.vy * SNAP_SPRING_DAMPING;
        body.vx += ax * dt;
        body.vy += ay * dt;
        body.x += body.vx * dt;
        body.y += body.vy * dt;
        body.z += (0 - body.z) * Math.min(1, dt * 14);
        body.rx += (0 - body.rx) * Math.min(1, dt * 14);
        body.ry += (0 - body.ry) * Math.min(1, dt * 14);

        if (Math.hypot(dx, dy) < 0.45 && Math.hypot(body.vx, body.vy) < 4) {
          body.x = body.snapTargetX;
          body.y = body.snapTargetY;
          body.vx = 0;
          body.vy = 0;
          body.z = 0;
          body.rx = 0;
          body.ry = 0;
          body.snapTargetX = null;
          body.snapTargetY = null;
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

        // Aerodynamic drag
        body.vx *= dragFactor;
        body.vy *= dragFactor;

        if (!this.reducedMotion) {
          const aeroLift = Math.min(1.6, speed * 0.0014);
          const gravity = 2.65;
          body.vz += (aeroLift - gravity) * dt;
          body.z += body.vz * dt;
          if (body.z <= 0) {
            body.z = 0;
            // Subtle damped paper micro-settle on brisk touchdown
            if (body.vz < -0.9 && speed > 90) {
              body.vz = -body.vz * 0.16;
            } else {
              body.vz = 0;
            }
          } else if (body.z > 1.0) {
            body.z = 1.0;
            if (body.vz > 0) body.vz *= 0.4;
          }

          // 3D banking tilt along velocity vector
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

        // Mid-flight magnetic catch for unclustered gliding notes
        if (!body.clusterId && body.snapCooldown <= 0 && speed > 18 && speed < 1180) {
          const exclude = new Set([body.id]);
          const match = this.findMagneticMatch(body, exclude, exclude);
          if (match) {
            if (!this.activeCue || match.strength > this.activeCue.strength) {
              this.activeCue = match;
            }
            if (match.gap <= SNAP_CAPTURE_RADIUS + 4) {
              const intensity = Math.max(0.45, Math.min(1, 0.55 + speed / 1200));
              this.commitSnap(body, match, intensity);
              continue;
            }
          }
        }

        // Snap cleanly to zero once settled
        if (!this.breezeEnabled && speed <= 4.5 && body.z <= 0.004 && Math.abs(body.vz) <= 0.05) {
          body.vx = 0;
          body.vy = 0;
          body.z = 0;
          body.vz = 0;
        }
      } else if (!this.breezeEnabled) {
        if (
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
    }

    // 4. Advance Canvas 2D visual effects
    if (this.effects.length > 0) {
      anyMotion = true;
      for (let i = this.effects.length - 1; i >= 0; i--) {
        const eff = this.effects[i];
        eff.age += dt;
        if (eff.type === "gust") {
          eff.x += eff.vx * dt;
          eff.y += eff.vy * dt;
        }
        if (eff.age >= eff.maxAge) {
          this.effects.splice(i, 1);
        }
      }
    }

    // 5. Commit settled positions back to React state / persistence
    if (this.pendingCommit && !drag && !anyFreeGliding && !this.breezeEnabled) {
      this.pendingCommit = false;
      this.commitAllPositions();
    }

    return anyMotion;
  }

  private commitAllPositions(): void {
    this.callbacks.onCommitPositions(this.getPositionsSnapshot());
  }

  public findGroupMagneticMatch(groupIds: Set<string>): MagneticCandidate | null {
    let best: MagneticCandidate | null = null;
    for (const id of groupIds) {
      const body = this.bodies.get(id);
      if (!body) continue;
      const cand = this.findMagneticMatch(body, groupIds, groupIds);
      if (cand && (!best || cand.gap < best.gap)) {
        best = cand;
      }
    }
    return best;
  }

  public findMagneticMatch(
    source: BodyState,
    excludeIds: Set<string>,
    groupIds: Set<string> = excludeIds,
  ): MagneticCandidate | null {
    let best: MagneticCandidate | null = null;

    const aL = source.x;
    const aR = source.x + source.w;
    const aT = source.y;
    const aB = source.y + source.h;

    for (const target of this.bodies.values()) {
      if (excludeIds.has(target.id)) continue;

      const bL = target.x;
      const bR = target.x + target.w;
      const bT = target.y;
      const bB = target.y + target.h;

      // Vertical overlap for left/right edge snaps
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

      // Horizontal overlap for top/bottom edge snaps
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

  /** Checks that shifting EVERY member of groupIds by (dx, dy) won't overlap any non-excluded note. */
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
      b.vx *= 0.22;
      b.vy *= 0.22;
      updatedNoteIds.push(b.id);
    }

    // Merge any other notes belonging to absorbed clusters
    if (oldClusterIds.size > 0) {
      for (const b of this.bodies.values()) {
        if (b.clusterId && oldClusterIds.has(b.clusterId)) {
          b.clusterId = targetClusterId;
          updatedNoteIds.push(b.id);
        }
      }
    }

    this.effects.push({
      type: "snap",
      x1: match.bx1,
      y1: match.by1,
      x2: match.bx2,
      y2: match.by2,
      age: 0,
      maxAge: 0.42,
    });

    this.callbacks.onClusterChanged(
      updatedNoteIds,
      targetClusterId,
      Array.from(oldClusterIds),
    );
    this.callbacks.onSnap(intensity, source.id, target.id);
    this.pendingCommit = true;
  }
}
