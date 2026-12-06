"use client";

import * as React from "react";
import {
  CONNECTOR_LABEL_MAX_LENGTH,
  type Connector,
} from "../lib/wereqet/types";

interface ConnectorPillProps {
  connector: Connector;
  selected: boolean;
  midX: number;
  midY: number;
  registerElement: (connectorId: string, el: HTMLElement | null) => void;
  onSelect: (connectorId: string | null) => void;
  onUpdateLabel: (connectorId: string, label: string) => void;
  onToggleColor: (connectorId: string) => void;
  onDelete: (connectorId: string) => void;
}

export const ConnectorPill = React.memo(function ConnectorPill({
  connector,
  selected,
  midX,
  midY,
  registerElement,
  onSelect,
  onUpdateLabel,
  onToggleColor,
  onDelete,
}: ConnectorPillProps) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(connector.label ?? "");
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setDraft(connector.label ?? "");
  }, [connector.label]);

  React.useEffect(() => {
    if (!selected) setEditing(false);
  }, [selected]);

  React.useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const setRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      registerElement(connector.id, el);
    },
    [connector.id, registerElement],
  );

  const commit = () => {
    setEditing(false);
    const clean = draft.trim().slice(0, CONNECTOR_LABEL_MAX_LENGTH);
    if (clean !== (connector.label ?? "")) {
      onUpdateLabel(connector.id, clean);
    }
  };

  const hasLabel = Boolean(connector.label?.trim());

  return (
    <div
      ref={setRef}
      className="wereqet-connector-anchor"
      style={{
        transform: `translate3d(${Math.round(midX)}px, ${Math.round(midY)}px, 0) translate(-50%, -50%)`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {selected || editing ? (
        <div className="wereqet-connector-editor">
          <input
            ref={inputRef}
            type="text"
            className="wereqet-connector-input"
            value={draft}
            placeholder="Link label…"
            aria-label="Connector label"
            maxLength={CONNECTOR_LABEL_MAX_LENGTH}
            onFocus={() => setEditing(true)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                commit();
                onSelect(null);
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setDraft(connector.label ?? "");
                setEditing(false);
                onSelect(null);
              }
            }}
          />
          <button
            type="button"
            className="wereqet-note-tool-btn"
            style={{ minWidth: "22px", minHeight: "22px", padding: 0 }}
            aria-label="Toggle connector accent color"
            title="Toggle accent color"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onToggleColor(connector.id)}
          >
            <span
              className="wereqet-swatch-dot"
              style={{
                width: "10px",
                height: "10px",
                backgroundColor:
                  connector.color === "accent"
                    ? "var(--accent)"
                    : "var(--ink-primary)",
              }}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            className="wereqet-note-tool-btn"
            data-danger="true"
            style={{ minWidth: "22px", minHeight: "22px", padding: 0 }}
            aria-label="Delete connector"
            title="Remove link"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onDelete(connector.id)}
          >
            ×
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="wereqet-connector-pill"
          data-empty={!hasLabel ? "true" : "false"}
          data-selected="false"
          aria-label={hasLabel ? `Edit connector ${connector.label}` : "Edit or remove link"}
          onClick={() => {
            onSelect(connector.id);
            setEditing(true);
          }}
        >
          <span>{hasLabel ? connector.label : "···"}</span>
        </button>
      )}
    </div>
  );
});
