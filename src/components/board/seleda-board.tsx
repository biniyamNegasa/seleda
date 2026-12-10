"use client";

import * as React from "react";
import { Analytics } from "@vercel/analytics/react";
import { Toast, ToastAction, ToastClose, ToastRegion, ToastTitle } from "@ui-sdk/react/toast";
import { useBoardActions } from "../../hooks/use-board-actions";
import { useCamera, ZOOM_STEP_FACTOR } from "../../hooks/use-camera";
import { useDeskShortcuts } from "../../hooks/use-desk-shortcuts";
import { usePhysicsLoop } from "../../hooks/use-physics-loop";
import { usePointerTools } from "../../hooks/use-pointer-tools";
import { useWorkspace } from "../../hooks/use-workspace";
import { seledaAudio } from "../../lib/seleda/audio";
import { computeBoardView, getNoteHeight } from "../../lib/seleda/board-geometry";
import { registerServiceWorker } from "../../lib/seleda/pwa";
import { getSpotlightMatchingNoteIds } from "../../lib/seleda/search";
import { getResolvedTheme, subscribeThemeChanges, type ResolvedTheme } from "../../lib/seleda/theme";
import type { Board, Camera, InkColor } from "../../lib/seleda/types";
import { HudBar, type InkToolMode } from "../hud-bar";
import { Minimap } from "../minimap";
import { BatchToolbar } from "./batch-toolbar";
import { DeskCanvas } from "./desk-canvas";
import { SelectedNoteToolbar } from "./note-toolbar";

const LazySearchDialog = React.lazy(() => import("../search-dialog"));
const LazyShortcutsDialog = React.lazy(() => import("../shortcuts-dialog"));

export function SeledaBoard() {
  const [selectedNoteIds, setSelectedNoteIds] = React.useState<Set<string>>(() => new Set());
  const [selectedConnectorId, setSelectedConnectorId] = React.useState<string | null>(null);
  const [pendingConnectFromId, setPendingConnectFromId] = React.useState<string | null>(null);
  const [inkMode, setInkMode] = React.useState<InkToolMode>("off");
  const [inkColor, setInkColor] = React.useState<InkColor>("ink");
  const [minimapOpen, setMinimapOpen] = React.useState(false);
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  const [muted, setMuted] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [spotlightQuery, setSpotlightQuery] = React.useState("");
  const [mountedDialogs, setMountedDialogs] = React.useState({ search: false, shortcuts: false });
  const [resolvedTheme, setResolvedTheme] = React.useState<ResolvedTheme>("light");
  const [liveStatus, setLiveStatus] = React.useState("");

  // Shared DOM & imperative refs
  const deskRef = React.useRef<HTMLDivElement | null>(null);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const worldRef = React.useRef<HTMLDivElement | null>(null);
  const airCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const cameraRef = React.useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const themeRef = React.useRef<ResolvedTheme>("light");
  const reducedMotionRef = React.useRef(false);
  const collapsedLeadRef = React.useRef<Map<string, string>>(new Map());
  const prevBoardIdRef = React.useRef("");

  const selectedIdsRef = React.useRef(selectedNoteIds);
  selectedIdsRef.current = selectedNoteIds;
  const editingNoteIdRef = React.useRef(editingNoteId);
  editingNoteIdRef.current = editingNoteId;
  const selectedConnectorIdRef = React.useRef(selectedConnectorId);
  selectedConnectorIdRef.current = selectedConnectorId;
  const inkModeRef = React.useRef(inkMode);
  inkModeRef.current = inkMode;
  const inkColorRef = React.useRef(inkColor);
  inkColorRef.current = inkColor;
  const pendingConnectFromIdRef = React.useRef(pendingConnectFromId);
  pendingConnectFromIdRef.current = pendingConnectFromId;

  const bridgesRef = React.useRef({
    getLiveBoard: () => workspace.activeBoardRef.current as Board,
    onHydratedBoard: (_b: Board) => {},
    clearCamera: () => {},
    renderCanvases: () => {},
    updateOffscreen: () => {},
    onViewportResize: (_s: { width: number; height: number }) => {},
    clearDragging: () => {},
  });

  const announce = React.useCallback((message: string) => {
    setLiveStatus("");
    window.requestAnimationFrame(() => setLiveStatus(message));
  }, []);

  const workspace = useWorkspace({
    getLiveActiveBoard: () => bridgesRef.current.getLiveBoard(),
    onHydratedBoard: (b) => bridgesRef.current.onHydratedBoard(b),
    onBeforeSwitchBoard: () => bridgesRef.current.clearCamera(),
  });
  const { activeBoard, activeBoardRef, isPreviewMode, previewBoard, updateActiveBoard, pushUndoSnapshot, stepHistory } = workspace;
  const isPreviewModeRef = React.useRef(isPreviewMode);
  isPreviewModeRef.current = isPreviewMode;

  const {
    engineRef,
    measuredHeightsRef,
    connectPreviewRef,
    activeStrokeRef,
    renderFrameToDom,
    renderCanvasesIfNeeded,
    wakeLoop,
    registerNoteElement,
    registerClusterElement,
    registerConnectorElement,
    getLiveActiveBoard,
    getExistingNoteRects,
    focusNoteDom,
    clearBoardCaches,
  } = usePhysicsLoop({
    deskRef,
    airCanvasRef,
    inkCanvasRef,
    activeBoardRef,
    cameraRef,
    themeRef,
    reducedMotionRef,
    selectedConnectorIdRef,
    collapsedLeadRef,
    updateActiveBoard,
    announce,
    onLoopSettled: () => bridgesRef.current.updateOffscreen(),
    onViewportResized: (size) => bridgesRef.current.onViewportResize(size),
  });

  const {
    cameraState,
    viewportSize,
    setViewportSize,
    zoomDisplay,
    allNotesOffscreen,
    applyCameraDom,
    setCamera,
    setCameraImmediate,
    computeInitialCamera,
    screenToWorld,
    zoomAtPoint,
    handleResetView,
    handlePanToWorld,
    ensureNotesVisible,
    updateOffscreenIndicator,
    clearCameraTimers,
  } = useCamera({
    cameraRef,
    deskRef,
    gridRef,
    worldRef,
    activeBoardRef,
    isPreviewModeRef,
    engineRef,
    measuredHeightsRef,
    updateActiveBoard,
    announce,
    onCameraDomApplied: () => bridgesRef.current.renderCanvases(),
  });

  bridgesRef.current.getLiveBoard = getLiveActiveBoard;
  bridgesRef.current.renderCanvases = renderCanvasesIfNeeded;
  bridgesRef.current.updateOffscreen = updateOffscreenIndicator;
  bridgesRef.current.clearCamera = clearCameraTimers;
  bridgesRef.current.onViewportResize = (size) => {
    setViewportSize(size);
    applyCameraDom(cameraRef.current);
  };
  bridgesRef.current.onHydratedBoard = (board) => {
    prevBoardIdRef.current = board.id;
    setCameraImmediate(computeInitialCamera(board));
  };

  // Shared context bag passed to action, pointer, and shortcut hooks
  const shared = {
    activeBoardRef,
    engineRef,
    cameraRef,
    measuredHeightsRef,
    selectedIdsRef,
    editingNoteIdRef,
    pendingConnectFromIdRef,
    updateActiveBoard,
    pushUndoSnapshot,
    renderFrameToDom,
    wakeLoop,
    setCamera,
    setSelectedNoteIds,
    setSelectedConnectorId,
    setEditingNoteId,
    setPendingConnectFromId,
    announce,
  };

  const actions = useBoardActions({
    ...shared,
    storeRef: workspace.storeRef,
    isPreviewModeRef,
    onSelectBoard: workspace.handleSelectBoard,
    themeRef,
    stepHistory,
    getLiveActiveBoard,
    getExistingNoteRects,
    focusNoteDom,
    ensureNotesVisible,
    setInkMode,
    setResolvedTheme,
    setMuted,
    clearDraggingNote: () => bridgesRef.current.clearDragging(),
  });

  const pointerTools = usePointerTools({
    ...shared,
    deskRef,
    gridRef,
    inkModeRef,
    inkColorRef,
    collapsedLeadRef,
    connectPreviewRef,
    activeStrokeRef,
    screenToWorld,
    bringNoteToFront: actions.bringNoteToFront,
    createConnectorBetween: actions.createConnectorBetween,
    createNoteAt: actions.createNoteAt,
  });
  bridgesRef.current.clearDragging = () => pointerTools.setDraggingNoteId(null);

  useDeskShortcuts({
    ...shared,
    selectedConnectorIdRef,
    inkModeRef,
    isPreviewMode,
    spotlightQuery,
    searchOpen,
    shortcutsOpen,
    setSearchOpen,
    setShortcutsOpen,
    setInkMode,
    setSpotlightQuery,
    createNoteAt: actions.createNoteAt,
    handleSplitNoteIntoSheets: actions.handleSplitNoteIntoSheets,
    handlePasteImage: actions.handleCreateImageNote,
    handleAddNoteAtCenter: actions.handleAddNoteAtCenter,
    handleUndo: actions.handleUndo,
    handleRedo: actions.handleRedo,
    handleDeleteConnector: actions.handleDeleteConnector,
    deleteNotesById: actions.deleteNotesById,
    handleGroupByColor: actions.handleGroupByColor,
    handleToggleTheme: actions.handleToggleTheme,
    handleToggleMute: actions.handleToggleMute,
    handleResetView,
    zoomAtPoint,
  });

  // Theme, reduced motion, mute, and desktop minimap init
  React.useEffect(() => {
    const initTheme = getResolvedTheme();
    themeRef.current = initTheme;
    setResolvedTheme(initTheme);
    document.documentElement.dataset.theme = initTheme;
    setMuted(seledaAudio.isMuted());
    if (typeof window !== "undefined" && window.innerWidth >= 960) setMinimapOpen(true);
    registerServiceWorker();

    const rmMedia =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const syncRm = () => {
      const reduced = Boolean(rmMedia?.matches);
      reducedMotionRef.current = reduced;
      if (engineRef.current) engineRef.current.reducedMotion = reduced;
      renderFrameToDom(true);
    };
    syncRm();
    rmMedia?.addEventListener("change", syncRm);
    const unsubTheme = subscribeThemeChanges((next) => {
      themeRef.current = next;
      setResolvedTheme(next);
      renderFrameToDom(true);
    });
    return () => {
      rmMedia?.removeEventListener("change", syncRm);
      unsubTheme();
    };
  }, [engineRef, renderFrameToDom]);

  // Sync physics engine & canvas overlays whenever active board content changes
  React.useEffect(() => {
    engineRef.current?.syncFromNotes(activeBoard.notes);
    renderFrameToDom(false);
    wakeLoop();
  }, [
    activeBoard.id,
    activeBoard.notes,
    activeBoard.clusters,
    activeBoard.connectors,
    activeBoard.strokes,
    selectedConnectorId,
    engineRef,
    renderFrameToDom,
    wakeLoop,
  ]);

  // Reset physics, camera, and selection when switching boards
  React.useEffect(() => {
    if (!prevBoardIdRef.current) {
      prevBoardIdRef.current = activeBoard.id;
      return;
    }
    if (prevBoardIdRef.current !== activeBoard.id) {
      prevBoardIdRef.current = activeBoard.id;
      clearCameraTimers();
      clearBoardCaches();
      const engine = engineRef.current;
      if (engine) {
        engine.bodies.clear();
        engine.activeDrag = null;
        engine.activeCue = null;
        engine.effects = [];
        engine.syncFromNotes(activeBoard.notes);
      }
      setCameraImmediate({ ...activeBoard.camera });
      setSelectedNoteIds(new Set());
      setSelectedConnectorId(null);
      setInkMode("off");
      setEditingNoteId(null);
      setSpotlightQuery("");
      renderFrameToDom(true);
      wakeLoop();
    }
  }, [activeBoard, clearBoardCaches, clearCameraTimers, engineRef, renderFrameToDom, setCameraImmediate, wakeLoop]);

  React.useEffect(() => {
    if (searchOpen && !mountedDialogs.search) setMountedDialogs((p) => ({ ...p, search: true }));
    if (shortcutsOpen && !mountedDialogs.shortcuts) setMountedDialogs((p) => ({ ...p, shortcuts: true }));
  }, [searchOpen, shortcutsOpen, mountedDialogs.search, mountedDialogs.shortcuts]);

  const boardView = React.useMemo(
    () => computeBoardView(activeBoard, measuredHeightsRef.current),
    [activeBoard, measuredHeightsRef],
  );
  collapsedLeadRef.current = boardView.collapsedLeadByNoteId;

  const spotlightMatches = React.useMemo(
    () => getSpotlightMatchingNoteIds(activeBoard, spotlightQuery),
    [activeBoard, spotlightQuery],
  );

  const selectedToolbarInfo = React.useMemo(() => {
    if (isPreviewMode || selectedNoteIds.size !== 1 || pointerTools.draggingNoteId) return null;
    const [onlyId] = selectedNoteIds;
    if (!onlyId || boardView.hiddenInStackIds.has(onlyId)) return null;
    const note = activeBoard.notes.find((n) => n.id === onlyId);
    if (!note) return null;
    const body = engineRef.current?.bodies.get(onlyId);
    const left = viewportSize.width * 0.5 + cameraState.x + (body?.x ?? note.x) * cameraState.zoom;
    const top = viewportSize.height * 0.5 + cameraState.y + (body?.y ?? note.y) * cameraState.zoom;
    const width = (body?.w ?? note.width) * cameraState.zoom;
    const height = (body?.h ?? getNoteHeight(onlyId, measuredHeightsRef.current, 144)) * cameraState.zoom;
    return {
      note,
      anchorRect: { left, top, right: left + width, bottom: top + height, width, height },
      preferBottom: boardView.notesUnderClusterLabel.has(note.id),
      isClustered: Boolean(note.clusterId && boardView.clusteredIds.has(note.clusterId)),
    };
  }, [activeBoard.notes, boardView, cameraState, engineRef, isPreviewMode, measuredHeightsRef, pointerTools.draggingNoteId, selectedNoteIds, viewportSize]);

  const handleToggleMinimap = React.useCallback(() => setMinimapOpen((p) => !p), []);
  const handleZoomIn = React.useCallback(() => zoomAtPoint(ZOOM_STEP_FACTOR), [zoomAtPoint]);
  const handleZoomOut = React.useCallback(() => zoomAtPoint(1 / ZOOM_STEP_FACTOR), [zoomAtPoint]);
  const handleOpenSearch = React.useCallback(() => setSearchOpen(true), []);
  const handleOpenShortcuts = React.useCallback(() => setShortcutsOpen(true), []);
  const handleCancelConnect = React.useCallback(() => setPendingConnectFromId(null), []);
  const handleClearSpotlight = React.useCallback(() => setSpotlightQuery(""), []);
  const handleDropImageFile = React.useCallback(
    (file: File, clientX: number, clientY: number) => {
      const world = screenToWorld(clientX, clientY);
      void actions.handleCreateImageNote(file, world.x, world.y);
    },
    [actions, screenToWorld],
  );
  const handleBatchDelete = React.useCallback(
    () => actions.deleteNotesById(new Set(selectedIdsRef.current)),
    [actions],
  );
  const handleClearSelection = React.useCallback(() => setSelectedNoteIds(new Set()), []);

  const canvasRefs = React.useMemo(
    () => ({ desk: deskRef, grid: gridRef, world: worldRef, airCanvas: airCanvasRef, inkCanvas: inkCanvasRef }),
    [],
  );
  const canvasRegister = React.useMemo(
    () => ({ note: registerNoteElement, cluster: registerClusterElement, connector: registerConnectorElement }),
    [registerClusterElement, registerConnectorElement, registerNoteElement],
  );
  const canvasHandlers = React.useMemo(
    () => ({
      onDeskPointerDown: pointerTools.handleDeskPointerDown,
      onDeskPointerMove: pointerTools.handleDeskPointerMove,
      onDeskPointerUp: pointerTools.finishPointerInteraction,
      onDeskDoubleClick: (e: React.MouseEvent<HTMLDivElement>) => {
        if (!isPreviewModeRef.current) pointerTools.handleDeskDoubleClick(e);
      },
      onChangeClusterLabel: actions.handleChangeClusterLabel,
      onToggleCollapseCluster: actions.handleToggleCollapseCluster,
      onTidyCluster: actions.handleTidyCluster,
      onSelectConnector: (id: string | null) => {
        if (!isPreviewModeRef.current) setSelectedConnectorId(id);
      },
      onUpdateConnectorLabel: actions.handleUpdateConnectorLabel,
      onToggleConnectorColor: actions.handleToggleConnectorColor,
      onDeleteConnector: actions.handleDeleteConnector,
      onNotePointerDown: (noteId: string, e: React.PointerEvent<HTMLElement>) => {
        if (!isPreviewModeRef.current) pointerTools.handleNotePointerDown(noteId, e);
      },
      onStartResize: pointerTools.handleStartResize,
      onKeyboardResize: actions.handleKeyboardResize,
      onKeyboardResizeHeight: actions.handleKeyboardResizeHeight,
      onResetHeight: actions.handleResetNoteHeight,
      onStartConnect: pointerTools.handleStartConnect,
      onKeyboardConnect: actions.handleKeyboardConnect,
      onSelectNote: actions.handleSelectSingleNote,
      onStartEdit: actions.handleStartEdit,
      onStopEdit: actions.handleStopEdit,
      onChangeText: actions.handleChangeText,
      onTogglePin: actions.handleTogglePin,
      onPeel: actions.handlePeel,
      onDuplicate: actions.handleDuplicate,
      onDeleteNote: actions.handleDeleteNote,
      onNudge: actions.handleNudge,
      onAddNote: actions.handleAddNoteAtCenter,
      onInsertTemplate: actions.handleInsertTemplate,
      onResetStarter: workspace.handleResetStarter,
      onDropImageFile: handleDropImageFile,
      onDropJsonFile: workspace.handleImportJsonFile,
    }),
    [actions, handleDropImageFile, pointerTools.finishPointerInteraction, pointerTools.handleDeskDoubleClick, pointerTools.handleDeskPointerDown, pointerTools.handleDeskPointerMove, pointerTools.handleNotePointerDown, pointerTools.handleStartConnect, pointerTools.handleStartResize, workspace.handleImportJsonFile, workspace.handleResetStarter],
  );

  return (
    <div className="seleda-app" data-ink-open={inkMode !== "off"}>
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>

      <HudBar
        boards={workspace.store.boards}
        activeBoard={activeBoard}
        muted={muted}
        zoom={zoomDisplay}
        inkMode={inkMode}
        inkColor={inkColor}
        strokeCount={activeBoard.strokes?.length ?? 0}
        readOnly={isPreviewMode}
        onSelectBoard={workspace.handleSelectBoard}
        onCreateBoard={workspace.handleCreateBoard}
        onDuplicateBoard={workspace.handleDuplicateBoard}
        onRenameBoard={workspace.handleRenameBoard}
        onDeleteBoard={workspace.handleDeleteBoard}
        onResetStarter={workspace.handleResetStarter}
        onAddNote={actions.handleAddNoteAtCenter}
        onInsertTemplate={actions.handleInsertTemplate}
        onSetInkMode={setInkMode}
        onSetInkColor={setInkColor}
        onClearInk={actions.handleClearInk}
        onGroupByColor={actions.handleGroupByColor}
        onToggleTheme={actions.handleToggleTheme}
        onToggleMute={actions.handleToggleMute}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onResetView={handleResetView}
        onShareLink={actions.handleShareLink}
        onExportPng={actions.handleExportPng}
        onExportMarkdown={actions.handleExportMarkdown}
        onExportJson={actions.handleExportJson}
        onExportWorkspaceBackup={actions.handleExportWorkspaceBackup}
        onImportJsonFile={workspace.handleImportJsonFile}
        onOpenSearch={handleOpenSearch}
        onOpenShortcuts={handleOpenShortcuts}
      />

      <BatchToolbar
        previewBoardName={previewBoard ? previewBoard.name : null}
        pendingConnectFromId={pendingConnectFromId}
        multiSelectCount={isPreviewMode ? 0 : selectedNoteIds.size}
        spotlightQuery={spotlightQuery}
        spotlightMatchCount={spotlightMatches?.size ?? 0}
        allNotesOffscreen={allNotesOffscreen}
        onSavePreviewCopy={workspace.handleSavePreviewCopy}
        onExitPreview={workspace.handleExitPreview}
        onCancelConnect={handleCancelConnect}
        onBatchTone={actions.handleBatchTone}
        onBatchTidy={actions.handleBatchTidy}
        onBatchTogglePin={actions.handleBatchTogglePin}
        onBatchDelete={handleBatchDelete}
        onClearSelection={handleClearSelection}
        onClearSpotlight={handleClearSpotlight}
        onResetView={handleResetView}
      />

      <DeskCanvas
        boardName={activeBoard.name}
        notes={activeBoard.notes}
        multiNoteClusters={boardView.multiNoteClusters}
        visibleConnectors={boardView.visibleConnectors}
        clusteredIds={boardView.clusteredIds}
        stackLeadCounts={boardView.stackLeadCounts}
        hiddenInStackIds={boardView.hiddenInStackIds}
        selectedNoteIds={selectedNoteIds}
        selectedConnectorId={selectedConnectorId}
        editingNoteId={editingNoteId}
        draggingNoteId={pointerTools.draggingNoteId}
        connectTargetId={pointerTools.connectTargetId}
        pendingConnectFromId={pendingConnectFromId}
        isPanning={pointerTools.isPanning}
        marqueeRect={pointerTools.marqueeRect}
        inkMode={inkMode}
        strokeCount={activeBoard.strokes?.length ?? 0}
        readOnly={isPreviewMode}
        spotlightMatches={spotlightMatches}
        refs={canvasRefs}
        register={canvasRegister}
        handlers={canvasHandlers}
      />

      {selectedToolbarInfo ? (
        <SelectedNoteToolbar
          note={selectedToolbarInfo.note}
          editing={editingNoteId === selectedToolbarInfo.note.id}
          isClustered={selectedToolbarInfo.isClustered}
          anchorRect={selectedToolbarInfo.anchorRect}
          viewport={viewportSize}
          preferBottom={selectedToolbarInfo.preferBottom}
          onChangeTone={actions.handleChangeTone}
          onStartEdit={actions.handleStartEdit}
          onStopEdit={actions.handleStopEdit}
          onTogglePin={actions.handleTogglePin}
          onInsertChecklist={actions.handleInsertChecklistForNote}
          onInsertDiagram={actions.handleInsertDiagramForNote}
          onFormatMarkdown={actions.handleFormatNote}
          onResetHeight={actions.handleResetNoteHeight}
          onPeel={actions.handlePeel}
          onDuplicate={actions.handleDuplicate}
          onDelete={actions.handleDeleteNote}
        />
      ) : null}

      <footer className="seleda-credit-wrap">
        <span>Made by </span>
        <a
          href="https://x.com/biniyamnegasa"
          target="_blank"
          rel="noopener noreferrer"
          className="seleda-credit-link"
        >
          @biniyamnegasa
        </a>
      </footer>

      <Minimap
        board={activeBoard}
        camera={cameraState}
        viewportSize={viewportSize}
        measuredHeights={measuredHeightsRef.current}
        isNight={resolvedTheme === "dark"}
        open={minimapOpen}
        onToggleOpen={handleToggleMinimap}
        onPanToWorld={handlePanToWorld}
      />

      {mountedDialogs.search ? (
        <React.Suspense fallback={null}>
          <LazySearchDialog
            open={searchOpen}
            board={activeBoard}
            boards={isPreviewMode ? [activeBoard] : workspace.store.boards}
            spotlightQuery={spotlightQuery}
            onOpenChange={setSearchOpen}
            onJumpToNote={actions.handleJumpToNote}
            onApplySpotlight={setSpotlightQuery}
          />
        </React.Suspense>
      ) : null}

      {mountedDialogs.shortcuts ? (
        <React.Suspense fallback={null}>
          <LazyShortcutsDialog
            open={shortcutsOpen}
            onOpenChange={setShortcutsOpen}
            boards={workspace.store.boards}
            activeBoard={activeBoard}
            resolvedTheme={resolvedTheme}
          />
        </React.Suspense>
      ) : null}

      <ToastRegion className="seleda-toast-region" side="top" align="end" aria-label="Desk notifications">
        {(t) => (
          <Toast key={t.id} className="seleda-toast">
            <ToastTitle className="seleda-flex-1">{t.title}</ToastTitle>
            {t.action ? <ToastAction className="seleda-hud-btn seleda-hud-btn-xs seleda-hud-btn-accent" /> : null}
            <ToastClose className="seleda-note-tool-btn" aria-label="Dismiss notification">
              ×
            </ToastClose>
          </Toast>
        )}
      </ToastRegion>
      <Analytics />
    </div>
  );
}
