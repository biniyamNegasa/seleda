# Wereqet (ወረቀት)

> *Wereqet* (ወረቀት) means *paper* in Amharic.

A local-first, infinite spatial thinking board where lightweight matte paper notes glide through the air when flicked and magnetically snap together into organic clusters.

## Highlights

- **Paper-in-air physics:** Flick notes to lift them off the desk with velocity-driven 3D banking tilt, elevation-computed directional shadows, aerodynamic drag, and mid-flight magnetic catch.
- **Magnetic clusters, tidy & stacking:** Snap parallel edges together or drop notes directly on top of each other to bond them into a layered cluster, tidy clusters or multi-selections into clean grids/rows/columns, fold stacks, and `Alt+drag` / firm-tug to peel sheets free.
- **One-click Group by color (`G`):** Swiftly swoop notes of the same paper tone into tidy snapped clusters while pinned notes stay anchored and pull matching-color sheets to them (fully Undoable).
- **Rich local-first paper sheets:** Full Markdown formatting (headings, bold/italic/strikethrough/highlights, inline & fenced code, blockquotes, bullet/numbered lists, interactive checklists, safe links) with `Cmd/Ctrl+B/I/E` shortcuts and toolbar controls, live lazy-loaded Mermaid/Pele diagrams, Polaroid-framed clipboard/drag-and-drop raster image cards stored in IndexedDB, horizontal/vertical/corner resizing with scrollable fixed height, elastic ink connectors, and freehand desk ink.
- **Cross-board search & Spotlight (`Cmd/Ctrl+K`):** Search across all local boards with structured filters (`is:todo`, `is:diagram`, `is:pinned`, `is:image`, `tone:<color>`) and spotlight matches right on the desk.
- **Procedural Web Audio foley:** Zero-asset paper flick whooshes, magnetic *thuck* snaps, gather sweeps, peel sweeps, and pin clicks.
- **Offline-ready & portable:** Multi-board IndexedDB storage (with automatic `localStorage` migration and cross-tab sync), installable PWA service worker caching, Smart Paste Split for lists & Markdown headings, safe read-only `#b=` share link previews, 2× PNG snapshots, Markdown export, and single-board or full-workspace JSON backup/restore.

## Development

```bash
pnpm install
pnpm dev
```

## Verification

```bash
pnpm type-check
pnpm test
pnpm build
```
