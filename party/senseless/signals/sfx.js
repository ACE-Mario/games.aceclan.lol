// ACE Senseless hand signals: the sounds and the feel of signals.
//
// Sounds are made in the browser (no files). The game-world ones (snap, stomp, nudge, lead) are added to the engine's
// SOUNDS table so they play through its 3D audio (and turn into a ripple for the deaf player, never a sound). The wheel's
// own clicks and spoken labels are for the blind player only, played locally.
// Feel: phone vibration (navigator.vibrate) and gamepad rumble (vibrationActuator), with the same pattern of beats.

/** Our extra world sounds, in the engine's format: (ctx, out, opts) => stop function or null. Warm and short. */
export const EXTRA_SOUNDS = {
  snap(ctx, out) {
    const t = ctx.currentTime;
    const n = noise(ctx, 0.06);
    const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 2600, Q: 1.4 });
    const g = env(ctx, t, 0.9, 0.002, 0.05);
    n.connect(bp).connect(g).connect(out); n.start(t);
    const o = new OscillatorNode(ctx, { type: "sine", frequency: 1800 });
    const g2 = env(ctx, t, 0.25, 0.001, 0.03);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.03);
    o.connect(g2).connect(out); o.start(t); o.stop(t + 0.06);
    return null;
  },
  stomp(ctx, out) {
    const t = ctx.currentTime;
    const o = new OscillatorNode(ctx, { type: "sine", frequency: 95 });
    o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = env(ctx, t, 1, 0.004, 0.22);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.3);
    const n = noise(ctx, 0.12);
    const lp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 500 });
    const g2 = env(ctx, t, 0.5, 0.002, 0.1);
    n.connect(lp).connect(g2).connect(out); n.start(t);
    return null;
  },
  nudge(ctx, out) {          // a soft cloth swish, a push on the shoulder
    const t = ctx.currentTime;
    const n = noise(ctx, 0.3);
    const bp = new BiquadFilterNode(ctx, { type: "bandpass", frequency: 700, Q: 0.8 });
    bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(1600, t + 0.22);
    const g = env(ctx, t, 0.55, 0.06, 0.2);
    n.connect(bp).connect(g).connect(out); n.start(t);
    return null;
  },
  lead(ctx, out) {           // a warm two-beat pulse, like a hand squeeze
    const t = ctx.currentTime;
    for (const [dt, f] of [[0, 220], [0.14, 196]]) {
      const o = new OscillatorNode(ctx, { type: "triangle", frequency: f });
      const g = env(ctx, t + dt, 0.22, 0.015, 0.12);
      o.connect(g).connect(out); o.start(t + dt); o.stop(t + dt + 0.2);
    }
    return null;
  },
};

function noise(ctx, dur) {
  const len = Math.ceil(ctx.sampleRate * dur), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  return new AudioBufferSourceNode(ctx, { buffer: b });
}
function env(ctx, t, peak, a, r) {
  const g = new GainNode(ctx, { gain: 0 });
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + r);
  return g;
}

// ---- local interface sounds (blind player only) ---------------------------------------------------------------------------
let ui = null;
function uiCtx() {
  if (!ui) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; ui = new AC(); }
  if (ui.state === "suspended") ui.resume().catch(() => {});
  return ui;
}
export function uiTick(kind = "hover", pan = 0) {
  const ctx = uiCtx(); if (!ctx) return;
  const t = ctx.currentTime;
  const f = { hover: 1320, open: 660, pick: 990, cancel: 330, sent: 1480 }[kind] || 880;
  const o = new OscillatorNode(ctx, { type: "sine", frequency: f });
  const g = env(ctx, t, kind === "hover" ? 0.05 : 0.1, 0.004, kind === "open" ? 0.12 : 0.06);
  const p = new StereoPannerNode(ctx, { pan: Math.max(-1, Math.min(1, pan)) });
  if (kind === "pick" || kind === "sent") o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.06);
  o.connect(g).connect(p).connect(ctx.destination); o.start(t); o.stop(t + 0.2);
}
/** Read a wheel label out (blind player only): the speech voice, short, replacing whatever it was saying. */
export function say(text) {
  try {
    const s = window.speechSynthesis; if (!s) return;
    s.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.25; u.volume = 0.8;
    s.speak(u);
  } catch (e) { /* no speech voice: the ticks still work */ }
}

// ---- feel -----------------------------------------------------------------------------------------------------------------
/** Play a pattern of felt beats: [{ at: seconds, ms, strong 0..1, weak 0..1 }]. Phones vibrate, gamepads rumble. */
export function feel(beats) {
  if (!beats.length) return;
  try {
    if (navigator.vibrate) {
      const pat = []; let now = 0;
      for (const b of beats) { const gap = Math.max(0, Math.round(b.at * 1000 - now)); pat.push(gap, b.ms); now = b.at * 1000 + b.ms; }
      if (pat[0] === 0) pat.shift(); else pat.unshift(0);
      navigator.vibrate(pat);
    }
  } catch (e) { /* not allowed until the page is touched once */ }
  const pads = (navigator.getGamepads ? [...navigator.getGamepads()] : []).filter(p => p && p.connected);
  for (const pad of pads) {
    const act = pad.vibrationActuator || (pad.hapticActuators && pad.hapticActuators[0]);
    if (!act) continue;
    for (const b of beats) {
      const run = () => {
        try {
          if (act.playEffect) act.playEffect("dual-rumble", { startDelay: 0, duration: b.ms, strongMagnitude: b.strong ?? 0.6, weakMagnitude: b.weak ?? 0.4 });
          else if (act.pulse) act.pulse(b.strong ?? 0.6, b.ms);
        } catch (e) { /* this pad can't rumble */ }
      };
      if (b.at <= 0) run(); else setTimeout(run, b.at * 1000);
    }
  }
}
/** The beat pattern for n taps (and a long one for "hold"). */
export function tapBeats(n, strong = 0.75) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ at: i * 0.2, ms: 70, strong, weak: strong * 0.6 });
  return out;
}
