// Minecraft builds in the Hangout (the Minecraft Import Room). Takes the "vox" model that hangout/build/schematic.js
// makes from a .litematic, a Create .nbt or a .schem, and turns it into:
//   - meshes: one block = one cube of colour (no Minecraft textures: each block gets a colour, a little per-block
//     variation and soft corner shading). Slabs, stairs, fences, walls, panes, doors, torches, plants and the common
//     Create parts (shafts, cogwheels, belts, water wheels, casings...) get their own simple shapes.
//   - a collider for the Hangout engine (kit.collider): you can walk around inside the build, up stairs and slabs,
//     jump onto blocks, stand on roofs, and the camera doesn't go through walls.
// Coordinates: the model is built in block units, centred on x/z with its bottom at 0. The Hangout item scales it
// (scale = metres per block) and puts it where the item is.

const DYES = {
  white: 0xe9ecec, orange: 0xf07613, magenta: 0xbd44b3, light_blue: 0x3aafd9, yellow: 0xf8c627, lime: 0x70b919,
  pink: 0xed8dac, gray: 0x3e4447, light_gray: 0x8e8e86, cyan: 0x158991, purple: 0x792aac, blue: 0x35399d,
  brown: 0x724728, green: 0x546d1b, red: 0xa12722, black: 0x141519,
};
const TERRA = {
  white: 0xd1b2a1, orange: 0xa15325, magenta: 0x95576c, light_blue: 0x716c89, yellow: 0xba8523, lime: 0x677534,
  pink: 0xa14e4e, gray: 0x392a23, light_gray: 0x876a61, cyan: 0x565b5b, purple: 0x764656, blue: 0x4a3b5b,
  brown: 0x4d3323, green: 0x4c532a, red: 0x8f3d2e, black: 0x251610,
};
const WOOD = {   // [planks, bark, leaves]
  oak: [0xb8945f, 0x6d5532, 0x4c7a2c], spruce: [0x7a5a35, 0x3b2a17, 0x3d5e3d], birch: [0xd7c185, 0xd9d6cc, 0x6b8f45],
  jungle: [0xb88764, 0x58491d, 0x3f8a1f], acacia: [0xba6337, 0x6b645b, 0x5c8a26], dark_oak: [0x4f3218, 0x3c2e1a, 0x3a6b1e],
  mangrove: [0x773936, 0x5a4a2c, 0x5e8a2d], cherry: [0xe3b3ad, 0x37202e, 0xe8a5c5], bamboo: [0xc9b45b, 0x8a9a2e, 0x6b8f2e],
  crimson: [0x6a344b, 0x5c1d1e, 0x8c1a1a], warped: [0x2b6963, 0x3a3a4d, 0x16878a], pale_oak: [0xe5d9d4, 0x8a8380, 0xa3a895],
};
// Exact colours for common blocks: a number, or [top, side, bottom].
const COLOURS = {
  stone: 0x7d7d7d, smooth_stone: 0x9e9e9e, cobblestone: 0x7a7a7a, mossy_cobblestone: 0x6e7a5f, stone_bricks: 0x7a7a7a,
  mossy_stone_bricks: 0x6f7a5f, cracked_stone_bricks: 0x767676, chiseled_stone_bricks: 0x777777, andesite: 0x888888,
  polished_andesite: 0x848786, diorite: 0xbcbcbc, polished_diorite: 0xc0c1c2, granite: 0x956755, polished_granite: 0x9a6a59,
  deepslate: 0x505053, cobbled_deepslate: 0x4d4d50, deepslate_bricks: 0x464647, deepslate_tiles: 0x363637, polished_deepslate: 0x484849,
  tuff: 0x6d6d63, calcite: 0xdfe0dc, dripstone_block: 0x866b5c, blackstone: 0x2b2629, polished_blackstone: 0x35303b,
  polished_blackstone_bricks: 0x302b31, gilded_blackstone: 0x3a2d24, basalt: 0x4b4b4f, smooth_basalt: 0x48484e,
  sandstone: [0xe0d6aa, 0xd8cb9b, 0xd5c895], smooth_sandstone: 0xe0d6aa, cut_sandstone: 0xd9cd9f, chiseled_sandstone: 0xd8ca9b,
  red_sandstone: [0xb5621f, 0xba6520, 0xb5621f], smooth_red_sandstone: 0xb5621f, cut_red_sandstone: 0xbd6721,
  bricks: 0x965c4f, mud_bricks: 0x8a6a4f, packed_mud: 0x8e6b50, mud: 0x3c393d, nether_bricks: 0x2c161a, red_nether_bricks: 0x450709,
  netherrack: 0x6e3533, nether_wart_block: 0x731b1c, warped_wart_block: 0x167b84, soul_sand: 0x513e32, soul_soil: 0x4b3a2f,
  quartz_block: 0xece6df, smooth_quartz: 0xece6df, quartz_bricks: 0xeae4dd, quartz_pillar: 0xebe5dd, chiseled_quartz_block: 0xe7e2da,
  prismarine: 0x63a495, prismarine_bricks: 0x63ac9e, dark_prismarine: 0x345e51, purpur_block: 0xa87aa8, purpur_pillar: 0xab81ab,
  end_stone: 0xdbde9e, end_stone_bricks: 0xdae0a2, obsidian: 0x0f0b19, crying_obsidian: 0x200a3c,
  iron_block: 0xdadada, gold_block: 0xf6d03d, diamond_block: 0x62ede4, emerald_block: 0x2acb57, lapis_block: 0x1f43a0,
  redstone_block: 0xa31a0b, coal_block: 0x101010, netherite_block: 0x433e40, copper_block: 0xc06a4f, cut_copper: 0xbf6b51,
  exposed_copper: 0xa17e68, exposed_cut_copper: 0x9b7a65, weathered_copper: 0x6c9e72, weathered_cut_copper: 0x6d9e70,
  oxidized_copper: 0x52a385, oxidized_cut_copper: 0x4f9a83, raw_iron_block: 0xa6886b, raw_gold_block: 0xdda92e, raw_copper_block: 0x9a6a4f,
  amethyst_block: 0x8562c0, budding_amethyst: 0x8461bf, glass: 0xdbeef3, tinted_glass: 0x2c2730, ice: 0x8db4fa, packed_ice: 0x8db0f4,
  blue_ice: 0x74a7fd, snow_block: 0xf8fefe, snow: 0xf8fefe, powder_snow: 0xf8fdfd, dirt: 0x866043, coarse_dirt: 0x77553b, rooted_dirt: 0x90684d,
  grass_block: [0x6e9f3e, 0x866043, 0x866043], podzol: [0x5b3d10, 0x7a5a35, 0x866043], mycelium: [0x6f6265, 0x8b7a6f, 0x866043],
  dirt_path: [0x94793f, 0x866043, 0x866043], farmland: [0x51331a, 0x866043, 0x866043], moss_block: 0x596e2d, moss_carpet: 0x596e2d,
  sand: 0xdbcfa3, red_sand: 0xbe6621, gravel: 0x847f7e, clay: 0xa0a6b3, suspicious_sand: 0xd8cb9b, mangrove_roots: 0x4a3b26,
  terracotta: 0x985e43, bone_block: [0xe5e1cf, 0xd2ceb3, 0xe5e1cf], hay_block: [0xa98a0c, 0xa6880f, 0xa98a0c], dried_kelp_block: 0x323b27,
  bookshelf: [0xb8945f, 0x6c4a2c, 0xb8945f], chiseled_bookshelf: [0xb8945f, 0x6c4a2c, 0xb8945f], crafting_table: [0x9e7a4a, 0x7e5f37, 0xb8945f],
  furnace: 0x6e6e6e, blast_furnace: 0x5a5a5b, smoker: 0x5d4d3c, barrel: [0x8a6a3d, 0x6f5130, 0x8a6a3d], chest: 0xa4762c,
  trapped_chest: 0xa4762c, ender_chest: 0x253232, shulker_box: 0x8b5f8b, note_block: 0x5a3b2c, jukebox: 0x5a3b2c,
  tnt: [0xc3c3c3, 0xdb441a, 0xc3c3c3], sponge: 0xc4c04a, wet_sponge: 0xaaaa3e, slime_block: 0x6fc05b, honey_block: 0xf6a523,
  honeycomb_block: 0xe59521, melon: [0x8ea825, 0x6f9a1d, 0x8ea825], pumpkin: [0xc47a19, 0xd88a1a, 0xc47a19], carved_pumpkin: 0xd88a1a,
  cactus: 0x5a8a2b, sugar_cane: 0x8bbf56, bamboo: 0x6b8f2e, kelp: 0x4f8a2b, vine: 0x3f6e1e, lily_pad: 0x2f6b1e,
  anvil: 0x444444, chipped_anvil: 0x444444, damaged_anvil: 0x444444, cauldron: 0x3d3d3d, hopper: 0x464646, bell: 0xfad64a,
  enchanting_table: [0x8a1d1d, 0x2d1c2d, 0x1f1a24], lectern: 0xa47a49, beacon: 0x75e2db, conduit: 0x9d8a68, spawner: 0x23313e,
  observer: 0x5d5d5d, dispenser: 0x6e6e6e, dropper: 0x6e6e6e, piston: [0xa48b5e, 0x6e6e6e, 0x6e6e6e], sticky_piston: [0x75a35a, 0x6e6e6e, 0x6e6e6e],
  target: 0xe6b9a6, lodestone: 0x77787b, respawn_anchor: 0x2a1a4a, iron_bars: 0x8a8d8b, chain: 0x3b414f, ladder: 0x9a7c4c,
  scaffolding: 0xd3b46a, rail: 0x7d6a54, powered_rail: 0x9a7a3a, detector_rail: 0x7d6a5a, activator_rail: 0x7d5a4a, redstone_wire: 0x8a0f0f,
  lever: 0x6e6e6e, tripwire_hook: 0x7a7a7a, cobweb: 0xe0e4e6, flower_pot: 0x7c4536, decorated_pot: 0x8a4f3b, cake: 0xf0e2d8,
  composter: 0x7a5a32, loom: 0xa47c56, cartography_table: 0x5c3e24, fletching_table: 0xc4ad7a, smithing_table: 0x3a3a44,
  stonecutter: 0x7b7a78, grindstone: 0x8e8e8e, brewing_stand: 0x7a6a50, campfire: 0x5a4a32, soul_campfire: 0x4a4a52,
  water: 0x3f76e4, lava: 0xd45a12, bubble_column: 0x3f76e4, glowstone: 0xfbda74, sea_lantern: 0xacc8be, shroomlight: 0xf19646,
  jack_o_lantern: 0xe4a32b, redstone_lamp: 0x5f3620, ochre_froglight: 0xf5e7a8, verdant_froglight: 0xd8f0c8, pearlescent_froglight: 0xf0dfe9,
  magma_block: 0x8e3f1d, end_rod: 0xf0eee8, torch: 0xffd36a, wall_torch: 0xffd36a, soul_torch: 0x7ee0f0, soul_wall_torch: 0x7ee0f0,
  lantern: 0xf5c35f, soul_lantern: 0x7ee0f0, sea_pickle: 0x6a7a2a, candle: 0xe8d8b8, redstone_torch: 0xd0201a, redstone_wall_torch: 0xd0201a,
  brown_mushroom_block: 0x957051, red_mushroom_block: 0xc82d2b, mushroom_stem: 0xcbc5ba, sculk: 0x0d1e24, sculk_catalyst: 0x0f2026,
  sculk_sensor: 0x0d4a5a, reinforced_deepslate: 0x51544f, structure_block: 0x5c4a5c, command_block: 0xb08a6a, bedrock: 0x555555,
  player_head: 0x6b4a2f, skeleton_skull: 0xc9c9c9, wither_skeleton_skull: 0x2a2a2a, zombie_head: 0x4a7a3a, creeper_head: 0x5aa04a,
  dragon_head: 0x1a1a1a, piglin_head: 0xd09090, armor_stand: 0x8a6a3d, painting: 0x8a6a3d, item_frame: 0x8a6a3d,
};
// Create mod parts, by name (create:<name>). Shapes are picked below from the name too.
const CREATE = {
  andesite_casing: 0x9aa09b, brass_casing: 0xc99a46, copper_casing: 0xb8714c, railway_casing: 0x3e4a4f, refined_radiance_casing: 0xf0f0e8,
  shadow_steel_casing: 0x2a2530, shaft: 0x9c9c9c, cogwheel: 0x9a7a4e, large_cogwheel: 0x9a7a4e, belt: 0x2e2b2b, gearbox: 0x9aa09b,
  water_wheel: 0x8b6a3e, large_water_wheel: 0x8b6a3e, encased_fan: 0x9aa09b, mechanical_press: 0x9aa09b, mechanical_mixer: 0x9aa09b,
  basin: 0x8f8f8f, depot: 0x9aa09b, millstone: 0x8a8a8a, crushing_wheel: 0x6e6e6e, mechanical_saw: 0x9aa09b, mechanical_drill: 0x9aa09b,
  deployer: 0x9aa09b, mechanical_harvester: 0x9aa09b, mechanical_plough: 0x9aa09b, fluid_pipe: 0xb8714c, encased_fluid_pipe: 0xb8714c,
  glass_fluid_pipe: 0xb8714c, mechanical_pump: 0xb8714c, fluid_tank: 0xc98a5e, creative_fluid_tank: 0x9b6ac9, item_vault: 0x6e7a85,
  chute: 0x8a8a8a, smart_chute: 0xc99a46, andesite_funnel: 0x9aa09b, brass_funnel: 0xc99a46, andesite_tunnel: 0x9aa09b, brass_tunnel: 0xc99a46,
  windmill_bearing: 0x9aa09b, mechanical_bearing: 0x9aa09b, clockwork_bearing: 0xc99a46, sail: 0xe9e2d0, white_sail: 0xe9e2d0, sail_frame: 0x8b6a3e,
  hand_crank: 0x9a7a4e, cuckoo_clock: 0x8b6a3e, mechanical_crafter: 0xc99a46, rotation_speed_controller: 0xc99a46, sequenced_gearshift: 0xc99a46,
  gearshift: 0x9aa09b, clutch: 0x9aa09b, encased_chain_drive: 0x9aa09b, adjustable_chain_gearshift: 0xc99a46, flywheel: 0xc99a46,
  steam_engine: 0xc99a46, blaze_burner: 0x4a4a4a, empty_blaze_burner: 0x4a4a4a, spout: 0xb8714c, item_drain: 0x8f8f8f, hose_pulley: 0xb8714c,
  portable_storage_interface: 0x9aa09b, mechanical_arm: 0xc99a46, stockpile_switch: 0xc99a46, content_observer: 0xc99a46, display_board: 0x2a2a2a,
  display_link: 0xc99a46, nixie_tube: 0xd08a3a, seat: 0x8a2a2a, track: 0x6e5a3e, train_door: 0x5a5a5a, train_trapdoor: 0x5a5a5a,
  framed_glass: 0xdbeef3, tiled_glass: 0xdbeef3, horizontal_framed_glass: 0xdbeef3, vertical_framed_glass: 0xdbeef3,
  andesite_alloy_block: 0xa3a69a, brass_block: 0xe0b44a, zinc_block: 0xbac4bc, industrial_iron_block: 0x5a5c5c, experience_block: 0x9ad048,
  rose_quartz_block: 0xd0526a, rose_quartz_lamp: 0xe06a7a, ornate_iron_window: 0x5a5c5c, andesite_ladder: 0x9aa09b, brass_ladder: 0xc99a46,
  copper_ladder: 0xb8714c, andesite_bars: 0x9aa09b, brass_bars: 0xc99a46, copper_bars: 0xb8714c, metal_girder: 0x5a5c5c,
  cut_andesite: 0x868887, cut_granite: 0x956755, cut_diorite: 0xbcbcbc, cut_limestone: 0xb4ae9a, cut_calcite: 0xdfe0dc, cut_tuff: 0x6d6d63,
  cut_deepslate: 0x505053, cut_dripstone: 0x866b5c, cut_asurine: 0x5a7ab0, cut_crimsite: 0xa03a3a, cut_ochrum: 0xd0a84a, cut_veridium: 0x3a8a6a,
  cut_scorchia: 0x3a3a3a, cut_scoria: 0x5a4a40, limestone: 0xb4ae9a, asurine: 0x5a7ab0, crimsite: 0xa03a3a, ochrum: 0xd0a84a, veridium: 0x3a8a6a,
  scorchia: 0x3a3a3a, scoria: 0x5a4a40, copper_shingles: 0xc06a4f, copper_tiles: 0xc06a4f, zinc_ore: 0x8a948c, packager: 0xc99a46,
};
const CREATE_KEYS = Object.keys(CREATE).sort((a, b) => b.length - a.length);   // "andesite_funnel" before "belt" etc.
const GLOW = /glowstone|sea_lantern|shroomlight|jack_o_lantern|froglight|^lantern$|soul_lantern|^torch$|wall_torch|soul_torch|end_rod|^lava$|beacon|lit_pumpkin|rose_quartz_lamp|nixie_tube|^campfire$|soul_campfire|magma_block|crying_obsidian|candle$|sea_pickle|blaze_burner|light$/;
const CLEAR = /glass|^ice$|^water$|bubble_column|slime_block|honey_block|^barrier$/;

const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const fromHash = s => { const h = hashStr(s); const hue = h % 360, sat = 18 + (h >> 9) % 30, lum = 38 + (h >> 17) % 25; return hsl(hue, sat, lum); };
function hsl(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

/** "minecraft:oak_stairs[facing=north,half=bottom]" -> { ns, id, p: {facing: "north", half: "bottom"} } */
export function parseState(s) {
  const m = /^([a-z0-9_.-]+):([a-z0-9_./-]+)(?:\[(.*)\])?$/.exec(s) || [null, "minecraft", s, ""];
  const p = {};
  for (const kv of (m[3] || "").split(",")) { const i = kv.indexOf("="); if (i > 0) p[kv.slice(0, i)] = kv.slice(i + 1); }
  return { ns: m[1], id: m[2], p };
}

/** The colour of a block: [top, side, bottom]. */
function colourOf(ns, id) {
  const tri = c => (Array.isArray(c) ? c : [c, c, c]);
  if (ns === "create") {
    if (CREATE[id] != null) return tri(CREATE[id]);
    for (const k of CREATE_KEYS) if (id.includes(k)) return tri(CREATE[k]);
  }
  if (COLOURS[id] != null) return tri(COLOURS[id]);
  const base = id.replace(/^(waxed_|infested_|potted_|stripped_|polished_|smooth_|chiseled_|cut_|cracked_)+/, "")
    .replace(/_(stairs|slab|wall|fence_gate|fence|pressure_plate|button|door|trapdoor|sign|wall_sign|hanging_sign|wall_hanging_sign|pane|carpet|bed|banner|wall_banner|candle|shulker_box|concrete_powder|glazed_terracotta)$/, "");
  if (COLOURS[base] != null) return tri(COLOURS[base]);
  if (COLOURS[base + "s"] != null) return tri(COLOURS[base + "s"]);                 // stone_brick_stairs -> stone_bricks
  if (COLOURS[base + "_block"] != null) return tri(COLOURS[base + "_block"]);       // quartz_stairs -> quartz_block
  for (const [d, c] of Object.entries(DYES).sort((a, b) => b[0].length - a[0].length)) {
    if (!id.startsWith(d + "_")) continue;
    if (id.includes("terracotta")) return tri(id.includes("glazed") ? c : TERRA[d]);
    if (id.includes("concrete_powder")) return tri(lerpHex(c, 0xffffff, 0.15));
    return tri(c);                                                                     // wool, concrete, stained glass, carpet, beds, candles...
  }
  for (const [w, [planks, bark, leaves]] of Object.entries(WOOD).sort((a, b) => b[0].length - a[0].length)) {
    if (!id.startsWith(w + "_")) continue;
    if (/leaves/.test(id)) return tri(leaves);
    if (/stripped|_planks|_stairs|_slab|_fence|_door|_trapdoor|_sign|_button|_pressure_plate/.test(id) && !/_log|_wood|_stem|_hyphae/.test(id.replace("stripped_", "")))
      return tri(planks);
    if (/_log|_stem/.test(id)) return id.startsWith("stripped") || /stripped/.test(id) ? tri(planks) : [planks, bark, planks];
    if (/_wood|_hyphae/.test(id)) return tri(/stripped/.test(id) ? planks : bark);
    return tri(planks);
  }
  if (/^stripped_/.test(id)) for (const [w, [planks]] of Object.entries(WOOD)) if (id.includes(w)) return tri(planks);
  if (/leaves/.test(id)) return tri(0x4c7a2c);
  if (/ore$/.test(id)) return tri(id.includes("deepslate") ? 0x505053 : id.includes("nether") ? 0x6e3533 : 0x7d7d7d);
  if (/grass|fern|bush|sapling|seagrass|roots|sprouts/.test(id)) return tri(/dead|dry/.test(id) ? 0x9a7a4a : 0x5e9a3a);
  if (/tulip|poppy|rose|dandelion|orchid|allium|bluet|daisy|cornflower|lily|flower|petals|peony|lilac|sunflower|pitcher|torchflower/.test(id))
    return tri(/red|poppy|rose/.test(id) ? 0xc8302a : /yellow|dandelion|sunflower/.test(id) ? 0xf0d030 : /blue|cornflower|orchid/.test(id) ? 0x4a6ad0 : /white|daisy|bluet|lily/.test(id) ? 0xeeeeee : /pink|peony|lilac|allium/.test(id) ? 0xd070c0 : 0xd09030);
  if (/wheat|carrots|potatoes|beetroots|crop/.test(id)) return tri(0x9aa83a);
  if (/copper/.test(id)) return tri(id.includes("oxidized") ? 0x52a385 : id.includes("weathered") ? 0x6c9e72 : id.includes("exposed") ? 0xa17e68 : 0xc06a4f);
  if (/brick/.test(id)) return tri(0x8a6a5a);
  if (/stone|rock|slate/.test(id)) return tri(0x7d7d7d);
  if (/iron|steel|metal/.test(id)) return tri(0xb0b0b0);
  if (/gold|brass/.test(id)) return tri(0xd8b040);
  if (/wood|plank|log/.test(id)) return tri(0x9a7448);
  return tri(fromHash(ns + ":" + id));
}
const lerpHex = (a, b, t) => { const f = s => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t); return (f(16) << 16) | (f(8) << 8) | f(0); };

// ---- Shapes ------------------------------------------------------------------------------------------------------------
// A look: { full (an opaque cube that hides its neighbours' faces), clear (see-through), liquid, glow, col: [t, s, b],
//           parts: [{ box: [x0, y0, z0, x1, y1, z1] } | { cyl: { axis, c: [x, y, z], r, len } }] in 16ths of a block,
//           coll: boxes for walking (in 16ths) or null for "walk through" }
const FULL = [[0, 0, 0, 16, 16, 16]];
const DIRS = { north: [0, -1], south: [0, 1], west: [-1, 0], east: [1, 0] };
const box = (...b) => ({ box: b });
const rotBox = (b, facing) => {            // a box drawn facing north, turned to face another way (about the block's middle)
  const [x0, y0, z0, x1, y1, z1] = b;
  if (facing === "south") return [16 - x1, y0, 16 - z1, 16 - x0, y1, 16 - z0];
  if (facing === "east") return [16 - z1, y0, x0, 16 - z0, y1, x1];
  if (facing === "west") return [z0, y0, 16 - x1, z1, y1, 16 - x0];
  return b;
};
const axisCyl = (axis, r, len, c = [8, 8, 8]) => ({ cyl: { axis: axis || "y", r, len, c } });

function shapeOf(ns, id, p) {
  const T = (re) => re.test(id);
  if (ns === "create") {
    if (T(/^(.*_)?encased_.*shaft|gearbox|_casing$|gearshift|clutch|chain_drive|encased_fan|millstone|mechanical_(press|mixer|crafter|bearing)|windmill_bearing|clockwork_bearing|fluid_tank|item_vault|steam_engine|speed_controller|deployer|mechanical_(saw|drill|harvester|plough)|portable_storage|stockpile|display_link|packager|block$/))
      return { parts: [box(0, 0, 0, 16, 16, 16)], full: true };
    if (T(/^shaft$|powered_shaft/)) return { parts: [axisCyl(p.axis, 2, 16)], coll: null };
    if (T(/^large_cogwheel/)) return { parts: [axisCyl(p.axis, 2, 16), axisCyl(p.axis, 12, 4), axisCyl(p.axis, 10, 6)], coll: p.axis === "y" ? [[-4, 6, -4, 20, 10, 20]] : [[0, 0, 0, 16, 16, 16]] };
    if (T(/cogwheel/)) return { parts: [axisCyl(p.axis, 2, 16), axisCyl(p.axis, 7, 4), axisCyl(p.axis, 5.5, 6)], coll: p.axis === "y" ? [[1, 6, 1, 15, 10, 15]] : [[0, 0, 0, 16, 16, 16]] };
    if (T(/large_water_wheel/)) return { parts: [axisCyl(p.axis, 24, 12), axisCyl(p.axis, 2, 16)], coll: [[0, 0, 0, 16, 16, 16]] };
    if (T(/water_wheel/)) return { parts: [axisCyl(p.axis, 15, 12), axisCyl(p.axis, 2, 16)], coll: [[0, 0, 0, 16, 16, 16]] };
    if (T(/crushing_wheel/)) return { parts: [axisCyl(p.axis, 20, 16)], coll: [[0, 0, 0, 16, 16, 16]] };
    if (T(/flywheel/)) return { parts: [axisCyl(p.axis, 16, 4), axisCyl(p.axis, 2, 16)], coll: [[0, 0, 0, 16, 16, 16]] };
    if (T(/^belt$/)) {
      if (p.slope === "upward" || p.slope === "downward") return { parts: [box(1, 4, 1, 15, 12, 15)], coll: [[0, 0, 0, 16, 12, 16]] };
      if (p.slope === "vertical" || p.slope === "sideways") return { parts: [box(4, 0, 1, 12, 16, 15)] };
      return { parts: [box(1, 3, 0, 15, 13, 16)], coll: [[0, 0, 0, 16, 13, 16]] };
    }
    if (T(/fluid_pipe|^pipe/)) return connect(p, 4, 12, 4, 12);
    if (T(/chute/)) return { parts: [box(2, 0, 2, 14, 16, 14)] };
    if (T(/basin|item_drain/)) return { parts: [box(1, 0, 1, 15, 14, 15)] };
    if (T(/depot/)) return { parts: [box(1, 0, 1, 15, 13, 15)] };
    if (T(/funnel/)) return { parts: [rotBoxPart(box(2, 0, 0, 14, 12, 8), p.facing)] };
    if (T(/tunnel/)) return { parts: [box(0, 0, 0, 16, 10, 16)] };
    if (T(/^seat$|_seat$/)) return { parts: [box(0, 0, 0, 16, 8, 16)] };
    if (T(/sail_frame|sail$/)) return thinFacing(p.facing, 2);
    if (T(/ladder/)) return ladder(p.facing);
    if (T(/bars/)) return pane(p);
    if (T(/girder/)) return { parts: [box(4, 0, 4, 12, 16, 12)] };
    if (T(/hand_crank|valve/)) return { parts: [box(5, 0, 5, 11, 8, 11)], coll: null };
    if (T(/track/)) return { parts: [box(0, 0, 0, 16, 2, 16)], coll: null };
    if (T(/glass/)) return { parts: [box(0, 0, 0, 16, 16, 16)], full: false, clear: true };
    if (T(/door|trapdoor/)) return doorish(id, p);
    if (T(/blaze_burner/)) return { parts: [box(1, 0, 1, 15, 12, 15)] };
    if (T(/spout|pump|hose/)) return { parts: [box(3, 0, 3, 13, 14, 13)] };
    if (T(/arm/)) return { parts: [box(2, 0, 2, 14, 5, 14), box(6, 5, 6, 10, 14, 10)] };
    return { parts: [box(0, 0, 0, 16, 16, 16)], full: true };
  }
  if (T(/_slab$/)) {
    if (p.type === "double") return { parts: [box(0, 0, 0, 16, 16, 16)], full: true };
    return p.type === "top" ? { parts: [box(0, 8, 0, 16, 16, 16)] } : { parts: [box(0, 0, 0, 16, 8, 16)] };
  }
  if (T(/_stairs$/)) {
    const top = p.half === "top";
    const base = top ? [0, 8, 0, 16, 16, 16] : [0, 0, 0, 16, 8, 16];
    const y0 = top ? 0 : 8, y1 = top ? 8 : 16;
    const parts = [box(...base)];
    const sh = p.shape || "straight";
    // The tall half is on the facing side. Corners: inner adds a quarter, outer keeps only a quarter.
    const half = rotBox([0, y0, 0, 16, y1, 8], p.facing);
    if (sh === "straight") parts.push(box(...half));
    else {
      const leftOf = { north: "west", west: "south", south: "east", east: "north" }, rightOf = { north: "east", east: "south", south: "west", west: "north" };
      const side = sh.endsWith("left") ? leftOf[p.facing] : rightOf[p.facing];
      const q = quarter(p.facing, side, y0, y1);
      if (sh.startsWith("outer")) parts.push(box(...q));
      else { parts.push(box(...half)); parts.push(box(...quarter(oppositeOf(p.facing), side, y0, y1))); }
    }
    return { parts };
  }
  if (T(/_carpet$|^moss_carpet$/)) return { parts: [box(0, 0, 0, 16, 1, 16)], coll: [[0, 0, 0, 16, 1, 16]] };
  if (id === "snow") { const n = Math.max(1, Math.min(8, Number(p.layers) || 1)); return n === 8 ? { parts: [box(0, 0, 0, 16, 16, 16)], full: true } : { parts: [box(0, 0, 0, 16, n * 2, 16)] }; }
  if (T(/_fence$/)) return connect(p, 6, 10, 6, 10, 16, [[6, 12, 9, 15], [6, 6, 9, 9]], 24);
  if (T(/_fence_gate$/)) return p.open === "true" ? { parts: [], coll: null } : { parts: [box(...rotBox([0, 5, 7, 16, 16, 9], p.facing))], coll: [rotBox([0, 0, 6, 16, 24, 10], p.facing)] };
  if (T(/_wall$/) && !T(/_sign|banner|torch|head|skull|fan/)) return wall(p);
  if (T(/_pane$|^iron_bars$|^glass_pane$/)) return pane(p, T(/glass/));
  if (T(/_door$/)) return doorish(id, p);
  if (T(/_trapdoor$/)) return doorish(id, p);
  if (T(/^ladder$/)) return ladder(p.facing);
  if (T(/torch$/) && !T(/wall_torch$/)) return { parts: [box(7, 0, 7, 9, 10, 9)], coll: null, glow: !T(/redstone/) };
  if (T(/wall_torch$/)) return { parts: [box(...rotBox([7, 3, 11, 9, 13, 14], oppositeOf(p.facing)))], coll: null, glow: !T(/redstone/) };
  if (T(/lantern$/) && !T(/jack|sea/)) return { parts: [box(5, p.hanging === "true" ? 2 : 0, 5, 11, p.hanging === "true" ? 11 : 9, 11)], coll: null, glow: true };
  if (T(/end_rod|lightning_rod/)) return { parts: [axisCyl(axisOf(p.facing), 1, 16)], coll: null, glow: T(/end_rod/) };
  if (T(/^chain$/)) return { parts: [axisCyl(p.axis, 1.5, 16)], coll: null };
  if (T(/_button$/)) return { parts: [box(5, 0, 5, 11, 2, 11)], coll: null };
  if (T(/pressure_plate$/)) return { parts: [box(1, 0, 1, 15, 1, 15)], coll: null };
  if (T(/^lever$|tripwire|^string$/)) return { parts: [box(6, 0, 6, 10, 4, 10)], coll: null };
  if (T(/rail$/)) return { parts: [box(0, 0, 0, 16, 1, 16)], coll: null };
  if (T(/redstone_wire|^redstone$/)) return { parts: [box(4, 0, 4, 12, 0.5, 12)], coll: null };
  if (T(/^(chest|trapped_chest|ender_chest)$/)) return { parts: [box(1, 0, 1, 15, 14, 15)] };
  if (T(/_bed$/)) return { parts: [box(0, 3, 0, 16, 9, 16)], coll: [[0, 0, 0, 16, 9, 16]] };
  if (T(/_sign$|_hanging_sign$/)) {
    if (T(/wall/)) return { parts: [box(...rotBox([0, 4, 14, 16, 12, 16], oppositeOf(p.facing)))], coll: null };
    return { parts: [box(7, 0, 7, 9, 10, 9), box(0, 10, 7, 16, 18, 9)], coll: null };
  }
  if (T(/_banner$/)) return { parts: [box(7, 0, 7, 9, 28, 9), box(1, 6, 7.5, 15, 28, 8.5)], coll: null };
  if (T(/^(farmland|dirt_path)$/)) return { parts: [box(0, 0, 0, 16, 15, 16)], full: false, coll: FULL };
  if (T(/^enchanting_table$/)) return { parts: [box(0, 0, 0, 16, 12, 16)] };
  if (T(/head$|skull$/)) return { parts: [box(4, 0, 4, 12, 8, 12)] };
  if (T(/^flower_pot$|^potted_|decorated_pot/)) return { parts: [box(5, 0, 5, 11, 6, 11), ...(T(/potted/) ? [box(6, 6, 6, 10, 12, 10)] : [])] };
  if (T(/candle$/)) return { parts: [box(7, 0, 7, 9, 6, 9)], coll: null, glow: p.lit === "true" };
  if (T(/campfire$/)) return { parts: [box(1, 0, 1, 15, 7, 15)], glow: p.lit !== "false" };
  if (T(/^cake$/)) return { parts: [box(1, 0, 1, 15, 8, 15)] };
  if (T(/^(anvil|chipped_anvil|damaged_anvil)$/)) return { parts: [box(2, 0, 2, 14, 4, 14), box(6, 4, 4, 10, 10, 12), box(3, 10, 0, 13, 16, 16)] };
  if (T(/^cauldron|_cauldron$/)) return { parts: [box(0, 3, 0, 16, 16, 16)], coll: FULL };
  if (T(/^hopper$/)) return { parts: [box(0, 10, 0, 16, 16, 16), box(4, 4, 4, 12, 10, 12)], coll: FULL };
  if (T(/^lectern$/)) return { parts: [box(0, 0, 0, 16, 2, 16), box(4, 2, 4, 12, 13, 12), box(0, 13, 0, 16, 16, 16)] };
  if (T(/^bell$/)) return { parts: [box(4, 4, 4, 12, 13, 12)] };
  if (T(/^stonecutter$/)) return { parts: [box(0, 0, 0, 16, 9, 16)] };
  if (T(/^daylight_detector$/)) return { parts: [box(0, 0, 0, 16, 6, 16)] };
  if (T(/^(repeater|comparator)$/)) return { parts: [box(0, 0, 0, 16, 2, 16)], coll: [[0, 0, 0, 16, 2, 16]] };
  if (T(/^brewing_stand$/)) return { parts: [box(7, 0, 7, 9, 14, 9), box(1, 0, 1, 15, 2, 15)] };
  if (T(/^conduit$/)) return { parts: [box(5, 5, 5, 11, 11, 11)], glow: true };
  if (T(/^cactus$/)) return { parts: [box(1, 0, 1, 15, 16, 15)] };
  if (T(/^scaffolding$/)) return { parts: [box(0, 14, 0, 16, 16, 16), box(0, 0, 0, 2, 14, 2), box(14, 0, 0, 16, 14, 2), box(0, 0, 14, 2, 14, 16), box(14, 0, 14, 16, 14, 16)], coll: [[0, 14, 0, 16, 16, 16]] };
  if (T(/^water$|^lava$|bubble_column/)) return { parts: [], liquid: true, coll: null, clear: id !== "lava", glow: id === "lava" };
  if (T(/^(cobweb|vine|glow_lichen|sculk_vein|lily_pad|kelp|kelp_plant|seagrass|tall_seagrass|sugar_cane|bamboo_sapling|sweet_berry_bush|nether_sprouts|hanging_roots|spore_blossom|small_dripleaf|cave_vines|cave_vines_plant|weeping_vines|weeping_vines_plant|twisting_vines|twisting_vines_plant|pink_petals|leaf_litter|wildflowers|frogspawn)$/))
    return plant(id === "lily_pad" || id === "pink_petals" || id === "leaf_litter" || id === "wildflowers" ? 1 : 14);
  if (T(/grass$|fern$|bush$|sapling$|_flower$|tulip|poppy|dandelion|orchid|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|wither_rose|rose_bush|peony|lilac|sunflower|torchflower|pitcher|mushroom$|_roots$|fungus$|_crop$|^wheat$|^carrots$|^potatoes$|^beetroots$|nether_wart|sweet_berry|dry_grass|firefly_bush|cactus_flower|short_|tall_/))
    return plant(T(/^tall_|rose_bush|peony|lilac|sunflower|large_fern|pitcher_plant/) ? 16 : 12);
  if (T(/amethyst_cluster|_bud$|pointed_dripstone/)) return { parts: [box(4, 0, 4, 12, 10, 12)], coll: null, glow: T(/amethyst/) };
  if (T(/^bamboo$/)) return { parts: [box(6, 0, 6, 10, 16, 10)] };
  if (T(/^lightning_rod$/)) return { parts: [box(7, 0, 7, 9, 16, 9)], coll: null };
  if (T(/glass/)) return { parts: [box(0, 0, 0, 16, 16, 16)], full: false, clear: true };
  if (T(/^(ice|slime_block|honey_block)$/)) return { parts: [box(0, 0, 0, 16, 16, 16)], full: false, clear: true };
  if (T(/leaves/)) return { parts: [box(0, 0, 0, 16, 16, 16)], full: true, leaves: true };
  return { parts: [box(0, 0, 0, 16, 16, 16)], full: true };
}
const oppositeOf = f => ({ north: "south", south: "north", east: "west", west: "east" }[f] || "north");
const axisOf = f => (f === "up" || f === "down" ? "y" : f === "east" || f === "west" ? "x" : "z");
function rotBoxPart(part, facing) { return box(...rotBox(part.box, facing)); }
function quarter(a, b, y0, y1) {               // the quarter of a block on sides a and b (north/south and east/west)
  const ns = [a, b].find(d => d === "north" || d === "south"), ew = [a, b].find(d => d === "east" || d === "west");
  const z = ns === "south" ? [8, 16] : [0, 8], x = ew === "east" ? [8, 16] : [0, 8];
  return [x[0], y0, z[0], x[1], y1, z[1]];
}
function connect(p, a, b, c, d, h = 16, rails, collH) {   // fences and pipes: a post in the middle and arms where they join
  const parts = [box(a, h === 16 && !rails ? a : 0, c, b, h === 16 && !rails ? b : h, d)];
  const on = k => p[k] === "true" || p[k] === "low" || p[k] === "tall";
  const arm = (dir, y0, y1, w0, w1) => {
    if (dir === "north") return [w0, y0, 0, w1, y1, c];
    if (dir === "south") return [w0, y0, d, w1, y1, 16];
    if (dir === "west") return [0, y0, w0, a, y1, w1];
    return [b, y0, w0, 16, y1, w1];
  };
  for (const dir of ["north", "south", "east", "west"]) {
    if (!on(dir)) continue;
    if (rails) for (const [y0, y1, w0, w1] of rails) parts.push(box(...arm(dir, y0, y1, w0 + 1, w1 - 1 > w0 + 1 ? w1 - 1 : w0 + 2)));
    else parts.push(box(...arm(dir, a, b, a, b)));
  }
  if (!rails) { for (const dir of ["up", "down"]) if (on(dir)) parts.push(box(a, dir === "up" ? b : 0, c, b, dir === "up" ? 16 : a, d)); }
  if (rails) {
    const coll = [[6, 0, 6, 10, collH, 10]];
    for (const dir of ["north", "south", "east", "west"]) if (on(dir)) coll.push(arm(dir, 0, collH, 6, 10));
    return { parts, coll };
  }
  return { parts, coll: null };
}
function wall(p) {
  const parts = [], coll = [];
  const post = p.up !== "false";
  if (post) parts.push(box(4, 0, 4, 12, 16, 12));
  for (const [dir, b] of [["north", [5, 0, 0, 11, 0, 8]], ["south", [5, 0, 8, 11, 0, 16]], ["west", [0, 0, 5, 8, 0, 11]], ["east", [8, 0, 5, 16, 0, 11]]]) {
    const v = p[dir];
    if (!v || v === "none" || v === "false") continue;
    const h = v === "tall" ? 16 : 14;
    parts.push(box(b[0], 0, b[2], b[3], h, b[5]));
  }
  if (!parts.length) parts.push(box(4, 0, 4, 12, 16, 12));
  for (const pt of parts) coll.push([pt.box[0], 0, pt.box[2], pt.box[3], 24, pt.box[5]]);
  return { parts, coll };
}
function pane(p, glass) {
  const parts = [box(7, 0, 7, 9, 16, 9)];
  for (const [dir, b] of [["north", [7, 0, 0, 9, 16, 7]], ["south", [7, 0, 9, 9, 16, 16]], ["west", [0, 0, 7, 7, 16, 9]], ["east", [9, 0, 7, 16, 16, 9]]])
    if (p[dir] === "true") parts.push(box(...b));
  if (parts.length === 1) parts.push(box(7, 0, 0, 9, 16, 16));      // a lone pane: a flat sheet
  return { parts, clear: !!glass, coll: parts.map(pt => pt.box) };
}
function doorish(id, p) {
  const open = p.open === "true";
  if (/trapdoor/.test(id)) {
    if (open) { const b = rotBox([0, 0, 13, 16, 16, 16], oppositeOf(p.facing)); return { parts: [box(...b)], coll: [b] }; }
    return p.half === "top" ? { parts: [box(0, 13, 0, 16, 16, 16)] } : { parts: [box(0, 0, 0, 16, 3, 16)] };
  }
  // Doors are thin panels on the side they face; open ones swing to the hinge side. You can't open doors in the
  // Hangout, so every door is walk-through (it's how you get into a build).
  let f = p.facing || "north";
  if (open) f = (p.hinge === "right" ? { north: "west", west: "south", south: "east", east: "north" } : { north: "east", east: "south", south: "west", west: "north" })[f];
  const b = rotBox([0, 0, 13, 16, 16, 16], oppositeOf(f));
  return { parts: [box(...b)], coll: null, door: true };
}
function ladder(facing) { const b = rotBox([0, 0, 13, 16, 16, 16], facing || "north"); return { parts: [box(...b)], coll: null }; }
function thinFacing(facing, t) {
  if (facing === "up" || facing === "down") return { parts: [box(0, 8 - t / 2, 0, 16, 8 + t / 2, 16)] };
  const b = rotBox([0, 0, 8 - t / 2, 16, 16, 8 + t / 2], facing || "north");
  return { parts: [box(...b)] };
}
function plant(h) { return { parts: [box(7.5, 0, 1, 8.5, h, 15), box(1, 0, 7.5, 15, h, 8.5)], coll: null, plant: true }; }

const looksCache = new Map();
/** How a palette entry looks and collides. */
export function lookOf(state) {
  let L = looksCache.get(state);
  if (L) return L;
  const { ns, id, p } = parseState(state);
  if (/^(air|cave_air|void_air|structure_void|barrier|light)$/.test(id)) L = { air: true, parts: [], coll: null, col: [0, 0, 0] };
  else {
    const S = shapeOf(ns, id, p);
    L = { parts: S.parts, full: !!S.full, clear: !!S.clear || (CLEAR.test(id) && !S.full), liquid: !!S.liquid, plant: !!S.plant, leaves: !!S.leaves,
      glow: S.glow ?? GLOW.test(id) ?? false, col: colourOf(ns, id), name: id };
    if (ns === "minecraft" && id === "redstone_lamp" && p.lit === "true") L.glow = true;
    if (/furnace|smoker/.test(id) && p.lit === "true") L.glow = false;
    if (L.liquid && id === "water" && p.level && p.level !== "0") L.flowing = true;
    L.coll = S.coll === undefined ? S.parts.filter(pt => pt.box).map(pt => pt.box) : S.coll;
    if (L.full) L.coll = FULL;
    if (L.clear && L.full) L.full = false;
    if (p.waterlogged === "true") L.wet = true;
  }
  looksCache.set(state, L);
  return L;
}

// ---- The model ---------------------------------------------------------------------------------------------------------
/** The server's vox model -> { sx, sy, sz, cells (Uint16Array, x then z then y), palette, looks } */
export function decode(vox) {
  const [sx, sy, sz] = vox.size;
  const bin = atob(vox.rle);
  const cells = new Uint16Array(sx * sy * sz);
  let p = 0, i = 0;
  const varint = () => { let v = 0, s = 0, b; do { b = bin.charCodeAt(p++); v += (b & 127) * 2 ** s; s += 7; } while (b & 128); return v; };
  while (p < bin.length && i < cells.length) {
    const id = varint(), n = varint();
    if (id) cells.fill(id, i, Math.min(cells.length, i + n));
    i += n;
  }
  const looks = vox.palette.map(lookOf);
  return { sx, sy, sz, cells, palette: vox.palette, looks, name: vox.name };
}

// Mesh building ----------------------------------------------------------------------------------------------------------
const FACES = [   // [normal, the four corners (in 0/1), shade]
  [[1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], 0.8],
  [[-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], 0.8],
  [[0, 1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], 1.0],
  [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], 0.62],
  [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], 0.9],
  [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], 0.9],
];
const AO = [0.52, 0.68, 0.84, 1];
class Buf {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.idx = []; this.n = 0; }
  quad(v, nrm, cols) {
    const b = this.n;
    for (let k = 0; k < 4; k++) { this.pos.push(v[k][0], v[k][1], v[k][2]); this.nor.push(nrm[0], nrm[1], nrm[2]); this.col.push(cols[k][0], cols[k][1], cols[k][2]); }
    // flip the split when the corner shading needs it, so dark corners don't streak
    const a0 = cols[0][0] + cols[2][0], a1 = cols[1][0] + cols[3][0];
    if (a0 >= a1) this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    else this.idx.push(b + 1, b + 2, b + 3, b + 1, b + 3, b);
    this.n += 4;
  }
  tri(v, nrm, c) {
    const b = this.n;
    for (let k = 0; k < 3; k++) { this.pos.push(v[k][0], v[k][1], v[k][2]); this.nor.push(nrm[0], nrm[1], nrm[2]); this.col.push(c[0], c[1], c[2]); }
    this.idx.push(b, b + 1, b + 2);
    this.n += 3;
  }
  geometry(THREE) {
    if (!this.n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Build the meshes (in block units, centred on x/z, bottom at 0). Returns { geos: [{ geo, kind }], lights: [{x, y, z, color}] }.
 *  kind: "solid" (lit), "clear" (see-through), "glow" (shines). Split into 32×32 columns so off-screen parts are skipped. */
export function buildGeometry(THREE, M, range) {
  const { sx, sy, sz, cells, looks } = M;
  // range (optional): only the blocks in columns x0 <= x < x1, z0 <= z < z1 (the Minecraft World redraws one chunk at a time)
  const X0 = range ? Math.max(0, range.x0) : 0, X1 = range ? Math.min(sx, range.x1) : sx;
  const Z0 = range ? Math.max(0, range.z0) : 0, Z1 = range ? Math.min(sz, range.z1) : sz;
  // A touch darker than the block's colour for lit blocks: the Hangout's lights are bright, and pale blocks (snow,
  // white concrete, quartz) would glare under the bloom on High graphics.
  const linear = looks.map(L => L.col.map(h => { const c = new THREE.Color(h), k = L.glow ? 1 : 0.8; return [c.r * k, c.g * k, c.b * k]; }));
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? 0 : cells[(y * sz + z) * sx + x]);
  const opaque = looks.map(L => L.full);
  const solidAt = (x, y, z) => opaque[at(x, y, z)];
  const ox = -sx / 2, oz = -sz / 2;
  const chunks = new Map();
  const bufOf = (x, z, kind) => {
    const key = `${x >> 5},${z >> 5},${kind}`;
    let b = chunks.get(key);
    if (!b) { b = new Buf(); b.kind = kind; chunks.set(key, b); }
    return b;
  };
  const glowAt = [];
  const jit = (x, y, z) => { let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791); h = (h ^ (h >>> 13)) >>> 0; return 0.88 + (h % 1000) / 1000 * 0.17; };
  const shadeC = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

  for (let y = 0; y < sy; y++) for (let z = Z0; z < Z1; z++) for (let x = X0; x < X1; x++) {
    const id = cells[(y * sz + z) * sx + x];
    if (!id) continue;
    const L = looks[id], C = linear[id];
    const kind = L.glow ? "glow" : L.clear || L.liquid ? "clear" : "solid";
    const buf = bufOf(x, z, kind);
    const j = L.glow ? 1 : jit(x, y, z);
    if (L.glow && glowAt.length < 4000) glowAt.push([x, y, z, L.col[1]]);
    if (L.full || L.liquid || (L.clear && L.parts.length === 1 && isFullBox(L.parts[0]))) {
      // A cube: draw only the faces you can see, with soft shading in the corners.
      for (let f = 0; f < 6; f++) {
        const [n, corners, sh] = FACES[f];
        const nb = at(x + n[0], y + n[1], z + n[2]);
        if (opaque[nb]) continue;
        if ((L.clear || L.liquid) && nb === id) continue;
        if (L.liquid && looks[nb].liquid) continue;
        const base = shadeC(C[f === 2 ? 0 : f === 3 ? 2 : 1], sh * j);
        const top = L.liquid && !looks[at(x, y + 1, z)].liquid ? 14 / 16 : 1;
        const vs = [], cs = [];
        for (const c of corners) {
          vs.push([x + c[0] + ox, y + (c[1] ? top : 0), z + c[2] + oz]);
          if (L.full) {
            // the two blocks beside this corner and the one diagonal to it, in the layer the face looks into
            const t = [c[0] * 2 - 1, c[1] * 2 - 1, c[2] * 2 - 1];
            const u = n[0] ? [0, t[1], 0] : [t[0], 0, 0], w = n[2] ? [0, t[1], 0] : n[1] ? [0, 0, t[2]] : [0, 0, t[2]];
            const px = x + n[0], py = y + n[1], pz = z + n[2];
            const s1 = solidAt(px + u[0], py + u[1], pz + u[2]) ? 1 : 0, s2 = solidAt(px + w[0], py + w[1], pz + w[2]) ? 1 : 0;
            const cn = solidAt(px + u[0] + w[0], py + u[1] + w[1], pz + u[2] + w[2]) ? 1 : 0;
            const ao = s1 && s2 ? 0 : 3 - (s1 + s2 + cn);
            cs.push(shadeC(base, AO[ao]));
          } else cs.push(base);
        }
        buf.quad(vs, n, cs);
      }
      continue;
    }
    for (const part of L.parts) {
      if (part.box) addBox(buf, part.box, x + ox, y, z + oz, C, j, (f, n) => {
        // skip a box face that sits flat against a full neighbour
        const b = part.box;
        const flush = (f === 0 && b[3] === 16) || (f === 1 && b[0] === 0) || (f === 2 && b[4] === 16) || (f === 3 && b[1] === 0) || (f === 4 && b[5] === 16) || (f === 5 && b[2] === 0);
        return flush && solidAt(x + n[0], y + n[1], z + n[2]);
      });
      else if (part.cyl) addCyl(buf, part.cyl, x + ox, y, z + oz, C, j);
    }
  }
  const geos = [];
  for (const b of chunks.values()) { const g = b.geometry(THREE); if (g) geos.push({ geo: g, kind: b.kind }); }
  // A few real lights from the brightest clusters of shining blocks.
  const buckets = new Map();
  for (const [x, y, z, col] of glowAt) {
    const k = `${Math.floor(x / 10)},${Math.floor(y / 10)},${Math.floor(z / 10)}`;
    const e = buckets.get(k) || { x: 0, y: 0, z: 0, n: 0, col };
    e.x += x; e.y += y; e.z += z; e.n++; buckets.set(k, e);
  }
  const lights = [...buckets.values()].sort((a, b) => b.n - a.n).slice(0, 6).map(e => ({ x: e.x / e.n + ox + 0.5, y: e.y / e.n + 0.5, z: e.z / e.n + oz + 0.5, color: e.col, n: e.n }));
  return { geos, lights };
}
const isFullBox = p => p.box && p.box[0] === 0 && p.box[1] === 0 && p.box[2] === 0 && p.box[3] === 16 && p.box[4] === 16 && p.box[5] === 16;

function addBox(buf, b, bx, by, bz, C, j, skip) {
  const s = 1 / 16;
  const x0 = bx + b[0] * s, y0 = by + b[1] * s, z0 = bz + b[2] * s, x1 = bx + b[3] * s, y1 = by + b[4] * s, z1 = bz + b[5] * s;
  for (let f = 0; f < 6; f++) {
    const [n, corners, sh] = FACES[f];
    if (skip && skip(f, n)) continue;
    const c = C[f === 2 ? 0 : f === 3 ? 2 : 1].map(v => v * sh * j);
    buf.quad(corners.map(k => [k[0] ? x1 : x0, k[1] ? y1 : y0, k[2] ? z1 : z0]), n, [c, c, c, c]);
  }
}
function addCyl(buf, cy, bx, by, bz, C, j) {
  const N = cy.r > 6 ? 16 : 10, s = 1 / 16;
  const [cx, cyy, cz] = cy.c.map(v => v * s);
  const r = cy.r * s, h = cy.len * s / 2;
  // a point on the cylinder in (along, angle) -> world
  const P = (t, a, rr = r) => {
    const u = Math.cos(a) * rr, v = Math.sin(a) * rr;
    if (cy.axis === "x") return [bx + cx + t, by + cyy + u, bz + cz + v];
    if (cy.axis === "z") return [bx + cx + u, by + cyy + v, bz + cz + t];
    return [bx + cx + u, by + cyy + t, bz + cz + v];
  };
  const nrm = a => { const u = Math.cos(a), v = Math.sin(a); return cy.axis === "x" ? [0, u, v] : cy.axis === "z" ? [u, v, 0] : [u, 0, v]; };
  const side = C[1].map(v => v * 0.85 * j), cap = C[0].map(v => v * j);
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2, am = (a0 + a1) / 2;
    const k = 0.8 + 0.2 * Math.abs(Math.cos(am));
    const c = side.map(v => v * k);
    buf.quad([P(-h, a0), P(-h, a1), P(h, a1), P(h, a0)], nrm(am), [c, c, c, c]);
    const ax = cy.axis === "x" ? [1, 0, 0] : cy.axis === "z" ? [0, 0, 1] : [0, 1, 0];
    const c0 = [bx + cx + (cy.axis === "x" ? h : 0), by + cyy + (cy.axis === "y" ? h : 0), bz + cz + (cy.axis === "z" ? h : 0)];
    const c1 = [bx + cx - (cy.axis === "x" ? h : 0), by + cyy - (cy.axis === "y" ? h : 0), bz + cz - (cy.axis === "z" ? h : 0)];
    buf.tri([c0, P(h, a1), P(h, a0)], ax, cap);
    buf.tri([c1, P(-h, a0), P(-h, a1)], ax.map(v => -v), cap);
  }
}

// ---- Walking around in it ---------------------------------------------------------------------------------------------
/** A collider for the Hangout engine. place() gives where the build is: { x, y, z, rot, scale } (world metres). */
export function makeCollider(M) {
  const { sx, sy, sz, cells, looks } = M;
  const coll = looks.map(L => (L.coll && L.coll.length ? L.coll.map(b => b.map(v => v / 16)) : null));
  const at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz ? 0 : cells[(y * sz + z) * sx + x]);
  const C = { x: 0, y: 0, z: 0, rot: 0, scale: 1, on: true };
  const BODY = 1.72;
  // world <-> block units (rotation in 90° steps, about +y as three.js does it)
  const toLocal = (wx, wz) => {
    const dx = wx - C.x, dz = wz - C.z, c = Math.cos(C.rot), s = Math.sin(C.rot);
    return [(dx * c - dz * s) / C.scale + sx / 2, (dx * s + dz * c) / C.scale + sz / 2];
  };
  const toWorld = (lx, lz) => {
    const ux = (lx - sx / 2) * C.scale, uz = (lz - sz / 2) * C.scale, c = Math.cos(C.rot), s = Math.sin(C.rot);
    return [C.x + ux * c + uz * s, C.z - ux * s + uz * c];
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /** Every collision box near (lx, lz) whose height overlaps [y0, y1] (block units). */
  function* near(lx, lz, r, y0, y1) {
    const cx0 = Math.floor(lx - r), cx1 = Math.floor(lx + r), cz0 = Math.floor(lz - r), cz1 = Math.floor(lz + r);
    const cy0 = Math.max(0, Math.floor(y0) - 1), cy1 = Math.min(sy - 1, Math.floor(y1));
    for (let cy = cy0; cy <= cy1; cy++) for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const bs = coll[at(cx, cy, cz)];
      if (!bs) continue;
      for (const b of bs) {
        const bot = cy + b[1], top = cy + b[4];
        if (top <= y0 || bot >= y1) continue;
        yield [cx + b[0], cz + b[2], cx + b[3], cz + b[5], bot, top];
      }
    }
  }
  C.collide = (x, z, y, stepUp, radius) => {
    if (!C.on) return [x, z];
    let [lx, lz] = toLocal(x, z);
    const r = radius / C.scale, y0 = (y - C.y + stepUp) / C.scale, y1 = (y - C.y + BODY) / C.scale;
    if (y1 < 0 || y0 > sy || lx < -r - 1 || lz < -r - 1 || lx > sx + r + 1 || lz > sz + r + 1) return [x, z];
    let moved = false;
    for (let pass = 0; pass < 3; pass++) {
      for (const [ax, az, bx, bz] of near(lx, lz, r, y0 + 1e-4, y1)) {
        const qx = clamp(lx, ax, bx), qz = clamp(lz, az, bz);
        const dx = lx - qx, dz = lz - qz, d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        moved = true;
        if (d2 > 1e-10) { const d = Math.sqrt(d2); lx = qx + dx / d * r; lz = qz + dz / d * r; }
        else {
          const opts = [[ax - r - lx, 0], [bx + r - lx, 0], [0, az - r - lz], [0, bz + r - lz]];
          opts.sort((p, q) => Math.abs(p[0] + p[1]) - Math.abs(q[0] + q[1]));
          lx += opts[0][0]; lz += opts[0][1];
        }
      }
    }
    return moved ? toWorld(lx, lz) : [x, z];
  };
  /** The highest thing under you that's no higher than y (world metres), or -Infinity. */
  C.groundAt = (x, z, y, m) => {
    if (!C.on) return -Infinity;
    const [lx, lz] = toLocal(x, z);
    const r = (m ?? 0.18) / C.scale, ly = (y - C.y) / C.scale + 1e-3;
    if (ly < 0 || lx < -1 || lz < -1 || lx > sx + 1 || lz > sz + 1) return -Infinity;
    let best = -Infinity;
    for (let cy = Math.min(sy - 1, Math.floor(ly)); cy >= 0; cy--) {
      for (let cz = Math.floor(lz - r); cz <= Math.floor(lz + r); cz++) for (let cx = Math.floor(lx - r); cx <= Math.floor(lx + r); cx++) {
        const bs = coll[at(cx, cy, cz)];
        if (!bs) continue;
        for (const b of bs) {
          const top = cy + b[4];
          if (top > ly || top <= best) continue;
          if (lx + r < cx + b[0] || lx - r > cx + b[3] || lz + r < cz + b[2] || lz - r > cz + b[5]) continue;
          best = top;
        }
      }
      if (best > -Infinity && best >= cy) break;
    }
    return best === -Infinity ? best : C.y + best * C.scale;
  };
  /** The lowest thing above your head when you're at y, or Infinity. */
  C.ceilingAt = (x, z, y, radius) => {
    if (!C.on) return Infinity;
    const [lx, lz] = toLocal(x, z);
    const r = (radius ?? 0.3) / C.scale * 0.8, ly = (y - C.y + 0.6) / C.scale;
    if (lx < -1 || lz < -1 || lx > sx + 1 || lz > sz + 1) return Infinity;
    let low = Infinity;
    for (const [ax, az, bx, bz, bot] of near(lx, lz, r, ly, sy + 1)) {
      if (bot < ly || bot >= low) continue;
      if (lx + r < ax || lx - r > bx || lz + r < az || lz - r > bz) continue;
      low = bot;
    }
    return low === Infinity ? low : C.y + low * C.scale;
  };
  /** How far a ray from p along unit dir d goes before it hits a solid block (world metres), up to far. */
  C.ray = (p, d, far) => {
    if (!C.on) return far;
    const step = Math.min(0.2, C.scale * 0.25);
    for (let t = 0.3; t < far; t += step) {
      const wx = p.x + d.x * t, wy = p.y + d.y * t, wz = p.z + d.z * t;
      const [lx, lz] = toLocal(wx, wz), ly = (wy - C.y) / C.scale;
      const L = looks[at(Math.floor(lx), Math.floor(ly), Math.floor(lz))];
      if (L && (L.full || (L.coll && L.coll.length && !L.plant && L.parts.length && L.coll[0][4] - L.coll[0][1] >= 12))) return t;
    }
    return far;
  };
  return C;
}

/** How many bottom layers are solid ground (mostly filled): the Hangout sinks those under its floor, so you walk
 *  straight onto the build instead of climbing onto its base. */
export function groundLayers(M) {
  const { sx, sy, sz, cells, looks } = M;
  // Only natural ground counts (grass, dirt, stone, sand...), and only layers that are nearly all filled: a house's
  // plank floor stays above the Hangout's floor.
  const ground = looks.map(L => L.full && /^(grass_block|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|dirt_path|farmland|mud|clay|sand|red_sand|gravel|stone|deepslate|tuff|andesite|diorite|granite|calcite|netherrack|end_stone|snow_block|sandstone|red_sandstone|terracotta|bedrock|moss_block|.*_ore|.*concrete_powder)$/.test(L.name || ""));
  let k = 0;
  for (let y = 0; y < sy - 1; y++) {
    let n = 0, g = 0;
    for (let i = y * sx * sz, e = i + sx * sz; i < e; i++) { const L = looks[cells[i]]; if (L.full) { n++; if (ground[cells[i]]) g++; } }
    if (n / (sx * sz) < 0.9 || g < n * 0.6) break;
    k = y + 1;
  }
  return k;
}
