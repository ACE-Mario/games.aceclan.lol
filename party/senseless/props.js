// ACE Senseless props: every interactive thing in a level (SPEC.md section 2), modelled in code.
// buildThing(t, ctx) returns the record world.js keeps per thing: { t, grp, set(on, extra), tick(dt), solid?(),
// flash?(sym), setCell?(c, r), cells? }. Look: heavy, worn, matte industrial ("the Quiet Works"): bevelled steel,
// painted housings, rubber, enamel signs, hazard paint. Parts are merged per material, so a thing is a few draw
// calls. Meshes that move a lot are marked userData.live so the lighting bake leaves them alone.
// Every material goes through ctx.mat, which gives the blind player's echo material instead.
import { propKit, wear } from "./propkit.js?v=20261224p";

const CELL = 2, WALL_H = 3;
const OK = "#3ddc84", NO = "#ff5a4f";
const cache = new WeakMap();

/** Shared materials and textures for one world build (made once per ctx). */
function shared(ctx) {
  if (cache.has(ctx)) return cache.get(ctx);
  const { THREE, tex = {}, pal, blind, mat } = ctx;
  const K = propKit(THREE);
  // the engine's surfaces carry a roughness map, so roughness becomes 1 (the map decides)
  const has = (k) => !blind && !!tex[k];
  const T = (k) => (blind || !tex[k]) ? {} : { map: tex[k].map, normalMap: tex[k].normalMap, roughnessMap: tex[k].roughnessMap, roughness: 1 };
  // hazard paint: seamless 45-degree stripes, box-projected so they run the same way on every part
  const hazard = blind ? null : K.canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = "#24211d"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#94702a";
    for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(k * w, h); g.lineTo(k * w + w / 2, h); g.lineTo(k * w + w / 2 + h, 0); g.lineTo(k * w + h, 0); g.fill(); }
    wear(g, w, h, 11, 1.2);
  });
  if (hazard) { hazard.wrapS = hazard.wrapT = THREE.RepeatWrapping; ctx.disposables && ctx.disposables.push(hazard); }
  const m = {
    K,
    // the engine's surface maps carry their own colour, so with a map the colour is only a tint
    steel: mat({ color: has("steel") ? "#ffffff" : "#9aa0a6", metalness: 0.35, roughness: 0.5, ...T("steel") }),
    dark: mat({ color: has("steel") ? "#6c7076" : "#34383d", metalness: 0.3, roughness: 0.62, ...T("steel") }),
    frame: mat({ color: has("steel") ? "#9a9da2" : "#4a4f55", metalness: 0.3, roughness: 0.58, ...T("steel") }),
    painted: mat({ color: has("painted") ? "#ffffff" : "#5d6a5c", metalness: 0.2, roughness: 0.7, ...T("painted") }),
    doorPaint: mat({ color: has("painted") ? "#b4c2bd" : "#6f7b76", metalness: 0.2, roughness: 0.68, ...T("painted") }),
    housing: mat({ color: has("painted") ? "#b9c3c9" : "#4a5560", metalness: 0.25, roughness: 0.66, ...T("painted") }),
    rubber: mat({ color: "#16171a", metalness: 0, roughness: 0.92 }),
    brass: mat({ color: "#b39158", metalness: 0.5, roughness: 0.42 }),
    yellow: mat({ color: "#c99a2e", metalness: 0.15, roughness: 0.6 }),
    red: mat({ color: "#8e2a22", metalness: 0.15, roughness: 0.55 }),
    wood: mat({ color: has("crate") ? "#ffffff" : "#b59468", metalness: 0, roughness: 0.85, ...T("crate") }),
    hazard: mat(hazard ? { map: hazard, roughness: 0.7, metalness: 0.1 } : { color: "#c99a2e" }),
    glass: blind ? mat({}) : new THREE.MeshStandardMaterial({ color: "#e9f1f4", roughness: 0.12, metalness: 0, transparent: true, opacity: 0.22, depthWrite: false }),
    glow: (color, k = 1) => ctx.glow ? ctx.glow(color, k) : mat({ color, emissive: color, emissiveIntensity: k, roughness: 0.5 }),
  };
  if (!blind) ctx.disposables && ctx.disposables.push(m.glass);
  cache.set(ctx, m);
  return m;
}

const live = o => { o.traverse(x => { x.userData.live = true; }); return o; };

/** Wall-mount housing (back plate, bevelled box, screws, conduit to the ceiling), or a pedestal when free-standing. */
function mount(ctx, S, b, t, w, h, d, py) {
  const { K } = S;
  b.add("frame", K.rbox(w + 0.08, h + 0.08, 0.025, 0.008), K.T(0, py, 0.0125));
  b.add("housing", K.rbox(w, h, d, 0.022, 2), K.T(0, py, 0.025 + d / 2));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.add("steel", K.bolt(0.014, 0.01), K.T(sx * (w / 2 - 0.035), py + sy * (h / 2 - 0.035), 0.025 + d));
  const top = py + h / 2;
  if (t.at[2]) {
    // conduit from the box up to the ceiling, with a coupling and a strap
    const mountY = t.y ?? 1.35;
    const len = WALL_H - mountY - top - 0.02;
    const shared = (ctx.level ? ctx.level.things : []).some(o => o !== t && o.at[2] === t.at[2] && o.at[0] === t.at[0] && o.at[1] === t.at[1]);
    if (len > 0.1 && !shared) {      // no conduit when a sign or lamp shares the face (it would run through it)
      b.add("steel", K.cyl(0.022, len, 10), K.T(w * 0.3, top + len / 2, 0.05));
      b.add("steel", K.cyl(0.03, 0.05, 10, 0.006), K.T(w * 0.3, top + 0.03, 0.05));
      b.add("frame", K.rbox(0.07, 0.025, 0.07, 0.006), K.T(w * 0.3, top + len * 0.6, 0.04));
    }
  } else {
    // pedestal: floor flange, square post, angled head
    b.add("frame", K.rbox(0.36, 0.04, 0.36, 0.01), K.T(0, 0.02, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add("steel", K.bolt(0.012, 0.01), K.T(sx * 0.13, 0.04, sz * 0.13, -Math.PI / 2));
    b.add("painted", K.rbox(0.12, py - h / 2, 0.12, 0.015), K.T(0, (py - h / 2) / 2, 0));
    b.add("hazard", K.rbox(0.125, 0.12, 0.125, 0.012), K.T(0, 0.14, 0));
  }
}

/** A small engraved label plate (sighted only). */
function label(ctx, S, text, w = 0.2, h = 0.05) {
  if (ctx.blind) return null;
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  const tx = K.canvasTex(256, Math.round(256 * h / w), (g, cw, ch) => {
    g.fillStyle = "#bdb6a6"; g.fillRect(0, 0, cw, ch);
    g.strokeStyle = "#3a3530"; g.lineWidth = 4; g.strokeRect(4, 4, cw - 8, ch - 8);
    g.fillStyle = "#26221e"; g.font = `700 ${Math.round(ch * 0.6)}px Rajdhani, Manrope, sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, cw / 2, ch / 2 + 2);
    wear(g, cw, ch, text.length * 7, 0.6);
  });
  ctx.disposables && ctx.disposables.push(tx);
  const m = ctx.mat({ map: tx, roughness: 0.6, metalness: 0.2 });
  const mesh = new THREE.Mesh(K.rbox(w, h, 0.006, 0.003, 1), m);
  K.planarUV(mesh.geometry, -w / 2, -h / 2, w / 2, h / 2, 0, 0, 1, 1);
  return mesh;
}

// ---- Doors ----------------------------------------------------------------------------------------------------
// A blast door: chamfered jambs with guide channels, a header housing with status lamps, a ribbed slab with a
// hazard band that sinks into a floor slot.
function door(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  const [cx, cz] = ctx.cellCentre(t.at[0], t.at[1]);
  grp.position.set(cx, 0, cz);
  if (ctx.along(t.at[0], t.at[1]) === "z") grp.rotation.y = Math.PI / 2;
  const JW = 0.18, JD = 0.62, OPEN_H = 2.62, HW = CELL;
  const fb = K.builder();
  for (const s of [-1, 1]) {
    const x = s * (HW / 2 - JW / 2);
    fb.add("frame", K.rbox(JW, WALL_H, JD, 0.03, 2), K.T(x, WALL_H / 2, 0));
    // guide channel lips facing the slab
    for (const z of [-0.14, 0.14]) fb.add("dark", K.rbox(0.04, OPEN_H, 0.03, 0.008), K.T(x - s * (JW / 2 + 0.015), OPEN_H / 2, z));
    // hazard paint on the jamb faces, waist height
    for (const z of [-1, 1]) fb.add("hazard", K.rbox(JW - 0.02, 0.9, 0.006, 0.003, 1), K.T(x, 0.55, z * (JD / 2 + 0.002)));
    // bolts down each jamb
    for (let y = 1.2; y < WALL_H - 0.4; y += 0.45) for (const z of [-1, 1]) fb.add("steel", K.bolt(0.016, 0.012), K.T(x, y, z * JD / 2, 0, z < 0 ? Math.PI : 0, 0));
  }
  // header housing
  const HH = WALL_H - OPEN_H;
  fb.add("housing", K.rbox(HW - 0.02, HH, JD + 0.06, 0.035, 2), K.T(0, OPEN_H + HH / 2, 0));
  for (const z of [-1, 1]) {
    fb.add("dark", K.rbox(HW - 0.5, 0.08, 0.02, 0.006), K.T(0, OPEN_H + 0.1, z * (JD / 2 + 0.035)));
    for (const x of [-0.75, 0.75]) fb.add("steel", K.bolt(0.018, 0.012), K.T(x, OPEN_H + HH * 0.6, z * (JD / 2 + 0.03), 0, z < 0 ? Math.PI : 0, 0));
  }
  // floor sill with a slot
  fb.add("steel", K.rbox(HW - 2 * JW, 0.025, JD, 0.006), K.T(0, 0.0125, 0));
  fb.add("rubber", K.rbox(HW - 2 * JW - 0.04, 0.028, 0.26, 0.004), K.T(0, 0.012, 0));
  const fm = fb.meshes(S, { frame: 2.2, dark: 3, housing: 1.6, steel: 3 });
  Object.values(fm).forEach(m => grp.add(m));
  // status lamps on both faces of the header (sighted: colour shows open/locked)
  const lampM = S.glow(NO, 1.6);
  const lamps = new THREE.Mesh(K.merge([
    [K.rbox(0.5, 0.07, 0.04, 0.015), K.T(0, OPEN_H + HH * 0.62, JD / 2 + 0.05)],
    [K.rbox(0.5, 0.07, 0.04, 0.015), K.T(0, OPEN_H + HH * 0.62, -JD / 2 - 0.05)],
  ]), lampM);
  grp.add(lamps);
  const bezel = new THREE.Mesh(K.merge([
    [K.rbox(0.58, 0.12, 0.03, 0.012), K.T(0, OPEN_H + HH * 0.62, JD / 2 + 0.03)],
    [K.rbox(0.58, 0.12, 0.03, 0.012), K.T(0, OPEN_H + HH * 0.62, -JD / 2 - 0.03)],
  ]), S.dark);
  grp.add(bezel);

  // the slab
  const SW = HW - 2 * JW + 0.06, SD = 0.24;
  const sb = K.builder();
  sb.add("doorPaint", K.rbox(SW, OPEN_H, SD, 0.03, 2), K.T(0, OPEN_H / 2, 0));
  for (const z of [-1, 1]) {
    const zf = z * (SD / 2);
    // raised ribs and a centre stile make the slab read as heavy plate
    for (const y of [0.62, 1.32, 2.02]) sb.add("frame", K.rbox(SW - 0.14, 0.09, 0.05, 0.02), K.T(0, y, zf));
    sb.add("frame", K.rbox(0.1, OPEN_H - 0.6, 0.05, 0.02), K.T(0, OPEN_H / 2 + 0.25, zf));
    sb.add("hazard", K.rbox(SW - 0.06, 0.34, 0.012, 0.004, 1), K.T(0, 0.22, zf + z * 0.006));
    for (const x of [-SW / 2 + 0.09, SW / 2 - 0.09]) for (let y = 0.55; y < OPEN_H - 0.1; y += 0.35) sb.add("dark", K.bolt(0.017, 0.012), K.T(x, y, zf, 0, z < 0 ? Math.PI : 0, 0));
    // handle bar
    sb.add("dark", K.cyl(0.022, 0.5, 12, 0.004), K.T(SW / 2 - 0.25, 1.15, zf + z * 0.09));
    for (const y of [0.92, 1.38]) sb.add("dark", K.rbox(0.04, 0.04, 0.09, 0.01), K.T(SW / 2 - 0.25, y, zf + z * 0.045));
  }
  const slab = new THREE.Group();
  const sm = sb.meshes(S, { doorPaint: 0.9, frame: 2.5 });
  Object.values(sm).forEach(m => slab.add(m));
  // the hazard band uses its own UVs (stripes run along the width)
  grp.add(slab);
  rec.open = 0;
  rec.set = on => {
    rec.on = on;
    if (!ctx.blind && lampM.color) { const c = on ? OK : NO; lampM.color.set(c); lampM.emissive && lampM.emissive.set(c); }
  };
  rec.tick = dt => {
    rec.open += ((rec.on ? 1 : 0) - rec.open) * Math.min(1, dt * 3.2);
    slab.position.y = -rec.open * (OPEN_H - 0.02);
    slab.visible = rec.open < 0.99;
  };
  rec.solid = () => rec.open < 0.6;
}

// ---- Bridge: a grated deck that slides out of the pit edge ---------------------------------------------------
function bridge(t, ctx, S, rec) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  const cells = t.cells && t.cells.length ? t.cells : [[t.at[0], t.at[1]]];
  const b = K.builder();
  b.add("steel", K.rbox(CELL, 0.06, CELL - 0.24, 0.01), K.T(0, -0.03, 0));
  for (const z of [-1, 1]) {
    b.add("frame", K.rbox(CELL, 0.2, 0.12, 0.02), K.T(0, -0.08, z * (CELL / 2 - 0.06)));
    b.add("hazard", K.rbox(CELL - 0.02, 0.04, 0.124, 0.006, 1), K.T(0, 0.0, z * (CELL / 2 - 0.06)));
  }
  for (let x = -0.75; x <= 0.76; x += 0.5) b.add("dark", K.rbox(0.06, 0.12, CELL - 0.3, 0.01), K.T(x, -0.12, 0));
  const parts = b.meshes(S, { frame: 2, dark: 2 });
  // the deck itself is a grate texture over a plain box
  const deckM = ctx.mat({ color: "#7d838a", metalness: 0.3, roughness: 0.6, ...(ctx.blind || !ctx.tex.grate ? {} : { map: ctx.tex.grate.map, normalMap: ctx.tex.grate.normalMap, roughnessMap: ctx.tex.grate.roughnessMap }) }, true);
  parts.steel.material = deckM;
  K.boxUV(parts.steel.geometry, 0.5);
  const slabs = cells.map(([c, r]) => {
    const g = new THREE.Group();
    Object.values(parts).forEach(m => g.add(m.clone()));
    g.position.set(c * CELL + 1, 0, r * CELL + 1);
    ctx.root.add(g);
    return g;
  });
  rec.k = 0;
  rec.set = on => { rec.on = on; };
  rec.tick = dt => {
    rec.k += ((rec.on ? 1 : 0) - rec.k) * Math.min(1, dt * 4);
    for (const s of slabs) { s.scale.set(Math.max(0.001, rec.k), 1, 1); s.visible = rec.k > 0.02; }
  };
}

// ---- Pressure plate: a floor-set tread disc in a bolted ring ----------------------------------------------------
function plate(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  const [cx, cz] = ctx.cellCentre(t.at[0], t.at[1]);
  grp.position.set(cx, 0, cz);
  const b = K.builder();
  b.add("frame", K.lathe([[0.62, 0], [0.86, 0], [0.86, 0.03], [0.8, 0.06], [0.68, 0.06], [0.64, 0.04], [0.62, 0.04]], 48));
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; b.add("steel", K.bolt(0.02, 0.012), K.T(Math.cos(a) * 0.74, 0.06, Math.sin(a) * 0.74, -Math.PI / 2)); }
  const ringParts = b.meshes(S);
  Object.values(ringParts).forEach(m => grp.add(m));
  // accent light segments set into the ring
  const ringM = S.glow(ctx.pal.accent, 0.4);
  const segs = [];
  for (let i = 0; i < 8; i++) segs.push([K.lathe([[0.69, 0.062], [0.79, 0.062]], 6, i / 8 * Math.PI * 2 + 0.08, Math.PI * 2 / 8 - 0.16), null]);
  const ring = new THREE.Mesh(K.merge(segs), ringM); ring.userData.live = true; grp.add(ring);
  // the tread disc: raised diamond lugs on a steel disc
  const tb = K.builder();
  tb.add("steel", K.cyl(0.6, 0.06, 40, 0.012), K.T(0, 0.03, 0));
  for (let x = -0.5; x <= 0.5; x += 0.1) for (let z = -0.5; z <= 0.5; z += 0.1) {
    if (Math.hypot(x, z) > 0.52) continue;
    const odd = Math.round((x + z) * 10) % 2 === 0;
    tb.add("steel", K.rbox(0.07, 0.012, 0.018, 0.005, 1), K.T(x, 0.066, z, 0, odd ? Math.PI / 4 : -Math.PI / 4, 0));
  }
  const top = new THREE.Group();
  Object.values(tb.meshes(S, { steel: 1.4 })).forEach(m => top.add(m));
  if (t.need > 1 && !ctx.blind) {
    const tx = K.canvasTex(128, 64, (g, w, h) => { g.fillStyle = "#151515"; g.fillRect(0, 0, w, h); g.fillStyle = "#d9a52b"; g.font = "700 46px Rajdhani, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("×" + t.need, w / 2, h / 2 + 2); });
    ctx.disposables && ctx.disposables.push(tx);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.18), ctx.mat({ map: tx, roughness: 0.7 }));
    lab.rotation.x = -Math.PI / 2; lab.position.y = 0.081; top.add(lab);
  }
  grp.add(top);
  rec.set = on => { rec.on = on; if (!ctx.blind && ringM.emissiveIntensity !== undefined) ringM.emissiveIntensity = on ? 2.4 : 0.35; };
  rec.tick = dt => { const want = rec.on ? -0.025 : 0; top.position.y += (want - top.position.y) * Math.min(1, dt * 14); };
}

// ---- Panels: button, lever, keypad, dial -------------------------------------------------------------------------
function panel(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  ctx.sideMount(t, grp);
  const kind = t.type;
  const size = { button: [0.42, 0.52, 0.1], lever: [0.4, 0.62, 0.12], keypad: [0.62, 0.86, 0.09], dial: [0.56, 0.6, 0.09] }[kind];
  const [w, h, d] = size;
  const free = !t.at[2];
  if (free) grp.position.y = 0;
  const py = free ? 1.2 : 0;
  const zf = 0.025 + d;                       // front face of the housing
  const b = K.builder();
  mount(ctx, S, b, t, w, h, d, py);

  if (kind === "button") {
    // yellow guard collar and a mushroom cap
    b.add("yellow", K.lathe([[0.1, 0], [0.135, 0], [0.135, 0.035], [0.118, 0.05], [0.1, 0.05]], 28).rotateX(Math.PI / 2), K.T(0, py + 0.04, zf));
    const lab = label(ctx, S, "PUSH", 0.22, 0.05);
    if (lab) { lab.position.set(0, py - 0.17, zf + 0.004); grp.add(lab); }
    Object.values(b.meshes(S, { housing: 3, frame: 3 })).forEach(m => grp.add(m));
    const capM = S.glow("#c8463b", 0.35);
    const cap = new THREE.Mesh(K.lathe([[0, 0], [0.05, 0], [0.05, 0.03], [0.095, 0.035], [0.1, 0.05], [0.085, 0.07], [0.05, 0.08], [0, 0.082]], 28).rotateX(Math.PI / 2), capM);
    cap.position.set(0, py + 0.04, zf);
    cap.userData.live = true;             // its colour changes with state, so it can't share a baked copy
    grp.add(cap);
    rec.set = on => { rec.on = on; if (!ctx.blind && capM.color) { const c = on ? "#3fbf75" : "#c8463b"; capM.color.set(c); capM.emissive.set(c); capM.emissiveIntensity = on ? 0.9 : 0.35; } };
    rec.tick = dt => { const want = zf - (rec.on ? 0.03 : 0); cap.position.z += (want - cap.position.z) * Math.min(1, dt * 16); };
  } else if (kind === "lever") {
    // a slotted gate and a heavy arm with a rubber grip
    b.add("dark", K.rbox(0.07, 0.44, 0.02, 0.01), K.T(0, py, zf + 0.005));
    for (const s of [-1, 1]) b.add("frame", K.rbox(0.03, 0.46, 0.035, 0.008), K.T(s * 0.055, py, zf + 0.012));
    b.add("steel", K.cyl(0.045, 0.16, 16, 0.006).rotateZ(Math.PI / 2), K.T(0, py, zf + 0.04));
    const up = label(ctx, S, "ON", 0.1, 0.04), dn = label(ctx, S, "OFF", 0.1, 0.04);
    if (up) { up.position.set(0.12, py + 0.2, zf + 0.004); grp.add(up); }
    if (dn) { dn.position.set(0.12, py - 0.2, zf + 0.004); grp.add(dn); }
    Object.values(b.meshes(S, { housing: 3, frame: 3 })).forEach(m => grp.add(m));
    const pivot = new THREE.Group(); pivot.position.set(0, py, zf + 0.04);
    const ab = K.builder();
    ab.add("steel", K.rbox(0.035, 0.3, 0.035, 0.008), K.T(0, 0.15, 0.03));
    ab.add("rubber", K.cyl(0.032, 0.14, 16, 0.01), K.T(0, 0.34, 0.03));
    ab.add("red", K.lathe([[0, 0], [0.04, 0.01], [0.05, 0.04], [0.04, 0.07], [0, 0.08]], 16), K.T(0, 0.4, 0.03));
    Object.values(ab.meshes(S)).forEach(m => pivot.add(m));
    grp.add(pivot);
    rec.a = 0.7;
    rec.set = on => { rec.on = on; };
    rec.tick = dt => { rec.a += ((rec.on ? -0.75 : 0.75) - rec.a) * Math.min(1, dt * 8); pivot.rotation.x = rec.a; };
  } else if (kind === "keypad") {
    // hood over a recessed face; physical keys whose tops show the symbols (one canvas for keys + display)
    b.add("housing", K.rbox(w + 0.04, 0.03, 0.12, 0.01), K.T(0, py + h / 2 + 0.01, zf + 0.02, 0.25, 0, 0));
    for (const s of [-1, 1]) b.add("housing", K.rbox(0.025, 0.2, 0.1, 0.008), K.T(s * (w / 2 + 0.005), py + h / 2 - 0.08, zf + 0.03));
    b.add("dark", K.rbox(w - 0.08, h - 0.1, 0.012, 0.01), K.T(0, py - 0.02, zf + 0.002));
    Object.values(b.meshes(S, { housing: 3, frame: 3 })).forEach(m => grp.add(m));
    const set = ctx.SYMBOLS[t.symbols || "shapes"];
    const cols = set.length > 6 ? 3 : 2, rows = Math.ceil(set.length / cols);
    const fw = w - 0.12, fh = h - 0.16, top = py - 0.02 + fh / 2;
    const dispH = 0.13, gap = 0.02;
    const kw = (fw - gap * (cols - 1)) / cols, kh = (fh - dispH - gap * rows) / rows;
    // canvas layout: display strip on top, then one cell per key
    const CW = 512, CH = Math.round(512 * fh / fw);
    const cellOf = i => { const c = i % cols, r = Math.floor(i / cols); const x0 = -fw / 2 + c * (kw + gap), y1 = top - dispH - gap - r * (kh + gap); return [x0, y1 - kh, x0 + kw, y1]; };
    const toU = x => (x + fw / 2) / fw, toV = y => 1 - (top - y) / fh;
    const parts = [];
    set.forEach((s, i) => {
      const [x0, y0, x1, y1] = cellOf(i);
      const g = K.rbox(kw, kh, 0.035, 0.012, 2);
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, zf + 0.02);
      K.planarUV(g, x0, y0, x1, y1, toU(x0), toV(y0), toU(x1), toV(y1));
      parts.push(g);
    });
    const dg = K.rbox(fw, dispH, 0.01, 0.006, 1); dg.translate(0, top - dispH / 2, zf + 0.008);
    K.planarUV(dg, -fw / 2, top - dispH, fw / 2, top, 0, toV(top - dispH), 1, 1);
    parts.push(dg);
    const face = ctx.blind ? null : K.canvasTex(CW, CH);
    if (face) ctx.disposables && ctx.disposables.push(face);
    const faceM = face ? ctx.mat({ map: face, emissive: "#ffffff", emissiveMap: face, emissiveIntensity: 0.3, roughness: 0.7, metalness: 0.05 }) : ctx.mat({});
    const keys = new THREE.Mesh(K.merge(parts), faceM);
    grp.add(keys);
    const px = (x) => toU(x) * CW, pyc = (y) => (1 - toV(y)) * CH;
    const draw = (lit, entry) => face && face.redraw((g) => {
      g.fillStyle = "#16191d"; g.fillRect(0, 0, CW, CH);
      // display
      const dy0 = pyc(top), dy1 = pyc(top - dispH);
      g.fillStyle = "#0b1a14"; g.fillRect(0, dy0, CW, dy1 - dy0);
      g.fillStyle = "rgba(120,255,190,0.06)"; for (let y = dy0; y < dy1; y += 4) g.fillRect(0, y, CW, 1);
      (entry || []).forEach((s, i) => ctx.drawSymbol(g, s, 34 + i * 46, (dy0 + dy1) / 2, 34, "#7dffc0"));
      set.forEach((s, i) => {
        const [x0, y0, x1, y1] = cellOf(i);
        const X0 = px(x0), X1 = px(x1), Y0 = pyc(y1), Y1 = pyc(y0);
        const grd = g.createLinearGradient(0, Y0, 0, Y1);
        grd.addColorStop(0, lit === s ? "#56708a" : "#3a3f46"); grd.addColorStop(1, lit === s ? "#3f566c" : "#2a2e33");
        g.fillStyle = grd; g.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
        ctx.drawSymbol(g, s, (X0 + X1) / 2, (Y0 + Y1) / 2 + 4, Math.min(X1 - X0, Y1 - Y0) * 0.5, lit === s ? "#ffffff" : "#e2e6ea");
        g.fillStyle = "#8a939c"; g.font = "600 20px Manrope, sans-serif"; g.textAlign = "left"; g.textBaseline = "top";
        g.fillText(String(i + 1), X0 + 10, Y0 + 8);
      });
      wear(g, CW, CH, 5, 0.5);
    });
    draw(null, []);
    const ledM = S.glow(NO, 1.6);
    const led = new THREE.Mesh(K.lathe([[0, 0], [0.022, 0], [0.022, 0.01], [0.015, 0.02], [0, 0.022]], 12).rotateX(Math.PI / 2), ledM);
    led.position.set(w / 2 - 0.05, py + h / 2 - 0.05, zf); grp.add(led);
    rec.draw = draw;
    rec.set = (on, st) => {
      rec.on = on;
      if (!ctx.blind && ledM.color) { const c = on ? OK : NO; ledM.color.set(c); ledM.emissive.set(c); }
      if (st && Array.isArray(st.entry)) draw(rec.lit, st.entry);
      rec.entry = st && st.entry;
    };
    rec.flash = sym => { rec.lit = sym; draw(sym, rec.entry); clearTimeout(rec.ft); rec.ft = setTimeout(() => { rec.lit = null; draw(null, rec.entry); }, 380); };
  } else if (kind === "dial") {
    // a safe-style combination dial: brass bezel, printed face, knurled knob, fixed index mark
    const set = ctx.SYMBOLS[t.symbols || "digits"] || ctx.SYMBOLS.digits;
    const n = t.positions || set.length || 6;
    b.add("brass", K.lathe([[0.19, 0], [0.235, 0], [0.24, 0.012], [0.225, 0.026], [0.19, 0.026]], 48).rotateX(Math.PI / 2), K.T(0, py, zf));
    b.add("yellow", K.lathe([[0, 0], [0.02, 0], [0, 0.03]], 3).rotateZ(Math.PI), K.T(0, py + 0.245, zf + 0.01));
    Object.values(b.meshes(S, { housing: 3, frame: 3 })).forEach(m => grp.add(m));
    if (!ctx.blind) {
      const tx = K.canvasTex(256, 256, (g, W) => {
        const grd = g.createRadialGradient(W / 2, W / 2, W * 0.1, W / 2, W / 2, W / 2);
        grd.addColorStop(0, "#2a2e33"); grd.addColorStop(1, "#181b1f");
        g.fillStyle = grd; g.fillRect(0, 0, W, W);
        g.strokeStyle = "#6c737b"; g.lineWidth = 2;
        for (let i = 0; i < n * 4; i++) { const a = -Math.PI / 2 + i * Math.PI * 2 / (n * 4); const r0 = i % 4 ? W * 0.47 : W * 0.44; g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * r0, W / 2 + Math.sin(a) * r0); g.lineTo(W / 2 + Math.cos(a) * W * 0.495, W / 2 + Math.sin(a) * W * 0.495); g.stroke(); }
        for (let i = 0; i < n; i++) {
          const a = -Math.PI / 2 + i * Math.PI * 2 / n;
          const sym = n <= set.length ? set[i] : String(i);
          ctx.drawSymbol(g, sym, W / 2 + Math.cos(a) * W * 0.34, W / 2 + Math.sin(a) * W * 0.34, W * 0.12, "#e6e1d6");
        }
      });
      ctx.disposables && ctx.disposables.push(tx);
      const fm = ctx.mat({ map: tx, emissive: "#ffffff", emissiveMap: tx, emissiveIntensity: 0.15, roughness: 0.65, metalness: 0.1 });
      const faceG = new THREE.CircleGeometry(0.19, 48); faceG.translate(0, 0, 0);
      const fmesh = new THREE.Mesh(faceG, fm); fmesh.position.set(0, py, zf + 0.004); grp.add(fmesh);
    }
    const knob = new THREE.Group(); knob.position.set(0, py, zf + 0.004);
    // knurled grip: a lathe ring with every other vertex pushed in
    const grip = K.lathe([[0.075, 0], [0.085, 0.01], [0.085, 0.05], [0.078, 0.06], [0.05, 0.075], [0, 0.078]], 48);
    { const p = grip.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), rr = Math.hypot(x, z); if (rr > 0.08) { const a = Math.atan2(z, x); const k = (Math.round(a / (Math.PI * 2 / 48)) % 2) ? 0.992 : 1; p.setX(i, x * k); p.setZ(i, z * k); } } grip.computeVertexNormals(); }
    grip.rotateX(Math.PI / 2);
    knob.add(new THREE.Mesh(grip, S.steel));
    const ptr = new THREE.Mesh(K.rbox(0.018, 0.07, 0.012, 0.004, 1), S.glow(ctx.pal.accent, 1.1));
    ptr.position.set(0, 0.045, 0.079); knob.add(ptr);
    grp.add(knob);
    rec.a = 0; rec.pos = 0; rec.n = n;
    rec.set = (on, st) => { rec.on = on; if (st && typeof st.pos === "number") rec.pos = st.pos; };
    rec.tick = dt => { const want = -rec.pos * Math.PI * 2 / n; let dd = want - rec.a; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); rec.a += dd * Math.min(1, dt * 12); knob.rotation.z = rec.a; };
  }
}

// ---- Sign: an enamel plate with rivets (wall) or on a stand (free) ----------------------------------------------
function sign(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  ctx.sideMount(t, grp, 0.02);
  // the symbols drawn under the text: a code the sign shows ("show"), or one fixed symbol ("symbol": a shape, colour
  // or digit name, e.g. a wall chart of shapes) drawn the same way the keypads draw them
  const code = Array.isArray(t.show) ? t.show : t.symbol ? [String(t.symbol)] : [];
  const w = Math.max(1.1, Math.min(1.9, 0.5 + code.length * 0.38)), h = code.length ? 0.95 : 0.6;
  const b = K.builder();
  b.add("frame", K.rbox(w + 0.05, h + 0.05, 0.02, 0.012), K.T(0, 0, 0.01));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) b.add("steel", K.bolt(0.016, 0.008), K.T(sx * (w / 2 - 0.04), sy * (h / 2 - 0.04), 0.034));
  if (!t.at[2]) {
    for (const sx of [-1, 1]) {
      b.add("frame", K.rbox(0.06, 1.5 - h / 2 + 0.05, 0.06, 0.012), K.T(sx * (w / 2 - 0.1), -(1.5 - h / 2) / 2 - h / 2 + 0.03, -0.02));
      b.add("frame", K.rbox(0.3, 0.04, 0.3, 0.01), K.T(sx * (w / 2 - 0.1), -1.48, -0.02));
    }
  }
  Object.values(b.meshes(S, { frame: 3 })).forEach(m => grp.add(m));
  if (ctx.blind) { const p = new THREE.Mesh(K.rbox(w, h, 0.012, 0.01, 1), ctx.mat({})); p.position.z = 0.026; grp.add(p); }
  else {
    const PX = 512, CH = Math.round(PX * h / w);
    const tx = K.canvasTex(PX, CH, (g, cw, chh) => {
      g.fillStyle = "#a8a08c"; g.fillRect(0, 0, cw, chh);
      g.strokeStyle = "#2a2420"; g.lineWidth = 9; g.strokeRect(14, 14, cw - 28, chh - 28);
      g.fillStyle = "#2a2420";
      g.font = `700 ${code.length ? 62 : 84}px Rajdhani, Manrope, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(t.text || "").toUpperCase().slice(0, 28), cw / 2, code.length ? chh * 0.26 : chh / 2, cw - 50);
      const s = Math.min(110, (cw - 60) / Math.max(1, code.length));
      code.forEach((sym, i) => ctx.drawSymbol(g, sym, cw / 2 + (i - (code.length - 1) / 2) * s, chh * 0.66, s * 0.78, "#2a2420"));
      if (t.icon) { g.font = "60px serif"; g.fillText(String(t.icon).slice(0, 2), 56, chh / 2); }
      wear(g, cw, chh, (t.id || "s").length * 13 + 3, 1);
    });
    ctx.disposables && ctx.disposables.push(tx);
    const geo = K.rbox(w, h, 0.012, 0.01, 1);
    K.planarUV(geo, -w / 2, -h / 2, w / 2, h / 2, 0, 0, 1, 1);
    const p = new THREE.Mesh(geo, ctx.mat({ map: tx, roughness: 0.7, metalness: 0.05 }));
    p.position.z = 0.026; grp.add(p);
  }
  if (!t.at[2]) grp.position.y = 1.5;
}

// ---- Light: a caged bulkhead lamp on a wall bracket, or hanging from the ceiling --------------------------------
function light(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  ctx.sideMount(t, grp, 0.06);
  const wall = !!t.at[2];
  if (!wall) grp.position.y = 2.45;
  const col = t.color || ctx.pal.accent;
  const b = K.builder();
  const lamp = new THREE.Group();
  if (wall) {
    b.add("frame", K.rbox(0.16, 0.24, 0.03, 0.01), K.T(0, 0.12, -0.05));
    b.add("dark", K.cyl(0.02, 0.18, 10).rotateX(Math.PI / 2), K.T(0, 0.12, 0.04));
    lamp.position.set(0, 0.12, 0.2); lamp.rotation.x = 0;
  } else {
    b.add("dark", K.cyl(0.008, WALL_H - 2.45 - 0.2, 6), K.T(0, 0.2 + (WALL_H - 2.45 - 0.2) / 2, 0));
    b.add("frame", K.cyl(0.05, 0.03, 16, 0.006), K.T(0, WALL_H - 2.45 - 0.015, 0));
  }
  Object.values(b.meshes(S)).forEach(m => grp.add(m));
  // the fitting: steel cap, glass globe, wire cage
  const lb = K.builder();
  lb.add("frame", K.lathe([[0.025, 0.2], [0.06, 0.19], [0.13, 0.15], [0.14, 0.12], [0.12, 0.11]], 24));
  lb.add("frame", K.cyl(0.03, 0.06, 12), K.T(0, 0.22, 0));
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    const ribPts = [];
    for (let k = 0; k <= 8; k++) { const f = k / 8, ang = -Math.PI / 2 + f * Math.PI * 0.95; ribPts.push([Math.cos(ang) * 0.135, 0.1 + Math.sin(ang) * 0.135]); }
    // each rib is a thin sweep: approximate with short cylinders between points
    for (let k = 0; k < ribPts.length - 1; k++) {
      const [r0, y0] = ribPts[k], [r1, y1] = ribPts[k + 1];
      const len = Math.hypot(r1 - r0, y1 - y0), mr = (r0 + r1) / 2, my = (y0 + y1) / 2;
      const tilt = Math.atan2(r1 - r0, y1 - y0);
      lb.add("steel", K.cyl(0.006, len + 0.004, 5), K.T(Math.cos(a) * mr, my, Math.sin(a) * mr, 0, -a, 0).multiply(K.T(0, 0, 0, 0, 0, -tilt)));
    }
  }
  lb.add("steel", new THREE.TorusGeometry(0.128, 0.007, 5, 28).rotateX(Math.PI / 2), K.T(0, 0.06, 0));
  Object.values(lb.meshes(S)).forEach(m => lamp.add(m));
  const globe = new THREE.Mesh(K.lathe([[0.11, 0.115], [0.118, 0.07], [0.11, 0.01], [0.07, -0.025], [0, -0.035]], 24), S.glass);
  globe.renderOrder = 2; lamp.add(globe);
  const bulbM = S.glow(col, 0.1);
  const bulb = new THREE.Mesh(K.lathe([[0, -0.0], [0.045, 0.02], [0.055, 0.06], [0.03, 0.1], [0.02, 0.13]], 16), bulbM);
  bulb.userData.live = true;
  lamp.add(bulb);
  lamp.scale.setScalar(1.35);
  grp.add(lamp);
  const L = ctx.addLight ? ctx.addLight(col, 0, 7) : new THREE.PointLight(col, 0, 7, 1.5);
  if (L) { L.position.set(0, wall ? 0.12 : 0.05, wall ? 0.2 : 0); if (!L.parent) grp.add(L); }
  rec.set = on => {
    rec.on = on;
    if (bulbM.emissiveIntensity !== undefined) bulbM.emissiveIntensity = on ? 3.4 : 0.06;
    if (L) L.intensity = on ? 6 : 0;
  };
}

// ---- Speaker: a PA horn on a bracket (wall) or a grilled cabinet (floor) ---------------------------------------
function speaker(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  const [cx, cz] = ctx.cellCentre(t.at[0], t.at[1]);
  grp.position.set(cx, 0, cz);
  let side = t.at[2];
  if (!side && ctx.ch) {
    const taken = new Set((ctx.level ? ctx.level.things : []).filter(o => o !== t && o.at[2] && o.at[0] === t.at[0] && o.at[1] === t.at[1]).map(o => o.at[2]));
    const D = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
    side = Object.keys(D).find(k => !taken.has(k) && ctx.ch(t.at[0] + D[k][0], t.at[1] + D[k][1]) === "#") || null;
  }
  const wall = !!side;
  if (wall) { ctx.sideMount({ ...t, at: [t.at[0], t.at[1], side], y: t.at[2] ? t.y : 2.3 }, grp, 0.2); }
  else if (!t.at[2]) grp.position.y = 0;
  const hung = !t.at[2] && !wall;
  let mover;
  if (hung) {
    const b = K.builder();
    b.add("frame", K.cyl(0.08, 0.03, 16, 0.006), K.T(0, WALL_H - 0.015, 0));
    b.add("dark", K.cyl(0.015, 0.4, 8), K.T(0, WALL_H - 0.2, 0));
    b.add("frame", K.rbox(0.1, 0.06, 0.1, 0.012), K.T(0, WALL_H - 0.42, 0));
    Object.values(b.meshes(S)).forEach(m => grp.add(m));
    mover = new THREE.Group(); mover.position.set(0, WALL_H - 0.55, 0); mover.rotation.x = Math.PI / 2 - 0.35;
    const hb = K.builder();
    hb.add("housing", K.lathe([[0.05, -0.1], [0.055, -0.02], [0.06, 0.0], [0.09, 0.07], [0.15, 0.13], [0.18, 0.155], [0.185, 0.165]], 32).rotateX(Math.PI / 2));
    hb.add("dark", K.cyl(0.06, 0.1, 20, 0.01).rotateX(Math.PI / 2), K.T(0, 0, -0.14));
    hb.add("dark", K.lathe([[0.0, 0.0], [0.16, 0.0]], 32).rotateX(Math.PI / 2), K.T(0, 0, 0.1));
    Object.values(hb.meshes(S)).forEach(m => mover.add(m));
    grp.add(mover);
  } else if (wall) {
    const b = K.builder();
    b.add("frame", K.rbox(0.14, 0.2, 0.025, 0.008), K.T(0, 0.25, -0.18));
    b.add("frame", K.rbox(0.04, 0.04, 0.2, 0.01), K.T(0, 0.25, -0.08));
    b.add("frame", K.lathe([[0.06, 0], [0.06, 0.08], [0.05, 0.1]], 3), K.T(0, 0.12, 0));
    Object.values(b.meshes(S)).forEach(m => grp.add(m));
    mover = new THREE.Group(); mover.position.set(0, 0.12, 0.02); mover.rotation.x = 0.2;
    const hb = K.builder();
    hb.add("housing", K.lathe([[0.06, -0.12], [0.065, -0.02], [0.07, 0.0], [0.1, 0.08], [0.17, 0.16], [0.21, 0.19], [0.215, 0.2]], 32).rotateX(Math.PI / 2));
    hb.add("dark", K.cyl(0.07, 0.12, 20, 0.01).rotateX(Math.PI / 2), K.T(0, 0, -0.17));
    hb.add("dark", K.lathe([[0.0, 0.0], [0.19, 0.0]], 32).rotateX(Math.PI / 2), K.T(0, 0, 0.12));
    Object.values(hb.meshes(S)).forEach(m => mover.add(m));
    grp.add(mover);
  } else {
    const b = K.builder();
    b.add("housing", K.rbox(0.5, 0.72, 0.4, 0.03, 2), K.T(0, 0.4, 0));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add("rubber", K.cyl(0.035, 0.04, 10), K.T(sx * 0.19, 0.02, sz * 0.14));
    b.add("frame", K.rbox(0.42, 0.6, 0.02, 0.01), K.T(0, 0.4, 0.2));
    b.add("dark", K.rbox(0.16, 0.04, 0.03, 0.01), K.T(0, 0.79, 0));
    Object.values(b.meshes(S, { housing: 2.5 })).forEach(m => grp.add(m));
    // perforated grille
    let gm = ctx.mat({ color: "#1e2124", metalness: 0.5, roughness: 0.6 });
    if (!ctx.blind) {
      const tx = K.canvasTex(128, 128, (g, w, h) => { g.fillStyle = "#3a3e43"; g.fillRect(0, 0, w, h); g.fillStyle = "#0a0b0c"; for (let y = 4; y < h; y += 8) for (let x = (y / 8 % 2) * 4 + 4; x < w; x += 8) { g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); } });
      tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.repeat.set(3, 4.3);
      ctx.disposables && ctx.disposables.push(tx);
      gm = ctx.mat({ map: tx, metalness: 0.5, roughness: 0.55 });
    }
    const grille = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.56), gm); grille.position.set(0, 0.4, 0.212); grp.add(grille);
    mover = new THREE.Group(); mover.position.set(0, 0.48, 0.205);
    mover.add(new THREE.Mesh(K.lathe([[0.02, -0.03], [0.05, -0.02], [0.13, 0.0], [0.14, 0.004]], 28).rotateX(Math.PI / 2), S.rubber));
    grp.add(mover);
  }
  rec.cone = mover;
  rec.set = on => { rec.on = on; };
  rec.kick = 0;
  rec.tick = dt => { rec.kick = Math.max(0, rec.kick - dt * 4); const s = 1 + Math.sin(performance.now() / 30) * 0.04 * rec.kick; mover.scale.set(s, s, 1 + (s - 1) * 2); };
}

// ---- Beam: two emitter posts with lenses, glowing tripwires and a soft haze ------------------------------------
function beam(t, ctx, S, rec, grp) {
  const { THREE, K } = { THREE: ctx.THREE, K: S.K };
  const [cx, cz] = ctx.cellCentre(t.at[0], t.at[1]);
  grp.position.set(cx, 0, cz);
  // "Humming wire" (sense "hear"): a fence nobody can see, only hear. No posts, no glow: the hum (played by
  // game.js for everyone who can hear) is the only clue. The deaf player's page is never even sent it.
  if (t.sense === "hear") { rec.set = on => { rec.on = on; }; rec.tick = () => {}; return; }
  if (t.side === "ew") grp.rotation.y = Math.PI / 2;
  const YS = [0.3, 0.75, 1.2, 1.65];
  const b = K.builder();
  for (const s of [-1, 1]) {
    const x = s * (CELL / 2 - 0.08);
    b.add("dark", K.rbox(0.14, 1.95, 0.16, 0.025, 2), K.T(x, 0.975, 0));
    b.add("hazard", K.rbox(0.145, 0.16, 0.165, 0.02, 1), K.T(x, 1.86, 0));
    b.add("frame", K.rbox(0.24, 0.04, 0.26, 0.01), K.T(x, 0.02, 0));
    for (const y of YS) b.add("steel", K.cyl(0.035, 0.03, 16, 0.006).rotateZ(Math.PI / 2), K.T(x - s * 0.08, y, 0));
  }
  Object.values(b.meshes(S, { dark: 2 })).forEach(m => grp.add(m));
  const lensM = S.glow("#ff2d2d", 2.4);
  const lens = new THREE.Mesh(K.merge(YS.flatMap(y => [-1, 1].map(s => [K.cyl(0.022, 0.012, 12).rotateZ(Math.PI / 2), K.T(s * (CELL / 2 - 0.175), y, 0)]))), lensM);
  grp.add(lens);
  const coreM = S.glow("#ff3b30", 3);
  const core = new THREE.Mesh(K.merge(YS.map(y => [K.cyl(0.007, CELL - 0.36, 6).rotateZ(Math.PI / 2), K.T(0, y, 0)])), coreM);
  grp.add(core);
  let haze = null;
  if (!ctx.blind) {
    const hm = new THREE.MeshBasicMaterial({ color: "#ff3020", transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
    ctx.disposables && ctx.disposables.push(hm);
    haze = new THREE.Mesh(K.merge(YS.map(y => [K.cyl(0.03, CELL - 0.36, 10).rotateZ(Math.PI / 2), K.T(0, y, 0)])), hm);
    haze.renderOrder = 3; grp.add(haze);
  }
  rec.set = on => { rec.on = on; core.visible = on; if (haze) haze.visible = on; if (lensM.emissiveIntensity !== undefined) lensM.emissiveIntensity = on ? 2.4 : 0.15; };
  rec.tick = () => {
    if (!rec.on || ctx.blind) return;
    const k = Math.sin(performance.now() / 70);
    if (coreM.emissiveIntensity !== undefined) coreM.emissiveIntensity = 2.6 + k * 0.6;
    if (haze) haze.material.opacity = 0.14 + k * 0.04;
  };
}

// ---- Crate: a steel-framed timber crate ----------------------------------------------------------------------------
function crate(t, ctx, S, rec, grp) {
  const { K } = { K: S.K };
  const [cx, cz] = ctx.cellCentre(t.at[0], t.at[1]);
  const s = 1.6, e = 0.09;
  const b = K.builder();
  b.add("wood", K.rbox(s - 0.04, s - 0.04, s - 0.04, 0.02, 1), K.T(0, s / 2, 0));
  // twelve edge rails
  for (const a of [-1, 1]) for (const c of [-1, 1]) {
    b.add("frame", K.rbox(s, e, e, 0.015), K.T(0, s / 2 + a * (s / 2 - e / 2), c * (s / 2 - e / 2)));
    b.add("frame", K.rbox(e, s, e, 0.015), K.T(a * (s / 2 - e / 2), s / 2, c * (s / 2 - e / 2)));
    b.add("frame", K.rbox(e, e, s, 0.015), K.T(a * (s / 2 - e / 2), s / 2 + c * (s / 2 - e / 2), 0));
  }
  // corner caps and a band round the middle
  for (const a of [-1, 1]) for (const c of [-1, 1]) for (const d of [-1, 1]) b.add("dark", K.rbox(0.15, 0.15, 0.15, 0.03), K.T(a * (s / 2 - 0.06), s / 2 + c * (s / 2 - 0.06), d * (s / 2 - 0.06)));
  for (const [rx, rz] of [[0, 0], [0, Math.PI / 2]]) b.add("hazard", K.rbox(s + 0.008, 0.12, s + 0.008, 0.01, 1), K.T(0, s / 2, 0, rx, rz, 0));
  const parts = b.meshes(S, { frame: 2, dark: 3, hazard: 2.4 });
  if (parts.wood) K.boxUV(parts.wood.geometry, 1 / 1.6, 0.5);      // one crate tile per face
  Object.values(parts).forEach(m => grp.add(m));
  live(grp);
  grp.position.set(cx, 0, cz);
  rec.want = [cx, cz];
  rec.setCell = (c, r) => { rec.want = ctx.cellCentre(c, r); rec.cell = [c, r]; };
  rec.cell = [t.at[0], t.at[1]];
  rec.tick = dt => { grp.position.x += (rec.want[0] - grp.position.x) * Math.min(1, dt * 8); grp.position.z += (rec.want[1] - grp.position.z) * Math.min(1, dt * 8); };
}

/** Build one thing. Returns its record (see the top of this file). */
export function buildThing(t, ctx) {
  const S = shared(ctx);
  const grp = new ctx.THREE.Group();
  grp.userData.thing = t.id;
  const rec = { t, grp, on: null, anim: 0, set: on => { rec.on = on; }, tick: () => {} };
  switch (t.type) {
    case "door": door(t, ctx, S, rec, grp); break;
    case "bridge": bridge(t, ctx, S, rec); break;
    case "plate": plate(t, ctx, S, rec, grp); break;
    case "button": case "lever": case "keypad": case "dial": panel(t, ctx, S, rec, grp); break;
    case "sign": sign(t, ctx, S, rec, grp); break;
    case "light": light(t, ctx, S, rec, grp); break;
    case "speaker": speaker(t, ctx, S, rec, grp); break;
    case "beam": beam(t, ctx, S, rec, grp); break;
    case "crate": crate(t, ctx, S, rec, grp); break;
    case "dark": {
      const cells = t.cells && t.cells.length ? t.cells : [[t.at[0], t.at[1]]];
      rec.cells = new Set(cells.map(([c, r]) => c + "," + r));
      break;
    }
    default: break;
  }
  return rec;
}
