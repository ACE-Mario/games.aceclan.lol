// ACE Hangout look: the "warm clubhouse" art direction (picked by the person, Dec 9).
// Every room is built by its own module with its own colours, so this pass runs once over each room after it's built
// and pulls them into one palette: a friends' games room at night. Warm lamp light, walls and ceilings you can actually
// see (no black void overhead), wood beams, soft shadows under furniture, and ACE purple only as an accent.
//
// Rules it keeps (from the person):
// - Not glossy, not bright: everything goes matte and the exposure comes down a little, so Medium/High still sit
//   within a few % of Low.
// - No blinking or flashing (nothing here animates).
// - Screens, signs and anything drawn on a canvas are left alone, so text stays readable.
//
// Profiles: "calm" rooms get the full look; "loud" rooms (arcade, casino, studio) keep more of their colour and glow
// inside the same palette; rooms with a look of their own are skipped (the cinema needs the dark, the Town Square is
// outdoors with a day/night sky, the Walk-in Dungeon shows the Tabletop map as it is), and so are rooms people made
// in build mode (they picked their own theme).
import * as THREE from "../shared/vendor/three-ace.min.js";

export const PROFILE = {
  lounge: "calm", hallway: "calm", trophies: "calm", history: "calm", cardroom: "calm", chessroom: "calm",
  tabletop: "calm", maproom: "calm", dubbooth: "calm",
  arcade: "loud", casino: "loud", studio: "loud",
};

export const PALETTE = {
  sky: "#1e1612",          // what you see past the far wall, and the haze colour
  warmTint: "#b08060",     // every colour leans a little towards this
  lamp: "#ffc98a",         // lamps and bulbs
  fillSky: "#ffe2c0", fillGround: "#3a2618",   // the soft fill light from above and the floor bounce
  key: "#ffd6a0",          // the main light
  ceiling: "#5a4636",      // warm plaster
  beam: "#3a2619",         // dark wood
};

const P = {
  // lift/keep/sat/warm grade the room's own walls and ceiling (lifted out of the dark so the room has edges);
  // things in the room get the gentler obj grade, so a black piano stays black and a red rug stays red.
  calm: { lift: 0.1, keep: 0.85, sat: 0.75, warm: 0.15, obj: { lift: 0.025, keep: 0.96, sat: 0.88, warm: 0.08 }, glow: 0.7, lamp: 0.6, fill: 1.3, key: 0.6, exposure: 1.25, beams: true, fog: [14, 45] },
  loud: { lift: 0.06, keep: 0.9, sat: 0.85, warm: 0.08, obj: { lift: 0.015, keep: 0.98, sat: 0.95, warm: 0.04 }, glow: 0.9, lamp: 0.3, fill: 0.8, key: 0.35, exposure: 1.3, beams: false, fog: [18, 55] },
};

const graded = new WeakSet();             // materials are shared (kit.mat, prop models): grade each one once
const warm = new THREE.Color(PALETTE.warmTint), tmp = new THREE.Color(), hsl = {};

function gradeColor(c, p) {
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s * p.sat, p.lift + hsl.l * p.keep).lerp(warm, p.warm);
}

function gradeMaterial(m, p, shell) {
  if (!m || graded.has(m)) return;
  graded.add(m);
  if (m.isMeshBasicMaterial) {
    // kit.glow (neon tubes, lamp shades): a little softer. Screens and signs (they have a picture) stay as they are.
    if (m.userData.glow && !m.map) m.color.multiplyScalar(p.glow);
    return;
  }
  if (!m.isMeshStandardMaterial) return;
  m.userData.ungraded = { roughness: m.roughness, metalness: m.metalness };   // what it was made as (the map export reads it)
  if (m.map) {
    // pictures: only the room's own floor and walls (planks, carpet, tiles) get warmed; signs and screens don't
    if (shell.has(m)) { m.color.lerp(tmp.set("#ffe6cc"), p.warm * 1.4); m.roughness = Math.max(m.roughness, 0.6); m.metalness = Math.min(m.metalness, 0.05); }
    return;
  }
  gradeColor(m.color, shell.has(m) ? p : p.obj);
  m.roughness = Math.max(m.roughness, 0.7);
  m.metalness = Math.min(m.metalness, 0.25);
  if (m.emissive && m.emissiveIntensity > 0 && m.emissive.getHex()) m.emissiveIntensity *= p.glow;
  m.needsUpdate = true;
}

// One soft round shadow texture for everything (furniture standing on the floor).
let blobTex = null;
function blob() {
  if (blobTex) return blobTex;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), r = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  r.addColorStop(0, "rgba(0,0,0,0.55)"); r.addColorStop(0.6, "rgba(0,0,0,0.25)"); r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}
const blobMat = () => new THREE.MeshBasicMaterial({ map: blob(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

/** A soft shadow on the floor under a piece of furniture (its footprint, a bit bigger). */
function footShadow(R, o) {
  if (o.userData.footShadow) return;
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o);
  if (box.isEmpty()) return;                                             // not loaded yet
  o.userData.footShadow = true;
  if (box.min.y > 0.6) return;                        // only things standing on the floor
  const w = (box.max.x - box.min.x) * 1.35, d = (box.max.z - box.min.z) * 1.35;
  if (w < 0.3 || d < 0.3 || w > 8 || d > 8) return;                       // rugs and huge things don't need one
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), R.look.blobMat);
  m.rotation.x = -Math.PI / 2;
  m.position.set((box.min.x + box.max.x) / 2, 0.012, (box.min.z + box.max.z) / 2);
  m.renderOrder = -1;
  m.userData.noShadow = true;
  m.userData.aceSkip = true;                          // the map export (Roblox, Minecraft) leaves soft shadows out
  m.raycast = () => {};
  R.root.add(m);
}

function beams(R, p) {
  const B = R.bounds, ceil = R.shell?.ceiling;
  if (!B || !ceil || !p.beams || R.shell.beams === false) return;
  const long = B.w >= B.d, span = long ? B.d : B.w, run = long ? B.w : B.d;
  const n = Math.max(2, Math.round(run / 3.2));
  const geo = new THREE.BoxGeometry(long ? 0.28 : span, 0.32, long ? span : 0.28);
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.beam, roughness: 0.9, metalness: 0 });
  graded.add(mat);
  const im = new THREE.InstancedMesh(geo, mat, n);
  const M = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const t = -run / 2 + (run / n) * (i + 0.5);
    M.makeTranslation(long ? t : 0, B.h - 0.165, long ? 0 : t);         // just under the ceiling, not touching it (no shared face)
    im.setMatrixAt(i, M);
  }
  im.raycast = () => {};
  R.root.add(im);
}

// A crown moulding where the walls meet the ceiling (two stepped strips, one mesh per strip).
function crown(R) {
  const B = R.bounds;
  if (!B || !R.shell?.ceiling) return;
  const mat = new THREE.MeshStandardMaterial({ color: "#7a5a40", roughness: 0.8, metalness: 0 });
  graded.add(mat);
  for (const [dy, t, hh] of [[0.09, 0.12, 0.18], [0.22, 0.06, 0.08]]) {
    for (const [x, z, w, d] of [[0, -B.d / 2 + t / 2, B.w, t], [0, B.d / 2 - t / 2, B.w, t], [-B.w / 2 + t / 2, 0, t, B.d], [B.w / 2 - t / 2, 0, t, B.d]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
      m.position.set(x, B.h - dy, z);
      m.raycast = () => {};
      R.root.add(m);
    }
  }
}

/** Give a freshly built room the warm clubhouse look. id: the room's id; userRoom: made in build mode. */
export function dressLook(R, id, { userRoom = false } = {}) {
  const kind = userRoom ? null : PROFILE[id];
  if (!kind) return;
  const p = P[kind];
  R.look = { kind, blobMat: blobMat() };
  const shell = new Set();
  for (const m of [R.shell?.floor, ...(R.shell?.walls || []), R.shell?.ceiling]) if (m?.material) shell.add(m.material);

  // a warm plaster ceiling you can see, not a black lid
  if (R.shell?.ceiling && kind === "calm") {
    const c = new THREE.MeshStandardMaterial({ color: PALETTE.ceiling, roughness: 1, metalness: 0 });
    graded.add(c);
    R.shell.ceiling.material = c;
  }

  const lights = [];
  R.root.traverse(o => {
    if (o.isLight) lights.push(o);
    else if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => gradeMaterial(m, p, shell));
  });
  for (const l of lights) {
    if (l.isHemisphereLight) {
      l.color.lerp(tmp.set(PALETTE.fillSky), 0.7);
      l.groundColor.lerp(tmp.set(PALETTE.fillGround), 0.7);
      l.intensity = l.intensity * 0.5 + p.fill;
    } else if (l.isAmbientLight) {
      l.intensity *= 0.5;
    } else if (l.isDirectionalLight) {
      l.color.lerp(tmp.set(PALETTE.key), 0.6);
      if (!l.userData.lookKey) { l.intensity += p.key; l.userData.lookKey = true; }
    } else if (l.isPointLight || l.isSpotLight) {
      l.color.lerp(tmp.set(PALETTE.lamp), p.lamp);
    }
  }

  beams(R, p);
  if (kind === "calm") crown(R);
  (R.props || []).forEach(o => footShadow(R, o));
  // models arrive after the room is built: grade and shadow them as they come in
  R.dress = o => {
    o.traverse(m => { if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => gradeMaterial(x, p, shell)); });
    footShadow(R, o);
  };

  const fog = R.sky?.fog || p.fog;
  R.sky = { color: PALETTE.sky, fog };
  R.exposure = p.exposure;
}
