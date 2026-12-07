"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Icon } from "./icons";

interface ShortcutsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["N"], label: "New paper note at center (or double-click desk)" },
  { keys: ["I"], label: "Toggle freehand desk Ink Pen (and Eraser)" },
  { keys: ["G"], label: "Group loose notes by paper color (existing clusters stay intact)" },
  { keys: ["Cmd/Ctrl", "K"], label: "Quick jump / search notes & clusters (or /)" },
  { keys: ["Cmd/Ctrl", "Z"], label: "Undo (add Shift or Ctrl+Y to Redo)" },
  { keys: ["Alt", "Drag note"], label: "Peel a single note free from a cluster or stack" },
  { keys: ["Shift", "Click"], label: "Multi-select notes (or drag empty desk with Cmd/Ctrl)" },
  { keys: ["Cmd/Ctrl", "V"], label: "Paste text onto desk as a new note" },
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

export function ShortcutsDialog({ open, onOpenChange }: ShortcutsDialogProps) {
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
          Tip: Start any line with <code>- [ ] </code> to create an interactive checklist item
          (pressing Enter auto-continues). Everything auto-saves locally in your browser.
        </p>
      </DialogContent>
    </Dialog>
  );
}

export default ShortcutsDialog;
