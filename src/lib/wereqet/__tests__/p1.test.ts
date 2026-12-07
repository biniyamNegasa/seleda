import assert from "node:assert/strict";
import test from "node:test";
import {
  getSpotlightMatchingNoteIds,
  parseSearchQuery,
  searchAcrossBoards,
  toggleQueryToken,
} from "../search.ts";
import { isAllowedRasterImageMime } from "../storage/assets.ts";
import { parseImportedJson, sanitizeBoard } from "../storage/sanitize.ts";
import { computeTidyLayout } from "../tidy.ts";
import type { Board, Note } from "../types.ts";

function makeNote(partial: Partial<Note> & { id: string }): Note {
  return {
    text: "",
    x: 0,
    y: 0,
    width: 236,
    angle: 0,
    tone: "parchment",
    pinned: false,
    clusterId: null,
    zOrder: 1,
    createdAt: 1,
    ...partial,
  };
}

function makeBoard(id: string, name: string, notes: Note[], updatedAt = 100): Board {
  return {
    id,
    name,
    updatedAt,
    notes,
    clusters: {},
    connectors: [],
    strokes: [],
    camera: { x: 0, y: 0, zoom: 1 },
  };
}

test("searchAcrossBoards and getSpotlightMatchingNoteIds support structured filters across boards", () => {
  const b1 = makeBoard("b1", "Studio Desk", [
    makeNote({ id: "n1", text: "Launch checklist\n- [ ] Ship P1", tone: "parchment", pinned: true }),
    makeNote({
      id: "n2",
      text: "```mermaid\nflowchart LR\n  A --> B\n```",
      tone: "slate",
    }),
    makeNote({
      id: "n3",
      text: "Hero shot",
      tone: "sage",
      image: { assetId: "img_hero1", width: 800, height: 600, alt: "Desk wireframe" },
    }),
  ]);
  const b2 = makeBoard(
    "b2",
    "Archive Q2",
    [makeNote({ id: "n4", text: "- [ ] Follow up with team", tone: "sage" })],
    200,
  );

  const parsed = parseSearchQuery("is:todo tone:sage");
  assert.equal(parsed.isTodo, true);
  assert.equal(parsed.tones.has("sage"), true);
  assert.equal(toggleQueryToken("hello is:todo", "is:todo"), "hello");
  assert.equal(toggleQueryToken("hello", "is:pinned"), "hello is:pinned");

  const todoMatches = searchAcrossBoards([b1, b2], "b1", "is:todo");
  assert.deepEqual(
    todoMatches.map((m) => `${m.boardId}:${m.note.id}`),
    ["b1:n1", "b2:n4"],
  );
  assert.equal(todoMatches[0].isCurrentBoard, true);
  assert.equal(todoMatches[1].isCurrentBoard, false);

  const imgMatches = searchAcrossBoards([b1, b2], "b1", "is:image wireframe");
  assert.deepEqual(
    imgMatches.map((m) => m.note.id),
    ["n3"],
  );

  const diagMatches = searchAcrossBoards([b1, b2], "b1", "is:diagram");
  assert.deepEqual(
    diagMatches.map((m) => m.note.id),
    ["n2"],
  );

  assert.equal(getSpotlightMatchingNoteIds(b1, "   "), null);
  const spot = getSpotlightMatchingNoteIds(b1, "is:pinned");
  assert.ok(spot);
  assert.deepEqual(Array.from(spot), ["n1"]);
});

test("computeTidyLayout arranges notes into non-overlapping grid, row, and column preserving centroid", () => {
  const notes = [
    makeNote({ id: "a", x: 500, y: 310, width: 240 }),
    makeNote({ id: "b", x: 100, y: 120, width: 280 }),
    makeNote({ id: "c", x: 120, y: 130, width: 236 }),
    makeNote({ id: "d", x: 300, y: 290, width: 236 }),
  ];
  const heights = new Map([
    ["a", 120],
    ["b", 160],
    ["c", 110],
    ["d", 140],
  ]);

  const origCenterX =
    notes.reduce((sum, n) => sum + n.x + n.width * 0.5, 0) / notes.length;
  const origCenterY =
    notes.reduce((sum, n) => sum + n.y + (heights.get(n.id) ?? 132) * 0.5, 0) / notes.length;

  for (const mode of ["grid", "row", "column"] as const) {
    const placements = computeTidyLayout(notes, heights, mode, 14);
    assert.equal(placements.length, 4);

    // Zero pairwise AABB overlaps
    for (let i = 0; i < placements.length; i++) {
      const pi = placements[i];
      const ni = notes.find((n) => n.id === pi.id)!;
      const hi = heights.get(pi.id)!;
      for (let j = i + 1; j < placements.length; j++) {
        const pj = placements[j];
        const nj = notes.find((n) => n.id === pj.id)!;
        const hj = heights.get(pj.id)!;
        const overlaps =
          pi.x < pj.x + nj.width &&
          pi.x + ni.width > pj.x &&
          pi.y < pj.y + hj &&
          pi.y + hi > pj.y;
        assert.equal(overlaps, false, `${mode}: ${pi.id} overlapped ${pj.id}`);
      }
    }

    // Bounding-box center stays anchored near original group centroid
    const minX = Math.min(...placements.map((p) => p.x));
    const maxX = Math.max(
      ...placements.map((p) => p.x + notes.find((n) => n.id === p.id)!.width),
    );
    const minY = Math.min(...placements.map((p) => p.y));
    const maxY = Math.max(
      ...placements.map((p) => p.y + (heights.get(p.id) ?? 132)),
    );
    assert.ok(Math.abs((minX + maxX) / 2 - origCenterX) <= 2);
    assert.ok(Math.abs((minY + maxY) / 2 - origCenterY) <= 2);
  }
});

test("image MIME guard blocks SVG scripts and parseImportedJson restores workspace backups safely", () => {
  assert.equal(isAllowedRasterImageMime("image/png"), true);
  assert.equal(isAllowedRasterImageMime("image/webp"), true);
  assert.equal(isAllowedRasterImageMime("image/jpeg"), true);
  assert.equal(isAllowedRasterImageMime("image/svg+xml"), false);
  assert.equal(isAllowedRasterImageMime("text/html"), false);

  const sanitized = sanitizeBoard({
    id: "b_img",
    name: "Photo Desk",
    notes: [
      {
        id: "n_good",
        text: "Caption",
        image: { assetId: "img_ok123", width: 99999, height: 10, alt: "  Sketch  " },
      },
      {
        id: "n_evil",
        text: "Bad asset key",
        image: { assetId: "__proto__", width: 200, height: 200 },
      },
    ],
  });
  assert.ok(sanitized);
  assert.deepEqual(sanitized.notes[0].image, {
    assetId: "img_ok123",
    width: 4096,
    height: 32,
    alt: "Sketch",
  });
  assert.equal(sanitized.notes[1].image, undefined);

  const backupJson = JSON.stringify({
    format: "wereqet-workspace",
    version: 1,
    activeBoardId: "orig_b2",
    boards: [
      { id: "orig_b1", name: "Board One", notes: [] },
      { id: "orig_b2", name: "Board Two", notes: [] },
    ],
    assets: {
      img_ok123: "data:image/png;base64,iVBORw0KGgo=",
      __proto__: "data:image/png;base64,AAAA",
      img_bad: "javascript:alert(1)",
    },
  });

  const parsed = parseImportedJson(backupJson);
  assert.ok(parsed);
  assert.equal(parsed.kind, "workspace");
  assert.equal(parsed.boards.length, 2);
  assert.equal(parsed.activeBoardId, parsed.boards[1].id);
  assert.notEqual(parsed.boards[1].id, "orig_b2");
  assert.deepEqual(Object.keys(parsed.assets), ["img_ok123"]);
});
