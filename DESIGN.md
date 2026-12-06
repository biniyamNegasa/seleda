# Wereqet (ወረቀት) — DESIGN.md

This document defines the visual language, spatial physics, tokens, and interaction judgment for **Wereqet**. Every UI surface, note, shadow, animation, and sound should feel like real lightweight matte paper on an architect's sunlit studio desk — never like a sterile SaaS whiteboard or generic glassmorphic dashboard.

---

## 1. Design Philosophy & "Why"

- **Physical honesty over decoration:** Shadows are never arbitrary blur values; shadow offset, spread, and softness are computed directly from a note's physical elevation (`z`) above the desk and a single consistent light direction (top-left window in Daylight; warm overhead desk lamp in Night mode).
- **Canvas is the hero:** The desk occupies 100% of the viewport. Chrome is minimal, quiet, and tucked cleanly to the top/bottom edges so notes and their shadows own the visual hierarchy.
- **Sharp text, live physics:** Notes are real accessible DOM elements (native text editing & selection in edit mode, keyboard focus, Latin + Amharic/Ethiopic IME support) driven at 60fps via GPU-composited `translate3d` / `rotate3d` transforms outside React's render cycle, sleeping when the desk is idle.
- **Tactile restraint:** Curated matte paper pigments with dark ink (never neon highlighter yellows or harsh `#000000` / `#ffffff` extremes).

---

## 2. Color System & Themes

Two themes, toggled seamlessly via a single control following `<meta name="color-scheme">` and CSS `light-dark()`, mirrored onto `data-theme="light"` (Daylight) and `data-theme="dark"` (Night):

### Daylight — Sunlit Paper Studio (Default)
| Token | Value | Role |
| --- | --- | --- |
| `--desk-bg` | `#f5f1e8` | Warm linen-cream desk surface |
| `--desk-dot` | `rgba(92, 78, 58, 0.14)` | Subtle architectural dot grid (24px pitch) |
| `--desk-vignette` | `radial-gradient(circle at 18% 12%, rgba(255,250,238,0.65), transparent 62%)` | Soft top-left window sunlight |
| `--ink-primary` | `#241f1a` | Primary note & HUD ink (warm espresso, ~14:1 contrast) |
| `--ink-muted` | `#6c6256` | Secondary metadata, hints, cluster labels (~5.2:1) |
| `--hud-surface` | `rgba(250, 247, 240, 0.86)` | Translucent warm paper HUD bar (`backdrop-filter: blur(14px)`) |
| `--hud-border` | `rgba(64, 52, 38, 0.14)` | Crisp hairline border |
| `--accent` | `#b85a3a` | Warm terracotta focus ring, active indicators, magnetic cue |
| `--shadow-rgb` | `58, 44, 28` | Warm sepia-brown cast shadow base (never cold gray) |

### Night — Cozy Desk Lamp (`data-theme="dark"`)
| Token | Value | Role |
| --- | --- | --- |
| `--desk-bg` | `#181613` | Deep warm walnut-charcoal desk |
| `--desk-dot` | `rgba(235, 220, 196, 0.08)` | Faint dot grid |
| `--desk-vignette` | `radial-gradient(circle at 50% 18%, rgba(255, 206, 138, 0.09), transparent 60%)` | Warm desk-lamp pool |
| `--ink-primary` | `#f2ece1` | Warm off-white HUD ink |
| `--ink-muted` | `#a4998a` | Muted metadata & shortcuts |
| `--hud-surface` | `rgba(32, 28, 24, 0.86)` | Warm dark translucent HUD |
| `--hud-border` | `rgba(242, 236, 225, 0.14)` | Subtle warm rim |
| `--accent` | `#e08b63` | Soft ember-terracotta accent |
| `--shadow-rgb` | `8, 6, 4` | Deep lamp shadow base |

### Curated Matte Paper Palette (6 Tones)
Every paper tone uses dark warm ink (`#241f1a`) in Daylight and softly dimmed matte pigments with dark warm ink in Night mode so notes still feel like real illuminated paper under a desk lamp:

| Name | Daylight Fill | Night Fill | Border |
| --- | --- | --- | --- |
| **Parchment** (default) | `#fbf7ec` | `#e7decb` | `rgba(82, 66, 44, 0.18)` |
| **Butter** | `#f7e8a4` | `#decb7f` | `rgba(128, 102, 24, 0.22)` |
| **Terracotta** | `#f2c6b4` | `#d8a38e` | `rgba(148, 72, 46, 0.22)` |
| **Sage** | `#cfe0c8` | `#afc5a6` | `rgba(56, 94, 52, 0.22)` |
| **Slate** | `#cddae6` | `#a9bccd` | `rgba(52, 78, 108, 0.22)` |
| **Blush** | `#edd2da` | `#d1aeb8` | `rgba(132, 64, 86, 0.22)` |

---

## 3. Typography

- **Note body & UI:** Local bundled `Geist Variable` (`--font-sans`) with OS-native Ethiopic fallbacks (`Noto Sans Ethiopic`, `Kefa`, `Ebrima`, `Nyala`) so English and Amharic (`ወረቀት`) sit harmoniously side by side with zero external font network requests.
- **Wordmark / Brand:** Tracked uppercase sans (`WEREQET` paired with `ወረቀት` in `lang="am"`).
- **Shortcuts, telemetry, timestamps:** Local bundled `Geist Mono Variable` (`--font-mono`, `tabular-nums`).
- **Note text sizing:** `15px` (`0.9375rem`), line-height `1.45`, comfortable `16px` padding, min note width `210px`, max width `260px` (auto-height up to comfortable card proportions).

---

## 4. Paper Physics & Motion Rules

Motion is physical, spring-driven, and interruptible — never linear CSS keyframe fluff:

- **Elevation (`z` in `0..1`):**
  - Resting on desk: `z = 0`, subtle tight contact shadow (`0 1px 2px`, `0 3px 8px`).
  - Picked up / dragging: `z = 0.48`, gentle scale `~1.02`, lifted soft shadow.
  - Flicked / gliding: `z` peaks up to `1.0` proportional to launch speed, then settles smoothly via aerodynamic drag (`v *= 0.945` per 16ms frame) and gravity (`z -> 0`).
- **3D Banking Tilt:** While moving at velocity `(vx, vy)`, apply subtle `rotateY(clamp(vx * k, -14deg, 14deg))` and `rotateX(clamp(-vy * k, -10deg, 10deg))` plus micro-flutter in Breeze mode.
- **Magnetic Edge-Snap:**
  - Snap capture radius: `28px` between parallel edges (with slight vertical/horizontal alignment bias).
  - Pre-snap visual cue: faint warm magnetic arc/dots rendered on the Canvas 2D air layer when two edges enter attraction range (`< 48px`).
  - Resting cluster angle: each snapped note keeps a tiny organic imperfection (`-1.5deg` to `+1.5deg`) so clusters look hand-arranged, not robotic.
  - Cluster cohesion & peel: dragging, flicking, or sweeping a wind gust across a cluster keeps cluster members together via spring cohesion (`stiffness ~240, damping ~22`); exceeding a sharp pull impulse (or holding `Alt`) breaks the bond with a crisp peel impulse.
- **Reduced Motion (`prefers-reduced-motion: reduce`):** Disable ambient breeze flutter and 3D banking tilt; keep instant/short-fade positioning and magnetic snapping fully functional.

---

## 5. Audio Design (Procedural Web Audio Foley)

Zero external audio files; synthesized cleanly via Web Audio API:
- **Flick whoosh:** Bandpass-filtered pink/white noise burst with center frequency & gain mapped to launch velocity.
- **Magnetic snap (*thuck*):** Short low-mid sine/triangle transient (`182Hz -> 92Hz`, `38ms`) layered with a tiny paper-tap noise click.
- **Peel detach:** Soft rising high-pass noise sweep (`68ms`).
- **Breeze whisper:** Very quiet modulated low-pass noise bed when Breeze mode is active (paused automatically when muted, disabled, or tab-hidden).
- Always starts user-activated (browser autoplay compliant) with a clear mute toggle in the top HUD.

---

## 6. Accessibility & Keyboard Ergonomics

- Built with `@ui-sdk/react` primitives (roving tabindex toolbars, accessible dialogs, popovers, menus, tooltips, toasts).
- Every action reachable by keyboard: `N` new note, `B` toggle breeze, `G` wind gust, `D` toggle day/night, `M` toggle sound, `0` reset zoom/view, `+`/`−` zoom, `Cmd/Ctrl+K` quick jump/search, `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` undo/redo, `P` pin, `E` peel, `?` shortcuts dialog, `Esc` deselect / close overlay.
- Minimum `44×44px` touch targets on coarse pointers; full support for `prefers-reduced-motion`, `prefers-contrast: more`, and `forced-colors: active`.
