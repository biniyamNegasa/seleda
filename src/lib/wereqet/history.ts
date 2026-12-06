import type { Board, ClusterMeta, Connector, InkStroke, Note } from "./types.ts";

export interface BoardSnapshot {
  notes: Note[];
  clusters: Record<string, ClusterMeta>;
  connectors: Connector[];
  strokes: InkStroke[];
}

type SnapshotInput = Pick<Board, "notes" | "clusters"> & {
  connectors?: Connector[];
  strokes?: InkStroke[];
};

const MAX_HISTORY_PER_BOARD = 40;

function cloneSnapshot(board: SnapshotInput): BoardSnapshot {
  const clusters: Record<string, ClusterMeta> = {};
  for (const [k, v] of Object.entries(board.clusters)) {
    clusters[k] = { ...v };
  }
  return {
    notes: board.notes.map((n) => ({ ...n })),
    clusters,
    connectors: (board.connectors ?? []).map((c) => ({ ...c })),
    strokes: (board.strokes ?? []).map((s) => ({
      ...s,
      points: s.points.map(([x, y]) => [x, y] as [number, number]),
    })),
  };
}

export class BoardHistoryManager {
  private undoStacks = new Map<string, BoardSnapshot[]>();
  private redoStacks = new Map<string, BoardSnapshot[]>();

  public push(boardId: string, current: SnapshotInput): void {
    const stack = this.undoStacks.get(boardId) ?? [];
    stack.push(cloneSnapshot(current));
    if (stack.length > MAX_HISTORY_PER_BOARD) {
      stack.shift();
    }
    this.undoStacks.set(boardId, stack);
    this.redoStacks.delete(boardId);
  }

  public undo(boardId: string, current: SnapshotInput): BoardSnapshot | null {
    const stack = this.undoStacks.get(boardId);
    if (!stack || stack.length === 0) return null;
    const previous = stack.pop()!;
    const redoStack = this.redoStacks.get(boardId) ?? [];
    redoStack.push(cloneSnapshot(current));
    if (redoStack.length > MAX_HISTORY_PER_BOARD) {
      redoStack.shift();
    }
    this.redoStacks.set(boardId, redoStack);
    return previous;
  }

  public redo(boardId: string, current: SnapshotInput): BoardSnapshot | null {
    const redoStack = this.redoStacks.get(boardId);
    if (!redoStack || redoStack.length === 0) return null;
    const next = redoStack.pop()!;
    const undoStack = this.undoStacks.get(boardId) ?? [];
    undoStack.push(cloneSnapshot(current));
    if (undoStack.length > MAX_HISTORY_PER_BOARD) {
      undoStack.shift();
    }
    this.undoStacks.set(boardId, undoStack);
    return next;
  }

  public clearBoard(boardId: string): void {
    this.undoStacks.delete(boardId);
    this.redoStacks.delete(boardId);
  }
}
