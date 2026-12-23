// Reads a parsed Satisfactory blueprint (from shared/vendor/satisfactory-file-parser.min.js) into what the
// Blueprints page shows: cost, machines, items per minute in/out, power, and shapes for the 3D preview.
// Pure function, no DOM: also run by tools/satisfactory/test_blueprints.js in Node.
(function (root) {
  "use strict";

  // Class name from an Unreal path: ".../Build_ConstructorMk1.Build_ConstructorMk1_C" -> "ConstructorMk1"
  const cls = (path, prefix) => {
    const m = /\.([A-Za-z0-9_]+?)(?:_C)?$/.exec(path || "") || /([A-Za-z0-9_]+?)(?:_C)?$/.exec(path || "");
    let c = m ? m[1] : "";
    if (prefix && c.startsWith(prefix)) c = c.slice(prefix.length);
    return c;
  };
  const prop = (o, k) => o && o.properties && o.properties[k];
  const val = (o, k) => { const p = prop(o, k); return p ? p.value : undefined; };

  // Belt speeds (items/min) and pipe flow (m3/min) by mark.
  const BELT = { ConveyorBeltMk1: 60, ConveyorBeltMk2: 120, ConveyorBeltMk3: 270, ConveyorBeltMk4: 480, ConveyorBeltMk5: 780, ConveyorBeltMk6: 1200 };
  const LIFT = { ConveyorLiftMk1: 60, ConveyorLiftMk2: 120, ConveyorLiftMk3: 270, ConveyorLiftMk4: 480, ConveyorLiftMk5: 780, ConveyorLiftMk6: 1200 };

  // Rough sizes in metres [x, y, z] and where the pivot is ("c" = centre, else base). Unknown buildings get a 4 m block.
  const SIZE = {
    ConstructorMk1: [10, 8, 8], AssemblerMk1: [10, 15, 11], ManufacturerMk1: [18, 20, 12], SmelterMk1: [6, 9, 9],
    FoundryMk1: [10, 9, 9], OilRefinery: [10, 20, 31], Blender: [18, 16, 15], Packager: [8, 8, 12],
    HadronCollider: [24, 38, 32], Converter: [16, 16, 17], QuantumEncoder: [22, 48, 20],
    MinerMk1: [6, 14, 18], MinerMk2: [6, 14, 18], MinerMk3: [6, 14, 18], WaterPump: [20, 20, 25], OilPump: [8, 14, 20],
    FrackingSmasher: [20, 20, 23], FrackingExtractor: [4, 4, 5],
    StorageContainerMk1: [5, 10, 4], StorageContainerMk2: [5, 10, 8], StorageIntegrated: [5, 10, 4],
    PipeStorageTank: [4, 4, 8], IndustrialTank: [10, 10, 12], CentralStorage: [8, 8, 8],
    ConveyorAttachmentSplitter: [4, 4, 2], ConveyorAttachmentMerger: [4, 4, 2], ConveyorAttachmentSplitterSmart: [4, 4, 2],
    ConveyorAttachmentSplitterProgrammable: [4, 4, 2], ConveyorAttachmentMergerPriority: [4, 4, 2],
    PipelineJunction_Cross: [2, 2, 2], PipelinePump: [2, 2, 2], PipelinePumpMk2: [2, 2, 2.5], Valve: [2, 2, 2],
    PowerPoleMk1: [0.6, 0.6, 8], PowerPoleMk2: [0.6, 0.6, 8], PowerPoleMk3: [0.6, 0.6, 8], PowerStorageMk1: [6, 6, 10],
    ConveyorPole: [1.2, 1.2, 1.2], ConveyorPoleStackable: [1.2, 1.2, 2], ConveyorCeilingAttachment: [1.2, 1.2, 1.2], ConveyorPoleWall: [1.2, 1.2, 1.2],
    PipelineSupport: [1.2, 1.2, 1.2], PipeSupportStackable: [1.2, 1.2, 2], PipelineSupportWall: [1.2, 1.2, 1.2], PipeHyperSupport: [2, 1, 1.5],
    PowerSwitch: [2, 2, 3], PriorityPowerSwitch: [2, 2, 3],
    GeneratorBiomass: [8, 8, 7], GeneratorBiomass_Automated: [8, 8, 7], GeneratorCoal: [10, 26, 36], GeneratorFuel: [20, 20, 27],
    GeneratorNuclear: [36, 43, 49], GeneratorGeoThermal: [20, 20, 30],
    ResourceSink: [16, 13, 24], ResourceSinkShop: [4, 4, 4], Workbench: [6, 4, 3], SpaceElevator: [54, 54, 100],
    DroneStation: [24, 24, 22], TradingPost: [16, 16, 8], Mam: [6, 4, 3], StorageBlueprint: [4, 4, 4],
  };

  const KIND = (c) =>
    /^(ConstructorMk1|AssemblerMk1|ManufacturerMk1|SmelterMk1|FoundryMk1|OilRefinery|Blender|Packager|HadronCollider|Converter|QuantumEncoder)$/.test(c) ? "machine"
    : /^(Miner|WaterPump|OilPump|Fracking)/.test(c) ? "extractor"
    : /^Generator|PowerStorage/.test(c) ? "power"
    : /^PowerPole|PowerSwitch|PowerLine|Wire/.test(c) ? "pole"
    : /Storage|Tank|CentralStorage/.test(c) ? "storage"
    : /^ConveyorAttachment|Pipeline|Valve/.test(c) ? "logistics"
    : /Foundation|Ramp|Wall|Floor|Roof|Pillar|Beam|Stair|Walkway|Catwalk|Ladder|Fence|Railing|Frame|Window|Door|Gate|Quarter|Corner|Barrier|Sign|Light/i.test(c) ? "structure"
    : "other";

  function size(c) {
    if (SIZE[c]) return { s: SIZE[c], centre: false };
    let m;
    if (/Foundation/.test(c) && (m = /_(\d+)x(\d+)/.exec(c))) return { s: [+m[1], +m[1], +m[2]], centre: true };
    if (/Ramp/.test(c) && (m = /_(\d+)x(\d+)/.exec(c))) return { s: [+m[1], +m[1], +m[2]], centre: true, ramp: true };
    if (/Wall|Window|Gate|Door/.test(c) && (m = /_(\d+)x(\d+)/.exec(c))) return { s: [0.5, +m[1], +m[2]], centre: false };
    if (/Pillar/.test(c)) return { s: [1, 1, 4], centre: false };
    if (/Beam/.test(c)) return { s: [0.5, 0.5, 4], centre: true };
    if (/Walkway|Catwalk/.test(c)) return { s: [4, 4, 0.3], centre: false };
    if (/Stair/.test(c)) return { s: [4, 4, 4], centre: false, ramp: true };
    return { s: [4, 4, 4], centre: false };
  }

  // Yaw (degrees) from an Unreal quaternion.
  const yawOf = (q) => (q ? Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) * 180 / Math.PI : 0);
  // Rotate a local Unreal point by a quaternion and add the actor position.
  function place(q, t, p) {
    q = q || { x: 0, y: 0, z: 0, w: 1 };
    const { x, y, z, w } = q;
    const ix = w * p.x + y * p.z - z * p.y, iy = w * p.y + z * p.x - x * p.z, iz = w * p.z + x * p.y - y * p.x, iw = -x * p.x - y * p.y - z * p.z;
    return [t.x + ix * w + iw * -x + iy * -z - iz * -y, t.y + iy * w + iw * -y + iz * -x - ix * -z, t.z + iz * w + iw * -z + ix * -y - iy * -x];
  }

  function analyze(bp, game) {
    game = game || { items: {}, recipes: {}, buildings: {} };
    const itemName = (c) => (game.items[c] ? game.items[c][0] : c.replace(/_/g, " "));
    const bName = (c) => (game.buildings[c] ? game.buildings[c][0] : c.replace(/_/g, " "));
    const cfg = bp.config || {}, hd = bp.header || {};
    const dim = hd.designerDimension || { x: 4, y: 4, z: 4 };
    const mk = dim.x >= 6 ? 3 : dim.x >= 5 ? 2 : 1;
    const by = [];
    (cfg.lastEditedByLegacy || []).forEach((a) => a && a.displayName && by.push(a.displayName));

    const cost = (hd.itemCosts || []).map(([ref, n]) => { const c = cls(ref && ref.pathName, "Desc_"); return { cls: c, name: itemName(c), count: n }; })
      .sort((a, b) => b.count - a.count);

    const count = new Map();        // building class -> how many
    const blocks = [], belts = [], pipes = [], machines = [];
    const flow = new Map();         // item class -> { made, used } per minute
    const f = (c) => { if (!flow.has(c)) flow.set(c, { made: 0, used: 0 }); return flow.get(c); };
    let power = 0, gen = 0;

    (bp.objects || []).forEach((o) => {
      if (o.type && o.type !== "SaveEntity") return;           // components (inventories, connectors) aren't buildings
      const c = cls(o.typePath, "Build_");
      if (!c || !o.transform) return;
      count.set(c, (count.get(c) || 0) + 1);
      const t = o.transform.translation || { x: 0, y: 0, z: 0 }, q = o.transform.rotation;
      const spline = prop(o, "mSplineData");
      if (spline && Array.isArray(spline.values)) {
        // location + arrive/leave tangents (turned with the part), so curves come out as built
        const O = { x: 0, y: 0, z: 0 };
        const pts = spline.values.map((v) => {
          const P = v.properties || {}, L = P.Location && P.Location.value;
          if (!L) return null;
          const A = P.ArriveTangent && P.ArriveTangent.value, Lv = P.LeaveTangent && P.LeaveTangent.value;
          return A && Lv ? [...place(q, t, L), ...place(q, O, A), ...place(q, O, Lv)] : place(q, t, L);
        }).filter(Boolean);
        if (pts.length > 1) (/Pipe/.test(c) ? pipes : belts).push({ cls: c, mk: +(/Mk(\d)/.exec(c) || [0, 1])[1], rate: BELT[c] || 0, pts });
        return;
      }
      if (LIFT[c]) {
        const top = val(o, "mTopTransform"), tt = top && (top.properties ? top.properties.Translation && top.properties.Translation.value : top.translation);
        belts.push({ cls: c, mk: +(/Mk(\d)/.exec(c) || [0, 1])[1], rate: LIFT[c], pts: [[t.x, t.y, t.z], tt ? place(q, t, tt) : [t.x, t.y, t.z + 400]] });
        return;
      }
      if (/^PowerLine|^Wire/.test(c)) return;
      const kind = KIND(c), sz = size(c);
      blocks.push({ cls: c, kind, x: t.x, y: t.y, z: t.z, yaw: yawOf(q), s: sz.s, centre: sz.centre, ramp: !!sz.ramp });

      const b = game.buildings[c];
      const rp = val(o, "mCurrentRecipe");
      const recipeCls = rp && rp.pathName ? cls(rp.pathName, "Recipe_") : "";
      const r = recipeCls && game.recipes[recipeCls];
      let clock = val(o, "mCurrentPotential");
      if (clock == null) clock = val(o, "mPendingPotential");
      if (clock == null || !(clock > 0)) clock = 1;
      const boost = 1 + (+val(o, "mCurrentProductionBoost") || 0);
      if (b && b.length > 1) {
        if (b[1] < 0) gen += -b[1] * clock;
        else if (kind === "machine" || kind === "extractor") power += b[1] * Math.pow(clock, b[2] || 1.321929) * (boost > 1 ? boost * boost : 1);
      }
      if (r) {
        const perCycle = (60 / r.t) * clock;
        r.i.forEach(([it, n]) => (f(it).used += n * perCycle));
        r.p.forEach(([it, n]) => (f(it).made += n * perCycle * boost));
        machines.push({ cls: c, name: bName(c), recipe: r.n, recipeCls, clock, boost, x: t.x, y: t.y, z: t.z,
          ins: r.i.map(([it, n]) => ({ item: itemName(it), perMin: n * perCycle })),
          outs: r.p.map(([it, n]) => ({ item: itemName(it), perMin: n * perCycle * boost })) });
      } else if (kind === "machine") {
        machines.push({ cls: c, name: bName(c), recipe: null, clock, boost, x: t.x, y: t.y, z: t.z, ins: [], outs: [] });
      }
    });

    const io = [...flow.entries()].map(([c, v]) => ({ cls: c, name: itemName(c), liquid: !!(game.items[c] && game.items[c][1]), made: v.made, used: v.used, net: v.made - v.used }));
    const EPS = 1e-6;
    const ins = io.filter((x) => x.net < -EPS).sort((a, b) => a.net - b.net);
    const outs = io.filter((x) => x.net > EPS).sort((a, b) => b.net - a.net);
    const inside = io.filter((x) => Math.abs(x.net) <= EPS && x.made > 0);

    const buildings = [...count.entries()].map(([c, n]) => ({ cls: c, name: bName(c), kind: KIND(c), count: n }))
      .sort((a, b) => (a.kind === "machine" ? 0 : 1) - (b.kind === "machine" ? 0 : 1) || b.count - a.count);

    // Bounds in metres for the preview camera.
    const xs = [], ys = [], zs = [];
    blocks.forEach((b) => { xs.push(b.x); ys.push(b.y); zs.push(b.z); });
    belts.concat(pipes).forEach((l) => l.pts.forEach((p) => { xs.push(p[0]); ys.push(p[1]); zs.push(p[2]); }));
    const bounds = xs.length ? { min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)], max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)] } : null;

    return {
      name: bp.name, description: cfg.description || "", iconID: cfg.iconID, color: cfg.color || null, by,
      designer: { mk, x: dim.x, y: dim.y, z: dim.z, metres: dim.x * 8 },
      gameBuild: hd.buildVersion, cost, buildings, machines, ins, outs, inside,
      power: Math.round(power * 10) / 10, generates: Math.round(gen * 10) / 10,
      belts, pipes, blocks, bounds,
      objectCount: (bp.objects || []).length,
    };
  }

  // The 3D factory view's blueprint ghost shape (satisfactory/3d/README.md): cm relative to the blueprint origin,
  // base-centre positions, w/l/h along the actor's own X/Y/Z in cm.
  function toGhost(a) {
    return {
      name: a.name,
      buildings: a.blocks.map((b) => ({ cls: "Build_" + b.cls + "_C", x: b.x, y: b.y, z: b.centre ? b.z - b.s[2] * 50 : b.z, yaw: b.yaw,
        w: b.s[0] * 100, l: b.s[1] * 100, h: b.s[2] * 100 })),
      belts: a.belts.filter((l) => !/Lift/.test(l.cls)).map((l) => ({ tier: l.mk, pts: l.pts })),
      lifts: a.belts.filter((l) => /Lift/.test(l.cls)).map((l) => ({ tier: l.mk, x: l.pts[0][0], y: l.pts[0][1], z: l.pts[0][2], h: l.pts[1][2] - l.pts[0][2], yaw: 0 })),
      pipes: a.pipes.map((l) => ({ mk: l.mk, pts: l.pts })),
    };
  }

  const api = { analyze, toGhost, cls, size, KIND };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AceBlueprint = api;
})(typeof window !== "undefined" ? window : globalThis);
