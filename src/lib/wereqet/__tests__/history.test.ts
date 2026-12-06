import assert from "node:assert/strict";
import test from "node:test";
import { BoardHistoryManager } from "../history.ts";
import type { Note } from "../types.ts";

function note(id: string, text: string): Note {
  return {
    id,
    text,
    x: 0,
    y: 0,
    width: 236,
    angle: 0,
    tone: "parchment",
    pinned: false,
    clusterId: null,
    zOrder: 1,
    createdAt: 1,
  };
}

test("BoardHistoryManager isolates undo/redo stacks per board", () => {
  const history = new BoardHistoryManager();

  history.push("boardA", { notes: [note("a1", "first")], clusters: {} });
  const undoB = history.undo("boardB", { notes: [note("b1", "onlyB")], clusters: {} });
  assert.equal(undoB, null, "Undo on Board B must not pop Board A history");

  const undoA = history.undo("boardA", { notes: [note("a1", "edited")], clusters: {} });
  assert.equal(undoA?.notes[0].text, "first");

  const redoA = history.redo("boardA", { notes: undoA!.notes, clusters: {} });
  assert.equal(redoA?.notes[0].text, "edited");

  // Pushing a new change clears redo stack
  history.push("boardA", { notes: [note("a1", "edited")], clusters: {} });
  const redoAfterPush = history.redo("boardA", { notes: [note("a1", "newest")], clusters: {} });
  assert.equal(redoAfterPush, null);
});
