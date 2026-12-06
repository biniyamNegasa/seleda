"use client";

import * as React from "react";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/react/toolbar";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import { DESK_TEMPLATES, type TemplateId } from "../lib/wereqet/templates";
import {
  INK_COLORS,
  type Board,
  type InkColor,
} from "../lib/wereqet/types";
import { BoardSwitcher } from "./board-switcher";

export type InkToolMode = "off" | "pen" | "eraser";

interface HudBarProps {
  boards: Board[];
  activeBoard: Board;
  muted: boolean;
  zoom: number;
  inkMode: InkToolMode;
  inkColor: InkColor;
  strokeCount: number;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onDuplicateBoard: () => void;
  onRenameBoard: (boardId: string, name: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onResetStarter: () => void;
  onAddNote: () => void;
  onInsertTemplate: (templateId: TemplateId) => void;
  onSetInkMode: (mode: InkToolMode) => void;
  onSetInkColor: (color: InkColor) => void;
  onClearInk: () => void;
  onGroupByColor: () => void;
  onToggleTheme: () => void;
  onToggleMute: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  onShareLink: () => void;
  onExportPng: () => void;
  onExportMarkdown: () => void;
  onExportJson: () => void;
  onImportJsonFile: (file: File) => void;
  onOpenSearch: () => void;
  onOpenShortcuts: () => void;
}

function HudTooltip({
  label,
  shortcut,
  side = "bottom",
  children,
}: {
  label: string;
  shortcut?: string;
  side?: "top" | "bottom";
  children: React.ReactElement;
}) {
  return (
    <Tooltip delay={350}>
      <TooltipTrigger render={children} />
      <TooltipContent className="wereqet-tooltip" side={side} sideOffset={8}>
        <span>{label}</span>
        {shortcut ? (
          <TooltipShortcut
            className="wereqet-tooltip-shortcut"
            shortcut={shortcut}
          />
        ) : null}
      </TooltipContent>
    </Tooltip>
  );
}

export function HudBar({
  boards,
  activeBoard,
  muted,
  zoom,
  inkMode,
  inkColor,
  strokeCount,
  onSelectBoard,
  onCreateBoard,
  onDuplicateBoard,
  onRenameBoard,
  onDeleteBoard,
  onResetStarter,
  onAddNote,
  onInsertTemplate,
  onSetInkMode,
  onSetInkColor,
  onClearInk,
  onGroupByColor,
  onToggleTheme,
  onToggleMute,
  onZoomIn,
  onZoomOut,
  onResetView,
  onShareLink,
  onExportPng,
  onExportMarkdown,
  onExportJson,
  onImportJsonFile,
  onOpenSearch,
  onOpenShortcuts,
}: HudBarProps) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <>
      <header className="wereqet-hud-top">
        {/* Top-Left: Wordmark + Multi-board Switcher */}
        <div className="wereqet-hud-pill">
          <h1 className="wereqet-brand">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
              style={{ flexShrink: 0 }}
            >
              <rect
                x="3.5"
                y="5"
                width="13"
                height="14"
                rx="2"
                transform="rotate(-7 10 12)"
                fill="#f7e8a4"
                stroke="currentColor"
                strokeOpacity="0.32"
                strokeWidth="1.4"
              />
              <rect
                x="7.5"
                y="5.5"
                width="13"
                height="14"
                rx="2"
                transform="rotate(4 14 12.5)"
                fill="#fbf7ec"
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1.4"
              />
              <circle cx="14.2" cy="8.4" r="1.6" fill="var(--accent)" />
            </svg>
            <span className="wereqet-brand-text">Wereqet</span>
            <span className="wereqet-brand-am" lang="am">
              ወረቀት
            </span>
          </h1>

          <span className="wereqet-hud-sep" aria-hidden="true" />

          <BoardSwitcher
            boards={boards}
            activeBoard={activeBoard}
            onSelectBoard={onSelectBoard}
            onCreateBoard={onCreateBoard}
            onDuplicateBoard={onDuplicateBoard}
            onRenameBoard={onRenameBoard}
            onDeleteBoard={onDeleteBoard}
            onResetStarter={onResetStarter}
          />
        </div>

        {/* Top-Right: Search, Share/Export, Theme, Sound, Help */}
        <div className="wereqet-hud-pill">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportJsonFile(file);
                e.target.value = "";
              }
            }}
          />

          <HudTooltip label="Jump to note" shortcut="Mod+K">
            <button
              type="button"
              className="wereqet-hud-btn wereqet-hud-btn-icon"
              aria-label="Search and jump to note"
              onClick={onOpenSearch}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </button>
          </HudTooltip>

          <Menu>
            <MenuTrigger className="wereqet-hud-btn" aria-label="Share and export board">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                <polyline points="16 6 12 2 8 6" />
                <line x1="12" x2="12" y1="2" y2="15" />
              </svg>
              <span className="wereqet-btn-label-sm">Share</span>
            </MenuTrigger>

            <MenuContent className="wereqet-menu" side="bottom" align="end" sideOffset={8}>
              <MenuItem className="wereqet-menu-item" onSelect={onShareLink}>
                <span>Copy share link</span>
                <span className="wereqet-mono-tag">URL</span>
              </MenuItem>
              <MenuItem className="wereqet-menu-item" onSelect={onExportPng}>
                <span>Export PNG snapshot</span>
                <span className="wereqet-mono-tag">PNG</span>
              </MenuItem>
              <MenuItem className="wereqet-menu-item" onSelect={onExportMarkdown}>
                <span>Export Markdown</span>
                <span className="wereqet-mono-tag">.md</span>
              </MenuItem>
              <MenuSeparator className="wereqet-menu-sep" />
              <MenuItem className="wereqet-menu-item" onSelect={onExportJson}>
                <span>Export board JSON</span>
              </MenuItem>
              <MenuItem
                className="wereqet-menu-item"
                onSelect={() => fileInputRef.current?.click()}
              >
                <span>Import board JSON…</span>
              </MenuItem>
            </MenuContent>
          </Menu>

          <span className="wereqet-hud-sep" aria-hidden="true" />

          <HudTooltip label="Daylight / Night lamp" shortcut="D">
            <button
              type="button"
              className="wereqet-hud-btn wereqet-hud-btn-icon"
              onClick={onToggleTheme}
            >
              <span className="theme-icon-to-dark">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
                <span className="visually-hidden">Switch to Night lamp theme</span>
              </span>
              <span className="theme-icon-to-light">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2" />
                  <path d="M12 20v2" />
                  <path d="m4.93 4.93 1.41 1.41" />
                  <path d="m17.66 17.66 1.41 1.41" />
                  <path d="M2 12h2" />
                  <path d="M20 12h2" />
                  <path d="m6.34 17.66-1.41 1.41" />
                  <path d="m19.07 4.93-1.41 1.41" />
                </svg>
                <span className="visually-hidden">Switch to Daylight theme</span>
              </span>
            </button>
          </HudTooltip>

          <HudTooltip label={muted ? "Sound muted" : "Paper & magnet sound"} shortcut="M">
            <button
              type="button"
              className="wereqet-hud-btn wereqet-hud-btn-icon"
              aria-label="Paper and magnet sound"
              aria-pressed={!muted}
              onClick={onToggleMute}
            >
              {muted ? (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
                  <line x1="22" x2="16" y1="9" y2="15" />
                  <line x1="16" x2="22" y1="9" y2="15" />
                </svg>
              ) : (
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z" />
                  <path d="M16 9a5 5 0 0 1 0 6" />
                  <path d="M19.364 18.364a9 9 0 0 0 0-12.728" />
                </svg>
              )}
            </button>
          </HudTooltip>

          <HudTooltip label="Desk guide & shortcuts" shortcut="?">
            <button
              type="button"
              className="wereqet-hud-btn wereqet-hud-btn-icon"
              aria-label="Keyboard shortcuts and desk guide"
              onClick={onOpenShortcuts}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <path d="M12 17h.01" />
              </svg>
            </button>
          </HudTooltip>
        </div>
      </header>

      {/* Bottom-Center Quiet Dock */}
      <nav className="wereqet-hud-bottom" aria-label="Desk controls">
        {/* Contextual Ink Pen Controls — visible only while drawing/erasing */}
        {inkMode !== "off" ? (
          <div
            className="wereqet-hud-pill"
            role="toolbar"
            aria-label="Ink pen controls"
          >
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                className="wereqet-swatch"
                aria-label={c.label}
                aria-pressed={inkMode === "pen" && inkColor === c.id}
                onClick={() => {
                  onSetInkColor(c.id);
                  onSetInkMode("pen");
                }}
              >
                <span
                  className="wereqet-swatch-dot"
                  style={{ backgroundColor: c.dayStroke }}
                  aria-hidden="true"
                />
              </button>
            ))}

            <span className="wereqet-hud-sep" aria-hidden="true" />

            <button
              type="button"
              className="wereqet-hud-btn"
              style={{ minHeight: "28px", padding: "0 9px", fontSize: "0.75rem" }}
              aria-pressed={inkMode === "eraser"}
              onClick={() => onSetInkMode(inkMode === "eraser" ? "pen" : "eraser")}
            >
              Eraser
            </button>

            {strokeCount > 0 ? (
              <button
                type="button"
                className="wereqet-hud-btn"
                style={{
                  minHeight: "28px",
                  padding: "0 9px",
                  fontSize: "0.75rem",
                  color: "var(--danger)",
                }}
                onClick={onClearInk}
              >
                Clear
              </button>
            ) : null}

            <button
              type="button"
              className="wereqet-hud-btn"
              style={{ minHeight: "28px", padding: "0 9px", fontSize: "0.75rem" }}
              onClick={() => onSetInkMode("off")}
            >
              Done
            </button>
          </div>
        ) : null}

        <Toolbar
          className="wereqet-hud-pill"
          aria-label="Desk actions"
          orientation="horizontal"
        >
          <HudTooltip label="New paper note" shortcut="N" side="top">
            <ToolbarButton
              className="wereqet-hud-btn wereqet-hud-btn-primary"
              onClick={onAddNote}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="M12 5v14" />
              </svg>
              <span>Note</span>
            </ToolbarButton>
          </HudTooltip>

          {/* Templates Menu (Pele Diagrams + Starter Clusters) */}
          <Menu>
            <MenuTrigger
              className="wereqet-hud-btn"
              aria-label="Templates: insert diagram or note"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="2" y="8" width="6" height="8" rx="1.5" />
                <rect x="16" y="3" width="6" height="6" rx="1.5" />
                <rect x="16" y="15" width="6" height="6" rx="1.5" />
                <path d="M8 12h4v-6h4" />
                <path d="M12 12v6h4" />
              </svg>
              <span className="wereqet-btn-label-sm">Templates</span>
            </MenuTrigger>

            <MenuContent className="wereqet-menu" side="top" align="center" sideOffset={10}>
              {DESK_TEMPLATES.map((tpl) => (
                <MenuItem
                  key={tpl.id}
                  className="wereqet-menu-item"
                  onSelect={() => onInsertTemplate(tpl.id)}
                >
                  <span style={{ display: "flex", flexDirection: "column", gap: "1px" }}>
                    <span>{tpl.label}</span>
                    <span style={{ fontSize: "0.7rem", color: "var(--ink-muted)" }}>
                      {tpl.description}
                    </span>
                  </span>
                  <span className="wereqet-mono-tag">{tpl.badge}</span>
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>

          <ToolbarSeparator className="wereqet-hud-sep" />

          <HudTooltip label="Desk ink pen" shortcut="I" side="top">
            <Toggle
              className="wereqet-hud-btn"
              pressed={inkMode !== "off"}
              onPressedChange={(next) => onSetInkMode(next ? "pen" : "off")}
              aria-label="Desk ink pen"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
              <span className="wereqet-btn-label-sm">Ink</span>
            </Toggle>
          </HudTooltip>

          <HudTooltip label="Group loose notes by color" shortcut="G" side="top">
            <ToolbarButton
              className="wereqet-hud-btn"
              onClick={onGroupByColor}
              aria-label="Group loose notes by color"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span className="wereqet-btn-label-sm">Group</span>
            </ToolbarButton>
          </HudTooltip>

          <ToolbarSeparator className="wereqet-hud-sep" />

          <HudTooltip label="Zoom out" shortcut="-" side="top">
            <ToolbarButton
              className="wereqet-hud-btn wereqet-hud-btn-icon"
              aria-label="Zoom out"
              onClick={onZoomOut}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
              </svg>
            </ToolbarButton>
          </HudTooltip>

          <HudTooltip label="Reset & fit view" shortcut="0" side="top">
            <ToolbarButton
              className="wereqet-hud-btn"
              onClick={onResetView}
              aria-label={`${Math.round(zoom * 100)}% zoom — reset and fit view`}
              style={{ minWidth: "52px", padding: "0 6px" }}
            >
              <span className="wereqet-mono-tag" style={{ color: "var(--ink-primary)" }}>
                {Math.round(zoom * 100)}%
              </span>
            </ToolbarButton>
          </HudTooltip>

          <HudTooltip label="Zoom in" shortcut="+" side="top">
            <ToolbarButton
              className="wereqet-hud-btn wereqet-hud-btn-icon"
              aria-label="Zoom in"
              onClick={onZoomIn}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14" />
                <path d="M12 5v14" />
              </svg>
            </ToolbarButton>
          </HudTooltip>
        </Toolbar>

        <div className="wereqet-hint-line" aria-hidden="true">
          Double-click desk to write · Drag edge dot to link ·{" "}
          <kbd className="wereqet-kbd">I</kbd> ink pen ·{" "}
          <kbd className="wereqet-kbd">G</kbd> group loose notes
        </div>
      </nav>
    </>
  );
}
