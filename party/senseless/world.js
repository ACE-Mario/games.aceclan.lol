// ACE Senseless world: turns a level (SPEC.md section 2) into three.js meshes, and keeps each thing's look in step
// with its state.
//
// Sighted players: the grid becomes merged, textured geometry (textures.js) lit by baked light (bake.js): many ceiling
// lamps, soft shadows and corner shading, with only a few live lights near the camera. Things come from props.js,
// pipes and fittings from decor.js.
//
// For the blind player every material is an "echo" material instead: black, except where an echo ring (a clap, a
// footstep, a sound) passes, which lights the edges of walls and floor tiles and the outlines of people and things.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { surfaces } from "./textures.js?v=20261224a";
import { makeBaker, withBake, bakeUniforms, LAMP_Y } from "./bake.js?v=20261224a";
import { buildThing } from "./props.js?v=20261224p";
import { decorate } from "./decor.js?v=20261224p";

export const CELL = 2, WALL_H = 3;
export const PALETTES = {
  works: { wall: "#6e6052", wall2: "#5a4e43", floor: "#3b342e", trim: "#2a2420", accent: "#ffb347", fog: "#120e0b", sky: "#0d0a08", lamp: "#ffcf8a", hemi: ["#ffe0b8", "#2a1d12"] },
  vault: { wall: "#46505e", wall2: "#384150", floor: "#262c35", trim: "#1a1f27", accent: "#7fc8ff", fog: "#080c12", sky: "#06080c", lamp: "#cfe6ff", hemi: ["#cfe2ff", "#141a24"] },
  garden: { wall: "#56634b", wall2: "#47533e", floor: "#33402c", trim: "#222b1d", accent: "#b6e36a", fog: "#0c120a", sky: "#0a0f08", lamp: "#e9ffc2", hemi: ["#e8ffd0", "#1b2414"] },
  deep: { wall: "#36454a", wall2: "#2c393d", floor: "#1f292b", trim: "#141b1d", accent: "#4fd1c5", fog: "#050909", sky: "#030606", lamp: "#bff6ee", hemi: ["#c6f2ec", "#0d1415"] },
};
export const SYMBOLS = {
  shapes: ["circle", "triangle", "square", "star", "moon", "wave"],
  colors: ["red", "yellow", "green", "blue", "white", "purple"],
  digits: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
};
const COLOR_OF = { red: "#ff4d4d", yellow: "#ffd43b", green: "#51cf66", blue: "#4dabf7", white: "#f8f9fa", purple: "#b197fc" };
export const SYMBOL_NAME = { circle: "Circle", triangle: "Triangle", square: "Square", star: "Star", moon: "Moon", wave: "Wave",
  red: "Red", yellow: "Yellow", green: "Green", blue: "Blue", white: "White", purple: "Purple" };

// ---- Echo view (blind) ------------------------------------------------------------------------------------------
export const ECHO_MAX = 16;
export const echo = {
  uniforms: {
    uNow: { value: 0 },
    uPulse: { value: Array.from({ length: ECHO_MAX }, () => new THREE.Vector4(0, 0, -99, 0)) },
    uMe: { value: new THREE.Vector3(0, 0, 0) },
    uEchoColor: { value: new THREE.Color("#a9dcff") },
  },
  next: 0,
  /** A new echo ring at (x, z): reach in metres. */
  pulse(x, z, reach, now) {
    const p = this.uniforms.uPulse.value[this.next];
    p.set(x, z, now, reach);
    this.next = (this.next + 1) % ECHO_MAX;
  },
};

export function echoMaterial(grid, tint = 1) {
  const m = new THREE.MeshBasicMaterial({ color: 0x000000 });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, echo.uniforms);
    sh.uniforms.uTint = { value: tint };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vEchoW;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 ew = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          ew = instanceMatrix * ew;
        #endif
        vEchoW = (modelMatrix * ew).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vEchoW;
        uniform float uNow; uniform vec4 uPulse[${ECHO_MAX}]; uniform vec3 uMe; uniform vec3 uEchoColor; uniform float uTint;`)
      .replace("#include <opaque_fragment>", `
        vec3 en = normalize(cross(dFdx(vEchoW), dFdy(vEchoW)));
        float edge;
        ${grid ? `
        vec3 ea = abs(en);
        vec2 q = ea.y > 0.5 ? vEchoW.xz : (ea.x > 0.5 ? vEchoW.zy : vEchoW.xy);
        float gx = abs(q.x - 2.0 * floor(q.x / 2.0 + 0.5));
        float gy = ea.y > 0.5 ? abs(q.y - 2.0 * floor(q.y / 2.0 + 0.5)) : min(abs(q.y - 0.03), abs(q.y - 2.97));
        float fw = max(fwidth(q.x), fwidth(q.y)) * 1.4 + 0.015;
        edge = 1.0 - smoothstep(0.0, fw, min(gx, gy));
        float fine = 1.0 - smoothstep(0.0, fw, abs(fract(q.y * 2.0 + 0.5) - 0.5) * 0.5);
        edge = max(edge, fine * 0.12);` : `
        vec3 ev = normalize(cameraPosition - vEchoW);
        edge = pow(1.0 - abs(dot(en, ev)), 1.6);`}
        float lit = 0.0;
        for (int i = 0; i < ${ECHO_MAX}; i++) {
          vec4 p = uPulse[i];
          float age = uNow - p.z;
          if (p.w <= 0.0 || age < 0.0 || age > 3.2) continue;
          float d = distance(vEchoW.xz, p.xy);
          if (d > p.w) continue;
          float r = age * 12.0;
          float ring = exp(-pow((d - r) / 0.8, 2.0));
          float after = step(d, r) * exp(-age * 1.3) * 0.45;
          lit += (ring + after) * (1.0 - d / p.w);
        }
        float touch = 1.0 - smoothstep(0.5, 1.7, distance(vEchoW.xz, uMe.xz));
        lit += touch * 0.3;
        outgoingLight = uEchoColor * uTint * ((edge + 0.05) * lit + edge * 0.015);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "echo" + (grid ? "g" : "r");
  return m;
}


export function drawSymbol(g, sym, x, y, s, color) {
  g.save();
  g.translate(x, y);
  g.fillStyle = COLOR_OF[sym] || color;
  g.strokeStyle = COLOR_OF[sym] || color;
  g.lineWidth = s * 0.12;
  g.lineJoin = "round"; g.lineCap = "round";
  const h = s / 2;
  g.beginPath();
  if (sym === "circle" || COLOR_OF[sym]) { g.arc(0, 0, h * 0.8, 0, Math.PI * 2); g.fill(); }
  else if (sym === "triangle") { g.moveTo(0, -h * 0.85); g.lineTo(h * 0.85, h * 0.7); g.lineTo(-h * 0.85, h * 0.7); g.closePath(); g.fill(); }
  else if (sym === "square") { g.rect(-h * 0.72, -h * 0.72, h * 1.44, h * 1.44); g.fill(); }
  else if (sym === "star") {
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? h * 0.38 : h * 0.9; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    g.closePath(); g.fill();
  } else if (sym === "moon") {
    g.arc(0, 0, h * 0.8, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = "destination-out";
    g.beginPath(); g.arc(h * 0.38, -h * 0.2, h * 0.68, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = "source-over";
  } else if (sym === "wave") {
    g.moveTo(-h * 0.9, 0);
    for (let i = 0; i <= 20; i++) { const xx = -h * 0.9 + (i / 20) * h * 1.8; g.lineTo(xx, Math.sin(i / 20 * Math.PI * 2) * h * 0.4); }
    g.lineWidth = s * 0.16; g.stroke();
  } else {
    g.font = `700 ${s * 0.95}px Rajdhani, Manrope, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(String(sym), 0, s * 0.04);
  }
  g.restore();
}

function canvasPlane(w, h, px, draw, emissive = 0.7) {
  const c = document.createElement("canvas");
  c.width = px; c.height = Math.round(px * h / w);
  const g = c.getContext("2d");
  draw(g, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  // baked light shows signs and panels now; a little glow keeps them readable in the dark
  const m = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: emissive * 0.3, roughness: 0.8 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.redraw = fn => { fn(g, c.width, c.height); t.needsUpdate = true; };
  return mesh;
}


// ---- Geometry helpers ---------------------------------------------------------------------------------------------
/** Merges geometries (indexed or not) into one indexed geometry with position, normal, uv. */
export function mergeGeometries(list) {
  let nv = 0, ni = 0;
  const parts = list.map(g => {
    const idx = g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i);
    nv += g.attributes.position.count; ni += idx.length;
    return { g, idx };
  });
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const { g, idx } of parts) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = p.count;
    for (let i = 0; i < c; i++) {
      pos[(vo + i) * 3] = p.getX(i); pos[(vo + i) * 3 + 1] = p.getY(i); pos[(vo + i) * 3 + 2] = p.getZ(i);
      if (n) { nor[(vo + i) * 3] = n.getX(i); nor[(vo + i) * 3 + 1] = n.getY(i); nor[(vo + i) * 3 + 2] = n.getZ(i); }
      if (u) { uv[(vo + i) * 2] = u.getX(i); uv[(vo + i) * 2 + 1] = u.getY(i); }
    }
    for (let i = 0; i < idx.length; i++) index[io + i] = idx[i] + vo;
    vo += c; io += idx.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/** World-space UVs from the dominant normal axis, in tiles of size [u, v] metres (walls: 2 x 3, floors: 2 x 2). */
function worldUV(geo, su, sv) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i) / su; v = -p.getZ(i) / sv; }
    else if (ax >= az) { u = p.getZ(i) * Math.sign(n.getX(i)) / su; v = p.getY(i) / sv; }
    else { u = -p.getX(i) * Math.sign(n.getZ(i)) / su; v = p.getY(i) / sv; }
    uv.setXY(i, u, v);
  }
}

/** Static pieces collected by material, merged and baked at the end. */
class Batch {
  constructor() { this.parts = new Map(); }
  add(key, geo, matrix) {
    const g = geo.index ? geo.clone() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(g);
  }
  merged(key) {
    const list = this.parts.get(key);
    if (!list || !list.length) return null;
    const m = mergeGeometries(list);
    list.forEach(g => g.dispose());
    return m;
  }
}

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
const place = (x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S1.set(sx, sy, sz)).clone();
const SIDES = { n: [0, -1, 0], s: [0, 1, Math.PI], e: [1, 0, -Math.PI / 2], w: [-1, 0, Math.PI / 2] };

// ---- Reflections ------------------------------------------------------------------------------------------------------
// A tiny made-up room (dark walls, a row of lamp strips overhead) turned into a reflection map, so metal, glass and
// water have something to reflect. Made once per palette.
const envCache = new Map();
export function makeEnv(renderer, pal) {
  const key = pal.lamp + pal.wall;
  if (envCache.has(key)) return envCache.get(key);
  const sc = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 6, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.wall).multiplyScalar(0.25), side: THREE.BackSide }));
  room.position.y = 2; sc.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.floor).multiplyScalar(0.3) }));
  floor.position.y = -0.9; sc.add(floor);
  const lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.lamp).multiplyScalar(6) });
  for (let i = -2; i <= 2; i++) for (const z of [-4, 4]) { const l = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.4), lampM); l.position.set(i * 4, 4.9, z); sc.add(l); }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.03);
  pm.dispose();
  sc.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  envCache.set(key, rt.texture);
  return rt.texture;
}

// ---- The level --------------------------------------------------------------------------------------------------
export function cellCentre(c, r) { return [c * CELL + CELL / 2, r * CELL + CELL / 2]; }

/**
 * level -> { root, things, palette, lamps, darkIds, setDark(i, k), dispose() }.
 * Sighted players get baked lighting on textured, merged geometry; the blind get the same shapes in echo materials.
 */
export function buildWorld(level, { blind = false } = {}) {
  const pal = PALETTES[level.palette] || PALETTES.works;
  const root = new THREE.Group();
  const map = level.map;
  const W = level.w, H = level.h;
  const ch = (c, r) => (r >= 0 && r < H && c >= 0 && c < W ? map[r][c] : "#");
  const isWallish = (c, r) => "#w_".includes(ch(c, r));
  const isPit = (c, r) => " x".includes(ch(c, r));
  const open = (c, r) => ch(c, r) !== "#";
  const doorCells = new Set(level.things.filter(t => t.type === "door").map(t => t.at[0] + "," + t.at[1]));
  const disposables = [];
  const mat = (opts, grid = false, tint = 1) => {
    const m = blind ? echoMaterial(grid, tint) : new THREE.MeshStandardMaterial(opts);
    disposables.push(m);
    return m;
  };
  const tex = blind ? {} : surfaces(pal, level.palette || "works");
  const along = (c, r) => (isWallish(c - 1, r) || isWallish(c + 1, r) || doorCells.has((c - 1) + "," + r) || doorCells.has((c + 1) + "," + r)) ? "x" : "z";
  const batch = new Batch();

  // ---- Faces of the walls that someone can see, and where things hang -------------------------------------------
  const mounted = new Set();
  for (const t of level.things) if (t.at[2] && SIDES[t.at[2]]) mounted.add(t.at[0] + "," + t.at[1] + "," + t.at[2]);
  const faces = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (!open(c, r)) continue;
    for (const [side, [dc, dr]] of Object.entries(SIDES)) {
      if (open(c + dc, r + dr)) continue;
      const [cx, cz] = cellCentre(c, r);
      faces.push({ c, r, side, x: cx + dc * CELL / 2, z: cz + dr * CELL / 2, nx: -dc, nz: -dr, mounted: mounted.has(c + "," + r + "," + side) });
    }
  }
  const cells = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (open(c, r)) cells.push({ c, r, ch: ch(c, r) });

  // walls: one subdivided quad per visible face (the bake needs vertices to hold its light)
  const wallFace = new THREE.PlaneGeometry(CELL, WALL_H, 4, 6);
  const floorTile = new THREE.PlaneGeometry(CELL, CELL, 4, 4).rotateX(-Math.PI / 2);
  const ceilTile = new THREE.PlaneGeometry(CELL, CELL, 2, 2).rotateX(Math.PI / 2);
  const skirtFront = new THREE.PlaneGeometry(CELL, 0.16, 4, 1), skirtTop = new THREE.PlaneGeometry(CELL, 0.05, 4, 1).rotateX(-Math.PI / 2);
  const lipFront = new THREE.PlaneGeometry(CELL, 0.1, 4, 1), lipUnder = new THREE.PlaneGeometry(CELL, 0.1, 4, 1).rotateX(Math.PI / 2);
  disposables.push(wallFace, floorTile, ceilTile, skirtFront, skirtTop, lipFront, lipUnder);
  for (const f of faces) {
    const rot = Math.atan2(f.nx, f.nz);
    batch.add("wall", wallFace, place(f.x, WALL_H / 2, f.z, rot));
    if (blind) continue;
    // skirting along the foot, a lip under the ceiling
    // (front and top strips only: boxes overlap at corners and their end caps show as bright specks)
    batch.add("trim", skirtFront, place(f.x + f.nx * 0.05, 0.08, f.z + f.nz * 0.05, rot));
    batch.add("trim", skirtTop, place(f.x + f.nx * 0.025, 0.16, f.z + f.nz * 0.025, rot));
    batch.add("trim", lipFront, place(f.x + f.nx * 0.1, WALL_H - 0.05, f.z + f.nz * 0.1, rot));
    batch.add("trim", lipUnder, place(f.x + f.nx * 0.05, WALL_H - 0.1, f.z + f.nz * 0.05, rot));
  }
  // floors (water is drawn on its own, it moves), the exit pad and grates; ceilings over every open cell
  const floorKind = k => (k === "=" ? "grate" : k === "E" ? "exit" : k === "~" ? "water" : "floor");
  const waterCells = [];
  for (const { c, r, ch: k } of cells) {
    const [x, z] = cellCentre(c, r);
    batch.add("ceil", ceilTile, place(x, WALL_H, z));
    if (isPit(c, r)) continue;
    const kind = floorKind(k);
    if (kind === "water") { waterCells.push([c, r]); batch.add("floor", floorTile, place(x, -0.35, z)); continue; }
    batch.add(kind, floorTile, place(x, 0, z));
  }
  // pits: shaft walls going down and a floor far below
  for (const { c, r } of cells) {
    if (!isPit(c, r)) continue;
    const [x, z] = cellCentre(c, r);
    batch.add("pit", new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2), place(x, -9, z));
    for (const [side, [dc, dr]] of Object.entries(SIDES)) {
      if (isPit(c + dc, r + dr)) continue;
      const g = new THREE.PlaneGeometry(CELL, 9, 2, 6);
      batch.add("pit", g, place(x + dc * CELL / 2, -4.5, z + dr * CELL / 2, Math.atan2(-dc, -dr)));
      if (!blind) batch.add("steel", new THREE.BoxGeometry(CELL, 0.08, 0.12), place(x + dc * (CELL / 2 - 0.06), -0.04, z + dr * (CELL / 2 - 0.06), Math.atan2(-dc, -dr)));
    }
  }
  // water edges: the drop down to the water surface
  for (const [c, r] of waterCells) {
    const [x, z] = cellCentre(c, r);
    for (const [side, [dc, dr]] of Object.entries(SIDES)) {
      if (ch(c + dc, r + dr) === "~" || !open(c + dc, r + dr)) continue;
      batch.add("wall", new THREE.PlaneGeometry(CELL, 0.35, 2, 1), place(x + dc * CELL / 2, -0.175, z + dr * CELL / 2, Math.atan2(-dc, -dr)));
    }
  }
  // railings
  for (const { c, r, ch: k } of cells) {
    if (k !== "_") continue;
    const [x, z] = cellCentre(c, r);
    const ry = along(c, r) === "z" ? Math.PI / 2 : 0;
    const local = (lx, ly) => { const cs = Math.cos(ry), sn = Math.sin(ry); return [x + lx * cs, ly, z - lx * sn]; };
    for (const y of [0.55, 1.05]) batch.add("steel", new THREE.CylinderGeometry(0.035, 0.035, CELL, 10).rotateZ(Math.PI / 2), place(x, y, z, ry));
    for (const lx of [-0.95, 0, 0.95]) { const [px, , pz] = local(lx, 0); batch.add("steel", new THREE.CylinderGeometry(0.04, 0.045, 1.1, 10), place(px, 0.55, pz)); }
    batch.add("painted", new THREE.BoxGeometry(CELL, 0.14, 0.04), place(x, 0.07, z, ry));
  }
  // glass: frames are static, panes have their own material
  const glass = [];
  for (const { c, r, ch: k } of cells) {
    if (k !== "w") continue;
    const [x, z] = cellCentre(c, r);
    const ry = along(c, r) === "z" ? Math.PI / 2 : 0;
    glass.push([x, z, ry]);
    for (const y of [0.05, WALL_H - 0.05]) batch.add("dark", new THREE.BoxGeometry(CELL, 0.1, 0.16), place(x, y, z, ry));
    batch.add("dark", new THREE.BoxGeometry(0.06, WALL_H, 0.12), place(x, WALL_H / 2, z, ry));
  }

  // ---- Lamps -------------------------------------------------------------------------------------------------------
  const darkThings = level.things.filter(t => t.type === "dark").slice(0, 2);
  const darkGroups = darkThings.map(t => new Set((t.cells && t.cells.length ? t.cells : [t.at]).map(([c, r]) => c + "," + r)));
  const lamps = [];
  {
    const lit = cells.filter(({ c, r, ch: k }) => !isPit(c, r) && k !== "w" && k !== "_" && !doorCells.has(c + "," + r));
    // prefer cells away from walls (lamps hang over rooms and corridors), then fill gaps
    const score = ({ c, r }) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => !open(c + a, r + b)).length;
    const sorted = lit.slice().sort((a, b) => score(a) - score(b) || a.r - b.r || a.c - b.c);
    for (const p of sorted) {
      if (lamps.length >= 80) break;
      if (lamps.every(L => Math.hypot(L.c - p.c, L.r - p.r) >= 3.2)) {
        const [x, z] = cellCentre(p.c, p.r);
        const g = darkGroups.findIndex(s => s.has(p.c + "," + p.r)) + 1;
        lamps.push({ c: p.c, r: p.r, x, z, group: g, cell: p.c + "," + p.r });
      }
    }
  }
  const baker = blind ? null : makeBaker(level, pal, lamps, darkGroups);
  const fixtures = [];
  if (!blind) {
    const tubeMats = [0, 1, 2].map(() => new THREE.MeshStandardMaterial({ color: pal.lamp, emissive: pal.lamp, emissiveIntensity: 2.2, roughness: 0.4 }));
    disposables.push(...tubeMats);
    const tube = new THREE.CylinderGeometry(0.035, 0.035, 1.0, 10).rotateZ(Math.PI / 2);
    disposables.push(tube);
    const byGroup = [[], [], []];
    for (const L of lamps) {
      const ry = along(L.c, L.r) === "z" ? Math.PI / 2 : 0;
      batch.add("dark", new THREE.BoxGeometry(1.2, 0.08, 0.3), place(L.x, LAMP_Y + 0.1, L.z, ry));
      batch.add("steel", new THREE.CylinderGeometry(0.012, 0.012, WALL_H - LAMP_Y - 0.1, 4), place(L.x - 0.5 * Math.cos(ry), (WALL_H + LAMP_Y + 0.1) / 2, L.z + 0.5 * Math.sin(ry)));
      batch.add("steel", new THREE.CylinderGeometry(0.012, 0.012, WALL_H - LAMP_Y - 0.1, 4), place(L.x + 0.5 * Math.cos(ry), (WALL_H + LAMP_Y + 0.1) / 2, L.z - 0.5 * Math.sin(ry)));
      byGroup[L.group].push(place(L.x, LAMP_Y + 0.02, L.z, ry));
    }
    byGroup.forEach((ms, g) => {
      if (!ms.length) return;
      const im = new THREE.InstancedMesh(tube, tubeMats[g], ms.length);
      ms.forEach((m, i) => im.setMatrixAt(i, m));
      root.add(im);
      fixtures[g] = tubeMats[g];
    });
  }

  // ---- Things (props.js) and decor (decor.js) -------------------------------------------------------------------
  const sideMount = (t, obj, depth = 0.04) => {
    const [cx, cz] = cellCentre(t.at[0], t.at[1]);
    const side = t.at[2];
    const y = t.y ?? 1.35;
    if (!side) { obj.position.set(cx, 0, cz); return; }
    const off = CELL / 2 - depth;
    if (side === "n") { obj.position.set(cx, y, cz - off); obj.rotation.y = 0; }
    if (side === "s") { obj.position.set(cx, y, cz + off); obj.rotation.y = Math.PI; }
    if (side === "e") { obj.position.set(cx + off, y, cz); obj.rotation.y = -Math.PI / 2; }
    if (side === "w") { obj.position.set(cx - off, y, cz); obj.rotation.y = Math.PI / 2; }
  };
  const glow = (color, k = 1) => mat({ color, emissive: color, emissiveIntensity: k, roughness: 0.5 }, false, 1.2);
  const liveLights = [];
  const addLight = (color, intensity, range) => { const L = new THREE.PointLight(color, blind ? 0 : intensity, range, 2); liveLights.push(L); return L; };
  const ctx = {
    THREE, pal, blind, tex, mat, glow, sideMount, canvasPlane, along, root, addLight, mergeGeometries,
    metal: mat({ ...tex.steel, metalness: 0.7, roughness: 1 }), dark: mat({ ...tex.dark, metalness: 0.4, roughness: 1 }),
    CELL, WALL_H, SYMBOLS, drawSymbol, cellCentre, faces, cells, lamps, level, ch, disposables,
  };
  const things = new Map();
  for (const t of level.things) {
    let rec;
    try { rec = buildThing(t, ctx); } catch (e) { console.warn("Senseless: thing", t.id, e); continue; }
    if (!rec) continue;
    root.add(rec.grp);
    things.set(t.id, rec);
  }
  if (!blind) try { decorate(ctx, batch); } catch (e) { console.warn("Senseless: decor", e); }

  // ---- Merge, bake and add the static batches ----------------------------------------------------------------------
  const looks = {
    wall: () => ({ ...tex.wall, roughness: 1, uv: [CELL, WALL_H], grid: true }),
    floor: () => ({ ...tex.floor, roughness: 1, uv: [CELL, CELL], grid: true }),
    grate: () => ({ ...tex.grate, metalness: 0.6, roughness: 1, uv: [CELL, CELL], grid: true }),
    exit: () => ({ ...tex.floor, color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.12, roughness: 1, uv: [CELL, CELL], grid: true, tint: 1.3 }),
    ceil: () => ({ ...tex.ceil, roughness: 1, uv: [CELL, CELL], grid: true, tint: 0.5 }),
    pit: () => ({ color: pal.trim, roughness: 1, uv: [CELL, CELL], grid: true, tint: 0.6 }),
    trim: () => ({ ...tex.dark, metalness: 0.05, roughness: 1, uv: [1, 1], ns: 0.3 }),
    steel: () => ({ ...tex.steel, metalness: 0.6, roughness: 1, uv: [1, 1], ns: 0.4 }),
    dark: () => ({ ...tex.dark, metalness: 0.2, roughness: 1, uv: [1, 1], ns: 0.4 }),
    painted: () => ({ ...tex.painted, metalness: 0.15, roughness: 1, uv: [1, 1], ns: 0.4 }),
    pipe: () => ({ ...tex.pipe, metalness: 0.55, roughness: 1, uv: [1, 1], ns: 0.4 }),
    crate: () => ({ ...tex.crate, roughness: 1, uv: [1.6, 1.6] }),
  };
  for (const key of batch.parts.keys()) {
    const geo = batch.merged(key);
    if (!geo) continue;
    const look = (looks[key] || looks.dark)();
    const { uv, grid, tint, ns = 1, ...opts } = look;
    worldUV(geo, uv[0], uv[1]);
    let m;
    if (blind) m = mat({}, !!grid, tint || 1);
    else {
      baker.bakeGeometry(geo, key === "ceil" ? { aoK: 0.6 } : undefined);
      m = withBake(new THREE.MeshStandardMaterial(opts));
      if (m.normalMap) m.normalScale.set(ns, ns);
      disposables.push(m);
    }
    const mesh = new THREE.Mesh(geo, m);
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    disposables.push(geo);
  }
  // things: bake every still mesh (props mark moving parts live)
  const bakedMat = new Map();
  if (!blind) {
    root.updateMatrixWorld(true);
    for (const rec of things.values()) rec.grp.traverse(o => {
      if (!o.isMesh || o.userData.live || o.isInstancedMesh) return;
      if (!o.material || !o.material.isMeshStandardMaterial) return;
      if (o.material.emissive && o.material.emissive.getHex() && o.material.emissiveIntensity > 0.5 && !o.material.emissiveMap) return;     // glowing bits light themselves (emissiveIntensity defaults to 1, so check the colour too)
      const g = baker.bakeMesh(o);
      disposables.push(g);
      let bm = bakedMat.get(o.material);
      if (!bm) { bm = withBake(o.material.clone()); bakedMat.set(o.material, bm); disposables.push(bm); }
      o.material = bm;
    });
  }

  // water: a moving surface with its own normal map
  let water = null;
  if (waterCells.length) {
    const g = mergeGeometries(waterCells.map(([c, r]) => { const [x, z] = cellCentre(c, r); return floorTile.clone().applyMatrix4(place(x, -0.05, z)); }));
    worldUV(g, 3, 3);
    let m;
    if (blind) m = mat({}, true);
    else {
      baker.bakeGeometry(g, { lightK: 0.45 });
      m = withBake(new THREE.MeshStandardMaterial({ color: "#1f4f58", normalMap: tex.water.normalMap, roughness: 0.22, metalness: 0.05, transparent: true, opacity: 0.88 }));
      m.normalScale.set(0.6, 0.6);
      disposables.push(m);
    }
    water = new THREE.Mesh(g, m);
    root.add(water);
    disposables.push(g);
  }
  // glass panes
  if (glass.length) {
    const gm = blind ? mat({}, true) : new THREE.MeshPhysicalMaterial({ color: "#cfe8ff", roughness: 0.06, metalness: 0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 });
    disposables.push(gm);
    const pane = new THREE.BoxGeometry(CELL - 0.1, WALL_H - 0.2, 0.04);
    disposables.push(pane);
    const im = new THREE.InstancedMesh(pane, gm, glass.length);
    glass.forEach(([x, z, ry], i) => im.setMatrixAt(i, place(x, WALL_H / 2, z, ry)));
    im.renderOrder = 5;
    root.add(im);
  }
  // the exit: one real light and a soft column of haze
  if (!blind) {
    const ex = cells.filter(x => x.ch === "E");
    if (ex.length) {
      const x = ex.reduce((a, b) => a + b.c, 0) / ex.length * CELL + 1, z = ex.reduce((a, b) => a + b.r, 0) / ex.length * CELL + 1;
      const L = addLight(pal.accent, 6, 9); L.position.set(x, 2.2, z); root.add(L);
    }
  }

  bakeUniforms.uLampCol.value.set(pal.lamp);
  bakeUniforms.uDark.value.set(1, 1);
  const darkK = [1, 1];
  return {
    root, things, palette: pal, lamps, liveLights,
    darkIds: darkThings.map(t => t.id),
    /** Dark zone i (0 or 1): k = 1 lit, 0 out. */
    setDark(i, k) {
      if (darkK[i] === k) return;
      darkK[i] = k;
      bakeUniforms.uDark.value.setComponent(i, k);
      if (fixtures[i + 1]) fixtures[i + 1].emissiveIntensity = 0.03 + 2.17 * k;
    },
    darkK,
    tick(dt, t) { if (water && tex.water) { tex.water.normalMap.offset.set(t * 0.02, t * 0.013); } },
    dispose() {
      // geometries, materials and every texture made for this level (canvas signs, keypad faces...), but not the
      // shared surface textures
      const mats = new Set(disposables.filter(d => d && d.isMaterial));
      root.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.add(m));
      });
      for (const m of mats) {
        for (const k of ["map", "emissiveMap", "alphaMap", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "bumpMap"]) {
          const t = m[k];
          if (t && t.isTexture && !(t.userData && t.userData.keep)) t.dispose();
        }
        m.dispose();
      }
      disposables.forEach(d => d.dispose && d.dispose());
    },
  };
}
