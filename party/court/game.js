// ACE Kangaroo Court, the 3D trial: the courtroom (room.js) with everyone in it as a block character (people.js), a
// TV-style camera director that cuts to whoever has the floor, and the screen on top: the case, the clock, your role
// and its controls (evidence hand, Objection!, the judge's gavel, rulings and verdict, the jury vote), typed lines as
// speech bubbles, the court record, and the big moments (Exhibit A, OBJECTION!, SUSTAINED, GUILTY).
// Rules are on the server (server/games/court.py); this page only shows what the server says and sends actions.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { EffectComposer, RenderPass, UnrealBloomPass, OutputPass } from "../../shared/vendor/three-extras.min.js";
import { buildCourt, SPOTS, JURY_SEATS, WITNESS_SEATS, GALLERY_SEATS, DAIS } from "./room.js?v=20261223b";
import { guardMaterials } from "./bake.js?v=20261223b";
import { CourtPerson, SEAT_COLOURS, SKINS, PANTS } from "./people.js?v=20261223a";
import { cardHtml, drawBoard, iconSvg } from "./cards.js?v=20261223a";
import { makeSounds } from "./sounds.js?v=20261223a";
import { Voice } from "../senseless/voice.js?v=20261224a";

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hashOf = s => [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
const ROLE_NAME = { judge: "Judge", prosecution: "Prosecution", defence: "Defence", witness: "Witness", jury: "Jury" };
const PART = { opening: "Opening statement", turn: "Evidence", closing: "Closing statement", objection: "Objection!" };
const PHASE = { intro: "All rise", prep: "Prep time", opening: "Opening statements", turn: "Evidence", closing: "Closing statements",
  objection: "Objection!", deliberate: "The jury is out", verdict: "The verdict", ruling: "The verdict", done: "Court adjourned" };
const MOBILE = matchMedia("(pointer: coarse)").matches;
const WRITE_ICONS = ["sticky-note", "camera", "file-text", "receipt", "smartphone", "fingerprint", "footprints", "video", "mail", "pizza", "dog", "cat", "bird", "car", "key", "trophy", "skull", "ghost", "heart", "bomb", "music", "shopping-bag", "map", "clock"];

export function mount({ root, api }) {
  const socket = api.socket;
  let st = api.state || {};
  let alive = true;
  root.innerHTML = `<canvas class="kc-canvas"></canvas>
    <div class="kc-hud">
      <div class="kc-top">
        <button type="button" class="kc-chip kc-casebtn" title="Case file (F)">${iconSvg("file-text", 18)}<span>Case file</span></button>
        <div class="kc-phase"><span class="kc-ph-main"></span><span class="kc-ph-sub"></span><i class="kc-ph-bar"><b></b></i></div>
        <div class="kc-topr">
          <button type="button" class="kc-chip kc-voicebtn" title="Court voice (V mutes)">${iconSvg("mic", 18)}<span>Voice</span></button>
          <button type="button" class="kc-chip kc-cambtn" title="Camera (C)">${iconSvg("video", 18)}<span>Auto camera</span></button>
        </div>
      </div>
      <div class="kc-feed" aria-live="polite"></div>
      <div class="kc-side"></div>
      <div class="kc-bottom"></div>
      <form class="kc-say" autocomplete="off"><input maxlength="140" placeholder="Say something… (Enter)" aria-label="Say something"><button type="submit" class="kc-chip">Say</button></form>
      <div class="kc-moment"></div>
      <div class="kc-modal" hidden></div>
      <div class="kc-drawer" hidden></div>
      <div class="kc-gate"></div>
    </div>`;
  const q = s => root.querySelector(s);
  const canvas = q(".kc-canvas");
  const hud = { top: q(".kc-top"), main: q(".kc-ph-main"), sub: q(".kc-ph-sub"), bar: q(".kc-ph-bar b"), feed: q(".kc-feed"), side: q(".kc-side"),
    bottom: q(".kc-bottom"), say: q(".kc-say"), sayIn: q(".kc-say input"), moment: q(".kc-moment"), modal: q(".kc-modal"), drawer: q(".kc-drawer"),
    gate: q(".kc-gate"), voice: q(".kc-voicebtn"), cam: q(".kc-cambtn"), casebtn: q(".kc-casebtn") };

  // ---- Renderer ------------------------------------------------------------------------------------------------------
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: "high-performance" });
  } catch (e) {
    root.innerHTML = `<div class="kc-nogl"><h2>Kangaroo Court needs 3D graphics</h2><p>Your browser couldn't start WebGL. Try another browser, or turn on hardware acceleration.</p></div>`;
    return { update() {}, unmount() {} };
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const gfx = { scale: 1, slow: 0, fast: 0, bloom: !MOBILE };
  const dprMax = () => Math.min(1.25, devicePixelRatio || 1);
  renderer.setPixelRatio(dprMax());
  let glLost = false;
  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault(); glLost = true;
    const m = document.createElement("div");
    m.className = "kc-nogl";
    m.innerHTML = "<h2>Graphics stopped</h2><p>Your browser reset its 3D graphics (lots of 3D tabs open, or a busy graphics card). Reload to get back in: your seat is kept.</p><button class=\"btn primary\" type=\"button\">Reload</button>";
    m.querySelector("button").addEventListener("click", () => location.reload());
    root.appendChild(m);
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#120c08");
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 80);
  scene.add(new THREE.HemisphereLight("#ffe6c8", "#3a2616", 1.1));
  const key = new THREE.DirectionalLight("#ffe9cc", 1.5); key.position.set(3, 8, 6); scene.add(key);
  const rim = new THREE.DirectionalLight("#bcd2ff", 0.5); rim.position.set(-6, 5, -8); scene.add(rim);
  let composer = null;
  try {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.5, 0.92));
    composer.addPass(new OutputPass());
  } catch (e) { composer = null; }
  function resize() {
    const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(root); resize();

  const court = buildCourt(window.COURT_ICONS);
  scene.add(court.group);
  guardMaterials(court.group);
  let boardKey = "", board2Key = "";
  function boards() {
    const s = st, ex = (s.exhibits || [])[(s.exhibits || []).length - 1];
    const k1 = ex ? JSON.stringify([ex.letter, ex.title, ex.struck]) : "none:" + (s.case && s.case.id);
    if (k1 !== boardKey) {
      boardKey = k1;
      const draw = () => court.screen.redraw((g, w, h) => drawBoard(g, w, h, ex ? { kind: "exhibit", card: ex, letter: ex.letter, struck: ex.struck } :
        { kind: "case", top: "EXHIBITS", title: "No evidence yet", sub: "The lawyers' exhibits go up here." }, draw));
      draw();
    }
    const c = s.case;
    const k2 = c ? c.id : "";
    if (k2 !== board2Key && c) {
      board2Key = k2;
      court.screen2.redraw((g, w, h) => drawBoard(g, w, h, { kind: "case", top: "THE PEOPLE vs", title: c.defendant.name, sub: "Charged with " + lower(c.charge) }));
    }
  }

  // ---- Sound and voice ------------------------------------------------------------------------------------------------
  const sounds = makeSounds();
  let voice = null, started = false;
  const play = n => { if (started) sounds.play(n); };

  // ---- People ---------------------------------------------------------------------------------------------------------
  const people = new Map();         // key -> { av, spot, path, key, pid, speakUntil }
  const crowd = [];
  function person(keyId, look, name) {
    let o = people.get(keyId);
    const lk = JSON.stringify(look);
    if (!o) {
      const av = new CourtPerson(look, name);
      av.tag.scale.multiplyScalar(0.7);
      av.tag.material.color.setScalar(0.85);
      scene.add(av.group);
      guardMaterials(av.group);
      o = { av, look: lk, spot: null, path: [], pos: null, rot: 0, seen: 0, name };
      people.set(keyId, o);
    }
    if (o.look !== lk) { o.look = lk; o.av.dress(look); guardMaterials(o.av.group); }
    if (o.name !== name) { o.name = name; o.av.setName(name); }
    o.seen = genN;
    return o;
  }
  let genN = 0;
  const lookFor = (seat, id, role) => {
    const h = hashOf(id || seat);
    const base = { skin: SKINS[h % SKINS.length], pants: PANTS[(h >> 3) % PANTS.length], body: SEAT_COLOURS[seat % SEAT_COLOURS.length] };
    if (role === "judge") return { ...base, outfit: "judge" };
    if (role === "prosecution" || role === "defence") return { ...base, outfit: role, accent: base.body };
    return base;
  };
  const NPC_NAMES = 12;
  function exits(spot) {
    const [x, y, z] = spot.p;
    if (spot === SPOTS.prosecution) return [[-1.3, 0, -0.5]];
    if (spot === SPOTS.defence) return [[1.3, 0, -0.5]];
    if (spot === SPOTS.lectern) return [[0, 0, -2.4]];
    if (spot === SPOTS.witnessStand) return [[-3.35, 0, -5.35]];
    if (x < -6.6) return [[-6.85, 0, z], [-6.85, 0, -0.45], [-5.9, 0, -0.45]];
    if (x > 6.6) return [[6.85, 0, z], [6.85, 0, -0.45], [5.9, 0, -0.45]];
    if (z > 2) return [[x, 0, z - 0.25], [x > 0 ? 0.6 : -0.6, 0, z - 0.3], [0, 0, 1.9]];
    return [[x, y, z]];
  }
  function routeTo(o, spot, instant) {
    if (o.spot === spot) return;
    const from = o.spot;
    o.spot = spot;
    if (instant || !from || !o.pos) {
      o.pos = [...spot.p]; o.rot = spot.rot; o.path = [];
      o.av.seated = !!spot.seat; o.av.seatH = spot.seat || 0.46;
      return;
    }
    o.av.seated = false;
    o.path = [...exits(from), ...exits(spot).reverse(), spot.p].map(p => [...p]);
  }
  function stepPeople(dt) {
    for (const o of people.values()) {
      let moving = 0;
      if (o.path.length) {
        const t = o.path[0];
        const dx = t[0] - o.pos[0], dz = t[2] - o.pos[2], d = Math.hypot(dx, dz);
        const sp = 1.7 * dt;
        if (d <= sp) {
          o.pos = [t[0], t[1], t[2]];
          o.path.shift();
          if (!o.path.length) { o.av.seated = !!o.spot.seat; o.av.seatH = o.spot.seat || 0.46; }
        } else {
          o.pos[0] += dx / d * sp; o.pos[2] += dz / d * sp;
          o.pos[1] += (t[1] - o.pos[1]) * Math.min(1, dt * 6);
          const want = Math.atan2(dx, dz);
          let dr = want - o.rot; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
          o.rot += dr * Math.min(1, dt * 10);
          moving = 1;
          o.stepT = (o.stepT || 0) - dt;
          if (o.stepT <= 0) { o.stepT = 0.42; if (distToCam(o.pos) < 9) play("step"); }
        }
      } else if (o.spot) {
        let dr = (o.face ?? o.spot.rot) - o.rot; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
        o.rot += dr * Math.min(1, dt * 5);
      }
      o.av.group.position.set(o.pos[0], o.pos[1], o.pos[2]);
      o.av.group.rotation.y = o.rot;
      const vl = o.pid && voice ? (o.pid === st.you ? voice.level : voice.levelOf(o.pid)) : 0;
      const typed = o.speakUntil && performance.now() < o.speakUntil ? 0.55 + 0.25 * Math.sin(performance.now() / 90) : 0;
      o.av.speaking = Math.max(vl, typed);
      o.av.update(dt, moving);
      // name tags and speech bubbles are for the wide shots: in a close-up they'd fill the screen
      const near = distToCam(o.pos);
      o.av.tag.visible = !!o.name && near > 5 && (cam.mode === "free" || TAG_SHOTS.has(cam.kind));
      if (o.av.bubble) o.av.bubble.visible = near > 4.2;
    }
  }
  const TAG_SHOTS = new Set(["wide", "wideLow", "gallery", "lecternWide"]);
  const distToCam = p => Math.hypot(p[0] - camera.position.x, p[2] - camera.position.z);

  /** Put everyone where the state says. */
  let castCase = null;
  function cast() {
    const s = st;
    if (!s.roles || !s.case) return;
    genN++;
    const newCase = castCase !== s.ci;
    castCase = s.ci;
    const floor = s.floor, phase = s.phase;
    let wi = 0, ji = 0;
    const onFloor = ["opening", "turn", "closing", "objection"].includes(phase);
    (s.seats || []).forEach((seat, i) => {
      const role = s.roles[i];
      const o = person("seat:" + i, lookFor(i, seat.id, role), seat.name + (seat.bot ? " (bot)" : ""));
      o.pid = seat.id; o.seat = i;
      let spot;
      if (role === "judge") spot = SPOTS.judge;
      else if (role === "prosecution" || role === "defence") spot = onFloor && floor === i ? SPOTS.lectern : SPOTS[role];
      else if (role === "witness") { spot = s.stand === i ? SPOTS.witnessStand : WITNESS_SEATS[wi % WITNESS_SEATS.length]; wi++; }
      else { spot = JURY_SEATS[ji % JURY_SEATS.length]; ji++; }
      routeTo(o, spot, newCase);
    });
    // the defendant, the bailiff and the stenographer
    const d = s.case.defendant;
    const def = person("defendant", { body: d.look.body || "#777", pants: d.look.pants, skin: d.look.skin, hat: d.look.hat }, d.name);
    routeTo(def, SPOTS.defendant, true);
    if (def.caseId !== s.case.id) { def.caseId = s.case.id; def.av.setFace("worried", 6); }
    routeTo(person("bailiff", { outfit: "bailiff", skin: SKINS[3] }, ""), SPOTS.bailiff, true);
    const steno = person("steno", { outfit: "steno", skin: SKINS[4] }, "");
    routeTo(steno, SPOTS.steno, true);
    steno.av.typing = true;
    // jurors made up to a full-looking box, then the gallery: people watching, then a made-up crowd
    for (let k = ji; k < 6; k++) routeTo(person("npcjury:" + k, lookFor(k + 20, "j" + k), ""), JURY_SEATS[k], true);
    const watchers = (s.players || []).filter(p => !(s.seats || []).some(x => x.id === p.id));
    const order = GALLERY_SEATS.map((g, i) => [g, i]).sort((a, b) => (a[0].p[2] - b[0].p[2]) * 10 + Math.abs(a[0].p[0]) - Math.abs(b[0].p[0]));
    let gi = 0;
    for (const w of watchers) {
      if (gi >= order.length) break;
      const o = person("watch:" + w.id, lookFor(hashOf(w.id) % 10, w.id), w.name);
      o.pid = w.id;
      routeTo(o, order[gi++][0], !o.spot);
    }
    const crowdSeats = order.slice(gi).filter((_, i) => i % 3 === 1).slice(0, NPC_NAMES);
    crowdSeats.forEach(([g], k) => routeTo(person("crowd:" + k, lookFor(k + 40, "c" + k), ""), g, true));
    for (const [k, o] of people) if (o.seen !== genN) { scene.remove(o.av.group); o.av.dispose && o.av.dispose(); people.delete(k); }
    // who looks where: the court faces the floor; the floor faces the judge; the judge faces the floor or the stand
    const focus = onFloor && floor != null ? people.get("seat:" + floor) : null;
    for (const o of people.values()) {
      o.face = null;
      if (!focus || o === focus || !o.spot || o.path.length) continue;
      if (o.spot === SPOTS.judge || o.spot === SPOTS.witnessStand || JURY_SEATS.includes(o.spot) || WITNESS_SEATS.includes(o.spot)) {
        o.face = Math.atan2(focus.pos[0] - o.pos[0], focus.pos[2] - o.pos[2]);
        if (o.spot === SPOTS.judge) o.face = Math.max(-0.6, Math.min(0.6, o.face));
      }
    }
  }
  const seatPerson = i => (i == null ? null : people.get("seat:" + i));

  // ---- Camera director ----------------------------------------------------------------------------------------------
  const cam = { mode: "auto", shot: null, until: 0, from: null, t: 0, orbit: { yaw: 0.0, pitch: 0.32, dist: 13, target: new THREE.Vector3(0, 1.2, -3.5) } };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function shotAt(kind, who) {
    const p = who && who.pos ? who.pos : null;
    switch (kind) {
      case "wide": return { pos: V(0, 4.4, 9.4), look: V(0, 1.4, -5), fov: 55, drift: 0.5 };
      case "wideLow": return { pos: V(-5.5, 2.2, 6.5), look: V(1, 1.3, -5), fov: 50, drift: 0.6 };
      case "judge": return { pos: V(0, 2.55, -3.7), look: V(0, 2.35, -8.2), fov: 42, drift: 0.2 };
      case "judgeLow": return { pos: V(0.6, 1.5, -5.2), look: V(0, 2.5, -8.2), fov: 45, drift: 0.15 };
      case "lectern": return { pos: V(0.85, 1.95, -5.45), look: V(0, 1.5, -2.8), fov: 42, drift: 0.12 };
      case "lecternWide": return { pos: V(-3.2, 2.6, -5.0), look: V(0.4, 1.3, -2.6), fov: 50, drift: 0.2 };
      case "witness": return { pos: V(0.8, 2.2, -4.2), look: V(-4.3, 1.45, -6.3), fov: 34, drift: 0.1 };
      case "jury": return { pos: V(3.2, 2.0, -2.9), look: V(7.6, 1.2, -3.6), fov: 46, drift: 0.2 };
      case "board": return { pos: V(3.2, 2.5, -6.1), look: V(5.6, 2.8, -9.7), fov: 42, drift: 0.05 };
      case "gallery": return { pos: V(-2.2, 2.7, -5.2), look: V(1.2, 0.9, 5), fov: 52, drift: 0.2 };
      case "person": {
        if (!p) return shotAt("wide");
        // someone still walking: frame them where they're going (the shot holds a few seconds, they'll get there)
        const going = who.path.length && who.spot;
        const [x, y, z] = going ? who.path[who.path.length - 1] : p;
        const r = who.spot ? (going ? who.spot.rot : who.face ?? who.spot.rot) : who.rot;
        const fx = Math.sin(r), fz = Math.cos(r);
        const head = y + ((going ? !!who.spot.seat : who.av.seated) ? 1.2 : 1.55);
        const look = V(x, head - 0.12, z);
        // people on the side benches sit in rows: shoot them from further off with a longer lens, over the row in front
        const bench = JURY_SEATS.includes(who.spot) || WITNESS_SEATS.includes(who.spot);
        const tries = bench ? [[4.2, 0.5, 0.55], [4.2, -0.6, 0.8], [5.2, 0.9, 1.1]] :
          [[2.3, 0.5, 0.3], [2.3, -0.7, 0.3], [2.6, 1.2, 0.55], [2.6, -1.3, 0.55], [3.2, 0.2, 0.95]];
        // the first angle with a good gap round the sight line, else the roomiest one that's still clear
        let best = null, bestGap = 0.4;
        for (const [d, side, up] of tries) {
          const pos = V(x + fx * d + fz * side, head + up, z + fz * d - fx * side);
          const gap = viewGap(pos, look, who);
          if (gap >= 0.9) { best = pos; break; }
          if (gap > bestGap) { best = pos; bestGap = gap; }
        }
        return best ? { pos: best, look, fov: bench ? 28 : 38, drift: 0.08 } : shotAt("wideLow");
      }
      case "two": {
        if (!p) return shotAt("wide");
        return { pos: V(p[0] * 0.5, 2.2, p[2] + 3.8), look: V(p[0], 1.2, p[2]), fov: 46, drift: 0.2 };
      }
    }
    return shotAt("wide");
  }
  /** True when nothing stands between the camera and what it looks at: no person (a rough cylinder each) and no big
   *  piece of furniture (the bake's boxes) in the way, and the camera isn't inside either. */
  function clearView(pos, look, subject, part = 1) { return viewGap(pos, look, subject, part) >= 0.4; }
  /** How close the sight line comes to anyone else (metres, people as rough upright cylinders; where they are going if
   *  they are walking); 0 if it runs through a big piece of furniture (the bake's boxes) or the camera is inside one. */
  function viewGap(pos, look, subject, part = 1) {
    const dx = look.x - pos.x, dy = look.y - pos.y, dz = look.z - pos.z;
    const len = Math.hypot(dx, dy, dz), stop = Math.max(0, Math.min(part, 1 - 0.45 / len));
    let gap = 9;
    for (let i = 0; i <= 14; i++) {
      const t = (i / 14) * stop;
      const x = pos.x + dx * t, y = pos.y + dy * t, z = pos.z + dz * t;
      for (const o of people.values()) {
        if (o === subject || !o.pos || !o.av.group.visible) continue;
        const at = o.path.length ? o.path[o.path.length - 1] : o.pos;
        const top = at[1] + (o.av.seated ? 1.35 : 1.8) + 0.35;   // + hats and wigs
        if (y < top) gap = Math.min(gap, Math.hypot(x - at[0], z - at[2]));
      }
      for (const b of court.boxes) {
        if (x > b.min[0] - 0.05 && x < b.max[0] + 0.05 && y > b.min[1] - 0.05 && y < b.max[1] + 0.05 && z > b.min[2] - 0.05 && z < b.max[2] + 0.05) return 0;
      }
    }
    return gap;
  }
  /** A fixed shot that something has wandered into: lift the camera, else go wide. */
  function unblock(s, kind) {
    // only the near half of the way matters: that's where someone fills the screen (and the far end is the subject)
    if (kind === "wide" || clearView(s.pos, s.look, null, 0.5)) return s;
    const up = { ...s, pos: s.pos.clone().add(V(0, 0.7, 0)) };
    if (clearView(up.pos, up.look, null, 0.5)) return up;
    return kind === "wideLow" ? shotAt("wide") : unblock(shotAt("wideLow"), "wideLow");
  }
  function cut(kind, who, secs = 4, smooth = false) {
    if (cam.mode !== "auto") return;
    const s = kind === "person" || kind === "two" ? shotAt(kind, who) : unblock(shotAt(kind, who), kind);
    cam.from = smooth && cam.shot ? { pos: camera.position.clone(), look: cam.look.clone(), fov: camera.fov } : null;
    cam.shot = s; cam.t = 0; cam.until = performance.now() + secs * 1000; cam.kind = kind; cam.who = who;
  }
  cam.look = V(0, 1.4, -5);
  /** The shot the state wants when nothing special is happening. */
  function baseShot() {
    const s = st, ph = s.phase;
    if (ph === "intro" || ph === "prep" || ph === "done") return ["wide"];
    if (ph === "deliberate") return ["jury"];
    if (ph === "verdict") return ["judgeLow"];
    if (ph === "ruling") return ["person", people.get("defendant")];
    if (ph === "objection") return ["judge"];
    if (s.stand != null && ph === "turn" && lastSpeaker === s.stand) return ["witness"];
    return [lastShotAlt ? "lecternWide" : "lectern"];
  }
  let lastSpeaker = null, lastShotAlt = false;
  function stepCamera(dt) {
    const now = performance.now();
    if (cam.mode === "free") {
      const o = cam.orbit;
      const pos = V(o.target.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, o.target.y + Math.sin(o.pitch) * o.dist, o.target.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
      pos.x = Math.max(-8.6, Math.min(8.6, pos.x)); pos.z = Math.max(-9.6, Math.min(9.6, pos.z)); pos.y = Math.max(0.4, Math.min(5.6, pos.y));
      camera.position.lerp(pos, Math.min(1, dt * 8));
      cam.look.lerp(o.target, Math.min(1, dt * 8));
      camera.fov += (55 - camera.fov) * Math.min(1, dt * 4);
    } else {
      if (!cam.shot || now > cam.until) {
        const [k, w] = baseShot();
        if (!cam.shot || cam.kind !== k || cam.who !== w) cut(k, w, 6, false);
        else cam.until = now + 6000;
      } else if (now > (cam.checkAt || 0)) {
        // people walk about: if someone has stepped right in front of the lens, find a new shot
        cam.checkAt = now + 300;
        if (cam.kind !== "wide" && !clearView(cam.shot.pos, cam.shot.look, cam.who, 0.4)) {
          const [k, w] = baseShot();
          cut(k, w, 5, true);
          if (!clearView(cam.shot.pos, cam.shot.look, cam.who, 0.4)) cut("wide", null, 5, true);
        }
      }
      cam.t += dt;
      const s = cam.shot;
      // a slow handheld drift so a still shot still breathes
      const dr = s.drift || 0;
      const t = now / 1000;
      const want = s.pos.clone().add(V(Math.sin(t * 0.21) * dr, Math.sin(t * 0.17) * dr * 0.4, Math.cos(t * 0.19) * dr * 0.6));
      if (cam.from && cam.t < 1.1) {
        const k = ease(cam.t / 1.1);
        camera.position.lerpVectors(cam.from.pos, want, k);
        cam.look.lerpVectors(cam.from.look, s.look, k);
        camera.fov = cam.from.fov + (s.fov - cam.from.fov) * k;
      } else {
        camera.position.copy(want);
        cam.look.copy(s.look);
        camera.fov = s.fov + (cam.punch || 0);
      }
      cam.punch = (cam.punch || 0) * Math.max(0, 1 - dt * 3);
    }
    camera.lookAt(cam.look);
    camera.updateProjectionMatrix();
  }
  /** "Judge liked that ×2 · Won the case": the reasons a person got points, repeats counted. */
  function whyList(list) {
    const n = new Map();
    for (const [why] of list) n.set(why, (n.get(why) || 0) + 1);
    return [...n].map(([w, k]) => esc(w) + (k > 1 ? ` ×${k}` : "")).join(" · ");
  }
  const ease = x => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
  // free camera: drag to look around, wheel to zoom
  let drag = null;
  canvas.addEventListener("pointerdown", e => { if (cam.mode !== "free") return; drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", e => {
    if (!drag) return;
    cam.orbit.yaw -= (e.clientX - drag.x) * 0.005; cam.orbit.pitch = Math.max(0.05, Math.min(1.2, cam.orbit.pitch + (e.clientY - drag.y) * 0.004));
    drag = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener("pointerup", () => { drag = null; });
  canvas.addEventListener("wheel", e => { if (cam.mode === "free") { cam.orbit.dist = Math.max(3, Math.min(16, cam.orbit.dist + e.deltaY * 0.01)); e.preventDefault(); } }, { passive: false });
  function setCam(mode) {
    cam.mode = mode;
    hud.cam.querySelector("span").textContent = mode === "auto" ? "Auto camera" : "Free camera";
    hud.cam.classList.toggle("on", mode === "free");
    if (mode === "auto") { cam.shot = null; }
    else { cam.orbit.yaw = Math.atan2(camera.position.x - cam.orbit.target.x, camera.position.z - cam.orbit.target.z); }
  }
  hud.cam.addEventListener("click", () => setCam(cam.mode === "auto" ? "free" : "auto"));

  // ---- Clock ------------------------------------------------------------------------------------------------------------
  let deadline = 0, clockMax = 1, clockKey = "", lastSec = null;
  function drawClock() {
    const s = st;
    const timed = s.phase && !["done"].includes(s.phase);
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    const key = `${s.ci}/${s.step}/${s.phase}`;
    if (key !== clockKey) { clockKey = key; clockMax = Math.max(left, 1); }
    hud.bar.style.width = timed ? (100 * Math.min(1, left / clockMax)) + "%" : "0%";
    hud.bar.parentNode.classList.toggle("low", left < 8);
    const sec = Math.ceil(left);
    const t = hud.top.querySelector(".kc-ph-t");
    if (t) t.textContent = timed ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : "";
    if (left < 6 && sec !== lastSec && myTurn()) play("tick");
    lastSec = sec;
  }

  // ---- Who am I ---------------------------------------------------------------------------------------------------------
  const me = () => st.you;
  const mySeat = () => st.mySeat;
  const role = () => st.myRole || null;
  const name = i => ((st.seats || [])[i] || {}).name || "Someone";
  const floorSeat = () => st.floor;
  const myFloor = () => mySeat() != null && floorSeat() === mySeat() && ["opening", "turn", "closing"].includes(st.phase);
  const myTurn = () => myFloor() || (role() === "judge" && (st.phase === "objection" || st.phase === "verdict")) || (canVote() && !st.myVote);
  const canVote = () => (st.phase === "deliberate" || st.phase === "verdict") && (role() === "witness" || role() === "jury" || (mySeat() == null && !st.spectatingBot));

  // ---- Phase bar -------------------------------------------------------------------------------------------------------
  function drawPhase() {
    const s = st, ph = s.phase;
    let main = PHASE[ph] || "", sub = "";
    if (["opening", "turn", "closing"].includes(ph) && s.turn) { main = PART[s.turn[0]]; sub = `${ROLE_NAME[s.turn[1]]}: ${name(s.floor)}`; }
    if (ph === "objection" && s.objection) sub = `${name(s.objection.by)}: ${s.objection.reason}`;
    if (ph === "intro" || ph === "prep") sub = s.case ? s.case.title : "";
    if (ph === "deliberate" && s.jury) sub = `${s.jury.guilty + s.jury.not} of ${s.jury.of} votes in`;
    if (ph === "verdict") sub = "The judge decides";
    if (ph === "ruling" && s.verdict) sub = s.verdict.guilty ? "Guilty" : "Not guilty";
    const html = `<b>${esc(main)}</b><span class="kc-ph-t"></span>`;
    if (hud.main.innerHTML !== html) hud.main.innerHTML = html;
    const caseLine = s.case ? `Case ${s.ci + 1} of ${s.caseCount}` : "";
    const sh = `${esc(sub)}${caseLine ? `<em>${caseLine}</em>` : ""}`;
    if (hud.sub.innerHTML !== sh) hud.sub.innerHTML = sh;
  }

  // ---- Side: my role card / witness card ------------------------------------------------------------------------------------
  let sideKey = "";
  function drawSide() {
    const s = st, r = role();
    const w = s.myWitness;
    const key = JSON.stringify([r, s.ci, w && w.name, s.stand === mySeat(), s.phase === "intro" || s.phase === "prep"]);
    if (key === sideKey) return;
    sideKey = key;
    if (!s.case) { hud.side.innerHTML = ""; return; }
    const goal = {
      judge: "Run the trial. Rule on objections, nod at good points, then give the verdict and the sentence.",
      prosecution: `Get ${esc(s.case.defendant.name)} found guilty.`,
      defence: `Get ${esc(s.case.defendant.name)} off.`,
      jury: "Listen, then vote guilty or not guilty. Call it right for a point.",
    }[r];
    if (r === "witness" && w) {
      hud.side.innerHTML = `<div class="kc-wcard${s.stand === mySeat() ? " stand" : ""}">
        <p class="kc-wk">${s.stand === mySeat() ? "You're on the stand. Answer the lawyer!" : "Your witness card"}</p>
        <h3>${esc(w.name)}</h3><p class="kc-who">${esc(w.who)}</p>
        <p class="kc-saw"><b>What you saw</b>${esc(w.saw)}</p>
        <p class="kc-secret"><b>${iconSvg("lock", 14)} Secret</b>${esc(w.agenda)}</p>
        <p class="kc-tip">Make it up as you go. Stay in character.</p>
      </div>`;
    } else if (r) {
      hud.side.innerHTML = `<div class="kc-rolecard r-${r}"><p class="kc-wk">You are</p><h3>${ROLE_NAME[r]}</h3><p>${goal}</p></div>`;
    } else {
      hud.side.innerHTML = `<div class="kc-rolecard r-gallery"><p class="kc-wk">You're in the gallery</p><p>Watch the trial. When the jury goes out, you vote too.</p></div>`;
    }
  }

  // ---- Bottom: the controls for my role ---------------------------------------------------------------------------------------
  let bottomKey = "";
  function drawBottom() {
    const s = st, r = role(), ph = s.phase, seat = mySeat();
    const key = JSON.stringify([r, ph, s.ci, s.step, s.floor, s.presented, s.stand, (s.hand || []).map(c => c.id), s.blanks, s.objectionsLeft, s.nodded, s.nods,
      s.myVote, s.jury, !!s.objection, s.verdict && s.verdict.guilty, (s.seats || []).length]);
    if (key === bottomKey) return;
    bottomKey = key;
    let html = "";
    const lawyer = r === "prosecution" || r === "defence";
    const live = ["opening", "turn", "closing"].includes(ph);
    if (lawyer) {
      const myF = myFloor();
      const canPresent = myF && ph === "turn" && s.presented == null;
      const objLeft = (s.objectionsLeft || {})[seat] ?? 0;
      const theirs = live && s.floor != null && s.floor !== seat;
      const wits = Object.entries(s.witnesses || {});
      html += `<div class="kc-hand">${(s.hand || []).map(c => cardHtml(c, { size: "sm", button: true, side: r, cls: canPresent ? "can" : "" })).join("")}
        ${s.blanks > 0 && !["deliberate", "verdict", "ruling"].includes(ph) ? `<button type="button" class="kc-card sm blank" data-write="1"><span class="kc-card-pic">${iconSvg("pencil", 32)}</span><b class="kc-card-title">Write your own evidence</b><span class="kc-card-note">One blank card</span></button>` : ""}
      </div>
      <div class="kc-acts">
        ${myF ? `${ph === "turn" ? `<span class="kc-note">${s.presented == null ? "Pick a card to present it." : "Exhibit in. Argue for it!"}</span>` : `<span class="kc-note">${ph === "opening" ? "Tell the court your story. Out loud or typed." : "Wrap it up. Why should they decide your way?"}</span>`}
          ${ph === "turn" && wits.length ? `<div class="kc-callwrap"><button type="button" class="btn" data-act="callmenu">${iconSvg("users", 16)} Call a witness</button>
            <div class="kc-callmenu" hidden>${wits.map(([k, w]) => `<button type="button" data-call="${k}"${+k === s.stand ? " disabled" : ""}><b>${esc(w.name)}</b><small>${esc(w.who)} · ${esc(name(+k))}</small></button>`).join("")}</div></div>` : ""}
          ${ph === "turn" && s.stand != null ? `<button type="button" class="btn" data-act="dismiss">Send the witness back</button>` : ""}
          <button type="button" class="btn primary" data-act="rest">${ph === "closing" ? "I rest my case" : "I'm done"}</button>` : ""}
        ${theirs ? `<button type="button" class="kc-object" data-act="object"${objLeft > 0 && ph !== "objection" ? "" : " disabled"}>OBJECTION!<small>${objLeft} left · O</small></button>` : ""}
        ${ph === "objection" ? `<span class="kc-note">Objection on the floor. Make your case to the judge!</span>` : ""}
        ${ph === "prep" ? `<span class="kc-note">Prep time: read your cards and write your own. Your first turn is coming.</span>` : ""}
      </div>`;
    } else if (r === "judge") {
      const fl = s.floor;
      const nodsLeft = fl != null ? (s.nodsMax - ((s.nods || {})[fl] || 0)) : 0;
      if (ph === "objection" && s.objection) {
        html += `<div class="kc-rule"><p><b>${esc(name(s.objection.by))}</b> objects: <q>${esc(s.objection.reason)}</q></p>
          <div class="kc-rulebtns"><button type="button" class="kc-big good" data-act="sustain">Sustained<small>1</small></button><button type="button" class="kc-big bad" data-act="overrule">Overruled<small>2</small></button></div></div>`;
      } else if (ph === "deliberate" || ph === "verdict") {
        html += verdictPanel(s);
      } else {
        html += `<div class="kc-acts">
          <button type="button" class="btn" data-act="gavel">${iconSvg("gavel", 16)} Bang gavel <kbd>B</kbd></button>
          <button type="button" class="btn" data-act="order">Order! <kbd>O</kbd></button>
          ${live && fl != null ? `<button type="button" class="btn primary" data-act="nod"${s.nodded || nodsLeft <= 0 ? " disabled" : ""}>${iconSvg("thumbs-up", 16)} Good point +1 <kbd>N</kbd></button>` : ""}
          <span class="kc-note">${live ? `${esc(name(fl))} has the floor.` : ph === "prep" ? "Prep time. Read the case file (F) while the lawyers get ready." : ""}</span>
        </div>`;
      }
    } else if (canVote()) {
      html += s.myVote ? `<div class="kc-acts"><span class="kc-note">You voted <b>${s.myVote === "guilty" ? "guilty" : "not guilty"}</b>. Waiting for the judge.</span></div>` :
        `<div class="kc-vote"><p>Members of the jury: what's your verdict?</p><div class="kc-rulebtns"><button type="button" class="kc-big bad" data-vote="guilty">Guilty</button><button type="button" class="kc-big good" data-vote="not">Not guilty</button></div></div>`;
    } else if (r === "witness" || r === "jury") {
      html += `<div class="kc-acts"><span class="kc-note">${r === "witness" ? (s.stand === seat ? "You're on the stand: talk! Answer whatever the lawyer asks, in character." : "Wait to be called to the stand. Jump in with lines any time.") : "Listen to both sides. You'll vote when they're done."}</span></div>`;
    }
    hud.bottom.innerHTML = html;
    hud.bottom.className = "kc-bottom" + (html ? "" : " empty");
  }
  let verdictPick = { guilty: null, pick: null, own: "", star: null };
  function verdictPanel(s) {
    if (verdictPick.ci !== s.ci) verdictPick = { ci: s.ci, guilty: null, pick: null, own: "", star: null };
    const j = s.jury || { guilty: 0, not: 0, of: 0 };
    const v = verdictPick;
    const others = (s.seats || []).map((x, i) => [x, i]).filter(([, i]) => s.roles[i] !== "judge");
    return `<div class="kc-verdict">
      <div class="kc-vhead"><b>Your verdict</b><span>Jury: ${j.guilty} guilty · ${j.not} not guilty${s.phase === "deliberate" ? ` · still voting (${j.guilty + j.not} of ${j.of})` : ""}</span></div>
      <div class="kc-rulebtns"><button type="button" class="kc-big bad${v.guilty === true ? " on" : ""}" data-v="guilty">Guilty</button><button type="button" class="kc-big good${v.guilty === false ? " on" : ""}" data-v="not">Not guilty</button></div>
      ${v.guilty ? `<div class="kc-sents">${(s.sentences || []).map((t, i) => `<button type="button" class="kc-sent${v.pick === i ? " on" : ""}" data-sent="${i}">${esc(t)}</button>`).join("")}
        <input class="kc-own" maxlength="100" placeholder="…or write your own sentence" value="${esc(v.own)}"></div>` : ""}
      <label class="kc-star">Star of the trial (+2) <select><option value="">Nobody</option>${others.map(([x, i]) => `<option value="${i}"${v.star === i ? " selected" : ""}>${esc(x.name)} (${ROLE_NAME[s.roles[i]]})</option>`).join("")}</select></label>
      <button type="button" class="btn primary kc-deliver" data-act="deliver"${v.guilty == null || (v.guilty && v.pick == null && !v.own.trim()) ? " disabled" : ""}>Deliver the verdict</button>
    </div>`;
  }

  hud.bottom.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const s = st;
    if (b.dataset.card) return openCard(b.dataset.card);
    if (b.dataset.write) return openWrite();
    if (b.dataset.call) { api.send("call", { witness: +b.dataset.call }); return; }
    if (b.dataset.vote) { api.send("vote", { verdict: b.dataset.vote }); play("click"); return; }
    if (b.dataset.v) { verdictPick.guilty = b.dataset.v === "guilty"; bottomKey = ""; drawBottom(); return; }
    if (b.dataset.sent) { verdictPick.pick = +b.dataset.sent; verdictPick.own = ""; bottomKey = ""; drawBottom(); return; }
    const a = b.dataset.act;
    if (a === "callmenu") { const m = hud.bottom.querySelector(".kc-callmenu"); m.hidden = !m.hidden; return; }
    if (a === "dismiss") api.send("dismiss");
    if (a === "rest") api.send("rest");
    if (a === "object") openObject();
    if (a === "gavel") api.send("gavel");
    if (a === "order") api.send("gavel", { order: true });
    if (a === "nod") api.send("nod");
    if (a === "sustain") api.send("rule", { sustain: true });
    if (a === "overrule") api.send("rule", { sustain: false });
    if (a === "deliver") {
      const v = verdictPick;
      api.send("verdict", { guilty: v.guilty, pick: v.pick, sentence: v.guilty ? v.own.trim() : "", star: v.star });
    }
  });
  hud.bottom.addEventListener("input", e => {
    if (e.target.classList.contains("kc-own")) {
      verdictPick.own = e.target.value; verdictPick.pick = e.target.value.trim() ? null : verdictPick.pick;
      hud.bottom.querySelectorAll(".kc-sent").forEach(x => x.classList.toggle("on", false));
      const d = hud.bottom.querySelector(".kc-deliver");
      if (d) d.disabled = verdictPick.guilty == null || (verdictPick.guilty && verdictPick.pick == null && !verdictPick.own.trim());
    }
  });
  hud.bottom.addEventListener("change", e => { if (e.target.tagName === "SELECT") verdictPick.star = e.target.value === "" ? null : +e.target.value; });

  // ---- Modals: a card up close, writing a card, picking an objection --------------------------------------------------------
  function modal(html, onClick) {
    hud.modal.innerHTML = `<div class="kc-mbox">${html}</div>`;
    hud.modal.hidden = false;
    hud.modal.onclick = e => {
      if (e.target === hud.modal || e.target.closest("[data-close]")) { closeModal(); return; }
      onClick && onClick(e);
    };
    const f = hud.modal.querySelector("input, textarea, .btn.primary");
    if (f) setTimeout(() => f.focus(), 20);
  }
  function closeModal() { hud.modal.hidden = true; hud.modal.innerHTML = ""; }
  function openCard(id) {
    const c = (st.hand || []).find(x => x.id === id);
    if (!c) return;
    const can = myFloor() && st.phase === "turn" && st.presented == null;
    play("open");
    modal(`${cardHtml(c, { size: "lg", side: role() })}
      <div class="kc-mbtns"><button type="button" class="btn" data-close>Keep it</button>
      <button type="button" class="btn primary" data-present${can ? "" : " disabled"}>${can ? "Present as evidence" : myFloor() && st.phase === "turn" ? "One exhibit a turn" : "Present it on your evidence turn"}</button></div>`, e => {
      if (e.target.closest("[data-present]") && !e.target.closest("[disabled]")) { api.send("present", { card: id }); closeModal(); }
    });
  }
  function openWrite() {
    let icon = WRITE_ICONS[0];
    modal(`<h3>Write your own evidence</h3><p class="muted">One blank card per case. Make it count.</p>
      <label>What is it?<input class="kc-wt" maxlength="60" placeholder="e.g. A very guilty-looking duck"></label>
      <label>A note (optional)<input class="kc-wn" maxlength="90" placeholder="e.g. Found at the scene, quacking."></label>
      <div class="kc-icons">${WRITE_ICONS.map(n => `<button type="button" data-icon="${n}" class="${n === icon ? "on" : ""}" title="${n}">${iconSvg(n, 22)}</button>`).join("")}</div>
      <div class="kc-mbtns"><button type="button" class="btn" data-close>Cancel</button><button type="button" class="btn primary" data-save>Add to my hand</button></div>`, e => {
      const ib = e.target.closest("[data-icon]");
      if (ib) { icon = ib.dataset.icon; hud.modal.querySelectorAll("[data-icon]").forEach(x => x.classList.toggle("on", x === ib)); return; }
      if (e.target.closest("[data-save]")) {
        const title = hud.modal.querySelector(".kc-wt").value.trim();
        if (!title) { hud.modal.querySelector(".kc-wt").focus(); return; }
        api.send("write", { title, note: hud.modal.querySelector(".kc-wn").value.trim(), icon });
        closeModal();
      }
    });
  }
  function openObject() {
    const reasons = st.objectionReasons || ["Objection!"];
    modal(`<h3 class="kc-objh">Objection! On what grounds?</h3><div class="kc-reasons">${reasons.map(r => `<button type="button" data-r="${esc(r)}">${esc(r)}</button>`).join("")}</div>
      <div class="kc-mbtns"><button type="button" class="btn" data-close>Never mind</button></div>`, e => {
      const b = e.target.closest("[data-r]");
      if (b) { api.send("object", { reason: b.dataset.r }); closeModal(); }
    });
  }

  // ---- Case file drawer ----------------------------------------------------------------------------------------------------
  function openCaseFile() {
    const s = st, c = s.case;
    if (!c) return;
    if (!hud.drawer.hidden) { hud.drawer.hidden = true; return; }
    const scores = (s.seats || []).map((x, i) => [x.name, s.scores ? s.scores[i] : 0, s.roles[i]]).sort((a, b) => b[1] - a[1]);
    hud.drawer.innerHTML = `<div class="kc-dbox">
      <button type="button" class="kc-x" data-close aria-label="Close">×</button>
      <p class="kc-wk">Case ${s.ci + 1} of ${s.caseCount}</p>
      <h2>${esc(c.title)}</h2>
      <p class="kc-charge"><b>The People vs ${esc(c.defendant.name)}</b> · charged with ${esc(lower(c.charge))}.</p>
      <p class="muted">${esc(c.defendant.blurb)}</p>
      <h4>Known facts</h4><ul class="kc-facts">${c.facts.map(f => `<li>${esc(f)}</li>`).join("")}</ul>
      ${Object.keys(s.witnesses || {}).length ? `<h4>Witnesses</h4><ul class="kc-wlist">${Object.entries(s.witnesses).map(([k, w]) => `<li><b>${esc(w.name)}</b> ${esc(w.who)} <em>played by ${esc(name(+k))}</em></li>`).join("")}</ul>` : ""}
      <h4>Exhibits</h4>${(s.exhibits || []).length ? `<div class="kc-exlist">${s.exhibits.map(x => cardHtml(x, { size: "sm", letter: x.letter, struck: x.struck, side: x.side })).join("")}</div>` : `<p class="muted">None yet.</p>`}
      <h4>Scores</h4><ol class="kc-scores">${scores.map(([n, p, r]) => `<li><span>${esc(n)} <em>${ROLE_NAME[r] || ""}</em></span><b>${p}</b></li>`).join("")}</ol>
    </div>`;
    hud.drawer.hidden = false;
    hud.drawer.onclick = e => { if (e.target === hud.drawer || e.target.closest("[data-close]")) hud.drawer.hidden = true; };
  }
  hud.casebtn.addEventListener("click", openCaseFile);

  // ---- Feed: what's been said, and the court record -------------------------------------------------------------------------
  let sayN = 0, logLen = 0;
  const feedLines = [];
  function feedAdd(html, cls = "") {
    const el = document.createElement("p");
    el.className = "kc-line " + cls;
    el.innerHTML = html;
    hud.feed.appendChild(el);
    while (hud.feed.children.length > 9) hud.feed.firstChild.remove();
    setTimeout(() => el.classList.add("old"), 16000);
  }
  function drawSays(first) {
    const s = st;
    for (const x of s.says || []) {
      if (x.n <= sayN) continue;
      sayN = x.n;
      if (first) continue;
      const p = seatPerson(x.seat);
      if (p) {
        p.av.say(x.text);
        p.speakUntil = performance.now() + Math.min(6000, 900 + x.text.length * 55);
        if (x.kind !== "objection") { lastSpeaker = x.seat; if (cam.mode === "auto" && x.seat !== s.floor && s.phase !== "objection") cut(x.seat === s.stand ? "witness" : "person", p, 3.6); }
      }
      feedAdd(`<b style="--c:${SEAT_COLOURS[x.seat % 10]}">${esc(name(x.seat))}</b> ${esc(x.text)}`, x.kind);
    }
    const log = s.log || [];
    if (first) { logLen = log.length; return; }
    if (log.length < logLen) logLen = 0;
    for (let i = logLen; i < log.length; i++) {
      const l = log[i];
      if (/^\[Admin\]/.test(l.text) || /^(In court:|Case \d)/.test(l.text)) continue;
      feedAdd(`<i>${esc(l.text)}</i>`, "rec " + (l.kind || ""));
    }
    logLen = log.length;
  }

  // ---- Big moments ------------------------------------------------------------------------------------------------------------
  let fxN = null;
  function moment(html, cls, ms = 2600) {
    // one big moment at a time: a new one (the next case's title, say) sends the last one off
    for (const old of hud.moment.querySelectorAll(".kc-m:not(.out)")) { old.classList.add("out"); setTimeout(() => old.remove(), 600); }
    const el = document.createElement("div");
    el.className = "kc-m " + cls;
    el.innerHTML = html;
    hud.moment.appendChild(el);
    requestAnimationFrame(() => el.classList.add("in"));
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 600); }, ms);
    return el;
  }
  function onFx(f) {
    const s = st;
    const who = seatPerson(f.seat);
    const judge = people.get("seat:" + s.roles.indexOf("judge"));
    switch (f.kind) {
      case "case": showIntro(); play("door"); setTimeout(() => play("gavel3"), 600); setTimeout(() => judge && judge.av.do("gavel", 1.1), 600); break;
      case "floor":
        cut(f.part === "turn" ? (Math.random() < 0.5 ? "lecternWide" : "lectern") : "lectern", null, 5, true);
        lastShotAlt = !lastShotAlt;
        if (f.seat === mySeat()) { moment(`<b>You have the floor</b><small>${esc(PART[f.part] || "")}</small>`, "kc-yourturn", 2200); play("chime"); }
        break;
      case "exhibit": {
        const ex = (s.exhibits || []).find(x => x.letter === f.letter);
        if (who) who.av.do("slam");
        play("card"); setTimeout(() => sounds.play("murmurUp"), 400);
        if (ex) moment(cardHtml(ex, { size: "lg", letter: ex.letter, side: ex.side }), "kc-exhibit", 4200);
        cut("board", null, 3.5, true);
        break;
      }
      case "call": if (who) { cut("witness", who, 4); sounds.play("murmurUp"); } break;
      case "objection":
        if (who) who.av.do("object");
        play("objection"); setTimeout(() => sounds.play("gasp"), 250);
        moment(`<b>OBJECTION!</b><small>${esc(f.reason || "")}</small><em>${esc(name(f.seat))}</em>`, "kc-objection", 2400);
        cut("person", who, 2.6); cam.punch = -8;
        break;
      case "sustained": case "overruled":
        if (judge) judge.av.do("gavel");
        play("gavel"); play(f.kind);
        moment(`<b>${f.kind === "sustained" ? "SUSTAINED" : "OVERRULED"}</b>`, "kc-ruling " + f.kind, 1900);
        cut("judge", null, 2.4);
        break;
      case "nod": if (judge) judge.av.do("nod"); play("nod"); moment(`<b>Good point</b><small>+1 ${esc(name(f.seat))}</small>`, "kc-nod", 1600); break;
      case "gavel": if (judge) judge.av.do("gavel", f.order ? 1.2 : 0.7); play(f.order ? "gavel3" : "gavel"); if (f.order) cut("judge", null, 2.5); break;
      case "deliberate": moment(`<b>The jury is out</b><small>Guilty or not guilty?</small>`, "kc-title", 2600); cut("jury", null, 5, true); break;
      case "verdict": showVerdict(); break;
      case "adjourn": play("gavel3"); break;
    }
  }
  function showIntro() {
    const s = st, c = s.case;
    if (!c) return;
    const r = role();
    const cast = (s.seats || []).map((x, i) => [x, s.roles[i]]).filter(([, rr]) => rr === "judge" || rr === "prosecution" || rr === "defence");
    moment(`<p class="kc-wk">Case ${s.ci + 1} of ${s.caseCount} · All rise</p>
      <h2><small>The People vs</small>${esc(c.defendant.name)}</h2>
      <p class="kc-ic">Charged with ${esc(lower(c.charge))}.</p>
      <div class="kc-icast">${cast.map(([x, rr]) => `<span class="r-${rr}"><em>${ROLE_NAME[rr]}</em>${esc(x.name)}</span>`).join("")}</div>
      ${r ? `<p class="kc-iyou">You are <b>${r === "witness" && s.myWitness ? esc(s.myWitness.name) + ", a witness" : ROLE_NAME[r]}</b></p>` : `<p class="kc-iyou">You're watching from the gallery</p>`}`, "kc-intro", 9000);
    cut("wide", null, 5);
    setTimeout(() => { if (alive && st.phase === "intro") cut("person", people.get("defendant"), 4.5); }, 5000);
  }
  function showVerdict() {
    const s = st, v = s.verdict;
    if (!v) return;
    play("drumroll");
    cut("judgeLow", null, 2.4);
    const judge = people.get("seat:" + s.roles.indexOf("judge"));
    setTimeout(() => {
      if (!alive) return;
      if (judge) judge.av.do("gavel", 1);
      play("gavel3"); play(v.guilty ? "guilty" : "notguilty"); setTimeout(() => sounds.play(v.guilty ? "gasp" : "cheer"), 300);
      const def = people.get("defendant");
      if (def) { def.av.do(v.guilty ? "slump" : "cheer"); cut("person", def, 4); }
      const win = people.get("seat:" + s.roles.indexOf(v.guilty ? "prosecution" : "defence"));
      const lose = people.get("seat:" + s.roles.indexOf(v.guilty ? "defence" : "prosecution"));
      if (win) win.av.do("cheer");
      if (lose) lose.av.do("slump");
      const gained = Object.entries(s.gained || {}).map(([k, list]) => [name(+k), list.reduce((a, x) => a + x[1], 0), list]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
      moment(`<b class="kc-vv">${v.guilty ? "GUILTY" : "NOT GUILTY"}</b>
        ${v.guilty ? `<p class="kc-vs"><small>The court sentences ${esc(s.case.defendant.name)} to</small>${esc(v.sentence)}</p>` : `<p class="kc-vs"><small>${esc(s.case.defendant.name)}</small>walks free</p>`}
        ${v.star != null ? `<p class="kc-vstar">${iconSvg("award", 16)} Star of the trial: <b>${esc(name(v.star))}</b></p>` : ""}
        <ul class="kc-gain">${gained.map(([n, p, list]) => `<li><b>${esc(n)}</b> +${p}<small>${whyList(list)}</small></li>`).join("")}</ul>`, "kc-verdict-m " + (v.guilty ? "guilty" : "free"), 9500);
      if (window.AceFX && !v.guilty) AceFX.confetti(120);
    }, 2300);
  }

  // ---- Say box ---------------------------------------------------------------------------------------------------------------
  hud.say.addEventListener("submit", e => {
    e.preventDefault();
    const t = hud.sayIn.value.trim();
    if (!t) { hud.sayIn.blur(); return; }
    api.send("say", { text: t });
    hud.sayIn.value = "";
  });
  function drawSayBox() { hud.say.hidden = mySeat() == null; }

  // ---- Keys --------------------------------------------------------------------------------------------------------------------
  function onKey(e) {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT")) {
      if (e.key === "Escape") e.target.blur();
      return;
    }
    if (!hud.modal.hidden) { if (e.key === "Escape") closeModal(); return; }
    const k = e.key.toLowerCase(), r = role();
    if (e.key === "Enter" && !hud.say.hidden) { hud.sayIn.focus(); e.preventDefault(); return; }
    if (e.key === "Escape") { hud.drawer.hidden = true; return; }
    if (k === "f") openCaseFile();
    else if (k === "c") setCam(cam.mode === "auto" ? "free" : "auto");
    else if (k === "v" && voice) toggleMute();
    else if (r === "judge") {
      if (k === "b") api.send("gavel");
      else if (k === "o") api.send("gavel", { order: true });
      else if (k === "n") api.send("nod");
      else if (k === "1" && st.phase === "objection") api.send("rule", { sustain: true });
      else if (k === "2" && st.phase === "objection") api.send("rule", { sustain: false });
    } else if ((r === "prosecution" || r === "defence") && k === "o") {
      const b = hud.bottom.querySelector(".kc-object");
      if (b && !b.disabled) openObject();
    }
  }
  addEventListener("keydown", onKey);

  // ---- Start gate and voice -------------------------------------------------------------------------------------------------------
  function drawGate() {
    const r = role();
    hud.gate.innerHTML = `<div class="kc-gbox">
      <p class="kc-wk">ACE Clan presents</p>
      <h2>Kangaroo Court</h2>
      <p>${r ? `You'll start as <b>${ROLE_NAME[r]}</b>. Roles change every case.` : "You're in the gallery. You'll vote with the jury."}</p>
      <label class="kc-gvoice"><input type="checkbox"${mySeat() != null ? " checked" : ""}> Court voice: talk to the court with your microphone${mySeat() == null ? " (listen only)" : ""}</label>
      <p class="muted small">Already together on Discord? Leave this off and talk there. Typed lines work for everyone.</p>
      <button type="button" class="btn primary">Enter the courtroom</button>
    </div>`;
    hud.gate.querySelector(".btn").addEventListener("click", go);
  }
  async function go() {
    if (started) return;
    started = true;
    const wantVoice = hud.gate.querySelector("input").checked;
    hud.gate.remove();
    await sounds.start();
    if (wantVoice) startVoice();
    else voiceUi("off");
  }
  async function startVoice() {
    if (voice) return;
    voice = new Voice({ myId: me(), role: mySeat() == null ? "mute" : "speaker", roleOf: () => "", signal: (to, d) => socket.emit("live", { t: "rtc", to, d }) });
    const mode = await voice.start();
    voiceUi(mode);
    syncVoice();
  }
  function syncVoice() {
    if (!voice) return;
    voice.sync((st.players || []).filter(p => p.id !== me() && p.online !== false && !String(p.id).startsWith("bot")).map(p => p.id));
  }
  function toggleMute() { voice.setMuted(!voice.muted); voiceUi(voice.muted ? "muted" : "mic"); }
  function voiceUi(mode) {
    hud.voice.querySelector("span").textContent = { mic: "Mic on", muted: "Mic muted", listen: "Listening", nomic: "Listening", off: "Voice off" }[mode] || "Voice";
    hud.voice.classList.toggle("on", mode === "mic");
    hud.voice.classList.toggle("muted", mode === "muted");
    hud.voice.dataset.mode = mode;
  }
  hud.voice.addEventListener("click", () => { if (!started) return; if (!voice) startVoice(); else if (voice.canTalk && voice.stream) toggleMute(); });
  function onLive(m) { if (m && m.t === "rtc" && voice) voice.onSignal(m.from, m.d); }
  socket.on("live", onLive);
  drawGate();

  // ---- Update from the server ----------------------------------------------------------------------------------------------------
  let firstUpdate = true;
  function update(s) {
    st = s;
    if (!s.case) return;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    cast();
    boards();
    drawPhase(); drawSide(); drawBottom(); drawSayBox();
    drawSays(firstUpdate);
    if (s.fx && fxN !== null && s.fx.n !== fxN) onFx(s.fx);
    if (firstUpdate && s.phase === "intro") showIntro();
    if (s.fx) fxN = s.fx.n; else if (fxN === null) fxN = 0;
    if (firstUpdate) { firstUpdate = false; if (!s.fx) fxN = 0; }
    root.classList.toggle("kc-myturn", !!myTurn());
    syncVoice();
  }

  // ---- Frame loop ---------------------------------------------------------------------------------------------------------------
  let lastT = performance.now(), lastDraw = 0;
  const fpsCap = (() => { try { return +localStorage.getItem("ace-court-fps") || 0; } catch { return 0; } })();
  function frame() {
    if (!alive) return;
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    stepPeople(dt);
    stepCamera(dt);
    court.update(now / 1000);
    drawClock();
    if (voice) {
      const mine = [...people.values()].find(o => o.pid === me());
      const at = mine ? mine.pos : [camera.position.x, 0, camera.position.z];
      voice.update({ x: at[0] * 0.3, z: at[2] * 0.3, yaw: 0 }, id => { const o = [...people.values()].find(p => p.pid === id); return o ? { x: o.pos[0] * 0.3, z: o.pos[2] * 0.3 } : null; }, dt);
    }
    if (glLost) return;
    const cap = fpsCap || (document.hidden ? 10 : 62);
    if (now - lastDraw < 1000 / cap - 1) return;
    adapt(now - lastDraw);
    lastDraw = now;
    if (composer && gfx.bloom) composer.render(); else renderer.render(scene, camera);
  }
  function adapt(ms) {
    if (fpsCap || document.hidden) return;
    if (ms > 26) gfx.slow++; else gfx.slow = Math.max(0, gfx.slow - 0.5);
    if (ms < 17.5) gfx.fast++; else gfx.fast = 0;
    if (gfx.slow > 90 && gfx.scale > 0.6) { gfx.scale = Math.max(0.6, gfx.scale - 0.15); gfx.slow = 0; if (gfx.scale < 0.9) gfx.bloom = false; renderer.setPixelRatio(Math.min(dprMax(), gfx.scale)); resize(); }
    else if (gfx.fast > 600 && gfx.scale < 1) { gfx.scale = Math.min(1, gfx.scale + 0.1); gfx.fast = 0; renderer.setPixelRatio(Math.min(dprMax(), gfx.scale)); resize(); }
  }
  requestAnimationFrame(frame);
  try {
    if (localStorage.getItem("ace-court-debug")) window.__court = { THREE, get st() { return st; }, people, cam, camera, cut, shotAt, clearView, court, SPOTS, setCam, renderer, scene, go, render: () => (composer ? composer.render() : renderer.render(scene, camera)), stepPeople, stepCamera };
  } catch { /* no storage */ }

  return {
    update,
    unmount() {
      alive = false;
      removeEventListener("keydown", onKey);
      socket.off("live", onLive);
      ro.disconnect();
      if (voice) voice.stop();
      sounds.stop();
      renderer.dispose();
      root.innerHTML = "";
    },
  };
}

function lower(t) { t = String(t || ""); return t ? t[0].toLowerCase() + t.slice(1) : t; }
