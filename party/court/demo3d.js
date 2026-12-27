// ACE Kangaroo Court How to play demo, the 3D half: the real courtroom (room.js) and the real block characters
// (people.js), cast for one made-up trial, with a "stage" API the demo's script (demo.js) calls to act it out: put people
// in their places, walk them about, make them talk, object, bang the gavel, hold up signs, get bonked or turned into a
// joey, and point a camera at it all with slow push-ins, like a recording of a real game with zoom-ins.
//
// Nothing here talks to the server: it is a puppet show. It is only loaded when someone presses Play on the demo (or
// the Listen button starts it), so the lobby stays light. Matte look on purpose: no bloom, no glowing props.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { buildCourt, SPOTS, JURY_SEATS, WITNESS_SEATS, GALLERY_SEATS } from "./room.js?v=20261223d";
import { guardMaterials } from "./bake.js?v=20261223b";
import { CourtPerson, SEAT_COLOURS, SKINS, PANTS } from "./people.js?v=20261223e";
import { drawBoard } from "./cards.js?v=20261223a";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ease = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const MOBILE = matchMedia("(pointer: coarse)").matches;

// ---- The cast ----------------------------------------------------------------------------------------------------------------
// Everyone in the demo, by a short name the script uses. tag = the label shown over them when the script turns name tags
// on (role names, not people's names: it's a demo of the game, not of anyone in it).
// The lawyers' lapel badges use the ROLE colours from the game's screens (prosecution blue, defence gold), never a seat
// colour: in a real game the badge is the player's seat colour, so seat 1's orange made the demo's prosecutor look like
// whoever sits in seat 1 (usually the leader watching it).
const CAST = {
  judge: { look: { outfit: "judge", skin: SKINS[1] }, spot: SPOTS.judge, tag: "Judge" },
  pros: { look: { outfit: "prosecution", skin: SKINS[0], accent: "#5b8def" }, spot: SPOTS.prosecution, tag: "Prosecution" },
  def: { look: { outfit: "defence", skin: SKINS[2], accent: "#e6a93a" }, spot: SPOTS.defence, tag: "Defence" },
  accused: { look: { body: "#6f7f4a", pants: PANTS[2], skin: SKINS[4], hat: "cowboy" }, spot: SPOTS.defendant, tag: "The accused" },
  bailiff: { look: { outfit: "bailiff", skin: SKINS[3] }, spot: SPOTS.bailiff, tag: "Bailiff" },
  steno: { look: { outfit: "steno", skin: SKINS[5] }, spot: SPOTS.steno, tag: "" },
  press: { look: { outfit: "journalist", skin: SKINS[6] }, spot: SPOTS.press, tag: "Journalist" },
  wit1: { look: { body: SEAT_COLOURS[4], pants: PANTS[0], skin: SKINS[0], hat: "hardhat" }, spot: WITNESS_SEATS[1], tag: "Witness" },
  wit2: { look: { body: SEAT_COLOURS[3], pants: PANTS[4], skin: SKINS[2], glasses: true }, spot: WITNESS_SEATS[3], tag: "Witness" },
};
for (let i = 0; i < 6; i++) {
  CAST["jury" + i] = { look: { body: SEAT_COLOURS[(i * 3 + 1) % SEAT_COLOURS.length], pants: PANTS[i % PANTS.length], skin: SKINS[(i * 2 + 1) % SKINS.length], hat: i === 4 ? "beanie" : i === 1 ? "cap" : undefined }, spot: JURY_SEATS[i], tag: i === 0 ? "Jury" : "" };
}
// a crowd in the gallery: every third pew seat from the front, so the room looks busy without hundreds of people
const GALLERY = GALLERY_SEATS.map(g => g).sort((a, b) => (a.p[2] - b.p[2]) * 10 + Math.abs(a.p[0]) - Math.abs(b.p[0])).filter((_, i) => i % 3 === 1).slice(0, 14);
GALLERY.forEach((g, i) => { CAST["crowd" + i] = { look: { body: SEAT_COLOURS[(i * 7 + 5) % SEAT_COLOURS.length], pants: PANTS[(i + 2) % PANTS.length], skin: SKINS[(i * 3) % SKINS.length], hat: i % 5 === 2 ? "bucket" : undefined }, spot: g, tag: i === 3 ? "Gallery" : "" }; });

// ---- Camera shots ------------------------------------------------------------------------------------------------------------
// Fixed shots (most taken from the game's own camera director in game.js, so the demo looks like the real thing).
const SHOTS = {
  wide: { pos: [0, 4.4, 9.4], look: [0, 1.4, -5], fov: 55 },
  wideLow: { pos: [-5.5, 2.2, 6.5], look: [1, 1.3, -5], fov: 50 },
  doors: { pos: [0, 2.3, 9.6], look: [0, 1.8, -6], fov: 58 },
  judge: { pos: [0, 2.55, -3.7], look: [0, 2.35, -8.2], fov: 42 },
  judgeLow: { pos: [0.6, 1.5, -5.2], look: [0, 2.5, -8.2], fov: 45 },
  lectern: { pos: [0.85, 1.95, -5.45], look: [0, 1.5, -2.8], fov: 42 },
  lecternWide: { pos: [-1.9, 2.85, -5.4], look: [0.4, 1.3, -2.6], fov: 50 },
  witness: { pos: [0.8, 2.2, -4.2], look: [-4.3, 1.45, -6.3], fov: 34 },
  jury: { pos: [3.2, 2.0, -2.9], look: [7.6, 1.2, -3.6], fov: 46 },
  board: { pos: [3.2, 2.5, -6.1], look: [5.6, 2.8, -9.7], fov: 42 },
  gallery: { pos: [-2.2, 2.7, -5.2], look: [1.2, 0.9, 5], fov: 52 },
  counsel: { pos: [0, 2.5, -5.0], look: [0, 1.0, -0.6], fov: 52 },        // both counsel tables and the accused, from the bench
  bench: { pos: [-3.6, 2.2, -1.2], look: [-7.3, 1.1, -4.2], fov: 46 },     // the witness bench on the left wall
  balls: { pos: [4.6, 2.6, -3.4], look: [-1.6, 1.0, 1.9], fov: 52 },       // the prosecution's desk with the front of the gallery behind it
  press: { pos: [5.9, 2.05, -1.5], look: [5.55, 1.45, 0.75], fov: 40 },   // the journalist, from in front of the jury box
  roles: { pos: [0, 5.6, 4.6], look: [0, 0.6, -4], fov: 58 },              // high over the gallery: every role in one frame
};

/** Build the stage on a canvas. Returns the API the demo script uses (see the bottom of this function). */
export function makeStage(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, powerPreference: "high-performance" });
  } catch (e) {
    return null;                       // no WebGL: the demo falls back to its captions and cards
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;                 // a touch under the game: the lobby around it is dark and matte
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#120c08");
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 80);
  // the same three lights as the game (the room itself is lit by its bake)
  scene.add(new THREE.HemisphereLight("#ffe6c8", "#3a2616", 1.05));
  const key = new THREE.DirectionalLight("#ffe9cc", 1.35); key.position.set(3, 8, 6); scene.add(key);
  const rim = new THREE.DirectionalLight("#bcd2ff", 0.45); rim.position.set(-6, 5, -8); scene.add(rim);

  function resize() {
    const box = canvas.parentElement || canvas;
    const w = box.clientWidth || 640, h = box.clientHeight || 360;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize); ro.observe(canvas.parentElement || canvas); resize();

  const court = buildCourt(window.COURT_ICONS);
  scene.add(court.group);
  guardMaterials(court.group);

  // ---- People ----------------------------------------------------------------------------------------------------------------
  // o = { av (CourtPerson), home (their seat), spot (where they are / are going), pos, rot, path (points still to walk),
  //       face (an angle to turn to, or null for their spot's), talk (0..1 how hard they're talking) }
  const people = new Map();
  for (const [id, c] of Object.entries(CAST)) {
    const av = new CourtPerson(c.look, c.tag || "");
    av.tag.scale.multiplyScalar(0.7);
    av.tag.material.color.setScalar(0.85);
    scene.add(av.group);
    guardMaterials(av.group);
    people.set(id, { id, av, home: c.spot, spot: null, pos: null, rot: 0, path: [], face: null, talk: 0, tag: c.tag });
  }
  const P = id => people.get(id);
  P("steno").av.typing = true;

  // Walking routes, the same as the game's: out of a seat to the nearest aisle point, then along to the next spot.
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
  /** Put someone straight in a spot (instant), sitting if it's a seat. */
  function place(id, spot = P(id).home) {
    const o = P(id);
    o.spot = spot; o.pos = [...spot.p]; o.rot = spot.rot; o.path = [];
    o.av.seated = !!spot.seat; o.av.seatH = spot.seat || 0.46;
  }
  /** Walk someone to a spot along the aisles (or along `via`, a list of points, when the usual route looks wrong). */
  function walk(id, spot = P(id).home, speed = 1.9, via = null) {
    const o = P(id);
    if (o.spot === spot) return;
    const from = o.spot;
    o.spot = spot; o.speed = speed;
    o.av.seated = false;
    o.path = [...(via || [...exits(from), ...exits(spot).reverse()]), spot.p].map(p => [...p]);
  }
  function stepPeople(dt) {
    for (const o of people.values()) {
      if (!o.pos) continue;
      let moving = 0;
      if (o.path.length) {
        const t = o.path[0];
        const dx = t[0] - o.pos[0], dz = t[2] - o.pos[2], d = Math.hypot(dx, dz);
        const sp = (o.speed || 1.9) * dt;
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
        }
      } else if (o.spot) {
        let dr = (o.face ?? o.spot.rot) - o.rot; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
        o.rot += dr * Math.min(1, dt * 5);
      }
      o.av.group.position.set(o.pos[0], o.pos[1], o.pos[2]);
      o.av.group.rotation.y = o.rot;
      // talking: the game drives this from the voice level; here the script sets how hard, and it wobbles like speech
      o.av.speaking = o.talk ? o.talk * (0.7 + 0.3 * Math.sin(clock * 9 + o.rot * 3)) : 0;
      o.av.update(dt, moving);
      o.av.tag.visible = tagsOn && !!o.tag && Math.hypot(o.pos[0] - camera.position.x, o.pos[2] - camera.position.z) > 3;
      if (o.av.bubble) o.av.bubble.visible = true;
    }
  }
  let tagsOn = false;

  /** Everyone who watches the floor (judge, jury, witnesses, gallery) turns to look at `id`; null = back to normal. */
  function watch(id) {
    const f = id ? P(id) : null;
    for (const o of people.values()) {
      o.face = null;
      if (!f || o === f || !o.spot || o.id === "steno") continue;
      const at = f.path.length ? f.path[f.path.length - 1] : f.pos;
      const a = Math.atan2(at[0] - o.pos[0], at[2] - o.pos[2]);
      if (o.id === "judge") o.face = Math.max(-0.6, Math.min(0.6, a));
      else if (o.id.startsWith("jury") || o.id.startsWith("wit") || o.id.startsWith("crowd") || o.id === "bailiff") o.face = a;
    }
  }

  /** Back to the start: everyone in their seat, nobody talking, stunned, cuffed or a joey, boards showing the case. */
  function reset() {
    for (const o of people.values()) {
      place(o.id);
      o.face = null; o.talk = 0;
      o.av.act = null;
      o.av.setStunned(0); o.av.setCuffed(false); o.av.setJoey(false); o.av.setLean(null);
      if (o.av.sign) o.av.sign.until = 0;
      o.av.setFace(o.av.baseFace);
    }
    for (const f of flying) scene.remove(f.m);
    flying.length = 0;
    if (bigGavel) bigGavel.visible = false;
    tagsOn = false;
  }

  // ---- The two display boards -----------------------------------------------------------------------------------------------
  /** Left board: the case. what = { top, title, sub } */
  function caseBoard(what) {
    const draw = () => court.screen2.redraw((g, w, h) => drawBoard(g, w, h, { kind: "case", ...what }, draw));
    draw();
  }
  /** Right board: the latest exhibit. card = { icon, title, note }, or null for "No evidence yet". */
  function exhibitBoard(card, letter = "A", struck = false) {
    const what = card ? { kind: "exhibit", card, letter, struck } : { kind: "case", top: "EXHIBITS", title: "No evidence yet", sub: "The lawyers' exhibits go up here." };
    const draw = () => court.screen.redraw((g, w, h) => drawBoard(g, w, h, what, draw));
    draw();
  }

  // ---- Things that fly: paper balls, the big bonk gavel, a puff of smoke for the joey wand --------------------------------------
  const flying = [];
  const ballGeo = new THREE.IcosahedronGeometry(0.12, 0);
  const ballMat = new THREE.MeshStandardMaterial({ color: "#e9e3d4", roughness: 0.95, flatShading: true });
  const headOf = o => V(o.pos[0], o.pos[1] + (o.av.joey ? 0.6 : o.av.seated ? 1.25 : 1.6), o.pos[2]);
  /** A screwed-up paper ball, thrown in an arc from one person to another; a hit makes them flinch and see stars. */
  function throwBall(from, to, onHit) {
    const a = P(from), b = P(to);
    a.av.do("point", 0.6);
    const m = new THREE.Mesh(ballGeo, ballMat);
    scene.add(m);
    const start = headOf(a); start.y += 0.2;
    flying.push({ m, from: start, to: b, t: 0, dur: 0.75, spin: 9, onHit });
  }
  let bigGavel = null;
  /** The judge's bonk: a giant gavel appears over someone's head and comes down. hard = the held-down big one. */
  function bonk(id, hard = false) {
    const t = P(id);
    P("judge").av.do("gavel", 0.7);
    if (!bigGavel) {
      const g = new THREE.Group(), pivot = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: "#6b4226", roughness: 0.65 });
      const band = new THREE.MeshStandardMaterial({ color: "#b08d44", roughness: 0.5 });
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.55, 10), wood); handle.position.x = 0.28; handle.rotation.z = Math.PI / 2;
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.26, 16), wood); head.position.x = 0.58;
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.04, 16), band); ring.position.x = 0.58;
      pivot.add(handle, head, ring); g.add(pivot);
      pivot.position.x = -0.58;
      scene.add(g);
      bigGavel = g;
    }
    bigGavel.visible = true;
    bigGavel.scale.setScalar(hard ? 1.5 : 1);
    bigGavel.userData = { t: 0, on: t };
    later(0.33, () => { sfx(hard ? "gavel3" : "gavel"); t.av.do("shake", hard ? 1.4 : 0.8); t.av.setStunned(hard ? 3 : 2); });
  }
  /** A puff of smoke (the bailiff's wand). */
  function poof(id) {
    const p = headOf(P(id));
    const mat = new THREE.MeshStandardMaterial({ color: "#efe6d2", roughness: 1, transparent: true, opacity: 0.9, depthWrite: false });
    const puffs = [];
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), mat);
      m.position.set(p.x, p.y - 0.4, p.z);
      m.userData.v = V((Math.random() - 0.5) * 1.6, Math.random() * 1.2, (Math.random() - 0.5) * 1.6);
      scene.add(m); puffs.push(m);
    }
    flying.push({ puffs, mat, a: 0 });
  }
  function stepFlying(dt) {
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i];
      if (f.puffs) {
        f.a += dt;
        for (const m of f.puffs) { m.position.addScaledVector(m.userData.v, dt); m.scale.setScalar(1 + f.a * 2); }
        f.mat.opacity = Math.max(0, 0.9 - f.a * 1.4);
        if (f.a > 0.7) { for (const m of f.puffs) { scene.remove(m); m.geometry.dispose(); } flying.splice(i, 1); }
        continue;
      }
      f.t += dt / f.dur;
      const to = headOf(f.to), k = Math.min(1, f.t);
      f.m.position.lerpVectors(f.from, to, k);
      f.m.position.y += Math.sin(k * Math.PI) * (0.6 + f.from.distanceTo(to) * 0.08);
      f.m.rotation.x += dt * f.spin; f.m.rotation.y += dt * f.spin * 0.7;
      if (f.t >= 1) {
        scene.remove(f.m);
        flying.splice(i, 1);
        f.to.av.do("shake", 0.7);
        sfx("click");
        if (f.onHit) f.onHit();
      }
    }
    if (bigGavel && bigGavel.visible) {
      const g = bigGavel, u = (g.userData.t += dt) / 0.5;
      if (u >= 1.2) g.visible = false;
      else {
        const p = headOf(g.userData.on);
        g.position.set(p.x, p.y + 0.5 * g.scale.x, p.z);
        g.rotation.z = u < 0.55 ? -1.2 + u / 0.55 * 0.2 : u < 0.75 ? -1.0 + (u - 0.55) / 0.2 * 1.9 : 0.9;
      }
    }
  }

  // ---- Camera ------------------------------------------------------------------------------------------------------------------
  // A shot is { pos, look, fov }. cut() jumps to one (or glides there over `glide` seconds), then pushes in slowly:
  // over `secs` the camera moves `push` of the way towards what it looks at and the lens tightens, so even a still
  // moment feels like a camera operator zooming in on the action.
  const cam = { shot: null, t: 0, from: null, glide: 0, push: 0.12, secs: 6, look: V(0, 1.4, -5), fov: 50 };
  function shotOf(s) {
    if (typeof s === "string") s = SHOTS[s] || SHOTS.wide;
    if (s.on) return closeOn(s.on, s);
    return { pos: V(...s.pos), look: V(...s.look), fov: s.fov || 45 };
  }
  /** A close-up on one person, from in front of them: d metres away, `side` to their left (+) or right (-), `up` above
   *  their head height. sign = frame a held-up sign over the head too. */
  function closeOn(id, { d = 2.3, side = 0.5, up = 0.3, fov = 38, sign = false, lift = 0 } = {}) {
    const o = P(id);
    const at = o.path.length ? o.path[o.path.length - 1] : o.pos;
    const r = o.path.length ? o.spot.rot : o.face ?? o.spot.rot;
    const seated = o.path.length ? !!o.spot.seat : o.av.seated;
    const head = at[1] + (o.av.joey ? 0.55 : seated ? 1.2 : 1.55) + lift;
    const fx = Math.sin(r), fz = Math.cos(r);
    const look = V(at[0], head + (sign ? 0.5 : -0.12), at[2]);
    return { pos: V(at[0] + fx * d + fz * side, head + up, at[2] + fz * d - fx * side), look, fov };
  }
  function cut(s, { glide = 0, push = 0.12, secs = 6 } = {}) {
    cam.from = glide ? { pos: camera.position.clone(), look: cam.look.clone(), fov: camera.fov } : null;
    cam.shot = shotOf(s); cam.t = 0; cam.glide = glide; cam.push = push; cam.secs = secs;
  }
  let punch = 0;
  function stepCamera(dt) {
    const s = cam.shot;
    if (!s) return;
    cam.t += dt;
    const k = ease(Math.min(1, cam.t / cam.secs));
    // the push-in: along the line of sight, and a little tighter on the lens
    const pos = s.pos.clone().lerp(s.look, cam.push * k);
    const fov = s.fov * (1 - cam.push * 0.35 * k);
    // a slow handheld drift so it never looks frozen
    const dr = 0.06, t = clock;
    pos.add(V(Math.sin(t * 0.21) * dr, Math.sin(t * 0.17) * dr * 0.4, Math.cos(t * 0.19) * dr * 0.6));
    if (cam.from && cam.t < cam.glide) {
      const g = ease(cam.t / cam.glide);
      camera.position.lerpVectors(cam.from.pos, pos, g);
      cam.look.lerpVectors(cam.from.look, s.look, g);
      camera.fov = cam.from.fov + (fov - cam.from.fov) * g;
    } else {
      camera.position.copy(pos);
      cam.look.copy(s.look);
      camera.fov = fov;
    }
    camera.fov += punch;
    punch *= Math.max(0, 1 - dt * 3);
    camera.lookAt(cam.look);
    camera.updateProjectionMatrix();
  }

  // ---- Little timers on the demo's own clock (so stopping the demo stops them too) ----------------------------------------------
  let clock = 0;
  let timers = [];
  function later(secs, fn) { timers.push({ at: clock + secs, fn }); }
  function stepTimers() {
    const due = timers.filter(t => t.at <= clock);
    if (!due.length) return;
    timers = timers.filter(t => t.at > clock);
    for (const t of due) t.fn();
  }

  // ---- Sound effects: the game's own (sounds.js), quiet under the voice -------------------------------------------------------
  let sounds = null;
  function sfx(name) { if (sounds) sounds.play(name); }

  // ---- The loop --------------------------------------------------------------------------------------------------------------
  // Runs only while the demo plays and is on screen. render() draws one frame (for tests and the paused picture).
  let running = false, alive = true, last = 0, onScreen = true;
  const io = new IntersectionObserver(es => { onScreen = es.some(e => e.isIntersecting); });
  io.observe(canvas);
  function tick(now) {
    if (!alive || !running) return;
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    step(dt);
    if (onScreen && !document.hidden) renderer.render(scene, camera);
  }
  function step(dt) {
    clock += dt;
    stepTimers();
    stepPeople(dt);
    stepFlying(dt);
    stepCamera(dt);
  }
  reset();
  cut("wide", { push: 0 });
  step(0.016);

  return {
    people, P, SHOTS, SPOTS, sounds: () => sounds,
    /** Start/stop the frame loop. */
    run(on) { if (on === running) return; running = on; last = 0; if (on) requestAnimationFrame(tick); },
    /** Turn the court's sound effects on (needs a click first) at a volume under the voice. */
    async sound(makeSounds, vol = 0.4) {
      if (!sounds) { sounds = makeSounds(); }
      await sounds.start();
      sounds.setVolume(vol);
    },
    render() { renderer.render(scene, camera); },
    step, reset, place, walk, watch, cut, later, sfx, caseBoard, exhibitBoard, throwBall, bonk, poof,
    /** Name tags (role labels) over everyone: on for the "who's who" bits. */
    tags(on) { tagsOn = !!on; },
    /** How hard someone is talking, 0 = quiet. */
    talk(id, k = 0.8) { P(id).talk = k; },
    hush() { for (const o of people.values()) o.talk = 0; },
    act(id, kind, dur) { P(id).av.do(kind, dur); },
    face(id, kind, hold = 3) { P(id).av.setFace(kind, hold); },
    say(id, text) { P(id).av.say(text); },
    sign(id, text, secs = 4) { P(id).av.showSign(text, secs); },
    lean(id, v) { P(id).av.setLean(v); },
    stun(id, secs = 2) { P(id).av.setStunned(secs); },
    cuffs(id, on = true) { P(id).av.setCuffed(on); },
    joey(id, on = true) { P(id).av.setJoey(on); },
    /** Stand up from a seat (All rise!) or sit back down, without moving. */
    stand(id, up = true) { const o = P(id); if (o.spot && o.spot.seat) o.av.seated = !up; },
    punch(k = -6) { punch = k; },
    dispose() {
      alive = false; running = false;
      ro.disconnect(); io.disconnect();
      if (sounds) sounds.stop();
      for (const o of people.values()) o.av.dispose && o.av.dispose();
      renderer.dispose();
    },
  };
}
