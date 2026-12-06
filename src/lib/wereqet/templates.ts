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

export function instantiateTemplate(
  templateId: TemplateId,
  centerX: number,
  centerY: number,
  nextZOrder: number,
): {
  notes: Note[];
  clusters: Record<string, ClusterMeta>;
  autoEditId: string | null;
} {
  const now = Date.now();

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
          x: Math.round(centerX - width * 0.5),
          y: Math.round(centerY - 96),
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
          x: Math.round(centerX - width * 0.5),
          y: Math.round(centerY - 120),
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
          x: Math.round(centerX - width * 0.5),
          y: Math.round(centerY - 110),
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
          x: Math.round(centerX - w - 3),
          y: Math.round(centerY - 76),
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
          x: Math.round(centerX + 3),
          y: Math.round(centerY - 74),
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
        x: Math.round(centerX - w * 0.5),
        y: Math.round(centerY - 76),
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
