export function createUI({ onScramble, onUndo, onReset, onResetView }) {
  const trigger = document.getElementById('menu-trigger');
  const popover = document.getElementById('menu-popover');
  const statusDot = document.getElementById('status-dot');
  const statusLabel = document.getElementById('status-label');
  const moveCountEl = document.getElementById('move-count');
  const gestureHint = document.getElementById('gesture-hint');
  const solveToast = document.getElementById('solve-toast');
  const undoBtn = popover.querySelector('[data-action="undo"]');

  let menuOpen = false;
  let hintTimer = null;
  let toastTimer = null;
  let closeTimer = null;
  let hintDismissed = false;

  // Show gentle first-visit gesture hint, then auto-fade cleanly.
  requestAnimationFrame(() => {
    if (!hintDismissed) {
      gestureHint.classList.add('is-visible');
      hintTimer = window.setTimeout(hideGestureHint, 5000);
    }
  });

  function hideGestureHint() {
    if (hintDismissed) return;
    hintDismissed = true;
    if (hintTimer) {
      window.clearTimeout(hintTimer);
      hintTimer = null;
    }
    gestureHint.classList.remove('is-visible');
  }

  function openMenu() {
    if (menuOpen) return;
    menuOpen = true;
    hideGestureHint();
    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = null;
    }
    popover.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    // Force layout before adding class so transition animates crisply.
    void popover.offsetWidth;
    popover.classList.add('is-open');
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    trigger.setAttribute('aria-expanded', 'false');
    popover.classList.remove('is-open');
    closeTimer = window.setTimeout(() => {
      if (!menuOpen) popover.hidden = true;
    }, 180);
  }

  function toggleMenu() {
    if (menuOpen) closeMenu();
    else openMenu();
  }

  function showSolveToast(moves) {
    if (toastTimer) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    hideGestureHint();
    solveToast.textContent =
      moves > 0 ? `Solved in ${moves} ${moves === 1 ? 'move' : 'moves'}` : 'Solved';
    solveToast.hidden = false;
    void solveToast.offsetWidth;
    solveToast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => {
      solveToast.classList.remove('is-visible');
      window.setTimeout(() => {
        if (!solveToast.classList.contains('is-visible')) {
          solveToast.hidden = true;
        }
      }, 450);
    }, 3200);
  }

  function updateState({ solved, moves, canUndo }) {
    statusDot.classList.toggle('is-solved', solved);
    statusLabel.textContent = solved ? 'Solved' : 'Active';
    moveCountEl.textContent = `${moves} ${moves === 1 ? 'move' : 'moves'}`;
    if (undoBtn) {
      undoBtn.disabled = !canUndo;
    }
  }

  function onTriggerClick(e) {
    e.stopPropagation();
    toggleMenu();
  }

  function onPopoverClick(e) {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.disabled) return;
    const action = btn.dataset.action;
    if (action === 'scramble') {
      closeMenu();
      onScramble();
    } else if (action === 'undo') {
      onUndo();
    } else if (action === 'reset') {
      closeMenu();
      onReset();
    } else if (action === 'reset-view') {
      closeMenu();
      onResetView();
    }
  }

  function onDocumentPointerDown(e) {
    if (!menuOpen) return;
    if (popover.contains(e.target) || trigger.contains(e.target)) return;
    closeMenu();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && menuOpen) {
      closeMenu();
      trigger.focus();
    }
  }

  trigger.addEventListener('click', onTriggerClick);
  popover.addEventListener('click', onPopoverClick);
  document.addEventListener('pointerdown', onDocumentPointerDown);
  window.addEventListener('keydown', onKeyDown);

  return {
    updateState,
    showSolveToast,
    hideGestureHint,
    closeMenu,
    dispose() {
      if (hintTimer) window.clearTimeout(hintTimer);
      if (toastTimer) window.clearTimeout(toastTimer);
      if (closeTimer) window.clearTimeout(closeTimer);
      trigger.removeEventListener('click', onTriggerClick);
      popover.removeEventListener('click', onPopoverClick);
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    },
  };
}
