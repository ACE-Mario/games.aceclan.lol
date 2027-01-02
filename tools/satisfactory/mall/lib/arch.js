// arch.js: the building around the factory that mall.js lays out: floors, glass, walls, glowing strips, signs.
//
// The look (from the person's reference pictures): a white futuristic building, long bands of glass,
// cyan light strips along every floor edge, floors stacked and stepping out (each floor is as deep as its
// machines need, so the facade steps in and out), an open glass-roofed atrium down the middle as the
// shopping street, and a tall white tower with a glowing halo ring at the street's far end.
//
// Everything here is plain building pieces (no power, no belts), placed on the 8 m grid:
//   * Slabs: polished concrete 8x1 foundations from the slab edge (|x| = 1200) out to each floor's outer wall.
//   * Street: polished concrete on the ground floor, a 16 m wide glass walkway down the middle on every
//     floor above (the lifts stand in the open 4 m gaps either side of it).
//   * Outer walls: a white FICSIT wall at the bottom of each floor, then Full Frame Windows to the ceiling.
//     A raw-input plug-in gets a conveyor-hole wall where its belt pokes out.
//   * End walls: Full Frame Windows across both ends, open at street level at the entrance end.
//   * Light strips: signs with a glowing cyan face, side by side along each slab edge (atrium side and
//     outside), so every floor has a cyan line.
//   * Signs: a name + rate sign over every shop, a plug-in sign at every raw input, one at the power plug.
//   * Roof: glass foundations over the top floor and atrium.
//   * Entrance rotunda: a tall round glass hall in front of the street (white bands at every floor line,
//     cyan rings, a white column with the mall's name), two storeys taller than the roof.
//   * Far end: a stepped half-round apse per floor with walk-out terraces; the halo tower (concrete
//     white wall shaft with a ring of cyan signs) rises through the middle of them.
//   Round walls are 8 m pieces laid edge to edge on an arc (arc()); round floors are grid tiles plus a
//   ring of turned tiles just inside the wall (disc()).
'use strict';

// paint: swatch slots of the world the blueprint is placed in (see sbp.js: a blueprint can't carry
// custom colours, so every piece points at a slot). WHITE = the warm white slot; FLOOR = the slate slot
// for ground floors. Signs keep their own colours (those do survive), so CYAN/DARK stay real colours.
const WHITE = { slot: 'white' };
const FLOOR = { slot: 'pad' };
// upper floor slabs: the Concrete swatch, the brightest concrete gets
const SLAB = { slot: 'pave' };
// solid walls are FICSIT walls, not concrete ones: concrete's texture darkens any paint, so a concrete
// wall never looks white (and the Customizer's over-bright trick doesn't work on concrete walls either)
const SOLID_WALL = 'Build_Wall_8x4_01_C';
const CYAN = [0.0464, 1, 0.952];
const DARK = [0.01, 0.012, 0.015];
// icon ids (the game's icon library) for the raw resources, learned from the person's own signs
const ICON = { Desc_OreIron_C: 193, Desc_OreCopper_C: 198, Desc_Stone_C: 204, Desc_Coal_C: 205, Desc_RawQuartz_C: 206,
  Desc_OreGold_C: 200, Desc_OreBauxite_C: 199, Desc_LiquidOil_C: 202, power: 5 };

const T = 800; // foundation / wall size
// light strip spacing: a 2 m glowing sign every 4 m along each floor edge (a dashed cyan line; solid
// strips would be thousands of signs on the big tiers, which costs frame rate)
const STRIP = 400;

/**
 * A sign. Built from the Medium (2 m x 1 m) sign the template came from; its face points along local +y.
 * text: shown big; fg/bg: text + background colour; icon: icon id or -1 for none.
 */
function sign(bp, { at, facing, text = ' ', fg = CYAN, bg = DARK, icon = -1, cls = 'Build_StandaloneWidgetSign_Medium_C' }) {
  // yaw so local +y points along `facing` (a unit vector in the xy plane)
  const yaw = Math.atan2(facing[1], facing[0]) * 180 / Math.PI - 90;
  const h = bp.add(cls, { at, yaw });
  const p = h.obj.properties;
  delete p.mSignPoles;          // stands on its own (on a wall/slab), no pole
  delete p.mLastEditedBy;
  delete p.mBlueprintProxy;
  for (const v of p.mPrefabTextElementSaveData.values) {
    const e = v.properties.ElementName.value;
    v.properties.Text.value = e === 'Name' ? text : '';
  }
  const setIcon = arr => { if (arr) for (const v of arr.values) { const e = v.properties.ElementName.value; if (e === '{BG}Background') continue;
    const id = e === 'Icon' ? icon : -1;
    if (v.properties.IconID.type === 'IntProperty') v.properties.IconID.value = id; else v.properties.IconID.value.properties.IconID.value = id; } };
  setIcon(p.mPrefabIconElementSaveData); setIcon(p.mGlobalPrefabIconElementSaveData);
  p.mForegroundColor.value = { r: fg[0], g: fg[1], b: fg[2], a: 1 };
  p.mBackgroundColor.value = { r: bg[0], g: bg[1], b: bg[2], a: 1 };
  if (p.mAuxilaryColor) p.mAuxilaryColor.value = { r: bg[0], g: bg[1], b: bg[2], a: 1 };
  return h;
}

/** Whole 8 m tiles covering [a, b] (tile centres). */
function tiles(a, b) { const out = []; for (let c = a + T / 2; c - T / 2 < b - 1; c += T) out.push(c); return out; }

/**
 * Round walls: 8 m wall pieces laid edge to edge on an arc around (cx, cy), from angle a0 to a1 (radians,
 * 0 = +x, counter-clockwise). The radius is nudged up so the pieces meet exactly (chord = 8 m).
 * Returns [{ x, y, yaw, phi, apo }] = each piece's centre (on the arc's inside edge line), its yaw (a
 * wall at yaw 0 runs along y, so the tangent at angle phi is yaw phi), and the apothem.
 */
function arc(cx, cy, R, a0, a1) {
  const n = Math.max(1, Math.ceil((a1 - a0) / (2 * Math.asin(Math.min(1, (T / 2) / R)))));
  const d = (a1 - a0) / n, Rr = (T / 2) / Math.sin(d / 2), apo = Rr * Math.cos(d / 2);
  const out = [];
  for (let i = 0; i < n; i++) { const phi = a0 + (i + 0.5) * d; out.push({ x: cx + apo * Math.cos(phi), y: cy + apo * Math.sin(phi), yaw: phi * 180 / Math.PI, phi, apo }); }
  return out;
}

/**
 * A round floor: 8 m tiles on the world grid whose centres fall inside the circle (and pass keep(x, y)),
 * plus one tile turned to face each arc piece just inside it, 5 cm lower, to fill the ragged edge.
 */
function disc(add, cls, paint, cx, cy, segs, z, keep = () => true) {
  const apo = segs[0].apo;
  for (let x = Math.floor((cx - apo) / T) * T + T / 2; x < cx + apo; x += T)
    for (let y = Math.floor((cy - apo) / T) * T + T / 2; y < cy + apo; y += T)
      if (Math.hypot(x - cx, y - cy) <= apo - T * 0.75 && keep(x, y)) add(cls, { at: [x, y, z], paint });
  for (const g of segs) {
    const x = cx + (g.apo - T / 2) * Math.cos(g.phi), y = cy + (g.apo - T / 2) * Math.sin(g.phi);
    if (keep(x, y)) add(cls, { at: [x, y, z - 5], yaw: g.yaw, paint });
  }
}

/**
 * Add the building to a mall. m = what buildMall returned. Returns a small report.
 */
function buildArch(m, spec) {
  const { bp, floors, groups, X } = m; // X: this build's street layout (atrium width grows with lift columns)
  const rep = { pieces: 0 };
  const add = (cls, o) => { rep.pieces++; return bp.add(cls, o); };

  // street extent: everything mall.js placed, rounded out to whole tiles with a tile of margin
  const ys = bp.objects.map(o => o.transform.translation.y);
  const Y0 = Math.floor((Math.min(...ys) - T) / T) * T, Y1 = Math.ceil((Math.max(...ys) + T) / T) * T;
  const ycs = tiles(Y0, Y1);
  const top = floors[floors.length - 1];
  const roofZ = top.z + top.height;
  rep.street = { y0: Y0, y1: Y1, roofZ };

  // ---- floors, street deck, walls, strips, per floor ------------------------------------------------
  for (const f of floors) {
    const slabTop = f.z;           // machines of this floor stand on it
    const fz = slabTop - 50;       // 8x1 foundation centre (1 m thick, top at slabTop)
    for (const s of [-1, 1]) {
      const wall = f['wall' + s];
      // slab
      for (const xc of tiles(X.slabEdge, wall)) for (const yc of ycs)
        add('Build_Foundation_ConcretePolished_8x1_C', { at: [s * xc, yc, fz], paint: SLAB });
      // outer wall: white FICSIT bottom row, Full Frame Windows above. A plug-in belt on this floor and side
      // gets a conveyor-hole wall centred on it (pushed 10 cm out so it never fights the wall behind it).
      // belt plug-ins (raw groups) and pipe plug-ins (water, oil... from lib/fluids.js)
      const plugs = [...groups.filter(g => g.raw && g.floor === f && g.side === s && g.plugPoint),
        ...((m.report && m.report.fluidPlugs) || []).filter(p => p.floor === f && p.side === s)];
      const rows = Math.round(f.height / 400);
      for (const yc of ycs) for (let r = 0; r < rows; r++) {
        const z = slabTop + r * 400;
        const plug = r === 0 && plugs.find(g => Math.abs(g.plugPoint.y - yc) < 1);
        if (plug) { add('Build_Wall_Concrete_8x4_ConveyorHole_01_C', { at: [s * wall, yc, z], yaw: 0, paint: WHITE }); continue; }
        // glass bands: white concrete at the bottom and (on floors 3 rows or taller) the top row, so every
        // floor reads as a white band with a ribbon of glass between (like the reference pictures); it
        // also saves a third of the windows' steel beams and silica
        const solid = r === 0 || (rows >= 3 && r === rows - 1);
        add(solid ? SOLID_WALL : 'Build_Wall_Window_Thin_8x4_01_C', { at: [s * wall, yc, z], yaw: 0, paint: WHITE });
      }
      for (const g of plugs) {
        if (!ycs.some(yc => Math.abs(g.plugPoint.y - yc) < 1)) throw new Error(g.name + ' plug-in is off the wall grid');
        // plug-in sign beside the hole, facing outside
        sign(bp, { at: [s * (wall + 40), g.plugPoint.y + (g.plugPoint.y > Y0 + T ? -250 : 250), slabTop + 250], facing: [s, 0, 0],
          text: `${g.name.toUpperCase()} IN\r\n${Math.round(g.rate)}/min`, icon: ICON[g.item] ?? -1 });
        rep.pieces++;
      }
      // light strips: glowing cyan signs along the slab edge on the atrium side and outside
      // (inside every 4 m; outside every 8 m: each Display Sign costs 5 quartz, and from outside a
      // dashed line reads as a strip anyway)
      if (f.i > 0) for (let y = Y0 + 200, k = 0; y < Y1; y += STRIP, k++) {
        sign(bp, { at: [s * (X.slabEdge + 3), y, fz], facing: [-s, 0, 0], fg: CYAN, bg: CYAN });
        rep.pieces++;
        if (k % 2) continue;
        sign(bp, { at: [s * (wall + 28), y, fz], facing: [s, 0, 0], fg: CYAN, bg: CYAN });
        rep.pieces++;
      }
    }
    // the street: ground floor = polished concrete across the atrium; upper floors = 16 m glass walkway
    if (f.i === 0) { for (const xc of tiles(-X.slabEdge, X.slabEdge)) for (const yc of ycs) add('Build_Foundation_ConcretePolished_8x1_C', { at: [xc, yc, fz], paint: FLOOR }); }
    else for (const xc of [-400, 400]) for (const yc of ycs) add('Build_FoundationGlass_01_C', { at: [xc, yc, fz], paint: WHITE });
    // end walls (walls run along x here: yaw 90). Ground floor street stays open at the entrance (Y0).
    const span = Math.max(f['wall-1'], f['wall1']);
    // (the far end Y1 has no flat wall: it opens into the round apse, see below)
    for (const [yEnd, open] of [[Y0, true]]) for (const xc of tiles(-f['wall-1'], f['wall1'])) {
      for (let r = 0; r < Math.round(f.height / 400); r++) {
        // the entrance end opens into the rotunda: street level fully, the atrium void on every floor
        if (open && Math.abs(xc) < X.slabEdge && (f.i === 0 ? r < 2 : true)) continue;
        add(r === 0 && Math.abs(xc) >= X.slabEdge ? SOLID_WALL : 'Build_Wall_Window_Thin_8x4_01_C', { at: [xc, yEnd, f.z + r * 400], yaw: 90, paint: WHITE });
      }
    }
    rep['span' + f.i] = span;
  }

  // ---- overhang roofs: where a floor reaches further out than the one above it, glass covers the rest
  floors.forEach((f, i) => {
    const up = floors[i + 1];
    if (!up) return;
    for (const s of [-1, 1]) for (const xc of tiles(up['wall' + s], f['wall' + s])) for (const yc of ycs)
      add('Build_FoundationGlass_01_C', { at: [s * xc, yc, up.z - 50], paint: WHITE });
  });

  // ---- shop signs: over each shop box, facing the street ---------------------------------------------
  for (const g of groups) {
    if (!g.box || g.skip) continue;
    const s = g.side, f = g.floor;
    const rate = g.raw ? g.rate : g.toShop; // this instance's share of what the spec sends to the shop
    sign(bp, { at: [s * (X.slabEdge + 60), g.yc, f.z + 650], facing: [-s, 0, 0],
      text: g.name.toUpperCase() + (rate ? `\r\n${+rate.toFixed(1)}/min` : ''), icon: ICON[g.item] ?? -1 });
    rep.pieces++;
  }

  // ---- roof: glass over everything ---------------------------------------------------------------
  const wmax = Math.max(...floors.map(f => Math.max(f['wall-1'], f['wall1'])));
  for (const s of [-1, 1]) for (const xc of tiles(0, top['wall' + s])) for (const yc of ycs)
    add('Build_FoundationGlass_01_C', { at: [s * xc, yc, roofZ - 50], paint: WHITE });
  // roof edge strip
  for (let y = Y0 + 200; y < Y1; y += 2 * STRIP) for (const s of [-1, 1]) { sign(bp, { at: [s * (top['wall' + s] + 28), y, roofZ - 50], facing: [s, 0, 0], fg: CYAN, bg: CYAN }); rep.pieces++; }

  // ---- the far end: a rounded apse, one stepped half-round terrace per floor ----------------------
  // Each floor ends in a glass half-round as wide as the floor itself, so the rounded end steps in and
  // out with the floors (like the long side). Inside: a walk-out terrace on every floor, and the halo
  // tower rises through the middle of them.
  const apseR = f => Math.max(f['wall-1'], f['wall1']);
  const towerY = Y1 + Math.round(apseR(floors[0]) * 0.45 / T) * T, towerH = roofZ + 2400;
  const clearTower = (x, y) => Math.abs(x) > 600 || Math.abs(y - towerY) > 600;
  floors.forEach((f, i) => {
    const segs = arc(0, Y1, apseR(f), 0, Math.PI);
    const rows = Math.round(f.height / 400);
    for (const g of segs) for (let r = 0; r < rows; r++) {
      const solid = r === 0 || (rows >= 3 && r === rows - 1);
      add(solid ? SOLID_WALL : 'Build_Wall_Window_Thin_8x4_01_C', { at: [g.x, g.y, f.z + r * 400], yaw: g.yaw, paint: WHITE });
    }
    // terrace floor (ground floor dark like the street), cyan strip round the outside
    disc(add, f.i === 0 ? 'Build_Foundation_ConcretePolished_8x1_C' : 'Build_FoundationGlass_01_C', f.i === 0 ? FLOOR : WHITE,
      0, Y1, segs, f.z - 50, (x, y) => y > Y1 && clearTower(x, y));
    if (f.i > 0) for (const g of segs) { sign(bp, { at: [g.x + 28 * Math.cos(g.phi), g.y + 28 * Math.sin(g.phi), f.z - 50], facing: [Math.cos(g.phi), Math.sin(g.phi), 0], fg: CYAN, bg: CYAN }); rep.pieces++; }
    // where this floor reaches further than the one above, glass covers the step
    const up = floors[i + 1];
    const capR = up ? apseR(up) : 0;
    disc(add, 'Build_FoundationGlass_01_C', WHITE, 0, Y1, segs, (up ? up.z : roofZ) - 50,
      (x, y) => y > Y1 && clearTower(x, y) && (!up || Math.hypot(x, y - Y1) > capR - T / 2));
  });
  // the tower: an 8 m square white shaft up through the terraces, past the roof, with a glass slot every
  // fourth row (it used to be four concrete pillars, which in game read as a bare grey frame)
  shaft(add, 0, towerY, 0, towerH);
  // halo: a ring of cyan signs round the tower top, facing out
  const R = 1400, haloZ = towerH - 600;
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    sign(bp, { at: [R * c, towerY + R * sn, haloZ], facing: [c, sn, 0], fg: CYAN, bg: CYAN });
    rep.pieces++;
  }

  // ---- the entrance: a tall glass rotunda in front of the street ------------------------------------
  // A full circle as wide as the widest floor, standing in front of the entrance end and rising two
  // storeys past the roof. White bands at every floor line, glass between, a cyan ring at each band, a
  // dark round lobby floor, a glass dome-cap, and a white column in the middle with the mall's name.
  const rotR = wmax + T, rotC = Y0 - rotR + T, rotTop = roofZ + 1600;
  const rsegs = arc(0, rotC, rotR, 0, 2 * Math.PI).filter(g => g.y < Y0 - 50); // the bit inside the building is left out
  const bands = new Set(floors.map(f => f.z).concat([rotTop - 400]));
  for (const g of rsegs) for (let z = 0; z < rotTop; z += 400) {
    // the doorway: two storeys open where the ring crosses the street's line, facing away from the mall
    if (z < 800 && Math.abs(g.x) < 800 && g.y < rotC) continue;
    add(bands.has(z) ? SOLID_WALL : 'Build_Wall_Window_Thin_8x4_01_C', { at: [g.x, g.y, z], yaw: g.yaw, paint: WHITE });
  }
  for (const z of bands) if (z > 0) for (const g of rsegs) { sign(bp, { at: [g.x + 28 * Math.cos(g.phi), g.y + 28 * Math.sin(g.phi), z - 50], facing: [Math.cos(g.phi), Math.sin(g.phi), 0], fg: CYAN, bg: CYAN }); rep.pieces++; }
  const rsegsAll = arc(0, rotC, rotR, 0, 2 * Math.PI);
  disc(add, 'Build_Foundation_ConcretePolished_8x1_C', FLOOR, 0, rotC, rsegsAll, -50, (x, y) => y < Y0);
  disc(add, 'Build_FoundationGlass_01_C', WHITE, 0, rotC, rsegsAll, rotTop - 50, (x, y) => y < Y0);
  shaft(add, 0, rotC, 0, rotTop); // the white column in the middle of the rotunda
  for (const [fx, fy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    sign(bp, { at: [fx * 430, rotC + fy * 430, 1000], facing: [fx, fy, 0], text: (spec.name || 'ACE MALL').toUpperCase(), fg: CYAN });
    rep.pieces++;
  }
  rep.footprint = { shape: 'street with a round rotunda at the entrance end (-y) and a stepped half-round apse at the far end (+y)',
    rotunda: { cx: 0, cy: rotC, r: Math.round(rsegsAll[0].apo) }, street: { y0: Y0, y1: Y1, halfWidth: wmax },
    apse: { cx: 0, cy: Y1, r: apseR(floors[0]) }, tower: { x: 0, y: towerY, height: towerH } };

  // ---- power plug sign at the first power pole ----------------------------------------------------
  if (m.report.power) {
    const pole = bp.byName.get(m.report.power), t = pole.transform.translation;
    const s = Math.sign(t.x);
    sign(bp, { at: [t.x - s * 60, t.y, t.z + 1000], facing: [-s, 0, 0], text: 'POWER IN\r\nconnect here', icon: ICON.power });
    rep.pieces++;
  }
  return rep;
}

/**
 * A white 8 m square shaft (column) centred on (cx, cy) from z0 to z1: FICSIT walls facing out on all four
 * sides, a glass row every fourth row, so it reads as a solid white column with lit slots.
 */
function shaft(add, cx, cy, z0, z1) {
  for (let z = z0; z < z1; z += 400) for (const [nx, ny, yaw] of [[1, 0, 0], [-1, 0, 180], [0, 1, 90], [0, -1, 270]])
    add(((z - z0) / 400) % 4 === 3 ? 'Build_Wall_Window_Thin_8x4_01_C' : SOLID_WALL, { at: [cx + nx * 400, cy + ny * 400, z], yaw, paint: WHITE });
}

module.exports = { buildArch, sign, shaft, CYAN, WHITE, SOLID_WALL };
