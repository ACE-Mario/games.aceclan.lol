// ACE Senseless recorded sounds: one sound sheet (sprite.ogg + sprite.json, built by build.py from Kenney's CC0
// packs) cut into short clips, plus a few seamless machine loops. sounds.js plays them; everything here is shared by
// the whole page (the hand signals' sounds use it too).
//
//   await loadBank(ctx)                         // once, after the first click (decodes ~85 s of mono audio)
//   clip(ctx, out, "metal_heavy", { t, rate, gain, offset, dur, fadeOut })  -> AudioBufferSourceNode | null
//   loopBuf("engine_low") -> AudioBuffer | null
//
// Every clip group has variants; clip() picks one at random (never the same one twice in a row) and nudges its pitch
// a little so repeated sounds (footsteps, knocks) don't sound like a machine gun.

const V = "20261223s";
const BASE = new URL("./", import.meta.url).href;
const groups = new Map();      // name -> [AudioBuffer]
const last = new Map();        // name -> index of the variant played last
const loops = new Map();       // name -> AudioBuffer
let loading = null;

export const LOOP_NAMES = ["engine_low", "engine_circ", "computer", "computer2"];

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + " " + r.status);
  return r;
}

export function loadBank(ctx) {
  if (loading) return loading;
  loading = (async () => {
    const [meta, data] = await Promise.all([
      get(BASE + "sprite.json?v=" + V).then(r => r.json()),
      get(BASE + "sprite.ogg?v=" + V).then(r => r.arrayBuffer()),
    ]);
    const sheet = await ctx.decodeAudioData(data);
    const src = sheet.getChannelData(0), sr = sheet.sampleRate;
    for (const [name, parts] of Object.entries(meta.groups)) {
      const list = [];
      for (const [start, len] of parts) {
        const a = Math.floor(start * sr), n = Math.max(1, Math.floor(len * sr));
        const b = ctx.createBuffer(1, n, sr);
        b.getChannelData(0).set(src.subarray(a, Math.min(src.length, a + n)));
        list.push(b);
      }
      groups.set(name, list);
    }
    await Promise.all(LOOP_NAMES.map(async n => {
      try { loops.set(n, await ctx.decodeAudioData(await (await get(BASE + "loops/" + n + ".ogg?v=" + V)).arrayBuffer())); }
      catch (e) { console.warn("Senseless loop", n, e); }
    }));
    return true;
  })().catch(e => { console.warn("Senseless sound sheet", e); loading = null; return false; });
  return loading;
}

export const hasClip = name => groups.has(name);
export const loopBuf = name => loops.get(name) || null;

/** Pick a variant buffer of a group (random, not the last one). `which` forces one. */
export function pickBuf(name, which = null) {
  const list = groups.get(name);
  if (!list || !list.length) return null;
  if (which !== null) return list[which % list.length];
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === last.get(name)) i = (i + 1) % list.length;
  last.set(name, i);
  return list[i];
}

/**
 * Play one clip into `out`. Options: t (start time), rate (1), jitter (random pitch +-, default 0.04), gain (1),
 * offset/dur (play part of it), fadeOut (s, with dur), lp / hp (filter Hz), which (variant), reverse.
 * Returns the source (or null when the sheet isn't loaded, so callers can fall back to a made-up sound).
 */
export function clip(ctx, out, name, o = {}) {
  let buf = pickBuf(name, o.which ?? null);
  if (!buf) return null;
  if (o.reverse) buf = reversed(ctx, buf);
  const t = o.t ?? ctx.currentTime;
  const s = ctx.createBufferSource();
  s.buffer = buf;
  const j = o.jitter ?? 0.04;
  s.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * j);
  let node = s;
  if (o.lp) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = o.lp; f.Q.value = 0.5; node.connect(f); node = f; }
  if (o.hp) { const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = o.hp; f.Q.value = 0.5; node.connect(f); node = f; }
  const g = ctx.createGain();
  const vol = o.gain ?? 1;
  g.gain.value = vol;
  const rate = s.playbackRate.value;
  const offset = Math.min(o.offset || 0, Math.max(0, buf.duration - 0.02));
  const dur = o.dur ? Math.min(o.dur, (buf.duration - offset) / rate) : (buf.duration - offset) / rate;
  if (o.fadeIn) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + o.fadeIn); }
  if (o.dur || o.fadeOut) {
    const fo = Math.min(o.fadeOut ?? 0.06, dur);
    g.gain.setValueAtTime(vol, t + Math.max(o.fadeIn || 0, dur - fo));
    g.gain.linearRampToValueAtTime(0, t + dur);
  }
  node.connect(g).connect(out);
  s.start(t, offset, o.dur ? dur * rate + 0.01 : undefined);
  s.onended = () => { try { g.disconnect(); } catch { /* gone */ } };
  return s;
}

const revCache = new WeakMap();
function reversed(ctx, buf) {
  if (revCache.has(buf)) return revCache.get(buf);
  const b = ctx.createBuffer(1, buf.length, buf.sampleRate);
  const a = buf.getChannelData(0), d = b.getChannelData(0);
  for (let i = 0, n = a.length; i < n; i++) d[i] = a[n - 1 - i];
  revCache.set(buf, b);
  return b;
}
