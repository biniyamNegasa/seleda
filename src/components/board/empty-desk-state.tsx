"use client";

import * as React from "react";
import type { TemplateId } from "../../lib/seleda/templates";
import { BrandMark, Icon } from "../icons";

interface EmptyDeskStateProps {
  onAddNote: () => void;
  onInsertTemplate: (templateId: TemplateId) => void;
  onResetStarter: () => void;
}

export const EmptyDeskState = React.memo(function EmptyDeskState({
  onAddNote,
  onInsertTemplate,
  onResetStarter,
}: EmptyDeskStateProps) {
  const stopProp = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div className="seleda-empty-desk" aria-label="Empty desk">
      <div
        className="seleda-empty-card"
        onPointerDown={stopProp}
        onDoubleClick={stopProp}
      >
        <div className="seleda-empty-mark" aria-hidden="true">
          <BrandMark size={30} />
        </div>
        <h2 className="seleda-empty-title">A fresh desk</h2>
        <p className="seleda-empty-desc">
          Double-click anywhere, paste a list to split into sheets, or drop your first paper note.
        </p>
        <div className="seleda-empty-actions">
          <button
            type="button"
            className="seleda-hud-btn seleda-hud-btn-accent"
            onClick={onAddNote}
          >
            <Icon name="plus" size={14} />
            <span>New note</span>
            <kbd className="seleda-kbd">N</kbd>
          </button>
          <button
            type="button"
            className="seleda-hud-btn seleda-empty-secondary"
            onClick={() => onInsertTemplate("flowchart")}
          >
            <Icon name="diagram" size={14} />
            <span>Flowchart</span>
          </button>
          <button
            type="button"
            className="seleda-hud-btn seleda-empty-secondary"
            onClick={onResetStarter}
          >
            <Icon name="refresh" size={14} />
            <span>Studio Desk</span>
          </button>
        </div>
      </div>
    </div>
  );
});
