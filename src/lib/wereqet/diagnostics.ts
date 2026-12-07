import { noteHasPeleDiagram } from "./pele.ts";
import { getServiceWorkerState, type ServiceWorkerState } from "./pwa.ts";
import { getStorageHealth, type StorageHealth } from "./storage/workspace.ts";
import type { ResolvedTheme } from "./theme.ts";
import type { Board } from "./types.ts";

export interface DiagnosticsReport {
  app: "wereqet";
  privacy: "anonymized-no-note-text";
  generatedAt: string;
  workspace: {
    boardCount: number;
    totalNotes: number;
    totalDiagrams: number;
    totalClusters: number;
    totalConnectors: number;
    totalStrokes: number;
  };
  activeBoard: {
    notes: number;
    diagrams: number;
    pinnedNotes: number;
    clusters: number;
    collapsedClusters: number;
    connectors: number;
    strokes: number;
    zoom: number;
  };
  storage: StorageHealth;
  environment: {
    viewport: { width: number; height: number } | null;
    dpr: number | null;
    theme: ResolvedTheme;
    reducedMotion: boolean;
    online: boolean | null;
    serviceWorker: ServiceWorkerState;
    userAgent: string | null;
  };
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function buildDiagnosticsReport(params: {
  boards: Board[];
  activeBoard: Board;
  theme: ResolvedTheme;
  storage: StorageHealth;
  serviceWorker: ServiceWorkerState;
  viewport: { width: number; height: number } | null;
  dpr: number | null;
  reducedMotion: boolean;
  online: boolean | null;
  userAgent: string | null;
  now?: string;
}): DiagnosticsReport {
  const { boards, activeBoard } = params;

  let totalNotes = 0;
  let totalDiagrams = 0;
  let totalClusters = 0;
  let totalConnectors = 0;
  let totalStrokes = 0;

  for (const b of boards) {
    totalNotes += b.notes.length;
    totalClusters += Object.keys(b.clusters).length;
    totalConnectors += b.connectors?.length ?? 0;
    totalStrokes += b.strokes?.length ?? 0;
    for (const n of b.notes) {
      if (noteHasPeleDiagram(n.text)) totalDiagrams++;
    }
  }

  let activeDiagrams = 0;
  let activePinned = 0;
  for (const n of activeBoard.notes) {
    if (noteHasPeleDiagram(n.text)) activeDiagrams++;
    if (n.pinned) activePinned++;
  }
  const activeClusters = Object.values(activeBoard.clusters);
  const collapsedClusters = activeClusters.filter((c) => c.collapsed).length;

  return {
    app: "wereqet",
    privacy: "anonymized-no-note-text",
    generatedAt: params.now ?? new Date().toISOString(),
    workspace: {
      boardCount: boards.length,
      totalNotes,
      totalDiagrams,
      totalClusters,
      totalConnectors,
      totalStrokes,
    },
    activeBoard: {
      notes: activeBoard.notes.length,
      diagrams: activeDiagrams,
      pinnedNotes: activePinned,
      clusters: activeClusters.length,
      collapsedClusters,
      connectors: activeBoard.connectors?.length ?? 0,
      strokes: activeBoard.strokes?.length ?? 0,
      zoom: Math.round((activeBoard.camera?.zoom ?? 1) * 100) / 100,
    },
    storage: params.storage,
    environment: {
      viewport: params.viewport,
      dpr: params.dpr,
      theme: params.theme,
      reducedMotion: params.reducedMotion,
      online: params.online,
      serviceWorker: params.serviceWorker,
      userAgent: params.userAgent,
    },
  };
}

export async function collectDiagnosticsReport(params: {
  boards: Board[];
  activeBoard: Board;
  theme: ResolvedTheme;
}): Promise<DiagnosticsReport> {
  const [storage, serviceWorker] = await Promise.all([
    getStorageHealth(),
    getServiceWorkerState(),
  ]);

  const hasWindow = typeof window !== "undefined";
  const reducedMotion =
    hasWindow && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;

  return buildDiagnosticsReport({
    boards: params.boards,
    activeBoard: params.activeBoard,
    theme: params.theme,
    storage,
    serviceWorker,
    viewport: hasWindow ? { width: window.innerWidth, height: window.innerHeight } : null,
    dpr: hasWindow ? window.devicePixelRatio || 1 : null,
    reducedMotion,
    online: typeof navigator !== "undefined" ? navigator.onLine : null,
    userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
  });
}
