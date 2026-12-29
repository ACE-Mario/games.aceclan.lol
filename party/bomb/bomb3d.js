// ACE Bomb Squad in 3D (optional; the flat bomb in bomb.js stays the default and the fallback). The Defuser (and anyone
// watching) gets the bomb as a real object on a workbench under a desk lamp: a painted case with the modules set into its
// front and back, the stamp label, power cells and stickers on its sides and the antenna on top. Drag to turn it, tap a
// module to lean in, then tap its parts: cut cables, press keys, flip switches, turn the wheel and the dial, pull fuses,
// plug leads. Every part sends the same move as the 2D module (bomb.js); the server (server/games/bomb.py) checks it.
//
// The bench, wall and lamp are baked (court/bake.js), the case and modules are lit by three live lights only.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { propKit } from "../senseless/propkit.js?v=20261224p";
import { makeBaker, withBake, fixNormals, guardMaterials } from "../court/bake.js?v=20261223b";
import * as TX from "../court/textures.js?v=20261223a";

const K = propKit(THREE);
const MOBILE = matchMedia("(pointer: coarse)").matches;
const M = 1;                // a module is 1 x 1 (a 10 cm square, if you like)
const GAP = 0.1;
const DEPTH = 1.15;         // the case, front to back
const BENCH_Y = 0;          // the bench top; the case stands on it
const CASE_PAINT = { steel: "#7b828c", olive: "#6c7536", navy: "#2e4675", orange: "#cf7330" };

export function webglOK() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

// ---- shared bits -----------------------------------------------------------------------------------------------------
const geoCache = new Map();
function geo(key, make) { if (!geoCache.has(key)) { const g = make(); g.userData.shared = true; geoCache.set(key, g); } return geoCache.get(key); }
const matCache = new Map();
function mat(key, make) { if (!matCache.has(key)) { const m = make(); m.userData.shared = true; matCache.set(key, m); } return matCache.get(key); }
const paint = (c, rough = 0.62, metal = 0.08) => mat("p" + c + rough + metal, () => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal }));
const glowM = (c, k = 1) => mat("g" + c + k, () => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }));
const HIT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
HIT.userData.shared = true;

/** A flat screen or label: a plane with a canvas texture drawn by draw(g, w, h). Self-lit (screens) or lit (paper). */
function screen(w, h, px, draw, { lit = false, k = 0.92 } = {}) {
  const ph = Math.round(px * h / w);
  const t = K.canvasTex(px, ph, draw);
  // transparent, so a label drawn on a clear canvas shows the key cap under it
  const m = lit ? new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, transparent: true }) : new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(k, k, k), transparent: true });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.own = true;
  mesh.redraw = fn => t.redraw(fn);
  return mesh;
}
const LCD_BG = "#0d1410", LCD_ON = "#9fe3a8", LED_RED = "#ff4a3a", AMBER = "#ffb347";
/** Set g.font to `font`, shrunk so `text` fits inside w x h (with a margin). */
function fitFont(g, font, text, w, h, fw = 0.9, fh = 0.82) {
  const size = +(font.match(/(\d+(?:\.\d+)?)px/) || [0, 40])[1];
  let k = Math.min(size, h * fh);
  g.font = font.replace(/\d+(?:\.\d+)?px/, k + "px");
  const mw = g.measureText(text).width;
  if (mw > w * fw) { k *= w * fw / mw; g.font = font.replace(/\d+(?:\.\d+)?px/, k + "px"); }
  return k;
}
function lcd(text, { bg = LCD_BG, fg = LCD_ON, font = "700 72px 'Courier New', monospace", ghost = null } = {}) {
  return (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.textAlign = "center"; g.textBaseline = "middle"; fitFont(g, font, ghost || text, w, h);
    if (ghost) { g.fillStyle = "rgba(255,255,255,0.07)"; g.fillText(ghost, w / 2, h / 2 + 4); }
    g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 4);
  };
}
function textDraw(text, { bg = null, fg = "#e9e4d8", font = "700 48px Rajdhani, 'Arial Narrow', sans-serif", align = "center" } = {}) {
  return (g, w, h) => {
    g.clearRect(0, 0, w, h);
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = fg; fitFont(g, font, text, w, h); g.textAlign = align; g.textBaseline = "middle";
    g.fillText(text, align === "left" ? 8 : w / 2, h / 2 + 2);
  };
}

export function mount({ root, send, sound, pics, clock, ventLeft, onFocus }) {
  const { RUNES, COLOUR, wavePath } = pics;
  const col = c => COLOUR[c] || c;
  const wrap = document.createElement("div");
  wrap.className = "b3-view";
  wrap.innerHTML = `<canvas class="b3-canvas"></canvas>
    <div class="b3-bar">
      <button type="button" class="b3-btn" data-b3="back" hidden><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg><span>Whole bomb</span></button>
      <button type="button" class="b3-btn" data-b3="prev" hidden aria-label="Previous module"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
      <span class="b3-where"></span>
      <button type="button" class="b3-btn" data-b3="next" hidden aria-label="Next module"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
      <button type="button" class="b3-btn" data-b3="turn"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4"/></svg><span>Turn over</span></button>
    </div>
    <div class="b3-hint"></div>`;
  root.appendChild(wrap);
  const canvas = wrap.querySelector("canvas"), whereEl = wrap.querySelector(".b3-where"), hintEl = wrap.querySelector(".b3-hint");
  let alive = true;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  } catch (e) { wrap.remove(); return null; }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const dprMax = () => Math.min(MOBILE ? 2 : 1.5, devicePixelRatio || 1);
  const gfx = { scale: 1, slow: 0, fast: 0 };
  renderer.setPixelRatio(dprMax());
  let glLost = false;
  canvas.addEventListener("webglcontextlost", e => {
    e.preventDefault(); glLost = true;
    const m = document.createElement("div");
    m.className = "b3-lost";
    m.innerHTML = "<b>The 3D bomb stopped</b><span>Your browser reset its graphics. Switch to the 2D bomb (button at the top), or reload: your seat is kept.</span>";
    wrap.appendChild(m);
  });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#15110d");
  const camera = new THREE.PerspectiveCamera(36, 1.6, 0.05, 60);
  scene.add(new THREE.HemisphereLight("#ffe9d0", "#2c2016", 0.85));
  const key = new THREE.DirectionalLight("#ffe2bc", 1.6); key.position.set(-2.5, 5, 4); scene.add(key);
  const fill = new THREE.DirectionalLight("#c9d8ff", 0.35); fill.position.set(4, 2, -3); scene.add(fill);

  // ---- the workshop: bench, pegboard, desk lamp (baked) -----------------------------------------------------------------
  const LAMP = [-3.2, 3.6, 1.2];
  (function buildBench() {
    const B = K.builder(), T = K.T;
    const oakM = TX.oak("mid"), oakD = TX.oak("dark"), pl = TX.plaster();
    const tex = (t, rx = 1, ry = rx) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
    const std = o => withBake(new THREE.MeshStandardMaterial(o));
    const mats = {
      top: std({ map: tex(oakM.map, 2, 1), bumpMap: tex(oakM.bump, 2, 1), bumpScale: 0.4, roughness: 0.7 }),
      dark: std({ map: oakD.map, roughness: 0.7 }),
      peg: std({ color: "#8a6e4e", roughness: 0.9 }),
      wall: std({ map: tex(pl.map, 3, 1.5), roughness: 0.95, color: "#b9ab98" }),
      steel: std({ color: "#55585e", roughness: 0.45, metalness: 0.6 }),
      handle: std({ color: "#8c2f24", roughness: 0.6 }),
      handle2: std({ color: "#c9952e", roughness: 0.6 }),
      shade: std({ color: "#2f4a3c", roughness: 0.55, metalness: 0.2, side: THREE.DoubleSide }),
      mat: std({ color: "#2d4a3a", roughness: 0.95 }),
      paper: std({ color: "#ece4d2", roughness: 0.95 }),
    };
    B.add("top", K.rbox(14, 0.3, 6, 0.04, 2, 0.8), T(0, BENCH_Y - 0.15, 0));
    B.add("dark", K.rbox(14, 0.6, 0.2, 0.03, 2, 0.8), T(0, BENCH_Y - 0.6, 2.9));
    B.add("mat", K.rbox(6.4, 0.03, 4.0, 0.012, 1, 0.5), T(0.2, BENCH_Y + 0.015, 0.2));
    B.add("wall", new THREE.PlaneGeometry(22, 12, 22, 12), T(0, 5, -3.2));
    B.add("peg", K.rbox(9, 4.2, 0.08, 0.03, 2, 0.6), T(0, 2.6, -3.1));
    // pegboard holes and hung tools (pliers, screwdrivers, a spanner, a reel of wire)
    for (let x = -4.2; x <= 4.2; x += 0.35) for (let y = 0.8; y <= 4.5; y += 0.35) B.add("dark", new THREE.CylinderGeometry(0.03, 0.03, 0.02, 6).rotateX(Math.PI / 2), T(x, y, -3.05));
    [[-3.4, "handle"], [-2.9, "handle2"], [-2.4, "handle"]].forEach(([x, h]) => {
      B.add("steel", K.cyl(0.035, 0.7, 8), T(x, 3.3, -3.0));
      B.add(h, K.rbox(0.16, 0.55, 0.16, 0.05, 2, 0.4), T(x, 2.75, -3.0));
    });
    B.add("steel", K.rbox(0.16, 1.4, 0.05, 0.03, 2, 0.4), T(2.6, 3.0, -3.0, 0, 0, 0.3));
    B.add("steel", new THREE.TorusGeometry(0.28, 0.07, 8, 20), T(2.42, 3.7, -3.0));
    B.add("handle2", K.cyl(0.42, 0.25, 24).rotateX(Math.PI / 2), T(3.7, 2.4, -2.95));
    B.add("handle", new THREE.TorusGeometry(0.42, 0.06, 8, 24), T(3.7, 2.4, -2.82));
    // a clipboard with a "manual" the Defuser can't read (it's for the Experts) and a coil of spare wire on the bench
    B.add("dark", K.rbox(1.3, 0.04, 1.7, 0.02, 1, 0.5), T(4.3, BENCH_Y + 0.02, 0.9, 0, 0.35, 0));
    B.add("paper", K.rbox(1.15, 0.02, 1.45, 0.005, 1, 0.5), T(4.3, BENCH_Y + 0.05, 0.92, 0, 0.35, 0));
    B.add("handle", new THREE.TorusGeometry(0.32, 0.05, 8, 28).rotateX(Math.PI / 2), T(-4.1, BENCH_Y + 0.05, 1.0));
    B.add("handle2", new THREE.TorusGeometry(0.22, 0.05, 8, 28).rotateX(Math.PI / 2), T(-4.1, BENCH_Y + 0.12, 1.0));
    // the desk lamp: base, two arms, shade
    const [lx, ly, lz] = LAMP;
    B.add("steel", K.cyl(0.42, 0.1, 24, 0.02), T(lx - 0.6, BENCH_Y + 0.05, lz - 1.6));
    B.add("steel", K.cyl(0.04, 2.2, 8), T(lx - 0.6, BENCH_Y + 1.1, lz - 1.6, 0.25, 0, 0.1));
    B.add("steel", K.cyl(0.035, 2.0, 8), T(lx - 0.25, ly + 0.25, lz - 0.85, 1.05, 0, -0.35));
    B.add("shade", K.lathe([[0.06, 0.32], [0.14, 0.3], [0.46, 0], [0.48, -0.04]], 28), T(lx, ly, lz, 0.5, 0, -0.5));
    const meshes = B.meshes(mats, { dark: 1.2, top: 0 });
    const baker = makeBaker({
      lights: [{ p: [lx + 0.2, ly - 0.25, lz], color: "#ffd8a6", k: 4.2, range: 12, r0: 3.2, down: 0.55 },
        { p: [3.5, 4.5, 2.5], color: "#c9d6f0", k: 0.8, range: 10, r0: 3, down: 0.3 }],
      boxes: [], room: { min: [-11, -1, -3.2], max: [11, 11, 8] }, sky: "#ffe2c0", ground: "#3a2616", skyK: 0.12, groundK: 0.05,
    });
    for (const mesh of Object.values(meshes)) { fixNormals(mesh); baker.bakeMesh(mesh, { aoK: 0.7 }); scene.add(mesh); }
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 10), glowM("#ffe8c0", 1.3));
    bulb.position.set(lx + 0.08, ly - 0.1, lz + 0.05);
    scene.add(bulb);
  })();

  // ---- the bomb ------------------------------------------------------------------------------------------------------------
  const spinner = new THREE.Group();      // turned by the player
  const bombG = new THREE.Group();        // the case and its modules, centred
  spinner.add(bombG);
  scene.add(spinner);
  let yaw = -0.35, pitch = 0.32, yawWant = yaw, pitchWant = pitch;
  let caseKey = "", caseSize = { w: 3, h: 2.2 }, slots = [], slotGroups = new Map(), slotKeys = new Map();
  const typed = {};          // slot -> digits typed on a keypad
  let plugPick = {};         // slot -> plug picked on a patch panel
  let st = null, lastStrikes = null;
  const live = [];           // things to animate each frame: { fn }
  let timerScreen = null, ventScreen = null, timerText = "";

  function disposeTree(g) {
    g.traverse(o => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      const ms = !o.material ? [] : Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) if (!m.userData.shared) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }

  function buildCase(b) {
    disposeTree(bombG);
    bombG.clear();
    slotGroups = new Map(); slotKeys = new Map();
    const list = ["timer", ...b.mods.map((_, i) => i), ...(b.vent ? ["vent"] : [])];
    const front = list.slice(0, Math.min(list.length, list.length > 6 ? 6 : list.length));
    const back = list.slice(front.length);
    const colsOf = n => (n <= 3 ? n : n === 4 ? 2 : 3);
    const cols = Math.max(colsOf(front.length), back.length ? colsOf(back.length) : 0);
    const rows = Math.max(Math.ceil(front.length / colsOf(front.length)), back.length ? Math.ceil(back.length / colsOf(back.length)) : 0);
    const W = cols * (M + GAP) + 0.34, H = rows * (M + GAP) + 0.34;
    caseSize = { w: W, h: H, cols, rows };
    const c = b.casing;
    const paintM = new THREE.MeshStandardMaterial({ color: CASE_PAINT[c.casing] || "#777", roughness: 0.58, metalness: 0.15 });
    const shell = new THREE.Mesh(K.rbox(W, H, DEPTH, 0.09, 3, 0.5), paintM);
    shell.position.y = H / 2;
    bombG.add(shell);
    // rubber corner bumpers, a carry handle on each side, screws
    const rubber = paint("#1e1f22", 0.85, 0);
    for (const sx of [-1, 1]) for (const sy of [0, 1]) for (const sz of [-1, 1]) {
      const bump = new THREE.Mesh(geo("bumper", () => K.rbox(0.26, 0.26, 0.26, 0.08, 2, 1)), rubber);
      bump.position.set(sx * (W / 2 - 0.08), sy * H + (sy ? -0.08 : 0.08), sz * (DEPTH / 2 - 0.08));
      bombG.add(bump);
    }
    for (const sx of [-1, 1]) {
      const h = new THREE.Mesh(geo("handle", () => new THREE.TorusGeometry(0.22, 0.045, 8, 20, Math.PI)), paint("#2a2c30", 0.5, 0.5));
      h.rotation.set(0, 0, -Math.PI / 2 * sx);
      h.position.set(sx * (W / 2 + 0.005), H * 0.7, 0);
      bombG.add(h);
    }
    // stamp label on top, power cells on the left side, stickers on the right side, antenna on top
    const stamp = screen(1.05, 0.38, 384, (g, w, h) => {
      g.fillStyle = "#f3efe3"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#6b6455"; g.font = "700 30px Rajdhani, sans-serif"; g.textAlign = "left"; g.textBaseline = "top"; g.fillText("STAMP", 14, 8);
      g.fillStyle = "#15130f"; g.textAlign = "center"; g.textBaseline = "middle"; fitFont(g, "700 80px 'Courier New', monospace", c.stamp + "  ", w, h * 0.7); g.fillText(c.stamp, w / 2, h * 0.62);
    }, { lit: true });
    stamp.rotation.x = -Math.PI / 2; stamp.rotation.z = 0.04;
    stamp.position.set(-W * 0.18, H + 0.003, 0.05);
    bombG.add(stamp);
    for (let k = 0; k < c.cells; k++) {
      const cell = new THREE.Group();
      const bodyM = new THREE.Mesh(geo("cell", () => K.cyl(0.085, 0.42, 16, 0.01).rotateZ(Math.PI / 2)), paint("#2f8f55", 0.6));
      const capM = new THREE.Mesh(geo("cellcap", () => K.cyl(0.087, 0.1, 16, 0.01).rotateZ(Math.PI / 2)), paint("#c9c9c4", 0.4, 0.6));
      capM.position.x = 0.25;
      const tip = new THREE.Mesh(geo("celltip", () => K.cyl(0.03, 0.05, 10).rotateZ(Math.PI / 2)), paint("#c9c9c4", 0.4, 0.6));
      tip.position.x = 0.32;
      cell.add(bodyM, capM, tip);
      // lying along z on the left side
      cell.rotation.y = Math.PI / 2;
      cell.position.set(-W / 2 - 0.09, 0.32 + k * 0.22, 0);
      bombG.add(cell);
    }
    if (!c.cells) {
      const none = screen(0.6, 0.16, 256, textDraw("NO CELLS", { fg: "rgba(255,255,255,0.55)" }), { lit: true });
      none.rotation.y = -Math.PI / 2; none.position.set(-W / 2 - 0.002, H / 2, 0);
      bombG.add(none);
    }
    c.stickers.forEach((sc, k) => {
      const dot = new THREE.Mesh(geo("sticker", () => K.cyl(0.12, 0.012, 24).rotateZ(Math.PI / 2)), paint(col(sc), 0.7));
      dot.position.set(W / 2 + 0.006, H * 0.35 + k * 0.32, (k % 2 ? -0.18 : 0.18));
      const ring = new THREE.Mesh(geo("stickerRing", () => new THREE.TorusGeometry(0.12, 0.014, 6, 24).rotateY(Math.PI / 2)), paint("#f1eee6", 0.7));
      ring.position.copy(dot.position).add(new THREE.Vector3(0.006, 0, 0));
      bombG.add(dot, ring);
    });
    if (c.antenna) {
      const rod = new THREE.Mesh(geo("rod", () => K.cyl(0.025, 1.0, 8)), paint("#b8bcc2", 0.35, 0.8));
      rod.position.set(W / 2 - 0.35, H + 0.5, -DEPTH / 2 + 0.25);
      const base = new THREE.Mesh(geo("rodBase", () => K.cyl(0.08, 0.08, 14, 0.01)), paint("#2a2c30", 0.5, 0.5));
      base.position.set(W / 2 - 0.35, H + 0.04, -DEPTH / 2 + 0.25);
      const tipM = new THREE.Mesh(geo("rodTip", () => new THREE.SphereGeometry(0.06, 14, 10)), new THREE.MeshBasicMaterial({ color: "#d8382a" }));
      tipM.position.set(W / 2 - 0.35, H + 1.02, -DEPTH / 2 + 0.25);
      bombG.add(rod, base, tipM);
      live.push({ fn: t => { tipM.material.color.setScalar(1); tipM.material.color.set(Math.floor(t * 1.6) % 2 ? "#d8382a" : "#5a1a14"); } });
    }
    // module slots on the faces
    slots = [];
    const place = (list, face) => {
      const cn = colsOf(list.length), rn = Math.ceil(list.length / cn);
      list.forEach((slot, k) => {
        const cx = (k % cn - (cn - 1) / 2) * (M + GAP), cy = H / 2 + ((rn - 1) / 2 - Math.floor(k / cn)) * (M + GAP);
        const g = new THREE.Group();
        g.position.set(face ? -cx : cx, cy, face ? -DEPTH / 2 - 0.001 : DEPTH / 2 + 0.001);
        if (face) g.rotation.y = Math.PI;
        // a recess frame round the slot
        const frame = new THREE.Mesh(geo("frame", () => K.rbox(M + 0.05, M + 0.05, 0.04, 0.015, 1, 1)), paint("#16171a", 0.7, 0.2));
        frame.position.z = -0.012;
        g.add(frame);
        const inner = new THREE.Group();
        inner.position.z = 0.01;
        g.add(inner);
        bombG.add(g);
        slots.push({ slot, face, g, inner, cx, cy });
        slotGroups.set(String(slot), inner);
      });
    };
    place(front, 0);
    if (back.length) place(back, 1);
  }

  // ---- module models ------------------------------------------------------------------------------------------------------
  const plateG = () => geo("plate", () => K.rbox(M - 0.02, M - 0.02, 0.06, 0.03, 2, 1));
  const keyG = (w, h) => geo("key" + w + h, () => K.rbox(w, h, 0.07, 0.022, 2, 1));
  function header(g, name, solved, stripes) {
    const hd = screen(M - 0.08, 0.1, 384, (c, w, h) => {
      c.fillStyle = "#121316"; c.fillRect(0, 0, w, h);
      if (stripes) for (let x = -h; x < w * 0.55; x += 36) { c.fillStyle = "#e6b422"; c.beginPath(); c.moveTo(x, h); c.lineTo(x + 18, h); c.lineTo(x + 18 + h, 0); c.lineTo(x + h, 0); c.fill(); }
      c.fillStyle = stripes ? "#121316" : "transparent";
      if (stripes) c.fillRect(6, 6, 190, h - 12);
      c.fillStyle = "#e9e4d8"; c.font = "700 32px Rajdhani, sans-serif"; c.textBaseline = "middle"; c.textAlign = "left";
      c.fillText(name.toUpperCase(), 14, h / 2 + 2);
    });
    hd.position.set(-0.04, 0.43, 0.035);
    g.add(hd);
    const led = new THREE.Mesh(geo("led", () => new THREE.SphereGeometry(0.03, 12, 8)), solved ? glowM("#3ad66e", 1.1) : glowM("#5a1712", 1));
    led.position.set(0.42, 0.43, 0.045);
    g.add(led);
  }
  function btn(g, x, y, w, h, label, act, { color = "#d8d2c4", fg = "#24221e", font = "700 40px Rajdhani, sans-serif", depth = 0.04 } = {}) {
    const cap = new THREE.Mesh(keyG(w, h), paint(color, 0.68));
    cap.position.set(x, y, depth);
    cap.userData.act = act;
    cap.userData.press = true;
    g.add(cap);
    if (label != null) {
      const t = screen(w * 0.92, h * 0.8, Math.max(128, Math.round(640 * w)), textDraw(label, { fg, font: font.replace(/\d+px/, "400px") }), { lit: true });
      t.position.set(0, 0, 0.0355);
      t.raycast = () => {};
      cap.add(t);
    }
    return cap;
  }
  function plate(g, solved) {
    const p = new THREE.Mesh(plateG(), paint(solved ? "#3b4a3e" : "#3a3e45", 0.72, 0.1));
    g.add(p);
  }
  function hitBox(g, x, y, w, h, act) {
    const m = new THREE.Mesh(geo("hit" + w + "," + h, () => new THREE.BoxGeometry(w, h, 0.12)), HIT);
    m.position.set(x, y, 0.06);
    m.userData.act = act;
    g.add(m);
    return m;
  }

  function buildModule(slot, m, g) {
    const i = slot;
    const name = (st.moduleNames || {})[m.type] || m.type;
    plate(g, m.solved);
    header(g, name, m.solved);
    switch (m.type) {
      case "cables": {
        const n = m.cables.length;
        for (const x of [-0.39, 0.39]) {
          const bar = new THREE.Mesh(geo("postbar", () => K.rbox(0.07, 0.78, 0.05, 0.02, 1, 1)), paint("#121316", 0.6));
          bar.position.set(x, -0.06, 0.05); g.add(bar);
        }
        m.cables.forEach((c, k) => {
          const y = 0.28 - (k + 0.5) * (0.7 / n);
          const bend = (k % 2 ? -1 : 1) * 0.04;
          const cm = paint(col(c), 0.55);
          const cut = m.cut.includes(k);
          const curve = (a, b) => new THREE.CatmullRomCurve3([new THREE.Vector3(a, y, 0.06), new THREE.Vector3(a + (b - a) * 0.35, y + bend, 0.13), new THREE.Vector3(a + (b - a) * 0.7, y + bend, 0.12), new THREE.Vector3(b, y + (cut ? -0.03 : 0), cut ? 0.1 : 0.06)]);
          if (!cut) {
            g.add(new THREE.Mesh(new THREE.TubeGeometry(curve(-0.38, 0.38), 24, 0.022, 8), cm));
          } else {
            g.add(new THREE.Mesh(new THREE.TubeGeometry(curve(-0.38, -0.08), 10, 0.022, 8), cm));
            g.add(new THREE.Mesh(new THREE.TubeGeometry(curve(0.38, 0.08), 10, 0.022, 8), cm));
            for (const x of [-0.08, 0.08]) { const end = new THREE.Mesh(geo("copper", () => K.cyl(0.012, 0.04, 6).rotateZ(Math.PI / 2)), paint("#c98a4a", 0.4, 0.7)); end.position.set(x + (x < 0 ? 0.02 : -0.02), y - 0.03, 0.1); g.add(end); }
          }
          for (const x of [-0.38, 0.38]) { const post = new THREE.Mesh(geo("post", () => K.cyl(0.03, 0.06, 10).rotateX(Math.PI / 2)), paint("#b9bcc0", 0.35, 0.7)); post.position.set(x, y, 0.08); g.add(post); }
          if (!cut) hitBox(g, 0, y, 0.7, Math.min(0.1, 0.7 / n * 0.9), { i, op: "cut", k });
        });
        break;
      }
      case "runes": {
        m.runes.forEach((r, k) => {
          const x = k % 2 ? 0.2 : -0.2, y = k < 2 ? 0.14 : -0.24;
          const at = m.done.indexOf(k);
          const cap = btn(g, x, y, 0.36, 0.34, null, { i, op: "press", k }, { color: at >= 0 ? "#b9d9b2" : "#e6dfcd" });
          const face = screen(0.3, 0.3, 160, (c, w, h) => {
            c.clearRect(0, 0, w, h);
            c.save(); c.translate(w * 0.1, h * 0.1); c.scale(w * 0.8 / 20, h * 0.8 / 20);
            c.strokeStyle = "#1d1b17"; c.lineWidth = 1.9; c.lineCap = "round"; c.lineJoin = "round"; c.fillStyle = "none";
            c.stroke(new Path2D(RUNES[r])); c.restore();
            if (at >= 0) { c.fillStyle = "#1f6b3a"; c.font = "700 34px Rajdhani, sans-serif"; c.textAlign = "right"; c.textBaseline = "bottom"; c.fillText(String(at + 1), w - 6, h - 2); }
          }, { lit: true });
          face.position.z = 0.0355; face.raycast = () => {};
          cap.add(face);
        });
        break;
      }
      case "word": case "math": {
        const disp = m.type === "word" ? m.word : `${m.sym} ${m.n}`;
        const s1 = screen(0.84, 0.2, 384, lcd(disp, { font: "700 84px 'Courier New', monospace" }));
        s1.position.set(0, 0.24, 0.04); g.add(s1);
        const code = typed[i] || "";
        const s2 = screen(0.5, 0.1, 256, lcd(code.padEnd(4, "_").split("").join(" "), { bg: "#101113", fg: AMBER, font: "700 64px 'Courier New', monospace" }));
        s2.position.set(0, 0.07, 0.04); g.add(s2);
        const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, "CLR", 0, "ENT"];
        keys.forEach((kk, n) => {
          const x = (n % 3 - 1) * 0.27, y = -0.06 - Math.floor(n / 3) * 0.115;
          const fn = typeof kk === "string";
          btn(g, x, y, 0.24, 0.095, String(kk), { i, key: String(kk) }, { color: fn ? "#3a3f47" : "#d8d2c4", fg: fn ? AMBER : "#24221e", font: `700 ${fn ? 46 : 60}px Rajdhani, sans-serif` });
        });
        break;
      }
      case "switches": {
        for (let k = 0; k < 5; k++) {
          const x = (k - 2) * 0.17;
          const on = m.lamps >> k & 1;
          const lamp = new THREE.Mesh(geo("lamp", () => new THREE.SphereGeometry(0.048, 14, 10)), on ? glowM(AMBER, 1.1) : paint("#3a3226", 0.5));
          lamp.position.set(x, 0.25, 0.06); g.add(lamp);
          const base = new THREE.Mesh(geo("swbase", () => K.rbox(0.12, 0.26, 0.04, 0.02, 1, 1)), paint("#121316", 0.6));
          base.position.set(x, -0.02, 0.05); g.add(base);
          const up = m.pos >> k & 1;
          const lever = new THREE.Mesh(geo("lever", () => K.rbox(0.06, 0.2, 0.06, 0.025, 2, 1).translate(0, 0.1, 0)), paint("#cfd2d6", 0.35, 0.6));
          lever.position.set(x, -0.02, 0.08); lever.rotation.x = up ? -0.55 : Math.PI + 0.55;
          g.add(lever);
          hitBox(g, x, -0.02, 0.15, 0.32, { i, op: "flip", k });
        }
        btn(g, 0, -0.34, 0.4, 0.14, "SET", { i, op: "set" });
        break;
      }
      case "radio": {
        const sc = screen(0.84, 0.32, 512, (c, w, h) => {
          c.fillStyle = "#08130c"; c.fillRect(0, 0, w, h);
          c.strokeStyle = "rgba(120,220,150,0.18)"; c.lineWidth = 2;
          for (let x = 0; x <= w; x += w / 4) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
          c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
          c.save(); c.scale(w / 120, h / 40);
          c.strokeStyle = "#7fe39a"; c.lineWidth = 1.6 * 120 / w * 2.2; c.lineJoin = "round";
          c.stroke(new Path2D(wavePath(m.shape, m.cycles))); c.restore();
        });
        sc.material.map.wrapS = THREE.RepeatWrapping;
        sc.position.set(0, 0.19, 0.04); g.add(sc);
        live.push({ g, fn: t => { sc.material.map.offset.x = (t * 0.25) % 1; } });
        const f = (3 + m.freqs[m.at] / 1000).toFixed(3);
        const fs = screen(0.46, 0.13, 256, lcd(f + " MHz", { bg: "#120d06", fg: AMBER, font: "700 50px 'Courier New', monospace" }));
        fs.position.set(0, -0.08, 0.04); g.add(fs);
        btn(g, -0.36, -0.08, 0.14, 0.13, "◀", { i, op: "tune", d: -1 });
        btn(g, 0.36, -0.08, 0.14, 0.13, "▶", { i, op: "tune", d: 1 });
        btn(g, 0, -0.33, 0.36, 0.14, "TX", { i, op: "tx" });
        break;
      }
      case "valve": {
        const lamp = new THREE.Mesh(geo("vlamp", () => new THREE.SphereGeometry(0.06, 14, 10)), glowM(col(m.lamp), 1));
        lamp.position.set(-0.3, 0.25, 0.07); g.add(lamp);
        const gauge = screen(0.42, 0.15, 256, lcd(`${m.pressure} PSI`, { bg: "#f0ebe0", fg: "#1a1814", font: "700 64px Rajdhani, sans-serif" }), { lit: true });
        gauge.position.set(0.14, 0.25, 0.04); g.add(gauge);
        const wheel = new THREE.Group();
        wheel.add(new THREE.Mesh(geo("wheelRim", () => new THREE.TorusGeometry(0.15, 0.025, 10, 32)), paint("#b8322a", 0.55)));
        for (let a = 0; a < 6; a++) { const sp = new THREE.Mesh(geo("spoke", () => K.cyl(0.012, 0.15, 6).translate(0, 0.075, 0)), paint("#b8322a", 0.55)); sp.rotation.z = a * Math.PI / 3; wheel.add(sp); }
        wheel.add(new THREE.Mesh(geo("hub", () => K.cyl(0.04, 0.05, 14).rotateX(Math.PI / 2)), paint("#3a3c40", 0.4, 0.6)));
        const knob = new THREE.Mesh(geo("knob", () => new THREE.SphereGeometry(0.03, 10, 8)), paint("#e0b043", 0.5));
        knob.position.y = 0.15; wheel.add(knob);
        wheel.position.set(0, -0.02, 0.08);
        wheel.rotation.z = -m.turn * Math.PI / 6;
        g.add(wheel);
        btn(g, -0.34, -0.02, 0.15, 0.14, "⟲", { i, op: "turn", d: -1 }, { font: "700 64px sans-serif" });
        btn(g, 0.34, -0.02, 0.15, 0.14, "⟳", { i, op: "turn", d: 1 }, { font: "700 64px sans-serif" });
        const t = m.turn;
        const tt = screen(0.7, 0.07, 320, textDraw(t === 0 ? "NOT TURNED" : `${Math.abs(t)} CLICK${Math.abs(t) === 1 ? "" : "S"} ${t < 0 ? "LEFT" : "RIGHT"}`, { fg: "#cfc9bb", font: "700 40px Rajdhani, sans-serif" }));
        tt.position.set(0, -0.22, 0.035); g.add(tt);
        btn(g, 0, -0.36, 0.4, 0.12, "SEAL", { i, op: "seal" });
        break;
      }
      case "stars": {
        const n = m.size, s = 0.72 / n;
        const starM = mat("starM", () => new THREE.MeshStandardMaterial({ map: K.canvasTex(64, 64, (c, w) => { c.fillStyle = "#e9e3d3"; c.fillRect(0, 0, w, w); c.fillStyle = "#c48a1a"; c.font = "48px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("★", w / 2, w / 2 + 3); }), roughness: 0.7 }));
        const wrongM = mat("wrongM", () => new THREE.MeshStandardMaterial({ map: K.canvasTex(64, 64, (c, w) => { c.fillStyle = "#3a1d1a"; c.fillRect(0, 0, w, w); c.strokeStyle = "#e0584a"; c.lineWidth = 7; c.beginPath(); c.moveTo(18, 18); c.lineTo(46, 46); c.moveTo(46, 18); c.lineTo(18, 46); c.stroke(); }), roughness: 0.7 }));
        for (let k = 0; k < n * n; k++) {
          const x = (k % n - (n - 1) / 2) * s, y = -0.06 + ((n - 1) / 2 - Math.floor(k / n)) * s;
          const star = m.stars.includes(k), wrong = m.wrong.includes(k);
          const cell = new THREE.Mesh(geo("cell" + s, () => K.rbox(s * 0.88, s * 0.88, 0.04, 0.012, 1, 1)), star ? paint("#e9e3d3", 0.7) : wrong ? paint("#3a1d1a", 0.7) : paint("#3a3e45", 0.7));
          cell.position.set(x, y, 0.035);
          if (star || wrong) {
            const face = new THREE.Mesh(geo("cellFace" + s, () => new THREE.PlaneGeometry(s * 0.8, s * 0.8)), star ? starM : wrongM);
            face.position.z = 0.0205; face.raycast = () => {};
            cell.add(face);
          }
          if (!star) { cell.userData.act = { i, op: "press", k }; cell.userData.press = true; }
          g.add(cell);
        }
        break;
      }
      case "patch": {
        const pick = plugPick[i];
        const ly = a => 0.24 - a * 0.15, ry = b => 0.26 - b * (0.52 / Math.max(1, m.right.length - 1));
        m.left.forEach((c, a) => {
          const p = new THREE.Mesh(geo("plug", () => K.cyl(0.055, 0.09, 16, 0.012).rotateX(Math.PI / 2)), paint(col(c), 0.5));
          p.position.set(-0.34, ly(a), pick === a ? 0.12 : 0.07);
          p.userData.act = { i, plug: a }; p.userData.press = true;
          g.add(p);
          if (pick === a) { const ring = new THREE.Mesh(geo("pickRing", () => new THREE.TorusGeometry(0.075, 0.012, 6, 24)), glowM("#f2d06b", 1)); ring.position.set(-0.34, ly(a), 0.07); g.add(ring); }
        });
        m.right.forEach((l, b) => {
          const s = btn(g, 0.34, ry(b), 0.18, 0.1, l, { i, socket: b }, { color: m.links.includes(b) ? "#9d9a90" : "#d8d2c4", font: "700 64px Rajdhani, sans-serif" });
          const hole = new THREE.Mesh(geo("hole", () => K.cyl(0.025, 0.02, 10).rotateX(Math.PI / 2)), paint("#0c0c0e", 0.8));
          hole.position.set(0.18, ry(b), 0.075); g.add(hole);
          void s;
        });
        m.links.forEach((r, a) => {
          if (r == null) return;
          const y1 = ly(a), y2 = ry(r);
          const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(-0.29, y1, 0.08), new THREE.Vector3(-0.02, y1, 0.22), new THREE.Vector3(0.05, y2, 0.22), new THREE.Vector3(0.18, y2, 0.08));
          g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.016, 6), paint(col(m.left[a]), 0.55)));
        });
        btn(g, -0.2, -0.39, 0.34, 0.1, "SET", { i, op: "set" });
        break;
      }
      case "fuses": {
        const rail = new THREE.Mesh(geo("rail", () => K.rbox(0.9, 0.46, 0.04, 0.02, 1, 1)), paint("#121316", 0.6));
        rail.position.set(0, 0.1, 0.05); g.add(rail);
        m.amps.forEach((a, k) => {
          const x = (k - 2.5) * 0.145;
          const out = m.pulled.includes(k);
          const f = new THREE.Group();
          const glass = new THREE.Mesh(geo("fglass", () => K.cyl(0.045, 0.24, 14, 0.01)), paint("#e9e4d6", 0.4));
          f.add(glass);
          for (const y of [-0.15, 0.15]) { const cp = new THREE.Mesh(geo("fcap", () => K.cyl(0.05, 0.07, 14, 0.01)), paint(col(m.caps[k]), 0.5)); cp.position.y = y; f.add(cp); }
          const lbl = screen(0.085, 0.13, 64, (c, w, h) => { c.fillStyle = "#e9e4d6"; c.fillRect(0, 0, w, h); c.fillStyle = "#1a1814"; c.font = "700 52px Rajdhani, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(String(a), w / 2, h * 0.42); c.font = "700 26px Rajdhani, sans-serif"; c.fillText("A", w / 2, h * 0.8); }, { lit: true });
          lbl.position.z = 0.047; lbl.raycast = () => {};
          f.add(lbl);
          f.position.set(x, out ? 0.2 : 0.1, out ? 0.2 : 0.1);
          if (out) f.rotation.x = -0.5;
          f.userData.act = { i, op: "pull", k };
          glass.userData.act = f.userData.act; glass.userData.press = true;
          g.add(f);
          hitBox(g, x, 0.1, 0.13, 0.42, { i, op: "pull", k });
        });
        const load = m.amps.reduce((n, a, k) => n + (m.pulled.includes(k) ? 0 : a), 0);
        const lt = screen(0.7, 0.08, 320, textDraw(`LOAD NOW ${load} A`, { fg: AMBER, font: "700 44px Rajdhani, sans-serif" }));
        lt.position.set(0, -0.2, 0.035); g.add(lt);
        btn(g, 0, -0.35, 0.42, 0.12, "RESET", { i, op: "set" });
        break;
      }
      case "dial": {
        const lt = screen(0.26, 0.13, 160, lcd(m.letters, { font: "700 80px 'Courier New', monospace" }));
        lt.position.set(-0.28, 0.27, 0.04); g.add(lt);
        for (let k = 0; k < 3; k++) {
          const v = k < m.set.length ? String(m.set[k]) : "";
          const b = screen(0.13, 0.11, 96, lcd(v, { bg: v ? "#1c2b1f" : "#101113", fg: LCD_ON, font: "700 60px 'Courier New', monospace" }));
          b.position.set(0.06 + k * 0.15, 0.27, 0.04); g.add(b);
        }
        const dial = new THREE.Group();
        const knob = new THREE.Mesh(geo("dialKnob", () => K.cyl(0.2, 0.06, 40, 0.012).rotateX(Math.PI / 2)), paint("#2b2e33", 0.5, 0.4));
        dial.add(knob);
        const face = screen(0.38, 0.38, 256, (c, w, h) => {
          c.clearRect(0, 0, w, h);
          c.translate(w / 2, h / 2);
          for (let n = 0; n < m.size; n++) {
            c.save(); c.rotate(n * Math.PI * 2 / m.size);
            c.fillStyle = "#e6e0d2"; c.fillRect(-1.5, -w * 0.47, 3, n % 5 ? w * 0.05 : w * 0.09);
            if (n % 5 === 0) { c.font = "700 22px Rajdhani, sans-serif"; c.textAlign = "center"; c.fillText(String(n), 0, -w * 0.3); }
            c.restore();
          }
        }, { lit: true });
        face.position.z = 0.0305; face.raycast = () => {};
        dial.add(face);
        dial.position.set(0, -0.03, 0.06);
        dial.rotation.z = m.at * Math.PI * 2 / m.size;
        g.add(dial);
        const mark = new THREE.Mesh(geo("mark", () => new THREE.ConeGeometry(0.025, 0.05, 3).rotateZ(Math.PI)), glowM("#e0584a", 1));
        mark.position.set(0, 0.2, 0.08); g.add(mark);
        const num = screen(0.16, 0.08, 96, lcd(String(m.at), { bg: "#101113", fg: AMBER, font: "700 64px 'Courier New', monospace" }));
        num.position.set(0.33, -0.2, 0.04); g.add(num);
        btn(g, -0.38, 0.06, 0.13, 0.11, "«", { i, op: "turn", d: -5 }, { font: "700 60px sans-serif" });
        btn(g, -0.38, -0.08, 0.13, 0.11, "‹", { i, op: "turn", d: -1 }, { font: "700 60px sans-serif" });
        btn(g, 0.38, 0.06, 0.13, 0.11, "»", { i, op: "turn", d: 5 }, { font: "700 60px sans-serif" });
        btn(g, 0.38, -0.08, 0.13, 0.11, "›", { i, op: "turn", d: 1 }, { font: "700 60px sans-serif" });
        btn(g, -0.04, -0.37, 0.4, 0.11, "CLICK", { i, op: "click" });
        break;
      }
      case "gears": {
        // Dec 29: Gear Train. A row of meshed gears (tooth count on each), the lamp, then the motor's controls:
        // speed lever (-/+ with a readout), which way it turns, and ENGAGE.
        const lamp = new THREE.Mesh(geo("glamp", () => new THREE.SphereGeometry(0.045, 14, 10)), glowM(col(m.lamp), 1));
        lamp.position.set(-0.36, 0.29, 0.07); g.add(lamp);
        const n = m.teeth.length, span = 0.8, step = span / n;
        m.teeth.forEach((t, k) => {
          const r = Math.min(step * 0.52, 0.085 + t * 0.0016);
          const gear = new THREE.Group();
          gear.add(new THREE.Mesh(geo("gearBody" + r.toFixed(3), () => K.cyl(r, 0.04, 28, 0.006).rotateX(Math.PI / 2)), paint(k === 0 ? "#c8a04a" : "#9aa0a8", 0.45, 0.7)));
          const label = screen(r * 1.1, r * 0.75, 128, textDraw(String(t), { bg: "#f2eee4", fg: "#16171a", font: "700 80px Rajdhani, sans-serif" }), { lit: true });
          label.position.z = 0.024; label.raycast = () => {};
          gear.add(label);
          gear.position.set(-span / 2 + step * (k + 0.5), 0.12, 0.06);
          g.add(gear);
          // spin slowly, neighbours the opposite way, so it reads as a working train
          live.push({ g, fn: tt => { gear.rotation.z = (k % 2 ? -1 : 1) * tt * 0.6; } });
        });
        const sp = screen(0.2, 0.1, 128, lcd(String(m.spd), { bg: "#120d06", fg: AMBER, font: "700 70px 'Courier New', monospace" }));
        sp.position.set(-0.22, -0.11, 0.04); g.add(sp);
        btn(g, -0.4, -0.11, 0.1, 0.1, "-", { i, op: "speed", d: -1 }, { font: "700 70px sans-serif" });
        btn(g, -0.04, -0.11, 0.1, 0.1, "+", { i, op: "speed", d: 1 }, { font: "700 70px sans-serif" });
        btn(g, 0.17, -0.11, 0.13, 0.11, "⟲", { i, op: "dir", d: -1 }, { color: m.dir === -1 ? "#e6b422" : "#d8d2c4", font: "700 64px sans-serif" });
        btn(g, 0.33, -0.11, 0.13, 0.11, "⟳", { i, op: "dir", d: 1 }, { color: m.dir === 1 ? "#e6b422" : "#d8d2c4", font: "700 64px sans-serif" });
        btn(g, 0, -0.34, 0.42, 0.12, "ENGAGE", { i, op: "engage" });
        break;
      }
      case "cipher": {
        // Dec 29: Cipher Wheel. The coded word on top, three letter wheels (turn each up or down), OPEN.
        const top = screen(0.6, 0.15, 320, lcd(m.code.split("").join(" "), { font: "700 80px 'Courier New', monospace" }));
        top.position.set(0, 0.26, 0.04); g.add(top);
        const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        m.wheels.forEach((w, k) => {
          const x = (k - 1) * 0.26;
          const drum = new THREE.Mesh(geo("cdrum", () => K.cyl(0.09, 0.16, 24, 0.01).rotateZ(Math.PI / 2)), paint("#2b2e33", 0.5, 0.4));
          drum.position.set(x, 0.0, 0.05); g.add(drum);
          const face = screen(0.14, 0.12, 128, lcd(A[w], { bg: "#e9e4d8", fg: "#16171a", font: "700 90px 'Courier New', monospace" }), { lit: true });
          face.position.set(x, 0.0, 0.142); face.raycast = () => {}; g.add(face);
          btn(g, x, 0.13, 0.14, 0.07, "▲", { i, op: "turn", w: k, d: 1 }, { font: "700 50px sans-serif" });
          btn(g, x, -0.13, 0.14, 0.07, "▼", { i, op: "turn", w: k, d: -1 }, { font: "700 50px sans-serif" });
        });
        btn(g, 0, -0.34, 0.4, 0.12, "OPEN", { i, op: "open" });
        break;
      }
    }
  }

  function buildTimer(c, g) {
    plate(g, false);
    header(g, `ACE · BOMB ${c.id}`, false, true);
    timerScreen = screen(0.84, 0.34, 512, () => {});
    timerScreen.position.set(0, 0.15, 0.04);
    g.add(timerScreen);
    timerText = "";
    for (let k = 0; k < c.maxStrikes; k++) {
      const on = k < c.strikes;
      const s = screen(0.16, 0.14, 96, (x, w, h) => {
        x.fillStyle = on ? "#a3261f" : "#16171a"; x.fillRect(0, 0, w, h);
        x.strokeStyle = on ? "#ffd9d2" : "#4a4d52"; x.lineWidth = 9; x.lineCap = "round";
        x.beginPath(); x.moveTo(w * 0.32, h * 0.26); x.lineTo(w * 0.68, h * 0.74); x.moveTo(w * 0.68, h * 0.26); x.lineTo(w * 0.32, h * 0.74); x.stroke();
      });
      s.position.set((k - (c.maxStrikes - 1) / 2) * 0.2, -0.14, 0.04);
      g.add(s);
    }
    const d = screen(0.7, 0.08, 320, textDraw(`${c.solved} / ${c.mods} MODULES`, { fg: c.solved ? "#7fe39a" : "#b9b3a6", font: "700 44px Rajdhani, sans-serif" }));
    d.position.set(0, -0.33, 0.035);
    g.add(d);
  }

  function buildVent(v, g) {
    plate(g, false);
    header(g, "Pressure Vent", false);
    const led = g.children[g.children.length - 1];
    if (v.on) {
      led.material = glowM("#ff7a3a", 1.2);
      const lamp = new THREE.Mesh(geo("vlamp", () => new THREE.SphereGeometry(0.06, 14, 10)), glowM(col(v.lamp), 1));
      lamp.position.set(-0.3, 0.24, 0.07); g.add(lamp);
      const gauge = screen(0.42, 0.15, 256, lcd(`${v.reading} BAR`, { bg: "#3a120e", fg: "#ffd2c4", font: "700 64px Rajdhani, sans-serif" }));
      gauge.position.set(0.14, 0.24, 0.04); g.add(gauge);
      ventScreen = screen(0.5, 0.16, 256, () => {});
      ventScreen.position.set(0, 0.02, 0.04); g.add(ventScreen);
      ventScreen.userData.last = "";
      btn(g, -0.21, -0.28, 0.36, 0.2, "VENT", { vent: "vent" }, { color: "#b8322a", fg: "#fff4ec" });
      btn(g, 0.21, -0.28, 0.36, 0.2, "HOLD", { vent: "hold" });
    } else {
      ventScreen = null;
      const q = screen(0.7, 0.5, 320, (c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.strokeStyle = "#cfc9bb"; c.lineWidth = 8; c.beginPath(); c.arc(w / 2, h * 0.42, h * 0.26, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.moveTo(w / 2, h * 0.42); c.lineTo(w / 2, h * 0.22); c.stroke();
        c.fillStyle = "#9a958a"; c.font = "700 34px Rajdhani, sans-serif"; c.textAlign = "center"; c.fillText("PRESSURE NORMAL", w / 2, h * 0.9);
      });
      q.position.set(0, -0.05, 0.035); g.add(q);
    }
  }

  function moduleKey(slot) {
    const b = st.bomb, c = st.clock;
    if (slot === "timer") return JSON.stringify([c.id, c.strikes, c.maxStrikes, c.solved, c.mods]);
    if (slot === "vent") return JSON.stringify(b.vent && [b.vent.on, b.vent.lamp, b.vent.reading]);
    return JSON.stringify([b.mods[slot], typed[slot] || "", plugPick[slot]]);
  }
  function refreshModules() {
    if (!st || !st.bomb) return;
    for (const s of slots) {
      const key = moduleKey(s.slot);
      if (slotKeys.get(String(s.slot)) === key) continue;
      slotKeys.set(String(s.slot), key);
      const g = s.inner;
      // keep the radio's live scroll only while its group exists
      for (let k = live.length - 1; k >= 0; k--) if (live[k].g === g) live.splice(k, 1);
      disposeTree(g); g.clear();
      if (s.slot === "timer") buildTimer(st.clock, g);
      else if (s.slot === "vent") buildVent(st.bomb.vent, g);
      else buildModule(s.slot, st.bomb.mods[s.slot], g);
      g.traverse(o => { if (o.userData.act) o.userData.slot = s.slot; });
    }
    guardMaterials(bombG);
  }

  // ---- camera: overview of the whole bomb, or leaning in on one module ---------------------------------------------------------
  let focus = null;        // index into slots, or null
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
  function fitDistance(w, h) {
    const vf = camera.fov * Math.PI / 180;
    const dh = (h / 2) / Math.tan(vf / 2), dw = (w / 2) / (Math.tan(vf / 2) * camera.aspect);
    return Math.max(dh, dw);
  }
  function setFocus(k) {
    focus = k;
    if (k != null) {
      const s = slots[k];
      const t = s.face ? Math.PI : 0;
      yawWant = yaw + Math.atan2(Math.sin(t - yaw), Math.cos(t - yaw));
      pitchWant = 0.1;
    } else { pitchWant = 0.32; }
    const bar = wrap.querySelector(".b3-bar");
    bar.querySelector('[data-b3="back"]').hidden = k == null;
    bar.querySelector('[data-b3="prev"]').hidden = k == null;
    bar.querySelector('[data-b3="next"]').hidden = k == null;
    whereEl.textContent = k == null ? "" : slotName(slots[k].slot);
    // leaning in on a module tells the Experts which one the Defuser is on (lights its manual tab)
    if (k != null && typeof slots[k].slot === "number" && canDefuse()) send({ i: slots[k].slot, op: "look" });
    if (onFocus) onFocus(k != null);
  }
  function slotName(slot) {
    if (slot === "timer") return "Timer";
    if (slot === "vent") return "Pressure Vent";
    const m = st.bomb.mods[slot];
    return (st.moduleNames || {})[m.type] || m.type;
  }
  function aimCamera(dt, snap) {
    const H = caseSize.h, W = caseSize.w;
    if (focus != null && slots[focus]) {
      // lean in on the slot where it is now (it settles as the case turns to face us)
      slots[focus].g.getWorldPosition(wantLook);
      const d = fitDistance(1.3, 1.55);
      wantLook.y -= 0.1;            // room for the buttons along the bottom
      wantPos.set(wantLook.x, wantLook.y + 0.14, wantLook.z + d);
    } else {
      wantLook.set(0, H * 0.48, 0);
      const portrait = camera.aspect < 0.9;
      const d = fitDistance(W * (portrait ? 1.04 : 1.2) + (portrait ? 0.2 : 0.6), (H + 1.1) * 1.15) + DEPTH / 2;
      wantPos.set(0, H * 0.48 + d * 0.32, d);
    }
    const k = snap ? 1 : Math.min(1, dt * 6);
    camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
    camera.position.copy(camPos); camera.lookAt(camLook);
  }

  // ---- input: drag turns the bomb, a tap focuses or presses ------------------------------------------------------------------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let drag = null, hoverSlot = null, pressAnim = [];
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObject(bombG, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.act && o !== bombG) o = o.parent;
      if (o && o.userData.act) return { act: o.userData.act, slot: o.userData.slot, obj: o };
      const s = slotOf(h.object);
      if (s != null) return { slot: s };
      return null;
    }
    return null;
  }
  function slotOf(obj) {
    let o = obj;
    while (o && o !== bombG) { const s = slots.findIndex(x => x.g === o); if (s >= 0) return slots[s].slot; o = o.parent; }
    return null;
  }
  function slotIndex(slot) { return slots.findIndex(s => String(s.slot) === String(slot)); }
  function slotPixels(k) {
    const s = slots[k];
    const a = new THREE.Vector3(-0.5, -0.5, 0), b = new THREE.Vector3(0.5, 0.5, 0);
    s.g.localToWorld(a); s.g.localToWorld(b);
    a.project(camera); b.project(camera);
    return Math.abs(a.x - b.x) / 2 * canvas.clientWidth;
  }
  canvas.addEventListener("pointerdown", e => {
    drag = { x: e.clientX, y: e.clientY, yaw: yawWant, pitch: pitchWant, moved: false, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", e => {
    if (drag && drag.id === e.pointerId) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 7) drag.moved = true;
      if (drag.moved) {
        yawWant = drag.yaw + dx * 0.008;
        pitchWant = Math.max(-0.5, Math.min(0.9, drag.pitch + dy * 0.006));
        if (focus != null) { focus = null; setFocus(null); pitchWant = Math.max(-0.5, Math.min(0.9, drag.pitch + dy * 0.006)); }
      }
      return;
    }
    if (e.pointerType === "mouse") {
      const p = pick(e);
      hoverSlot = p ? p.slot : null;
      canvas.style.cursor = p && p.act && canDefuse() ? "pointer" : p ? "zoom-in" : "grab";
    }
  });
  const endDrag = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const was = drag; drag = null;
    if (was.moved) return;
    tap(e);
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", () => { drag = null; });
  canvas.addEventListener("wheel", e => { e.preventDefault(); if (e.deltaY > 0 && focus != null) setFocus(null); }, { passive: false });

  const canDefuse = () => st && st.role === "defuser" && st.phase === "live";
  function tap(e) {
    const p = pick(e);
    if (!p) { if (focus != null) setFocus(null); return; }
    const k = slotIndex(p.slot);
    // small on screen (a phone, or the far side): the first tap leans in
    if (k >= 0 && focus !== k && (!p.act || slotPixels(k) < 170 || !canDefuse())) { setFocus(k); return; }
    if (!p.act || !canDefuse()) return;
    act(p.act, p.obj);
  }
  function act(a, obj) {
    if (obj && obj.userData.press) pressAnim.push({ o: obj, t: 0, z: obj.position.z });
    const i = a.i;
    if (a.vent) { send({ vent: a.vent }); sound("chip"); return; }
    if (a.key != null) {
      typed[i] = typed[i] || "";
      if (a.key === "CLR") typed[i] = "";
      else if (a.key === "ENT") { if (typed[i]) { send({ i, op: "enter", code: typed[i] }); typed[i] = ""; } }
      else if (typed[i].length < 4) typed[i] += a.key;
      sound("chip");
      refreshModules();
      return;
    }
    if (a.plug != null) {
      const mod = st.bomb.mods[i];
      if (mod.links[a.plug] != null) { send({ i, op: "unlink", a: a.plug }); plugPick[i] = null; }
      else plugPick[i] = plugPick[i] === a.plug ? null : a.plug;
      sound("chip");
      refreshModules();
      return;
    }
    if (a.socket != null) {
      if (plugPick[i] != null) { send({ i, op: "link", a: plugPick[i], b: a.socket }); plugPick[i] = null; sound("chip"); refreshModules(); }
      else hint("Pick a coloured plug first, then its socket.");
      return;
    }
    const msg = { i, op: a.op };
    if (a.k != null) msg.k = a.k;
    if (a.d != null) msg.d = a.d;
    if (a.w != null) msg.w = a.w;
    sound(a.op === "cut" ? "flick" : "chip");
    send(msg);
  }
  function hint(t) {
    hintEl.textContent = t; hintEl.classList.add("on");
    clearTimeout(hint.t); hint.t = setTimeout(() => hintEl.classList.remove("on"), t.length > 50 ? 4500 : 2200);
  }
  wrap.querySelector(".b3-bar").addEventListener("click", e => {
    const b = e.target.closest("[data-b3]");
    if (!b) return;
    const k = b.dataset.b3;
    if (k === "back") setFocus(null);
    else if (k === "turn") {
      if (focus != null) { const other = slots.findIndex(s => s.face !== slots[focus].face); if (other >= 0) setFocus(other); else yawWant += Math.PI; }
      else yawWant += Math.PI;
    }
    else if (k === "prev" || k === "next") setFocus(((focus ?? 0) + (k === "next" ? 1 : -1) + slots.length) % slots.length);
  });
  function onKey(e) {
    if (!st || e.target.closest && e.target.closest("input, textarea, select")) return;
    if (e.key === "Escape" && focus != null) { setFocus(null); return; }
    if (!canDefuse()) return;
    const slot = focus != null ? slots[focus].slot : hoverSlot;
    if (slot == null || slot === "timer" || slot === "vent") return;
    const m = st.bomb.mods[slot];
    if (!m || (m.type !== "word" && m.type !== "math")) return;
    typed[slot] = typed[slot] || "";
    if (/^[0-9]$/.test(e.key) && typed[slot].length < 4) typed[slot] += e.key;
    else if (e.key === "Backspace") typed[slot] = typed[slot].slice(0, -1);
    else if (e.key === "Enter" && typed[slot]) { send({ i: slot, op: "enter", code: typed[slot] }); typed[slot] = ""; }
    else return;
    e.preventDefault();
    sound("chip");
    refreshModules();
  }
  addEventListener("keydown", onKey);

  // ---- updates from the page ---------------------------------------------------------------------------------------------------
  function update(s) {
    st = s;
    if (!s.bomb || !s.clock) return;
    const key = String(s.clock.id) + ":" + s.round + ":" + s.bomb.mods.length + ":" + JSON.stringify(s.bomb.casing);
    if (key !== caseKey) {
      caseKey = key;
      for (const k of Object.keys(typed)) delete typed[k];
      plugPick = {};
      live.length = 0;
      buildCase(s.bomb);
      setFocus(null);
      yawWant = yaw = -0.35; pitchWant = pitch = 0.32;
      aimCamera(0, true);
    }
    refreshModules();
    if (lastStrikes != null && s.clock.strikes > lastStrikes) jolt = 1;
    lastStrikes = s.clock.strikes;
    wrap.classList.toggle("b3-readonly", !canDefuse());
  }

  // ---- frame loop ---------------------------------------------------------------------------------------------------------------
  let lastT = performance.now(), lastDraw = 0, paused = false, jolt = 0;
  function step(dt, now) {
    yaw += (yawWant - yaw) * Math.min(1, dt * 8);
    pitch += (pitchWant - pitch) * Math.min(1, dt * 8);
    spinner.rotation.set(0, 0, 0);
    bombG.rotation.set(pitch * 0.5, yaw, 0);
    // a strike makes the case jump on the bench
    if (jolt > 0) { jolt = Math.max(0, jolt - dt * 3); bombG.position.y = Math.sin(jolt * 14) * 0.06 * jolt; bombG.position.x = Math.sin(jolt * 31) * 0.04 * jolt; }
    else bombG.position.set(0, 0, 0);
    aimCamera(dt, false);
    for (const l of live) l.fn(now / 1000);
    for (let k = pressAnim.length - 1; k >= 0; k--) {
      const p = pressAnim[k]; p.t += dt;
      const d = p.t < 0.06 ? p.t / 0.06 : Math.max(0, 1 - (p.t - 0.06) / 0.12);
      p.o.position.z = p.z - 0.025 * d;
      if (p.t > 0.2) { p.o.position.z = p.z; pressAnim.splice(k, 1); }
    }
    // the clock and the vent countdown are redrawn only when their text changes
    if (timerScreen && st && st.clock) {
      const c = clock();
      if (c.text !== timerText) {
        timerText = c.text;
        timerScreen.redraw(lcd(c.text, { bg: "#150605", fg: c.low ? "#ff5a48" : LED_RED, font: "700 150px 'Courier New', monospace", ghost: c.text.replace(/\d/g, "8") }));
      }
    }
    if (ventScreen) {
      const v = String(Math.ceil(ventLeft()));
      if (v !== ventScreen.userData.last) { ventScreen.userData.last = v; ventScreen.redraw(lcd(v + " s", { bg: "#1a0a08", fg: "#ff7a5a", font: "700 80px 'Courier New', monospace" })); }
    }
  }
  function frame() {
    if (!alive) return;
    requestAnimationFrame(frame);
    if (paused) return;
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    step(dt, now);
    if (glLost) return;
    const cap = document.hidden ? 8 : 60;
    if (now - lastDraw < 1000 / cap - 1) return;
    adapt(now - lastDraw);
    lastDraw = now;
    renderer.render(scene, camera);
  }
  function adapt(ms) {
    if (document.hidden) return;
    if (ms > 26) gfx.slow++; else gfx.slow = Math.max(0, gfx.slow - 0.5);
    if (ms < 17.5) gfx.fast++; else gfx.fast = 0;
    if (gfx.slow > 90 && gfx.scale > 0.55) { gfx.scale = Math.max(0.55, gfx.scale - 0.15); gfx.slow = 0; renderer.setPixelRatio(dprMax() * gfx.scale); resize(); }
    else if (gfx.fast > 600 && gfx.scale < 1) { gfx.scale = Math.min(1, gfx.scale + 0.1); gfx.fast = 0; renderer.setPixelRatio(dprMax() * gfx.scale); resize(); }
  }
  function resize() {
    const w = wrap.clientWidth || 640, h = wrap.clientHeight || 400;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(() => { resize(); aimCamera(0, true); });
  ro.observe(wrap); resize();
  requestAnimationFrame(frame);
  hint(MOBILE ? "Drag to turn the bomb · tap a module to lean in" : "Drag to turn the bomb · click a module to lean in · Esc to step back");

  return {
    update,
    debug: {
      pause(v) { paused = v; },
      frame(dt = 1 / 60, n = 1) { for (let k = 0; k < n; k++) step(dt, performance.now()); renderer.render(scene, camera); },
      focus: k => setFocus(k), state: () => st, cam: () => ({ pos: camera.position.toArray(), look: camLook.toArray(), aspect: camera.aspect, w: canvas.width, h: canvas.height, cw: canvas.clientWidth, ch: canvas.clientHeight }), turn: v => { yawWant = v; }, slots: () => slots.map(s => s.slot),
      tapAt(x, y) { tap({ clientX: x, clientY: y }); },
      screenOf(slot, lx = 0, ly = 0) { const s = slots[slotIndex(slot)]; const v = new THREE.Vector3(lx, ly, 0.08); s.inner.localToWorld(v); v.project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; },
    },
    unmount() {
      alive = false;
      removeEventListener("keydown", onKey);
      ro.disconnect();
      disposeTree(bombG);
      renderer.dispose();
      renderer.forceContextLoss && renderer.forceContextLoss();
      wrap.remove();
    },
  };
}
