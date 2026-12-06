---
impeccable:product-schema: 1
platform: web
---

# Wereqet (ወረቀት)

> *Wereqet* (ወረቀት) means *paper* in Amharic.

## Core Identity

**Wereqet** is a local-first, infinite spatial thinking board where lightweight paper notes glide through the air when flicked and magnetically snap together into organic clusters.

It sits at the intersection of a real spatial thinking tool (fast capture, live Pele SVG diagrams, elastic ink connectors, freehand desk ink, zero login, infinite pan & zoom) and tactile physical craft (aerodynamic paper lift & banking tilt, soft directional cast shadows, magnetic edge-snap & overlap-stacking clusters, collapsible paper stacks, and procedural paper/magnet foley).

## Primary Users

1. **Curious visitors & creative thinkers** arriving from a link who should understand and feel the physics within 2 seconds via a playable starter board (including a *"Flick me ->"* note aimed at a starter cluster).
2. **Everyday builders, writers, and designers** who want a calm, instant, zero-account spatial scratchpad for rough ideas, checklists, live diagrams, and ad-hoc clustering.

## Core Experience & Mechanics

- **Paper-in-air flight:** Flicking a note lifts it off the desk (`z` elevation), banks/tilts it in 3D along its velocity vector, casts a soft expanding shadow below, glides with aerodynamic lift & drag, and catches onto nearby clusters mid-flight.
- **Magnetic edge-snap, overlap stacking & Group by color (`G`):** Bringing notes close or dropping one directly on top of another bonds them into a cluster with spring cohesion; pressing `G` briskly groups loose same-color notes (preserving existing clusters untouched; pinned lonely notes act as color anchors). Multi-note clusters can fold into collapsible paper stacks.
- **Focused sticky notes + live Pele SVG diagrams:** Double-click anywhere (or press `N`) to write immediately. Plain text, interactive `- [ ]` checklists, fenced ```` ```mermaid ```` / ```` ```pele ```` live SVG diagrams (sanitized for untrusted imports), quick templates, drag/keyboard resizing (`210px–680px`), 6 curated matte paper tones, elastic ink connectors, and freehand desk ink (`I`).
- **Procedural paper & magnet audio:** Zero-asset Web Audio foley — velocity-scaled paper whoosh on flick, soft magnetic *thuck* on snap, and light peel on detach (with a mute toggle).
- **Local-first persistence, mini-map & sharing:** Multi-board auto-save in `localStorage`, translucent corner spatial mini-map, JSON export/import, Markdown export, `v2` compressed share-link URLs, and 2× PNG snapshot export (including rasterized Pele SVGs, connectors, and ink). No login or database required.

## Non-Goals (v1)

- No user accounts, login walls, or cloud backend required to use the app.
- No heavy rich-text / WYSIWYG / database-table bloat inside notes — notes stay fast, lightweight paper.
- No rigid grid snapping that kills the organic physical desk feel.
