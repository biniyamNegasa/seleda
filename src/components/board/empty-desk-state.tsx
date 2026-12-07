"use client";

import * as React from "react";
import type { TemplateId } from "../../lib/wereqet/templates";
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
    <div className="wereqet-empty-desk" aria-label="Empty desk">
      <div
        className="wereqet-empty-card"
        onPointerDown={stopProp}
        onDoubleClick={stopProp}
      >
        <div className="wereqet-empty-mark" aria-hidden="true">
          <BrandMark size={30} />
        </div>
        <h2 className="wereqet-empty-title">A fresh desk</h2>
        <p className="wereqet-empty-desc">
          Double-click anywhere, paste a list to split into sheets, or drop your first paper note.
        </p>
        <div className="wereqet-empty-actions">
          <button
            type="button"
            className="wereqet-hud-btn wereqet-hud-btn-accent"
            onClick={onAddNote}
          >
            <Icon name="plus" size={14} />
            <span>New note</span>
            <kbd className="wereqet-kbd">N</kbd>
          </button>
          <button
            type="button"
            className="wereqet-hud-btn wereqet-empty-secondary"
            onClick={() => onInsertTemplate("flowchart")}
          >
            <Icon name="diagram" size={14} />
            <span>Flowchart</span>
          </button>
          <button
            type="button"
            className="wereqet-hud-btn wereqet-empty-secondary"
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
