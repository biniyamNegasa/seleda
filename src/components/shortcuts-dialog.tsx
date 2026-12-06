"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";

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
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogBackdrop className="wereqet-dialog-backdrop" />
      <DialogContent className="wereqet-dialog">
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "10px",
          }}
        >
          <div>
            <DialogTitle
              style={{
                margin: 0,
                fontSize: "1.05rem",
                fontWeight: 600,
                letterSpacing: "-0.01em",
              }}
            >
              Desk Guide &amp; Shortcuts
            </DialogTitle>
            <DialogDescription
              style={{
                margin: "4px 0 0",
                fontSize: "0.84rem",
                color: "var(--ink-muted)",
                lineHeight: 1.45,
              }}
            >
              Flick notes to glide them across the desk. Snap edges together or drop notes directly on top of each other to stick them into a cluster, press G to group by color, or give a firm tug to peel one free.
            </DialogDescription>
          </div>

          <DialogClose
            className="wereqet-hud-btn wereqet-hud-btn-icon"
            aria-label="Close shortcuts dialog"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </DialogClose>
        </div>

        <ul
          style={{
            listStyle: "none",
            margin: "10px 0 0",
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: "2px",
          }}
        >
          {SHORTCUTS.map((item) => (
            <li
              key={item.label}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "12px",
                padding: "5px 0",
                borderBottom: "1px solid var(--hud-border)",
                fontSize: "0.8rem",
              }}
            >
              <span style={{ color: "var(--ink-primary)" }}>{item.label}</span>
              <span style={{ display: "inline-flex", gap: "4px", flexShrink: 0 }}>
                {item.keys.map((k) => (
                  <kbd key={k} className="wereqet-kbd">
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>

        <p
          style={{
            margin: "14px 0 0",
            fontSize: "0.78rem",
            color: "var(--ink-muted)",
            lineHeight: 1.45,
          }}
        >
          Tip: Start any line with <code style={{ fontFamily: "var(--font-mono)" }}>- [ ] </code> to
          create an interactive checklist item (pressing Enter auto-continues). Everything auto-saves locally in your browser.
        </p>
      </DialogContent>
    </Dialog>
  );
}
