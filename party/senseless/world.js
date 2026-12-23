// ACE Senseless world: turns a level (SPEC.md section 2) into three.js meshes, and keeps each thing's look in step
// with its state. Everything is built from code: canvas textures, boxes and cylinders. No models except avatars.
//
// For the blind player every material is an "echo" material instead: black, except where an echo ring (a clap, a
// footstep, a sound) passes, which lights the edges of walls and floor tiles and the outlines of people and things.
import * as THREE from "../../shared/vendor/three-ace.min.js";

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

function echoMaterial(grid, tint = 1) {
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

// ---- Canvas textures ------------------------------------------------------------------------------------------------
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function surfaceTex(base, dark, kind, seed) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  const r = rng(seed);
  for (let i = 0; i < 1600; i++) {               // speckle
    g.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${0.02 + r() * 0.05})`;
    const s = 1 + r() * 3;
    g.fillRect(r() * 256, r() * 256, s, s);
  }
  for (let i = 0; i < 7; i++) {                  // stains
    const x = r() * 256, y = r() * 256, rad = 20 + r() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, "rgba(0,0,0,0.10)"); grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  }
  g.strokeStyle = dark;
  if (kind === "wall") {
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, 253, 253);
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 86); g.lineTo(256, 86); g.moveTo(0, 172); g.lineTo(256, 172); g.stroke();
    g.fillStyle = "rgba(0,0,0,0.25)";
    for (const [x, y] of [[12, 12], [244, 12], [12, 244], [244, 244]]) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(0, 226, 256, 30);   // dirt at the foot of the wall
  } else if (kind === "floor") {
    g.lineWidth = 4; g.strokeRect(2, 2, 252, 252);
    g.lineWidth = 1; g.globalAlpha = 0.5;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
    g.globalAlpha = 1;
  } else if (kind === "grate") {
    g.fillStyle = "rgba(0,0,0,0.55)";
    for (let y = 8; y < 256; y += 16) for (let x = 8; x < 256; x += 16) g.fillRect(x - 5, y - 2, 10, 4);
    g.lineWidth = 4; g.strokeRect(2, 2, 252, 252);
  } else if (kind === "water") {
    g.globalAlpha = 0.25; g.strokeStyle = "#ffffff"; g.lineWidth = 1.5;
    for (let i = 0; i < 18; i++) { g.beginPath(); const y = r() * 256; g.moveTo(r() * 256, y); g.bezierCurveTo(r() * 256, y - 8, r() * 256, y + 8, r() * 256, y); g.stroke(); }
    g.globalAlpha = 1;
  } else if (kind === "crate") {
    g.lineWidth = 14; g.strokeRect(7, 7, 242, 242);
    g.lineWidth = 10; g.beginPath(); g.moveTo(10, 10); g.lineTo(246, 246); g.stroke();
    g.fillStyle = "rgba(0,0,0,0.25)"; for (let y = 40; y < 256; y += 44) g.fillRect(14, y, 228, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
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
  const m = new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: emissive, roughness: 0.8 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  mesh.userData.redraw = fn => { fn(g, c.width, c.height); t.needsUpdate = true; };
  return mesh;
}

// ---- The level --------------------------------------------------------------------------------------------------
export function cellCentre(c, r) { return [c * CELL + CELL / 2, r * CELL + CELL / 2]; }

export function buildWorld(level, { blind = false, renderer = null } = {}) {
  const pal = PALETTES[level.palette] || PALETTES.works;
  const root = new THREE.Group();
  const map = level.map;
  const W = level.w, H = level.h;
  const ch = (c, r) => (r >= 0 && r < H && c >= 0 && c < W ? map[r][c] : "#");
  const isWallish = (c, r) => "#w_".includes(ch(c, r));
  const thingAt = new Map();
  for (const t of level.things) thingAt.set(t.at[0] + "," + t.at[1], t);
  const doorCells = new Set(level.things.filter(t => t.type === "door").map(t => t.at[0] + "," + t.at[1]));

  const disposables = [];
  const mat = (opts, grid = false, tint = 1) => {
    const m = blind ? echoMaterial(grid, tint) : new THREE.MeshStandardMaterial(opts);
    disposables.push(m);
    return m;
  };
  const seed = [...String(level.id)].reduce((a, ch2) => a * 31 + ch2.charCodeAt(0), 7);
  const tex = {};
  if (!blind) {
    tex.wall = surfaceTex(pal.wall, pal.trim, "wall", seed);
    tex.floor = surfaceTex(pal.floor, pal.trim, "floor", seed + 1);
    tex.grate = surfaceTex("#4a4f55", "#202428", "grate", seed + 2);
    tex.water = surfaceTex("#1d4a55", "#0e2a31", "water", seed + 3);
    tex.crate = surfaceTex("#7a5a35", "#4a361f", "crate", seed + 4);
    Object.values(tex).forEach(t => disposables.push(t));
  }

  // Walls: one instanced box per # cell
  const walls = [], floors = { floor: [], grate: [], water: [], exit: [] }, rails = [], glass = [];
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const k = ch(c, r);
    if (k === "#") walls.push([c, r]);
    else if (k === " " || k === "x") { /* pit */ }
    else {
      if (k === "_") rails.push([c, r]);
      if (k === "w") glass.push([c, r]);
      (k === "=" ? floors.grate : k === "~" ? floors.water : k === "E" ? floors.exit : floors.floor).push([c, r]);
    }
  }
  const tmp = new THREE.Object3D();
  if (walls.length) {
    const g = new THREE.BoxGeometry(CELL, WALL_H, CELL);
    const m = mat({ map: tex.wall, roughness: 0.92, metalness: 0.02 }, true);
    const im = new THREE.InstancedMesh(g, m, walls.length);
    walls.forEach(([c, r], i) => { tmp.position.set(c * CELL + 1, WALL_H / 2, r * CELL + 1); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
    im.receiveShadow = true;
    root.add(im);
    disposables.push(g);
    // a dark skirting trim and a top cap so wall tops read as solid from the third-person camera
    if (!blind) {
      const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, 0.06, CELL), new THREE.MeshStandardMaterial({ color: pal.trim, roughness: 1 }), walls.length);
      walls.forEach(([c, r], i) => { tmp.position.set(c * CELL + 1, WALL_H + 0.03, r * CELL + 1); tmp.updateMatrix(); cap.setMatrixAt(i, tmp.matrix); });
      root.add(cap);
    }
  }
  const floorGeo = new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2);
  disposables.push(floorGeo);
  for (const [kind, cells] of Object.entries(floors)) {
    if (!cells.length) continue;
    const m = kind === "exit"
      ? mat({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.35, roughness: 0.6 }, true, 1.3)
      : kind === "water" ? mat({ map: tex.water, color: "#9fd6e0", roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.92 }, true)
      : mat({ map: tex[kind], roughness: 0.95 }, true);
    const im = new THREE.InstancedMesh(floorGeo, m, cells.length);
    cells.forEach(([c, r], i) => { tmp.position.set(c * CELL + 1, kind === "water" ? 0.03 : 0, r * CELL + 1); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
    im.receiveShadow = true;
    root.add(im);
  }
  // a low dark ceiling over every open cell, so rooms feel shut in (the blind's echo draws its tile lines too)
  {
    const open = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (ch(c, r) !== "#") open.push([c, r]);
    if (open.length) {
      const g = new THREE.PlaneGeometry(CELL, CELL).rotateX(Math.PI / 2);
      const m = mat({ color: pal.trim, roughness: 1, map: tex.floor }, true, 0.5);
      const im = new THREE.InstancedMesh(g, m, open.length);
      open.forEach(([c, r], i) => { tmp.position.set(c * CELL + 1, WALL_H, r * CELL + 1); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
      root.add(im);
      disposables.push(g);
    }
  }
  // pits: a black floor far below, and dark shaft walls so the hole has depth
  {
    const pitCells = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (" x".includes(ch(c, r))) pitCells.push([c, r]);
    if (pitCells.length) {
      const g = new THREE.BoxGeometry(CELL, 0.1, CELL);
      const m = mat({ color: "#000000", roughness: 1 });
      const im = new THREE.InstancedMesh(g, m, pitCells.length);
      pitCells.forEach(([c, r], i) => { tmp.position.set(c * CELL + 1, -9, r * CELL + 1); tmp.updateMatrix(); im.setMatrixAt(i, tmp.matrix); });
      root.add(im);
      const shaft = [];
      for (const [c, r] of pitCells) for (const [dc, dr, rot] of [[0, -1, 0], [0, 1, Math.PI], [-1, 0, Math.PI / 2], [1, 0, -Math.PI / 2]]) {
        if (!" x".includes(ch(c + dc, r + dr))) shaft.push([c, r, dc, dr, rot]);
      }
      if (shaft.length) {
        const sg = new THREE.PlaneGeometry(CELL, 9);
        const sm = mat({ color: pal.trim, roughness: 1, side: THREE.DoubleSide }, true, 0.6);
        const sim = new THREE.InstancedMesh(sg, sm, shaft.length);
        shaft.forEach(([c, r, dc, dr, rot], i) => {
          tmp.position.set(c * CELL + 1 + dc * 1, -4.5, r * CELL + 1 + dr * 1);
          tmp.rotation.set(0, rot, 0); tmp.updateMatrix(); sim.setMatrixAt(i, tmp.matrix);
        });
        tmp.rotation.set(0, 0, 0);
        root.add(sim);
        disposables.push(sg);
      }
      disposables.push(g);
    }
  }
  // Railings: posts + two bars along the cell (direction from neighbours), blocks walking only
  const along = (c, r) => (isWallish(c - 1, r) || isWallish(c + 1, r) || doorCells.has((c - 1) + "," + r) || doorCells.has((c + 1) + "," + r)) ? "x" : "z";
  if (rails.length) {
    const metal = mat({ color: "#8a8f96", metalness: 0.7, roughness: 0.35 });
    const bar = new THREE.BoxGeometry(CELL, 0.06, 0.06), post = new THREE.BoxGeometry(0.08, 1.1, 0.08);
    disposables.push(bar, post);
    for (const [c, r] of rails) {
      const grp = new THREE.Group();
      grp.position.set(c * CELL + 1, 0, r * CELL + 1);
      if (along(c, r) === "z") grp.rotation.y = Math.PI / 2;
      for (const y of [0.55, 1.05]) { const b = new THREE.Mesh(bar, metal); b.position.y = y; grp.add(b); }
      for (const x of [-0.95, 0, 0.95]) { const p = new THREE.Mesh(post, metal); p.position.set(x, 0.55, 0); grp.add(p); }
      const kick = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.14, 0.05), mat({ color: pal.accent, emissive: pal.accent, emissiveIntensity: 0.15 }));
      kick.position.y = 0.07; grp.add(kick);
      root.add(grp);
    }
  }
  if (glass.length) {
    const gm = blind ? mat({}, true) : new THREE.MeshPhysicalMaterial({ color: "#bfe3ff", roughness: 0.05, metalness: 0, transmission: 0, transparent: true, opacity: 0.18, side: THREE.DoubleSide });
    const frame = mat({ color: "#2b3138", metalness: 0.6, roughness: 0.4 });
    for (const [c, r] of glass) {
      const grp = new THREE.Group();
      grp.position.set(c * CELL + 1, 0, r * CELL + 1);
      if (along(c, r) === "z") grp.rotation.y = Math.PI / 2;
      const pane = new THREE.Mesh(new THREE.BoxGeometry(CELL, WALL_H, 0.06), gm);
      pane.position.y = WALL_H / 2; grp.add(pane);
      for (const y of [0.04, WALL_H - 0.04]) { const f = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.08, 0.14), frame); f.position.y = y; grp.add(f); }
      root.add(grp);
    }
  }

  // Lamps (sighted): point lights spread over the open floor, and a glowing fixture where each hangs
  const lights = [];
  if (!blind) {
    const open = [];
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (".BDME~=".includes(ch(c, r)) || /[a-zA-Z]/.test(ch(c, r)) && !"Ex".includes(ch(c, r))) open.push([c, r]);
    const picks = [];
    const spacing = 4.5;
    for (const [c, r] of open.sort(() => 0)) {
      if (picks.every(([a, b]) => Math.hypot(a - c, b - r) >= spacing)) picks.push([c, r]);
    }
    const n = Math.min(10, picks.length);
    const fixtureGeo = new THREE.BoxGeometry(0.7, 0.05, 0.18);
    const fixtureMat = new THREE.MeshStandardMaterial({ color: pal.lamp, emissive: pal.lamp, emissiveIntensity: 1.4 });
    disposables.push(fixtureGeo, fixtureMat);
    for (let i = 0; i < n; i++) {
      const [c, r] = picks[Math.floor(i * picks.length / n)];
      const L = new THREE.PointLight(pal.lamp, 26, 13, 1.5);
      L.position.set(c * CELL + 1, 2.75, r * CELL + 1);
      L.userData.cell = c + "," + r;
      L.userData.base = 26;
      root.add(L);
      lights.push(L);
      const f = new THREE.Mesh(fixtureGeo, fixtureMat.clone());
      L.userData.fixture = f;
      f.position.set(c * CELL + 1, 2.97, r * CELL + 1);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.26), new THREE.MeshStandardMaterial({ color: "#1c1c1c", roughness: 0.7 }));
      housing.position.set(c * CELL + 1, 3.02, r * CELL + 1);
      root.add(housing);
      root.add(f);
    }
  }

  // Things
  const things = new Map();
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
  const metal = mat({ color: "#59606a", metalness: 0.6, roughness: 0.45 });
  const dark = mat({ color: "#1d2025", metalness: 0.4, roughness: 0.6 });

  for (const t of level.things) {
    const grp = new THREE.Group();
    grp.userData.thing = t.id;
    const rec = { t, grp, on: null, anim: 0, set: () => {}, tick: () => {} };
    const [cx, cz] = cellCentre(t.at[0], t.at[1]);
    if (t.type === "door") {
      const ax = along(t.at[0], t.at[1]);
      grp.position.set(cx, 0, cz);
      if (ax === "z") grp.rotation.y = Math.PI / 2;
      const slabM = mat({ color: "#59616b", metalness: 0.55, roughness: 0.4 }, true);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(CELL - 0.06, WALL_H, 0.36), slabM);
      slab.position.y = WALL_H / 2;
      // hazard stripes and a status strip on both faces
      if (!blind) {
        const stripes = canvasPlane(1.6, 0.35, 256, (g, w, h) => {
          g.fillStyle = "#1a1a1a"; g.fillRect(0, 0, w, h);
          g.fillStyle = "#e8b931";
          for (let x = -h; x < w + h; x += h) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h / 2, 0); g.lineTo(x + h, 0); g.lineTo(x + h / 2, h); g.fill(); }
        }, 0.15);
        for (const s of [1, -1]) { const p = stripes.clone(); p.position.set(0, -WALL_H / 2 + 0.35, s * 0.185); if (s < 0) p.rotation.y = Math.PI; slab.add(p); }
      }
      const strip = new THREE.Mesh(new THREE.BoxGeometry(CELL - 0.3, 0.06, 0.4), glow("#ff5a4f", 1.6));
      strip.position.y = WALL_H - 0.3; slab.add(strip);
      grp.add(slab);
      const frameM = mat({ color: pal.trim, metalness: 0.5, roughness: 0.5 });
      for (const x of [-CELL / 2 + 0.06, CELL / 2 - 0.06]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, WALL_H, 0.5), frameM); f.position.set(x, WALL_H / 2, 0); grp.add(f); }
      rec.open = 0;
      rec.set = on => {
        rec.on = on;
        if (!blind) strip.material.color.set(on ? "#3ddc84" : "#ff5a4f"), strip.material.emissive.set(on ? "#3ddc84" : "#ff5a4f");
      };
      rec.tick = dt => {
        const want = rec.on ? 1 : 0;
        rec.open += (want - rec.open) * Math.min(1, dt * 3.2);
        slab.position.y = WALL_H / 2 - rec.open * (WALL_H - 0.04);
        slab.visible = rec.open < 0.99;
      };
      rec.solid = () => rec.open < 0.6;
    } else if (t.type === "bridge") {
      const cells = t.cells && t.cells.length ? t.cells : [[t.at[0], t.at[1]]];
      const slabs = cells.map(([c, r]) => {
        const s = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.18, CELL), mat({ color: "#6f757d", metalness: 0.5, roughness: 0.5, map: tex.grate }, true));
        s.position.set(c * CELL + 1, -0.09, r * CELL + 1);
        root.add(s);
        return s;
      });
      rec.k = 0;
      rec.set = on => { rec.on = on; };
      rec.tick = dt => {
        rec.k += ((rec.on ? 1 : 0) - rec.k) * Math.min(1, dt * 4);
        for (const s of slabs) { s.scale.set(Math.max(0.001, rec.k), 1, 1); s.visible = rec.k > 0.02; }
      };
    } else if (t.type === "plate") {
      grp.position.set(cx, 0, cz);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.86, 0.06, 32), dark);
      base.position.y = 0.03; grp.add(base);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.06, 32), mat({ color: "#8a8f96", metalness: 0.6, roughness: 0.35 }));
      top.position.y = 0.08; grp.add(top);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.03, 8, 40), glow(pal.accent, 0.4));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07; grp.add(ring);
      if (t.need > 1 && !blind) {
        const lab = canvasPlane(0.6, 0.3, 128, (g, w, h) => { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.fillStyle = pal.accent; g.font = "700 60px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("×" + t.need, w / 2, h / 2); }, 0.8);
        lab.rotation.x = -Math.PI / 2; lab.position.y = 0.115; grp.add(lab);
      }
      rec.set = on => { rec.on = on; if (!blind) ring.material.emissiveIntensity = on ? 2.4 : 0.4; };
      rec.tick = () => { top.position.y = rec.on ? 0.05 : 0.08; };
    } else if (t.type === "button" || t.type === "lever" || t.type === "keypad" || t.type === "dial") {
      sideMount(t, grp);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(t.type === "keypad" ? 0.7 : 0.5, t.type === "keypad" ? 0.9 : 0.6, 0.08), dark);
      grp.add(panel);
      if (!t.at[2]) { grp.position.y = 0; panel.position.y = 1.2; }    // free-standing: on a post
      if (!t.at[2]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.2, 0.12), metal); post.position.y = 0.6; grp.add(post); }
      const py = panel.position.y;
      if (t.type === "button") {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 24), glow("#ff6b5a", 0.6));
        b.rotation.x = Math.PI / 2; b.position.set(0, py, 0.07); grp.add(b);
        rec.set = on => { rec.on = on; if (!blind) { const col = on ? "#3ddc84" : "#ff6b5a"; b.material.color.set(col); b.material.emissive.set(col); } };
        rec.tick = () => { b.position.z = rec.on ? 0.045 : 0.07; };
      } else if (t.type === "lever") {
        const pivot = new THREE.Group(); pivot.position.set(0, py, 0.06); grp.add(pivot);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.45, 12), metal); arm.position.y = 0.22; pivot.add(arm);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), glow("#e8b931", 0.4)); knob.position.y = 0.46; pivot.add(knob);
        rec.a = 0;
        rec.set = on => { rec.on = on; };
        rec.tick = dt => { rec.a += ((rec.on ? -0.7 : 0.7) - rec.a) * Math.min(1, dt * 8); pivot.rotation.x = rec.a; };
      } else if (t.type === "keypad") {
        const set = SYMBOLS[t.symbols || "shapes"];
        const cols = set.length > 6 ? 3 : 2, rows = Math.ceil(set.length / cols);
        const face = blind ? null : canvasPlane(0.6, 0.8, 256, () => {}, 0.6);
        const draw = (lit, entry) => face && face.userData.redraw((g, w, h) => {
          g.fillStyle = "#101418"; g.fillRect(0, 0, w, h);
          g.fillStyle = "#1b222a"; g.fillRect(8, 8, w - 16, 40);
          (entry || []).forEach((s, i) => drawSymbol(g, s, 30 + i * 34, 28, 26, "#bfe3ff"));
          set.forEach((s, i) => {
            const cx2 = (i % cols + 0.5) * (w / cols), cy2 = 60 + (Math.floor(i / cols) + 0.5) * ((h - 70) / rows);
            g.fillStyle = lit === s ? "#3a4d60" : "#222a33";
            g.fillRect(cx2 - 46, cy2 - 40, 92, 80);
            drawSymbol(g, s, cx2, cy2, 52, "#e6edf5");
            g.fillStyle = "#6b7785"; g.font = "600 16px Manrope, sans-serif"; g.fillText(String(i + 1), cx2 - 38, cy2 - 22);
          });
        });
        if (face) { face.position.set(0, py, 0.045); grp.add(face); draw(null, []); }
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), glow("#ff5a4f", 1.4));
        led.position.set(0.28, py + 0.4, 0.05); grp.add(led);
        rec.draw = draw;
        rec.set = (on, st) => {
          rec.on = on;
          if (!blind) { const col = on ? "#3ddc84" : "#ff5a4f"; led.material.color.set(col); led.material.emissive.set(col); }
          if (st && Array.isArray(st.entry)) draw(rec.lit, st.entry);
          rec.entry = st && st.entry;
        };
        rec.flash = sym => { rec.lit = sym; draw(sym, rec.entry); clearTimeout(rec.ft); rec.ft = setTimeout(() => { rec.lit = null; draw(null, rec.entry); }, 380); };
      } else if (t.type === "dial") {
        const n = t.positions || (SYMBOLS[t.symbols || "digits"] || []).length || 6;
        const set = SYMBOLS[t.symbols || "digits"];
        const face = blind ? null : canvasPlane(0.48, 0.48, 256, (g, w) => {
          g.fillStyle = "#14181d"; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 2, 0, 7); g.fill();
          for (let i = 0; i < n; i++) {
            const a = -Math.PI / 2 + i * Math.PI * 2 / n;
            const sym = n <= set.length ? set[i] : String(i);
            drawSymbol(g, sym, w / 2 + Math.cos(a) * w * 0.36, w / 2 + Math.sin(a) * w * 0.36, w * 0.13, "#e6edf5");
          }
        }, 0.5);
        if (face) { face.position.set(0, py, 0.045); grp.add(face); }
        const knob = new THREE.Group(); knob.position.set(0, py, 0.06); grp.add(knob);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 24), metal); hub.rotation.x = Math.PI / 2; knob.add(hub);
        const ptr = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.14, 0.02), glow(pal.accent, 1.2)); ptr.position.y = 0.09; knob.add(ptr);
        rec.a = 0; rec.pos = 0; rec.n = n;
        rec.set = (on, st) => { rec.on = on; if (st && typeof st.pos === "number") rec.pos = st.pos; };
        rec.tick = dt => { const want = -rec.pos * Math.PI * 2 / n; let d = want - rec.a; d = Math.atan2(Math.sin(d), Math.cos(d)); rec.a += d * Math.min(1, dt * 12); knob.rotation.z = rec.a; };
      }
    } else if (t.type === "sign") {
      sideMount(t, grp, 0.02);
      const code = Array.isArray(t.show) ? t.show : [];
      const w = Math.max(1.1, Math.min(1.9, 0.5 + code.length * 0.38)), h = code.length ? 0.95 : 0.6;
      const p = canvasPlane(w, h, 512, (g, cw, chh) => {
        g.fillStyle = "#efe7d6"; g.fillRect(0, 0, cw, chh);
        g.strokeStyle = "#2a2420"; g.lineWidth = 10; g.strokeRect(5, 5, cw - 10, chh - 10);
        g.fillStyle = "#2a2420";
        g.font = `700 ${code.length ? 70 : 96}px Rajdhani, Manrope, sans-serif`;
        g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(String(t.text || "").toUpperCase().slice(0, 28), cw / 2, code.length ? chh * 0.26 : chh / 2, cw - 30);
        const s = Math.min(110, (cw - 40) / Math.max(1, code.length));
        code.forEach((sym, i) => drawSymbol(g, sym, cw / 2 + (i - (code.length - 1) / 2) * s, chh * 0.66, s * 0.8, "#2a2420"));
        if (t.icon) { g.font = "64px serif"; g.fillText(String(t.icon).slice(0, 2), 50, chh / 2); }
      }, 0.35);
      grp.add(p);
      if (!t.at[2]) { grp.position.y = 1.5; }
    } else if (t.type === "light") {
      sideMount(t, grp, 0.06);
      if (!t.at[2]) grp.position.y = 2.6;
      const col = t.color || pal.accent;
      const bulbM = glow(col, 0.1);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 20, 14), bulbM); grp.add(bulb);
      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10, 1, true), mat({ color: "#2b3138", wireframe: true })); grp.add(cage);
      const L = new THREE.PointLight(col, 0, 7, 1.5); grp.add(L);
      rec.set = on => { rec.on = on; bulbM.emissiveIntensity = on ? 3.2 : 0.08; L.intensity = on ? 6 : 0; };
    } else if (t.type === "speaker") {
      grp.position.set(cx, 0, cz);
      if (t.at[2]) sideMount(t, grp, 0.2);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.4), dark); box.position.y = t.at[2] ? 0 : 0.35; grp.add(box);
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.06, 0.08, 20), metal); cone.rotation.x = Math.PI / 2; cone.position.set(0, box.position.y + 0.08, 0.21); grp.add(cone);
      rec.cone = cone;
      rec.set = on => { rec.on = on; };
      rec.kick = 0;
      rec.tick = dt => { rec.kick = Math.max(0, rec.kick - dt * 4); cone.position.z = 0.21 + Math.sin(performance.now() / 30) * 0.012 * rec.kick; };
    } else if (t.type === "beam") {
      grp.position.set(cx, 0, cz);
      if (t.side === "ew") grp.rotation.y = Math.PI / 2;
      const lines = [];
      for (const y of [0.3, 0.75, 1.2, 1.65]) {
        const l = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.025, 0.025), glow("#ff2d2d", 3));
        l.position.y = y; grp.add(l); lines.push(l);
      }
      for (const x of [-CELL / 2 + 0.05, CELL / 2 - 0.05]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.8, 0.1), dark); e.position.set(x, 0.9, 0); grp.add(e); }
      const L = blind ? null : new THREE.PointLight("#ff3030", 3, 4, 2);
      if (L) { L.position.y = 1; grp.add(L); }
      rec.set = on => { rec.on = on; lines.forEach(l => { l.visible = on; }); if (L) L.intensity = on ? 3 : 0; };
      rec.tick = () => { if (rec.on && !blind) lines.forEach((l, i) => { l.material.emissiveIntensity = 2.4 + Math.sin(performance.now() / 70 + i) * 0.8; }); };
    } else if (t.type === "dark") {
      const cells = t.cells && t.cells.length ? t.cells : [[t.at[0], t.at[1]]];
      rec.cells = new Set(cells.map(([c, r]) => c + "," + r));
      rec.set = on => { rec.on = on; };
    } else if (t.type === "crate") {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), mat({ map: tex.crate, roughness: 0.85 }));
      box.position.y = 0.8; grp.add(box);
      grp.position.set(cx, 0, cz);
      rec.want = [cx, cz];
      rec.setCell = (c, r) => { rec.want = cellCentre(c, r); rec.cell = [c, r]; };
      rec.cell = [t.at[0], t.at[1]];
      rec.tick = dt => { grp.position.x += (rec.want[0] - grp.position.x) * Math.min(1, dt * 8); grp.position.z += (rec.want[1] - grp.position.z) * Math.min(1, dt * 8); };
    }
    root.add(grp);
    things.set(t.id, rec);
  }

  // The exit: a soft column of light over the exit pads (sighted only)
  if (!blind && floors.exit.length) {
    const xs = floors.exit.map(([c]) => c), zs = floors.exit.map(([, r]) => r);
    const ex = (Math.min(...xs) + Math.max(...xs) + 1) * CELL / 2, ez = (Math.min(...zs) + Math.max(...zs) + 1) * CELL / 2;
    const L = new THREE.PointLight(pal.accent, 10, 9, 1.4); L.position.set(ex, 2.2, ez); root.add(L);
  }

  return {
    root, things, palette: pal, lights,
    dispose() {
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      disposables.forEach(d => d.dispose && d.dispose());
    },
  };
}
