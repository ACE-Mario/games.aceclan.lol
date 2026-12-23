// ACE Senseless settings: one store for every option, saved in localStorage, shared with the engine.
// Changing a value fires window "senseless-settings" (detail = all settings, plus .changed = the key) and keeps the
// current values at window.__slSettings, so the renderer (graphics), sounds (mix) and the signals can read them.

const KEY = "ace-senseless-settings";

/** Every action a key or a controller button can do. code = the key the game's code listens for (the remapper in
 *  input.js turns whatever the player bound into this code), keys = the default bindings, pad = controller button. */
export const ACTIONS = [
  { id: "forward", label: "Move forward", code: "KeyW", keys: ["KeyW", "ArrowUp"], group: "Move" },
  { id: "back", label: "Move back", code: "KeyS", keys: ["KeyS", "ArrowDown"], group: "Move" },
  { id: "left", label: "Step left", code: "KeyA", keys: ["KeyA"], group: "Move" },
  { id: "right", label: "Step right", code: "KeyD", keys: ["KeyD"], group: "Move" },
  { id: "turnLeft", label: "Turn left", code: "ArrowLeft", keys: ["ArrowLeft"], group: "Move" },
  { id: "turnRight", label: "Turn right", code: "ArrowRight", keys: ["ArrowRight"], group: "Move" },
  { id: "sneak", label: "Crouch / sneak", code: "ShiftLeft", keys: ["ShiftLeft", "KeyC"], pad: 1, group: "Move" },
  { id: "use", label: "Use", code: "KeyE", keys: ["KeyE"], pad: 0, group: "Do" },
  { id: "clap", label: "Clap", code: "Space", keys: ["Space"], pad: 2, group: "Do" },
  { id: "checkpoint", label: "Back to checkpoint", code: "KeyR", keys: ["KeyR"], pad: 8, group: "Do" },
  { id: "signals", label: "Hand signals (hold)", code: "KeyQ", keys: ["KeyQ"], pad: 3, group: "Talk" },
  { id: "ping", label: "Ping (hold: mark)", code: "KeyF", keys: ["KeyF"], pad: 4, group: "Talk" },
  { id: "tap", label: "Tap someone (hold: lead)", code: "KeyG", keys: ["KeyG"], pad: 5, group: "Talk" },
  { id: "mic", label: "Mute my mic", code: "KeyV", keys: ["KeyV"], pad: 6, group: "Talk" },
  { id: "help", label: "Show / hide controls", code: "KeyH", keys: ["KeyH"], group: "Other" },
];
export const ACTION = Object.fromEntries(ACTIONS.map(a => [a.id, a]));

export const DEFAULTS = {
  // controls
  sens: 1, invert: false, toggleSneak: false, padSens: 1, padInvert: false, rumble: true, deadzone: 0.16,
  // camera
  fov: 70, camDist: 3.4, headBob: true, bob: 0.6,
  // video
  graphics: "auto",
  // audio (volume = master)
  volume: 0.9, voice: 1, sfx: 1, ambience: 0.8, music: 0.45, ui: 0.7, narration: 1, narrationRate: 1.05,
  // accessibility
  uiScale: 1, textSize: 1, reduceMotion: false, reduceFlash: false, contrast: false, help: true, introCards: true,
  // key bindings: action id -> [code, code]; only the ones the player changed are stored
  binds: {},
};

function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { saved = {}; }
  const s = Object.assign({}, DEFAULTS, saved);
  s.binds = Object.assign({}, saved.binds || {});
  return s;
}

const listeners = new Set();
export const settings = load();

function publish(changed) {
  window.__slSettings = settings;
  applyCss();
  const detail = Object.assign({}, settings, { changed });
  for (const fn of listeners) try { fn(changed, settings); } catch (e) { console.warn("settings listener", e); }
  dispatchEvent(new CustomEvent("senseless-settings", { detail }));
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ } }

/** Set one value (or several: set({ a: 1, b: 2 })). */
export function set(k, v) {
  if (typeof k === "object") { Object.assign(settings, k); save(); publish(Object.keys(k).join(",")); return; }
  if (settings[k] === v) return;
  settings[k] = v;
  save();
  publish(k);
}
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function reset(keys) {
  const ks = keys || Object.keys(DEFAULTS);
  for (const k of ks) settings[k] = k === "binds" ? {} : DEFAULTS[k];
  save();
  publish(ks.join(","));
}

/** The keys bound to an action (the player's own, or the defaults). */
export function bindsOf(id) {
  const b = settings.binds[id];
  return Array.isArray(b) ? b.slice(0, 2) : ACTION[id].keys.slice(0, 2);
}
/** Bind slot (0 or 1) of an action to a key; the key is taken off any other action first. */
export function bind(id, slot, code) {
  const out = {};
  for (const a of ACTIONS) out[a.id] = bindsOf(a.id).slice();
  if (code) for (const a of ACTIONS) out[a.id] = out[a.id].map(c => (c === code ? null : c));
  out[id][slot] = code;
  const binds = {};
  for (const a of ACTIONS) {
    const v = out[a.id].filter((c, i) => c || i === 0);
    if (JSON.stringify(v) !== JSON.stringify(a.keys)) binds[a.id] = v;
  }
  set("binds", binds);
}
/** The first key of an action, for prompts ("E Use"). */
export const keyOf = id => bindsOf(id).find(Boolean) || "";

// UI scale, text size, contrast and motion are CSS variables / classes on <body>
function applyCss() {
  const b = document.body;
  if (!b) return;
  b.style.setProperty("--sl-ui", settings.uiScale);
  b.style.setProperty("--sl-text", settings.textSize);
  b.classList.toggle("sl-contrast", !!settings.contrast);
  b.classList.toggle("sl-calm", !!settings.reduceMotion);
  b.classList.toggle("sl-noflash", !!settings.reduceFlash);
}
window.__slSettings = settings;
if (document.body) applyCss(); else addEventListener("DOMContentLoaded", applyCss, { once: true });
