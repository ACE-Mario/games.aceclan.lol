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
//   * Outer walls: white concrete at the bottom of each floor, then Full Frame Windows to the ceiling.
//     A raw-input plug-in gets a conveyor-hole wall where its belt pokes out.
//   * End walls: Full Frame Windows across both ends, open at street level at the entrance end.
//   * Light strips: signs with a glowing cyan face, side by side along each slab edge (atrium side and
//     outside), so every floor has a cyan line.
//   * Signs: a name + rate sign over every shop, a plug-in sign at every raw input, one at the power plug.
//   * Roof: glass foundations over the top floor and atrium.
//   * Tower: concrete pillars rising past the roof at the far end with a ring of cyan signs (the halo).
'use strict';

// paint (linear colour, like the game's colour picker stores it)
const WHITE = { primary: [0.86, 0.88, 0.9], secondary: [0.0464, 1, 0.952] };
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
        add('Build_Foundation_ConcretePolished_8x1_C', { at: [s * xc, yc, fz], paint: WHITE });
      // outer wall: concrete bottom row, Full Frame Windows above. A plug-in belt on this floor and side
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
        add(solid ? 'Build_Wall_Concrete_8x4_C' : 'Build_Wall_Window_Thin_8x4_01_C', { at: [s * wall, yc, z], yaw: 0, paint: WHITE });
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
    if (f.i === 0) { for (const xc of tiles(-X.slabEdge, X.slabEdge)) for (const yc of ycs) add('Build_Foundation_ConcretePolished_8x1_C', { at: [xc, yc, fz], paint: { primary: [0.12, 0.13, 0.15] } }); }
    else for (const xc of [-400, 400]) for (const yc of ycs) add('Build_FoundationGlass_01_C', { at: [xc, yc, fz], paint: WHITE });
    // end walls (walls run along x here: yaw 90). Ground floor street stays open at the entrance (Y0).
    const span = Math.max(f['wall-1'], f['wall1']);
    for (const [yEnd, open] of [[Y0, true], [Y1, false]]) for (const xc of tiles(-f['wall-1'], f['wall1'])) {
      for (let r = 0; r < Math.round(f.height / 400); r++) {
        if (open && f.i === 0 && Math.abs(xc) < X.slabEdge && r < 2) continue;
        add(r === 0 && Math.abs(xc) >= X.slabEdge ? 'Build_Wall_Concrete_8x4_C' : 'Build_Wall_Window_Thin_8x4_01_C', { at: [xc, yEnd, f.z + r * 400], yaw: 90, paint: WHITE });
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

  // ---- tower with a halo ring, at the far end of the street ----------------------------------------
  const towerY = Y1 + 1600, towerH = roofZ + 2400;
  for (let z = 0; z < towerH; z += 400) for (const [dx, dy] of [[-200, -200], [200, -200], [-200, 200], [200, 200]])
    add('Build_PillarMiddle_Concrete_C', { at: [dx, towerY + dy, z], paint: WHITE });
  // halo: 24 cyan signs in a ring around the tower top, facing out
  const R = 1400, haloZ = towerH - 600;
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    sign(bp, { at: [R * c, towerY + R * sn, haloZ], facing: [c, sn, 0], fg: CYAN, bg: CYAN });
    rep.pieces++;
  }
  // a glass bridge from the roof to the tower base ring so you can walk out to it
  for (let y = Y1 + T / 2; y < towerY - 200; y += T) add('Build_FoundationGlass_01_C', { at: [0, y, roofZ - 50], paint: WHITE });

  // ---- power plug sign at the first power pole ----------------------------------------------------
  if (m.report.power) {
    const pole = bp.byName.get(m.report.power), t = pole.transform.translation;
    const s = Math.sign(t.x);
    sign(bp, { at: [t.x - s * 60, t.y, t.z + 1000], facing: [-s, 0, 0], text: 'POWER IN\r\nconnect here', icon: ICON.power });
    rep.pieces++;
  }
  return rep;
}

module.exports = { buildArch, sign, CYAN, WHITE };
