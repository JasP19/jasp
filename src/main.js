import { createSceneContext } from './scene.js';
import { createRubiksCube } from './cube.js';
import { createControls } from './controls.js';
import { createUI } from './ui.js';

// Clear any legacy go-app service worker and cached WASM assets for returning visitors.
async function cleanupLegacyServiceWorkers() {
  if ('serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    } catch {}
  }
  if ('caches' in window) {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith('app-')).map((key) => caches.delete(key))
      );
    } catch {}
  }
}

function showFallback() {
  const fallback = document.getElementById('webgl-fallback');
  const trigger = document.getElementById('menu-trigger');
  const hint = document.getElementById('gesture-hint');
  if (fallback) fallback.hidden = false;
  if (trigger) trigger.hidden = true;
  if (hint) hint.hidden = true;
}

function init() {
  cleanupLegacyServiceWorkers();

  const canvasRoot = document.getElementById('canvas-root');
  if (!canvasRoot) return;

  let sceneCtx;
  try {
    sceneCtx = createSceneContext(canvasRoot);
  } catch (err) {
    console.error('Failed to initialize WebGL scene:', err);
    showFallback();
    return;
  }

  let ui;
  let controls;

  const cube = createRubiksCube({
    onStateChange(state) {
      if (ui) ui.updateState(state);
      if (state.justSolved) {
        sceneCtx.triggerSolveShimmer();
        if (ui) ui.showSolveToast(state.moves);
      }
    },
  });
  sceneCtx.scene.add(cube.root);

  ui = createUI({
    onScramble: () => cube.scramble(),
    onUndo: () => cube.undo(),
    onReset: () => cube.reset(),
    onResetView: () => controls.resetView(),
  });

  controls = createControls({
    domElement: canvasRoot,
    camera: sceneCtx.camera,
    cube,
    onFirstInteract: () => ui.hideGestureHint(),
    onUndo: () => cube.undo(),
  });

  ui.updateState({
    solved: cube.isSolved(),
    moves: cube.getMoveCount(),
    canUndo: false,
  });

  // Expose lightweight runtime handle for automated verification & inspection.
  window.__jasp = { cube, controls, sceneCtx };

  function handleResize() {
    const w = Math.max(canvasRoot.clientWidth || window.innerWidth, 1);
    const h = Math.max(canvasRoot.clientHeight || window.innerHeight, 1);
    sceneCtx.resize(w, h);
    controls.handleResize(w / h);
  }

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleResize);

  let rafId = null;
  let lastTime = performance.now();
  let elapsed = 0;

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    if (document.hidden) {
      lastTime = now;
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    elapsed += dt;

    cube.update(elapsed, dt);
    controls.update(dt);
    sceneCtx.update(elapsed, dt);
    sceneCtx.renderer.render(sceneCtx.scene, sceneCtx.camera);
  }

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('orientationchange', handleResize);
    controls.dispose();
    ui.dispose();
    cube.dispose();
    sceneCtx.dispose();
  });
}

init();
