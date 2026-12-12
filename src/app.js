(function () {
  'use strict';

  const FIXED_DT = 1 / 60;
  const MAX_CATCHUP_STEPS = 5;
  const host = typeof window.wallpaperGetUtilities === 'function' ||
    typeof window.wallpaperRegisterAudioListener === 'function';
  const settings = createFlockSettings(host);
  const state = {
    paused: false,
    weMaxFps: null,
    width: window.innerWidth || 1920,
    height: window.innerHeight || 1080,
    dpr: window.devicePixelRatio || 1,
    pointer: {
      x: -10000,
      y: -10000,
      active: 0,
      pendingClick: 0
    },
    stats: {
      active: 0,
      entering: 0,
      leaving: 0,
      dying: 0,
      candidates: 0,
      renderedBirds: 0,
      renderedTrails: 0,
      simulationMs: 0.0,
      fps: 0,
      simTime: 0.0,
      simSteps: 0,
      submittedFrames: 0
    },
    inHostWE: host,
    seed: null,
    wasmLoaded: false
  };

  let wasm, simulation, renderer, canvas, panel, statsOverlay;
  let configReady = false;
  let startAttempted = false;
  let fallbackId = null;
  let pausedByHost = false;
  let pausedByVisibility = document.hidden;
  let contextLost = false;
  let idle = false;
  let frameDirty = true;
  let rafId = null;
  let accumulator = 0, lastTime = null, lastDraw = 0;
  let frameCount = 0, fpsTimer = 0;

  // Host callbacks can arrive before DOMContentLoaded or WASM initialization.
  window.wallpaperPropertyListener = {
    applyUserProperties(properties) {
      applyHostWEMode(settings.unpackHost(properties));
      if (fallbackId !== null) cancelAnimationFrame(fallbackId);
      fallbackId = null;
      configReady = true;
      tryStartSimulation();
    },
    applyGeneralProperties(properties) {
      const fps = properties?.fps;
      if (Number.isFinite(fps) && fps > 0) state.weMaxFps = fps;
      if (!state.inHostWE) applyHostWEMode({});
    },
    setPaused(value) {
      pausedByHost = !!value;
      updatePauseState();
    }
  };

  function applyHostWEMode(patch) {
    const takeover = !state.inHostWE;
    if (takeover) {
      state.inHostWE = true;
      panel?.dispose();
      panel = null;
    }
    applySettings(patch, takeover);
  }

  function applySettings(patch, takeover = false) {
    const changes = settings.apply(patch, takeover);
    if (!changes || !state.wasmLoaded) return;
    const resized = changes.resize && resizeCanvas();
    if (changes.restart) restartFlock();
    if (resized || changes.configure) configureSimulation();
     if (changes.restart || changes.configure || changes.resize || changes.backdrop) invalidate();
    if (changes.stats || takeover) updateStatsUI();
  }

  function configureSimulation() {
    simulation.configure(settings.current, state.width, state.height);
  }

  function chooseSeed(mode, previous) {
    if (mode === 'fixed') return 20261022;
    const seed = Math.floor(Math.random() * 0xffffffff) + 1;
    return seed !== previous ? seed : seed === 0xffffffff ? 1 : seed + 1;
  }

  function restartFlock() {
    state.seed = chooseSeed(settings.current.seedmode, state.seed);
    simulation.reset(state.seed);
    clearInteraction();
    resetTiming();
  }

  function resizeCanvas() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const changed = width !== state.width || height !== state.height;
    state.width = width;
    state.height = height;
    state.dpr = window.devicePixelRatio || 1;
    const scale = (state.inHostWE ? 1 : state.dpr) * settings.current.renderScale;
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    return changed;
  }

  function handleResize() {
    if (!state.wasmLoaded) return;
    const w = canvas.width, h = canvas.height;
    const resized = resizeCanvas();
    if (resized) configureSimulation();
    if (resized || w !== canvas.width || h !== canvas.height) invalidate();
  }

  function startupFailed(error) {
    console.error('Boids startup failed:', error);
    panel?.showError();
  }

  function tryStartSimulation() {
    if (!canvas || !wasm || !configReady || startAttempted) return;
    startAttempted = true;
    try {
      const seed = chooseSeed(settings.current.seedmode, null);
      simulation = createSimulation(wasm, seed);
      renderer = new WebGLBoidsRenderer(canvas, wasm);
      if (!renderer.isAvailable) throw new Error('WebGL 2 unavailable');
      renderer.onContextLost = () => {
        contextLost = true;
        updatePauseState();
      };
      renderer.onContextRestored = () => {
        contextLost = false;
        frameDirty = true;
        updatePauseState();
      };
      resizeCanvas();
      configureSimulation();
      state.seed = seed;
      state.wasmLoaded = true;
      panel?.enableReplay();
      updatePauseState();
      updateStatsUI();
    } catch (error) {
      startupFailed(error);
    }
  }

  async function start() {
    initDOM();
    if (!state.inHostWE) {
      panel = createSettingsPanel({
        preferences: settings.preferences,
        applySettings,
        replay() {
          restartFlock();
          invalidate();
        },
        refreshStats: updateStatsUI
      });
      configReady = true;
    } else if (!configReady) {
      const scheduleFallback = () => {
        if (configReady) return;
        fallbackId = requestAnimationFrame(() => {
          fallbackId = null;
          configReady = true;
          tryStartSimulation();
        });
      };
      if (document.readyState === 'complete') scheduleFallback();
      else window.addEventListener('load', scheduleFallback, { once: true });
    }
    try {
      wasm = typeof ReynoldsBoidsModule === 'function' ? await ReynoldsBoidsModule() : window.Module;
      if (!wasm) throw new Error('WASM module unavailable');
    } catch (error) {
      startupFailed(error);
      return;
    }
    tryStartSimulation();
  }

  function isPaused() {
    return pausedByHost || pausedByVisibility || contextLost;
  }

  function getEffectiveFps() {
    return Math.min(settings.current.fps, state.weMaxFps ?? (state.inHostWE ? 30 : 120));
  }

  function clearInteraction() {
    state.pointer.x = state.pointer.y = -10000;
    state.pointer.active = state.pointer.pendingClick = 0;
  }

  function resetTiming() {
    lastTime = null;
    lastDraw = accumulator = fpsTimer = frameCount = state.stats.fps = 0;
  }

  function wake() {
    if (state.wasmLoaded && !isPaused() && !idle && rafId === null) {
      rafId = requestAnimationFrame(loop);
    }
  }

  function invalidate() {
    frameDirty = true;
    if (settings.current.count > 0) idle = false;
    if (pausedByVisibility || contextLost) return;
    if (pausedByHost || idle) renderSingleFrame();
    else wake();
  }

  function renderSingleFrame() {
    if (!renderer.render(settings.current, wasm._boids_get_time(), state.width, state.height)) return false;
    state.stats.submittedFrames++;
    frameDirty = false;
    idle = !settings.current.count && !renderer.birdCount && !renderer.trailCount;
    if (idle) {
      clearInteraction();
      resetTiming();
    }
    if (idle || pausedByHost) updateStatsUI();
    return true;
  }

  function loop(now) {
    rafId = null;
    const interval = 1000 / getEffectiveFps();
    if (lastTime === null) {
      lastTime = now;
      lastDraw = now - interval;
    }
    const elapsed = now - lastTime;
    lastTime = now;
    accumulator = Math.min(MAX_CATCHUP_STEPS * FIXED_DT, accumulator + elapsed / 1000);
    while (accumulator >= FIXED_DT) {
      accumulator -= FIXED_DT;
      simulation.step(FIXED_DT, state.pointer);
      state.stats.simSteps++;
      frameDirty = true;
    }

    // Keep the cadence phase, but never submit the same simulation state twice.
    const periods = Math.floor((now - lastDraw + 0.2) / interval);
    if (periods > 0 && frameDirty && renderSingleFrame()) {
      if (idle) return;
      lastDraw += periods * interval;
      frameCount++;
    }
    fpsTimer += elapsed;
    if (fpsTimer >= 500) {
      state.stats.fps = Math.round(frameCount * 1000 / fpsTimer);
      frameCount = fpsTimer = 0;
      updateStatsUI();
    }
    wake();
  }

  function updatePauseState() {
    state.paused = isPaused();
    if (!state.wasmLoaded) return;
    if (state.paused) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      resetTiming();
      if (frameDirty && !pausedByVisibility && !contextLost) renderSingleFrame();
      else updateStatsUI();
    } else if (idle && frameDirty) {
      renderSingleFrame();
    } else {
      wake();
    }
  }

  function readStats() {
    if (!state.wasmLoaded) return;
    simulation.readStats(state.stats);
    state.stats.renderedBirds = renderer.birdCount;
    state.stats.renderedTrails = renderer.trailCount;
  }

  function updateStatsUI() {
    const open = panel?.open;
    const overlay = settings.current.showStats && !open && state.wasmLoaded;
    statsOverlay.hidden = !overlay;
    if (!state.wasmLoaded || (!open && !overlay)) return;
    readStats();
    const s = state.stats;
    const text = '活跃 ' + s.active + '　模拟 ' + s.simulationMs.toFixed(1) + ' ms　提交 FPS ' + s.fps;
    if (open) panel.showStats(text, state.seed);
    if (overlay) statsOverlay.textContent = text + '　候选 ' + s.candidates;
  }

  window.flockDiagnostics = function () {
    readStats();
    return {
      paused: state.paused,
      seed: state.seed,
      effectiveFps: getEffectiveFps(),
      inHostWE: state.inHostWE,
      wasmLoaded: state.wasmLoaded,
      simTime: state.stats.simTime,
      simSteps: state.stats.simSteps,
      submittedFrames: state.stats.submittedFrames,
      activeBirds: state.stats.active,
      enteringBirds: state.stats.entering,
      leavingBirds: state.stats.leaving,
      dyingBirds: state.stats.dying,
      candidates: state.stats.candidates,
      renderedBirds: state.stats.renderedBirds,
      renderedTrails: state.stats.renderedTrails,
      simulationMs: state.stats.simulationMs,
      measuredFps: state.stats.fps,
      viewport: {
        width: state.width,
        height: state.height,
        dpr: state.dpr
      },
      settings: { ...settings.current, colorRgb: [...settings.current.colorRgb] }
    };
  };

  function initDOM() {
    canvas = document.getElementById('boids-canvas');
    statsOverlay = document.getElementById('stats-overlay');
    const pointer = state.pointer;
    function trackPointer(event) {
      if (idle || event.target.closest?.('#settings-drawer, #toggle-settings, #stats-overlay')) {
        pointer.active = 0;
        return;
      }
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.active = 1;
      if (event.type === 'pointerdown') pointer.pendingClick = 1;
    }
    function releasePointer() {
      // A short click still belongs to the next physics step.
      pointer.active = 0;
    }
    window.addEventListener('pointermove', trackPointer);
    window.addEventListener('pointerdown', trackPointer);
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointerleave', releasePointer);
    // Visibility change listener
    document.addEventListener('visibilitychange', () => {
      pausedByVisibility = document.hidden;
      updatePauseState();
    });

    window.addEventListener('resize', handleResize);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
