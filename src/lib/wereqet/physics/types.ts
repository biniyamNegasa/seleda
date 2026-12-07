import type { ClusterMeta, PaperTone } from "../types.ts";

export const SNAP_PREVIEW_RADIUS = 48;
export const SNAP_CAPTURE_RADIUS = 28;
export const SEAM_GAP = 6;

export const DRAG_PER_16MS = 0.945;
export const CLUSTER_STIFFNESS = 240;
export const CLUSTER_DAMPING = 22;
export const SNAP_SPRING_STIFFNESS = 340;
export const SNAP_SPRING_DAMPING = 26;
export const GATHER_SPRING_STIFFNESS = 460;
export const GATHER_SPRING_DAMPING = 30;

export interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type OverlapRect = RectBox;

export interface BodyState extends RectBox {
  id: string;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  rx: number;
  ry: number;
  angle: number;
  flutterYaw: number;
  tone: PaperTone;
  pinned: boolean;
  clusterId: string | null;
  flutterPhase: number;
  snapCooldown: number;
  /** Spring settle target after a magnetic snap, cluster settle, or Group swoop */
  snapTargetX: number | null;
  snapTargetY: number | null;
  /** True when settling via brisk Group-by-color swoop spring */
  gatherSpring: boolean;
}

export type SnapEdge = "left" | "right" | "top" | "bottom" | "overlap";

export interface MagneticCandidate {
  sourceId: string;
  targetId: string;
  edge: SnapEdge;
  gap: number;
  strength: number; // 0..1
  snapX: number;
  snapY: number;
  /** Seam segment in world coordinates for Canvas 2D magnetic arc */
  ax1: number;
  ay1: number;
  ax2: number;
  ay2: number;
  bx1: number;
  by1: number;
  bx2: number;
  by2: number;
  /** Overlap region in world coordinates when edge === "overlap" */
  overlapRect?: OverlapRect;
}

export type AirEffect =
  | {
      type: "snap";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "bond";
      x: number;
      y: number;
      w: number;
      h: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "peel";
      x: number;
      y: number;
      age: number;
      maxAge: number;
    }
  | {
      type: "swoop";
      x: number;
      y: number;
      vx: number;
      vy: number;
      length: number;
      age: number;
      maxAge: number;
      phase: number;
    };

export interface DragSample {
  x: number;
  y: number;
  t: number;
}

export interface ActiveDrag {
  leadId: string;
  /** Offset from pointer (world) to lead note top-left */
  grabOffsetX: number;
  grabOffsetY: number;
  startWorldX: number;
  startWorldY: number;
  /** Siblings following via spring physics when dragging a cluster or multi-selection */
  siblings: Map<string, { offsetX: number; offsetY: number; isClusterSibling: boolean }>;
  samples: DragSample[];
  peeled: boolean;
  multiSelect: boolean;
}

export interface PositionCommit {
  id: string;
  x: number;
  y: number;
  clusterId?: string | null;
}

export interface PhysicsCallbacks {
  onCommitPositions: (updates: PositionCommit[]) => void;
  onClusterChanged: (
    noteIds: string[],
    newClusterId: string | null,
    removedClusterIds?: string[],
  ) => void;
  onGroupLayout?: (
    updates: PositionCommit[],
    clusters: Record<string, ClusterMeta>,
  ) => void;
  onFlickLaunch: (noteId: string, speed: number) => void;
  onSnap: (intensity: number, sourceId: string, targetId: string) => void;
  onPeel: (noteId: string) => void;
  onGather?: (movedCount: number) => void;
}
