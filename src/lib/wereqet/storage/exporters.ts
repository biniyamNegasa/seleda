import { sanitizeFilenameSegment, type Board, type Note, type WorkspaceStore } from "../types.ts";
import { exportAssetAsDataUrl } from "./assets.ts";

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function exportBoardJson(board: Board): Promise<void> {
  const assets: Record<string, string> = {};
  for (const note of board.notes) {
    if (note.image && !assets[note.image.assetId]) {
      const dataUrl = await exportAssetAsDataUrl(note.image.assetId);
      if (dataUrl) assets[note.image.assetId] = dataUrl;
    }
  }
  const hasAssets = Object.keys(assets).length > 0;
  const data = JSON.stringify(
    {
      format: "wereqet-board",
      version: 2,
      exportedAt: new Date().toISOString(),
      board,
      ...(hasAssets ? { assets } : {}),
    },
    null,
    2,
  );
  triggerBlobDownload(
    new Blob([data], { type: "application/json" }),
    `wereqet-${sanitizeFilenameSegment(board.name)}.json`,
  );
}

export async function exportWorkspaceBackupJson(store: WorkspaceStore): Promise<void> {
  const assets: Record<string, string> = {};
  for (const board of store.boards) {
    for (const note of board.notes) {
      if (note.image && !assets[note.image.assetId]) {
        const dataUrl = await exportAssetAsDataUrl(note.image.assetId);
        if (dataUrl) assets[note.image.assetId] = dataUrl;
      }
    }
  }
  const hasAssets = Object.keys(assets).length > 0;
  const stamp = new Date().toISOString().slice(0, 10);
  const data = JSON.stringify(
    {
      format: "wereqet-workspace",
      version: 1,
      exportedAt: new Date().toISOString(),
      activeBoardId: store.activeBoardId,
      boards: store.boards,
      ...(hasAssets ? { assets } : {}),
    },
    null,
    2,
  );
  triggerBlobDownload(
    new Blob([data], { type: "application/json" }),
    `wereqet-workspace-backup-${stamp}.json`,
  );
}

export function formatBoardMarkdown(board: Board): string {
  const lines: string[] = [`# ${board.name}`, ""];
  const clusterGroups = new Map<string, Note[]>();
  const looseNotes: Note[] = [];

  const sorted = [...board.notes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const note of sorted) {
    if (note.clusterId) {
      const list = clusterGroups.get(note.clusterId) ?? [];
      list.push(note);
      clusterGroups.set(note.clusterId, list);
    } else {
      looseNotes.push(note);
    }
  }

  const pushNotes = (list: Note[]) => {
    for (const note of list) {
      const imgLine = note.image ? `![${note.image.alt || "Image"}](local-image)\n\n` : "";
      const textBody = note.text.trim();
      const body = textBody ? `${imgLine}${textBody}` : imgLine ? imgLine.trimEnd() : "_Empty note_";
      lines.push(note.pinned ? `${body}\n\n_(Pinned)_` : body, "", "---", "");
    }
  };

  let clusterIndex = 1;
  for (const [cid, members] of clusterGroups) {
    if (members.length < 2) {
      looseNotes.push(...members);
      continue;
    }
    const label = board.clusters[cid]?.label?.trim() || `Cluster ${clusterIndex++}`;
    lines.push(`## ${label}`, "");
    pushNotes(members);
  }

  if (looseNotes.length > 0) {
    if (clusterGroups.size > 0) lines.push("## Loose Notes", "");
    pushNotes(looseNotes);
  }

  if (board.connectors && board.connectors.length > 0) {
    const byId = new Map(board.notes.map((n) => [n.id, n]));
    const connLines: string[] = [];
    for (const c of board.connectors) {
      const from = byId.get(c.fromId);
      const to = byId.get(c.toId);
      if (!from || !to) continue;
      const fromTitle = from.text.split("\n")[0]?.trim().slice(0, 40) || from.image?.alt || "Note";
      const toTitle = to.text.split("\n")[0]?.trim().slice(0, 40) || to.image?.alt || "Note";
      connLines.push(
        c.label ? `- ${fromTitle} — *${c.label}* → ${toTitle}` : `- ${fromTitle} → ${toTitle}`,
      );
    }
    if (connLines.length > 0) lines.push("## Connections", "", ...connLines, "");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function exportBoardMarkdown(board: Board): void {
  triggerBlobDownload(
    new Blob([formatBoardMarkdown(board)], { type: "text/markdown;charset=utf-8" }),
    `wereqet-${sanitizeFilenameSegment(board.name)}.md`,
  );
}
