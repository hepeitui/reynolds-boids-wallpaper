'use strict';

function createSimulation(wasm, seed) {
  if (!wasm._boids_init(seed)) throw new Error('boids_init failed');

  // Four int32 counts, one aligned uint64 count, and one float32 timing.
  const pActive = wasm._malloc(28);
  if (!pActive) throw new Error('Boids stats allocation failed');
  const pEntering = pActive + 4;
  const pLeaving = pActive + 8;
  const pDying = pActive + 12;
  const pCandidates = pActive + 16;
  const pSimulationMs = pActive + 24;

  function configure(s, width, height) {
    const boundLeft = Math.max(0, Math.min(width, s.marginLeft));
    const boundRight = Math.max(boundLeft, Math.min(width, width - s.marginRight));
    const boundTop = Math.max(0, Math.min(height, s.marginTop));
    const boundBottom = Math.max(boundTop, Math.min(height, height - s.marginBottom));

    let exLeft = 0, exTop = 0, exRight = 0, exBottom = 0;
    if (s.avoidTaskbar) {
      const margin = s.taskbarMargin;
      if (s.taskbarPosition === 'bottom') {
        exRight = width;
        exTop = Math.max(0, height - margin);
        exBottom = height;
      } else if (s.taskbarPosition === 'top') {
        exRight = width;
        exBottom = Math.min(height, margin);
      } else if (s.taskbarPosition === 'left') {
        exRight = Math.min(width, margin);
        exBottom = height;
      } else if (s.taskbarPosition === 'right') {
        exLeft = Math.max(0, width - margin);
        exRight = width;
        exBottom = height;
      }
    }

    wasm._boids_configure(
      s.count, s.size, s.speed, s.speedError,
      s.separation, s.alignment, s.cohesion, s.edge,
      s.trails ? 1 : 0, s.trailDuration,
      s.colorRgb[0], s.colorRgb[1], s.colorRgb[2],
      s.brightness, s.contrast,
      s.randomColor ? 1 : 0, s.avoidTaskbar ? 1 : 0,
      s.marginLeft, s.marginRight, s.marginTop, s.marginBottom,
      s.renderScale, s.fps, s.trailHz,
      boundLeft, boundTop, boundRight, boundBottom,
      s.avoidTaskbar ? 1 : 0, exLeft, exTop, exRight, exBottom
    );
  }

  function readStats(stats) {
    wasm._boids_get_stats(pActive, pEntering, pLeaving, pDying, pCandidates, pSimulationMs);
    const heap = wasm.HEAP32;
    stats.active = heap[pActive >>> 2];
    stats.entering = heap[pEntering >>> 2];
    stats.leaving = heap[pLeaving >>> 2];
    stats.dying = heap[pDying >>> 2];
    const low = heap[pCandidates >>> 2] >>> 0;
    const high = heap[(pCandidates >>> 2) + 1] >>> 0;
    stats.candidates = low + high * 0x100000000;
    stats.simulationMs = wasm.HEAPF32[pSimulationMs >>> 2];
    stats.simTime = wasm._boids_get_time();
  }

  function step(dt, pointer) {
    wasm._boids_step(dt, pointer.x, pointer.y, pointer.active, pointer.pendingClick, 0);
    pointer.pendingClick = 0;
  }

  function reset(seed) {
    wasm._boids_reset(seed);
  }

  return { configure, readStats, step, reset };
}
