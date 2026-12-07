export { PaperPhysicsEngine } from "./engine.ts";
export {
  findCollisionFreeOrigin,
  findGroupMagneticMatch,
  findMagneticMatch,
  rectsIntersect,
  wouldGroupOverlapAny,
} from "./geometry.ts";
export { computeGroupByTonePlan, type GroupByTonePlan } from "./group-color.ts";
export { computePaperShadow, formatPaperTransform } from "./transform.ts";
export {
  SEAM_GAP,
  SNAP_CAPTURE_RADIUS,
  SNAP_PREVIEW_RADIUS,
  type ActiveDrag,
  type AirEffect,
  type BodyState,
  type DragSample,
  type MagneticCandidate,
  type OverlapRect,
  type PhysicsCallbacks,
  type PositionCommit,
  type RectBox,
  type SnapEdge,
} from "./types.ts";
