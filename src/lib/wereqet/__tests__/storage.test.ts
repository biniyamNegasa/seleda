import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeBoardFromHash,
  encodeBoardToShareUrl,
  formatBoardMarkdown,
  sanitizeBoard,
} from "../storage/index.ts";
import { NOTE_MAX_WIDTH, sanitizeFilenameSegment, type Board } from "../types.ts";

test("sanitizeBoard guards prototype pollution, deduplicates IDs, and prunes orphan clusters", () => {
  const malicious = JSON.parse(
    `{
      "id": "b1",
      "name": "Test Desk",
      "notes": [
        { "id": "dup", "text": "One", "x": 10, "y": 20, "width": 220, "angle": 0, "tone": "sage", "pinned": false, "clusterId": "c1", "zOrder": 50 },
        { "id": "dup", "text": "Two", "x": 240, "y": 20, "width": 220, "angle": 0, "tone": "butter", "pinned": true, "clusterId": "c1", "zOrder": 10 },
        { "id": "solo", "text": "Solo", "x": 0, "y": 200, "width": 220, "angle": 0, "tone": "invalid-tone", "pinned": false, "clusterId": "orphan", "zOrder": 30 }
      ],
      "clusters": {
        "__proto__": { "id": "__proto__", "label": "pwned" },
        "c1": { "id": "c1", "label": "Valid Cluster" },
        "orphan": { "id": "orphan", "label": "Should Be Pruned" }
      }
    }`,
  );

  const clean = sanitizeBoard(malicious);
  assert.ok(clean);
  assert.equal(clean.notes.length, 3);
  assert.notEqual(clean.notes[0].id, clean.notes[1].id, "Duplicate note IDs must be deduplicated");
  assert.equal(clean.notes[2].tone, "parchment", "Invalid tone falls back to parchment");
  assert.equal(clean.notes[2].clusterId, null, "Single-note cluster is pruned");
  assert.equal(Object.prototype.hasOwnProperty.call(clean.clusters, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(clean.clusters, "orphan"), false);
  assert.equal(clean.clusters.c1?.label, "Valid Cluster");
  // zOrders normalized to compact 1..3 preserving relative order (10 < 30 < 50)
  assert.deepEqual(
    clean.notes.map((n) => n.zOrder),
    [3, 1, 2],
  );
});

test("share URL round-trip preserves zOrder, cluster labels, and avoids stacking (Shared)", async () => {
  const board: Board = {
    id: "b_src",
    name: "Studio Desk",
    updatedAt: 1000,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: {
      c1: { id: "c1", label: "Ideas" },
    },
    connectors: [],
    strokes: [],
    notes: [
      {
        id: "n1",
        text: "Top note",
        x: 10,
        y: 20,
        width: 240,
        angle: 0.5,
        tone: "terracotta",
        pinned: true,
        clusterId: "c1",
        zOrder: 9,
        createdAt: 1,
      },
      {
        id: "n2",
        text: "Bottom note",
        x: 260,
        y: 20,
        width: 230,
        angle: -0.5,
        tone: "sage",
        pinned: false,
        clusterId: "c1",
        zOrder: 2,
        createdAt: 2,
      },
    ],
  };

  const { url, tooLong } = await encodeBoardToShareUrl(board, "https://wereqet.app/");
  assert.equal(tooLong, false);
  const hash = url.slice(url.indexOf("#"));
  const decoded = await decodeBoardFromHash(hash);
  assert.ok(decoded);
  assert.equal(decoded.name, "Studio Desk (Shared)");
  assert.equal(decoded.clusters.c1?.label, "Ideas");
  // Bottom note (zOrder 2) was serialized first -> zOrder 1; Top note (zOrder 9) -> zOrder 2
  assert.equal(decoded.notes[0].text, "Bottom note");
  assert.equal(decoded.notes[1].text, "Top note");
  assert.equal(decoded.notes[1].pinned, true);

  // Re-sharing a shared board must not append (Shared) twice
  const { url: url2 } = await encodeBoardToShareUrl(decoded, "https://wereqet.app/");
  const decoded2 = await decodeBoardFromHash(url2.slice(url2.indexOf("#")));
  assert.equal(decoded2?.name, "Studio Desk (Shared)");

  // Unknown compression tag must be rejected
  assert.equal(await decodeBoardFromHash("#b=x.eyJ2IjoxfQ"), null);
});

test("formatBoardMarkdown groups clusters and keeps checklists intact", () => {
  const board: Board = {
    id: "b1",
    name: "Sprint",
    updatedAt: 1,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: { c1: { id: "c1", label: "Launch" } },
    connectors: [],
    strokes: [],
    notes: [
      {
        id: "n1",
        text: "- [ ] Ship v1",
        x: 0,
        y: 0,
        width: 236,
        angle: 0,
        tone: "parchment",
        pinned: false,
        clusterId: "c1",
        zOrder: 1,
        createdAt: 1,
      },
      {
        id: "n2",
        text: "Verify audio",
        x: 240,
        y: 0,
        width: 236,
        angle: 0,
        tone: "butter",
        pinned: true,
        clusterId: "c1",
        zOrder: 2,
        createdAt: 2,
      },
    ],
  };

  const md = formatBoardMarkdown(board);
  assert.match(md, /^# Sprint/);
  assert.match(md, /## Launch/);
  assert.match(md, /- \[ \] Ship v1/);
  assert.match(md, /_\(Pinned\)_/);
});

test("sanitizeFilenameSegment preserves Amharic text while removing unsafe characters", () => {
  assert.equal(sanitizeFilenameSegment("ወረቀት / ማስታወሻ"), "ወረቀት-ማስታወሻ");
  assert.equal(sanitizeFilenameSegment("///"), "board");
});

test("v2 share URL round-trip preserves connectors, ink strokes, custom widths, and collapsed stacks", async () => {
  const board: Board = {
    id: "b_v2",
    name: "Architecture",
    updatedAt: 5000,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: {
      c1: { id: "c1", label: "Core Stack", collapsed: true },
    },
    notes: [
      {
        id: "n1",
        text: "API Gateway",
        x: 0,
        y: 0,
        width: 420,
        angle: 0.4,
        tone: "parchment",
        pinned: false,
        clusterId: "c1",
        zOrder: 1,
        createdAt: 1,
      },
      {
        id: "n2",
        text: "Worker Pool",
        x: 450,
        y: 20,
        width: 310,
        angle: -0.3,
        tone: "sage",
        pinned: true,
        clusterId: "c1",
        zOrder: 2,
        createdAt: 2,
      },
    ],
    connectors: [
      {
        id: "conn1",
        fromId: "n1",
        toId: "n2",
        label: "dispatches",
        color: "accent",
      },
    ],
    strokes: [
      {
        id: "st1",
        color: "sage",
        width: 2.6,
        points: [
          [10, 20],
          [45, 50],
          [90, 35],
        ],
      },
    ],
  };

  const { url } = await encodeBoardToShareUrl(board, "https://wereqet.app/");
  const decoded = await decodeBoardFromHash(url.slice(url.indexOf("#")));
  assert.ok(decoded);
  assert.equal(decoded.notes[0].width, 420);
  assert.equal(decoded.notes[1].width, 310);
  assert.equal(decoded.clusters.c1?.collapsed, true);
  assert.equal(decoded.connectors.length, 1);
  assert.equal(decoded.connectors[0].label, "dispatches");
  assert.equal(decoded.connectors[0].color, "accent");
  assert.equal(decoded.strokes.length, 1);
  assert.equal(decoded.strokes[0].color, "sage");
  assert.equal(decoded.strokes[0].points.length, 3);

  const md = formatBoardMarkdown(decoded);
  assert.match(md, /## Connections/);
  assert.match(md, /dispatches/);
});

test("adversarial imports: clamps extreme coordinates, rejects invalid connectors, and supports v1 share URLs", async () => {
  // Extreme coordinates & hostile keys
  const extreme = sanitizeBoard({
    id: "__proto__",
    name: "Hostile",
    notes: [
      { id: "n1", text: "A", x: 1e9, y: -1e9, width: 99999, angle: 999, tone: "sage", pinned: false, clusterId: null, zOrder: 1 },
      { id: "n2", text: "B", x: Number.NaN, y: Number.POSITIVE_INFINITY, width: 10, angle: -999, tone: "butter", pinned: false, clusterId: null, zOrder: 2 },
    ],
    connectors: [
      { id: "c_self", fromId: "n1", toId: "n1" },
      { id: "c_dangle", fromId: "n1", toId: "nonexistent" },
      { id: "c_ok", fromId: "n1", toId: "n2", label: "ok", color: "accent" },
      { id: "c_dup", fromId: "n1", toId: "n2", label: "dup" },
    ],
    strokes: [
      { id: "s1", color: "invalid", width: 99, points: [[1e8, -1e8], [10, 20]] },
      { id: "s_short", color: "ink", width: 2, points: [[0, 0]] },
    ],
  });

  assert.ok(extreme);
  assert.notEqual(extreme.id, "__proto__");
  assert.equal(extreme.notes[0].x, 50000);
  assert.equal(extreme.notes[0].y, -50000);
  assert.equal(extreme.notes[0].width, NOTE_MAX_WIDTH);
  assert.equal(extreme.notes[1].x, 0);
  assert.equal(extreme.notes[1].width, 210);
  assert.equal(extreme.connectors.length, 1);
  assert.equal(extreme.connectors[0].label, "ok");
  assert.equal(extreme.strokes.length, 1);
  assert.equal(extreme.strokes[0].color, "ink");
  assert.equal(extreme.strokes[0].width, 8);
  assert.equal(extreme.strokes[0].points[0][0], 50000);

  // Backwards-compatible v1 uncompressed #b=j.<base64url> payload
  const v1Payload = {
    v: 1,
    n: "Legacy Board",
    c: { c1: "Old Group" },
    notes: [
      ["First legacy note", -100, 0, 236, 0, "parchment", 0, "c1"],
      ["Second legacy note", 150, 0, 236, 0, "butter", 1, "c1"],
    ],
  };
  const b64 = Buffer.from(JSON.stringify(v1Payload), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
  const decodedV1 = await decodeBoardFromHash(`#b=j.${b64}`);
  assert.ok(decodedV1);
  assert.equal(decodedV1.name, "Legacy Board (Shared)");
  assert.equal(decodedV1.notes.length, 2);
  assert.equal(decodedV1.clusters.c1?.label, "Old Group");
  assert.equal(decodedV1.connectors.length, 0);
  assert.equal(decodedV1.strokes.length, 0);
});
