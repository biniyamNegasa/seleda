import { createId, type ClusterMeta, type Note } from "../types.ts";
import { findGroupMagneticMatch, findMagneticMatch } from "./geometry.ts";
import { computeGroupByTonePlan } from "./group-color.ts";
import {
  CLUSTER_DAMPING,
  CLUSTER_STIFFNESS,
  DRAG_PER_16MS,
  GATHER_SPRING_DAMPING,
  GATHER_SPRING_STIFFNESS,
  SNAP_CAPTURE_RADIUS,
  SNAP_SPRING_DAMPING,
  SNAP_SPRING_STIFFNESS,
  type ActiveDrag,
  type AirEffect,
  type BodyState,
  type MagneticCandidate,
  type PhysicsCallbacks,
  type PositionCommit,
} from "./types.ts";

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function clearSpring(b: BodyState): void {
  b.snapTargetX = null;
  b.snapTargetY = null;
  b.gatherSpring = false;
}

function zeroMotion(b: BodyState): void {
  b.vx = 0;
  b.vy = 0;
  b.z = 0;
  b.vz = 0;
  b.rx = 0;
  b.ry = 0;
  b.flutterYaw = 0;
  clearSpring(b);
}

function applyVelocityTilt(
  b: BodyState,
  dt: number,
  kx: number,
  ky: number,
  maxRx: number,
  maxRy: number,
  rate: number,
): void {
  const lerp = Math.min(1, dt * rate);
  b.rx += (clamp(-b.vy * kx, -maxRx, maxRx) - b.rx) * lerp;
  b.ry += (clamp(b.vx * ky, -maxRy, maxRy) - b.ry) * lerp;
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

  private reconcileNotes(notes: Note[], forceReset: boolean): void {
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
        if (typeof note.height === "number") existing.h = note.height;
        if (forceReset) {
          existing.x = note.x;
          existing.y = note.y;
          existing.snapCooldown = 0;
          zeroMotion(existing);
        } else {
          const isMoving =
            this.activeDrag?.leadId === note.id ||
            this.activeDrag?.siblings.has(note.id) ||
            Math.hypot(existing.vx, existing.vy) > 6 ||
            existing.snapTargetX !== null;
          if (!isMoving) {
            existing.x = note.x;
            existing.y = note.y;
          }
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
          h: typeof note.height === "number" ? note.height : 132,
          tone: note.tone,
          pinned: note.pinned,
          clusterId: note.clusterId,
          flutterPhase: Math.random() * Math.PI * 2,
          snapCooldown: 0,
          snapTargetX: null,
          snapTargetY: null,
          gatherSpring: false,
        });
      }
    }
    for (const id of this.bodies.keys()) {
      if (!seen.has(id)) this.bodies.delete(id);
    }
  }

  public syncFromNotes(notes: Note[]): void {
    this.reconcileNotes(notes, false);
  }

  public resetToNotes(notes: Note[]): void {
    this.activeDrag = null;
    this.activeCue = null;
    this.effects = [];
    this.pendingCommit = false;
    this.reconcileNotes(notes, true);
  }

  public updateBodyDimensions(id: string, w: number, h: number): void {
    const body = this.bodies.get(id);
    if (!body) return;
    if (w > 20) body.w = w;
    if (h > 20) body.h = h;
  }

  public getPositionsSnapshot(): PositionCommit[] {
    return Array.from(this.bodies.values(), (b) => ({
      id: b.id,
      x: Math.round(b.x * 10) / 10,
      y: Math.round(b.y * 10) / 10,
      clusterId: b.clusterId,
    }));
  }

  public flushCommit(): void {
    if (this.pendingCommit) {
      this.pendingCommit = false;
      this.callbacks.onCommitPositions(this.getPositionsSnapshot());
    }
  }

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

  public nudgeNotes(ids: string[], dx: number, dy: number): void {
    const groupSet = new Set<string>();
    for (const id of ids) {
      const body = this.bodies.get(id);
      if (!body) continue;
      groupSet.add(body.id);
      if (body.clusterId) {
        for (const other of this.bodies.values()) {
          if (other.clusterId === body.clusterId) groupSet.add(other.id);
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
      clearSpring(m);
      updates.push({ id: m.id, x: m.x, y: m.y });
    }

    if (groupSet.size === 1) {
      const only = this.bodies.get(ids[0]);
      if (only) {
        const match = this.findMagneticMatch(only, groupSet, groupSet);
        if (match && match.gap <= SNAP_CAPTURE_RADIUS) {
          this.commitGroupSnap(groupSet, match, 0.7);
          return;
        }
      }
    }
    this.callbacks.onCommitPositions(updates);
  }

  public nudgeNote(id: string, dx: number, dy: number): void {
    this.nudgeNotes([id], dx, dy);
  }

  public groupByTone(
    viewportCenter: { x: number; y: number },
    existingClusters: Record<string, ClusterMeta> = {},
  ): number {
    this.activeDrag = null;
    this.activeCue = null;

    const allBodies = Array.from(this.bodies.values());
    const plan = computeGroupByTonePlan(allBodies, viewportCenter, existingClusters);
    if (!plan) return 0;

    let movedCount = 0;
    const layoutUpdates: PositionCommit[] = [];

    for (const body of allBodies) {
      const target = plan.targets.get(body.id);
      if (!target) continue;

      const wasPreserved = Boolean(body.clusterId && plan.preservedClusterIds.has(body.clusterId));
      body.clusterId = target.clusterId;

      const dist = Math.hypot(target.x - body.x, target.y - body.y);
      if (!wasPreserved && dist > 2 && !body.pinned) {
        movedCount++;
        if (this.reducedMotion) {
          body.x = target.x;
          body.y = target.y;
          zeroMotion(body);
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
      } else if (!wasPreserved) {
        clearSpring(body);
      }

      layoutUpdates.push({ id: body.id, x: target.x, y: target.y, clusterId: target.clusterId });
    }

    this.callbacks.onGroupLayout?.(layoutUpdates, plan.nextClusters);
    this.callbacks.onGather?.(movedCount);
    this.pendingCommit = true;
    return movedCount;
  }

  public glideNotesTo(
    placements: Array<{ id: string; x: number; y: number; angle?: number }>,
  ): void {
    let anyMoved = false;
    for (const p of placements) {
      const body = this.bodies.get(p.id);
      if (!body) continue;
      if (typeof p.angle === "number") body.angle = p.angle;
      const dist = Math.hypot(p.x - body.x, p.y - body.y);
      if (dist < 1) {
        body.x = p.x;
        body.y = p.y;
        clearSpring(body);
        continue;
      }
      anyMoved = true;
      if (this.reducedMotion) {
        body.x = p.x;
        body.y = p.y;
        zeroMotion(body);
      } else {
        body.snapTargetX = p.x;
        body.snapTargetY = p.y;
        body.gatherSpring = true;
        const ux = (p.x - body.x) / dist;
        const uy = (p.y - body.y) / dist;
        const kick = Math.min(360, dist * 0.9);
        body.vx = ux * kick;
        body.vy = uy * kick;
        body.z = Math.max(body.z, Math.min(0.45, 0.16 + dist / 1100));
        body.vz = 0.3;
      }
    }
    if (anyMoved) {
      this.pendingCommit = true;
    }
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
    clearSpring(body);

    const isMultiSelect = Boolean(
      extraSelectedIds && extraSelectedIds.size > 1 && extraSelectedIds.has(noteId),
    );
    let peeled = false;
    if (altKey && body.clusterId && !isMultiSelect) {
      this.peelBodyFromCluster(body);
      peeled = true;
    }

    const followIds = new Set<string>();
    const addCluster = (cid: string | null) => {
      if (!cid) return;
      for (const o of this.bodies.values()) {
        if (o.id !== body.id && o.clusterId === cid) followIds.add(o.id);
      }
    };
    addCluster(body.clusterId);
    if (isMultiSelect && extraSelectedIds) {
      for (const selId of extraSelectedIds) {
        if (selId === body.id) continue;
        const selBody = this.bodies.get(selId);
        if (!selBody) continue;
        followIds.add(selId);
        addCluster(selBody.clusterId);
      }
    }

    const siblings = new Map<string, { offsetX: number; offsetY: number; isClusterSibling: boolean }>();
    for (const id of followIds) {
      const other = this.bodies.get(id);
      if (!other) continue;
      clearSpring(other);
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
    const lead = drag ? this.bodies.get(drag.leadId) : null;
    if (!drag || !lead) return;

    const now = performance.now();
    const prev = drag.samples[drag.samples.length - 1];
    const dt = Math.max(4, now - prev.t) / 1000;
    lead.x = worldX - drag.grabOffsetX;
    lead.y = worldY - drag.grabOffsetY;
    lead.vx = (worldX - prev.x) / dt;
    lead.vy = (worldY - prev.y) / dt;

    drag.samples.push({ x: worldX, y: worldY, t: now });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 85) drag.samples.shift();

    if (!drag.multiSelect && drag.siblings.size > 0 && !drag.peeled && lead.clusterId) {
      const speed = Math.hypot(lead.vx, lead.vy);
      const totalDist = Math.hypot(worldX - drag.startWorldX, worldY - drag.startWorldY);
      let maxLag = 0;
      let hasPinnedSibling = false;
      for (const [sibId, off] of drag.siblings) {
        const sib = this.bodies.get(sibId);
        if (!sib) continue;
        maxLag = Math.max(maxLag, Math.hypot(lead.x + off.offsetX - sib.x, lead.y + off.offsetY - sib.y));
        if (sib.pinned) hasPinnedSibling = true;
      }
      if ((speed > 1450 && totalDist > 48 && maxLag > 34) || (hasPinnedSibling && maxLag > 64)) {
        this.peelBodyFromCluster(lead);
        drag.siblings.clear();
        drag.peeled = true;
      }
    }
  }

  public endDrag(): void {
    const drag = this.activeDrag;
    this.activeDrag = null;
    const lead = drag ? this.bodies.get(drag.leadId) : null;
    if (!drag || !lead) return;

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

    const speed = Math.hypot(vx, vy);
    const clampedSpeed = Math.min(speed, 2300);
    if (speed > 2300) {
      vx *= 2300 / speed;
      vy *= 2300 / speed;
    }

    const groupIds = new Set<string>([lead.id, ...drag.siblings.keys()]);
    const anyPinned =
      lead.pinned || Array.from(drag.siblings.keys()).some((id) => this.bodies.get(id)?.pinned);

    if (clampedSpeed < 450 && !drag.multiSelect) {
      const match = this.findGroupMagneticMatch(groupIds);
      if (match && (match.edge === "overlap" || (clampedSpeed < 220 && match.gap <= SNAP_CAPTURE_RADIUS))) {
        this.commitGroupSnap(groupIds, match, 0.78);
        this.activeCue = null;
        return;
      }
    }

    if (clampedSpeed >= 180 && !anyPinned) {
      const launch = (b: BodyState, bvx: number, bvy: number, z: number, vz: number) => {
        b.vx = bvx;
        b.vy = bvy;
        if (!this.reducedMotion) {
          b.z = Math.max(b.z, z);
          b.vz = vz;
        }
      };
      if (drag.siblings.size === 0) {
        launch(lead, vx, vy, Math.min(0.95, 0.35 + clampedSpeed / 2200), Math.min(1.4, 0.35 + clampedSpeed / 1200));
        this.callbacks.onFlickLaunch(lead.id, clampedSpeed);
      } else {
        launch(lead, vx * 0.56, vy * 0.56, 0.32, 0.25);
        for (const [sibId, off] of drag.siblings) {
          const b = this.bodies.get(sibId);
          if (!b) continue;
          if (off.isClusterSibling) {
            b.x = lead.x + off.offsetX;
            b.y = lead.y + off.offsetY;
          }
          launch(b, vx * 0.56, vy * 0.56, 0.32, 0.25);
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
        const tx = lead.x + off.offsetX;
        const ty = lead.y + off.offsetY;
        if (Math.hypot(tx - sib.x, ty - sib.y) > 0.75) {
          sib.snapTargetX = tx;
          sib.snapTargetY = ty;
          sib.gatherSpring = false;
          sib.vx *= 0.35;
          sib.vy *= 0.35;
          anySpringSettling = true;
        } else {
          sib.x = tx;
          sib.y = ty;
          sib.vx = 0;
          sib.vy = 0;
        }
      }
      if (anySpringSettling) this.pendingCommit = true;
      else this.callbacks.onCommitPositions(this.getPositionsSnapshot());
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

    const remaining = Array.from(this.bodies.values()).filter((b) => b.clusterId === oldClusterId);
    if (remaining.length <= 1) {
      for (const r of remaining) r.clusterId = null;
      this.callbacks.onClusterChanged([body.id, ...remaining.map((r) => r.id)], null, [oldClusterId]);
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
    const dt = clamp(dtSec, 0.001, 0.04);
    this.time += dt;
    let anyMotion = false;
    const drag = this.activeDrag;

    if (drag) {
      anyMotion = true;
      const lead = this.bodies.get(drag.leadId);
      if (lead) {
        lead.z += ((this.reducedMotion ? 0.15 : 0.48) - lead.z) * Math.min(1, dt * 16);
        lead.vz = 0;
        if (!this.reducedMotion) applyVelocityTilt(lead, dt, 0.007, 0.009, 10, 14, 14);

        for (const [sibId, offset] of drag.siblings) {
          const sib = this.bodies.get(sibId);
          if (!sib) continue;
          if (sib.pinned) {
            sib.z *= 1 - Math.min(1, dt * 12);
            continue;
          }
          sib.vx += ((lead.x + offset.offsetX - sib.x) * CLUSTER_STIFFNESS - sib.vx * CLUSTER_DAMPING) * dt;
          sib.vy += ((lead.y + offset.offsetY - sib.y) * CLUSTER_STIFFNESS - sib.vy * CLUSTER_DAMPING) * dt;
          sib.x += sib.vx * dt;
          sib.y += sib.vy * dt;
          sib.z += ((this.reducedMotion ? 0.12 : 0.36) - sib.z) * Math.min(1, dt * 12);
          if (!this.reducedMotion) applyVelocityTilt(sib, dt, 0.006, 0.008, 8, 11, 12);
        }

        this.activeCue = drag.multiSelect
          ? null
          : this.findGroupMagneticMatch(new Set<string>([lead.id, ...drag.siblings.keys()]));
      }
    } else {
      this.activeCue = null;
    }

    let anyFreeGliding = false;
    const dragFactor = Math.pow(DRAG_PER_16MS, dt * 60);

    for (const body of this.bodies.values()) {
      if (body.snapCooldown > 0) {
        body.snapCooldown = Math.max(0, body.snapCooldown - dt);
        anyMotion = true;
      }
      if (drag && (drag.leadId === body.id || drag.siblings.has(body.id))) continue;

      if (body.snapTargetX !== null && body.snapTargetY !== null) {
        const dx = body.snapTargetX - body.x;
        const dy = body.snapTargetY - body.y;
        const k = body.gatherSpring ? GATHER_SPRING_STIFFNESS : SNAP_SPRING_STIFFNESS;
        const c = body.gatherSpring ? GATHER_SPRING_DAMPING : SNAP_SPRING_DAMPING;
        body.vx += (dx * k - body.vx * c) * dt;
        body.vy += (dy * k - body.vy * c) * dt;
        body.x += body.vx * dt;
        body.y += body.vy * dt;

        const dist = Math.hypot(dx, dy);
        const lerp = Math.min(1, dt * 14);
        if (!this.reducedMotion && body.gatherSpring) {
          body.z += (Math.min(0.5, dist / 520) - body.z) * lerp;
          applyVelocityTilt(body, dt, 0.008, 0.01, 10, 14, 14);
        } else {
          body.z *= 1 - lerp;
          body.rx *= 1 - lerp;
          body.ry *= 1 - lerp;
        }

        if (dist < 0.6 && Math.hypot(body.vx, body.vy) < 6) {
          body.x = body.snapTargetX;
          body.y = body.snapTargetY;
          zeroMotion(body);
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
        if (speed > 10 || body.z > 0.01) anyFreeGliding = true;

        body.x += body.vx * dt;
        body.y += body.vy * dt;
        body.vx *= dragFactor;
        body.vy *= dragFactor;

        if (!this.reducedMotion) {
          body.vz += (Math.min(1.6, speed * 0.0014) - 2.65) * dt;
          body.z += body.vz * dt;
          if (body.z <= 0) {
            body.z = 0;
            body.vz = body.vz < -0.9 && speed > 90 ? -body.vz * 0.16 : 0;
          } else if (body.z > 1.0) {
            body.z = 1.0;
            if (body.vz > 0) body.vz *= 0.4;
          }
          applyVelocityTilt(body, dt, 0.009, 0.011, 10, 14, 11);
        } else {
          body.z = 0;
          body.vz = 0;
          body.rx = 0;
          body.ry = 0;
        }

        if (!body.clusterId && body.snapCooldown <= 0 && speed > 18 && speed < 1180) {
          const exclude = new Set([body.id]);
          const match = this.findMagneticMatch(body, exclude, exclude);
          if (match) {
            if (!this.activeCue || match.strength > this.activeCue.strength) this.activeCue = match;
            const canCatch =
              match.edge === "overlap"
                ? speed <= 320 || match.strength >= 0.72
                : match.gap <= SNAP_CAPTURE_RADIUS + 4;
            if (canCatch) {
              this.commitGroupSnap(exclude, match, clamp(0.55 + speed / 1200, 0.45, 1));
              continue;
            }
          }
        }

        if (speed <= 4.5 && body.z <= 0.004 && Math.abs(body.vz) <= 0.05) {
          body.vx = 0;
          body.vy = 0;
          body.z = 0;
          body.vz = 0;
          if (!body.clusterId && body.snapCooldown <= 0) {
            const exclude = new Set([body.id]);
            const landing = this.findMagneticMatch(body, exclude, exclude);
            if (landing && landing.edge === "overlap") this.commitGroupSnap(exclude, landing, 0.72);
          }
        }
      } else if (Math.abs(body.rx) > 0.05 || Math.abs(body.ry) > 0.05 || Math.abs(body.flutterYaw) > 0.05) {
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

    if (this.effects.length > 0) {
      anyMotion = true;
      for (let i = this.effects.length - 1; i >= 0; i--) {
        const eff = this.effects[i];
        eff.age += dt;
        if (eff.type === "swoop") {
          eff.x += eff.vx * dt;
          eff.y += eff.vy * dt;
        }
        if (eff.age >= eff.maxAge) this.effects.splice(i, 1);
      }
    }

    if (this.pendingCommit && !drag && !anyFreeGliding) {
      this.pendingCommit = false;
      this.callbacks.onCommitPositions(this.getPositionsSnapshot());
    }

    return anyMotion;
  }

  public findGroupMagneticMatch(groupIds: ReadonlySet<string>): MagneticCandidate | null {
    return findGroupMagneticMatch(this.bodies, groupIds);
  }

  public findMagneticMatch(
    source: BodyState,
    excludeIds: ReadonlySet<string>,
    groupIds: ReadonlySet<string> = excludeIds,
  ): MagneticCandidate | null {
    return findMagneticMatch(this.bodies, source, excludeIds, groupIds);
  }

  private commitGroupSnap(
    groupIds: ReadonlySet<string>,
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
      if (b.clusterId && b.clusterId !== targetClusterId) oldClusterIds.add(b.clusterId);
      b.clusterId = targetClusterId;
      b.snapTargetX = b.x + dx;
      b.snapTargetY = b.y + dy;
      b.gatherSpring = false;
      const damp = match.edge === "overlap" ? 0.12 : 0.22;
      b.vx *= damp;
      b.vy *= damp;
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

    this.effects.push(
      match.edge === "overlap" && match.overlapRect
        ? { type: "bond", ...match.overlapRect, age: 0, maxAge: 0.42 }
        : { type: "snap", x1: match.bx1, y1: match.by1, x2: match.bx2, y2: match.by2, age: 0, maxAge: 0.42 },
    );

    this.callbacks.onClusterChanged(updatedNoteIds, targetClusterId, Array.from(oldClusterIds));
    this.callbacks.onSnap(intensity, source.id, target.id);
    this.pendingCommit = true;
  }
}
