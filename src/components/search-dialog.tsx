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
import {
  parseSearchQuery,
  searchAcrossBoards,
  toggleQueryToken,
  type SearchNoteMatch,
} from "../lib/wereqet/search";
import type { Board } from "../lib/wereqet/types";
import { Icon } from "./icons";

interface SearchDialogProps {
  open: boolean;
  board: Board;
  boards?: Board[];
  spotlightQuery?: string;
  onOpenChange: (open: boolean) => void;
  onJumpToNote: (noteId: string, boardId?: string) => void;
  onApplySpotlight?: (query: string) => void;
}

const QUICK_FILTERS = [
  { token: "is:todo", label: "To-do" },
  { token: "is:diagram", label: "Diagrams" },
  { token: "is:pinned", label: "Pinned" },
  { token: "is:image", label: "Images" },
] as const;

export function SearchDialog({
  open,
  board,
  boards,
  spotlightQuery = "",
  onOpenChange,
  onJumpToNote,
  onApplySpotlight,
}: SearchDialogProps) {
  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const optionRefs = React.useRef<Map<number, HTMLButtonElement>>(new Map());
  const listboxId = React.useId();

  const allBoards = React.useMemo(() => (boards && boards.length > 0 ? boards : [board]), [board, boards]);

  React.useEffect(() => {
    if (!open) return;
    setQuery(spotlightQuery);
    setActiveIndex(0);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open, spotlightQuery]);

  const parsed = React.useMemo(() => parseSearchQuery(query), [query]);
  const matches = React.useMemo(
    () => searchAcrossBoards(allBoards, board.id, query),
    [allBoards, board.id, query],
  );
  const currentBoardMatchCount = React.useMemo(
    () => matches.filter((m) => m.isCurrentBoard).length,
    [matches],
  );

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  React.useEffect(() => {
    if (open) optionRefs.current.get(activeIndex)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  const selectMatch = (match: SearchNoteMatch) => {
    onJumpToNote(match.note.id, match.boardId);
    onOpenChange(false);
  };

  const activeOptionId =
    matches[activeIndex]
      ? `${listboxId}-opt-${matches[activeIndex].boardId}-${matches[activeIndex].note.id}`
      : undefined;

  const isTokenActive = (token: string) =>
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .includes(token.toLowerCase());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="wereqet-dialog-backdrop" />
      <DialogContent className="wereqet-dialog">
        <div className="wereqet-dialog-header">
          <div>
            <DialogTitle className="wereqet-dialog-title">Search &amp; Spotlight</DialogTitle>
            <DialogDescription className="wereqet-dialog-desc">
              {allBoards.length > 1
                ? `Search across all ${allBoards.length} local boards by text, cluster, tone, or filter.`
                : "Filter notes by text, cluster label, paper tone, or type."}
            </DialogDescription>
          </div>
          <DialogClose
            className="wereqet-hud-btn wereqet-hud-btn-icon"
            aria-label="Close search dialog"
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
          aria-label="Search notes across boards"
          placeholder="Search notes, tone:sage, is:todo, is:diagram…"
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
              selectMatch(matches[activeIndex]);
            }
          }}
        />

        <div className="wereqet-filter-chips" role="group" aria-label="Quick search filters">
          {QUICK_FILTERS.map((f) => {
            const active = isTokenActive(f.token);
            return (
              <button
                key={f.token}
                type="button"
                className="wereqet-filter-chip"
                aria-pressed={active}
                onClick={() => {
                  setQuery((prev) => toggleQueryToken(prev, f.token));
                  inputRef.current?.focus();
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        <div id={listboxId} className="wereqet-search-list" role="listbox" aria-label="Matching notes">
          {matches.length === 0 ? (
            <div className="wereqet-search-empty">No notes match “{query}”.</div>
          ) : (
            matches.map((match, index) => {
              const { note, clusterLabel, boardName, isCurrentBoard } = match;
              const firstLine = note.text.split("\n")[0]?.trim() || note.image?.alt || "Empty note";
              return (
                <button
                  key={`${match.boardId}-${note.id}`}
                  id={`${listboxId}-opt-${match.boardId}-${note.id}`}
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
                  onClick={() => selectMatch(match)}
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
                  {!isCurrentBoard ? (
                    <span className="wereqet-board-badge wereqet-shrink-0">{boardName}</span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>

        {onApplySpotlight && (!parsed.isEmpty || spotlightQuery) ? (
          <div className="wereqet-dialog-footer">
            <span className="wereqet-dialog-meta">
              {parsed.isEmpty
                ? "Spotlight active on desk"
                : `${currentBoardMatchCount} on this board · ${matches.length} total`}
            </span>
            <div className="wereqet-flex-gap">
              {spotlightQuery ? (
                <button
                  type="button"
                  className="wereqet-hud-btn wereqet-hud-btn-xs wereqet-empty-secondary"
                  onClick={() => {
                    onApplySpotlight("");
                    setQuery("");
                    onOpenChange(false);
                  }}
                >
                  Clear spotlight
                </button>
              ) : null}
              {!parsed.isEmpty ? (
                <button
                  type="button"
                  className="wereqet-hud-btn wereqet-hud-btn-xs wereqet-hud-btn-accent"
                  onClick={() => {
                    onApplySpotlight(parsed.raw);
                    onOpenChange(false);
                  }}
                >
                  Spotlight on desk ({currentBoardMatchCount})
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export default SearchDialog;
