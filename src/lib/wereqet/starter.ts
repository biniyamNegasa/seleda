import { createId, type Board } from "./types";

export function createStarterBoard(): Board {
  const now = Date.now();
  const clusterId = "c_studio_desk";

  return {
    id: createId("board"),
    name: "Studio Desk",
    updatedAt: now,
    camera: { x: 0, y: 0, zoom: 1 },
    clusters: {
      [clusterId]: {
        id: clusterId,
        label: "Studio Desk",
      },
    },
    notes: [
      {
        id: "n_flick_me",
        text: "Flick me ->\n\nToss this note toward the cluster on the right and feel it glide & snap.",
        x: -380,
        y: -76,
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
        text: "Welcome to Wereqet (ወረቀት)\n- [x] Flick a note across the desk\n- [ ] Snap it onto this cluster\n- [ ] Press B for Breeze mode",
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
        id: "n_cluster_capture",
        text: "Double-click anywhere on the desk — or press N — to drop a fresh sheet and start writing.",
        x: 32,
        y: -4,
        width: 250,
        angle: 1.0,
        tone: "sage",
        pinned: false,
        clusterId,
        zOrder: 4,
        createdAt: now + 3,
      },
      {
        id: "n_pinned_anchor",
        text: "Anchored sheet\n\nPinned notes stay firmly tacked to the desk when Breeze or a Wind Gust sweeps by.",
        x: -362,
        y: 122,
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
