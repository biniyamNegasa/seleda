import assert from "node:assert/strict";
import test from "node:test";
import {
  PaperPhysicsEngine,
  SEAM_GAP,
  type PhysicsCallbacks,
} from "../physics.ts";
import type { Note } from "../types.ts";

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
    gusts: 0,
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
    onFlickLaunch: () => {
      events.flicks++;
    },
    onSnap: () => {
      events.snaps++;
    },
    onPeel: () => {
      events.peels++;
    },
    onGust: () => {
      events.gusts++;
    },
  };
  return { callbacks, events };
}

test("idle engine reports anyMotion = false so rAF loop can sleep", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  engine.syncFromNotes([makeNote({ id: "a", x: 10, y: 20 })]);

  const anyMotion = engine.step(0.016, { x: 0, y: 0 });
  assert.equal(anyMotion, false);
});

test("clustered notes maintain exact relative offsets under Wind Gust and Breeze", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  const initialDx = 220 + SEAM_GAP;
  engine.syncFromNotes([
    makeNote({ id: "a", x: 0, y: 0, clusterId: "c1" }),
    makeNote({ id: "b", x: initialDx, y: 0, clusterId: "c1" }),
  ]);

  engine.applyWindGust(0, 0, 1, 0.2, 1.0, 900);
  for (let i = 0; i < 40; i++) {
    engine.step(0.016, { x: 0, y: 0 });
  }

  const aAfterGust = engine.bodies.get("a")!;
  const bAfterGust = engine.bodies.get("b")!;
  assert.ok(aAfterGust.x > 10, "Unpinned cluster should move on gust");
  assert.ok(
    Math.abs(bAfterGust.x - aAfterGust.x - initialDx) < 0.01,
    "Cluster seam X must stay locked during gust",
  );
  assert.ok(
    Math.abs(bAfterGust.y - aAfterGust.y) < 0.01,
    "Cluster seam Y must stay locked during gust",
  );

  // Now enable Breeze mode and step 60 frames
  engine.breezeEnabled = true;
  for (let i = 0; i < 60; i++) {
    engine.step(0.016, { x: 0, y: 0 });
  }

  const aAfterBreeze = engine.bodies.get("a")!;
  const bAfterBreeze = engine.bodies.get("b")!;
  assert.ok(
    Math.abs(bAfterBreeze.x - aAfterBreeze.x - initialDx) < 0.01,
    "Cluster seam X must stay locked during Breeze mode",
  );
  assert.ok(
    Math.abs(bAfterBreeze.y - aAfterBreeze.y) < 0.01,
    "Cluster seam Y must stay locked during Breeze mode",
  );
});

test("a pinned member anchors its entire cluster against Wind Gust and Breeze", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  engine.syncFromNotes([
    makeNote({ id: "pinned", x: 0, y: 0, pinned: true, clusterId: "c1" }),
    makeNote({ id: "unpinned", x: 226, y: 0, pinned: false, clusterId: "c1" }),
  ]);

  engine.applyWindGust(0, 0, 1, 0, 1.2, 900);
  engine.breezeEnabled = true;
  for (let i = 0; i < 30; i++) {
    engine.step(0.016, { x: 0, y: 0 });
  }

  assert.equal(engine.bodies.get("pinned")!.x, 0);
  assert.equal(engine.bodies.get("unpinned")!.x, 226);
});

test("group magnetic match rejects snaps that would overlap a sibling onto another note", () => {
  const { callbacks } = makeCallbacks();
  const engine = new PaperPhysicsEngine(callbacks);
  // Dragged cluster: left (0,0) + right (226,0).
  // Target note at (236, 138) is below `right`, while an obstacle sits at (0, 138) directly under `left`.
  // Wait: place obstacle right where sibling `right` would land if `left` snaps above `target`.
  engine.syncFromNotes([
    makeNote({ id: "g1", x: 0, y: 0, width: 220, clusterId: "cg" }),
    makeNote({ id: "g2", x: 226, y: 0, width: 220, clusterId: "cg" }),
    // Target directly below g1 within snap preview distance (h=132 -> aB=132, bT=150 -> gap=18)
    makeNote({ id: "target", x: 0, y: 150, width: 220, clusterId: null }),
    // Obstacle overlapping where g2 would land (226, 12) when g1 snaps to y = 150 - 132 - 6 = 12
    makeNote({ id: "obstacle", x: 226, y: 40, width: 220, clusterId: null }),
  ]);

  const match = engine.findGroupMagneticMatch(new Set(["g1", "g2"]));
  assert.equal(
    match,
    null,
    "Should reject snap when sibling g2 would collide with obstacle",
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
