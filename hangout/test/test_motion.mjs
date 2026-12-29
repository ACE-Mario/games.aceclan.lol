// Quick checks for the Hangout's motion maths (no browser needed): how other players are replayed from their movement
// messages (addSnap / sampleSnaps in main.js), the camera's zoom spring, and the controller dead zone (pad.js).
// Run: node hangout/test/test_motion.mjs   (part of `python tools/test/run.py quick`)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const src = readFileSync(here + "../main.js", "utf8");
let failed = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failed++; };

// Pull the replay code and the spring out of main.js (it's a page script, so it can't be imported in Node).
const cut = (from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error("main.js changed: " + from); return src.slice(a, b); };
const helpers = `const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));const ease=(r,dt)=>1-Math.exp(-r*dt);
  const angleTo=(a,b)=>{let d=(b-a)%(Math.PI*2);if(d>Math.PI)d-=Math.PI*2;if(d<-Math.PI)d+=Math.PI*2;return d;};`;
const net = new Function(helpers + cut("const NET = {", "const netAt") + "; return { addSnap, sampleSnaps };")();
const { spring } = new Function(cut("function spring(", "\n}\n") + "\n}; return { spring };")();

// 1. Someone running round a 3 m circle at sprint speed, messages every 75 ms arriving up to 30 ms late, drawn at 60 fps:
// they should stay on the circle (the curve) at an even speed.
{
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const o = { cur: { x: 0, z: 0, y: 0, f: 0 }, moving: 1 }, out = {}, R = 3, w = 7.6 / R;
  const msgs = [];
  for (let t = 0; t < 6000; t += 75) msgs.push({ at: t + rnd() * 30, t, x: R * Math.cos(w * t / 1000), z: R * Math.sin(w * t / 1000) });
  msgs.sort((a, b) => a.at - b.at);
  let i = 0, prev = null; const off = [], spd = [];
  for (let now = 0; now < 6000; now += 1000 / 60) {
    while (i < msgs.length && msgs[i].at <= now) { const m = msgs[i++]; net.addSnap(o, m.t + 20, { x: m.x, z: m.z, y: 0, f: 0 }, false); }
    if (now < 1000 || !net.sampleSnaps(o, now, out)) continue;
    off.push(Math.abs(Math.hypot(out.x, out.z) - R));
    if (prev) spd.push(Math.hypot(out.x - prev.x, out.z - prev.z) * 60);
    prev = { ...out };
  }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length, m = mean(spd);
  const wobble = Math.sqrt(mean(spd.map(v => (v - m) ** 2))) / m;
  check(Math.max(...off) < 0.01, `circle runner stays on the circle (worst ${(Math.max(...off) * 100).toFixed(1)} cm off)`);
  check(wobble < 0.02, `circle runner's speed is even (wobble ${(wobble * 100).toFixed(1)}%)`);
}
// 2. A hard stop after a sharp turn shouldn't swing them far past where they stopped.
{
  const o = { cur: { x: 0, z: 0, y: 0, f: 0 }, moving: 1 }, out = {};
  const pos = t => t < 1 ? [7.6 * t, 0] : t < 2 ? [7.6, 7.6 * (t - 1)] : [7.6, 7.6];
  let last = -1, worst = 0;
  for (let now = 0; now < 4000; now += 1000 / 60) {
    const mt = Math.floor(now / 75) * 75;
    if (mt !== last) { last = mt; const [x, z] = pos(mt / 1000); net.addSnap(o, mt, { x, z, y: 0, f: 0 }, false); }
    if (net.sampleSnaps(o, now, out)) worst = Math.max(worst, out.x - 7.6, out.z - 7.6, -out.z);
  }
  check(worst < 0.05, `no big overshoot on a sharp turn and stop (${(worst * 100).toFixed(1)} cm)`);
}
// 3. The zoom spring lands in the same place at any frame rate, never overshoots, and settles.
{
  const at = fps => { const o = { d: 5 }; let lo = Infinity; for (let k = 0; k < fps * 0.3; k++) { spring(o, "d", 2, 12, 1 / fps); lo = Math.min(lo, o.d); } return [o.d, lo]; };
  const [a, loA] = at(30), [b, loB] = at(60), [c] = at(120);
  check(Math.abs(a - b) < 1e-6 && Math.abs(b - c) < 1e-6, `zoom spring is the same at 30/60/120 fps (${a.toFixed(3)})`);
  check(loA >= 2 - 1e-9 && loB >= 2 - 1e-9, "zoom spring never overshoots");
  const o = { d: 5 }; for (let k = 0; k < 60; k++) spring(o, "d", 2, 12, 1 / 60);
  check(Math.abs(o.d - 2) < 0.01, "zoom spring settles within a second");
}
// 4. Controller: resting drift reads as zero, a full push reads as 1.
{
  const pads = [{ connected: true, mapping: "standard", axes: [0.12, -0.1, 0, 0], buttons: [] }];
  Object.defineProperty(globalThis, "navigator", { value: { getGamepads: () => pads }, configurable: true });
  const { makePad } = await import(here + "../pad.js");
  const p = makePad().poll();
  check(p.mx === 0 && p.my === 0, "stick drift inside the dead zone is ignored");
  pads[0].axes = [1, 0, 0, 0];
  p.poll();
  check(Math.abs(p.mx - 1) < 1e-9 && p.run, "a full push walks at full speed and runs");
}
if (failed) { console.log(`${failed} failed`); process.exit(1); }
