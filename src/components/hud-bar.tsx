"use client";

import * as React from "react";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Toolbar, ToolbarButton, ToolbarSeparator } from "@ui-sdk/react/toolbar";
import { Toggle } from "@ui-sdk/react/toggle";
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { DESK_TEMPLATES, type TemplateId } from "../lib/seleda/templates";
import { INK_COLORS, type Board, type InkColor } from "../lib/seleda/types";
import { BoardSwitcher } from "./board-switcher";
import { BrandMark, Icon } from "./icons";

export type InkToolMode = "off" | "pen" | "eraser";

interface HudBarProps {
  boards: Board[];
  activeBoard: Board;
  muted: boolean;
  zoom: number;
  inkMode: InkToolMode;
  inkColor: InkColor;
  strokeCount: number;
  readOnly?: boolean;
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
  onExportWorkspaceBackup: () => void;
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
      <TooltipContent className="seleda-tooltip" side={side} sideOffset={8}>
        <span>{label}</span>
        {shortcut ? <TooltipShortcut className="seleda-tooltip-shortcut" shortcut={shortcut} /> : null}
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
  readOnly = false,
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
  onExportWorkspaceBackup,
  onImportJsonFile,
  onOpenSearch,
  onOpenShortcuts,
}: HudBarProps) {
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <>
      <header className="seleda-hud-top">
        <div className="seleda-hud-pill">
          <h1 className="seleda-brand">
            <BrandMark />
            <span className="seleda-brand-text">Seleda</span>
            <span className="seleda-brand-am" lang="am">
              ሰሌዳ
            </span>
          </h1>

          <span className="seleda-hud-sep" aria-hidden="true" />

          <BoardSwitcher
            boards={boards}
            activeBoard={activeBoard}
            onSelectBoard={onSelectBoard}
            onCreateBoard={onCreateBoard}
            onDuplicateBoard={onDuplicateBoard}
            onRenameBoard={onRenameBoard}
            onDeleteBoard={onDeleteBoard}
            onResetStarter={onResetStarter}
            onRequestImport={() => fileInputRef.current?.click()}
          />
        </div>

        <div className="seleda-hud-pill">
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
              className="seleda-hud-btn seleda-hud-btn-icon"
              aria-label="Search and jump to note"
              onClick={onOpenSearch}
            >
              <Icon name="search" />
            </button>
          </HudTooltip>

          <Menu>
            <MenuTrigger className="seleda-hud-btn" aria-label="Share and export board">
              <Icon name="share" />
              <span className="seleda-btn-label-sm">Share</span>
            </MenuTrigger>

            <MenuContent className="seleda-menu" side="bottom" align="end" sideOffset={8}>
              <MenuItem className="seleda-menu-item" onSelect={onShareLink}>
                <span>Copy share link</span>
                <span className="seleda-mono-tag">URL</span>
              </MenuItem>
              <MenuItem className="seleda-menu-item" onSelect={onExportPng}>
                <span>Export PNG snapshot</span>
                <span className="seleda-mono-tag">PNG</span>
              </MenuItem>
              <MenuItem className="seleda-menu-item" onSelect={onExportMarkdown}>
                <span>Export Markdown</span>
                <span className="seleda-mono-tag">.md</span>
              </MenuItem>
              <MenuSeparator className="seleda-menu-sep" />
              <MenuItem className="seleda-menu-item" onSelect={onExportJson}>
                <span>Export board JSON</span>
                <span className="seleda-mono-tag">.json</span>
              </MenuItem>
              <MenuItem className="seleda-menu-item" onSelect={onExportWorkspaceBackup}>
                <span>Backup all boards</span>
                <span className="seleda-mono-tag">{boards.length}</span>
              </MenuItem>
            </MenuContent>
          </Menu>

          <span className="seleda-hud-sep" aria-hidden="true" />

          <HudTooltip label="Daylight / Night lamp" shortcut="D">
            <button
              type="button"
              className="seleda-hud-btn seleda-hud-btn-icon"
              onClick={onToggleTheme}
            >
              <span className="theme-icon-to-dark">
                <Icon name="moon" />
                <span className="visually-hidden">Switch to Night lamp theme</span>
              </span>
              <span className="theme-icon-to-light">
                <Icon name="sun" />
                <span className="visually-hidden">Switch to Daylight theme</span>
              </span>
            </button>
          </HudTooltip>

          <HudTooltip label={muted ? "Sound muted" : "Paper & magnet sound"} shortcut="M">
            <button
              type="button"
              className="seleda-hud-btn seleda-hud-btn-icon"
              aria-label="Paper and magnet sound"
              aria-pressed={!muted}
              onClick={onToggleMute}
            >
              <Icon name={muted ? "volume-off" : "volume-on"} />
            </button>
          </HudTooltip>

          <HudTooltip label="Desk guide & shortcuts" shortcut="?">
            <button
              type="button"
              className="seleda-hud-btn seleda-hud-btn-icon"
              aria-label="Keyboard shortcuts and desk guide"
              onClick={onOpenShortcuts}
            >
              <Icon name="help" />
            </button>
          </HudTooltip>
        </div>
      </header>

      <nav className="seleda-hud-bottom" aria-label="Desk controls">
        {inkMode !== "off" ? (
          <div className="seleda-hud-pill" role="toolbar" aria-label="Ink pen controls">
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                className="seleda-swatch"
                aria-label={c.label}
                aria-pressed={inkMode === "pen" && inkColor === c.id}
                onClick={() => {
                  onSetInkColor(c.id);
                  onSetInkMode("pen");
                }}
              >
                <span
                  className="seleda-swatch-dot"
                  style={{ backgroundColor: c.dayStroke }}
                  aria-hidden="true"
                />
              </button>
            ))}

            <span className="seleda-hud-sep" aria-hidden="true" />

            <button
              type="button"
              className="seleda-hud-btn seleda-hud-btn-sm"
              aria-pressed={inkMode === "eraser"}
              onClick={() => onSetInkMode(inkMode === "eraser" ? "pen" : "eraser")}
            >
              Eraser
            </button>

            {strokeCount > 0 ? (
              <button
                type="button"
                className="seleda-hud-btn seleda-hud-btn-sm seleda-hud-btn-danger"
                onClick={onClearInk}
              >
                Clear
              </button>
            ) : null}

            <button
              type="button"
              className="seleda-hud-btn seleda-hud-btn-sm"
              onClick={() => onSetInkMode("off")}
            >
              Done
            </button>
          </div>
        ) : null}

        <Toolbar className="seleda-hud-pill" aria-label="Desk actions" orientation="horizontal">
          {!readOnly ? (
            <>
              <HudTooltip label="New paper note" shortcut="N" side="top">
                <ToolbarButton className="seleda-hud-btn seleda-hud-btn-primary" onClick={onAddNote}>
                  <Icon name="plus" size={14} strokeWidth={2.3} />
                  <span>Note</span>
                </ToolbarButton>
              </HudTooltip>

              <Menu>
                <MenuTrigger
                  className="seleda-hud-btn"
                  aria-label="Templates: insert diagram or note"
                >
                  <Icon name="diagram" />
                  <span className="seleda-btn-label-sm">Templates</span>
                </MenuTrigger>

                <MenuContent className="seleda-menu" side="top" align="center" sideOffset={10}>
                  {DESK_TEMPLATES.map((tpl) => (
                    <MenuItem
                      key={tpl.id}
                      className="seleda-menu-item"
                      onSelect={() => onInsertTemplate(tpl.id)}
                    >
                      <span className="seleda-col">
                        <span>{tpl.label}</span>
                        <span className="seleda-tpl-desc">{tpl.description}</span>
                      </span>
                      <span className="seleda-mono-tag">{tpl.badge}</span>
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>

              <ToolbarSeparator className="seleda-hud-sep" />

              <HudTooltip label="Desk ink pen" shortcut="I" side="top">
                <Toggle
                  className="seleda-hud-btn"
                  pressed={inkMode !== "off"}
                  onPressedChange={(next) => onSetInkMode(next ? "pen" : "off")}
                  aria-label="Desk ink pen"
                >
                  <Icon name="pen" />
                  <span className="seleda-btn-label-sm">Ink</span>
                </Toggle>
              </HudTooltip>

              <HudTooltip label="Group loose notes by color" shortcut="G" side="top">
                <ToolbarButton
                  className="seleda-hud-btn"
                  onClick={onGroupByColor}
                  aria-label="Group loose notes by color"
                >
                  <Icon name="group" />
                  <span className="seleda-btn-label-sm">Group</span>
                </ToolbarButton>
              </HudTooltip>

              <ToolbarSeparator className="seleda-hud-sep" />
            </>
          ) : null}

          <HudTooltip label="Zoom out" shortcut="-" side="top">
            <ToolbarButton
              className="seleda-hud-btn seleda-hud-btn-icon"
              aria-label="Zoom out"
              onClick={onZoomOut}
            >
              <Icon name="minus" size={14} />
            </ToolbarButton>
          </HudTooltip>

          <HudTooltip label="Reset & fit view" shortcut="0" side="top">
            <ToolbarButton
              className="seleda-hud-btn seleda-hud-btn-zoom"
              onClick={onResetView}
              aria-label={`${Math.round(zoom * 100)}% zoom — reset and fit view`}
            >
              <span className="seleda-mono-tag seleda-ink-text">{Math.round(zoom * 100)}%</span>
            </ToolbarButton>
          </HudTooltip>

          <HudTooltip label="Zoom in" shortcut="+" side="top">
            <ToolbarButton
              className="seleda-hud-btn seleda-hud-btn-icon"
              aria-label="Zoom in"
              onClick={onZoomIn}
            >
              <Icon name="plus" size={14} />
            </ToolbarButton>
          </HudTooltip>
        </Toolbar>

        <div className="seleda-hint-line" aria-hidden="true">
          {readOnly ? (
            <>
              Read-only preview · Drag desk to pan · Scroll to zoom ·{" "}
              <kbd className="seleda-kbd">0</kbd> fit view
            </>
          ) : (
            <>
              Double-click desk to write · Drag edge dot to link ·{" "}
              <kbd className="seleda-kbd">I</kbd> ink pen ·{" "}
              <kbd className="seleda-kbd">G</kbd> group loose notes
            </>
          )}
        </div>
      </nav>
    </>
  );
}
