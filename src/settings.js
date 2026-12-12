'use strict';

// Keep manual preferences separate from the settings consumed by the simulation.
function createFlockSettings(inHostWE) {
  const presets = {
    eco: { fps: 30, renderScale: 0.75, trailHz: 15 },
    standard: { fps: 60, renderScale: 1, trailHz: 30 },
    fine: { fps: 60, renderScale: 1, trailHz: 60 }
  };
  const DEFAULTS = {
    quality: 'custom',
    seedmode: 'fixed',
    count: 1500,
    size: 6.58,
    speed: 87.0, // logical px/s, strictly aligned with native model.hpp
    speedError: 0.07,
    separation: 1.38,
    alignment: 1.0,
    cohesion: 0.65,
    edge: 0.175,
    trails: true,
    trailDuration: 0.28,
    color: '0.518 0.847 0.878',
     backdrop: 85,
     brightness: 1.12,
     contrast: 1.08,
    randomColor: false,
    avoidTaskbar: true,
    taskbarPosition: 'bottom',
    taskbarMargin: 48,
    marginLeft: 0,
    marginRight: 0,
    marginTop: 0,
    marginBottom: 0,
    renderScale: 1.0,
    fps: 60,
    trailHz: 30,
    showStats: false
  };
  const ranges = {
    count: [0, 3000, 1],
    size: [1, 16, 0.01],
    speed: [20, 240, 1],
    speedError: [0, 0.5, 0.01],
    separation: [0, 4, 0.01],
    alignment: [0, 4, 0.01],
    cohesion: [0, 4, 0.01],
    edge: [0, 0.35, 0.001],
    trailDuration: [0.1, 0.5, 0.01],
     backdrop: [0, 100, 1],
    brightness: [0.1, 2, 0.01],
    contrast: [0.5, 2, 0.01],
    taskbarMargin: [0, 200, 1],
    marginLeft: [0, 200, 1],
    marginRight: [0, 200, 1],
    marginTop: [0, 200, 1],
    marginBottom: [0, 200, 1],
    renderScale: [0.5, 1, 0.01],
    fps: [15, 120, 1],
    trailHz: [10, 60, 1]
  };
  const choices = {
    quality: [...Object.keys(presets), 'custom'],
    seedmode: ['fixed', 'random'],
    taskbarPosition: ['left', 'right', 'top', 'bottom']
  };
  const keys = Object.keys(DEFAULTS);
   const simulationKeys = keys.filter(key => !['fps', 'renderScale', 'showStats', 'quality', 'seedmode', 'backdrop'].includes(key));
  const preferences = { ...DEFAULTS };
  if (!inHostWE) preferences.quality = 'standard';
  let current = resolveSettings(preferences);

  function quantize(value, min, max, step) {
    const clamped = Math.max(min, Math.min(max, value));
    return Math.round(clamped / step) / (1 / step);
  }

  function merge(patch) {
    let changed = false;
    for (const key of keys) {
      let value = patch[key];
      if (typeof value !== typeof DEFAULTS[key]) continue;
      if (ranges[key]) {
        if (!Number.isFinite(value)) continue;
        value = quantize(value, ...ranges[key]);
      } else if (choices[key]) {
        if (!choices[key].includes(value)) continue;
      } else if (key === 'color') {
        const rgb = value.trim().split(/\s+/).map(Number);
        if (rgb.length !== 3 || !rgb.every(c => c >= 0 && c <= 1)) continue;
        value = rgb.join(' ');
      }
      if (preferences[key] === value) continue;
      preferences[key] = value;
      changed = true;
    }
    return changed;
  }

  function resolveSettings(preferences) {
    return { ...preferences, ...presets[preferences.quality], colorRgb: preferences.color.split(' ').map(Number) };
  }

  function apply(patch, takeover = false) {
    if (takeover) Object.assign(preferences, DEFAULTS);
    if (!merge(patch) && !takeover) return null;
    const previous = current;
    const next = resolveSettings(preferences);
    if (!takeover && keys.every(key => previous[key] === next[key])) return null;
    current = next;
    return {
       backdrop: next.backdrop !== previous.backdrop,
      resize: takeover || next.renderScale !== previous.renderScale,
      restart: takeover || next.seedmode !== previous.seedmode,
      configure: simulationKeys.some(key => previous[key] !== next[key]),
      stats: previous.showStats !== next.showStats
    };
  }

  function unpackHost(properties) {
    const patch = {};
    for (const key of keys) {
      const property = properties?.[key === 'alignment' ? 'flock_alignment' : key];
      if (property) patch[key] = property.value;
    }
    return patch;
  }

  return { preferences, get current() { return current; }, apply, unpackHost };
}
