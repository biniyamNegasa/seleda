import { findCollisionFreeOrigin, type RectBox } from "./physics/index.ts";
import {
  createId,
  DIAGRAM_DEFAULT_WIDTH,
  NOTE_DEFAULT_WIDTH,
  randomOrganicAngle,
  type ClusterMeta,
  type Note,
  type PaperTone,
} from "./types.ts";

export { findCollisionFreeOrigin };
export type ObstacleRect = RectBox;

export type TemplateId = "flowchart" | "sequence" | "mindmap" | "pros-cons" | "checklist";

export interface TemplateDef {
  id: TemplateId;
  label: string;
  description: string;
  badge: string;
}

export const DESK_TEMPLATES: readonly TemplateDef[] = [
  { id: "flowchart", label: "Flowchart", description: "Pele live SVG flowchart", badge: "Pele" },
  { id: "sequence", label: "Sequence diagram", description: "Client-server interaction flow", badge: "Pele" },
  { id: "mindmap", label: "Mindmap", description: "Branching concept map", badge: "Pele" },
  { id: "pros-cons", label: "Pros & Cons cluster", description: "Two snapped comparison sheets", badge: "2×" },
  { id: "checklist", label: "Daily checklist", description: "Interactive focus tasks", badge: "List" },
] as const;

interface SingleTemplateSpec {
  w: number;
  h: number;
  tone: PaperTone;
  angleScale: number;
  text: string;
}

const SINGLE_TEMPLATES: Record<Exclude<TemplateId, "pros-cons">, SingleTemplateSpec> = {
  flowchart: {
    w: DIAGRAM_DEFAULT_WIDTH,
    h: 280,
    tone: "parchment",
    angleScale: 0.45,
    text: [
      "```mermaid",
      "flowchart LR",
      "  Idea[Rough Idea] --> Draft[Paper Sheet]",
      "  Draft --> Cluster{Snap?}",
      "  Cluster -->|Yes| Group[Cluster]",
      "  Cluster -->|No| Flick[Flick Free]",
      "```",
    ].join("\n"),
  },
  sequence: {
    w: 400,
    h: 320,
    tone: "slate",
    angleScale: 0.4,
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
  },
  mindmap: {
    w: DIAGRAM_DEFAULT_WIDTH,
    h: 300,
    tone: "sage",
    angleScale: 0.4,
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
  },
  checklist: {
    w: 248,
    h: 180,
    tone: "butter",
    angleScale: 1,
    text: "Today's Focus\n- [ ] Top priority\n- [ ] Deep work block\n- [ ] Wrap-up notes",
  },
};

export function getTemplateFootprint(templateId: TemplateId): { w: number; h: number } {
  if (templateId === "pros-cons") return { w: NOTE_DEFAULT_WIDTH * 2 + 12, h: 190 };
  const spec = SINGLE_TEMPLATES[templateId];
  return { w: spec.w, h: spec.h };
}

export function instantiateTemplate(
  templateId: TemplateId,
  centerX: number,
  centerY: number,
  nextZOrder: number,
  obstacles?: readonly ObstacleRect[],
): { notes: Note[]; clusters: Record<string, ClusterMeta>; autoEditId: string | null } {
  const now = Date.now();
  const fp = getTemplateFootprint(templateId);
  const origin =
    obstacles && obstacles.length > 0
      ? findCollisionFreeOrigin(fp.w, fp.h, centerX, centerY, obstacles)
      : { x: Math.round(centerX - fp.w * 0.5), y: Math.round(centerY - fp.h * 0.5) };

  if (templateId === "pros-cons") {
    const clusterId = createId("c");
    const w = NOTE_DEFAULT_WIDTH;
    const cx = origin.x + fp.w * 0.5;
    const cy = origin.y + fp.h * 0.5;
    return {
      notes: [
        {
          id: createId("n"),
          text: "Pros\n- [ ] Fast & tactile\n- [ ] Works offline\n- [ ] ",
          x: Math.round(cx - w - 3),
          y: Math.round(cy - 76),
          width: w,
          angle: -0.7,
          tone: "sage",
          pinned: false,
          clusterId,
          zOrder: nextZOrder,
          createdAt: now,
        },
        {
          id: createId("n"),
          text: "Cons\n- [ ] Trade-off to watch\n- [ ] ",
          x: Math.round(cx + 3),
          y: Math.round(cy - 74),
          width: w,
          angle: 0.8,
          tone: "terracotta",
          pinned: false,
          clusterId,
          zOrder: nextZOrder + 1,
          createdAt: now + 1,
        },
      ],
      clusters: { [clusterId]: { id: clusterId, label: "Pros & Cons" } },
      autoEditId: null,
    };
  }

  const spec = SINGLE_TEMPLATES[templateId];
  const id = createId("n");
  return {
    notes: [
      {
        id,
        text: spec.text,
        x: origin.x,
        y: origin.y,
        width: spec.w,
        angle: Number((randomOrganicAngle() * spec.angleScale).toFixed(2)),
        tone: spec.tone,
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
