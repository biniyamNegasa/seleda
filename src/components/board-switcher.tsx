"use client";

import * as React from "react";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { BOARD_NAME_MAX_LENGTH, type Board } from "../lib/wereqet/types";

interface BoardSwitcherProps {
  boards: Board[];
  activeBoard: Board;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onDuplicateBoard: () => void;
  onRenameBoard: (boardId: string, name: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onResetStarter: () => void;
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
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger
        className="wereqet-hud-btn"
        aria-label={`Current board: ${activeBoard.name}. Switch or manage boards`}
      >
        <span
          style={{
            maxWidth: "150px",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {activeBoard.name}
        </span>
        <span className="wereqet-mono-tag" aria-hidden="true">
          {activeBoard.notes.length}
        </span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </PopoverTrigger>

      <PopoverContent
        className="wereqet-popover"
        side="bottom"
        align="start"
        sideOffset={8}
        style={{ width: "264px", padding: "10px" }}
      >
        <PopoverTitle
          style={{
            margin: "0 0 8px",
            padding: "0 4px",
            fontSize: "0.72rem",
            fontWeight: 600,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: "var(--ink-muted)",
          }}
        >
          Local Boards
        </PopoverTitle>

        {/* Inline rename current board */}
        <div style={{ marginBottom: "8px", padding: "0 2px" }}>
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitRename();
              }}
              style={{ display: "flex", gap: "4px" }}
            >
              <label htmlFor="wereqet-board-rename" className="visually-hidden">
                Board name
              </label>
              <input
                id="wereqet-board-rename"
                type="text"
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
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "5px 8px",
                  borderRadius: "8px",
                  border: "1.5px solid var(--accent)",
                  background: "var(--desk-bg)",
                  fontSize: "0.8125rem",
                  outline: "none",
                }}
              />
            </form>
          ) : (
            <button
              type="button"
              className="wereqet-menu-item"
              onClick={() => setRenaming(true)}
              style={{ border: 0, background: "transparent", textAlign: "left" }}
            >
              <span>Rename “{activeBoard.name}”</span>
              <span className="wereqet-mono-tag">Edit</span>
            </button>
          )}
        </div>

        <div className="wereqet-menu-sep" />

        <div
          style={{
            maxHeight: "200px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
            margin: "4px 0",
          }}
        >
          {boards.map((board) => {
            const isActive = board.id === activeBoard.id;
            return (
              <div
                key={board.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <button
                  type="button"
                  className="wereqet-menu-item"
                  data-active={isActive ? "true" : "false"}
                  aria-current={isActive ? "true" : undefined}
                  style={{
                    flex: 1,
                    border: 0,
                    background: isActive ? "var(--hud-active)" : "transparent",
                    color: isActive ? "var(--accent)" : "var(--ink-primary)",
                    textAlign: "left",
                  }}
                  onClick={() => {
                    onSelectBoard(board.id);
                    setOpen(false);
                  }}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {board.name}
                  </span>
                  <span className="wereqet-mono-tag">{board.notes.length}</span>
                </button>

                {boards.length > 1 ? (
                  <button
                    type="button"
                    className="wereqet-note-tool-btn"
                    data-danger="true"
                    aria-label={`Delete board ${board.name}`}
                    onClick={() => onDeleteBoard(board.id)}
                  >
                    <svg
                      width="13"
                      height="13"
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
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="wereqet-menu-sep" />

        <div style={{ display: "flex", flexDirection: "column", gap: "2px", marginTop: "4px" }}>
          <button
            type="button"
            className="wereqet-menu-item"
            style={{ border: 0, background: "transparent", textAlign: "left" }}
            onClick={() => {
              onCreateBoard();
              setOpen(false);
            }}
          >
            <span>+ New blank board</span>
          </button>

          <button
            type="button"
            className="wereqet-menu-item"
            style={{ border: 0, background: "transparent", textAlign: "left" }}
            onClick={() => {
              onDuplicateBoard();
              setOpen(false);
            }}
          >
            <span>Duplicate current board</span>
          </button>

          <button
            type="button"
            className="wereqet-menu-item"
            style={{ border: 0, background: "transparent", textAlign: "left" }}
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
