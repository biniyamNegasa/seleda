"use client";

import * as React from "react";
import { CLUSTER_LABEL_MAX_LENGTH } from "../lib/wereqet/types";

interface ClusterLabelProps {
  clusterId: string;
  label: string;
  noteCount: number;
  x: number;
  y: number;
  registerElement: (clusterId: string, el: HTMLElement | null) => void;
  onChangeLabel: (clusterId: string, nextLabel: string) => void;
}

export const ClusterLabel = React.memo(function ClusterLabel({
  clusterId,
  label,
  noteCount,
  x,
  y,
  registerElement,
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
