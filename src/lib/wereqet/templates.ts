import {
  createId,
  DIAGRAM_DEFAULT_WIDTH,
  NOTE_DEFAULT_WIDTH,
  randomOrganicAngle,
  type ClusterMeta,
  type Note,
} from "./types.ts";

export type TemplateId =
  | "flowchart"
  | "sequence"
  | "mindmap"
  | "pros-cons"
  | "checklist";

export interface TemplateDef {
  id: TemplateId;
  label: string;
  description: string;
  badge: string;
}

export const DESK_TEMPLATES: readonly TemplateDef[] = [
  {
    id: "flowchart",
    label: "Flowchart",
    description: "Pele live SVG flowchart",
    badge: "Pele",
  },
  {
    id: "sequence",
    label: "Sequence diagram",
    description: "Client-server interaction flow",
    badge: "Pele",
  },
  {
    id: "mindmap",
    label: "Mindmap",
    description: "Branching concept map",
    badge: "Pele",
  },
  {
    id: "pros-cons",
    label: "Pros & Cons cluster",
    description: "Two snapped comparison sheets",
    badge: "2×",
  },
  {
    id: "checklist",
    label: "Daily checklist",
    description: "Interactive focus tasks",
    badge: "List",
  },
] as const;

export interface ObstacleRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Finds the nearest collision-free top-left origin around `preferredCenter` for a box of size
 * `(boxW, boxH)` so newly spawned notes/templates never land on top of existing sheets or
 * trigger accidental overlap-clustering.
 */
export function findCollisionFreeOrigin(
  boxW: number,
  boxH: number,
  preferredCenterX: number,
  preferredCenterY: number,
  obstacles: readonly ObstacleRect[],
  gap = 28,
): { x: number; y: number } {
  const collides = (x: number, y: number) =>
    obstacles.some(
      (o) =>
        x - gap < o.x + o.w &&
        x + boxW + gap > o.x &&
        y - gap < o.y + o.h &&
        y + boxH + gap > o.y,
    );

  const startX = Math.round(preferredCenterX - boxW * 0.5);
  const startY = Math.round(preferredCenterY - boxH * 0.5);
  if (!collides(startX, startY)) {
    return { x: startX, y: startY };
  }

  // Prefer expanding rings horizontally/vertically around preferred center
  const stepX = Math.max(72, Math.round(boxW * 0.35));
  const stepY = Math.max(64, Math.round(boxH * 0.4));
  let best: { x: number; y: number; dist: number } | undefined;

  for (let ring = 1; ring <= 14; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.abs(dx) !== ring && Math.abs(dy) !== ring) continue;
        const cx = startX + dx * stepX;
        const cy = startY + dy * stepY;
        if (!collides(cx, cy)) {
          const dist = Math.hypot(
            cx + boxW * 0.5 - preferredCenterX,
            cy + boxH * 0.5 - preferredCenterY,
          );
          if (!best || dist < best.dist) {
            best = { x: cx, y: cy, dist };
          }
        }
      }
    }
    if (best !== undefined) return { x: best.x, y: best.y };
  }

  // Fallback below all obstacles
  const maxBottom = obstacles.reduce((acc, o) => Math.max(acc, o.y + o.h), startY);
  return { x: startX, y: Math.round(maxBottom + gap + 12) };
}

export function getTemplateFootprint(templateId: TemplateId): { w: number; h: number } {
  switch (templateId) {
    case "flowchart":
      return { w: DIAGRAM_DEFAULT_WIDTH, h: 280 };
    case "sequence":
      return { w: 400, h: 320 };
    case "mindmap":
      return { w: DIAGRAM_DEFAULT_WIDTH, h: 300 };
    case "pros-cons":
      return { w: NOTE_DEFAULT_WIDTH * 2 + 12, h: 190 };
    case "checklist":
      return { w: 248, h: 180 };
  }
}

export function instantiateTemplate(
  templateId: TemplateId,
  centerX: number,
  centerY: number,
  nextZOrder: number,
  obstacles?: readonly ObstacleRect[],
): {
  notes: Note[];
  clusters: Record<string, ClusterMeta>;
  autoEditId: string | null;
} {
  const now = Date.now();
  const fp = getTemplateFootprint(templateId);
  const origin =
    obstacles && obstacles.length > 0
      ? findCollisionFreeOrigin(fp.w, fp.h, centerX, centerY, obstacles)
      : {
          x: Math.round(centerX - fp.w * 0.5),
          y: Math.round(centerY - fp.h * 0.5),
        };
  const placedCenterX = origin.x + fp.w * 0.5;
  const placedCenterY = origin.y + fp.h * 0.5;

  if (templateId === "flowchart") {
    const id = createId("n");
    const width = DIAGRAM_DEFAULT_WIDTH;
    return {
      notes: [
        {
          id,
          text: [
            "```mermaid",
            "flowchart LR",
            "  Idea[Rough Idea] --> Draft[Paper Sheet]",
            "  Draft --> Cluster{Snap?}",
            "  Cluster -->|Yes| Group[Cluster]",
            "  Cluster -->|No| Flick[Flick Free]",
            "```",
          ].join("\n"),
          x: origin.x,
          y: origin.y,
          width,
          angle: Number((randomOrganicAngle() * 0.45).toFixed(2)),
          tone: "parchment",
          pinned: false,
          clusterId: null,
          zOrder: nextZOrder,
          createdAt: now,
        },
      ],
      clusters: {},
      autoEditId: id,
    };
  }

  if (templateId === "sequence") {
    const id = createId("n");
    const width = 400;
    return {
      notes: [
        {
          id,
          text: [
            "```mermaid",
            "sequenceDiagram",
            "  participant User",
            "  participant Desk",
            "  participant Storage",
            "  User->>Desk: Flick paper note",
            "  Desk-->>User: Magnetic snap",
            "  Desk->>Storage: Auto-save locally",
            "```",
          ].join("\n"),
          x: origin.x,
          y: origin.y,
          width,
          angle: Number((randomOrganicAngle() * 0.4).toFixed(2)),
          tone: "slate",
          pinned: false,
          clusterId: null,
          zOrder: nextZOrder,
          createdAt: now,
        },
      ],
      clusters: {},
      autoEditId: id,
    };
  }

  if (templateId === "mindmap") {
    const id = createId("n");
    const width = DIAGRAM_DEFAULT_WIDTH;
    return {
      notes: [
        {
          id,
          text: [
            "```mermaid",
            "mindmap",
            "  root((Core Idea))",
            "    Explore",
            "      Sketches",
            "      Questions",
            "    Build",
            "      Prototype",
            "      Verify",
            "```",
          ].join("\n"),
          x: origin.x,
          y: origin.y,
          width,
          angle: Number((randomOrganicAngle() * 0.4).toFixed(2)),
          tone: "sage",
          pinned: false,
          clusterId: null,
          zOrder: nextZOrder,
          createdAt: now,
        },
      ],
      clusters: {},
      autoEditId: id,
    };
  }

  if (templateId === "pros-cons") {
    const clusterId = createId("c");
    const w = NOTE_DEFAULT_WIDTH;
    const leftId = createId("n");
    const rightId = createId("n");
    return {
      notes: [
        {
          id: leftId,
          text: "Pros\n- [ ] Fast & tactile\n- [ ] Works offline\n- [ ] ",
          x: Math.round(placedCenterX - w - 3),
          y: Math.round(placedCenterY - 76),
          width: w,
          angle: -0.7,
          tone: "sage",
          pinned: false,
          clusterId,
          zOrder: nextZOrder,
          createdAt: now,
        },
        {
          id: rightId,
          text: "Cons\n- [ ] Trade-off to watch\n- [ ] ",
          x: Math.round(placedCenterX + 3),
          y: Math.round(placedCenterY - 74),
          width: w,
          angle: 0.8,
          tone: "terracotta",
          pinned: false,
          clusterId,
          zOrder: nextZOrder + 1,
          createdAt: now + 1,
        },
      ],
      clusters: {
        [clusterId]: { id: clusterId, label: "Pros & Cons" },
      },
      autoEditId: null,
    };
  }

  // Daily checklist
  const id = createId("n");
  const w = 248;
  return {
    notes: [
      {
        id,
        text: "Today's Focus\n- [ ] Top priority\n- [ ] Deep work block\n- [ ] Wrap-up notes",
        x: origin.x,
        y: origin.y,
        width: w,
        angle: randomOrganicAngle(),
        tone: "butter",
        pinned: false,
        clusterId: null,
        zOrder: nextZOrder,
        createdAt: now,
      },
    ],
    clusters: {},
    autoEditId: id,
  };
}
