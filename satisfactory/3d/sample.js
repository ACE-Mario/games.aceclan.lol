// Made-up test factory for the 3D view, shaped exactly like ACE Stats 1.3's /api/satisfactory/world (see README.md).
// Open the page with ?sample to use it. Nothing here comes from a real save.
// Units match the game: centimetres, x east, y south, z up, yaw in degrees.

const O = { x: -48000, y: 152000, z: 1800 };            // where the test factory sits on the world map (cm)
const M = 100;                                           // metres -> cm

function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

// rolling ground around the test factory (cm above O.z)
function ground(xm, ym) {
  return (Math.sin(xm / 37) * 2.2 + Math.cos(ym / 29) * 1.8 + Math.sin((xm + ym) / 61) * 3.5 - 2.5) * M;
}

export function sampleWorld() {
  const r = rng(7);
  const B = [], belts = [], lifts = [], pipes = [], rails = [];
  let id = 1;
  const P = (xm, ym, zm) => ({ x: O.x + xm * M, y: O.y + ym * M, z: O.z + zm * M });
  const add = (cls, xm, ym, zm, w, l, h, yaw = 0, sw = 0) => { const p = P(xm, ym, zm); B.push({ id: id++, cls, ...p, yaw, w: w * M, l: l * M, h: h * M, sw }); return B[B.length - 1]; };
  // spline point: location + arrive and leave tangents (world space, cm), like the game's FSplinePointData
  const sp = (xm, ym, zm, tx, ty, tz) => { const p = P(xm, ym, zm); return [p.x, p.y, p.z, tx * M, ty * M, tz * M, tx * M, ty * M, tz * M]; };
  const straight = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return [sp(...a, ...d), sp(...b, ...d)]; };
  const belt = (tier, item, perMin, pts) => belts.push({ id: id++, tier, item, perMin, pts });

  // ground floor: 14 x 9 foundations (8 m), top at z = 0
  for (let i = 0; i < 14; i++) for (let j = 0; j < 9; j++) add("Build_Foundation_8x1_01_C", i * 8 + 4, j * 8 + 4, -1, 8, 8, 1, 0, 16);
  // a mezzanine (z = 9 m) over the east end on foundation pillars
  for (let i = 10; i < 14; i++) for (let j = 0; j < 4; j++) add("Build_Foundation_8x2_01_C", i * 8 + 4, j * 8 + 4, 7, 8, 8, 2, 0, 16);
  for (const [i, j] of [[10, 0], [13, 0], [10, 3], [13, 3]]) add("Build_Pillar_Big_C", i * 8 + 4, j * 8 + 4, 0, 2, 2, 7, 0, 16);
  // walls along the north edge
  for (let i = 0; i < 14; i++) add("Build_Wall_8x4_01_C", i * 8 + 4, -0.25, 0, 8, 0.5, 4, 0, 16);

  // three miners on a node west of the pad, on the ground
  const miners = [[-22, 10], [-28, 22], [-18, 30]];
  miners.forEach(([x, y], k) => add("Build_MinerMk2_C", x, y, ground(x, y) / M, 6, 14, 18, k * 40 + 90, 1));
  // their ore belts climb onto the pad and merge into the manifold
  miners.forEach(([x, y], k) => {
    const z0 = ground(x, y) / M + 1;
    belt(2, "Iron Ore", 60, [sp(x + 4, y, z0, 8, 0, 0), sp(-6, 12 + k * 4, 0.6, 10, 2, 1), sp(4, 20, 0.4, 10, 0, 0)]);
  });
  add("Build_ConveyorAttachmentMerger_C", 6, 20, 0, 2, 2, 2, 0, 0);

  // manifold: one main belt east along y = 20 with a splitter in front of each smelter
  const SX = [16, 26, 36, 46, 56, 66];
  belt(3, "Iron Ore", 180, straight([7, 20, 0.4], [SX[SX.length - 1] + 1, 20, 0.4]));
  SX.forEach((x, k) => {
    add("Build_ConveyorAttachmentSplitter_C", x, 20, 0, 2, 2, 2, 0, 0);
    add("Build_SmelterMk1_C", x, 30, 0, 6, 9, 9, 0, 2);
    // splitter -> smelter input: a short curve
    belt(2, "Iron Ore", 30, [sp(x, 21, 0.4, 0, 4, 0), sp(x, 25.5, 0.4, 0, 4, 0)]);
    // smelter -> constructor with an S bend
    add("Build_ConstructorMk1_C", x + 2, 50, 0, 8, 10, 8, 0, 3);
    belt(1, "Iron Ingot", 30, [sp(x, 34.5, 0.4, 0, 6, 0), sp(x + 2, 44.8, 0.4, 0, 6, 0)]);
    // constructor output to the north collector
    belt(1, k % 2 ? "Iron Rod" : "Iron Plate", 15 + 5 * (k % 3), [sp(x + 2, 55.2, 0.4, 0, 3, 0), sp(x + 2, 60, 0.4, 0, 3, 0)]);
    add("Build_ConveyorAttachmentMerger_C", x + 2, 61, 0, 2, 2, 2, 0, 0);
  });
  belt(3, "Iron Plate", 110, straight([19, 61, 0.4], [96, 61, 0.4]));
  // lift up to the mezzanine
  lifts.push({ id: id++, tier: 3, item: "Iron Plate", perMin: 110, x: P(97, 61, 0).x, y: P(97, 61, 0).y, z: P(97, 61, 0).z, h: 9.4 * M, yaw: 0 });
  belt(3, "Iron Plate", 110, [sp(97, 61, 9.4, 0, -10, 0), sp(92, 34, 9.4, -6, -12, 0), sp(92, 24, 9.4, 0, -10, 0)]);
  // mezzanine: assemblers and a big plant
  add("Build_AssemblerMk1_C", 92, 14, 9, 10, 15, 11, 0, 4);
  add("Build_AssemblerMk1_C", 104, 14, 9, 10, 15, 11, 0, 4);
  add("Build_ManufacturerMk1_C", 102, 52, 0, 18, 20, 12, 90, 5);
  belt(2, "Reinforced Iron Plate", 10, [sp(92, 6, 9.4, 0, -3, 0), sp(92, 2, 9.4, 0, -2, 0), sp(98, 1, 9.4, 4, 0, 0), sp(104, 2, 9.4, 0, 2, 0), sp(104, 6, 9.4, 0, 3, 0)]);
  // storage row on the west end
  for (let k = 0; k < 4; k++) add("Build_StorageContainerMk1_C", 4 + k * 6, 66, 0, 5, 10, 4, 0, 6);
  add("Build_StorageContainerMk2_C", 30, 66, 0, 6, 10, 8, 0, 6);
  belt(2, "Iron Rod", 40, [sp(22, 61, 0.4, -4, 0, 0), sp(10, 61, 0.4, -8, 0, 0), sp(4, 62, 0.4, 0, 3, 0)]);
  add("Build_ResourceSink_C", 60, 68, 0, 16, 13, 14, 0, 7);

  // power: water pumps in a lake south-east, pipes up to four coal generators
  for (let k = 0; k < 4; k++) add("Build_GeneratorCoal_C", 128 + k * 12, 20, ground(128 + k * 12, 20) / M, 10, 26, 36, 0, 8);
  const lake = [150, 72];
  add("Build_WaterPump_C", lake[0], lake[1], ground(...lake) / M - 3, 20, 20, 25, 0, 9);
  for (let k = 0; k < 4; k++) {
    const x = 128 + k * 12;
    pipes.push({ id: id++, mk: 2, fluid: "Water", pts: [sp(lake[0] - 2, lake[1] - 8, 4, 0, -10, 0), sp((lake[0] + x) / 2, 46, 3, (x - lake[0]) / 2, -12, 0), sp(x, 34, 3, 0, -6, 0)] });
  }
  for (let k = 0; k < 4; k++) belt(2, "Coal", 60, [sp(112, 40 + k, 0.4, 6, 0, 0), sp(128 + k * 12, 34.5, 0.6, 4, -6, 0)]);
  add("Build_PowerPoleMk1_C", 118, 30, 0, 1, 1, 7, 0, 0);
  add("Build_PowerPoleMk1_C", 70, 40, 0, 1, 1, 7, 0, 0);

  // a rail line east-west south of the pad with a station and a loop at the east end
  const RZ = 0.6, RY = 86;
  rails.push({ id: id++, pts: straight([-40, RY, RZ], [180, RY, RZ]) });
  rails.push({ id: id++, pts: [sp(180, RY, RZ, 30, 0, 0), sp(210, 116, RZ, 0, 40, 0), sp(180, 146, RZ, -30, 0, 0)] });
  rails.push({ id: id++, pts: straight([180, 146, RZ], [-40, 146, RZ]) });
  rails.push({ id: id++, pts: [sp(-40, 146, RZ, -30, 0, 0), sp(-70, 116, RZ, 0, -40, 0), sp(-40, RY, RZ, 30, 0, 0)] });
  for (let i = 0; i < 14; i++) add("Build_Foundation_8x1_01_C", i * 8 + 4, RY + 0, -1, 8, 8, 1, 0, 16);
  add("Build_TrainStation_C", 20, RY - 8, 0, 16, 16, 9, 0, 10);
  add("Build_TrainDockingStation_C", 36, RY - 8, 0, 16, 16, 9, 0, 10);
  add("Build_TrainDockingStation_C", 52, RY - 8, 0, 16, 16, 9, 0, 10);
  add("Build_DroneStation_C", 84, 74, 0, 12, 12, 8, 0, 11);
  add("Build_TradingPost_C", -10, -16, ground(-10, -16) / M, 20, 20, 10, 0, 12);

  // a few loose decoration pieces so random rotations show
  for (let k = 0; k < 6; k++) { const x = -30 + r() * 20, y = -10 - r() * 20; add("Build_StorageContainerMk1_C", x, y, ground(x, y) / M, 5, 10, 4, r() * 360, 6); }

  // terrain: 2 m around the factory, from -120 m to +260 m
  const step = 4, x0 = -120, y0 = -100, nx = 96, ny = 70, z = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const xm = x0 + i * step, ym = y0 + j * step;
    let g = ground(xm, ym);
    if (Math.hypot(xm - lake[0], ym - lake[1]) < 22) g -= 5 * M * Math.cos(Math.min(1, Math.hypot(xm - lake[0], ym - lake[1]) / 22) * Math.PI / 2);
    if (xm > -2 && xm < 114 && ym > -2 && ym < 96) g = Math.min(g, -1.2 * M);        // levelled under the pad
    z.push(Math.round(O.z + g));
  }
  // paint: [primary, secondary] per swatch slot. Our own test colours, not the game's.
  const colors = [["#c9ced6", "#3d4452"], ["#d08a3c", "#30343d"], ["#b25b3a", "#2d3139"], ["#4f8fb5", "#e3e0d6"], ["#5aa37a", "#e6e1d4"],
    ["#8a6fc2", "#e8e4da"], ["#c2a24f", "#2b2f37"], ["#d4d0c6", "#c2493f"], ["#6d7580", "#d9a441"], ["#3f7c8a", "#dfe3e8"],
    ["#a04848", "#e9e2d2"], ["#46a3a0", "#262a31"], ["#e0dacb", "#4a6fa5"]];
  colors[16] = ["#9aa0a8", "#5b616b"];
  return { v: 1, at: Math.floor(Date.now() / 1000), sample: true, colors, buildings: B, belts, lifts, pipes, rails,
    terrain: { x0: O.x + x0 * M, y0: O.y + y0 * M, step: step * M, nx, ny, z }, water: [{ x: O.x + lake[0] * M, y: O.y + lake[1] * M, z: O.z - 1.5 * M, r: 24 * M }] };
}

// a live snapshot to go with it (what /api/satisfactory sends every 10 s), so the info cards and movers have something
export function sampleLive(world) {
  const now = Date.now() / 1000;
  const W = world || sampleWorld();
  const by = (re) => W.buildings.filter((b) => re.test(b.cls));
  const names = { Smelter: "Smelter", Constructor: "Constructor", Assembler: "Assembler", Manufacturer: "Manufacturer" };
  const buildings = by(/Smelter|Constructor|Assembler|Manufacturer/).map((b, i) => {
    const n = Object.keys(names).find((k) => b.cls.includes(k));
    const rec = { Smelter: ["Iron Ingot", "Iron Ore", 30, 30], Constructor: [i % 2 ? "Iron Rod" : "Iron Plate", "Iron Ingot", 15, 30], Assembler: ["Reinforced Iron Plate", "Iron Plate", 5, 30], Manufacturer: ["Modular Frame", "Reinforced Iron Plate", 2, 3] }[n];
    return { name: names[n], x: b.x, y: b.y, z: b.z, recipe: rec[0], producing: i % 7 !== 3, paused: false, potential: 1,
      outputs: [{ item: rec[0], perMin: rec[2] }], inputs: [{ item: rec[1], perMin: rec[3] }] };
  });
  const generators = by(/Generator/).map((b, i) => ({ name: "Coal generator", x: b.x, y: b.y, z: b.z, fuel: "Coal", powerMW: i === 3 ? 0 : 75, maxMW: 75, producing: i !== 3 }));
  const extractors = by(/Miner|WaterPump/).map((b) => ({ name: b.cls.includes("Water") ? "Water extractor" : "Miner Mk.2", x: b.x, y: b.y, z: b.z, resource: b.cls.includes("Water") ? "Water" : "Iron Ore", purity: "Normal", perMin: 120, producing: true }));
  const containers = by(/Storage/).map((b, i) => ({ name: "Storage container", x: b.x, y: b.y, z: b.z, used: 4 + i, slots: 24, items: [{ item: "Iron Rod", count: 400 + 90 * i }] }));
  const stations = by(/Station|Docking/).map((b) => ({ name: b.cls.includes("Drone") ? "Drone port" : b.cls.includes("Docking") ? "Freight platform" : "Ironworks", kind: b.cls.includes("Drone") ? "drone" : "train", x: b.x, y: b.y, z: b.z, cargo: [] }));
  // one train going round the loop
  const loopLen = 2 * 220 + Math.PI * 30 * 2, s = (now * 18) % loopLen;
  const tp = (() => {
    const ox = O.x, oy = O.y;
    if (s < 220) return [-40 + s, 86];
    if (s < 220 + Math.PI * 30) { const a = (s - 220) / 30 - Math.PI / 2; return [180 + Math.cos(a) * 30, 116 + Math.sin(a) * 30]; }
    if (s < 440 + Math.PI * 30) return [180 - (s - 220 - Math.PI * 30), 146];
    const a = (s - 440 - Math.PI * 30) / 30 + Math.PI / 2; return [-40 + Math.cos(a) * 30, 116 + Math.sin(a) * 30];
  })();
  const trains = [{ name: "Ore Express", x: O.x + tp[0] * M, y: O.y + tp[1] * M, z: O.z + 60, speed: 65, status: "Self-driving", selfDriving: true, cars: 3,
    stops: [{ station: "Ironworks" }, { station: "North yard" }], currentStop: 0, cargo: [{ item: "Iron Ore", count: 1600 }] }];
  const a = now / 9;
  const drones = [{ x: O.x + (84 + Math.cos(a) * 60) * M, y: O.y + (74 + Math.sin(a) * 40) * M, z: O.z + 40 * M, home: "Drone port", destination: "Outpost", state: "Flying", cargo: [] }];
  const players = [
    { name: "Pioneer one", online: true, x: O.x + (40 + Math.sin(now / 6) * 6) * M, y: O.y + 40 * M, z: O.z + 90 },
    { name: "Pioneer two", online: true, x: O.x + 96 * M, y: O.y + 30 * M, z: O.z + 9.4 * M + 90 },
  ];
  return { at: Math.floor(now), sample: true, history: [], server: { name: "Test factory (made-up data)", players: 2 },
    power: [{ id: 1, produced: 225, consumed: 180, capacity: 300, maxUse: 240 }], storage: {}, sink: {},
    players, trains, buildings, extractors, generators, containers, vehicles: [], drones, stations,
    logistics: { belts: W.belts.map((b) => ({ pts: b.pts.map((p) => [p[0], p[1]]) })), pipes: W.pipes.map((b) => ({ pts: b.pts.map((p) => [p[0], p[1]]) })), rails: W.rails.map((b) => ({ pts: b.pts.map((p) => [p[0], p[1]]) })) } };
}
