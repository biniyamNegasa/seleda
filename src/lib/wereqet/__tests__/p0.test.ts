import assert from "node:assert/strict";
import test from "node:test";
import { buildDiagnosticsReport, formatBytes } from "../diagnostics.ts";
import { detectSmartPaste, MAX_SMART_PASTE_ITEMS } from "../smart-paste.ts";
import { assembleWorkspaceFromRecords } from "../storage/idb.ts";
import type { Board } from "../types.ts";

test("detectSmartPaste splits bullet, numbered, and checklist lists cleanly", () => {
  const bullets = detectSmartPaste("- Draft Q2 roadmap\n- Review physics curves\n  with motion specs\n- Ship IndexedDB");
  assert.ok(bullets);
  assert.equal(bullets.kind, "list");
  assert.deepEqual(bullets.items, [
    "Draft Q2 roadmap",
    "Review physics curves\nwith motion specs",
    "Ship IndexedDB",
  ]);

  const checklist = detectSmartPaste("- [ ] Buy paper\n- [x] Sketch desk\n- [ ] Test offline mode");
  assert.ok(checklist);
  assert.equal(checklist.kind, "list");
  assert.deepEqual(checklist.items, [
    "- [ ] Buy paper",
    "- [x] Sketch desk",
    "- [ ] Test offline mode",
  ]);

  const numbered = detectSmartPaste("1. First idea\n2. Second idea\n3) Third idea");
  assert.ok(numbered);
  assert.equal(numbered.kind, "list");
  assert.deepEqual(numbered.items, ["First idea", "Second idea", "Third idea"]);
});

test("detectSmartPaste splits Markdown headings while preserving fenced Mermaid blocks", () => {
  const doc = [
    "## Architecture",
    "```mermaid",
    "flowchart LR",
    "  # comment-like line",
    "  A --> B",
    "```",
    "## Next Steps",
    "- Ship PWA",
  ].join("\n");

  const res = detectSmartPaste(doc);
  assert.ok(res);
  assert.equal(res.kind, "headings");
  assert.equal(res.items.length, 2);
  assert.match(res.items[0], /flowchart LR/);
  assert.match(res.items[1], /## Next Steps/);
});

test("detectSmartPaste splits blank-line paragraphs and never tears apart standalone fenced code", () => {
  const paras = detectSmartPaste("First thought here.\n\nSecond thought here.\n\nThird thought.");
  assert.ok(paras);
  assert.equal(paras.kind, "paragraphs");
  assert.equal(paras.items.length, 3);

  const singleMermaid = "```mermaid\nflowchart TD\n  A --> B\n\n  B --> C\n```";
  assert.equal(detectSmartPaste(singleMermaid), null);
  assert.equal(detectSmartPaste("Single line note"), null);

  const tooMany = Array.from({ length: MAX_SMART_PASTE_ITEMS + 2 }, (_, i) => `- Item ${i + 1}`).join("\n");
  assert.equal(detectSmartPaste(tooMany), null);
});

test("assembleWorkspaceFromRecords orders boards, sanitizes data, and repairs activeBoardId", () => {
  const b1 = { id: "b_one", name: "First", updatedAt: 100, notes: [], clusters: {}, camera: { x: 0, y: 0, zoom: 1 } };
  const b2 = { id: "b_two", name: "Second", updatedAt: 200, notes: [], clusters: {}, camera: { x: 0, y: 0, zoom: 1 } };

  const assembled = assembleWorkspaceFromRecords(
    { version: 1, activeBoardId: "b_missing", boardOrder: ["b_two", "b_one"], savedAt: 250 },
    [b1, b2],
  );
  assert.ok(assembled);
  assert.deepEqual(
    assembled.store.boards.map((b) => b.id),
    ["b_two", "b_one"],
  );
  assert.equal(assembled.store.activeBoardId, "b_two");
  assert.equal(assembled.savedAt, 250);
  assert.equal(assembleWorkspaceFromRecords(null, []), null);
});

test("buildDiagnosticsReport aggregates metrics without leaking any private note or board text", () => {
  const secretBoard: Board = {
    id: "board_secret_id",
    name: "TOP_SECRET_BOARD_NAME",
    updatedAt: 1000,
    camera: { x: 10, y: 20, zoom: 1.25 },
    clusters: {
      c_secret: { id: "c_secret", label: "PRIVATE_CLUSTER_LABEL", collapsed: true },
    },
    connectors: [
      { id: "e1", fromId: "n1", toId: "n2", label: "SECRET_ARROW_LABEL", color: "ink" },
    ],
    strokes: [
      { id: "s1", color: "ink", width: 2.5, points: [[0, 0], [10, 10]] },
    ],
    notes: [
      {
        id: "n1",
        text: "CONFIDENTIAL_NOTE_TEXT_12345",
        x: 0,
        y: 0,
        width: 236,
        angle: 0,
        tone: "parchment",
        pinned: true,
        clusterId: "c_secret",
        zOrder: 1,
        createdAt: 1,
      },
      {
        id: "n2",
        text: "```mermaid\nflowchart LR\n  SECRET_NODE --> END\n```",
        x: 240,
        y: 0,
        width: 380,
        angle: 0,
        tone: "slate",
        pinned: false,
        clusterId: "c_secret",
        zOrder: 2,
        createdAt: 2,
      },
    ],
  };

  const report = buildDiagnosticsReport({
    boards: [secretBoard],
    activeBoard: secretBoard,
    theme: "dark",
    storage: { backend: "indexeddb", usageBytes: 43008, quotaBytes: 1024 * 1024 * 100, persisted: true },
    serviceWorker: "active",
    viewport: { width: 1280, height: 800 },
    dpr: 2,
    reducedMotion: false,
    online: true,
    userAgent: "TestAgent/1.0",
    now: "2026-12-07T10:00:00.000Z",
  });

  assert.equal(report.workspace.boardCount, 1);
  assert.equal(report.workspace.totalNotes, 2);
  assert.equal(report.workspace.totalDiagrams, 1);
  assert.equal(report.activeBoard.pinnedNotes, 1);
  assert.equal(report.activeBoard.collapsedClusters, 1);
  assert.equal(report.activeBoard.strokes, 1);
  assert.equal(report.storage.backend, "indexeddb");
  assert.equal(formatBytes(43008), "42 KB");
  assert.equal(formatBytes(null), "—");

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes("TOP_SECRET_BOARD_NAME"), false);
  assert.equal(serialized.includes("PRIVATE_CLUSTER_LABEL"), false);
  assert.equal(serialized.includes("SECRET_ARROW_LABEL"), false);
  assert.equal(serialized.includes("CONFIDENTIAL_NOTE_TEXT_12345"), false);
  assert.equal(serialized.includes("SECRET_NODE"), false);
  assert.equal(serialized.includes("board_secret_id"), false);
});
