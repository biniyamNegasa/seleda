import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCollapsedStacks,
  computeContentBounds,
  simplifyStrokePoints,
} from "../board-geometry.ts";
import { findMagneticMatch, rectsIntersect, SEAM_GAP, type BodyState } from "../physics/index.ts";
import type { Note } from "../types.ts";

function makeBody(id: string, x: number, y: number, w = 220, h = 132): BodyState {
  return {
    id,
    x,
    y,
    w,
    h,
    vx: 0,
    vy: 0,
    z: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    angle: 0,
    flutterYaw: 0,
    tone: "parchment",
    pinned: false,
    clusterId: null,
    flutterPhase: 0,
    snapCooldown: 0,
    snapTargetX: null,
    snapTargetY: null,
    gatherSpring: false,
  };
}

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

test("simplifyStrokePoints reduces collinear/dense freehand points while preserving sharp corners", () => {
  // Straight line with 50 densely sampled points -> should collapse to 2 endpoints
  const straight: Array<[number, number]> = Array.from({ length: 50 }, (_, i) => [i * 3, i * 1.5]);
  const simplifiedStraight = simplifyStrokePoints(straight, 1.15);
  assert.equal(simplifiedStraight.length, 2);
  assert.deepEqual(simplifiedStraight[0], [0, 0]);
  assert.deepEqual(simplifiedStraight[1], [147, 73.5]);

  // L-shaped corner with intermediate collinear points -> should preserve corner vertex
  const corner: Array<[number, number]> = [
    [0, 0],
    [10, 0],
    [20, 0],
    [30, 0],
    [40, 0],
    [40, 10],
    [40, 20],
    [40, 30],
    [40, 40],
  ];
  const simplifiedCorner = simplifyStrokePoints(corner, 1.15);
  assert.equal(simplifiedCorner.length, 3);
  assert.deepEqual(simplifiedCorner, [
    [0, 0],
    [40, 0],
    [40, 40],
  ]);
});

test("computeCollapsedStacks and computeContentBounds accurately track folded stacks and strokes", () => {
  const notes: Note[] = [
    makeNote({ id: "n1", x: 10, y: 20, zOrder: 1, clusterId: "c1" }),
    makeNote({ id: "n2", x: 250, y: 30, zOrder: 5, clusterId: "c1" }),
    makeNote({ id: "n3", x: -100, y: 0, zOrder: 2, clusterId: null }),
  ];
  const stacks = computeCollapsedStacks(notes, { c1: { id: "c1", label: "Stack", collapsed: true } });
  assert.equal(stacks.stackLeadCounts.get("n2"), 2, "Highest zOrder note leads collapsed stack");
  assert.equal(stacks.hiddenNoteIds.has("n1"), true);
  assert.equal(stacks.hiddenNoteIds.has("n2"), false);
  assert.equal(stacks.collapsedLeadByNoteId.get("n1"), "n2");

  const heights = new Map([["n3", 160]]);
  const bounds = computeContentBounds(
    [notes[2]],
    [{ id: "s1", color: "ink", width: 2.5, points: [[300, 400], [320, 420]] }],
    { measuredHeights: heights, strokePad: 10 },
  );
  assert.deepEqual(bounds, { minX: -100, minY: 0, maxX: 330, maxY: 430 });
});

test("findMagneticMatch handles all 4 parallel edges and ignores distant bodies via broad-phase", () => {
  const target = makeBody("t", 0, 0, 220, 132);
  const far = makeBody("far", 5000, 5000, 220, 132);

  // Right edge of source approaching left edge of target
  const sRight = makeBody("s", -240, 4, 220, 132);
  const bodiesR = new Map([
    [target.id, target],
    [far.id, far],
    [sRight.id, sRight],
  ]);
  const matchR = findMagneticMatch(bodiesR, sRight, new Set(["s"]));
  assert.equal(matchR?.edge, "right");
  assert.equal(matchR?.snapX, -220 - SEAM_GAP);
  assert.equal(matchR?.snapY, 0, "Should align top edge within 18px tolerance");

  // Top edge of source approaching bottom edge of target
  const sTop = makeBody("s", 5, 150, 220, 132);
  const bodiesT = new Map([
    [target.id, target],
    [sTop.id, sTop],
  ]);
  const matchT = findMagneticMatch(bodiesT, sTop, new Set(["s"]));
  assert.equal(matchT?.edge, "top");
  assert.equal(matchT?.snapY, 132 + SEAM_GAP);
  assert.equal(matchT?.snapX, 0);

  // Distant body returns null
  const sFar = makeBody("s", -2000, -2000, 220, 132);
  assert.equal(
    findMagneticMatch(new Map([[target.id, target], [sFar.id, sFar]]), sFar, new Set(["s"])),
    null,
  );
  assert.equal(rectsIntersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 20, w: 10, h: 10 }), false);
});
