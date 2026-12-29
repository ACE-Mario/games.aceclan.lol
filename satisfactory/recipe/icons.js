// ACE icons for the factory planner: one small picture per item and per building.
//
// Three sources, picked once when the page starts:
//   * real game icons from an icons/ folder next to this script: only on the owner's own PC copy, where they are read
//     from their own game install (Coffee Stain's art, so that folder is never committed or put online)
//   * otherwise the real icons straight from the Satisfactory wiki (satisfactory.wiki.gg); we link to them, we never
//     store or serve them ourselves (the owner's choice, Dec 29)
//   * and if a picture can't be loaded at all, our own drawn icons: a shape for what the thing is (ingot, plate, rod, wire, fluid drop, ...) painted
//     in the colour of what it is made of (iron, copper, caterium, ...). These are original drawings, made here.
//
//   await AceIcons.init(baseUrl, data)   checks for the icons/ folder (one small request)
//   AceIcons.item(id)                    HTML for an item icon (an <img> or an inline <svg>)
//   AceIcons.building(key)               HTML for a building icon (keys as in data.json "buildings", plus Miner, Sink,
//                                        Splitter, Merger, Input)
//   AceIcons.itemSvg(id)                 the drawn icon as an <svg> string (always ours)
//
// A real icon that fails to load (missing from the folder) swaps itself for the drawn one.
(function (root) {
  "use strict";
  let base = "", real = false, data = null;
  // the wiki's file for an item is usually its in-game name with spaces as underscores; the few that differ go here
  const WIKI = "https://satisfactory.wiki.gg/wiki/Special:FilePath/";
  // (checked against the wiki on Dec 29; null = the wiki has no real picture, so ours is used)
  const WIKI_ITEM = { IronScrew: "Screws.png", SAMFluctuator: null, Power: null };
  const WIKI_BUILD = { SmelterMk1: "Smelter", FoundryMk1: "Foundry", ConstructorMk1: "Constructor", AssemblerMk1: "Assembler",
    ManufacturerMk1: "Manufacturer", OilRefinery: "Refinery", Blender: "Blender", Packager: "Packager", HadronCollider: "Particle Accelerator",
    Converter: null, QuantumEncoder: "Quantum_Encoder_In-game.png", Miner: "Miner Mk.1", WaterPump: "Water Extractor", OilPump: "Oil Extractor",
    Sink: "AWESOME Sink", Splitter: "Conveyor Splitter", Merger: "Conveyor Merger", Prio: "Priority_Merger.png",
    GeneratorNuclear: "Nuclear Power Plant", GeneratorCoal: "Coal-Powered Generator",
    GeneratorFuel: "Fuel-Powered Generator", GeneratorBiomass_Automated: "Biomass Burner" };
  const wikiUrl = (name) => WIKI + encodeURIComponent(String(name).replace(/ /g, "_")) + (/\.png$/i.test(name) ? "" : ".png");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------------- what an item is made of -> its colour ----------------
  // first match wins, so the more specific words come first
  const MATERIALS = [
    [/uranium|plutonium|ficsonium|non-fissile/i, "#7be05a"],
    [/sam|ficsite|dark matter|time crystal|photonic|singularity|quantum|superposition|neural|alien/i, "#b06cff"],
    [/caterium|quickwire|ai limiter|high-speed/i, "#e8b642"],
    [/copper|wire|cable/i, "#e07b45"],
    [/alumin|alclad|bauxite|heat sink/i, "#c9d3dd"],
    [/quartz|silica|crystal oscillator/i, "#f08bc3"],
    [/steel|encased industrial|coke/i, "#7d8796"],
    [/plastic|polymer|circuit|computer/i, "#4aa8ff"],
    [/rubber|heavy oil|residue/i, "#3c3c46"],
    [/coal|compacted|black powder|smokeless|petroleum/i, "#4d4d55"],
    [/sulfur|sulfuric/i, "#e6e25a"],
    [/limestone|concrete|cement|stone/i, "#cfc6b4"],
    [/water/i, "#3fa7ff"],
    [/nitrogen|nitric|gas/i, "#9fd8ff"],
    [/fuel|turbo|rocket|oil/i, "#f26b3a"],
    [/biomass|leaves|wood|mycelia|bio|fabric|paleberry|nut|agaric/i, "#6dbd5a"],
    [/iron|screw|rotor|rod|modular|frame|plate|beam|pipe|rebar/i, "#9fb4c8"],
  ];
  // what shape it is -> which drawing
  const SHAPES = [
    [/ore$|^limestone$|^coal$|^raw quartz$|^sulfur$|^bauxite$|^uranium$|^sam$/i, "rock"],
    [/packaged|canister|fluid tank/i, "can"],
    [/ingot/i, "ingot"],
    [/fuel rod|cell$|battery|control rod/i, "cell"],
    [/plate|sheet|trigon|heat sink/i, "plate"],
    [/rod|pipe|beam|rebar/i, "rod"],
    [/wire|cable/i, "coil"],
    [/screw/i, "screw"],
    [/frame|framework/i, "frame"],
    [/rotor|stator|motor|fan|cooling/i, "gear"],
    [/circuit|computer|limiter|processor|oscillator|connector|control unit|server|supercomputer|radio/i, "chip"],
    [/concrete|silica|powder|dust|cement|biomass|leaves|mycelia|pellet|coke|compacted/i, "pile"],
    [/crystal|diamond|quartz/i, "gem"],
  ];
  const pick = (list, name, fallback) => { for (const [re, v] of list) if (re.test(name)) return v; return fallback; };
  const nameOf = (id) => (data && data.items[id] ? data.items[id][0] : String(id || ""));
  const isFluid = (id) => !!(data && data.items[id] && data.items[id][1]);

  // shade a #rrggbb colour lighter (+) or darker (-)
  function shade(hex, f) {
    const n = parseInt(hex.slice(1), 16);
    const ch = (v) => Math.max(0, Math.min(255, Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f))));
    return "#" + [ch(n >> 16), ch((n >> 8) & 255), ch(n & 255)].map((v) => v.toString(16).padStart(2, "0")).join("");
  }

  // the drawings, on a 32 x 32 grid; c = colour, d = darker edge, l = light shine
  const DRAW = {
    rock: (c, d, l) => `<path d="M6 21 L9 11 L17 6 L25 10 L27 20 L21 27 L11 27 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M10 12 L17 8 L19 13 L12 16 Z" fill="${l}" opacity=".7"/><path d="M19 17 L25 19 L21 24 Z" fill="${d}" opacity=".6"/>`,
    drop: (c, d, l) => `<path d="M16 4 C16 4 7 15 7 20 A9 9 0 0 0 25 20 C25 15 16 4 16 4 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M11.5 19 A5 5 0 0 0 14 24" stroke="${l}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
    can: (c, d, l) => `<rect x="9" y="7" width="14" height="21" rx="3" fill="${c}" stroke="${d}" stroke-width="1.5"/><rect x="12" y="4" width="8" height="4" rx="1" fill="${d}"/><rect x="9" y="14" width="14" height="5" fill="${d}" opacity=".45"/><rect x="11.5" y="9" width="2.5" height="16" rx="1" fill="${l}" opacity=".6"/>`,
    ingot: (c, d, l) => `<path d="M4 22 L9 13 L23 13 L28 22 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M9 13 L12 9 L26 9 L23 13 Z" fill="${l}" stroke="${d}" stroke-width="1.5"/><path d="M23 13 L26 9 L30 18 L28 22 Z" fill="${d}" stroke="${d}" stroke-width="1"/>`,
    plate: (c, d, l) => `<path d="M4 18 L14 10 L28 14 L18 23 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M4 18 L18 23 L18 26 L4 21 Z" fill="${d}"/><path d="M18 23 L28 14 L28 17 L18 26 Z" fill="${shade(d, -.2)}"/><path d="M9 16 L14 12 L19 13.5" stroke="${l}" stroke-width="1.5" fill="none"/>`,
    rod: (c, d, l) => `<g transform="rotate(-35 16 16)"><rect x="3" y="12.5" width="26" height="7" rx="3.5" fill="${c}" stroke="${d}" stroke-width="1.5"/><rect x="6" y="14" width="20" height="2" rx="1" fill="${l}" opacity=".7"/></g>`,
    coil: (c, d, l) => `<ellipse cx="16" cy="16" rx="11" ry="11" fill="none" stroke="${d}" stroke-width="5"/><ellipse cx="16" cy="16" rx="11" ry="11" fill="none" stroke="${c}" stroke-width="3"/><ellipse cx="16" cy="16" rx="5" ry="5" fill="none" stroke="${c}" stroke-width="3"/><path d="M8 10 A10 10 0 0 1 16 6" stroke="${l}" stroke-width="1.5" fill="none"/>`,
    screw: (c, d, l) => `<rect x="9" y="4" width="14" height="6" rx="2" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M13 10 H19 V25 L16 29 L13 25 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M13 13 L19 15 M13 17 L19 19 M13 21 L19 23" stroke="${d}" stroke-width="1.5"/>`,
    frame: (c, d, l) => `<rect x="5" y="5" width="22" height="22" rx="2" fill="none" stroke="${d}" stroke-width="5"/><rect x="5" y="5" width="22" height="22" rx="2" fill="none" stroke="${c}" stroke-width="3"/><path d="M5 5 L27 27 M27 5 L5 27" stroke="${c}" stroke-width="2.5"/><circle cx="16" cy="16" r="3" fill="${l}"/>`,
    gear: (c, d, l) => `<path d="M16 3 L19 7 L24 6 L25 11 L29 14 L26 18 L27 23 L22 24 L19 29 L16 26 L12 29 L9 25 L4 23 L6 18 L3 14 L7 11 L8 6 L13 7 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><circle cx="16" cy="16" r="4.5" fill="${d}"/><circle cx="16" cy="16" r="2" fill="${l}"/>`,
    chip: (c, d, l) => `<rect x="7" y="7" width="18" height="18" rx="2.5" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M11 3 V7 M16 3 V7 M21 3 V7 M11 25 V29 M16 25 V29 M21 25 V29 M3 11 H7 M3 16 H7 M3 21 H7 M25 11 H29 M25 16 H29 M25 21 H29" stroke="${d}" stroke-width="2"/><rect x="11" y="11" width="10" height="10" rx="1.5" fill="${d}"/><rect x="13" y="13" width="3" height="3" fill="${l}"/>`,
    pile: (c, d, l) => `<path d="M3 26 C6 16 11 9 16 9 C21 9 26 16 29 26 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><circle cx="12" cy="18" r="1.4" fill="${d}"/><circle cx="19" cy="15" r="1.2" fill="${d}"/><circle cx="21" cy="21" r="1.4" fill="${d}"/><path d="M11 13 C13 11 15 10 17 10" stroke="${l}" stroke-width="1.5" fill="none"/>`,
    gem: (c, d, l) => `<path d="M9 5 H23 L29 12 L16 28 L3 12 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M3 12 H29 M9 5 L13 12 L16 28 L19 12 L23 5" stroke="${d}" stroke-width="1" fill="none"/><path d="M10 7 L12 11" stroke="${l}" stroke-width="1.5"/>`,
    cell: (c, d, l) => `<rect x="9" y="5" width="14" height="23" rx="4" fill="${c}" stroke="${d}" stroke-width="1.5"/><rect x="13" y="2.5" width="6" height="3.5" rx="1" fill="${d}"/><path d="M17 10 L13 17 H17 L15 24" stroke="${shade(d, -.3)}" stroke-width="2" fill="none" stroke-linejoin="round"/><rect x="11" y="8" width="2" height="16" rx="1" fill="${l}" opacity=".6"/>`,
    box: (c, d, l) => `<path d="M16 4 L28 10 L28 22 L16 28 L4 22 L4 10 Z" fill="${c}" stroke="${d}" stroke-width="1.5"/><path d="M4 10 L16 16 L28 10 M16 16 V28" stroke="${d}" stroke-width="1.5" fill="none"/><path d="M9 10 L16 6.5" stroke="${l}" stroke-width="1.5"/>`,
  };

  // things that aren't parts: power (the made-up item power plants make) and the two upgrade items the board counts
  const SPECIAL = {
    Power: `<path d="M18 2 L7 18 H15 L12 30 L25 12 H17 L20 2 Z" fill="#ffd54a" stroke="#a07a10" stroke-width="1.5" stroke-linejoin="round"/><path d="M17 5 L10 16" stroke="#fff5c4" stroke-width="1.5" opacity=".8"/>`,
    // a Power Shard: a glowing blue crystal (our own drawing)
    shard: `<path d="M16 2 L24 12 L16 30 L8 12 Z" fill="#5ab8ff" stroke="#1d5f99" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 12 H24 M16 2 V30" stroke="#1d5f99" stroke-width="1" opacity=".7"/><path d="M14 6 L11 11" stroke="#e3f4ff" stroke-width="1.6"/>`,
    // a Somersloop: a purple coiled shell (our own drawing)
    sloop: `<circle cx="16" cy="16" r="12" fill="#8d4dff" stroke="#3e1a80" stroke-width="1.5"/><path d="M16 16 m-2 0 a2 2 0 1 1 4 0 a4 4 0 1 1 -8 0 a6 6 0 1 1 12 0 a8 8 0 1 1 -16 0" fill="none" stroke="#e5d4ff" stroke-width="1.6" stroke-linecap="round"/>`,
  };
  const special = (k) => `<svg class="ico" viewBox="0 0 32 32" aria-hidden="true">${SPECIAL[k]}</svg>`;

  // our drawn icon for an item
  function itemSvg(id) {
    if (SPECIAL[id]) return special(id);
    const name = nameOf(id);
    const c = id == null ? "#8b8b97" : pick(MATERIALS, name, "#a99ad6");
    const shape = id == null ? "box" : isFluid(id) ? "drop" : pick(SHAPES, name, "box");
    return `<svg class="ico" viewBox="0 0 32 32" aria-hidden="true">${DRAW[shape](c, shade(c, -.45), shade(c, .55))}</svg>`;
  }

  // ---------------- buildings ----------------
  // each building: an accent colour and a few strokes that make it recognisable at 32 px
  const BUILD = {
    SmelterMk1: ["#ff8a3d", `<rect x="5" y="12" width="22" height="15" rx="2"/><path d="M10 12 V6 H15 V12" /><rect x="11" y="17" width="10" height="6" rx="1" class="hot"/>`],
    FoundryMk1: ["#ff6b3d", `<rect x="4" y="11" width="24" height="16" rx="2"/><path d="M8 11 V5 H12 V11 M20 11 V5 H24 V11"/><rect x="9" y="16" width="14" height="6" rx="1" class="hot"/>`],
    ConstructorMk1: ["#f2c14e", `<rect x="4" y="9" width="24" height="18" rx="2"/><path d="M4 15 H28"/><path d="M12 19 L16 23 L20 19" class="acc"/>`],
    AssemblerMk1: ["#f2a64e", `<rect x="3" y="9" width="26" height="18" rx="2"/><path d="M10 9 V27 M22 9 V27"/><circle cx="16" cy="18" r="3.5" class="acc"/>`],
    ManufacturerMk1: ["#e9864e", `<rect x="2" y="8" width="28" height="19" rx="2"/><path d="M8 8 V27 M16 8 V27 M24 8 V27"/><path d="M5 4 H27" class="acc"/>`],
    OilRefinery: ["#4ea8ff", `<rect x="5" y="14" width="22" height="13" rx="2"/><path d="M9 14 V4 M15 14 V7 M21 14 V5"/><circle cx="16" cy="20" r="3" class="acc"/>`],
    Blender: ["#4ed2ff", `<rect x="4" y="12" width="24" height="15" rx="2"/><ellipse cx="11" cy="9" rx="4" ry="3"/><ellipse cx="21" cy="9" rx="4" ry="3"/><path d="M10 20 H22" class="acc"/>`],
    Packager: ["#9fd8ff", `<rect x="6" y="9" width="20" height="18" rx="2"/><path d="M6 15 H26"/><rect x="12" y="18" width="8" height="6" rx="1" class="acc"/>`],
    HadronCollider: ["#b06cff", `<circle cx="16" cy="16" r="11"/><circle cx="16" cy="16" r="5" class="acc"/><path d="M5 16 H11 M21 16 H27"/>`],
    Converter: ["#c77dff", `<rect x="5" y="7" width="22" height="20" rx="3"/><path d="M10 17 H22 M18 13 L22 17 L18 21" class="acc"/>`],
    QuantumEncoder: ["#8f6cff", `<rect x="3" y="8" width="26" height="19" rx="3"/><path d="M8 18 C11 12 13 24 16 18 C19 12 21 24 24 18" class="acc"/>`],
    Miner: ["#45c58a", `<path d="M6 27 L12 6 H20 L26 27 Z"/><path d="M16 6 V27"/><path d="M10 22 H22" class="acc"/>`],
    WaterPump: ["#3fa7ff", `<rect x="6" y="10" width="20" height="17" rx="2"/><path d="M16 3 C16 3 12 8 12 10 A4 4 0 0 0 20 10 C20 8 16 3 16 3 Z" class="acc"/>`],
    OilPump: ["#f26b3a", `<path d="M5 27 H27 M9 27 L16 8 L23 27"/><path d="M6 10 L26 6" class="acc"/>`],
    Sink: ["#ff4f5e", `<path d="M5 8 H27 L22 27 H10 Z"/><path d="M11 14 H21 M13 20 H19" class="acc"/>`],
    Splitter: ["#4ea8ff", `<rect x="8" y="8" width="16" height="16" rx="2"/><path d="M2 16 H8 M24 16 H30 M16 2 V8 M16 24 V30" class="acc"/>`],
    Merger: ["#4ea8ff", `<rect x="8" y="8" width="16" height="16" rx="2"/><path d="M2 16 H8 M24 16 H30 M16 2 V8 M16 24 V30" class="acc"/><path d="M12 16 H20"/>`],
    Prio: ["#e0b354", `<rect x="8" y="8" width="16" height="16" rx="2"/><path d="M2 16 H8 M24 16 H30 M16 24 V30" /><path d="M16 2 V8" class="acc"/><path d="M13 14 L16 11 L19 14"/>`],
    Input: ["#45c58a", `<rect x="5" y="9" width="18" height="16" rx="2"/><path d="M23 17 H30 M26 13 L30 17 L26 21" class="acc"/>`],
    // where things leave the build: a storage box with an arrow going in
    Output: ["#e0b354", `<rect x="9" y="9" width="20" height="17" rx="2"/><path d="M9 15 H29"/><path d="M2 20 H11 M7 16 L11 20 L7 24" class="acc"/>`],
    // power plants: a body, a chimney or tank, and a bolt for the power
    GeneratorCoal: ["#9aa0ad", `<rect x="3" y="13" width="20" height="14" rx="2"/><path d="M23 27 V8 H28 V27"/><path d="M14 15 L10 21 H14 L12 26" class="acc"/>`],
    GeneratorFuel: ["#f26b3a", `<rect x="3" y="12" width="26" height="15" rx="2"/><ellipse cx="10" cy="8" rx="5" ry="3"/><path d="M19 14 L15 20 H19 L17 25" class="acc"/>`],
    GeneratorBiomass_Automated: ["#6dbd5a", `<path d="M6 27 V12 L16 5 L26 12 V27 Z"/><path d="M16 12 L12 19 H16 L14 24" class="acc"/>`],
    GeneratorNuclear: ["#7be05a", `<path d="M5 27 C8 20 8 11 5 5 H27 C24 11 24 20 27 27 Z"/><circle cx="16" cy="17" r="3.5" class="acc"/>`],
  };
  function buildingSvg(key) {
    const [c, body] = BUILD[key] || ["#8b8b97", `<rect x="5" y="8" width="22" height="19" rx="2"/>`];
    return `<svg class="ico bld" viewBox="0 0 32 32" aria-hidden="true" style="--bc:${c}">${body}</svg>`;
  }

  // ---------------- real icons (owner's PC copy only) ----------------
  // b_ file names match what the export on the PC writes
  const REAL_BUILD = { Miner: "b_Miner", WaterPump: "b_WaterPump", OilPump: "b_OilPump", Sink: "b_Sink", Splitter: "b_Splitter", Merger: "b_Merger", Prio: "b_Splitter" };
  const img = (src, kind, id) => `<img class="ico" src="${esc(src)}" alt="" draggable="false" loading="lazy" referrerpolicy="no-referrer" data-ico="${kind}" data-id="${esc(id == null ? "" : id)}">`;
  const local = (file) => base + "icons/" + file + ".png";

  function item(id) {
    if (SPECIAL[id]) return special(id);
    if (id == null || !data || !data.items[id]) return itemSvg(id);
    if (!real && WIKI_ITEM[id] === null) return itemSvg(id);
    return img(real ? local(id) : wikiUrl(WIKI_ITEM[id] || data.items[id][0]), "i", id);
  }
  function building(key) {
    if (key === "Input" || key === "Output") return buildingSvg(key);     // board-only pieces: always our drawings
    if (real) return img(local(REAL_BUILD[key] || "b_" + key), "b", key);
    return WIKI_BUILD[key] ? img(wikiUrl(WIKI_BUILD[key]), "b", key) : buildingSvg(key);
  }

  // a real icon missing from the folder -> put the drawn one in its place
  if (typeof document !== "undefined") {
    document.addEventListener("error", (ev) => {
      const t = ev.target;
      if (!t || t.tagName !== "IMG" || !t.dataset || !t.dataset.ico) return;
      const id = t.dataset.id || null;
      t.outerHTML = t.dataset.ico === "b" ? buildingSvg(id) : itemSvg(id);
    }, true);   // error events don't bubble, so listen while they travel down
  }

  async function init(baseUrl, d) {
    base = baseUrl || ""; data = d;
    if (typeof fetch === "undefined") return false;
    try {
      const r = await fetch(base + "icons/IronIngot.png", { method: "HEAD", cache: "no-store" });
      real = r.ok && /image/.test(r.headers.get("content-type") || "image");
    } catch (e) { real = false; }
    return real;
  }

  // names the wiki files differently: { items: {id: "File.png"}, buildings: {key: "File.png"} }
  function wikiNames(map) { Object.assign(WIKI_ITEM, (map && map.items) || {}); Object.assign(WIKI_BUILD, (map && map.buildings) || {}); }

  // a building's accent colour (tiles tint their title strip with it)
  const buildingColor = (key) => (BUILD[key] || ["#8b8b97"])[0];
  const api = { init, wikiNames, item, building, itemSvg, buildingSvg, buildingColor, shard: () => special("shard"), sloop: () => special("sloop"), get real() { return real; } };
  root.AceIcons = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
