'use strict';

function createSettingsPanel({ preferences, applySettings, replay, refreshStats }) {
  const storageKey = 'reynolds-boids-wallpaper.settings.v1';
  const events = new AbortController();
  const options = { signal: events.signal };
  const toggle = document.getElementById('toggle-settings');
  const drawer = document.getElementById('settings-drawer');
  const reset = document.getElementById('btn-reset');
  const stats = document.getElementById('stats-display');
  const seedDisplay = document.getElementById('current-seed');
  const warning = document.getElementById('storage-warning');
  const error = document.getElementById('startup-error');
  const keys = Object.keys(preferences);
  const inputs = Object.fromEntries(keys.map(key => [key, document.getElementById('prop-' + key)]));
  let unsaved = false;

  function restoreSettings() {
    let raw;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      warning.hidden = false;
    }
    let saved;
    try {
      saved = JSON.parse(raw || 'null');
    } catch {
      // Ignore malformed JSON without losing access to future saves.
    }
    applySettings(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {});
  }

  function saveSettings() {
    if (!unsaved) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(preferences));
      unsaved = false;
      warning.hidden = true;
    } catch {
      warning.hidden = false;
    }
  }

  function setDrawerVisible(show) {
    drawer.hidden = !show;
    toggle.hidden = show;
    toggle.setAttribute('aria-expanded', String(show));
    (show ? inputs.quality : toggle).focus();
    refreshStats();
  }

  function syncConditions() {
    const custom = preferences.quality === 'custom';
    inputs.fps.parentElement.hidden = inputs.renderScale.parentElement.hidden = !custom;
    inputs.trailHz.parentElement.hidden = !preferences.trails || !custom;
    inputs.trailDuration.parentElement.hidden = !preferences.trails;
    inputs.color.parentElement.hidden = preferences.randomColor;
    inputs.taskbarPosition.parentElement.hidden = inputs.taskbarMargin.parentElement.hidden = !preferences.avoidTaskbar;
    reset.textContent = preferences.seedmode === 'random' ? '换个开局' : '重播开局';
  }

  restoreSettings();
  for (const key of keys) {
    const input = inputs[key];
    const range = input.type === 'range';
    const color = input.type === 'color';
    const checkbox = input.type === 'checkbox';
    const live = range || color;
    const output = range ? document.getElementById('val-' + key) : null;
    const digits = range ? (input.step.split('.')[1]?.length ?? 0) : 0;

    if (color) {
      input.value = '#' + preferences.color.split(' ')
        .map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('');
    } else if (checkbox) {
      input.checked = preferences[key];
    } else {
      input.value = preferences[key];
      if (range) output.textContent = preferences[key].toFixed(digits);
    }

    input.addEventListener(live ? 'input' : 'change', () => {
      let value = input.value;
      if (checkbox) value = input.checked;
      else if (range) value = input.valueAsNumber;
      else if (color) {
        value = value.slice(1).match(/../g).map(hex => (parseInt(hex, 16) / 255).toFixed(3)).join(' ');
      }
      applySettings({ [key]: value });
      unsaved = true;
      if (range) output.textContent = preferences[key].toFixed(digits);
      if (!live) {
        syncConditions();
        if (key === 'seedmode') refreshStats();
        saveSettings();
      }
    }, options);
    if (live) input.addEventListener('change', saveSettings, options);
  }
  syncConditions();

  toggle.setAttribute('aria-controls', drawer.id);
  toggle.hidden = false;
  toggle.addEventListener('click', () => setDrawerVisible(true), options);
  document.getElementById('close-drawer').addEventListener('click', () => setDrawerVisible(false), options);
  reset.addEventListener('click', () => {
    replay();
    refreshStats();
  }, options);
  window.addEventListener('keydown', event => {
    if (event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === 'Escape' && !drawer.hidden) setDrawerVisible(false);
    if (event.key.toLowerCase() === 'h' && !event.target.isContentEditable &&
        !event.target.closest?.('input, select, textarea')) setDrawerVisible(drawer.hidden);
  }, options);
  window.addEventListener('pagehide', saveSettings, options);

  return {
    get open() { return !drawer.hidden; },
    showStats(text, seed) {
      stats.textContent = text;
      seedDisplay.textContent = seed;
    },
    enableReplay() { reset.disabled = false; },
    showError() { error.hidden = false; },
    dispose() {
      events.abort();
      toggle.hidden = drawer.hidden = true;
      toggle.disabled = reset.disabled = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
  };
}
