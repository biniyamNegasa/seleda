"use client";

import * as React from "react";
import { toast } from "@ui-sdk/react/toast";
import type { InkToolMode } from "../components/hud-bar";
import { detectSmartPaste } from "../lib/wereqet/smart-paste";
import type { Camera } from "../lib/wereqet/types";
import { ZOOM_STEP_FACTOR } from "./use-camera";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function hasOpenOverlay(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"], [role="menu"], [role="alertdialog"]'));
}

export interface DeskShortcutsDeps {
  cameraRef: React.RefObject<Camera>;
  selectedIdsRef: React.RefObject<Set<string>>;
  editingNoteIdRef: React.RefObject<string | null>;
  selectedConnectorIdRef: React.RefObject<string | null>;
  pendingConnectFromIdRef: React.RefObject<string | null>;
  inkModeRef: React.RefObject<InkToolMode>;
  isPreviewMode: boolean;
  spotlightQuery: string;
  searchOpen: boolean;
  shortcutsOpen: boolean;
  setSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setInkMode: React.Dispatch<React.SetStateAction<InkToolMode>>;
  setEditingNoteId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedConnectorId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  setPendingConnectFromId: React.Dispatch<React.SetStateAction<string | null>>;
  setSpotlightQuery: React.Dispatch<React.SetStateAction<string>>;
  createNoteAt: (worldX: number, worldY: number, opts?: { text?: string; autoEdit?: boolean }) => string;
  handleSplitNoteIntoSheets: (sourceNoteId: string, items: string[]) => void;
  handlePasteImage: (file: File | Blob) => void;
  handleAddNoteAtCenter: () => void;
  handleUndo: () => boolean;
  handleRedo: () => boolean;
  handleDeleteConnector: (id: string) => void;
  deleteNotesById: (ids: Set<string>) => void;
  handleGroupByColor: () => void;
  handleToggleTheme: () => void;
  handleToggleMute: () => void;
  handleResetView: () => void;
  zoomAtPoint: (factor: number) => void;
  announce: (msg: string) => void;
}

export function useDeskShortcuts(deps: DeskShortcutsDeps) {
  const depsRef = React.useRef(deps);
  depsRef.current = deps;

  React.useEffect(() => {
    let pendingNewNoteKey = false;
    const onBlur = () => {
      pendingNewNoteKey = false;
    };

    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target) || hasOpenOverlay() || depsRef.current.isPreviewMode) return;

      // Check for pasted image files first (screenshots, copied photos)
      const items = e.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              depsRef.current.handlePasteImage(file);
              return;
            }
          }
        }
      }

      const text = e.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      e.preventDefault();
      const cam = depsRef.current.cameraRef.current;
      const createdId = depsRef.current.createNoteAt(-cam.x / cam.zoom, -cam.y / cam.zoom, {
        text,
        autoEdit: false,
      });
      const split = detectSmartPaste(text);
      if (split) {
        toast(`Pasted as 1 note — split into ${split.items.length} sheets?`, {
          action: {
            label: `Split (${split.items.length})`,
            onAction: () => depsRef.current.handleSplitNoteIntoSheets(createdId, split.items),
          },
        });
      } else {
        toast("Pasted text as a new paper note");
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const d = depsRef.current;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        d.setShortcutsOpen(false);
        d.setSearchOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && !isTypingTarget(e.target) && !hasOpenOverlay() && !d.isPreviewMode) {
        const lower = e.key.toLowerCase();
        if (lower === "z") {
          e.preventDefault();
          if (e.shiftKey) d.handleRedo();
          else d.handleUndo();
          return;
        }
        if (lower === "y" && !e.shiftKey) {
          e.preventDefault();
          d.handleRedo();
          return;
        }
      }

      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !isTypingTarget(e.target) &&
        !hasOpenOverlay() &&
        !d.isPreviewMode
      ) {
        if (d.selectedConnectorIdRef.current) {
          e.preventDefault();
          d.handleDeleteConnector(d.selectedConnectorIdRef.current);
          return;
        }
        if (d.selectedIdsRef.current.size > 1) {
          e.preventDefault();
          d.deleteNotesById(new Set(d.selectedIdsRef.current));
          return;
        }
      }

      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;

      if (e.key === "?") {
        e.preventDefault();
        d.setSearchOpen(false);
        d.setShortcutsOpen((prev) => !prev);
        return;
      }

      if (d.shortcutsOpen || d.searchOpen || hasOpenOverlay()) return;

      const key = e.key;
      if ((key === "n" || key === "N") && !e.repeat && !d.isPreviewMode) {
        e.preventDefault();
        pendingNewNoteKey = true;
      } else if (key === "/") {
        e.preventDefault();
        d.setSearchOpen(true);
      } else if ((key === "i" || key === "I") && !d.isPreviewMode) {
        e.preventDefault();
        d.setInkMode((prev) => (prev === "off" ? "pen" : "off"));
      } else if ((key === "g" || key === "G") && !d.isPreviewMode) {
        e.preventDefault();
        d.handleGroupByColor();
      } else if (key === "d" || key === "D") {
        e.preventDefault();
        d.handleToggleTheme();
      } else if (key === "m" || key === "M") {
        e.preventDefault();
        d.handleToggleMute();
      } else if (key === "0") {
        e.preventDefault();
        d.handleResetView();
      } else if (key === "=" || key === "+") {
        e.preventDefault();
        d.zoomAtPoint(ZOOM_STEP_FACTOR);
      } else if (key === "-" || key === "_") {
        e.preventDefault();
        d.zoomAtPoint(1 / ZOOM_STEP_FACTOR);
      } else if (key === "Escape") {
        if (d.pendingConnectFromIdRef.current) {
          d.setPendingConnectFromId(null);
          d.announce("Cancelled note linking");
        } else if (d.inkModeRef.current !== "off") {
          d.setInkMode("off");
        } else if (d.editingNoteIdRef.current) {
          d.setEditingNoteId(null);
        } else if (d.selectedConnectorIdRef.current) {
          d.setSelectedConnectorId(null);
        } else if (d.selectedIdsRef.current.size > 0) {
          d.setSelectedNoteIds(new Set());
        } else if (d.spotlightQuery) {
          d.setSpotlightQuery("");
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (pendingNewNoteKey && (e.key === "n" || e.key === "N")) {
        pendingNewNoteKey = false;
        e.preventDefault();
        depsRef.current.handleAddNoteAtCenter();
      }
    };

    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
