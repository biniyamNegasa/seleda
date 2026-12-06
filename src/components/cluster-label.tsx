"use client";

import * as React from "react";

interface ClusterLabelProps {
  clusterId: string;
  label: string;
  noteCount: number;
  x: number;
  y: number;
  onChangeLabel: (clusterId: string, nextLabel: string) => void;
}

export const ClusterLabel = React.memo(function ClusterLabel({
  clusterId,
  label,
  noteCount,
  x,
  y,
  onChangeLabel,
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

  const commit = () => {
    setEditing(false);
    const cleaned = draft.trim().slice(0, 48);
    if (cleaned !== label) {
      onChangeLabel(clusterId, cleaned);
    }
  };

  return (
    <div
      className="wereqet-cluster-label"
      style={{
        transform: `translate3d(${Math.round(x)}px, ${Math.round(y - 34)}px, 0)`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {editing ? (
        <input
          ref={inputRef}
          type="text"
          className="wereqet-cluster-input"
          value={draft}
          aria-label="Cluster label"
          placeholder="Cluster label..."
          maxLength={48}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              e.preventDefault();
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
          aria-label={label ? `Rename cluster ${label}` : "Add label to cluster"}
          onClick={() => setEditing(true)}
        >
          <span>{label || "+ Label cluster"}</span>
          <span className="wereqet-mono-tag" aria-hidden="true">
            {noteCount}
          </span>
        </button>
      )}
    </div>
  );
});
