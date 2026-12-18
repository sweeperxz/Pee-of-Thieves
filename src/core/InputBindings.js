// ---------------------------------------------------------------------------
// Keyboard, mouse, pointer-lock and window input wiring.
// ---------------------------------------------------------------------------
export function bindInput(game) {
  const canvas = game.canvas;

  const isTyping = (e) => {
    const t = e.target;
    if (!t || !t.tagName) return false;
    return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
  };
  const screenIs = (name) => !!(game.ui && game.ui.currentScreen === name);
  const inGameplay = () => {
    const ui = game.ui;
    if (!ui || ui.currentScreen !== 'game') return false;
    if (ui.currentPanel || ui.dialogueOpen) return false;
    if (!game._saveEnabled || game._deathPending || game._endingTimer > 0) return false;
    return !!game.player && game.player.alive;
  };

  // ---------------------------------------------------------------- keydown
  window.addEventListener('keydown', (e) => {
    game.unlockAudio?.();
    if (isTyping(e)) return;
    const ui = game.ui;
    if (!ui) return;
    const code = e.code;

    // ---- Escape: panels & pause ----
    if (code === 'Escape') {
      if (e.repeat) return;
      if (ui.currentPanel === 'confirm') { e.preventDefault(); ui._confirmNo(); return; }
      if (ui.currentPanel === 'pause') {
        if (performance.now() - (game._lockLostAt || 0) < 350) return;
        e.preventDefault();
        ui.closePanel();
        return;
      }
      if (ui.currentPanel) {
        const d = ui.panelData || {};
        e.preventDefault();
        if (d.from === 'pause') ui.openPanel('pause');
        else ui.closePanel();
        return;
      }
      if (ui.currentScreen === 'game' && game._saveEnabled) {
        e.preventDefault();
        game.pauseGame();
      }
      return;
    }

    // ---- Panels swallow gameplay input ----
    if (ui.currentPanel) return;

    // ---- Dialogue: E / Space / Enter advance ----
    if (ui.dialogueOpen) {
      if (code === 'KeyE' || code === 'Space' || code === 'Enter') {
        if (!e.repeat) { e.preventDefault(); ui.advanceDialogue(); }
      }
      return;
    }

    if (ui.currentScreen !== 'game') return;

    if (e.repeat) {
      if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
      return;
    }
    if (!game._saveEnabled || !game.player.alive || game._deathPending || game._endingTimer > 0) return;

    switch (code) {
      case 'KeyW': case 'ArrowUp': case 'KeyS': case 'ArrowDown':
      case 'KeyA': case 'ArrowLeft': case 'KeyD': case 'ArrowRight':
      case 'ShiftLeft': case 'ShiftRight':
        game.keys.add(code);
        if (code.startsWith('Arrow')) e.preventDefault();
        break;
      case 'Digit1': case 'Numpad1':
        if (game.player.mode !== 'helm') game.weaponSystem.setWeapon(0);
        break;
      case 'Digit2': case 'Numpad2':
        if (game.player.mode !== 'helm') game.weaponSystem.setWeapon(1);
        break;
      case 'Digit3': case 'Numpad3':
        if (game.player.mode !== 'helm') game.weaponSystem.setWeapon(2);
        break;
      case 'KeyQ':
        game.player.drinkRum();
        break;
      case 'Space':
        if (game.player.mode === 'foot') game.player.jumpReq = true;
        e.preventDefault();
        break;
      case 'KeyJ':
        ui.openPanel('journal');
        break;
      case 'KeyM':
        ui.openPanel('map');
        break;
      case 'KeyE':
        if (!game._eDown) game._ePressed = true;
        game._eDown = true;
        break;
      default:
        break;
    }
  });

  // ---------------------------------------------------------------- keyup
  window.addEventListener('keyup', (e) => {
    game.keys.delete(e.code);
    if (e.code === 'KeyE') game._eDown = false;
  });

  // ---------------------------------------------------------------- look
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== canvas) return;
    if (!inGameplay()) return;
    const sens = Math.min(3, Math.max(0.2, parseFloat(game.settings.sensitivity) || 1));
    const inv = game.settings.inversion ? -1 : 1;
    const dx = e.movementX || 0;
    const dy = (e.movementY || 0) * inv;
    if (dx !== 0 || dy !== 0) game.player.applyLook(dx, dy, sens);
  });

  // ---------------------------------------------------------------- click to lock / attack
  canvas.addEventListener('mousedown', (e) => {
    game.unlockAudio?.();
    if (e.button !== 0) return;
    const ui = game.ui;
    if (!ui || ui.currentScreen !== 'game' || ui.currentPanel || ui.dialogueOpen) return;
    if (document.pointerLockElement !== canvas) game.lockPointer();
    if (!inGameplay()) return;
    if (game.player.mode !== 'helm') game.weaponSystem.trigger();
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------- mouse wheel weapon cycle
  window.addEventListener('wheel', (e) => {
    if (!inGameplay()) return;
    if (game.player.mode === 'helm') return;
    const now = performance.now();
    if (now - (game._wheelAt || 0) < 90) return;
    if (!e.deltaY) return;
    game._wheelAt = now;
    const dir = e.deltaY > 0 ? 1 : -1;
    const n = 3;
    const next = ((game.weaponSystem.current + dir) % n + n) % n;
    game.weaponSystem.setWeapon(next);
  }, { passive: true });

  // ---------------------------------------------------------------- pointer lock changes
  document.addEventListener('pointerlockchange', () => {
    const ui = game.ui;
    if (!ui) return;
    if (document.pointerLockElement === canvas) return;
    game._lockLostAt = performance.now();
    if (ui.currentScreen === 'game' && game._saveEnabled && !game._panelPaused && !ui.currentPanel
      && !ui.dialogueOpen && game.player?.alive && !game._deathPending && game._endingTimer <= 0) {
      game.pauseGame();
    }
  });

  // ---------------------------------------------------------------- window lifecycle
  window.addEventListener('blur', () => game._onWindowBlur?.());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game._onWindowBlur?.();
  });
  window.addEventListener('pointerdown', () => game.unlockAudio?.(), true);
  window.addEventListener('beforeunload', () => {
    if (game._saveEnabled && game.player?.alive && !game._deathPending) game.saveGame?.();
  });

  void screenIs;
}
