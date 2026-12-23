// ACE Senseless hand signals: every signal a player can make, and the body pose for each moment of it.
//
// A gesture is { id, label, cat, icon, dur, pose(t, c) }. pose() gets the time since the signal started (seconds) and
// a context c = { aim: arm direction toward the target (torso space, for pointing), aimL, n: a number, look: head
// yaw/pitch toward the target } and returns the pose for applyPose() in pose.js:
//   R / L : { d: arm direction, p: palm side, fd/fp: finger direction / palm facing (wrist), f: finger curls, s: spread }
//           directions are [az, el] degrees for that arm (0 forward, +90 out to its own side, -90 across the body),
//           a named direction ("up", "down", "fwd", "back", "in", "out"), or an [x, y, z] torso-space vector.
//   head / torso : { pitch, yaw, roll } radians added on top.   legR : { lift } radians.   trace: [x, y] for trails.
// Timings are tuned so each signal reads in well under a second and finishes inside `dur`.
import { HANDS, COUNT } from "./pose.js?v=20261223s";

const S = Math.sin, PI = Math.PI;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
/** Go between two [az, el] directions (or numbers) as k goes 0..1. */
const mix = (a, b, k) => Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * k) : a + (b - a) * k;
/** A repeating 0..1..0 bounce, `hz` times a second, only after `from` seconds. */
const pump = (t, hz, from = 0.25) => t < from ? 0 : 0.5 - 0.5 * Math.cos((t - from) * hz * 2 * PI);
const rise = (t, at = 0.22) => ease(t / at);

// Up-facing hand in front of the chest ("show"): the base of most number/sign poses.
const SHOW = { d: [50, 30], p: "fwd", fd: [20, 88], fp: "fwd" };

function count(n) {
  // 1-5 on the right hand; 6-9 = an open left hand (five) plus the right hand
  const R = { ...SHOW, f: HANDS[COUNT[Math.min(5, n > 5 ? n - 5 : n)]], s: 0.5 };
  if (n === 5) R.f = HANDS.five;
  const L = n > 5 ? { ...SHOW, f: HANDS.five, s: 0.6 } : null;
  return (t) => {
    const k = pump(t, 1.3, 0.3) * 0.08;            // a little push forward so the count gets noticed
    const r = { ...R, d: [R.d[0], R.d[1] + 6 * k] };
    return { R: r, L, head: { pitch: 0.06 }, torso: { pitch: -k * 0.6 } };
  };
}

/** Air drawing: the index finger traces a shape in a frame in front of the chest. path(u) -> [x, y] in -1..1. */
function drawShape(path, dur = 1.6) {
  return (t) => {
    const u = clamp((t - 0.25) / dur);
    const [x, y] = path(u);
    const az = 10 - x * 26, el = 22 + y * 20;
    return { R: { d: [az, el], p: "down", fd: [az * 0.6, el + 12], fp: "fwd", f: HANDS.point }, trace: t > 0.25 && u < 1 ? [x, y] : null,
      head: { pitch: 0.1 - y * 0.08, yaw: x * 0.06 } };
  };
}
const SHAPES = {
  circle: (u) => [Math.cos(u * 2 * PI + PI / 2) * 0.9, Math.sin(u * 2 * PI + PI / 2) * 0.9],
  triangle: (u) => poly([[0, 1], [0.95, -0.75], [-0.95, -0.75]], u),
  square: (u) => poly([[-0.85, 0.85], [0.85, 0.85], [0.85, -0.85], [-0.85, -0.85]], u),
  star: (u) => poly([0, 1, 2, 3, 4].map(i => [Math.sin(i * 4 * PI / 5) * 0.95, Math.cos(i * 4 * PI / 5) * 0.95]), u),
  moon: (u) => { // a crescent: big outer arc then a smaller inner arc back
    if (u < 0.6) { const a = PI / 2 + (u / 0.6) * PI; return [Math.cos(a) * 0.9, Math.sin(a) * 0.9]; }
    const a = PI * 1.5 - ((u - 0.6) / 0.4) * PI; return [Math.cos(a) * 0.45 - 0.25, Math.sin(a) * 0.9];
  },
  wave: (u) => [-1 + u * 2, Math.sin(u * 4 * PI) * 0.55],
};
function poly(pts, u) {
  const n = pts.length, s = u * n, i = Math.min(n - 1, Math.floor(s)), k = s - i;
  const a = pts[i], b = pts[(i + 1) % n];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

/** Pointing: the arm follows the target (c.aim), the head looks the same way. */
function pointAt(t, c, hand = HANDS.point, extra = 0) {
  const k = pump(t, 1.2, 0.35) * extra;
  const d = c.aim || [0, 5];
  return { R: { d, p: "down", f: hand, s: 0 }, head: c.look || null, torso: { pitch: -0.06 - k * 0.05 } };
}

export const GESTURES = [
  // ---- Main --------------------------------------------------------------------------------------------------------
  { id: "point", label: "Look there", cat: "main", icon: "point", dur: 2.6, aim: true,
    pose: (t, c) => pointAt(t, c, HANDS.point, 1) },
  { id: "come", label: "Come here", cat: "main", icon: "come", dur: 2.2,
    pose: (t) => { const k = pump(t, 2.2, 0.2);
      return { R: { d: mix([18, 4], [12, 28], k), p: "up", fd: mix([6, 8], [-10, 55], k), fp: "up", f: mix(HANDS.flat, HANDS.claw, k) },
        torso: { pitch: -0.05 }, head: { pitch: -0.05 } }; } },
  { id: "stop", label: "Stop", cat: "main", icon: "stop", dur: 2,
    pose: (t) => { const k = t < 0.45 ? ease((t - 0.18) / 0.27) : 1 - (t - 0.45) * 0.02;
      return { R: { d: [6, 14 + 6 * k], p: "down", fd: "up", fp: "fwd", f: HANDS.flat, s: 0.2 }, torso: { pitch: -0.08 * k }, head: { pitch: 0.05 } }; } },
  { id: "wait", label: "Wait", cat: "main", icon: "wait", dur: 2.2,
    pose: (t) => { const k = pump(t, 1.4, 0.4);
      return { R: { d: [24, 40 + 6 * k], p: "fwd", fd: "up", fp: "fwd", f: HANDS.one }, head: { pitch: 0.12, roll: -0.08 } }; } },
  { id: "yes", label: "Yes", cat: "main", icon: "yes", dur: 1.9,
    pose: (t) => { const k = pump(t, 2.6, 0.2);
      return { R: { d: [14, 18], p: "in", fd: [0, 0], fp: "in", f: HANDS.thumb }, head: { pitch: 0.28 * k - 0.04 } }; } },
  { id: "no", label: "No", cat: "main", icon: "no", dur: 2,
    pose: (t) => { const k = t < 0.2 ? 0 : S((t - 0.2) * 2.6 * 2 * PI);
      return { R: { d: [8 + k * 16, 24], p: "down", fd: "up", fp: "fwd", f: HANDS.one }, head: { yaw: k * 0.42 } }; } },
  { id: "danger", label: "Danger!", cat: "main", icon: "danger", dur: 2.4, attention: true,
    pose: (t) => { const k = t < 0.2 ? 0 : S((t - 0.2) * 4.2 * 2 * PI);
      // both hands thrown up, palms out, shaking: "back off, it's dangerous"
      const R = { d: [42 + k * 6, 34], p: "fwd", fd: [26 + k * 10, 86], fp: "fwd", f: HANDS.open, s: 0.9 };
      const L = { d: [42 - k * 6, 34], p: "fwd", fd: [26 - k * 10, 86], fp: "fwd", f: HANDS.open, s: 0.9 };
      return { R, L, torso: { pitch: 0.1, roll: k * 0.03 }, head: { pitch: -0.06 } }; } },
  { id: "follow", label: "Follow me", cat: "main", icon: "follow", dur: 2.4,
    pose: (t) => { const k = pump(t, 1.3, 0.2);
      // overarm "this way": the arm swings from up by the head to straight ahead, again and again
      return { R: { d: mix([62, 78], [14, 10], k), p: "in", fd: mix([50, 88], [8, 10], k), fp: "in", f: HANDS.flat }, torso: { yaw: -0.12 * k }, head: { pitch: -0.05 } }; } },

  // ---- Where --------------------------------------------------------------------------------------------------------
  { id: "left", label: "My left", cat: "where", icon: "left", dur: 2.2,
    pose: (t) => { const k = pump(t, 1.6, 0.2);
      return { L: { d: mix([40, 10], [92, 12], k), p: "fwd", f: HANDS.flat }, head: { yaw: 0.35 } }; } },
  { id: "right", label: "My right", cat: "where", icon: "right", dur: 2.2,
    pose: (t) => { const k = pump(t, 1.6, 0.2);
      return { R: { d: mix([40, 10], [92, 12], k), p: "fwd", f: HANDS.flat }, head: { yaw: -0.35 } }; } },
  { id: "up", label: "Up", cat: "where", icon: "up", dur: 2,
    pose: (t) => { const k = pump(t, 1.8, 0.2);
      return { R: { d: [42, 70 + 8 * k], p: "in", fd: [30, 89], fp: "in", f: HANDS.point }, head: { pitch: -0.3 } }; } },
  { id: "down", label: "Down", cat: "where", icon: "down", dur: 2,
    pose: (t) => { const k = pump(t, 1.8, 0.2);
      return { R: { d: [16, -40 - 22 * k], p: "in", f: HANDS.point }, head: { pitch: 0.32 }, torso: { pitch: 0.12 } }; } },
  { id: "ahead", label: "Go ahead", cat: "where", icon: "ahead", dur: 2.1,
    pose: (t) => { const k = pump(t, 1.6, 0.2);
      return { R: { d: mix([22, 8], [2, 14], k), p: "in", fd: "fwd", fp: "in", f: HANDS.flat }, L: { d: mix([22, 8], [2, 14], k), p: "in", fd: "fwd", fp: "in", f: HANDS.flat } }; } },
  { id: "back", label: "Go back", cat: "where", icon: "back", dur: 2.1,
    pose: (t) => { const k = pump(t, 1.8, 0.2);
      const H = { d: [34, 2], p: "down", fd: mix([10, 85], [10, 35], k), fp: "fwd", f: HANDS.flat };
      return { R: H, L: H, torso: { pitch: -0.05 } }; } },
  { id: "here", label: "Right here", cat: "where", icon: "here", dur: 2,
    pose: (t) => { const k = pump(t, 2.2, 0.2);
      return { R: { d: [14, -58 - 10 * k], p: "in", f: HANDS.point }, head: { pitch: 0.4 }, torso: { pitch: 0.16 } }; } },
  { id: "together", label: "Together", cat: "where", icon: "together", dur: 2.2,
    pose: (t) => { const k = pump(t, 1.6, 0.25);
      return { R: { d: mix([60, 20], [-6, 20], k), p: "in", f: HANDS.flat }, L: { d: mix([60, 20], [-6, 20], k), p: "in", f: HANDS.flat } }; } },

  // ---- Shapes (code symbols, drawn in the air) ------------------------------------------------------------------------
  ...Object.entries(SHAPES).map(([id, path]) => ({ id: "s_" + id, sym: id, label: id[0].toUpperCase() + id.slice(1), cat: "shapes",
    icon: "s_" + id, dur: 2.3, trail: true, pose: drawShape(path) })),

  // ---- Numbers 1-9 --------------------------------------------------------------------------------------------------
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ id: "n" + n, label: String(n), cat: "numbers", icon: "n" + n, dur: 2.4, n, pose: count(n) })),

  // ---- Colours (code colours: tap a colour on your sleeve, the hand glows that colour) ------------------------------
  ...[["red", "#ff4d4d"], ["yellow", "#ffd43b"], ["green", "#51cf66"], ["blue", "#4dabf7"], ["white", "#f8f9fa"], ["purple", "#b197fc"]].map(([id, hex]) => ({
    id: "c_" + id, sym: id, color: hex, label: id[0].toUpperCase() + id.slice(1), cat: "colours", icon: "c_" + id, dur: 2.2, glow: hex,
    pose: (t) => ({ R: { ...SHOW, d: [10, 34 + pump(t, 1.4, 0.3) * 6], f: HANDS.open, s: 0.8 }, head: { pitch: 0.06 } }) })),

  // ---- Sounds (the mute player can't talk, but can knock, stomp and snap) -------------------------------------------
  { id: "knock", label: "Knock", cat: "sounds", icon: "knock", dur: 1.4, sound: "knock", beats: [0.3, 0.62],
    pose: (t) => { const k = beat(t, [0.3, 0.62]);
      return { R: { d: [38, 4 - k * 14], p: "in", fd: [20, 10 - k * 40], fp: "in", f: HANDS.fist }, torso: { pitch: k * 0.05 } }; } },
  { id: "knock3", label: "Knock x3", cat: "sounds", icon: "knock3", dur: 1.6, sound: "knock", beats: [0.3, 0.55, 0.8],
    pose: (t) => { const k = beat(t, [0.3, 0.55, 0.8]);
      return { R: { d: [38, 4 - k * 14], p: "in", fd: [20, 10 - k * 40], fp: "in", f: HANDS.fist }, torso: { pitch: k * 0.05 } }; } },
  { id: "stomp", label: "Stomp", cat: "sounds", icon: "stomp", dur: 1.3, sound: "stomp", beats: [0.5],
    pose: (t) => { const lift = t < 0.4 ? ease(t / 0.4) * 0.9 : t < 0.5 ? 0.9 * (1 - (t - 0.4) / 0.1) : 0;
      return { legR: { lift }, R: { d: [40, -20], p: "in", f: HANDS.fist }, L: { d: [40, -20], p: "in", f: HANDS.fist }, torso: { pitch: t > 0.5 && t < 0.7 ? 0.08 : 0 } }; } },
  { id: "snap", label: "Snap", cat: "sounds", icon: "snap", dur: 1.3, sound: "snap", beats: [0.45, 0.85],
    pose: (t) => { const k = beat(t, [0.45, 0.85]);
      return { R: { d: [50, 50], p: "fwd", fd: "up", fp: "fwd", f: k > 0.5 ? HANDS.snap : [0.1, 0.2, 0.15, 1, 1] }, head: { yaw: -0.15 } }; } },
  { id: "clapx", label: "Clap", cat: "sounds", icon: "clap", dur: 1.6, sound: "clap", beats: [0.35, 0.7, 1.05],
    pose: (t) => { const k = beat(t, [0.35, 0.7, 1.05], 0.18);
      const R = { d: mix([22, 14], [-2, 16], k), p: "in", f: HANDS.flat }, L = { d: mix([22, 14], [-2, 16], k), p: "in", f: HANDS.flat };
      return { R, L }; } },

  // ---- Me -----------------------------------------------------------------------------------------------------------
  { id: "help", label: "Help!", cat: "me", icon: "help", dur: 2.6, attention: true,
    pose: (t) => { const k = t < 0.2 ? 0 : S((t - 0.2) * 2.4 * 2 * PI);
      return { R: { d: [40 + k * 20, 70], p: "fwd", f: HANDS.open, s: 0.6 }, L: { d: [40 - k * 20, 70], p: "fwd", f: HANDS.open, s: 0.6 }, head: { pitch: -0.15 } }; } },
  { id: "hey", label: "Hey! (wave)", cat: "me", icon: "hey", dur: 2, attention: true,
    pose: (t) => { const k = t < 0.15 ? 0 : S((t - 0.15) * 2.8 * 2 * PI);
      return { R: { d: [55, 70], p: "fwd", fd: [40 + k * 30, 80], fp: "fwd", f: HANDS.open, s: 0.5 } }; } },
  { id: "thanks", label: "Thanks", cat: "me", icon: "thanks", dur: 1.8,
    pose: (t) => ({ R: { d: [-30, 8], p: "back", f: HANDS.flat }, torso: { pitch: 0.22 * ease((t - 0.2) / 0.4) }, head: { pitch: 0.18 } }) },
  { id: "unsure", label: "Not sure", cat: "me", icon: "unsure", dur: 1.8,
    pose: (t) => { const k = rise(t, 0.35);
      return { R: { d: [55, -5], p: "up", f: HANDS.open, s: 0.3 }, L: { d: [55, -5], p: "up", f: HANDS.open, s: 0.3 }, head: { roll: 0.16 * k }, lift: 0.05 * k }; } },
  { id: "ready", label: "Ready", cat: "me", icon: "ready", dur: 1.8,
    pose: (t) => { const H = { d: [48, 8], p: "in", fd: [30, 20], fp: "in", f: HANDS.thumb };
      return { R: H, L: H, head: { pitch: 0.15 * pump(t, 2, 0.2) } }; } },
  { id: "wrong", label: "Oops", cat: "me", icon: "wrong", dur: 1.8,
    pose: (t) => ({ R: { d: [-10, 50], p: "back", fd: [-20, 70], fp: "back", f: HANDS.flat }, head: { pitch: 0.2, roll: 0.1 * S(t * 6) } }) },
];

/** 0..1..0 spike around each beat time (the moment a knock/clap lands = 1). */
function beat(t, beats, w = 0.14) {
  let k = 0;
  for (const b of beats) {
    const x = (t - (b - w)) / w;               // wind up over w, land at b, recover over w
    if (x >= 0 && x <= 2) k = Math.max(k, x < 1 ? ease(x) : 1 - ease(x - 1));
  }
  return k;
}

export const BY_ID = Object.fromEntries(GESTURES.map(g => [g.id, g]));

export const CATS = [
  { id: "main", label: "Signals" },
  { id: "where", label: "Where" },
  { id: "numbers", label: "Numbers" },
  { id: "shapes", label: "Shapes" },
  { id: "colours", label: "Colours" },
  { id: "sounds", label: "Sounds" },
  { id: "me", label: "Me" },
];

/** Who can perceive a gesture, for the "who gets this" hints on the wheel: sounds are heard AND seen being made. */
export function senses(g) {
  return g.sound ? { see: true, hear: true } : { see: true, hear: false };
}

/** The envelope: how much of the pose shows at time t (eases in, holds, eases out at the end). */
export function weight(g, t) {
  const out = g.dur;
  return ease(t / 0.2) * (1 - ease((t - (out - 0.32)) / 0.32));
}
