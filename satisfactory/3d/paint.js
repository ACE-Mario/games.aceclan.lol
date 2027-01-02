// Paint for the 3D views: turns a part's paint (what satisfactory/blueprints/analyze.js reads from mCustomizationData:
// { sw, p, s, fin, pat, mat, skin }) into the colours and finish the game would draw it with.
//
// How the game does it (checked against the game's own swatch files and saved blueprints):
// - "Slot0".."Slot17" point at the WORLD's colour slots (saved in the world's BP_BuildableSubsystem, mColorSlots_Data),
//   so the same blueprint looks different in two worlds. Without a save we use the game's default slots below.
// - "Custom" carries its own colours in the part (p = primary, s = secondary, linear RGB 0..1).
// - "Concrete" is the Concrete Structure swatch: white paint, so concrete parts look like bare concrete.
// - Premade finishes (PaintFinishDesc_Chrome, _Caterium, _Copper, _CarbonSteel ...) are metals with a fixed colour.

// The game's colour slots by ID (the index into a world's mColorSlots_Data), with their defaults for a new world
// (sRGB hex [primary, secondary]). IDs from the game's own swatch/finish files (each desc's "ID"):
// SwatchDesc_Slot0..17 = 0..17, Concrete = 18, finishes Carbon Steel 19, Caterium 20, Chrome 21, Copper 22,
// Unpainted 23, SwatchDesc_Slot18..20 = 24..26, Project Assembly = 27, Custom = 255 (colours stored in the part).
// Default colours: the in-game Customizer's defaults (satisfactory.wiki.gg/wiki/Customizer).
export const DEFAULT_SLOTS = [
  ["#fa9549", "#5f668c"],                                                            // 0  FICSIT Factory
  ["#6ca8d4", "#9d8962"], ["#e87d4d", "#9698a6"], ["#636577", "#86a294"], ["#e0e3e9", "#5f668c"], ["#bbde92", "#5f668c"],
  ["#ffa0e7", "#5f668c"], ["#b3f1ed", "#5d658b"], ["#ba9b5a", "#9b9f9f"], ["#fbedd8", "#5d658b"], ["#c99bfd", "#5d658b"],
  ["#7cd2b9", "#5d658b"], ["#f7ed9a", "#5d658b"], ["#96978d", "#5d658b"], ["#b758ad", "#5d658b"], ["#828282", "#e5e7f1"],   // 1-15 regular
  ["#5d5d5d", "#fa9549"],                                                            // 16 FICSIT Foundation
  ["#fa9549", "#5f668c"],                                                            // 17 Pipeline
  ["#ffffff", "#fa9549"],                                                            // 18 Concrete Structure
  ["#6c6c6c", "#6c6c6c", "CarbonSteel"], ["#f9e4a4", "#f9e4a4", "Caterium"], ["#bbc9d5", "#bbc9d5", "Chrome"],   // 19-21 finishes
  ["#fea593", "#fea593", "Copper"], ["#c1bebb", "#c1bebb", "Unpainted"],                                       // 22-23
  ["#828282", "#5d658b"], ["#828282", "#5d658b"], ["#828282", "#5d658b"],           // 24-26 regular 16-18 (defaults unknown)
  ["#fa9549", "#5f668c"],                                                            // 27 Project Assembly
];
// swatch / finish name (analyze.js "sw") -> slot ID
const SLOT_ID = { Concrete: 18, CarbonSteel: 19, Caterium: 20, Chrome: 21, Copper: 22, Unpainted: 23, Slot18: 24, Slot19: 25, Slot20: 26, ProjectAssembly: 27, FoundationOverride: 16 };
export const slotId = (sw) => (sw in SLOT_ID ? SLOT_ID[sw] : /^Slot(\d+)$/.test(sw || "") ? +sw.slice(4) : null);

// Finishes: roughness/metal from the game's PaintFinishDesc files (Matte's 4.0 is the game's own "extra rough").
const FINISHES = {
  CarbonSteel: { metal: 1, rough: 0.35 }, Caterium: { metal: 1, rough: 0.33 }, Chrome: { metal: 1, rough: 0.2 },
  Copper: { metal: 1, rough: 0.5 }, Unpainted: { metal: 1, rough: 0.55 }, Shiny: { metal: 0.3, rough: 0.4 }, Matte: { metal: 0, rough: 0.95 },
};

// linear 0..1 -> sRGB hex (the file stores linear colours, like the game's colour picker does internally)
export function linToHex(c) {
  const f = (v) => { v = Math.max(0, Math.min(1, +v || 0)); v = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return Math.round(v * 255).toString(16).padStart(2, "0"); };
  return "#" + f(c[0]) + f(c[1]) + f(c[2]);
}

// Reads a world's colour slots from a save parsed by satisfactory-file-parser (optional: the Organiser has the save).
// Returns [[primaryHex, secondaryHex, finish], ...] or null.
export function slotsFromSave(objects) {
  const sub = (objects || []).find((o) => /BP_BuildableSubsystem/.test(o.typePath || ""));
  const arr = sub && sub.properties && sub.properties.mColorSlots_Data && sub.properties.mColorSlots_Data.values;
  if (!Array.isArray(arr)) return null;
  return arr.map((v, i) => {
    const P = (v && v.properties) || {}, col = (k) => P[k] && P[k].value;
    const p = col("PrimaryColor"), s = col("SecondaryColor"), fin = P.PaintFinish && P.PaintFinish.value && P.PaintFinish.value.pathName;
    const d = DEFAULT_SLOTS[i] || DEFAULT_SLOTS[0];     // index = slot ID (see DEFAULT_SLOTS)
    return [p ? linToHex([p.r, p.g, p.b]) : d[0], s ? linToHex([s.r, s.g, s.b]) : d[1], fin ? (/_([A-Za-z]+)_C$/.exec(fin) || [])[1] || null : null];
  });
}

// One part's look: { p, s (sRGB hex), metal, rough, finish }. The game MULTIPLIES a part's own material by the paint:
// concrete, asphalt and glass keep their texture and only take a tint, which is why white paint on a concrete wall
// still looks like (slightly lighter) concrete, not white. The renderer does the same multiply.
// No paint in the file = the class's default swatch (foundations/walls 16 or 18, pipes 17, everything else 0).
export function lookOf(paint, cls, slots) {
  const pick = (id) => (slots && slots[id]) || DEFAULT_SLOTS[id] || DEFAULT_SLOTS[0];
  const sw = paint && paint.sw;
  let p, s, fin = paint && paint.fin, def = false;
  if (!sw) { def = true; const sl = pick(defaultSlot(cls)); p = sl[0]; s = sl[1]; fin = sl[2] || null; }
  else if (sw === "Custom") { p = paint.p ? linToHex(paint.p) : "#000000"; s = paint.s ? linToHex(paint.s) : "#000000"; }
  else { const id = slotId(sw), sl = pick(id == null ? 0 : id); p = sl[0]; s = sl[1]; fin = fin || sl[2] || (FINISHES[sw] ? sw : null); }
  const f = (fin && FINISHES[fin]) || null;
  return { p, s, metal: f ? f.metal : null, rough: f ? f.rough : null, finish: fin || null, default: def || undefined };
}

// The swatch a part gets when nobody painted it (the game's per-class defaults).
export function defaultSlot(cls = "") {
  if (/Pipeline|Pipe(?!.*Hyper)/i.test(cls)) return 17;
  if (/Concrete|Asphalt|Polished/i.test(cls)) return 18;
  if (/Foundation|Wall|Ramp|Roof|Pillar|Beam|Stair|Walkway|Catwalk|Quarter|Corner|Frame|Window/i.test(cls)) return 16;
  return 0;
}
