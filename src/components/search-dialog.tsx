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
import { PAPER_TONE_MAP, type Board, type Note } from "../lib/wereqet/types";

interface SearchDialogProps {
  open: boolean;
  board: Board;
  onOpenChange: (open: boolean) => void;
  onJumpToNote: (noteId: string) => void;
}

export function SearchDialog({
  open,
  board,
  onOpenChange,
  onJumpToNote,
}: SearchDialogProps) {
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
      return () => window.cancelAnimationFrame(raf);
    }
  }, [open]);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = board.notes.map((note) => {
      const clusterLabel = note.clusterId
        ? board.clusters[note.clusterId]?.label?.trim() ?? ""
        : "";
      const toneLabel = PAPER_TONE_MAP[note.tone]?.label ?? note.tone;
      return { note, clusterLabel, toneLabel };
    });

    if (!q) return list;
    return list.filter(
      ({ note, clusterLabel, toneLabel }) =>
        note.text.toLowerCase().includes(q) ||
        clusterLabel.toLowerCase().includes(q) ||
        toneLabel.toLowerCase().includes(q),
    );
  }, [board.clusters, board.notes, query]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const selectNote = (note: Note) => {
    onJumpToNote(note.id);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="wereqet-dialog-backdrop" />
      <DialogContent className="wereqet-dialog">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
          }}
        >
          <div>
            <DialogTitle
              style={{
                margin: 0,
                fontSize: "1rem",
                fontWeight: 600,
              }}
            >
              Jump to Note
            </DialogTitle>
            <DialogDescription
              style={{
                margin: "2px 0 0",
                fontSize: "0.78rem",
                color: "var(--ink-muted)",
              }}
            >
              Filter notes by text, cluster label, or paper tone.
            </DialogDescription>
          </div>
          <DialogClose
            className="wereqet-hud-btn wereqet-hud-btn-icon"
            aria-label="Close jump to note dialog"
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

        <input
          ref={inputRef}
          type="search"
          className="wereqet-search-input"
          value={query}
          aria-label="Search notes on this desk"
          placeholder="Search notes, clusters, or tones (e.g. sage, checklist)…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(matches.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && matches[activeIndex]) {
              e.preventDefault();
              selectNote(matches[activeIndex].note);
            }
          }}
        />

        <ul className="wereqet-search-list" role="listbox" aria-label="Matching notes">
          {matches.length === 0 ? (
            <li
              style={{
                padding: "16px 8px",
                textAlign: "center",
                color: "var(--ink-muted)",
                fontSize: "0.82rem",
              }}
            >
              No notes match “{query}”.
            </li>
          ) : (
            matches.map(({ note, clusterLabel }, index) => {
              const firstLine = note.text.split("\n")[0]?.trim() || "Empty note";
              return (
                <li key={note.id} role="option" aria-selected={index === activeIndex}>
                  <button
                    type="button"
                    className="wereqet-search-item"
                    data-active={index === activeIndex ? "true" : "false"}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectNote(note)}
                  >
                    <span
                      className="wereqet-swatch-dot"
                      style={{
                        backgroundColor: `var(--tone-${note.tone})`,
                        flexShrink: 0,
                      }}
                      aria-hidden="true"
                    />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {firstLine}
                    </span>
                    {clusterLabel ? (
                      <span className="wereqet-mono-tag" style={{ flexShrink: 0 }}>
                        {clusterLabel}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
