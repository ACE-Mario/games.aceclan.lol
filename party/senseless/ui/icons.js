// ACE Senseless: the role icons (an eye, an ear and a mouth, each struck through) and the controller button glyphs,
// drawn as inline SVG so they look the same everywhere (lobby, start gate, HUD, menus). No emoji.
export const ROLES = {
  blind: { id: "blind", name: "Blind", color: "#f5a524" },
  deaf: { id: "deaf", name: "Deaf", color: "#2bb3a3" },
  mute: { id: "mute", name: "Mute", color: "#8b7bff" },
};

const PATH = {
  blind: `<path d="M3 12c2.6-4.4 5.6-6.6 9-6.6s6.4 2.2 9 6.6c-2.6 4.4-5.6 6.6-9 6.6S5.6 16.4 3 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.1" fill="currentColor"/>`,
  deaf: `<path d="M8 9.2a4.6 4.6 0 0 1 9.2 0c0 2.6-1.6 3.6-2.7 4.6-1 .9-1.2 1.6-1.4 2.8-.3 1.7-1.5 2.9-3.2 2.9a3 3 0 0 1-2.9-2.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M10.6 9.4a2 2 0 0 1 4 0c0 1-.6 1.5-1.2 1.9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  mute: `<path d="M4 11.5c2.2-2 4.8-3 8-3s5.8 1 8 3c-1.8 3.4-4.6 5-8 5s-6.2-1.6-8-5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M5 11.6h14" stroke="currentColor" stroke-width="1.5"/>`,
  watch: `<path d="M3 12c2.6-4.4 5.6-6.6 9-6.6s6.4 2.2 9 6.6c-2.6 4.4-5.6 6.6-9 6.6S5.6 16.4 3 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/>`,
};
const STRIKE = `<path d="M4.5 19.5 19.5 4.5" stroke="#0d0d10" stroke-width="5" stroke-linecap="round"/><path d="M4.5 19.5 19.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`;

/** The role's icon as an SVG string. */
export function roleIcon(role, size = 24) {
  const p = PATH[role] || PATH.watch;
  return `<svg class="sl-ico" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${p}${PATH[role] && role !== "watch" ? STRIKE : ""}</svg>`;
}

/** A round role badge: icon inside a ring in the role colour. */
export function roleBadge(role, size = 40) {
  const R = ROLES[role];
  return `<span class="sl-badge" style="--rc:${R ? R.color : "#8a8f98"};--bs:${size}px">${roleIcon(role || "watch", Math.round(size * 0.58))}</span>`;
}

// Controller glyphs (Xbox layout names, shape-only so they read on PlayStation pads too)
const PAD = {
  0: ["A", "#3fb950"], 1: ["B", "#e5534b"], 2: ["X", "#4493f8"], 3: ["Y", "#d4a72c"],
  4: ["LB"], 5: ["RB"], 6: ["LT"], 7: ["RT"], 8: ["View"], 9: ["Menu"], 10: ["L3"], 11: ["R3"],
  12: ["▲"], 13: ["▼"], 14: ["◀"], 15: ["▶"],
};
export function padGlyph(btn) {
  const g = PAD[btn];
  if (!g) return "";
  const round = btn <= 3;
  return `<span class="sl-pad-g${round ? " face" : ""}"${g[1] ? ` style="--pg:${g[1]}"` : ""}>${g[0]}</span>`;
}

const KEYNAME = { Space: "Space", ShiftLeft: "Shift", ShiftRight: "R Shift", ControlLeft: "Ctrl", ControlRight: "R Ctrl", AltLeft: "Alt", AltRight: "R Alt",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", Tab: "Tab", Enter: "Enter", Backspace: "Bksp",
  CapsLock: "Caps", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",",
  Period: ".", Slash: "/", Backslash: "\\", Mouse0: "Left click", Mouse2: "Right click", Mouse1: "Middle click", Mouse3: "Mouse 4", Mouse4: "Mouse 5" };
/** A KeyboardEvent.code as a short readable name. */
export function keyName(code) {
  if (!code) return "–";
  if (KEYNAME[code]) return KEYNAME[code];
  let m = /^Key([A-Z])$/.exec(code); if (m) return m[1];
  m = /^Digit(\d)$/.exec(code); if (m) return m[1];
  m = /^Numpad(.+)$/.exec(code); if (m) return "Num " + m[1];
  return code.replace(/(Left|Right)$/, "");
}
export const kbd = code => `<kbd>${keyName(code)}</kbd>`;
