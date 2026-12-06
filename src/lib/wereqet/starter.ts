import { createId, type Board } from "./types.ts";

export const DEFAULT_STARTER_BOARD_ID = "board_studio_desk";

export function createStarterBoard(options?: { freshId?: boolean }): Board {
  const now = Date.now();
  const clusterId = "c_studio_desk";

  return {
    id: options?.freshId ? createId("board") : DEFAULT_STARTER_BOARD_ID,
    name: "Studio Desk",
    updatedAt: now,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: {
      [clusterId]: {
        id: clusterId,
        label: "Studio Desk",
      },
    },
    connectors: [],
    strokes: [],
    notes: [
      {
        id: "n_flick_me",
        text: "Flick me ->\n\nToss this note toward the cluster on the right — or drop it right on top of another sheet to stick them together.",
        x: -380,
        y: -116,
        width: 236,
        angle: -1.4,
        tone: "butter",
        pinned: false,
        clusterId: null,
        zOrder: 5,
        createdAt: now,
        flickCue: true,
      },
      {
        id: "n_cluster_welcome",
        text: "Welcome to Wereqet (ወረቀት)\n- [ ] Flick a note across the desk\n- [ ] Snap or stack it onto this cluster\n- [ ] Press G to group by color",
        x: 30,
        y: -146,
        width: 252,
        angle: 0.7,
        tone: "parchment",
        pinned: false,
        clusterId,
        zOrder: 2,
        createdAt: now + 1,
      },
      {
        id: "n_cluster_peel",
        text: "Clusters move together.\n\nHold Alt + drag (or give a quick firm tug) to peel a single sheet free.",
        x: 288,
        y: -142,
        width: 232,
        angle: -0.9,
        tone: "terracotta",
        pinned: false,
        clusterId,
        zOrder: 3,
        createdAt: now + 2,
      },
      {
        id: "n_capture_hint",
        text: "Double-click anywhere on the desk — or press N — to drop a fresh sheet and start writing.",
        x: 32,
        y: 64,
        width: 250,
        angle: 1.0,
        tone: "slate",
        pinned: false,
        clusterId: null,
        zOrder: 4,
        createdAt: now + 3,
      },
      {
        id: "n_pinned_anchor",
        text: "Color anchor\n\nPinned notes stay tacked down — and pull loose notes of the same color right to them when you click Group (G).",
        x: -362,
        y: 126,
        width: 232,
        angle: 0.5,
        tone: "slate",
        pinned: true,
        clusterId: null,
        zOrder: 1,
        createdAt: now + 4,
      },
    ],
  };
}

export function createBlankBoard(name = "Untitled Board"): Board {
  const now = Date.now();
  return {
    id: createId("board"),
    name,
    updatedAt: now,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: {},
    connectors: [],
    strokes: [],
    notes: [
      {
        id: createId("n"),
        text: "Fresh desk.\nDouble-click anywhere or press N to add notes.",
        x: -118,
        y: -64,
        width: 236,
        angle: -0.6,
        tone: "parchment",
        pinned: false,
        clusterId: null,
        zOrder: 1,
        createdAt: now,
      },
    ],
  };
}
