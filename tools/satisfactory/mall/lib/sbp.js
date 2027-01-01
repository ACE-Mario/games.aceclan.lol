// sbp.js: makes Satisfactory blueprint objects and writes .sbp/.sbpcfg files.
//
// Every building is copied from a clean example object (data/templates.json, taken from the person's
// own blueprints and save) so it has exactly the properties the game wrote itself. We only change:
// the name, the position, the recipe/clock, colours, and what it is hooked up to.
//
// Units are Unreal's: centimetres, x forward, y right, z up. 800 cm = one foundation.
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('./geo');
const { Parser } = require('@etothepii/satisfactory-file-parser');

const DATA = path.join(__dirname, '..', 'data');
const TEMPLATES = JSON.parse(fs.readFileSync(path.join(DATA, 'templates.json')));
const CLASSPATHS = JSON.parse(fs.readFileSync(path.join(DATA, 'classpaths.json')));
const PORTS = JSON.parse(fs.readFileSync(path.join(DATA, 'ports.json')));

const LEVEL = 'Persistent_Level';
const PREFIX = 'Persistent_Level:PersistentLevel.';
// The game keeps Build_X and Recipe_X paths; a few recipes are not named like their building.
// Buildings whose build recipe is NOT simply Build_X -> Recipe_X (read from a real save). Watch out:
// the game calls the Smelter's recipe "SmelterBasicMk1" and the Foundry's "SmelterMk1".
const RECIPE_FOR = {
  Build_ConveyorAttachmentSplitter_C: 'Recipe_ConveyorAttachmentSplitter_C',
  Build_ConveyorAttachmentMerger_C: 'Recipe_ConveyorAttachmentMerger_C',
  Build_SmelterMk1_C: 'Recipe_SmelterBasicMk1_C',
  Build_FoundryMk1_C: 'Recipe_SmelterMk1_C',
  Build_PipelineSupport_C: 'Recipe_PipeSupport_C',
  Build_PipelineSupportWallHole_C: 'Recipe_PipeSupportWallHole_C',
  Build_PipelineSupportWall_C: 'Recipe_PipeSupportWall_C',
  Build_PipelinePumpMk2_C: 'Recipe_PipelinePumpMK2_C',
  Build_PowerPoleWall_Mk2_C: 'Recipe_PowerPoleWallMk2_C',
  Build_PowerPoleWall_Mk3_C: 'Recipe_PowerPoleWallMk3_C',
  Build_PowerPoleWallDouble_Mk2_C: 'Recipe_PowerPoleWallDoubleMk2_C',
  Build_SignPole_C: 'Recipe_SignPole_Medium_C',
};

/** Full asset path for a class like "Build_ConstructorMk1_C" or "Recipe_IronPlate_C". */
function classPath(cls) {
  const p = CLASSPATHS[cls];
  if (!p) throw new Error('unknown class ' + cls + ' (not in the game files)');
  return p;
}
const ref = (pathName, levelName = '') => ({ levelName, pathName });
const objRef = name => ref(name, LEVEL);

// ---- tiny property builders (same shapes the parser reads from real files) -------------------------
const P = {
  obj: (name, pathName, levelName = '') => ({ type: 'ObjectProperty', name, propertyTagType: { name: 'ObjectProperty', children: [] }, value: ref(pathName, levelName) }),
  float: (name, value) => ({ type: 'FloatProperty', name, propertyTagType: { name: 'FloatProperty', children: [] }, value }),
  int: (name, value) => ({ type: 'IntProperty', name, propertyTagType: { name: 'IntProperty', children: [] }, value }),
  color: (name, c, idx) => ({ type: 'StructProperty', name, propertyTagType: { name: 'StructProperty', children: [{ name: 'LinearColor', children: [{ name: '/Script/CoreUObject', children: [] }] }] }, ...(idx ? { index: idx } : {}), flags: 8, value: { r: c[0], g: c[1], b: c[2], a: c[3] ?? 1 } }),
  objArray: (name, refs) => ({ type: 'ArrayProperty', name, propertyTagType: { name: 'ArrayProperty', children: [{ name: 'ObjectProperty', children: [] }] }, values: refs }),
};
const FCD = { name: 'FactoryCustomizationData', children: [{ name: '/Script/FactoryGame', children: [] }] };

/**
 * The paint on a building. swatch = 'SwatchDesc_Concrete_C' etc, or colours for a custom swatch:
 * { primary:[r,g,b], secondary:[r,g,b], finish:'PaintFinishDesc_Chrome_C' }
 */
function customization(paint) {
  paint = paint || {};
  const props = {};
  const swatch = paint.primary ? 'SwatchDesc_Custom_C' : (paint.swatch || 'SwatchDesc_Slot0_C');
  props.SwatchDesc = P.obj('SwatchDesc', classPath(swatch));
  if (paint.primary || paint.finish) {
    const slot = {};
    if (paint.primary) slot.PrimaryColor = P.color('PrimaryColor', paint.primary);
    if (paint.primary) slot.SecondaryColor = P.color('SecondaryColor', paint.secondary || paint.primary);
    if (paint.finish) slot.PaintFinish = P.obj('PaintFinish', classPath(paint.finish));
    props.OverrideColorData = { type: 'StructProperty', name: 'OverrideColorData',
      propertyTagType: { name: 'StructProperty', children: [{ name: 'FactoryCustomizationColorSlot', children: [{ name: '/Script/FactoryGame', children: [] }] }] },
      value: { type: 'FactoryCustomizationColorSlot', properties: slot } };
  }
  return { type: 'StructProperty', name: 'mCustomizationData', propertyTagType: { name: 'StructProperty', children: [FCD] },
    value: { type: 'FactoryCustomizationData', properties: props } };
}

/** Pick a template; a class with no example is made from a sibling (belts Mk1..6 all look the same inside). */
function templateFor(cls) {
  if (TEMPLATES[cls]) return TEMPLATES[cls];
  const sib = [
    [/^Build_ConveyorBeltMk\d_C$/, 'Build_ConveyorBeltMk3_C'], [/^Build_ConveyorLiftMk\d_C$/, 'Build_ConveyorLiftMk3_C'],
    [/^Build_StandaloneWidgetSign_/, 'Build_StandaloneWidgetSign_Medium_C'], [/^Build_Pipeline/, 'Build_PipelineMK2_C'],
  ].find(([re]) => re.test(cls));
  if (sib && TEMPLATES[sib[1]]) return TEMPLATES[sib[1]];
  // Plain building pieces (foundations, walls, windows, roofs, railings...) only carry paint + recipe,
  // so any of them works as the pattern.
  return TEMPLATES.Build_Foundation_8x1_01_C;
}

function recipeForBuilding(cls) {
  if (RECIPE_FOR[cls]) return RECIPE_FOR[cls];
  return cls.replace(/^Build_/, 'Recipe_');
}

/** A blueprint being built: a list of objects plus helpers to hook them together. */
class Blueprint {
  constructor() {
    this.objects = [];       // main objects (SaveEntity)
    this.components = [];    // their component objects (SaveComponent)
    this.byName = new Map();  // instanceName -> object (main + components)
    this.nextId = 2147000000; // game-style numeric suffixes, counted down
    this.built = new Map();  // recipe class -> count, for the header's item costs
    this.recipes = new Set(); // machine recipes used (header's recipe list)
  }

  /**
   * Add a building. opts: { at:[x,y,z], yaw:deg, paint, recipe (building recipe override), props:{} }
   * Returns a handle { name, cls, obj, t (transform), port(name) }.
   */
  add(cls, opts = {}) {
    const tpl = templateFor(cls);
    const name = PREFIX + cls + '_' + (this.nextId--);
    const o = JSON.parse(JSON.stringify(tpl.object));
    const oldName = o.instanceName;
    o.typePath = classPath(cls);
    o.instanceName = name;
    const at = opts.at || [0, 0, 0];
    o.transform = { rotation: opts.rotation || G.yawQ(opts.yaw || 0), translation: { x: at[0], y: at[1], z: at[2] }, scale3d: { x: 1, y: 1, z: 1 } };
    o.properties = o.properties || {};
    // build recipe: asked for > the one the template was built with (right by definition) > guessed
    // (only when the template IS this class: a window cloned from the foundation pattern must not say
    // it was built as a foundation, which is what every borrowed-pattern piece said before Jan 1)
    const sameClass = tpl.object.typePath && tpl.object.typePath.split('.').pop() === cls;
    const tplRec = sameClass && tpl.object.properties && tpl.object.properties.mBuiltWithRecipe && tpl.object.properties.mBuiltWithRecipe.value.pathName;
    const rec = opts.recipe || (tplRec && !opts.templateRecipeWrong ? tplRec.split('.').pop() : recipeForBuilding(cls));
    o.properties.mBuiltWithRecipe = P.obj('mBuiltWithRecipe', classPath(rec));
    o.properties.mCustomizationData = customization(opts.paint);
    // components: rename them under the new parent, and point the parent's references at the new names
    const comps = (tpl.components || []).map(c => {
      const cc = JSON.parse(JSON.stringify(c));
      const short = cc.instanceName.slice(cc.instanceName.lastIndexOf('.') + 1);
      cc.instanceName = name + '.' + short;
      cc.parentEntityName = name;
      return cc;
    });
    o.components = comps.map(c => objRef(c.instanceName));
    // any property of the parent that points at one of its old components now points at the new one
    const txt = JSON.stringify(o.properties).split(oldName + '.').join(name + '.');
    o.properties = JSON.parse(txt);
    Object.assign(o.properties, opts.props || {});
    this.objects.push(o);
    this.byName.set(name, o);
    for (const c of comps) { this.components.push(c); this.byName.set(c.instanceName, c); }
    this.built.set(rec, (this.built.get(rec) || 0) + 1);
    return this.handle(o, cls);
  }

  handle(o, cls) {
    const bp = this;
    return {
      name: o.instanceName, cls, obj: o, t: o.transform,
      comp: short => bp.byName.get(o.instanceName + '.' + short),
      /** world position + travel direction of a measured port (data/ports.json) */
      port(short) {
        const pp = (PORTS[cls] || {})[short];
        if (!pp) throw new Error(cls + ' has no measured port ' + short);
        const p = G.toWorld(o.transform, { x: pp.p[0], y: pp.p[1], z: pp.p[2] });
        const d = pp.d ? G.rot(o.transform.rotation, { x: pp.d[0], y: pp.d[1], z: pp.d[2] }) : null;
        return { p, d, short, owner: o.instanceName, kind: pp.kind, io: pp.io };
      },
      ports: () => Object.keys(PORTS[cls] || {}),
    };
  }

  /** Hook two connection components to each other (belt/pipe). a, b = full component names. */
  link(a, b) {
    const ca = this.byName.get(a), cb = this.byName.get(b);
    if (!ca || !cb) throw new Error('cannot link ' + a + ' <-> ' + b);
    ca.properties.mConnectedComponent = P.obj('mConnectedComponent', b, LEVEL);
    cb.properties.mConnectedComponent = P.obj('mConnectedComponent', a, LEVEL);
  }

  /** Set a machine's recipe and clock (1 = 100 %). */
  setRecipe(h, recipe, clock = 1) {
    h.obj.properties.mCurrentRecipe = P.obj('mCurrentRecipe', classPath(recipe));
    h.obj.properties.mCurrentPotential = P.float('mCurrentPotential', clock);
    h.obj.properties.mPendingPotential = P.float('mPendingPotential', clock);
    this.recipes.add(recipe);
  }

  /** A power wire between two power connection components (full names), drawn between points a and b. */
  wire(compA, pa, compB, pb) {
    const w = this.add('Build_PowerLine_C', { at: [pa.x, pa.y, pa.z] });
    w.obj.specialProperties = { type: 'PowerLineSpecialProperties', source: objRef(compA), target: objRef(compB) };
    const loc = (v, i) => ({ type: 'StructProperty', name: 'Locations', propertyTagType: { name: 'StructProperty', children: [{ name: 'Vector', children: [{ name: '/Script/CoreUObject', children: [] }] }] }, ...(i ? { index: i } : {}), flags: i ? 9 : 8, value: v });
    const rel = (v, i) => ({ ...loc(v, i), name: 'CachedRelativeLocations' });
    const wi = w.obj.properties.mWireInstances;
    if (wi) {
      wi.values[0].properties.Locations = [loc({ ...pa }, 0), loc({ ...pb }, 1)];
      wi.values[0].properties.CachedRelativeLocations = [rel({ x: pb.x - pa.x, y: pb.y - pa.y, z: pb.z - pa.z }, 0), rel({ x: 0, y: 0, z: 0 }, 1)];
    }
    if (w.obj.properties.mCachedLength) w.obj.properties.mCachedLength.value = Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
    for (const c of [compA, compB]) {
      const co = this.byName.get(c);
      if (!co.properties.mWires) co.properties.mWires = P.objArray('mWires', []);
      co.properties.mWires.values.push(objRef(w.name));
    }
    return w;
  }

  /** Header numbers: what placing it costs, and which recipes it needs unlocked. */
  header(recipeData, dims) {
    // default: the game data from data/recipes.json (in = ingredients per building)
    if (!recipeData) recipeData = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'recipes.json'))).recipes;
    const cost = new Map();
    const recipeRefs = [];
    for (const [rec, n] of this.built) {
      const r = recipeData[rec];
      recipeRefs.push(rec);
      if (!r) continue;
      for (const ing of r.in || r.ingredients) cost.set(ing.item, (cost.get(ing.item) || 0) + ing.amount * n);
    }
    for (const r of this.recipes) recipeRefs.push(r);
    const itemPath = item => { try { return classPath(item); } catch { return null; } };
    // version block copied from a blueprint saved by the person's game (1.2, build 588266); the game
    // refuses files without it. data/header_template.json
    const tpl = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'header_template.json')));
    return {
      ...tpl,
      designerDimension: dims,
      recipeReferences: [...new Set(recipeRefs)].filter(r => CLASSPATHS[r]).map(r => ref(classPath(r))),
      itemCosts: [...cost].filter(([i]) => itemPath(i)).map(([i, n]) => [ref(itemPath(i)), Math.ceil(n)]),
    };
  }

  /** Write name.sbp + name.sbpcfg into dir. */
  write(dir, fileName, meta, recipeData) {
    const all = [...this.objects, ...this.components];
    const xs = this.objects.map(o => o.transform.translation);
    const span = k => Math.max(...xs.map(v => v[k])) - Math.min(...xs.map(v => v[k]));
    // designer size in foundations (8 m); the game draws the placement box from it
    // Designer size in foundations (8 m). It only matters when the blueprint is loaded back into a
    // designer; a mall is bigger than any designer, so it is capped at 16 (what the server's upload check
    // and the game's own files use at most). The real size goes in the return value.
    const real = { x: Math.ceil(span('x') / 800), y: Math.ceil(span('y') / 800), z: Math.ceil(span('z') / 800) };
    const dims = { x: Math.min(16, Math.max(4, real.x)), y: Math.min(16, Math.max(4, real.y)), z: Math.min(16, Math.max(4, real.z)) };
    const bp = {
      name: fileName,
      compressionInfo: { chunkHeaderVersion: 572662306, packageFileTag: 2653586369, maxUncompressedChunkContentSize: 131072, compressionAlgorithm: 3 },
      header: this.header(recipeData, dims),
      config: { configVersion: 6, lastEditedBy: { serviceProvider: 6, playerInfoTableIndex: 0 }, description: meta.description || '', color: meta.color || { r: 0.05, g: 1, b: 0.95, a: 1 }, iconID: meta.iconID || 782,
        referencedIconLibrary: '/Game/FactoryGame/-Shared/Blueprint/IconLibrary', iconLibraryType: 'IconLibrary' },
      objects: all,
    };
    const parts = [];
    const r = Parser.WriteBlueprintFiles(bp, h => parts.push(Buffer.from(h)), c => parts.push(Buffer.from(c)));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, fileName + '.sbp'), Buffer.concat(parts));
    fs.writeFileSync(path.join(dir, fileName + '.sbpcfg'), Buffer.from(r.configFileBinary));
    return { objects: all.length, buildings: this.objects.length, dims, real };
  }
}

module.exports = { Blueprint, classPath, PORTS, P, customization };
