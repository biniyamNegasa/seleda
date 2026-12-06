import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeBoardFromHash,
  encodeBoardToShareUrl,
  formatBoardMarkdown,
  sanitizeBoard,
} from "../storage.ts";
import { sanitizeFilenameSegment, type Board } from "../types.ts";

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
