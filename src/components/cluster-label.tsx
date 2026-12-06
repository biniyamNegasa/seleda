"use client";

import * as React from "react";
import { CLUSTER_LABEL_MAX_LENGTH } from "../lib/wereqet/types";

interface ClusterLabelProps {
  clusterId: string;
  label: string;
  noteCount: number;
  collapsed: boolean;
  x: number;
  y: number;
  registerElement: (clusterId: string, el: HTMLElement | null) => void;
  onChangeLabel: (clusterId: string, nextLabel: string) => void;
  onToggleCollapse: (clusterId: string) => void;
}

export const ClusterLabel = React.memo(function ClusterLabel({
  clusterId,
  label,
  noteCount,
  collapsed,
  x,
  y,
  registerElement,
  onChangeLabel,
  onToggleCollapse,
}: ClusterLabelProps) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(label);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    setDraft(label);
  }, [label]);

  React.useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const setRef = React.useCallback(
    (el: HTMLDivElement | null) => {
      registerElement(clusterId, el);
    },
    [clusterId, registerElement],
  );

  const commit = () => {
    setEditing(false);
    const cleaned = draft.trim().slice(0, CLUSTER_LABEL_MAX_LENGTH);
    if (cleaned !== label) {
      onChangeLabel(clusterId, cleaned);
    }
  };

  return (
    <div
      ref={setRef}
      className="wereqet-cluster-label"
      style={{
        transform: `translate3d(${Math.round(x)}px, ${Math.round(y - 38)}px, 0)`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="wereqet-cluster-bar">
        <button
          type="button"
          className="wereqet-cluster-fold-btn"
          aria-label={
            collapsed
              ? `Expand stack ${label || "cluster"} (${noteCount} sheets)`
              : `Collapse ${label || "cluster"} into a paper stack`
          }
          aria-expanded={!collapsed}
          title={collapsed ? "Fan out stack" : "Fold into paper stack"}
          onClick={() => onToggleCollapse(clusterId)}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{
              transform: collapsed ? "rotate(-90deg)" : "rotate(0deg)",
              transition: "transform 140ms ease",
            }}
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        {editing ? (
          <input
            ref={inputRef}
            type="text"
            className="wereqet-cluster-input"
            value={draft}
            aria-label="Cluster label"
            placeholder="Cluster label..."
            maxLength={CLUSTER_LABEL_MAX_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                commit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setDraft(label);
                setEditing(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="wereqet-cluster-pill"
            data-empty={!label ? "true" : "false"}
            onClick={() => setEditing(true)}
          >
            <span>{label || "+ Label cluster"}</span>
            <span className="wereqet-mono-tag">{noteCount}</span>
            <span className="visually-hidden">
              {label ? " notes — rename cluster" : " notes — add cluster label"}
            </span>
          </button>
        )}
      </div>
    </div>
  );
});
