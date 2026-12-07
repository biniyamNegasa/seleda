"use client";

import * as React from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { toast } from "@ui-sdk/react/toast";
import { collectDiagnosticsReport, formatBytes } from "../lib/wereqet/diagnostics";
import { getServiceWorkerState, type ServiceWorkerState } from "../lib/wereqet/pwa";
import {
  getActiveStorageBackend,
  getStorageHealth,
  type StorageHealth,
} from "../lib/wereqet/storage";
import type { ResolvedTheme } from "../lib/wereqet/theme";
import type { Board } from "../lib/wereqet/types";
import { Icon } from "./icons";

interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  boards?: Board[];
  activeBoard?: Board;
  resolvedTheme?: ResolvedTheme;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["N"], label: "New paper note at center (or double-click desk)" },
  { keys: ["I"], label: "Toggle freehand desk Ink Pen (and Eraser)" },
  { keys: ["G"], label: "Group loose notes by paper color (existing clusters stay intact)" },
  { keys: ["Cmd/Ctrl", "K"], label: "Quick jump / search notes & clusters (or /)" },
  { keys: ["Cmd/Ctrl", "Z"], label: "Undo (add Shift or Ctrl+Y to Redo)" },
  { keys: ["Alt", "Drag note"], label: "Peel a single note free from a cluster or stack" },
  { keys: ["Shift", "Click"], label: "Multi-select notes (or drag empty desk with Cmd/Ctrl)" },
  { keys: ["Cmd/Ctrl", "V"], label: "Paste text, lists (1-click split), or screenshots/images" },
  { keys: ["D"], label: "Toggle Daylight / Night lamp theme" },
  { keys: ["M"], label: "Toggle procedural paper & magnet sound" },
  { keys: ["0"], label: "Reset view / fit notes on desk" },
  { keys: ["+", "−"], label: "Zoom in or out (or scroll / pinch)" },
  { keys: ["←", "↑", "→", "↓"], label: "Nudge selected note(s) (Shift for larger step)" },
  { keys: ["Enter", "F2"], label: "Edit selected note (Cmd/Ctrl+Enter to finish)" },
  { keys: ["P"], label: "Pin or unpin selected note (anchors its color when grouping)" },
  { keys: ["E"], label: "Peel selected note free from its cluster" },
  { keys: ["Cmd/Ctrl", "D"], label: "Duplicate selected note" },
  { keys: ["Del", "⌫"], label: "Delete selected note(s) (with Undo)" },
  { keys: ["?"], label: "Toggle this Desk Guide & Shortcuts dialog" },
  { keys: ["Esc"], label: "Finish editing, exit Ink mode, deselect, or close panel" },
];

export function ShortcutsDialog({
  open,
  onOpenChange,
  boards,
  activeBoard,
  resolvedTheme = "light",
}: ShortcutsDialogProps) {
  const [health, setHealth] = React.useState<StorageHealth>(() => ({
    backend: getActiveStorageBackend(),
    usageBytes: null,
    quotaBytes: null,
    persisted: null,
  }));
  const [swState, setSwState] = React.useState<ServiceWorkerState>("inactive");

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void Promise.all([getStorageHealth(), getServiceWorkerState()]).then(([nextHealth, nextSw]) => {
      if (cancelled) return;
      setHealth(nextHealth);
      setSwState(nextSw);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleCopyDiagnostics = React.useCallback(async () => {
    if (!activeBoard || !boards) return;
    try {
      const report = await collectDiagnosticsReport({
        boards,
        activeBoard,
        theme: resolvedTheme,
      });
      const json = JSON.stringify(report, null, 2);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(json);
      } else {
        const ta = document.createElement("textarea");
        ta.value = json;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      toast("Copied anonymized diagnostics (zero note text)");
    } catch {
      toast("Could not copy diagnostics");
    }
  }, [activeBoard, boards, resolvedTheme]);

  const storageLabel = `${health.backend === "indexeddb" ? "IndexedDB" : "LocalStorage"}${
    health.usageBytes !== null ? ` · ${formatBytes(health.usageBytes)} used` : ""
  }${swState === "active" ? " · Offline ready" : ""}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="wereqet-dialog-backdrop" />
      <DialogContent className="wereqet-dialog">
        <div className="wereqet-dialog-header">
          <div>
            <DialogTitle className="wereqet-dialog-title">Desk Guide &amp; Shortcuts</DialogTitle>
            <DialogDescription className="wereqet-dialog-desc">
              Flick notes to glide them across the desk. Snap edges together or drop notes directly
              on top of each other to stick them into a cluster, press G to group by color, or give
              a firm tug to peel one free.
            </DialogDescription>
          </div>
          <DialogClose
            className="wereqet-hud-btn wereqet-hud-btn-icon"
            aria-label="Close shortcuts dialog"
          >
            <Icon name="close" size={16} />
          </DialogClose>
        </div>

        <ul className="wereqet-shortcuts-list">
          {SHORTCUTS.map((item) => (
            <li key={item.label} className="wereqet-shortcut-row">
              <span className="wereqet-ink-text">{item.label}</span>
              <span className="wereqet-shortcut-keys">
                {item.keys.map((k) => (
                  <kbd key={k} className="wereqet-kbd">
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>

        <p className="wereqet-dialog-tip">
          Tip: Notes support Markdown (<code># headings</code>, <code>**bold**</code>,{" "}
          <code>*italic*</code>, <code>`code`</code>, <code>&gt; quotes</code>, <code>- [ ]</code>{" "}
          checklists) with <code>Cmd/Ctrl+B/I/E</code> while editing. Drag right, bottom, or corner
          edges to resize—double-click the bottom edge to reset auto-height.
        </p>

        {activeBoard && boards ? (
          <div className="wereqet-dialog-footer">
            <span className="wereqet-dialog-meta">{storageLabel}</span>
            <button
              type="button"
              className="wereqet-hud-btn wereqet-hud-btn-xs wereqet-empty-secondary"
              onClick={handleCopyDiagnostics}
              title="Copies anonymized counts and environment info — never includes note text"
            >
              <Icon name="copy" size={13} />
              <span>Copy diagnostics</span>
            </button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default ShortcutsDialog;
