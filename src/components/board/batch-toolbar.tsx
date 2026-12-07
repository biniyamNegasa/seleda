"use client";

import * as React from "react";
import type { TidyMode } from "../../lib/wereqet/tidy";
import { PAPER_TONES, type PaperTone } from "../../lib/wereqet/types";

interface BatchToolbarProps {
  previewBoardName: string | null;
  pendingConnectFromId: string | null;
  multiSelectCount: number;
  spotlightQuery: string;
  spotlightMatchCount: number;
  allNotesOffscreen: boolean;
  onSavePreviewCopy: () => void;
  onExitPreview: () => void;
  onCancelConnect: () => void;
  onBatchTone: (tone: PaperTone) => void;
  onBatchTidy: (mode: TidyMode) => void;
  onBatchTogglePin: () => void;
  onBatchDelete: () => void;
  onClearSelection: () => void;
  onClearSpotlight: () => void;
  onResetView: () => void;
}

export const BatchToolbar = React.memo(function BatchToolbar({
  previewBoardName,
  pendingConnectFromId,
  multiSelectCount,
  spotlightQuery,
  spotlightMatchCount,
  allNotesOffscreen,
  onSavePreviewCopy,
  onExitPreview,
  onCancelConnect,
  onBatchTone,
  onBatchTidy,
  onBatchTogglePin,
  onBatchDelete,
  onClearSelection,
  onClearSpotlight,
  onResetView,
}: BatchToolbarProps) {
  if (previewBoardName !== null) {
    return (
      <div className="wereqet-floating-banner wereqet-preview-banner" role="region" aria-label="Shared board preview">
        <span className="wereqet-preview-text">
          Previewing <strong>“{previewBoardName}”</strong> (read-only)
        </span>
        <button
          type="button"
          className="wereqet-hud-btn wereqet-hud-btn-xs wereqet-hud-btn-accent"
          onClick={onSavePreviewCopy}
        >
          Save copy to my desk
        </button>
        <button
          type="button"
          className="wereqet-note-tool-btn"
          onClick={onExitPreview}
        >
          Back to my desk
        </button>
      </div>
    );
  }

  if (pendingConnectFromId) {
    return (
      <div className="wereqet-floating-banner" role="status" aria-live="polite">
        <span>Select another note to connect</span>
        <button type="button" className="wereqet-note-tool-btn" onClick={onCancelConnect}>
          Cancel
        </button>
      </div>
    );
  }

  if (multiSelectCount > 1) {
    return (
      <div
        className="wereqet-floating-banner"
        role="toolbar"
        aria-label="Multi-selected notes actions"
      >
        <span className="wereqet-mono-tag wereqet-ink-text">{multiSelectCount} selected</span>
        <span className="wereqet-hud-sep" aria-hidden="true" />
        {PAPER_TONES.map((tone) => (
          <button
            key={tone.id}
            type="button"
            className="wereqet-swatch"
            aria-label={`Set selected notes to ${tone.label} paper`}
            onClick={() => onBatchTone(tone.id)}
          >
            <span
              className="wereqet-swatch-dot"
              style={{ backgroundColor: `var(--tone-${tone.id})` }}
              aria-hidden="true"
            />
          </button>
        ))}
        <span className="wereqet-hud-sep" aria-hidden="true" />
        <button
          type="button"
          className="wereqet-note-tool-btn"
          title="Tidy selected notes into a clean grid"
          onClick={() => onBatchTidy("grid")}
        >
          Tidy
        </button>
        <button
          type="button"
          className="wereqet-note-tool-btn"
          title="Align selected notes in a horizontal row"
          onClick={() => onBatchTidy("row")}
        >
          Row
        </button>
        <button
          type="button"
          className="wereqet-note-tool-btn"
          title="Align selected notes in a vertical column"
          onClick={() => onBatchTidy("column")}
        >
          Col
        </button>
        <span className="wereqet-hud-sep" aria-hidden="true" />
        <button type="button" className="wereqet-note-tool-btn" onClick={onBatchTogglePin}>
          Pin
        </button>
        <button
          type="button"
          className="wereqet-note-tool-btn"
          data-danger="true"
          onClick={onBatchDelete}
        >
          Delete
        </button>
        <button
          type="button"
          className="wereqet-note-tool-btn"
          aria-label="Clear selection"
          onClick={onClearSelection}
        >
          ×
        </button>
      </div>
    );
  }

  if (spotlightQuery) {
    return (
      <div className="wereqet-floating-banner" role="status" aria-live="polite">
        <span>
          Spotlight: <strong>{spotlightQuery}</strong> ({spotlightMatchCount}{" "}
          {spotlightMatchCount === 1 ? "match" : "matches"})
        </span>
        <button type="button" className="wereqet-note-tool-btn" onClick={onClearSpotlight}>
          Clear
        </button>
      </div>
    );
  }

  if (allNotesOffscreen) {
    return (
      <div className="wereqet-floating-banner">
        <span>Notes are off-screen</span>
        <button
          type="button"
          className="wereqet-hud-btn wereqet-hud-btn-primary wereqet-hud-btn-xs"
          onClick={onResetView}
        >
          Fit view
        </button>
      </div>
    );
  }

  return null;
});
