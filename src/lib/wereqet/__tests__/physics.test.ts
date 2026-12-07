import assert from "node:assert/strict";
import test from "node:test";
import {
  PaperPhysicsEngine,
  SEAM_GAP,
  type PhysicsCallbacks,
} from "../physics/index.ts";
import type { ClusterMeta, Note } from "../types.ts";

function makeNote(overrides: Partial<Note> & { id: string }): Note {
  return {
    text: "Note",
    x: 0,
    y: 0,
    width: 220,
    angle: 0,
    tone: "parchment",
    pinned: false,
    clusterId: null,
    zOrder: 1,
    createdAt: 1,
    ...overrides,
  };
}

function makeCallbacks() {
  const events = {
    commits: 0,
    snaps: 0,
    peels: 0,
    flicks: 0,
    gathers: 0,
    lastGroupClusters: {} as Record<string, ClusterMeta>,
    clusterChanges: [] as Array<{
      noteIds: string[];
      newClusterId: string | null;
      removed?: string[];
    }>,
  };
  const callbacks: PhysicsCallbacks = {
    onCommitPositions: () => {
      events.commits++;
    },
    onClusterChanged: (noteIds, newClusterId, removed) => {
      events.clusterChanges.push({ noteIds, newClusterId, removed });
    },
    onGroupLayout: (_updates, clusters) => {
      events.lastGroupClusters = clusters;
    },
    onFlickLaunch: () => {
      events.flicks++;
    },
    onSnap: () => {
      events.snaps++;
    },
    onPeel: () => {
      events.peels++;
    },
    onGather: () => {
      events.gathers++;
    },
  };
  return { callbacks, events };
}

test("idle engine reports anyMotion = false so rAF loop can sleep", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  engine.syncFromNotes([makeNote({ id: "a", x: 10, y: 20 })]);

  const anyMotion = engine.step(0.016);
  assert.equal(anyMotion, false);
});

test("dropping a note directly on top of another sticks them together in place", () => {
  const { callbacks, events } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  engine.syncFromNotes([
    makeNote({ id: "bottom", x: 100, y: 100, width: 220 }),
    makeNote({ id: "top", x: 148, y: 128, width: 220 }),
  ]);

  // Gently place "top" overlapping "bottom" and release
  engine.startDrag("top", 200, 160, false);
  engine.moveDrag(202, 162);
  engine.endDrag();

  const bottom = engine.bodies.get("bottom")!;
  const top = engine.bodies.get("top")!;
  assert.ok(top.clusterId !== null, "Overlapping notes should join a shared cluster");
  assert.equal(top.clusterId, bottom.clusterId, "Both notes must share the same clusterId");
  assert.equal(top.snapTargetX, top.x, "Stacked note should stay stuck right where dropped");
  assert.equal(top.snapTargetY, top.y, "Stacked note should stay stuck right where dropped");
  assert.equal(events.snaps, 1);
});

test("groupByTone preserves existing multi-note clusters and only groups lonely same-color notes", () => {
  const { callbacks, events } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  engine.syncFromNotes([
    // Existing mixed-color cluster — must stay completely untouched!
    makeNote({ id: "c-parch", x: 30, y: -146, tone: "parchment", clusterId: "c_desk" }),
    makeNote({ id: "c-butter", x: 256, y: -146, tone: "butter", clusterId: "c_desk" }),
    // Lonely Slate pair (one pinned anchor + one loose)
    makeNote({ id: "slate-pin", x: -360, y: 120, tone: "slate", pinned: true }),
    makeNote({ id: "slate-loose", x: 240, y: 120, tone: "slate", pinned: false }),
    // Lonely Butter pair (no pinned anchor)
    makeNote({ id: "butter-1", x: -400, y: -200, tone: "butter", pinned: false }),
    makeNote({ id: "butter-2", x: 400, y: 200, tone: "butter", pinned: false }),
    // Single lone Blush note — no partner, stays undisturbed
    makeNote({ id: "blush-solo", x: -500, y: 300, tone: "blush", pinned: false }),
  ]);

  const moved = engine.groupByTone(
    { x: 0, y: 0 },
    { c_desk: { id: "c_desk", label: "Studio Desk" } },
  );
  assert.equal(moved, 3, "Only the 3 unpinned lonely notes with partners should move");
  assert.equal(events.gathers, 1);

  for (let i = 0; i < 60; i++) {
    engine.step(0.016);
  }

  // Existing mixed-color cluster is 100% untouched
  const cParch = engine.bodies.get("c-parch")!;
  const cButter = engine.bodies.get("c-butter")!;
  assert.equal(cParch.clusterId, "c_desk");
  assert.equal(cButter.clusterId, "c_desk");
  assert.equal(cParch.x, 30);
  assert.equal(cParch.y, -146);
  assert.equal(cButter.x, 256);
  assert.equal(events.lastGroupClusters["c_desk"]?.label, "Studio Desk");

  // Lonely Slate loose note snaps beside pinned Slate anchor
  const slatePin = engine.bodies.get("slate-pin")!;
  const slateLoose = engine.bodies.get("slate-loose")!;
  assert.equal(slatePin.x, -360, "Pinned color anchor must not move X");
  assert.equal(slatePin.y, 120, "Pinned color anchor must not move Y");
  assert.equal(slateLoose.clusterId, slatePin.clusterId);
  assert.ok(slateLoose.clusterId !== null && slateLoose.clusterId !== "c_desk");
  assert.equal(Math.round(slateLoose.x), -360 + 220 + SEAM_GAP);
  assert.equal(events.lastGroupClusters[slatePin.clusterId!]?.label, "Slate");

  // Lonely Butter pair groups without stealing c-butter from Studio Desk
  const butter1 = engine.bodies.get("butter-1")!;
  const butter2 = engine.bodies.get("butter-2")!;
  assert.equal(butter1.clusterId, butter2.clusterId);
  assert.ok(butter1.clusterId !== null && butter1.clusterId !== "c_desk");
  assert.equal(events.lastGroupClusters[butter1.clusterId!]?.label, "Butter");

  // Single lone Blush note stays untouched
  const blushSolo = engine.bodies.get("blush-solo")!;
  assert.equal(blushSolo.clusterId, null);
  assert.equal(blushSolo.x, -500);
  assert.equal(blushSolo.y, 300);
});

test("resetToNotes immediately halts active gather/glide motion for Undo", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  const initial = [
    makeNote({ id: "a", x: -300, y: -100, tone: "butter" }),
    makeNote({ id: "b", x: 300, y: 100, tone: "butter" }),
  ];
  engine.syncFromNotes(initial);

  // Start brisk gather animation and advance a few frames so notes are mid-flight
  engine.groupByTone({ x: 0, y: 0 }, {});
  for (let i = 0; i < 5; i++) {
    engine.step(0.016);
  }
  assert.notEqual(engine.bodies.get("a")!.x, -300, "Note should be mid-flight");

  // Undo immediately mid-flight
  engine.resetToNotes(initial);
  const anyMotion = engine.step(0.016);

  assert.equal(anyMotion, false, "Undo reset should halt motion cleanly");
  assert.equal(engine.bodies.get("a")!.x, -300);
  assert.equal(engine.bodies.get("a")!.y, -100);
  assert.equal(engine.bodies.get("b")!.x, 300);
  assert.equal(engine.bodies.get("b")!.y, 100);
});

test("group magnetic edge-snap rejects snaps that would collide a non-overlapping sibling", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  // Dragged cluster: g1 at (0,0) + g2 at (226,0) (h=132 -> y=0..132).
  // Target sits below g1 at (0, 150) -> gap=18 (edge-snap shifts cluster dy=+12 -> g2 would land y=12..144).
  // Obstacle sits at (420, 138): not overlapping g2 (y=132 < 138) and horizontal overlap (26px) is below
  // the 32% edge-snap threshold, YET snapping g1 down by +12px would collide g2 into obstacle!
  engine.syncFromNotes([
    makeNote({ id: "g1", x: 0, y: 0, width: 220, clusterId: "cg" }),
    makeNote({ id: "g2", x: 226, y: 0, width: 220, clusterId: "cg" }),
    makeNote({ id: "target", x: 0, y: 150, width: 220, clusterId: null }),
    makeNote({ id: "obstacle", x: 420, y: 138, width: 220, clusterId: null }),
  ]);

  const match = engine.findGroupMagneticMatch(new Set(["g1", "g2"]));
  assert.equal(
    match,
    null,
    "Should reject edge-snap when non-overlapping sibling g2 would collide with obstacle",
  );
});

test("peeling one note from a 2-note cluster dissolves the cluster", () => {
  const { callbacks, events } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  engine.syncFromNotes([
    makeNote({ id: "a", x: 0, y: 0, clusterId: "c1" }),
    makeNote({ id: "b", x: 226, y: 0, clusterId: "c1" }),
  ]);

  engine.peelNote("a");
  assert.equal(engine.bodies.get("a")!.clusterId, null);
  assert.equal(engine.bodies.get("b")!.clusterId, null);
  assert.equal(events.peels, 1);
  assert.deepEqual(events.clusterChanges[0]?.removed, ["c1"]);
});
