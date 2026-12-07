"use client";

import * as React from "react";
import type { MarqueeRect, ResizeAxis } from "../../hooks/use-pointer-tools";
import type { ClusterViewItem, VisibleConnectorItem } from "../../lib/wereqet/board-geometry";
import type { TemplateId } from "../../lib/wereqet/templates";
import type { Note } from "../../lib/wereqet/types";
import { ClusterLabel } from "../cluster-label";
import { ConnectorPill } from "../connector-pill";
import type { InkToolMode } from "../hud-bar";
import { NoteCard } from "../note-card";
import { EmptyDeskState } from "./empty-desk-state";

interface DeskCanvasProps {
  boardName: string;
  notes: Note[];
  multiNoteClusters: ClusterViewItem[];
  visibleConnectors: VisibleConnectorItem[];
  clusteredIds: ReadonlySet<string>;
  stackLeadCounts: ReadonlyMap<string, number>;
  hiddenInStackIds: ReadonlySet<string>;
  selectedNoteIds: ReadonlySet<string>;
  selectedConnectorId: string | null;
  editingNoteId: string | null;
  draggingNoteId: string | null;
  connectTargetId: string | null;
  pendingConnectFromId: string | null;
  isPanning: boolean;
  marqueeRect: MarqueeRect | null;
  inkMode: InkToolMode;
  strokeCount: number;
  readOnly: boolean;
  spotlightMatches: ReadonlySet<string> | null;
  refs: {
    desk: React.RefObject<HTMLDivElement | null>;
    grid: React.RefObject<HTMLDivElement | null>;
    world: React.RefObject<HTMLDivElement | null>;
    airCanvas: React.RefObject<HTMLCanvasElement | null>;
    inkCanvas: React.RefObject<HTMLCanvasElement | null>;
  };
  register: {
    note: (id: string, el: HTMLElement | null) => void;
    cluster: (clusterId: string, el: HTMLElement | null) => void;
    connector: (connectorId: string, el: HTMLElement | null) => void;
  };
  handlers: {
    onDeskPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
    onDeskPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
    onDeskPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
    onDeskDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => void;
    onChangeClusterLabel: (clusterId: string, label: string) => void;
    onToggleCollapseCluster: (clusterId: string) => void;
    onTidyCluster: (clusterId: string) => void;
    onSelectConnector: (connectorId: string | null) => void;
    onUpdateConnectorLabel: (connectorId: string, label: string) => void;
    onToggleConnectorColor: (connectorId: string) => void;
    onDeleteConnector: (connectorId: string) => void;
    onNotePointerDown: (noteId: string, e: React.PointerEvent<HTMLElement>) => void;
    onStartResize: (noteId: string, e: React.PointerEvent<HTMLElement>, axis?: ResizeAxis) => void;
    onKeyboardResize: (noteId: string, deltaPx: number) => void;
    onKeyboardResizeHeight: (noteId: string, deltaPx: number) => void;
    onResetHeight: (noteId: string) => void;
    onStartConnect: (noteId: string, e: React.PointerEvent<HTMLElement>) => void;
    onKeyboardConnect: (noteId: string) => void;
    onSelectNote: (noteId: string) => void;
    onStartEdit: (noteId: string) => void;
    onStopEdit: (noteId: string) => void;
    onChangeText: (noteId: string, nextText: string) => void;
    onTogglePin: (noteId: string) => void;
    onPeel: (noteId: string) => void;
    onDuplicate: (noteId: string) => void;
    onDeleteNote: (noteId: string) => void;
    onNudge: (noteId: string, dx: number, dy: number) => void;
    onAddNote: () => void;
    onInsertTemplate: (templateId: TemplateId) => void;
    onResetStarter: () => void;
    onDropImageFile: (file: File, clientX: number, clientY: number) => void;
    onDropJsonFile: (file: File) => void;
  };
}

export function DeskCanvas({
  boardName,
  notes,
  multiNoteClusters,
  visibleConnectors,
  clusteredIds,
  stackLeadCounts,
  hiddenInStackIds,
  selectedNoteIds,
  selectedConnectorId,
  editingNoteId,
  draggingNoteId,
  connectTargetId,
  pendingConnectFromId,
  isPanning,
  marqueeRect,
  inkMode,
  strokeCount,
  readOnly,
  spotlightMatches,
  refs,
  register,
  handlers,
}: DeskCanvasProps) {
  const showEmptyState = !readOnly && notes.length === 0 && strokeCount === 0 && inkMode === "off";

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (readOnly) return;
    if (e.dataTransfer?.types?.includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    if (readOnly) return;
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.type === "application/json" || file.name.toLowerCase().endsWith(".json")) {
        e.preventDefault();
        handlers.onDropJsonFile(file);
        return;
      }
      if (file.type.startsWith("image/")) {
        e.preventDefault();
        handlers.onDropImageFile(file, e.clientX, e.clientY);
        return;
      }
    }
  };

  return (
    <main
      ref={refs.desk}
      className="wereqet-desk"
      aria-label={`Wereqet spatial desk: ${boardName}`}
      data-panning={isPanning ? "true" : "false"}
      data-marquee={marqueeRect ? "true" : "false"}
      data-ink-mode={inkMode}
      onPointerDown={handlers.onDeskPointerDown}
      onPointerMove={handlers.onDeskPointerMove}
      onPointerUp={handlers.onDeskPointerUp}
      onPointerCancel={handlers.onDeskPointerUp}
      onDoubleClick={handlers.onDeskDoubleClick}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div ref={refs.grid} className="wereqet-desk-grid" aria-hidden="true" />
      <div className="wereqet-desk-vignette" aria-hidden="true" />
      <canvas ref={refs.airCanvas} className="wereqet-air-canvas" aria-hidden="true" />

      {marqueeRect ? (
        <div
          className="wereqet-marquee"
          style={{
            left: `${marqueeRect.left}px`,
            top: `${marqueeRect.top}px`,
            width: `${marqueeRect.width}px`,
            height: `${marqueeRect.height}px`,
          }}
          aria-hidden="true"
        />
      ) : null}

      <div ref={refs.world} className="wereqet-world">
        {multiNoteClusters.map((cluster) => (
          <ClusterLabel
            key={cluster.id}
            clusterId={cluster.id}
            label={cluster.label}
            noteCount={cluster.count}
            collapsed={cluster.collapsed}
            readOnly={readOnly}
            x={cluster.x}
            y={cluster.y}
            registerElement={register.cluster}
            onChangeLabel={handlers.onChangeClusterLabel}
            onToggleCollapse={handlers.onToggleCollapseCluster}
            onTidyCluster={handlers.onTidyCluster}
          />
        ))}

        {visibleConnectors.map(({ connector, midX, midY }) => (
          <ConnectorPill
            key={connector.id}
            connector={connector}
            selected={selectedConnectorId === connector.id}
            midX={midX}
            midY={midY}
            registerElement={register.connector}
            onSelect={handlers.onSelectConnector}
            onUpdateLabel={handlers.onUpdateConnectorLabel}
            onToggleColor={handlers.onToggleConnectorColor}
            onDelete={handlers.onDeleteConnector}
          />
        ))}

        {notes.map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            selected={selectedNoteIds.has(note.id)}
            editing={editingNoteId === note.id}
            dragging={draggingNoteId === note.id}
            isClustered={Boolean(note.clusterId && clusteredIds.has(note.clusterId))}
            collapsedStackCount={stackLeadCounts.get(note.id) ?? 0}
            hiddenInStack={hiddenInStackIds.has(note.id)}
            dimmed={spotlightMatches !== null && !spotlightMatches.has(note.id)}
            readOnly={readOnly}
            connectTarget={connectTargetId === note.id}
            pendingConnectFromId={pendingConnectFromId}
            registerElement={register.note}
            onPointerDown={handlers.onNotePointerDown}
            onStartResize={handlers.onStartResize}
            onKeyboardResize={handlers.onKeyboardResize}
            onKeyboardResizeHeight={handlers.onKeyboardResizeHeight}
            onResetHeight={handlers.onResetHeight}
            onStartConnect={handlers.onStartConnect}
            onKeyboardConnect={handlers.onKeyboardConnect}
            onExpandStack={handlers.onToggleCollapseCluster}
            onSelect={handlers.onSelectNote}
            onStartEdit={handlers.onStartEdit}
            onStopEdit={handlers.onStopEdit}
            onChangeText={handlers.onChangeText}
            onTogglePin={handlers.onTogglePin}
            onPeel={handlers.onPeel}
            onDuplicate={handlers.onDuplicate}
            onDelete={handlers.onDeleteNote}
            onNudge={handlers.onNudge}
          />
        ))}
      </div>

      <canvas ref={refs.inkCanvas} className="wereqet-ink-canvas" aria-hidden="true" />

      {showEmptyState ? (
        <EmptyDeskState
          onAddNote={handlers.onAddNote}
          onInsertTemplate={handlers.onInsertTemplate}
          onResetStarter={handlers.onResetStarter}
        />
      ) : null}
    </main>
  );
}
