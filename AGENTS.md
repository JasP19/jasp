# AGENTS.md

## Overview
Pure static web app serving an interactive, photorealistic 3D stickerless Rubik's cube in a deep-space galaxy scene, deployed directly from repository root (`/`) on GitHub Pages (`jasp.dev`).

## Stack & File Map
- `index.html` — Static entry point with ultra-minimal frosted-glass menu shell and WebGL fallback.
- `styles/main.css` — Full-bleed viewport locking, safe-area inset handling, frosted-glass popover, and hint/toast styling.
- `src/main.js` — App bootstrap, legacy service worker cleanup, resize wiring, animation loop, and `window.__jasp` handle.
- `src/scene.js` — Three.js renderer, baked HDR studio/cosmic `PMREMGenerator` environment, GLSL nebula sky dome, and multi-layer twinkling starfield/stardust.
- `src/cube.js` — Sculpted stickerless speedcube geometry, polymer micro-roughness material pool, drift-free 90° slice turn engine, orientation-independent solved check, and scramble/undo/reset state.
- `src/controls.js` — Unified Pointer Events controller: bevel-immune face raycasting, live slice drag with magnetic flick snap, quaternion orbit with inertia, two-finger pinch-zoom/orbit, wheel zoom, and keyboard shortcuts (`U/D/L/R/F/B`, `Shift` reverse, `Z`/`Ctrl+Z` undo, `Space` scramble).
- `src/ui.js` — Collapsible top-right `⋯` popover, status/move readout, gesture hint, and solve toast.
- `vendor/` — Locally vendored Three.js `0.174.0` ES modules (`three.module.min.js`, `three.core.min.js`) and `THREE_LICENSE`.
- `app-worker.js` — Self-destructing kill-switch service worker migrating returning visitors off the legacy `go-app` cache.
- `assets/logo.png`, `manifest.webmanifest`, `CNAME` — Static icon, PWA manifest, and custom domain (`jasp.dev`).

## Core Invariants
- **Static site only**: No bundler, build step, or committed binaries; keep everything runnable straight from repo root via ES modules.
- **Relative paths & vendored deps**: Use `./` relative asset/module paths, keep `CNAME` (`jasp.dev`) intact, and vendor third-party JS locally in `vendor/`.
- **Ultra-minimal UI**: Keep the canvas uninterrupted; place controls inside the single top-right `⋯` popover.
- **Mobile-first touch hygiene**: Maintain `touch-action: none`, `overscroll-behavior: none`, `100dvh`, `env(safe-area-inset-*)` spacing, and `>=44px` tap targets.
- **Drift-free cube state**: Keep cubie positions integer-snapped to `{-1, 0, 1}` and quaternions orthonormalized to exact 90° steps after every turn.

## Local Development
Serve the repository root over HTTP (required for ES modules):
```bash
python3 -m http.server 8000 --bind 127.0.0.1
```
Open `http://127.0.0.1:8000/`.

## Verification Checklist
- Zero console errors and zero failed network requests.
- Desktop (`1280×800`) screenshot: check sculpted bevel reflections, galaxy nebula/stars, minimal top-right `⋯` trigger, and open popover layout.
- Mobile portrait screenshot (e.g. iPhone 14 Pro Max): confirm balanced framing with touch gutters, no overflow/clipping, and thumb-friendly popover.
- Interactions: face swipe turns the aligned slice with the drag, background drag orbits smoothly, two-finger pinch zooms, wheel zooms, and Scramble / Undo / Reset / Reset View all update state cleanly.
