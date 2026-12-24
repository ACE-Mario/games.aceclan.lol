// ACE Kangaroo Court: the courtroom, modelled in code. Oak panelling and green leather, a raised judge's bench under
// the court crest with velvet drapes either side, the witness stand, two counsel tables with banker's lamps, a lectern
// in the well on a red rug, the jury box, the witness bench, a bar rail with a swing gate, gallery pews, tall windows,
// pendant lamps and a clock over the doors. Everything is merged per material and lit by a bake (bake.js).
//
// Axes: x to the right as seen from the gallery, z towards the gallery (the judge sits at -z), y up, metres.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { propKit } from "../senseless/propkit.js?v=20261224p";
import { makeBaker, withBake, fixNormals } from "./bake.js?v=20261223b";
import * as TX from "./textures.js?v=20261223a";

const K = propKit(THREE);
export const ROOM = { x0: -9, x1: 9, z0: -10, z1: 10, h: 6 };
export const DAIS = 0.6;                 // the judge's platform
const BENCH_TOP = DAIS + 1.0;
const JUDGE_RISE = 0.28;          // the judge's chair stands on its own riser behind the bench

// Where people go: feet position, facing (radians, 0 = facing +z / the gallery), and whether they sit (seat height).
const face = (fx, fz, tx, tz) => Math.atan2(tx - fx, tz - fz);
export const SPOTS = {
  judge: { p: [0, DAIS + 0.28, -8.15], rot: 0, seat: 0.5 },
  witnessStand: { p: [-4.35, 0.36, -6.35], rot: face(-4.35, -6.35, -0.5, -3.2), seat: 0.46 },
  lectern: { p: [0, 0, -2.75], rot: Math.PI, seat: 0 },
  prosecution: { p: [-3.75, 0, -0.62], rot: Math.PI, seat: 0.48 },
  prosecution2: { p: [-2.45, 0, -0.62], rot: Math.PI, seat: 0.48 },
  defence: { p: [2.45, 0, -0.62], rot: Math.PI, seat: 0.48 },
  defendant: { p: [3.75, 0, -0.62], rot: Math.PI, seat: 0.48 },
  bailiff: { p: [-2.3, 0, -6.55], rot: face(-2.3, -6.55, 0, -2), seat: 0 },
  steno: { p: [2.05, 0, -5.55], rot: face(2.05, -5.55, 0, -3.2), seat: 0.46 },
  objectL: { p: [-3.75, 0, -1.05], rot: Math.PI },
  press: { p: [5.55, 0, 0.75], rot: face(5.55, 0.75, 0, -5), seat: 0 },
};
// witness bench (left wall) and jury box (right wall)
export const WITNESS_SEATS = [-6.0, -4.85, -3.7, -2.55, -1.4].map(z => ({ p: [-7.35, 0, z], rot: Math.PI / 2, seat: 0.46 }));
export const JURY_SEATS = [
  ...[-5.4, -4.2, -3.0, -1.8].map(z => ({ p: [7.05, 0, z], rot: -Math.PI / 2, seat: 0.46 })),
  ...[-5.4, -4.2, -3.0, -1.8].map(z => ({ p: [8.2, 0.42, z], rot: -Math.PI / 2, seat: 0.46 })),
];
export const GALLERY_SEATS = [];
for (const z of [3.2, 4.65, 6.1, 7.55]) for (const side of [-1, 1]) for (let i = 0; i < 7; i++) {
  GALLERY_SEATS.push({ p: [side * (1.55 + i * 0.82), 0, z + 0.25], rot: Math.PI, seat: 0.46 });
}
// walking routes: from any seat you go to the nearest of these, then along them
export const AISLE = { well: [0, 0, -1.6], gate: [0, 0, 1.4], gallery: [0, 0, 5], wleft: [-6.2, 0, -3.8], wright: [6.1, 0, -3.6], stand: [-3.2, 0, -5.4] };

/** Build the room. icons: the Lucide icon set (for the crest). Returns { group, screen, lights, update(t), tex } */
export function buildCourt(icons) {
  const group = new THREE.Group();
  const B = K.builder();
  const T = K.T, rb = (w, h, d, r = 0.02, step = 0.5) => K.rbox(w, h, d, r, 2, step);
  const box = (key, x, y, z, w, h, d, r = 0.02, rot = 0, step = 0.5) => B.add(key, rb(w, h, d, r, step), T(x, y + h / 2, z, 0, rot, 0));
  const boxes = [];                          // shadow casters / AO blockers for the bake
  const solid = (x0, y0, z0, x1, y1, z1) => boxes.push({ min: [x0, y0, z0], max: [x1, y1, z1] });
  const { x0, x1, z0, z1, h } = ROOM;

  // ---- floor, ceiling, walls ------------------------------------------------------------------------------------
  const floor = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 36, 40).rotateX(-Math.PI / 2);
  B.add("parquet", floor);
  const ceil = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 18, 20).rotateX(Math.PI / 2).translate(0, h, 0);
  B.add("plaster", ceil);
  // ceiling coffers: beams both ways
  for (let x = -6; x <= 6; x += 3) box("oakDark", x, h - 0.32, 0, 0.32, 0.32, z1 - z0 - 0.4, 0.03, 0, 1);
  for (let z = -7.5; z <= 7.5; z += 3) box("oakDark", 0, h - 0.3, z, x1 - x0 - 0.4, 0.28, 0.3, 0.03, 0, 1);
  // walls: plaster above, oak wainscot (1.35 m) with raised panels below, cornice on top, skirting
  const wall = (len, axis, at, rot) => {
    const g = new THREE.PlaneGeometry(len, h, Math.ceil(len / 0.6), 12).translate(0, h / 2, 0);
    B.add("plaster", g, T(axis === "x" ? 0 : at, 0, axis === "x" ? at : 0, 0, rot, 0));
  };
  wall(x1 - x0, "x", z0, 0);                 // back wall (behind the judge), faces +z
  wall(x1 - x0, "x", z1, Math.PI);           // gallery end
  wall(z1 - z0, "z", x0, Math.PI / 2);       // left
  wall(z1 - z0, "z", x1, -Math.PI / 2);      // right
  const wains = (len, cx, cz, rot) => {
    B.add("oak", rb(len, 1.35, 0.08, 0.02), T(cx, 0.675, cz, 0, rot, 0));
    B.add("oakDark", rb(len, 0.1, 0.14, 0.03), T(cx, 1.38, cz, 0, rot, 0));          // dado rail
    B.add("oakDark", rb(len, 0.16, 0.12, 0.02), T(cx, 0.08, cz, 0, rot, 0));          // skirting
    B.add("oakDark", rb(len, 0.22, 0.2, 0.05), T(cx, h - 0.11, cz, 0, rot, 0));       // cornice
    const n = Math.floor(len / 1.2);
    for (let i = 0; i < n; i++) {
      const o = -len / 2 + (i + 0.5) * (len / n);
      const px = cx + Math.cos(rot) * o, pz = cz - Math.sin(rot) * o;
      const nx = Math.sin(rot) * 0.05, nz = Math.cos(rot) * 0.05;
      B.add("oakLight", rb(len / n - 0.22, 0.85, 0.05, 0.02), T(px + nx, 0.72, pz + nz, 0, rot, 0));
    }
  };
  wains(x1 - x0, 0, z0 + 0.04, 0);
  wains(x1 - x0, 0, z1 - 0.04, Math.PI);
  wains(z1 - z0, x0 + 0.04, 0, Math.PI / 2);
  wains(z1 - z0, x1 - 0.04, 0, -Math.PI / 2);
  // pilasters along the side walls between the windows
  for (const z of [-8, -4, 0, 4, 8]) for (const x of [x0 + 0.1, x1 - 0.1]) {
    box("oakDark", x, 0, z, 0.24, h - 0.22, 0.42, 0.03, 0, 1);
    box("oak", x, 1.4, z, 0.3, 0.12, 0.5, 0.03);
  }

  // ---- windows: tall arched glass in the side walls (daylight comes in here) ------------------------------------
  const windows = [];
  for (const z of [-6, -2, 2, 6]) for (const side of [-1, 1]) {
    const x = side * (x1 - 0.06);
    const gl = new THREE.PlaneGeometry(1.6, 2.7).translate(0, 3.55, 0);
    windows.push({ g: gl, m: T(x, 0, z, 0, -side * Math.PI / 2, 0) });
    box("oakDark", x, 2.15, z, 0.16, 0.14, 1.9, 0.03);                        // sill
    box("oakDark", x, 4.95, z, 0.16, 0.16, 1.9, 0.03);                        // head
    box("oakDark", x, 2.2, z, 0.12, 2.8, 0.07, 0.01, 0, 1);                   // mullion
    box("oakDark", x, 3.5, z, 0.12, 0.06, 1.7, 0.01);                         // transom
    for (const dz of [-0.85, 0.85]) box("oakDark", x, 2.2, z + dz, 0.16, 2.8, 0.12, 0.02, 0, 1);
  }

  // ---- the judge's bench --------------------------------------------------------------------------------------------
  box("oakDark", 0, 0, -8.35, 7.2, DAIS, 3.3, 0.03, 0, 0.6);                 // dais
  box("oakDark", 0, 0, -6.55, 2.2, 0.3, 0.35, 0.03);                          // steps
  solid(-3.6, 0, -10, 3.6, DAIS, -6.7);
  box("oak", 0, DAIS, -7.0, 6.2, 1.0, 0.5, 0.04, 0, 0.5);                     // bench front
  box("oakDark", 0, BENCH_TOP - 0.02, -7.08, 6.5, 0.08, 0.95, 0.03);         // bench top
  box("leatherG", 0, BENCH_TOP + 0.06, -7.15, 5.6, 0.01, 0.7, 0.004);         // leather writing surface
  for (const x of [-2.4, -0.8, 0.8, 2.4]) box("oakLight", x, DAIS + 0.14, -6.74, 1.3, 0.66, 0.05, 0.02);   // raised panels
  box("brass", 0, DAIS + 0.86, -6.73, 6.0, 0.04, 0.04, 0.015);                // brass strip
  solid(-3.1, DAIS, -7.25, 3.1, BENCH_TOP, -6.75);
  // tall back panel with the crest, flanked by velvet drapes
  box("oak", 0, DAIS, -9.82, 6.4, 3.9, 0.2, 0.03, 0, 0.6);
  for (const x of [-2.9, -1.45, 1.45, 2.9]) box("oakDark", x, DAIS, -9.68, 0.22, 3.9, 0.12, 0.03, 0, 1);
  box("oakDark", 0, DAIS + 3.9, -9.72, 6.8, 0.36, 0.4, 0.05);                 // pediment
  B.add("oakDark", new THREE.CylinderGeometry(1.08, 1.08, 0.1, 40).rotateX(Math.PI / 2), T(0, 3.35, -9.62));
  for (const side of [-1, 1]) {
    const cg = new THREE.CylinderGeometry(0.5, 0.75, 4.8, 18, 6, true, 0, Math.PI).rotateY(Math.PI / 2);
    B.add("velvet", cg, T(side * 3.75, 2.4, -9.7, 0, 0, 0));
    box("brass", side * 3.75, 4.9, -9.6, 1.7, 0.06, 0.06, 0.02);
  }
  // judge's chair on its riser: high green leather back
  const JY = DAIS + JUDGE_RISE;
  box("oakDark", 0, DAIS, -8.35, 3.2, JUDGE_RISE, 2.0, 0.03, 0, 0.6);
  solid(-1.6, DAIS, -9.35, 1.6, JY, -7.35);
  box("leatherG", 0, JY + 0.38, -8.2, 0.9, 0.14, 0.72, 0.06);
  box("leatherG", 0, JY + 0.45, -8.62, 0.98, 1.6, 0.18, 0.08, 0, 0.3);
  box("brass", 0, JY + 2.05, -8.62, 0.5, 0.06, 0.08, 0.02);
  box("oakDark", 0, JY, -8.2, 0.8, 0.38, 0.6, 0.03);
  for (const s of [-1, 1]) box("oakDark", s * 0.52, JY + 0.38, -8.25, 0.1, 0.3, 0.65, 0.03);
  solid(-0.5, JY, -8.75, 0.5, JY + 2.05, -8.5);
  // things on the bench: the sounding block, a banker's lamp, papers, a water jug
  B.add("oakDark", new THREE.CylinderGeometry(0.16, 0.18, 0.06, 24), T(0.75, BENCH_TOP + 0.05, -6.95));
  const lamps = [];
  const bankers = (x, y, z, rot = 0) => {
    B.add("brass", new THREE.CylinderGeometry(0.1, 0.12, 0.03, 18), T(x, y + 0.015, z));
    B.add("brass", new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), T(x, y + 0.2, z));
    B.add("lampGreen", new THREE.CylinderGeometry(0.1, 0.1, 0.42, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(rot), T(x, y + 0.4, z + 0.02));
    lamps.push({ p: [x, y + 0.33, z + 0.06], color: "#ffe2a6", k: 0.9, range: 3.2, r0: 0.5, down: 0.8 });
    lampBulbs.push([x, y + 0.36, z + 0.05]);
  };
  const lampBulbs = [];
  bankers(-1.9, BENCH_TOP + 0.06, -7.2);
  for (let i = 0; i < 4; i++) box("paper", -0.9 + i * 0.05, BENCH_TOP + 0.07 + i * 0.012, -7.05 - i * 0.02, 0.32, 0.01, 0.42, 0.003, 0.1 * i);
  B.add("glass", K.lathe([[0, 0], [0.07, 0], [0.08, 0.12], [0.06, 0.22], [0.04, 0.26], [0, 0.26]], 18), T(2.0, BENCH_TOP + 0.06, -7.15));
  // name plate in the middle of the bench: the crest is on the wall, this just glints
  box("brass", 0, DAIS + 0.62, -6.72, 1.1, 0.24, 0.03, 0.01);

  // ---- witness stand -----------------------------------------------------------------------------------------------
  const W = SPOTS.witnessStand, wr = W.rot;
  const wx = W.p[0], wz = W.p[2];
  const at = (dx, dz) => [wx + Math.cos(wr) * dx + Math.sin(wr) * dz, wz - Math.sin(wr) * dx + Math.cos(wr) * dz];
  B.add("oakDark", rb(1.9, 0.36, 1.9, 0.03), T(wx, 0.18, wz, 0, wr, 0));
  { const [fx, fz] = at(0, 0.82); B.add("oak", rb(1.8, 0.85, 0.12, 0.03), T(fx, 0.36 + 0.42, fz, 0, wr, 0)); }
  for (const s of [-1, 1]) { const [fx, fz] = at(s * 0.88, 0.1); B.add("oak", rb(0.12, 0.85, 1.5, 0.03), T(fx, 0.36 + 0.42, fz, 0, wr, 0)); }
  { const [fx, fz] = at(0, 0.82); B.add("oakDark", rb(1.95, 0.07, 0.22, 0.03), T(fx, 0.36 + 0.87, fz, 0, wr, 0)); }
  { const [fx, fz] = at(0, -0.25); B.add("leatherG", rb(0.7, 0.14, 0.62, 0.05), T(fx, 0.36 + 0.42, fz, 0, wr, 0)); B.add("leatherG", rb(0.72, 0.95, 0.14, 0.06), T(...pos3(at(0, -0.58), 0.36 + 0.95), 0, wr, 0)); B.add("oakDark", rb(0.6, 0.42, 0.5, 0.03), T(fx, 0.36 + 0.21, fz, 0, wr, 0)); }
  { const [fx, fz] = at(0.45, 0.78); B.add("brass", new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8).rotateX(-0.6), T(fx, 1.45, fz)); B.add("metalDark", new THREE.SphereGeometry(0.05, 12, 8), T(fx, 1.68, fz - 0.0)); }
  solid(wx - 0.95, 0, wz - 0.95, wx + 0.95, 0.36, wz + 0.95);

  // ---- counsel tables, the lectern and the stenographer's desk ---------------------------------------------------------
  const table = (cx, cz) => {
    box("oak", cx, 0.74, cz, 3.0, 0.06, 1.15, 0.025);
    box("oakDark", cx, 0.0, cz - 0.5, 2.8, 0.72, 0.06, 0.02);               // modesty panel (faces the judge)
    for (const sx of [-1.42, 1.42]) box("oakDark", cx + sx, 0, cz, 0.08, 0.74, 1.05, 0.02);
    solid(cx - 1.5, 0.72, cz - 0.57, cx + 1.5, 0.8, cz + 0.57);
    solid(cx - 1.4, 0, cz - 0.53, cx + 1.4, 0.72, cz - 0.47);
    // papers, folders, a jug and glasses, a banker's lamp
    for (let i = 0; i < 3; i++) box("paper", cx - 0.9 + i * 0.25, 0.8 + i * 0.01, cz - 0.05 + i * 0.03, 0.3, 0.01, 0.4, 0.003, 0.2 * i - 0.2);
    box("folderR", cx + 0.2, 0.8, cz + 0.1, 0.34, 0.03, 0.44, 0.01, -0.15);
    box("folderB", cx + 0.25, 0.83, cz + 0.08, 0.34, 0.03, 0.44, 0.01, 0.1);
    B.add("glass", K.lathe([[0, 0], [0.06, 0], [0.07, 0.1], [0.05, 0.2], [0.035, 0.24], [0, 0.24]], 16), T(cx + 0.95, 0.8, cz - 0.25));
    for (const g of [0.75, 0.62]) B.add("glass", K.lathe([[0, 0], [0.03, 0], [0.035, 0.1], [0, 0.1]], 12), T(cx + g, 0.8, cz - 0.1));
    bankers(cx - 1.25, 0.8, cz - 0.3);
  };
  table(-3.1, -1.55);
  table(3.1, -1.55);
  const chair = (x, y, z, rot, wide = 0.56) => {
    const [ox, oz] = [Math.sin(rot), Math.cos(rot)];
    B.add("leatherG", rb(wide, 0.13, 0.52, 0.05), T(x, y + 0.44, z, 0, rot, 0));
    B.add("leatherG", rb(wide, 0.62, 0.12, 0.05), T(x - ox * 0.27, y + 0.82, z - oz * 0.27, -0.12 * 0, rot, 0));
    B.add("oakDark", rb(wide - 0.06, 0.38, 0.44, 0.02), T(x, y + 0.19, z, 0, rot, 0));
  };
  for (const s of ["prosecution", "prosecution2", "defence", "defendant"]) chair(SPOTS[s].p[0], 0, SPOTS[s].p[2], SPOTS[s].rot);
  // lectern: a slanted oak top on a panelled column
  box("oak", 0, 0, -3.25, 0.62, 1.0, 0.48, 0.03);
  B.add("oakDark", rb(0.78, 0.06, 0.58, 0.02), T(0, 1.07, -3.22, 0.28, 0, 0));
  B.add("brass", new THREE.CylinderGeometry(0.01, 0.01, 0.35, 8).rotateX(0.6), T(0.22, 1.2, -3.08));
  B.add("metalDark", new THREE.SphereGeometry(0.035, 10, 8), T(0.22, 1.35, -2.97));
  box("paper", 0, 1.1, -3.22, 0.3, 0.01, 0.4, 0.003);
  solid(-0.31, 0, -3.49, 0.31, 1.0, -3.01);
  // stenographer
  box("oakDark", SPOTS.steno.p[0] - 0.45, 0, SPOTS.steno.p[2] - 0.45, 1.0, 0.72, 0.6, 0.02, SPOTS.steno.rot);
  box("metalDark", SPOTS.steno.p[0] - 0.42, 0.72, SPOTS.steno.p[2] - 0.42, 0.36, 0.08, 0.26, 0.02, SPOTS.steno.rot);
  chair(SPOTS.steno.p[0], 0, SPOTS.steno.p[2], SPOTS.steno.rot, 0.5);

  // ---- jury box and the witness bench ------------------------------------------------------------------------------------
  box("oakDark", 8.25, 0, -3.6, 1.4, 0.42, 5.4, 0.03, 0, 0.6);                // back row riser
  box("oak", 6.45, 0, -3.6, 0.12, 1.05, 5.6, 0.03, 0, 0.5);                   // front panel
  box("oakDark", 6.45, 1.05, -3.6, 0.24, 0.07, 5.7, 0.03);
  box("oak", 7.4, 0, -0.75, 2.0, 1.05, 0.12, 0.03);
  box("oak", 7.4, 0, -6.45, 2.0, 1.05, 0.12, 0.03);
  solid(6.38, 0, -6.5, 6.52, 1.1, -0.7);
  solid(7.55, 0, -6.3, 8.95, 0.42, -0.9);
  for (const s of JURY_SEATS) chair(s.p[0] + 0.05, s.p[1], s.p[2], s.rot, 0.62);
  box("oak", -6.5, 0, -3.7, 0.12, 0.9, 5.6, 0.03, 0, 0.5);                    // witness bench rail
  box("oakDark", -6.5, 0.9, -3.7, 0.22, 0.06, 5.7, 0.03);
  solid(-6.56, 0, -6.5, -6.44, 0.95, -0.9);
  for (const s of WITNESS_SEATS) chair(s.p[0] - 0.05, 0, s.p[2], s.rot, 0.62);

  // ---- the bar: a balustrade with a swing gate, then the gallery pews ----------------------------------------------------
  for (const side of [-1, 1]) {
    const cx = side * 5.1;
    box("oakDark", cx, 0.92, 1.4, 7.6, 0.08, 0.16, 0.03);
    box("oakDark", cx, 0, 1.4, 7.6, 0.1, 0.14, 0.02);
    for (let i = 0; i < 24; i++) B.add("oak", K.lathe([[0.03, 0], [0.04, 0.1], [0.025, 0.3], [0.05, 0.45], [0.025, 0.6], [0.04, 0.8], [0.03, 0.82]], 8), T(cx - 3.7 + i * 0.32, 0.1, 1.4));
    box("oakDark", side * 1.32, 0, 1.4, 0.16, 1.08, 0.16, 0.03);
    solid(cx - 3.8, 0, 1.33, cx + 3.8, 1.0, 1.47);
  }
  for (const side of [-1, 1]) box("oak", side * 0.66, 0.1, 1.4 + 0.06, 1.0, 0.7, 0.05, 0.02);    // gate leaves
  for (const z of [3.2, 4.65, 6.1, 7.55]) for (const side of [-1, 1]) {
    const cx = side * 4.25;
    box("oak", cx, 0.42, z + 0.25, 5.7, 0.07, 0.48, 0.025);                    // seat
    box("oak", cx, 0.46, z + 0.53, 5.7, 0.55, 0.06, 0.02, 0, 0.6);             // back
    box("oakDark", cx, 0.98, z + 0.55, 5.8, 0.06, 0.12, 0.02);
    for (const e of [-2.88, 2.88]) box("oakDark", cx + e, 0, z + 0.35, 0.08, 1.0, 0.62, 0.03);
    solid(cx - 2.9, 0.38, z, cx + 2.9, 0.5, z + 0.5);
    solid(cx - 2.9, 0.45, z + 0.5, cx + 2.9, 1.02, z + 0.6);
  }
  // runners: a red rug in the well, a carpet aisle down the gallery
  B.add("rug", new THREE.PlaneGeometry(6.4, 6.0, 16, 14).rotateX(-Math.PI / 2), T(0, 0.006, -3.1));
  B.add("carpet", new THREE.PlaneGeometry(2.1, 8.4, 4, 16).rotateX(-Math.PI / 2), T(0, 0.006, 5.7));
  // doors and clock at the gallery end
  box("oakDark", 0, 0, z1 - 0.12, 2.5, 3.0, 0.16, 0.03, 0, 0.6);
  for (const s of [-1, 1]) {
    box("oak", s * 0.6, 0.08, z1 - 0.2, 1.1, 2.75, 0.06, 0.02, 0, 0.6);
    box("brass", s * 0.16, 1.1, z1 - 0.26, 0.04, 0.3, 0.04, 0.01);
  }
  box("oakDark", 0, 3.85, z1 - 0.1, 0.9, 0.9, 0.12, 0.2);

  // ---- materials ----------------------------------------------------------------------------------------------------------
  const std = (o) => withBake(new THREE.MeshStandardMaterial(o));
  const tex = (t, rx = 1, ry = rx) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
  const pq = TX.parquet(), oakM = TX.oak("mid"), oakD = TX.oak("dark"), oakL = TX.oak("light"), pl = TX.plaster(), lg = TX.leather();
  const mats = {
    parquet: std({ map: tex(pq.map, 5, 5.6), bumpMap: tex(pq.bump, 5, 5.6), bumpScale: 0.6, roughness: 0.42 }),
    plaster: std({ map: tex(pl.map, 4, 2), bumpMap: tex(pl.bump, 4, 2), bumpScale: 0.3, roughness: 0.9 }),
    oak: std({ map: oakM.map, bumpMap: oakM.bump, bumpScale: 0.5, roughness: 0.45 }),
    oakDark: std({ map: oakD.map, bumpMap: oakD.bump, bumpScale: 0.5, roughness: 0.4 }),
    oakLight: std({ map: oakL.map, bumpMap: oakL.bump, bumpScale: 0.5, roughness: 0.42 }),
    leatherG: std({ map: lg.map, bumpMap: lg.bump, bumpScale: 0.6, roughness: 0.55 }),
    velvet: std({ map: TX.velvet().map, roughness: 0.85, side: THREE.DoubleSide }),
    brass: std({ color: "#c9a052", roughness: 0.3, metalness: 0.85 }),
    metalDark: std({ color: "#2b2b30", roughness: 0.35, metalness: 0.7 }),
    paper: std({ color: "#f1ece0", roughness: 0.9 }),
    folderR: std({ color: "#8f2a2a", roughness: 0.7 }),
    folderB: std({ color: "#2a4f8f", roughness: 0.7 }),
    glass: std({ color: "#cfe3ea", roughness: 0.3, metalness: 0, transparent: true, opacity: 0.45 }),
    lampGreen: std({ color: "#1f6b45", roughness: 0.25, metalness: 0.2, emissive: "#0d3a24", emissiveIntensity: 0.2 }),
    rug: std({ map: TX.rug().map, bumpMap: TX.rug().bump, bumpScale: 0.6, roughness: 0.95 }),
    carpet: std({ map: tex(TX.carpet("#6e1d26").map, 1.4, 5.6), roughness: 0.95 }),
  };
  const meshes = B.meshes(mats, { oak: 1.2, oakDark: 1.2, oakLight: 1.6, leatherG: 1.5, paper: 0 });

  // ---- lights for the bake: pendant lamps, desk lamps, and daylight through the windows ------------------------------------
  const lights = [...lamps];
  const pendants = [[-4, -6], [4, -6], [0, -4.2], [-4, -1.5], [4, -1.5], [-4, 3.5], [4, 3.5], [-4, 7], [4, 7], [0, 2]];
  for (const [x, z] of pendants) lights.push({ p: [x, 4.35, z], color: "#ffd9a8", k: 2.3, range: 11, r0: 2.4, down: 0.55 });
  for (const z of [-6, -2, 2, 6]) for (const side of [-1, 1]) lights.push({ p: [side * 8.3, 3.6, z], color: "#fff1d6", k: 1.9, range: 10, r0: 2.6, down: 0.25 });
  lights.push({ p: [0, 4.2, -9.2], color: "#ffcf8a", k: 1.4, range: 6, r0: 1.6, down: 0 });       // a lamp on the crest
  const baker = makeBaker({ lights, boxes, room: { min: [x0, 0, z0], max: [x1, h, z1] } });
  for (const [key, mesh] of Object.entries(meshes)) {
    fixNormals(mesh);
    baker.bakeMesh(mesh, { aoK: key === "plaster" ? 0.7 : 1 });
    mesh.castShadow = false; mesh.receiveShadow = false;
    group.add(mesh);
  }

  // ---- things that glow (not baked, they are the light): windows, pendant globes, desk lamp bulbs, the crest ------------------
  const glow = (color, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), toneMapped: true });
  const winMat = new THREE.MeshBasicMaterial({ map: TX.windowGlow(), color: new THREE.Color(1.6, 1.5, 1.35) });
  group.add(new THREE.Mesh(K.merge(windows.map(w => [w.g, w.m])), winMat));
  const globe = K.merge(pendants.flatMap(([x, z]) => [
    [new THREE.SphereGeometry(0.2, 20, 14), T(x, 4.35, z)],
  ]));
  group.add(new THREE.Mesh(globe, glow("#f2c58c", 0.72)));
  const rods = new THREE.Mesh(K.merge(pendants.map(([x, z]) => [new THREE.CylinderGeometry(0.015, 0.015, h - 4.6, 6), T(x, (h + 4.6) / 2, z)])), new THREE.MeshStandardMaterial({ color: "#2b2620", roughness: 0.5, metalness: 0.6 }));
  group.add(rods);
  group.add(new THREE.Mesh(K.merge(lampBulbs.map(p => [new THREE.SphereGeometry(0.04, 8, 6), T(...p)])), glow("#fff0c8", 3)));
  const crestM = new THREE.Mesh(new THREE.CircleGeometry(0.98, 48), new THREE.MeshStandardMaterial({ map: TX.crest(icons && icons.scale ? [...icons.scale.matchAll(/ d="([^"]+)"/g)].map(m => m[1]) : null), roughness: 0.45, metalness: 0.25, emissive: "#ffffff", emissiveMap: TX.crest(), emissiveIntensity: 0.35 }));
  crestM.position.set(0, 3.35, -9.56);
  group.add(crestM);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.36, 36), new THREE.MeshBasicMaterial({ map: TX.clockFace() }));
  clock.position.set(0, 4.3, z1 - 0.17); clock.rotation.y = Math.PI;
  group.add(clock);
  const hands = new THREE.Group(); hands.position.copy(clock.position); hands.position.z -= 0.01; hands.rotation.y = Math.PI;
  const handM = new THREE.MeshBasicMaterial({ color: "#2b2219" });
  const hourH = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.18).translate(0, 0.08, 0), handM);
  const minH = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.28).translate(0, 0.13, 0), handM);
  hands.add(hourH, minH); group.add(hands);

  // ---- the exhibit screen: a framed display on the right of the bench, showing the case or the latest exhibit --------------
  const scr = K.canvasTex(1024, 640);
  const screenGroup = new THREE.Group();
  screenGroup.position.set(5.6, 2.9, -9.7);
  screenGroup.rotation.y = 0;
  const frame = new THREE.Mesh(K.merge([[rb(3.9, 2.6, 0.14, 0.05), T(0, 0, 0)]]), withBake(new THREE.MeshStandardMaterial({ map: oakD.map, roughness: 0.4 })));
  frame.geometry.setAttribute("bake", new THREE.BufferAttribute(new Float32Array(frame.geometry.attributes.position.count * 3).fill(0.35), 3));
  screenGroup.add(frame);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.25), new THREE.MeshBasicMaterial({ map: scr, color: new THREE.Color(1.05, 1.05, 1.05) }));
  panel.position.z = 0.08;
  screenGroup.add(panel);
  group.add(screenGroup);
  const screen2 = screenGroup.clone();            // a second, matching board on the left for the case file
  screen2.position.x = -5.6;
  const scr2 = K.canvasTex(1024, 640);
  screen2.children[1].material = new THREE.MeshBasicMaterial({ map: scr2, color: new THREE.Color(1.05, 1.05, 1.05) });
  group.add(screen2);

  function update(t) {
    const d = new Date();
    minH.rotation.z = -(d.getMinutes() / 60) * Math.PI * 2;
    hourH.rotation.z = -((d.getHours() % 12) / 12 + d.getMinutes() / 720) * Math.PI * 2;
  }
  fixNormals(group);
  return { group, screen: scr, screen2: scr2, screenAt: screenGroup.position, screen2At: screen2.position, lights, update, baker, boxes };
}

function pos3([x, z], y) { return [x, y, z]; }
