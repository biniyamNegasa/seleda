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
import { Icon } from "./icons";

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
  const optionRefs = React.useRef<Map<number, HTMLButtonElement>>(new Map());
  const listboxId = React.useId();

  React.useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = board.notes.map((note) => ({
      note,
      clusterLabel: note.clusterId ? (board.clusters[note.clusterId]?.label?.trim() ?? "") : "",
      toneLabel: PAPER_TONE_MAP[note.tone]?.label ?? note.tone,
    }));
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

  React.useEffect(() => {
    if (open) optionRefs.current.get(activeIndex)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  const selectNote = (note: Note) => {
    onJumpToNote(note.id);
    onOpenChange(false);
  };

  const activeOptionId =
    matches[activeIndex] ? `${listboxId}-opt-${matches[activeIndex].note.id}` : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="wereqet-dialog-backdrop" />
      <DialogContent className="wereqet-dialog">
        <div className="wereqet-dialog-header">
          <div>
            <DialogTitle className="wereqet-dialog-title">Jump to Note</DialogTitle>
            <DialogDescription className="wereqet-dialog-desc">
              Filter notes by text, cluster label, or paper tone.
            </DialogDescription>
          </div>
          <DialogClose
            className="wereqet-hud-btn wereqet-hud-btn-icon"
            aria-label="Close jump to note dialog"
          >
            <Icon name="close" size={16} />
          </DialogClose>
        </div>

        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          className="wereqet-search-input"
          value={query}
          aria-label="Search notes on this desk"
          placeholder="Search notes, clusters, or tones (e.g. slate, checklist)…"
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

        <div id={listboxId} className="wereqet-search-list" role="listbox" aria-label="Matching notes">
          {matches.length === 0 ? (
            <div className="wereqet-search-empty">No notes match “{query}”.</div>
          ) : (
            matches.map(({ note, clusterLabel }, index) => {
              const firstLine = note.text.split("\n")[0]?.trim() || "Empty note";
              return (
                <button
                  key={note.id}
                  id={`${listboxId}-opt-${note.id}`}
                  ref={(el) => {
                    if (el) optionRefs.current.set(index, el);
                    else optionRefs.current.delete(index);
                  }}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === activeIndex}
                  className="wereqet-search-item"
                  data-active={index === activeIndex ? "true" : "false"}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectNote(note)}
                >
                  <span
                    className="wereqet-swatch-dot wereqet-shrink-0"
                    style={{ backgroundColor: `var(--tone-${note.tone})` }}
                    aria-hidden="true"
                  />
                  <span className="wereqet-flex-1 wereqet-truncate">{firstLine}</span>
                  {clusterLabel ? (
                    <span className="wereqet-mono-tag wereqet-shrink-0">{clusterLabel}</span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default SearchDialog;
