"use client";

import * as React from "react";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { BOARD_NAME_MAX_LENGTH, type Board } from "../lib/seleda/types";
import { Icon } from "./icons";

interface BoardSwitcherProps {
  boards: Board[];
  activeBoard: Board;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onDuplicateBoard: () => void;
  onRenameBoard: (boardId: string, name: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onResetStarter: () => void;
  onRequestImport: () => void;
}

export function BoardSwitcher({
  boards,
  activeBoard,
  onSelectBoard,
  onCreateBoard,
  onDuplicateBoard,
  onRenameBoard,
  onDeleteBoard,
  onResetStarter,
  onRequestImport,
}: BoardSwitcherProps) {
  const [open, setOpen] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState(activeBoard.name);

  React.useEffect(() => {
    setNameDraft(activeBoard.name);
    setRenaming(false);
  }, [activeBoard.id, activeBoard.name, open]);

  const commitRename = () => {
    const trimmed = nameDraft.trim().slice(0, BOARD_NAME_MAX_LENGTH);
    if (trimmed && trimmed !== activeBoard.name) {
      onRenameBoard(activeBoard.id, trimmed);
    } else {
      setNameDraft(activeBoard.name);
    }
    setRenaming(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="seleda-hud-btn">
        <span className="seleda-board-name seleda-truncate">{activeBoard.name}</span>
        <span className="seleda-mono-tag">{activeBoard.notes.length}</span>
        <span className="visually-hidden"> notes — switch or manage boards</span>
        <Icon name="chevron-down" size={13} />
      </PopoverTrigger>

      <PopoverContent
        className="seleda-popover seleda-switcher-popover"
        side="bottom"
        align="start"
        sideOffset={8}
      >
        <PopoverTitle className="seleda-popover-heading">Local Boards</PopoverTitle>

        <div className="seleda-switcher-rename">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitRename();
              }}
              className="seleda-switcher-form"
            >
              <label htmlFor="seleda-board-rename" className="visually-hidden">
                Board name
              </label>
              <input
                id="seleda-board-rename"
                type="text"
                className="seleda-switcher-input"
                value={nameDraft}
                maxLength={BOARD_NAME_MAX_LENGTH}
                autoFocus
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setNameDraft(activeBoard.name);
                    setRenaming(false);
                  }
                }}
              />
            </form>
          ) : (
            <button
              type="button"
              className="seleda-menu-item"
              onClick={() => setRenaming(true)}
            >
              <span>Rename “{activeBoard.name}”</span>
              <span className="seleda-mono-tag">Edit</span>
            </button>
          )}
        </div>

        <div className="seleda-menu-sep" />

        <div className="seleda-switcher-list">
          {boards.map((board) => {
            const isActive = board.id === activeBoard.id;
            return (
              <div key={board.id} className="seleda-switcher-row">
                <button
                  type="button"
                  className="seleda-menu-item seleda-flex-1"
                  data-active={isActive ? "true" : "false"}
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => {
                    onSelectBoard(board.id);
                    setOpen(false);
                  }}
                >
                  <span className="seleda-truncate">{board.name}</span>
                  <span className="seleda-mono-tag">{board.notes.length}</span>
                </button>

                {boards.length > 1 ? (
                  <button
                    type="button"
                    className="seleda-note-tool-btn"
                    data-danger="true"
                    aria-label={`Delete board ${board.name}`}
                    onClick={() => onDeleteBoard(board.id)}
                  >
                    <Icon name="close" size={13} />
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="seleda-menu-sep" />

        <div className="seleda-col seleda-switcher-actions">
          <button
            type="button"
            className="seleda-menu-item"
            onClick={() => {
              onCreateBoard();
              setOpen(false);
            }}
          >
            <span>+ New blank board</span>
          </button>
          <button
            type="button"
            className="seleda-menu-item"
            onClick={() => {
              onDuplicateBoard();
              setOpen(false);
            }}
          >
            <span>Duplicate current board</span>
          </button>
          <button
            type="button"
            className="seleda-menu-item"
            onClick={() => {
              setOpen(false);
              onRequestImport();
            }}
          >
            <span className="seleda-inline-flex seleda-flex-gap">
              <Icon name="import" size={14} />
              <span>Import board / backup…</span>
            </span>
            <span className="seleda-mono-tag">.json</span>
          </button>
          <button
            type="button"
            className="seleda-menu-item"
            onClick={() => {
              onResetStarter();
              setOpen(false);
            }}
          >
            <span>New playable starter desk</span>
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
