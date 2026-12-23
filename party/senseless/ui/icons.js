// ACE Senseless: the role icons (an eye, an ear and a mouth, each struck through) and the controller button glyphs,
// drawn as inline SVG so they look the same everywhere (lobby, start gate, HUD, menus). No emoji.
export const ROLES = {
  blind: { id: "blind", name: "Blind", color: "#f5a524" },
  deaf: { id: "deaf", name: "Deaf", color: "#2bb3a3" },
  mute: { id: "mute", name: "Mute", color: "#8b7bff" },
};

const PATH = {
  // an open eye
  blind: `<path d="M2.5 12C5 7.6 8.2 5.5 12 5.5s7 2.1 9.5 6.5C19 16.4 15.8 18.5 12 18.5S5 16.4 2.5 12z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>`,
  // an ear, outer curl and inner fold
  deaf: `<path d="M7 9.5a5 5 0 0 1 10 0c0 2.4-1.2 3.6-2.4 4.6-1.1.9-1.4 1.5-1.6 2.9-.3 1.8-1.6 3-3.3 3-1.4 0-2.5-.8-2.9-2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.7 9.7a2.3 2.3 0 0 1 4.6 0c0 1.1-.6 1.7-1.3 2.2-.6.4-.9.9-.9 1.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  // lips
  mute: `<path d="M3 11.6c1.6-2.4 3.3-3.7 5-3.7 1.4 0 2.3.8 4 .8s2.6-.8 4-.8c1.7 0 3.4 1.3 5 3.7-2.2 3.4-5.2 5.2-9 5.2s-6.8-1.8-9-5.2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M3.6 11.7c2.6.9 5.4 1.3 8.4 1.3s5.8-.4 8.4-1.3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
  watch: `<path d="M2.5 12C5 7.6 8.2 5.5 12 5.5s7 2.1 9.5 6.5C19 16.4 15.8 18.5 12 18.5S5 16.4 2.5 12z" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>`,
};
// the strike: a thin bar with a cut-out gap either side, so the icon under it still reads
const STRIKE = `<path d="M4 20 20 4" style="stroke:var(--sl-cut,#0e0f13)" stroke-width="4.6" stroke-linecap="round"/><path d="M4 20 20 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`;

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
