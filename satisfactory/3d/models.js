// ACE's own model kit for the 3D factory view. Every shape and texture here is made in code for this page:
// generic industrial machines, not copies of the game's art. Each model is built in a 1 x 1 x 1 box
// (x = width, y = up, z = length) and the view scales it to the real size the mod reports.
import * as THREE from "../../shared/vendor/three-ace.min.js";

// ---------------- which model a building class gets ----------------
const KINDS = [
  ["glass", /Window|Glass/i],        // glass walls, windows, glass foundations/roofs: painted frame round a see-through pane
  ["foundation", /Foundation|Ramp|Floor|Quarter|Corner|Catwalk|Walkway|Stair|Frame_|Ladder/i],
  ["cpole", /ConveyorPole|ConveyorCeiling|ConveyorWall|PipelineSupport|PipeSupport|PipeHyperSupport|HyperPole/i],
  ["pillar", /Pillar|Beam|Support/i],
  ["wall", /Wall|Fence|Railing|Barrier|Window|Gate|Door/i],
  ["roof", /Roof/i],
  ["split", /ConveyorAttachment|Splitter|Merger|PipelineJunction|Junction|Valve|Pump(?!.*Water)/i],
  ["pole", /PowerPole|PowerTower|PowerLine|PowerSwitch|PowerStorage|Lamp|Light/i],
  ["drill", /Miner|OilPump|Fracking|WaterPump|ResourceWell|Extractor/i],
  ["gen", /Generator|Reactor/i],
  ["heat", /Smelter|Foundry|Converter/i],
  ["plant", /Manufacturer|Refinery|Blender|Particle|Hadron|Quantum|Encoder|Packager/i],
  ["press", /Constructor|Assembler/i],
  ["tank", /FluidBuffer|PipeStorage|Tank/i],
  ["crate", /Storage|Container|Locker|Silo|DimensionalDepot|CentralStorage/i],
  ["station", /Station|Docking|Freight|DroneTerminal|Truck/i],
  ["sink", /ResourceSink|Sink/i],
  ["landmark", /HUB|TradingPost|SpaceElevator|Workbench|Workshop|MAM|Hub/i],
];
export function kindOf(cls = "", name = "") {
  const s = cls + " " + name;
  for (const [k, re] of KINDS) if (re.test(s)) return k;
  return "block";
}
// rough real sizes in metres [width, length, height], used only when the mod doesn't send a size (ACE Stats 1.2)
export const DEFAULT_SIZE = {
  glass: [8, 0.5, 4], foundation: [8, 8, 1], pillar: [2, 2, 4], wall: [8, 0.5, 4], roof: [8, 8, 1], split: [2, 2, 2], pole: [1, 1, 7], cpole: [1.2, 1.2, 1.2],
  drill: [6, 14, 18], gen: [10, 26, 36], heat: [6, 9, 9], plant: [18, 20, 12], press: [8, 10, 8], tank: [8, 8, 12],
  crate: [5, 10, 4], station: [16, 16, 9], sink: [16, 13, 14], landmark: [20, 20, 10], block: [6, 6, 6],
};
const BY_NAME = [[/Assembler/i, [10, 15, 11]], [/Foundry/i, [10, 9, 9]], [/Refinery/i, [10, 20, 31]], [/Blender/i, [18, 16, 15]],
  [/Packager/i, [8, 8, 12]], [/Nuclear/i, [36, 43, 49]], [/Fuel/i, [20, 20, 27]], [/Biomass|Biofuel/i, [8, 8, 7]], [/Geothermal/i, [20, 20, 28]],
  [/Water/i, [20, 20, 25]], [/Oil/i, [14, 20, 23]], [/Mk ?2|Mk2/i, null], [/Industrial|Mk2_C/i, null]];
export function sizeOf(kind, cls = "", name = "") {
  const s = cls + " " + name;
  for (const [re, sz] of BY_NAME) if (sz && re.test(s)) return sz;
  if (kind === "crate" && /Mk2|Industrial/i.test(s)) return [6, 10, 8];
  return DEFAULT_SIZE[kind] || DEFAULT_SIZE.block;
}

// ---------------- procedural textures (canvas) ----------------
function canvas(n, draw) {
  const c = document.createElement("canvas"); c.width = c.height = n; const x = c.getContext("2d"); draw(x, n);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function noise(x, n, a, lo, hi, seed = 1) {
  let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < a; i++) { const v = lo + r() * (hi - lo); x.fillStyle = `rgba(${v},${v},${v},${0.05 + r() * 0.08})`; x.fillRect(r() * n, r() * n, 1 + r() * 3, 1 + r() * 3); }
}
export function makeTextures() {
  // painted metal panels, light grey so the swatch colour shows through; tiles every 2 m (world-space)
  const panel = canvas(256, (x, n) => {
    x.fillStyle = "#d9d9d9"; x.fillRect(0, 0, n, n); noise(x, n, 2600, 150, 255, 3);
    x.strokeStyle = "rgba(40,40,40,.55)"; x.lineWidth = 3; x.strokeRect(1.5, 1.5, n - 3, n - 3);
    x.strokeStyle = "rgba(255,255,255,.35)"; x.lineWidth = 1; x.strokeRect(5, 5, n - 10, n - 10);
    x.beginPath(); x.moveTo(0, n / 2); x.lineTo(n, n / 2); x.strokeStyle = "rgba(40,40,40,.35)"; x.lineWidth = 2; x.stroke();
    x.fillStyle = "rgba(60,60,60,.6)"; for (const [a, b] of [[12, 12], [n - 12, 12], [12, n - 12], [n - 12, n - 12], [12, n / 2 - 8], [n - 12, n / 2 - 8]]) { x.beginPath(); x.arc(a, b, 2.6, 0, 7); x.fill(); }
    const g = x.createLinearGradient(0, 0, 0, n); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(30,25,20,.18)"); x.fillStyle = g; x.fillRect(0, 0, n, n);
  });
  // concrete deck for foundations: one tile = one 8 m foundation, 2 m score lines
  const deck = canvas(512, (x, n) => {
    x.fillStyle = "#bdbab3"; x.fillRect(0, 0, n, n); noise(x, n, 9000, 120, 230, 9);
    x.strokeStyle = "rgba(70,68,64,.35)"; x.lineWidth = 2; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo((i * n) / 4, 0); x.lineTo((i * n) / 4, n); x.moveTo(0, (i * n) / 4); x.lineTo(n, (i * n) / 4); x.stroke(); }
    x.strokeStyle = "rgba(40,38,36,.8)"; x.lineWidth = 6; x.strokeRect(3, 3, n - 6, n - 6);
    x.strokeStyle = "rgba(255,255,255,.25)"; x.lineWidth = 2; x.strokeRect(9, 9, n - 18, n - 18);
  });
  // belt rubber: ribs across, worn edges; v repeats every metre
  const belt = canvas(128, (x, n) => {
    x.fillStyle = "#2b2c30"; x.fillRect(0, 0, n, n); noise(x, n, 900, 20, 90, 5);
    for (let i = 0; i < 4; i++) { const y = (i * n) / 4; x.fillStyle = "#3d3f45"; x.fillRect(10, y, n - 20, 7); x.fillStyle = "#1c1d20"; x.fillRect(10, y + 7, n - 20, 3); }
    x.fillStyle = "#55575e"; x.fillRect(0, 0, 6, n); x.fillRect(n - 6, 0, 6, n);
  });
  // dark machinery metal with a diamond tread
  const tread = canvas(128, (x, n) => {
    x.fillStyle = "#5d616a"; x.fillRect(0, 0, n, n); noise(x, n, 1500, 60, 160, 11);
    x.strokeStyle = "rgba(150,155,165,.35)"; x.lineWidth = 2;
    for (let i = -n; i < n * 2; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + n, n); x.stroke(); x.beginPath(); x.moveTo(i + n, 0); x.lineTo(i, n); x.stroke(); }
  });
  // yellow and black safety stripes
  const hazard = canvas(128, (x, n) => {
    x.fillStyle = "#e0b12e"; x.fillRect(0, 0, n, n);
    x.fillStyle = "#1d1e22"; for (let i = -n; i < n * 2; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 16, 0); x.lineTo(i + 16 + n, n); x.lineTo(i + n, n); x.closePath(); x.fill(); }
    noise(x, n, 500, 60, 200, 13);
  });
  return { panel, deck, belt, tread, hazard };
}

// world-space (triplanar) panels, so a seam is 2 m apart on every machine whatever its size
function triplanar(mat, scale) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTriScale = { value: scale };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vTriPos; varying vec3 vTriN;")
      .replace("#include <worldpos_vertex>", `#include <worldpos_vertex>
        vec4 tp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          tp = instanceMatrix * tp;
          vTriN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vTriN = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vTriPos = (modelMatrix * tp).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vTriPos; varying vec3 vTriN; uniform float uTriScale;")
      .replace("#include <map_fragment>", `
        vec3 an = abs(vTriN); an /= (an.x + an.y + an.z);
        vec3 tpos = vTriPos / uTriScale;
        vec4 tx = texture2D(map, tpos.zy) * an.x + texture2D(map, tpos.xz) * an.y + texture2D(map, tpos.xy) * an.z;
        diffuseColor *= tx;`);
  };
  mat.customProgramCacheKey = () => "tri" + scale;
  return mat;
}

// ---------------- materials ----------------
export function makeMaterials(tex) {
  return {
    paint: triplanar(new THREE.MeshStandardMaterial({ map: tex.panel, vertexColors: true, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.8 }), 2),
    trim: triplanar(new THREE.MeshStandardMaterial({ map: tex.panel, vertexColors: true, roughness: 0.45, metalness: 0.4, envMapIntensity: 0.9 }), 2),
    dark: triplanar(new THREE.MeshStandardMaterial({ map: tex.tread, vertexColors: true, color: 0xe2e5ea, roughness: 0.55, metalness: 0.6, envMapIntensity: 1 }), 1.5),
    hazard: triplanar(new THREE.MeshStandardMaterial({ map: tex.hazard, vertexColors: true, roughness: 0.6, metalness: 0.1 }), 0.8),
    void: new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.9, vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    hot: new THREE.MeshBasicMaterial({ color: 0xff8a3a, toneMapped: false }),
    deck: new THREE.MeshStandardMaterial({ map: tex.deck, vertexColors: true, roughness: 0.92, metalness: 0.02 }),
    // see-through pane: light, a little blue, reflects the sky; drawn after the solid parts, doesn't hide what's behind
    glass: new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0,
      envMapIntensity: 1.4, depthWrite: false, side: THREE.DoubleSide }),
    deckSide: triplanar(new THREE.MeshStandardMaterial({ map: tex.tread, vertexColors: true, color: 0xc4c8cf, roughness: 0.7, metalness: 0.4 }), 2),
  };
}

// ---------------- geometry kit ----------------
// slots: 0 main paint, 1 second paint, 2 dark metal, 3 status light, 4 hot glow, 5 hazard stripes, 6 dark openings
// 7 glass pane
const SLOTS = ["paint", "trim", "dark", "glow", "hot", "hazard", "void", "glass"];
function part(list, slot, g) { list.push([slot, g]); }
function box(list, slot, x0, y0, z0, x1, y1, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); part(list, slot, g);
}
// box with chamfered vertical edges and a bevelled top/bottom rim: reads much less "blocky" than a plain box
function cbox(list, slot, x0, y0, z0, x1, y1, z1, c = 0.02) {
  const w = x1 - x0, d = z1 - z0, h = y1 - y0; c = Math.min(c, w / 4, d / 4, h / 4);
  const sh = new THREE.Shape(), a = w / 2 - c, b = d / 2 - c;
  sh.moveTo(-a + c, -b); sh.lineTo(a - c, -b); sh.lineTo(a, -b + c); sh.lineTo(a, b - c); sh.lineTo(a - c, b); sh.lineTo(-a + c, b); sh.lineTo(-a, b - c); sh.lineTo(-a, -b + c); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: h - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelSegments: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, y0 + c, (z0 + z1) / 2); g.deleteAttribute("uv"); part(list, slot, g);
}
function cyl(list, slot, x, z, y0, y1, r, seg = 16, r2 = r) {
  const g = new THREE.CylinderGeometry(r2, r, y1 - y0, seg); g.translate(x, (y0 + y1) / 2, z); part(list, slot, g);
}
function hcyl(list, slot, y, z, x0, x1, r, seg = 12) {             // lying along x
  const g = new THREE.CylinderGeometry(r, r, x1 - x0, seg); g.rotateZ(Math.PI / 2); g.translate((x0 + x1) / 2, y, z); part(list, slot, g);
}
function zcyl(list, slot, x, y, z0, z1, r, seg = 12) {             // lying along z
  const g = new THREE.CylinderGeometry(r, r, z1 - z0, seg); g.rotateX(Math.PI / 2); g.translate(x, y, (z0 + z1) / 2); part(list, slot, g);
}
function torus(list, slot, x, y, z, R, r, axis = "y") {
  const g = new THREE.TorusGeometry(R, r, 6, 20); if (axis === "y") g.rotateX(Math.PI / 2); else if (axis === "x") g.rotateY(Math.PI / 2); g.translate(x, y, z); part(list, slot, g);
}
// louvred vent on the -z (front, f = -1) or +z (back, f = 1) face
function vent(L, f, x0, x1, y0, y1, n = 5) {
  const z = f * 0.5;
  box(L, 6, x0, y0, z - 0.006, x1, y1, z + 0.006);
  for (let i = 0; i < n; i++) { const y = y0 + ((i + 0.5) * (y1 - y0)) / n; box(L, 2, x0, y - 0.006, z - f * 0.002 - 0.012, x1, y + 0.012, z + f * 0.022); }
}
// same on a side (x = ±0.5)
function sideVent(L, f, z0, z1, y0, y1, n = 5) {
  const x = f * 0.5;
  box(L, 6, x - 0.006, y0, z0, x + 0.006, y1, z1);
  for (let i = 0; i < n; i++) { const y = y0 + ((i + 0.5) * (y1 - y0)) / n; box(L, 2, x - f * 0.002 - 0.012, y - 0.006, z0, x + f * 0.022, y + 0.012, z1); }
}
// ladder up a face: two rails and rungs, standing off the face at (x, z)
function ladder(L, x, z, y0, y1, along = "x") {
  const w = 0.05, t = 0.008;
  const r = (dx, dz) => box(L, 2, x + dx - t, y0, z + dz - t, x + dx + t, y1, z + dz + t);
  if (along === "x") { r(-w, 0); r(w, 0); } else { r(0, -w); r(0, w); }
  for (let y = y0 + 0.03; y < y1; y += 0.035) along === "x" ? box(L, 2, x - w, y, z - t / 2, x + w, y + 0.006, z + t / 2) : box(L, 2, x - t / 2, y, z - w, x + t / 2, y + 0.006, z + w);
}
// safety railing round a roof at height y, inset i
function railing(L, x0, z0, x1, z1, y, h = 0.06) {
  const t = 0.006;
  for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]]) {
    box(L, 5, Math.min(ax, bx) - t, y + h - t, Math.min(az, bz) - t, Math.max(ax, bx) + t, y + h + t, Math.max(az, bz) + t);
    const n = Math.max(2, Math.round(Math.hypot(bx - ax, bz - az) / 0.12));
    for (let k = 0; k <= n; k++) { const px = ax + ((bx - ax) * k) / n, pz = az + ((bz - az) * k) / n; box(L, 2, px - t, y, pz - t, px + t, y + h, pz + t); }
  }
}
// belt port: a framed opening on the front (f = -1) or back (f = 1) where belts come in and out
function port(L, f, x, y = 0.06) {
  const z = f * 0.5;
  box(L, 2, x - 0.12, y, z - 0.03, x + 0.12, y + 0.16, z + 0.03);
  box(L, 6, x - 0.08, y + 0.02, z - 0.035, x + 0.08, y + 0.12, z + 0.035);
  box(L, 5, x - 0.12, y + 0.16, z - 0.03, x + 0.12, y + 0.18, z + 0.03);
}
// status beacon on the roof
const beacon = (L, x, y, z) => { cyl(L, 2, x, z, y, y + 0.03, 0.035, 10); cyl(L, 3, x, z, y + 0.03, y + 0.075, 0.028, 10); cyl(L, 2, x, z, y + 0.075, y + 0.085, 0.034, 10); };
const plinth = (L, h = 0.05) => { cbox(L, 2, -0.5, 0, -0.5, 0.5, h, 0.5, 0.01); box(L, 5, -0.5, h - 0.012, -0.505, 0.5, h, -0.49); box(L, 5, -0.5, h - 0.012, 0.49, 0.5, h, 0.505); };
const strip = (L, y = 0.12) => { box(L, 3, -0.4, y, -0.506, 0.4, y + 0.014, -0.49); box(L, 3, -0.4, y, 0.49, 0.4, y + 0.014, 0.506); };

function merge(geoms) {
  const pos = [], nor = [], col = [];
  for (const g0 of geoms) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const P = g.attributes.position.array, N = g.attributes.normal.array;
    for (let i = 0; i < P.length; i += 3) {
      pos.push(P[i], P[i + 1], P[i + 2]); nor.push(N[i], N[i + 1], N[i + 2]);
      // baked ambient occlusion: darker near the floor and on down-facing faces
      const y = P[i + 1], k = 0.55 + 0.45 * Math.min(1, Math.max(0, y / 0.22)), down = N[i + 1] < -0.5 ? 0.7 : 1;
      col.push(k * down, k * down, k * down);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

// Each design is ACE's own: a family look (dark plinth with hazard edge, chamfered painted body, second-colour trim,
// louvres, belt ports, roof beacon) applied to a different silhouette per machine type.
const BUILD = {
  block(L) {
    plinth(L); cbox(L, 0, -0.46, 0.05, -0.46, 0.46, 0.82, 0.46, 0.03); cbox(L, 1, -0.48, 0.82, -0.48, 0.48, 0.9, 0.48, 0.015);
    vent(L, -1, -0.3, 0.3, 0.45, 0.7); port(L, -1, 0); port(L, 1, 0); beacon(L, 0.3, 0.9, 0.3); strip(L, 0.25);
  },
  heat(L) {                                                     // kiln: stepped body, firebox with grille, hopper, twin flues
    plinth(L);
    cbox(L, 0, -0.47, 0.05, -0.45, 0.47, 0.52, 0.42, 0.03);
    cbox(L, 1, -0.47, 0.5, -0.45, 0.47, 0.56, 0.42, 0.012);
    cbox(L, 0, -0.38, 0.56, -0.3, 0.38, 0.7, 0.32, 0.03);
    cyl(L, 1, 0, 0.02, 0.7, 0.8, 0.2, 4, 0.3);                       // hopper (square funnel)
    cyl(L, 2, 0, 0.02, 0.8, 0.83, 0.31, 4);
    for (const x of [-0.3, 0.3]) { cyl(L, 2, x, 0.32, 0.52, 1, 0.065, 14); torus(L, 1, x, 0.75, 0.32, 0.068, 0.012); cyl(L, 2, x, 0.32, 0.98, 1, 0.075, 14); }
    box(L, 2, -0.3, 0.12, -0.462, 0.3, 0.42, -0.44);                // firebox frame
    box(L, 4, -0.24, 0.16, -0.455, 0.24, 0.36, -0.445);             // fire
    for (let k = 0; k < 6; k++) { const x = -0.21 + k * 0.084; box(L, 2, x - 0.01, 0.16, -0.468, x + 0.01, 0.36, -0.452); }
    sideVent(L, -1, -0.3, 0.25, 0.18, 0.42); sideVent(L, 1, -0.3, 0.25, 0.18, 0.42);
    port(L, 1, -0.15); port(L, 1, 0.15); beacon(L, -0.3, 0.7, -0.22); strip(L, 0.46);
  },
  press(L) {                                                    // fabricator: low bed, four posts, head with rollers, side cabinet
    plinth(L);
    cbox(L, 0, -0.46, 0.05, -0.46, 0.46, 0.4, 0.46, 0.025);
    cbox(L, 1, -0.47, 0.38, -0.47, 0.47, 0.44, 0.47, 0.01);
    for (const sx of [-0.42, 0.34]) for (const sz of [-0.42, 0.34]) { cbox(L, 2, sx, 0.44, sz, sx + 0.08, 0.86, sz + 0.08, 0.01); box(L, 5, sx, 0.44, sz, sx + 0.08, 0.47, sz + 0.08); }
    cbox(L, 0, -0.47, 0.84, -0.45, 0.47, 1, 0.45, 0.025);
    cbox(L, 1, -0.47, 0.84, -0.45, 0.47, 0.87, 0.45, 0.008);
    hcyl(L, 2, 0.66, -0.12, -0.34, 0.34, 0.075, 16); hcyl(L, 2, 0.66, 0.12, -0.34, 0.34, 0.075, 16);
    hcyl(L, 1, 0.66, -0.12, -0.36, -0.34, 0.09, 16); hcyl(L, 1, 0.66, 0.12, 0.34, 0.36, 0.09, 16);
    box(L, 6, -0.3, 0.44, -0.3, 0.3, 0.46, 0.3);
    cbox(L, 1, 0.47, 0.05, -0.25, 0.55, 0.32, 0.2, 0.01);           // side cabinet
    box(L, 3, 0.551, 0.22, -0.15, 0.556, 0.26, -0.05);
    vent(L, -1, -0.35, 0.35, 0.14, 0.32, 4); port(L, -1, 0, 0.06); port(L, 1, 0, 0.06);
    beacon(L, 0.35, 1, 0.35); strip(L, 0.3);
  },
  plant(L) {                                                    // process plant: hall + two vessels + pipe rack + roof units
    plinth(L);
    cbox(L, 0, -0.48, 0.05, -0.48, 0.18, 0.6, 0.48, 0.02);
    cbox(L, 1, -0.49, 0.58, -0.49, 0.19, 0.63, 0.49, 0.008);
    railing(L, -0.46, -0.46, 0.16, 0.46, 0.63);
    for (const z of [-0.28, 0.02, 0.3]) { cbox(L, 2, -0.32, 0.63, z - 0.09, -0.06, 0.72, z + 0.09, 0.01); cyl(L, 6, -0.19, z, 0.72, 0.725, 0.05, 12); }
    for (const z of [-0.24, 0.24]) {
      cyl(L, 1, 0.34, z, 0.05, 0.84, 0.15, 24); cyl(L, 1, 0.34, z, 0.84, 0.92, 0.15, 24, 0.06);
      for (const y of [0.25, 0.5, 0.75]) torus(L, 2, 0.34, y, z, 0.152, 0.008);
      ladder(L, 0.34 + 0.165, z, 0.05, 0.86, "z");
      cyl(L, 2, 0.34, z, 0.92, 0.96, 0.03, 8);
    }
    for (const y of [0.4, 0.48]) zcyl(L, 2, 0.24, y, -0.42, 0.42, 0.018);           // pipe rack
    for (const z of [-0.24, 0.24]) hcyl(L, 1, 0.72, z, 0.18, 0.3, 0.025);
    sideVent(L, -1, -0.35, 0.35, 0.18, 0.5, 7);
    vent(L, -1, -0.4, -0.1, 0.12, 0.42); port(L, -1, 0.05); port(L, 1, -0.25); port(L, 1, 0.05);
    beacon(L, -0.4, 0.63, -0.4); strip(L, 0.52);
  },
  drill(L) {                                                    // extractor rig: skid, braced tower, gearhead, shaft into the ground
    cbox(L, 2, -0.5, 0, -0.5, 0.5, 0.06, 0.5, 0.01); box(L, 5, -0.5, 0.05, -0.505, 0.5, 0.06, -0.49);
    const legs = [[-0.36, -0.28], [0.36, -0.28], [-0.36, 0.28], [0.36, 0.28]];
    for (const [x, z] of legs) cbox(L, 0, x - 0.04, 0.06, z - 0.04, x + 0.04, 0.64, z + 0.04, 0.008);
    for (const y of [0.24, 0.44]) { box(L, 2, -0.36, y, -0.29, 0.36, y + 0.02, -0.27); box(L, 2, -0.36, y, 0.27, 0.36, y + 0.02, 0.29); box(L, 2, -0.37, y, -0.28, -0.35, y + 0.02, 0.28); box(L, 2, 0.35, y, -0.28, 0.37, y + 0.02, 0.28); }
    cbox(L, 0, -0.42, 0.62, -0.36, 0.42, 0.86, 0.36, 0.03);
    cbox(L, 1, -0.43, 0.84, -0.37, 0.43, 0.88, 0.37, 0.01);
    cbox(L, 1, -0.2, 0.88, -0.2, 0.2, 0.98, 0.2, 0.02);
    cyl(L, 2, 0, 0, 0.0, 0.62, 0.09, 16); for (let y = 0.1; y < 0.6; y += 0.08) torus(L, 1, 0, y, 0, 0.095, 0.012);
    cyl(L, 2, 0, 0, 0, 0.06, 0.2, 16);
    sideVent(L, -1, -0.25, 0.25, 0.66, 0.82); sideVent(L, 1, -0.25, 0.25, 0.66, 0.82);
    ladder(L, -0.36, -0.33, 0.06, 0.62); railing(L, -0.42, -0.36, 0.42, 0.36, 0.88);
    port(L, -1, 0.25, 0.06); beacon(L, 0.3, 0.98, 0); strip(L, 0.7);
  },
  gen(L) {                                                      // generator house: hall, intake louvres, two banded stacks
    plinth(L);
    cbox(L, 0, -0.48, 0.05, -0.48, 0.48, 0.42, 0.16, 0.02);
    cbox(L, 1, -0.49, 0.4, -0.49, 0.49, 0.44, 0.17, 0.008);
    railing(L, -0.46, -0.46, 0.46, 0.15, 0.44);
    for (const x of [-0.28, 0.02, 0.3]) cbox(L, 2, x - 0.1, 0.44, -0.32, x + 0.1, 0.51, -0.02, 0.01);
    for (const x of [-0.22, 0.22]) {
      cyl(L, 1, x, 0.32, 0.05, 0.2, 0.17, 20); cyl(L, 0, x, 0.32, 0.2, 1, 0.12, 20, 0.105);
      for (const y of [0.45, 0.7, 0.92]) torus(L, 5, x, y, 0.32, 0.11, 0.012);
      cyl(L, 2, x, 0.32, 0.97, 1, 0.115, 20);
      ladder(L, x + 0.14, 0.32, 0.2, 0.95, "z");
    }
    vent(L, -1, -0.42, 0.42, 0.1, 0.36, 7); sideVent(L, 1, -0.4, 0.1, 0.12, 0.36);
    port(L, 1, 0, 0.06); beacon(L, 0.4, 0.44, -0.4); strip(L, 0.38);
  },
  crate(L) {                                                    // storage: framed box with ribbed panels and a hatch
    cbox(L, 0, -0.47, 0, -0.47, 0.47, 0.94, 0.47, 0.02);
    for (const sx of [-0.5, 0.44]) for (const sz of [-0.5, 0.44]) box(L, 2, sx, 0, sz, sx + 0.06, 1, sz + 0.06);
    box(L, 2, -0.5, 0, -0.5, 0.5, 0.06, 0.5);
    for (let z = -0.36; z <= 0.36; z += 0.12) { box(L, 1, -0.49, 0.1, z - 0.015, -0.47, 0.86, z + 0.015); box(L, 1, 0.47, 0.1, z - 0.015, 0.49, 0.86, z + 0.015); }
    cbox(L, 2, -0.5, 0.94, -0.5, 0.5, 1, 0.5, 0.01);
    box(L, 1, -0.25, 0.18, -0.49, 0.25, 0.8, -0.47); box(L, 2, -0.22, 0.46, -0.495, 0.22, 0.5, -0.47);
    box(L, 3, -0.06, 0.86, -0.5, 0.06, 0.89, -0.48);
    port(L, -1, 0.35, 0.06); port(L, 1, -0.35, 0.06);
  },
  tank(L) { cyl(L, 2, 0, 0, 0, 0.05, 0.5, 24); cyl(L, 0, 0, 0, 0.05, 0.88, 0.46, 32); cyl(L, 1, 0, 0, 0.88, 1, 0.46, 32, 0.3);
    for (const y of [0.25, 0.5, 0.75]) torus(L, 2, 0, y, 0, 0.462, 0.012); ladder(L, 0.47, 0, 0.05, 0.9, "z"); railing(L, -0.3, -0.3, 0.3, 0.3, 1); },
  station(L) {                                                  // platform with posts, canopy, cabin and a sign band
    cbox(L, 2, -0.5, 0, -0.5, 0.5, 0.12, 0.5, 0.01); box(L, 5, -0.5, 0.11, -0.505, 0.5, 0.12, -0.49);
    for (const sx of [-0.46, 0.42]) for (const sz of [-0.46, -0.05, 0.38]) cbox(L, 2, sx, 0.12, sz, sx + 0.04, 0.86, sz + 0.04, 0.008);
    cbox(L, 0, -0.5, 0.86, -0.5, 0.5, 0.94, 0.5, 0.02); cbox(L, 1, -0.5, 0.78, -0.51, 0.5, 0.86, -0.48, 0.008);
    cbox(L, 0, -0.25, 0.12, 0.12, 0.25, 0.6, 0.46, 0.02); box(L, 6, -0.18, 0.3, 0.115, 0.18, 0.5, 0.125); box(L, 3, -0.18, 0.52, 0.114, 0.18, 0.54, 0.12);
    for (let x = -0.4; x <= 0.4; x += 0.2) box(L, 2, x - 0.004, 0.94, -0.5, x + 0.004, 0.96, 0.5);
    beacon(L, 0.4, 0.94, 0.4);
  },
  split(L) { cbox(L, 2, -0.5, 0, -0.5, 0.5, 0.7, 0.5, 0.06); cbox(L, 0, -0.42, 0.7, -0.42, 0.42, 1, 0.42, 0.06); box(L, 3, -0.2, 0.5, -0.52, 0.2, 0.58, 0.52); box(L, 6, -0.3, 0.1, -0.505, 0.3, 0.45, 0.505); box(L, 6, -0.505, 0.1, -0.3, 0.505, 0.45, 0.3); },
  cpole(L) {                                                    // belt / pipe support: foot plate, post, plate on top (no facing, so it fits any belt)
    cbox(L, 2, -0.35, 0, -0.35, 0.35, 0.05, 0.35, 0.01); cyl(L, 2, 0, 0, 0.05, 0.86, 0.09, 12);
    cbox(L, 2, -0.5, 0.86, -0.5, 0.5, 0.93, 0.5, 0.01); box(L, 5, -0.1, 0.22, -0.1, 0.1, 0.28, 0.1); },
  pole(L) { cyl(L, 2, 0, 0, 0, 0.05, 0.5, 10); cyl(L, 2, 0, 0, 0, 0.9, 0.12, 10); box(L, 2, -0.5, 0.86, -0.08, 0.5, 0.92, 0.08);
    for (const x of [-0.4, 0.4]) { cyl(L, 1, x, 0, 0.92, 0.97, 0.1, 10); cyl(L, 1, x, 0, 0.97, 1, 0.07, 10); } box(L, 5, -0.12, 0.3, -0.13, 0.12, 0.34, 0.13); },
  sink(L) {                                                     // recycler: heavy base, ribbed funnel, glowing core
    plinth(L); cbox(L, 0, -0.45, 0.05, -0.45, 0.45, 0.42, 0.45, 0.04); cbox(L, 1, -0.46, 0.4, -0.46, 0.46, 0.45, 0.46, 0.01);
    cyl(L, 0, 0, 0, 0.45, 0.92, 0.24, 32, 0.47); for (let a = 0; a < 12; a++) { const t = (a / 12) * Math.PI * 2; const g = new THREE.BoxGeometry(0.02, 0.5, 0.03); g.rotateZ(-0.47 * Math.cos(t) * 0); g.translate(0, 0.68, 0); const m = new THREE.Matrix4().makeRotationY(t); const tilt = new THREE.Matrix4().makeRotationZ(-0.43); g.translate(0, -0.68, 0); g.applyMatrix4(tilt); g.translate(0.355, 0.68, 0); g.applyMatrix4(m); part(L, 2, g); }
    torus(L, 1, 0, 0.93, 0, 0.47, 0.025); cyl(L, 4, 0, 0, 0.88, 0.9, 0.2, 24); cyl(L, 6, 0, 0, 0.9, 0.905, 0.22, 24);
    vent(L, -1, -0.3, 0.3, 0.12, 0.35); port(L, -1, -0.35, 0.06); port(L, -1, 0.35, 0.06); strip(L, 0.32);
  },
  landmark(L) { plinth(L); cbox(L, 0, -0.45, 0.05, -0.45, 0.45, 0.5, 0.45, 0.03); cbox(L, 1, -0.3, 0.5, -0.3, 0.3, 0.8, 0.3, 0.03); railing(L, -0.44, -0.44, 0.44, 0.44, 0.5);
    cyl(L, 2, 0, 0, 0.8, 1, 0.03, 8); box(L, 5, -0.2, 0.98, -0.01, 0.2, 1, 0.01); vent(L, -1, -0.3, 0.3, 0.12, 0.4); strip(L, 0.2); },
  wall(L) { box(L, 0, -0.5, 0.04, -0.5, 0.5, 0.96, 0.5); box(L, 2, -0.5, 0, -0.52, 0.5, 0.05, 0.52); box(L, 2, -0.5, 0.95, -0.52, 0.5, 1, 0.52);
    for (const x of [-0.25, 0, 0.25]) box(L, 1, x - 0.004, 0.05, -0.51, x + 0.004, 0.95, 0.51); },
  glass(L) {                                                    // painted frame (top, bottom, both sides) + one pane
    box(L, 0, -0.5, 0, -0.5, 0.5, 0.05, 0.5); box(L, 0, -0.5, 0.95, -0.5, 0.5, 1, 0.5);
    box(L, 0, -0.5, 0.05, -0.5, 0.5, 0.95, -0.47); box(L, 0, -0.5, 0.05, 0.47, 0.5, 0.95, 0.5);
    box(L, 7, -0.12, 0.05, -0.47, 0.12, 0.95, 0.47);
  },
  pillar(L) { box(L, 0, -0.45, 0, -0.45, 0.45, 1, 0.45); box(L, 2, -0.52, 0, -0.52, 0.52, 0.06, 0.52); box(L, 2, -0.52, 0.94, -0.52, 0.52, 1, 0.52); },
  roof(L) { box(L, 0, -0.5, 0, -0.5, 0.5, 1, 0.5); },
};

// kind -> [{ slot material name, geometry }]
export function makeKit() {
  const kit = {};
  for (const [k, fn] of Object.entries(BUILD)) {
    const L = []; fn(L);
    kit[k] = SLOTS.map((m, i) => ({ mat: m, geo: L.some(([s]) => s === i) ? merge(L.filter(([s]) => s === i).map(([, g]) => g)) : null })).filter((p) => p.geo);
  }
  // foundation: concrete deck on top (uv 0..1 = one tile), metal sides
  const f = new THREE.BoxGeometry(1, 1, 1); f.translate(0, 0.5, 0);
  f.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(f.attributes.position.count * 3).fill(1), 3));
  kit.foundation = [{ mat: ["deckSide", "deckSide", "deck", "deckSide", "deckSide", "deckSide"], geo: f }];
  return kit;
}
