# jasp

Interactive photorealistic 3D stickerless Rubik's cube set in deep space, built as a pure static site with Three.js (no build step).

Live at [jasp.dev](https://jasp.dev/).

## Run Locally

```bash
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8000/`.

## Controls

- **Swipe a face**: Turn that slice in the swipe direction (flick to snap, drag back to cancel)
- **Drag background / 2 fingers**: Orbit smoothly in 3D
- **Pinch / scroll wheel**: Zoom in and out
- **Menu (`⋯`)**: Status, move counter, Scramble, Undo, Reset, and Reset View
- **Keyboard**: `U`, `D`, `L`, `R`, `F`, `B` (`Shift` for counter-clockwise), `Z` / `Ctrl+Z` to undo, `Space` to scramble
