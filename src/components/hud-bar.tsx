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
import type { Board } from "../lib/wereqet/types";
import { BoardSwitcher } from "./board-switcher";

interface HudBarProps {
  boards: Board[];
  activeBoard: Board;
  breezeEnabled: boolean;
  muted: boolean;
  zoom: number;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onDuplicateBoard: () => void;
  onRenameBoard: (boardId: string, name: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onResetStarter: () => void;
  onAddNote: () => void;
  onToggleBreeze: (next: boolean) => void;
  onTriggerGust: () => void;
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
  breezeEnabled,
  muted,
  zoom,
  onSelectBoard,
  onCreateBoard,
  onDuplicateBoard,
  onRenameBoard,
  onDeleteBoard,
  onResetStarter,
  onAddNote,
  onToggleBreeze,
  onTriggerGust,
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
            aria-label="Import Wereqet board JSON file"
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

          {/* Two-state Theme Toggle with pure-CSS icon & accessible text branching */}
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

      {/* Bottom-Center Quiet Dock using @ui-sdk/react Toolbar */}
      <div className="wereqet-hud-bottom">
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

          <ToolbarSeparator className="wereqet-hud-sep" />

          <HudTooltip label="Ambient Breeze mode" shortcut="B" side="top">
            <Toggle
              className="wereqet-hud-btn"
              pressed={breezeEnabled}
              onPressedChange={(next) => onToggleBreeze(next)}
              aria-label="Ambient Breeze mode"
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
                <path d="M12.8 19.6A2 2 0 1 0 14 16H2" />
                <path d="M17.5 8a2.5 2.5 0 1 1 2 4H2" />
                <path d="M9.8 4.4A2 2 0 1 1 11 8H2" />
              </svg>
              <span className="wereqet-btn-label-sm">Breeze</span>
            </Toggle>
          </HudTooltip>

          <HudTooltip label="Sweep Wind Gust" shortcut="G" side="top">
            <ToolbarButton
              className="wereqet-hud-btn"
              onClick={onTriggerGust}
              aria-label="Sweep Wind Gust"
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
                <path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2" />
                <path d="M9.6 4.6A2 2 0 1 1 11 8H2" />
                <path d="M12.6 19.4A2 2 0 1 0 14 16H2" />
              </svg>
              <span className="wereqet-btn-label-sm">Gust</span>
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
              aria-label={`Zoom ${Math.round(zoom * 100)} percent. Reset view`}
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
          Double-click desk to write · Flick to glide &amp; snap ·{" "}
          <kbd className="wereqet-kbd">Alt</kbd>+drag to peel ·{" "}
          <kbd className="wereqet-kbd">Shift</kbd>+drag for wind gust
        </div>
      </div>
    </>
  );
}
