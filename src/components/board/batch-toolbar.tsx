"use client";

import * as React from "react";
import { PAPER_TONES, type PaperTone } from "../../lib/wereqet/types";

interface BatchToolbarProps {
  pendingConnectFromId: string | null;
  multiSelectCount: number;
  allNotesOffscreen: boolean;
  onCancelConnect: () => void;
  onBatchTone: (tone: PaperTone) => void;
  onBatchTogglePin: () => void;
  onBatchDelete: () => void;
  onClearSelection: () => void;
  onResetView: () => void;
}

export const BatchToolbar = React.memo(function BatchToolbar({
  pendingConnectFromId,
  multiSelectCount,
  allNotesOffscreen,
  onCancelConnect,
  onBatchTone,
  onBatchTogglePin,
  onBatchDelete,
  onClearSelection,
  onResetView,
}: BatchToolbarProps) {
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
