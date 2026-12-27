// How each Minecraft block looks in the world viewer. No game textures are used (they belong to Mojang): every block
// is drawn in its own average colour, with shading, ambient occlusion and the game's stored light doing the rest,
// like a hand-painted model of the world.
//
// blockInfo("minecraft:oak_stairs[facing=east,half=bottom]") ->
//   { shape, boxes, top, side, bottom, opaque, pass, collide, label }
//     shape    "none" (not drawn), "cube" (full block), "boxes" (a few boxes, sizes in 1/16ths), "cross" (plants),
//              "liquid" (water / lava: lowered top face)
//     top/side/bottom  colours as 0xRRGGBB
//     opaque   a full solid cube: it hides the faces of blocks touching it
//     pass     0 drawn with the solid blocks, 1 see-through (glass, ice), 2 water
//     collide  how tall the block is for walking (0 = walk through it)
//     label    "Oak Stairs" for the "looking at" line

// ---- Colours ---------------------------------------------------------------------------------------------------------
const DYES = {
  white: [0xe9ecec, 0xcfd5d6, 0xd1b2a1], orange: [0xf07613, 0xe06100, 0xa15325], magenta: [0xbd44b3, 0xa9309f, 0x95586c],
  light_blue: [0x3aafd9, 0x2389c6, 0x716c89], yellow: [0xf8c527, 0xf0af15, 0xba8523], lime: [0x70b919, 0x5ea818, 0x677534],
  pink: [0xed8dac, 0xd5658e, 0xa14e4e], gray: [0x3e4447, 0x36393d, 0x392a23], light_gray: [0x8e8e86, 0x7d7d73, 0x876a61],
  cyan: [0x158991, 0x157788, 0x565b5b], purple: [0x792aac, 0x64209c, 0x764656], blue: [0x35399d, 0x2c2e8f, 0x4a3b5b],
  brown: [0x724728, 0x603b1f, 0x4d3323], green: [0x546d1b, 0x495b24, 0x4c532a], red: [0xa12722, 0x8e2020, 0x8f3d2e],
  black: [0x141519, 0x080a0f, 0x251610],
};
const WOOD = {           // planks, log bark, leaves
  oak: [0xa2834f, 0x6d5532, 0x4f8a2c], spruce: [0x735531, 0x3a2511, 0x3d5e3d], birch: [0xc0af79, 0xd8d7d2, 0x6a8f42],
  jungle: [0xa07351, 0x554419, 0x3f8a1d], acacia: [0xa85a32, 0x676157, 0x5a8a22], dark_oak: [0x42301a, 0x3c2e1a, 0x3c6a1c],
  mangrove: [0x773631, 0x543b26, 0x5a8a2c], cherry: [0xe2b2ac, 0x361a1e, 0xe9b4cf], bamboo: [0xc4af52, 0x8a9a2c, 0x6a8f2a],
  crimson: [0x653147, 0x5c1a1e, 0x8a1c1c], warped: [0x2b6963, 0x3a3a4c, 0x167e86], pale_oak: [0xe4dad8, 0x5d5654, 0x8a8f84],
};
const C = {
  stone: 0x7d7d7d, cobblestone: 0x7a7a7a, mossy_cobblestone: 0x6e7a5e, stone_bricks: 0x7a7979, mossy_stone_bricks: 0x737a65,
  cracked_stone_bricks: 0x767574, chiseled_stone_bricks: 0x777676, smooth_stone: 0x9f9f9f, stone_brick: 0x7a7979, brick: 0x976253,
  bricks: 0x976253, mud_bricks: 0x8a6a4f, packed_mud: 0x8e6b50, deepslate: 0x505053, cobbled_deepslate: 0x4d4d50,
  polished_deepslate: 0x484849, deepslate_bricks: 0x464646, deepslate_tiles: 0x363637, chiseled_deepslate: 0x363636,
  reinforced_deepslate: 0x5a5e5a, granite: 0x956756, polished_granite: 0x9a6a59, diorite: 0xbcbcbc, polished_diorite: 0xc1c1c3,
  andesite: 0x888889, polished_andesite: 0x848786, tuff: 0x6c6d66, polished_tuff: 0x626862, tuff_bricks: 0x62675f,
  calcite: 0xdfe0dc, dripstone_block: 0x866b5c, pointed_dripstone: 0x866b5c, sandstone: 0xd8cb9b, smooth_sandstone: 0xe0d6aa,
  cut_sandstone: 0xd9cd9e, chiseled_sandstone: 0xd8ca9b, red_sandstone: 0xb5621f, smooth_red_sandstone: 0xb5621f,
  cut_red_sandstone: 0xbd6a24, sand: 0xdbcfa3, red_sand: 0xbe6621, suspicious_sand: 0xd8cc9f, gravel: 0x857f7e,
  suspicious_gravel: 0x827d7b, dirt: 0x866043, coarse_dirt: 0x77553b, rooted_dirt: 0x90674c, mud: 0x3c393d, clay: 0xa0a6b3,
  farmland: 0x52341a, dirt_path: 0x947a41, podzol: 0x5b3f19, mycelium: 0x6f6265, snow: 0xf9fefe, snow_block: 0xf9fefe,
  powder_snow: 0xf8fdfd, ice: 0x91b7fd, packed_ice: 0x8db4fa, blue_ice: 0x74a8fd, frosted_ice: 0x8cb4fa, obsidian: 0x0f0a18,
  crying_obsidian: 0x21093a, bedrock: 0x555555, netherrack: 0x6f3634, nether_bricks: 0x2d1619, nether_brick: 0x2d1619,
  red_nether_bricks: 0x460709, red_nether_brick: 0x460709, cracked_nether_bricks: 0x2a1418, chiseled_nether_bricks: 0x2f171b,
  soul_sand: 0x513e32, soul_soil: 0x4b3a2f, glowstone: 0xd8b26a, basalt: 0x49484d, polished_basalt: 0x5a595e,
  smooth_basalt: 0x48484e, blackstone: 0x2a2328, polished_blackstone: 0x35303a, polished_blackstone_bricks: 0x302a31,
  gilded_blackstone: 0x382b26, nether_wart_block: 0x732a2b, warped_wart_block: 0x167e86, shroomlight: 0xf09a4c,
  crimson_nylium: 0x852020, warped_nylium: 0x2b7265, magma_block: 0x8e3f1f, end_stone: 0xdbde9e, end_stone_bricks: 0xdae0a2,
  end_stone_brick: 0xdae0a2, purpur_block: 0xa77aa7, purpur_pillar: 0xab81ab, purpur: 0xa77aa7, quartz_block: 0xebe5de,
  quartz: 0xebe5de, smooth_quartz: 0xebe5de, quartz_bricks: 0xeae5dd, quartz_pillar: 0xebe6e0, chiseled_quartz_block: 0xe7e2da,
  prismarine: 0x63a29c, prismarine_bricks: 0x63ab9e, prismarine_brick: 0x63ab9e, dark_prismarine: 0x345c4c,
  sea_lantern: 0xacc8be, copper_block: 0xc06c50, copper: 0xc06c50, cut_copper: 0xbf6b51, exposed_copper: 0xa17e68,
  exposed_cut_copper: 0x9b7a65, weathered_copper: 0x6c996e, weathered_cut_copper: 0x6d9170, oxidized_copper: 0x52a284,
  oxidized_cut_copper: 0x4f9a7f, iron_block: 0xdcdcdc, gold_block: 0xf6d03d, diamond_block: 0x62ede4, emerald_block: 0x2acb57,
  lapis_block: 0x1f438c, redstone_block: 0xaf1906, coal_block: 0x101010, netherite_block: 0x423d3f, amethyst_block: 0x8562bf,
  budding_amethyst: 0x84609e, raw_iron_block: 0xa6876b, raw_gold_block: 0xdda92e, raw_copper_block: 0x9a6a4f,
  coal_ore: 0x6f6f6f, iron_ore: 0x8f8580, copper_ore: 0x7e7f75, gold_ore: 0x8e8a6a, redstone_ore: 0x8f6b6b, lapis_ore: 0x69769a,
  diamond_ore: 0x7e9e9e, emerald_ore: 0x75917c, nether_gold_ore: 0x73402f, nether_quartz_ore: 0x75413e, ancient_debris: 0x5e4239,
  glass: 0xc0d8de, tinted_glass: 0x2c2731, sponge: 0xc3c04a, wet_sponge: 0xaaaa3f, melon: 0x70921f, pumpkin: 0xc67718,
  carved_pumpkin: 0xc67718, jack_o_lantern: 0xd78a1e, hay_block: 0xa68b0c, bookshelf: 0x6b5a3a, chiseled_bookshelf: 0x6b5a3a,
  crafting_table: 0x7b5a39, furnace: 0x6f6f6f, blast_furnace: 0x6b6a6a, smoker: 0x6b5e4c, chest: 0x9c6e2b,
  trapped_chest: 0x9c6e2b, ender_chest: 0x253537, barrel: 0x8a6638, cactus: 0x5c8b2e, moss_block: 0x596d2d, moss_carpet: 0x596d2d,
  sculk: 0x0c1d24, sculk_catalyst: 0x0f2026, sculk_sensor: 0x07454f, slime_block: 0x6fc05b, honey_block: 0xfbb931,
  honeycomb_block: 0xe59420, bone_block: 0xe5e1cf, dried_kelp_block: 0x323b27, target: 0xe2aa9e, tnt: 0xb2402f,
  note_block: 0x5a3a28, jukebox: 0x5e3f2d, redstone_lamp: 0x5f3a1f, beacon: 0x75dcd7, spawner: 0x243444, lodestone: 0x77777b,
  respawn_anchor: 0x2b1e4c, cauldron: 0x4a4a4c, anvil: 0x454545, hopper: 0x464646, enchanting_table: 0x5f2c33,
  lectern: 0xae8a51, loom: 0x8e7656, cartography_table: 0x695243, fletching_table: 0xc5b67e, smithing_table: 0x3a3a44,
  stonecutter: 0x7b7672, grindstone: 0x8b8b8b, composter: 0x76552d, beehive: 0xb6935a, bee_nest: 0xc8a14a, dispenser: 0x6f6f6f,
  dropper: 0x6f6f6f, observer: 0x5e5e5e, piston: 0x9a8a6a, sticky_piston: 0x8a9a6a, daylight_detector: 0x82745f,
  terracotta: 0x985e43, mushroom_stem: 0xcbc4b9, brown_mushroom_block: 0x957051, red_mushroom_block: 0xc82e2d,
  water: 0x3f76e4, lava: 0xd4590f, bubble_column: 0x3f76e4, kelp_plant: 0x56892f, kelp: 0x56892f, seagrass: 0x4a8a2a,
  tall_seagrass: 0x4a8a2a, sea_pickle: 0x6a7a2a, lily_pad: 0x2a7a2a, grass: 0x6f9e3d, short_grass: 0x6f9e3d, tall_grass: 0x6f9e3d,
  fern: 0x5f8e3d, large_fern: 0x5f8e3d, dead_bush: 0x7a5a2a, dandelion: 0xe1d12c, poppy: 0xc22c1e, blue_orchid: 0x2ab6e9,
  allium: 0xb880e8, azure_bluet: 0xd8e0e8, red_tulip: 0xc22c1e, orange_tulip: 0xe07a1e, white_tulip: 0xe8ece8,
  pink_tulip: 0xe8a8c8, oxeye_daisy: 0xe8e8d8, cornflower: 0x4a6fcf, lily_of_the_valley: 0xecf0f0, wither_rose: 0x2a2a1a,
  sunflower: 0xe9bf27, rose_bush: 0xad2b1f, lilac: 0xc8a1c9, peony: 0xe7b7d8, torchflower: 0xe28a3a, pink_petals: 0xf0a8c8,
  sugar_cane: 0x94c065, bamboo_stalk: 0x6a8f2a, wheat: 0xb59a3a, carrots: 0x5f9a2a, potatoes: 0x5f9a2a, beetroots: 0x6a8a3a,
  sweet_berry_bush: 0x3d6a2a, brown_mushroom: 0x9a7156, red_mushroom: 0xc83a32, crimson_fungus: 0x8a2c22, warped_fungus: 0x1a8a7a,
  crimson_roots: 0x8a1c3a, warped_roots: 0x1a8a7a, nether_sprouts: 0x1a9a8a, weeping_vines: 0x8a1c1c, twisting_vines: 0x1a8a7a,
  nether_wart: 0x8a1c1c, cobweb: 0xdcdcdc, torch: 0xffd85a, wall_torch: 0xffd85a, soul_torch: 0x6ae0e8, soul_wall_torch: 0x6ae0e8,
  redstone_torch: 0xd8201a, redstone_wall_torch: 0xd8201a, lantern: 0xd9a44f, soul_lantern: 0x5ac8d0, campfire: 0xe8902a,
  soul_campfire: 0x5ac8d0, end_rod: 0xf0ecdc, chain: 0x3c4250, iron_chain: 0x3c4250, iron_bars: 0x6a6a6a,
  lightning_rod: 0xc06c50, flower_pot: 0x7a4430, candle: 0xe8d8b0, ladder: 0x8a6838, vine: 0x3f7a1d, glow_lichen: 0x6a7a6a,
  rail: 0x7b6a4f, powered_rail: 0x9a7a3a, detector_rail: 0x7b6a5f, activator_rail: 0x7b5a4f, redstone_wire: 0x8a0000,
  azalea: 0x5d7a2e, flowering_azalea: 0x6f7c3a, big_dripleaf: 0x5a8a2a, small_dripleaf: 0x5a8a2a, spore_blossom: 0xd860a0,
  hanging_roots: 0x8a6a5a, cave_vines: 0x5a7a2a, cave_vines_plant: 0x5a7a2a, mangrove_roots: 0x4a3b26,
  muddy_mangrove_roots: 0x463a2e, cake: 0xe8d8c8, bed: 0xa12722, scaffolding: 0xae8a4e, conduit: 0x9a8a6a,
  dragon_egg: 0x0c0910, end_portal_frame: 0x5b7a6a, end_portal: 0x0a0a14, nether_portal: 0x5a1ab4, structure_block: 0x56495a,
  command_block: 0xb08770, decorated_pot: 0x8a4f3a, crafter: 0x6f6464, trial_spawner: 0x2a3a44, vault: 0x3a4650,
  heavy_core: 0x4a4e58, resin_block: 0xd9631a, resin_bricks: 0xc9561a, creaking_heart: 0x4f4a48, pale_moss_block: 0x6c7268,
  pale_moss_carpet: 0x6c7268, bamboo_block: 0x8a9a2c, bamboo_mosaic: 0xbea84c, sculk_vein: 0x0c2a30,
};

// Faces of blocks whose top looks different from their sides
const TOP = {
  grass_block: [0x7cb45a, 0x866043], podzol: [0x5b3f19, 0x866043], mycelium: [0x6f6265, 0x866043], crimson_nylium: [0x852020, 0x6f3634],
  warped_nylium: [0x2b7265, 0x6f3634], hay_block: [0xa68b0c, 0xa68b0c], bookshelf: [0xa2834f, 0x6b5a3a], tnt: [0xa8a8a8, 0xb2402f],
  pumpkin: [0xc67718, 0xc67718], melon: [0x9aa82a, 0x70921f], cactus: [0x5c8b2e, 0x5c8b2e], crafting_table: [0x9a6e3e, 0x7b5a39],
  barrel: [0x8a6638, 0x6e5030], sandstone: [0xe0d6aa, 0xd8cb9b], red_sandstone: [0xbd6a24, 0xb5621f], snow: [0xf9fefe, 0xf9fefe],
  dried_kelp_block: [0x323b27, 0x3a4a2a], basalt: [0x505055, 0x49484d], quartz_pillar: [0xebe6e0, 0xebe6e0],
};

const AIR = new Set(["air", "cave_air", "void_air", "structure_void", "barrier", "light", "moving_piston", "piston_head",
  "fire", "soul_fire", "tripwire", "tripwire_hook", "string"]);
const CROSS = /(^|_)(sapling|flower|tulip|orchid|allium|bluet|daisy|cornflower|lily_of_the_valley|wither_rose|dandelion|poppy|mushroom|fungus|roots|sprouts|bush|grass|fern|seagrass|kelp|kelp_plant|sugar_cane|wheat|carrots|potatoes|beetroots|pumpkin_stem|melon_stem|attached_pumpkin_stem|attached_melon_stem|nether_wart|cobweb|sunflower|rose_bush|lilac|peony|torchflower|pitcher_plant|pitcher_crop|weeping_vines|twisting_vines|weeping_vines_plant|twisting_vines_plant|cave_vines|cave_vines_plant|hanging_roots|spore_blossom|bamboo|bamboo_sapling|sweet_berry_bush|propagule|dripleaf|eyeblossom|leaf_litter|bush|firefly_bush|cactus_flower|wildflowers|short_dry_grass|tall_dry_grass)$/;
const SKIP = /(_sign|_wall_sign|_hanging_sign|_banner|_wall_banner|_button|redstone_wire|^lever|tripwire|_head|_skull|_wall_head|_wall_skull|^item_frame|painting|_coral_fan|_coral_wall_fan|^vine$|glow_lichen|sculk_vein|^resin_clump$|^frogspawn$)/;

// ---- Name -> colour -------------------------------------------------------------------------------------------------
function colourOf(n) {
  if (C[n] != null) return C[n];
  if (TOP[n]) return TOP[n][1];
  // dyed things: white_wool, red_stained_glass_pane, lime_concrete_powder, blue_terracotta, cyan_bed, ...
  for (const d of Object.keys(DYES).sort((a, b) => b.length - a.length)) {
    if (!n.startsWith(d + "_")) continue;
    const rest = n.slice(d.length + 1);
    if (/terracotta/.test(rest)) return DYES[d][2];
    if (/concrete/.test(rest)) return DYES[d][1];
    return DYES[d][0];
  }
  // woods: oak_planks, spruce_log, stripped_birch_wood, jungle_leaves, dark_oak_stairs, crimson_stem, ...
  const bare = n.replace(/^stripped_/, "");
  for (const w of Object.keys(WOOD).sort((a, b) => b.length - a.length)) {
    if (!bare.startsWith(w + "_")) continue;
    const rest = bare.slice(w.length + 1);
    if (/leaves/.test(rest)) return WOOD[w][2];
    if (/^(log|wood|stem|hyphae|block)$/.test(rest)) return n.startsWith("stripped_") ? WOOD[w][0] : WOOD[w][1];
    return WOOD[w][0];
  }
  // shapes made of a material: stone_brick_stairs, cobblestone_wall, waxed_cut_copper_slab, polished_andesite_stairs ...
  let base = n.replace(/^(waxed_|infested_|potted_|chipped_|damaged_)/, "")
    .replace(/_(stairs|slab|wall|fence_gate|fence|pressure_plate|trapdoor|door|carpet|pane|bars|grate|bulb)$/, "");
  if (base !== n) { if (C[base] != null) return C[base]; if (C[base + "s"] != null) return C[base + "s"]; if (C[base + "_block"] != null) return C[base + "_block"]; return colourOf(base); }
  if (n.startsWith("deepslate_") && /_ore$/.test(n)) return 0x5a5a5f;
  if (/_ore$/.test(n)) return C.stone;
  if (/coral/.test(n)) return /dead/.test(n) ? 0x847d78 : /tube/.test(n) ? 0x3157d6 : /brain/.test(n) ? 0xcf5ba4 : /bubble/.test(n) ? 0xa618a2 : /fire/.test(n) ? 0xa42a2c : 0xd8c845;
  if (/shulker_box/.test(n)) return 0x8b5f8b;
  if (/candle/.test(n)) return C.candle;
  if (/glass/.test(n)) return C.glass;
  if (/copper/.test(n)) return C.copper;
  return guess(n);
}

// ---- Blocks we don't know (mostly from mods) --------------------------------------------------------------------------
// A guess from the words in the name, so a modpack world isn't a field of grey. Plants also draw as plants (PLANTISH).
const PLANTISH = /(grass|flower|daisy|bush|fern|sprout|weed|bloom|blossom|petal|clover|reed|hyssop|fireweed|plant|crop|shrub|tulip|lily|rose|poppy|orchid|lavender|aster|violet|iris|sapling|seedling|mushroom|fungus|vine|cattail|bluebell|lupine|sage|thistle|herb|tall_|_flower)/;
function guess(n) {
  if (/leaves|leaf/.test(n)) return 0x4f8a2c;
  if (/(^|_)(grass|fern|reed|clover|sprout|weed|shrub|bush|herb|cattail)/.test(n)) return 0x6f9e3d;
  if (PLANTISH.test(n)) {                                   // flowers: a bright colour that stays the same per name
    const hues = [0xe1d12c, 0xc22c1e, 0x9a6ad8, 0xe8e8d8, 0xe07a1e, 0x4a6fcf, 0xe8a8c8];
    let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return hues[h % hues.length];
  }
  if (/ore/.test(n)) return /deepslate/.test(n) ? 0x5a5a5f : /nether/.test(n) ? 0x73403a : C.stone;
  if (/log|stem|bark|wood(?!en)/.test(n)) return 0x6d5532;
  if (/plank|wooden|timber|board/.test(n)) return 0xa2834f;
  if (/sand/.test(n)) return C.sand;
  if (/dirt|soil|mud|loam/.test(n)) return C.dirt;
  if (/gravel/.test(n)) return C.gravel;
  if (/snow/.test(n)) return C.snow;
  if (/ice/.test(n)) return C.ice;
  if (/glass/.test(n)) return C.glass;
  if (/brick/.test(n)) return C.bricks;
  if (/stone|rock|cobble|slate|basalt|marble|granite|limestone|kivi/.test(n)) return C.stone;
  if (/water/.test(n)) return C.water;
  if (/lava|magma/.test(n)) return C.lava;
  if (/iron|steel|machine|frame|casing|pipe|cable|conduit/.test(n)) return 0x9a9da3;
  if (/gold/.test(n)) return C.gold_block;
  if (/copper/.test(n)) return C.copper;
  return 0x8a8a8a;
}

function shade(c, k) {
  const r = Math.min(255, ((c >> 16) & 255) * k), g = Math.min(255, ((c >> 8) & 255) * k), b = Math.min(255, (c & 255) * k);
  return (r << 16) | (g << 8) | b;
}

// ---- State string -> shape --------------------------------------------------------------------------------------------
const box = (x0, y0, z0, x1, y1, z1) => [x0, y0, z0, x1, y1, z1];
function props(state) {
  const out = {};
  const i = state.indexOf("[");
  if (i < 0) return out;
  for (const kv of state.slice(i + 1, -1).split(",")) { const [k, v] = kv.split("="); out[k] = v; }
  return out;
}
/** A thin slab against one side of the block (doors, open trapdoors, ladders). */
function against(facing, t) {
  switch (facing) {
    case "north": return box(0, 0, 16 - t, 16, 16, 16);
    case "south": return box(0, 0, 0, 16, 16, t);
    case "west": return box(16 - t, 0, 0, 16, 16, 16);
    default: return box(0, 0, 0, t, 16, 16);              // east
  }
}
function stairBoxes(p) {
  const top = p.half === "top";
  const slab = top ? box(0, 8, 0, 16, 16, 16) : box(0, 0, 0, 16, 8, 16);
  const y0 = top ? 0 : 8, y1 = top ? 8 : 16;
  // the raised half sits on the side the stairs face away from the climber: "facing" is the back
  const back = { north: box(0, y0, 0, 16, y1, 8), south: box(0, y0, 8, 16, y1, 16), west: box(0, y0, 0, 8, y1, 16), east: box(8, y0, 0, 16, y1, 16) };
  return [slab, back[p.facing] || back.north];
}
function postBoxes(p, w, h, arm, armH) {
  const a = 8 - w / 2, b = 8 + w / 2, out = [box(a, 0, a, b, h, b)];
  const lo = 8 - arm / 2, hi = 8 + arm / 2;
  const on = v => v && v !== "false" && v !== "none";
  if (on(p.north)) out.push(box(lo, armH[0], 0, hi, armH[1], a));
  if (on(p.south)) out.push(box(lo, armH[0], b, hi, armH[1], 16));
  if (on(p.west)) out.push(box(0, armH[0], lo, a, armH[1], hi));
  if (on(p.east)) out.push(box(b, armH[0], lo, 16, armH[1], hi));
  return out;
}

const pretty = n => n.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

export function blockInfo(state) {
  const full = state.replace(/^minecraft:/, "");
  const name = full.split("[")[0];
  const ns = name.includes(":");                         // a modded block: "create:shaft"
  const n = ns ? name.split(":")[1] : name;
  const p = props(full);
  const info = { shape: "cube", boxes: null, opaque: true, pass: 0, collide: 1, label: pretty(n) };
  const col = colourOf(n);
  const t = TOP[n];
  info.top = t ? t[0] : col; info.side = col; info.bottom = t && n === "grass_block" ? 0x866043 : col;
  if (/_log$|_wood$|_stem$|_hyphae$|^basalt$|^polished_basalt$|_pillar$|^bone_block$|^hay_block$|^bamboo_block$/.test(n)) {
    const w = Object.keys(WOOD).find(k => n.replace(/^stripped_/, "").startsWith(k + "_"));
    if (w && /_log$|_stem$/.test(n)) { info.top = n.startsWith("stripped_") ? shade(WOOD[w][0], 0.9) : WOOD[w][0]; }
    if (p.axis === "x" || p.axis === "z") info.axis = p.axis;              // logs lying down: their "top" faces sideways
  }

  if (AIR.has(n)) return { ...info, shape: "none", opaque: false, collide: 0 };
  if (SKIP.test(n)) return { ...info, shape: "none", opaque: false, collide: 0 };
  if (n === "water" || n === "bubble_column") return { ...info, shape: "liquid", opaque: false, pass: 2, collide: 0, level: +p.level || 0 };
  if (n === "lava") return { ...info, shape: "liquid", opaque: false, pass: 0, collide: 0, level: +p.level || 0, lava: true };
  if (/glass$|^ice$|^frosted_ice$|^slime_block$|^honey_block$/.test(n) && !/pane/.test(n)) return { ...info, opaque: false, pass: 1 };
  if (/leaves$/.test(n)) return { ...info, leaves: true };
  if (p.waterlogged === "true") info.wet = true;

  // flat things you walk over
  if (/_carpet$/.test(n)) return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 1, 16)], opaque: false, collide: 0 };
  if (n === "snow") { const h = 2 * (+p.layers || 1); return h >= 16 ? info : { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, h, 16)], opaque: false, collide: h > 4 ? h / 16 : 0 }; }
  if (/pressure_plate$/.test(n)) return { ...info, shape: "boxes", boxes: [box(1, 0, 1, 15, 1, 15)], opaque: false, collide: 0 };
  if (/rail$/.test(n)) return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 1, 16)], opaque: false, collide: 0 };
  if (n === "lily_pad" || n === "pink_petals" || n === "leaf_litter" || n === "wildflowers") return { ...info, shape: "boxes", boxes: [box(1, 0, 1, 15, 1, 15)], opaque: false, collide: 0 };
  if (n === "farmland" || n === "dirt_path") return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 15, 16)], opaque: false, top: n === "farmland" ? 0x4a2c12 : 0x9a8048 };
  if (n === "daylight_detector") return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 6, 16)], opaque: false, collide: 0.4 };

  if (/_slab$/.test(n)) {
    if (p.type === "double") return info;
    return { ...info, shape: "boxes", boxes: [p.type === "top" ? box(0, 8, 0, 16, 16, 16) : box(0, 0, 0, 16, 8, 16)], opaque: false, collide: p.type === "top" ? 1 : 0.5 };
  }
  if (/_stairs$/.test(n)) return { ...info, shape: "boxes", boxes: stairBoxes(p), opaque: false, collide: p.half === "top" ? 1 : 0.5 };
  if (/_fence$/.test(n)) return { ...info, shape: "boxes", boxes: postBoxes(p, 4, 16, 2, [6, 15]), opaque: false, collide: 1.5 };
  if (/_wall$/.test(n)) return { ...info, shape: "boxes", boxes: postBoxes(p, 8, p.up === "false" ? 14 : 16, 6, [0, 14]), opaque: false, collide: 1.5 };
  if (/_pane$|^iron_bars$/.test(n)) return { ...info, shape: "boxes", boxes: postBoxes(p, 2, 16, 2, [0, 16]), opaque: false, pass: /glass/.test(n) ? 1 : 0, collide: 1 };
  if (/_fence_gate$/.test(n)) {
    if (p.open === "true") return { ...info, shape: "none", opaque: false, collide: 0 };
    const ns_ = p.facing === "north" || p.facing === "south";
    return { ...info, shape: "boxes", boxes: [ns_ ? box(0, 5, 7, 16, 15, 9) : box(7, 5, 0, 9, 15, 16)], opaque: false, collide: 1.5 };
  }
  if (/_door$/.test(n)) {
    // a closed door sits against the side it faces; an open one swings to its hinge side
    let f = p.facing || "north";
    if (p.open === "true") {
      const turn = { north: ["west", "east"], south: ["east", "west"], west: ["south", "north"], east: ["north", "south"] }[f];
      f = p.hinge === "right" ? turn[0] : turn[1];
    }
    const opp = { north: "south", south: "north", east: "west", west: "east" }[f];
    return { ...info, shape: "boxes", boxes: [against(opp, 3)], opaque: false, collide: p.open === "true" ? 0 : 1 };
  }
  if (/_trapdoor$/.test(n)) {
    if (p.open === "true") {
      const opp = { north: "south", south: "north", east: "west", west: "east" }[p.facing || "north"];
      return { ...info, shape: "boxes", boxes: [against(opp, 3)], opaque: false, collide: 0 };
    }
    return { ...info, shape: "boxes", boxes: [p.half === "top" ? box(0, 13, 0, 16, 16, 16) : box(0, 0, 0, 16, 3, 16)], opaque: false, collide: p.half === "top" ? 1 : 0.2 };
  }
  if (n === "ladder") return { ...info, shape: "boxes", boxes: [against({ north: "south", south: "north", east: "west", west: "east" }[p.facing] || "south", 1)], opaque: false, collide: 0 };
  if (/torch$/.test(n)) return { ...info, shape: "boxes", boxes: [box(7, 0, 7, 9, 10, 9)], opaque: false, collide: 0 };
  if (/lantern$/.test(n) && n !== "jack_o_lantern" && n !== "sea_lantern") return { ...info, shape: "boxes", boxes: [p.hanging === "true" ? box(5, 2, 5, 11, 10, 11) : box(5, 0, 5, 11, 8, 11)], opaque: false, collide: 0 };
  if (/campfire$/.test(n)) return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 7, 16)], opaque: false, collide: 0.45 };
  if (/chest$/.test(n)) return { ...info, shape: "boxes", boxes: [box(1, 0, 1, 15, 14, 15)], opaque: false, collide: 0.9 };
  if (/_bed$/.test(n)) return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 9, 16)], opaque: false, collide: 0.56, top: col, side: shade(col, 0.9) };
  if (n === "cake") return { ...info, shape: "boxes", boxes: [box(1, 0, 1, 15, 8, 15)], opaque: false, collide: 0.5 };
  if (n === "enchanting_table") return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 12, 16)], opaque: false, collide: 0.75 };
  if (n === "stonecutter") return { ...info, shape: "boxes", boxes: [box(0, 0, 0, 16, 9, 16)], opaque: false, collide: 0.56 };
  if (n === "flower_pot" || n.startsWith("potted_")) return { ...info, shape: "boxes", boxes: [box(5, 0, 5, 11, 6, 11)], opaque: false, collide: 0, side: C.flower_pot, top: n.startsWith("potted_") ? colourOf(n.slice(7)) : C.flower_pot };
  if (/candle$/.test(n) || n === "sea_pickle") return { ...info, shape: "boxes", boxes: [box(7, 0, 7, 9, 6, 9)], opaque: false, collide: 0 };
  if (n === "end_rod" || n === "chain" || n === "iron_chain" || n === "lightning_rod") {
    const ax = p.axis || ({ east: "x", west: "x", north: "z", south: "z" }[p.facing]) || "y";
    const b = ax === "x" ? box(0, 7, 7, 16, 9, 9) : ax === "z" ? box(7, 7, 0, 9, 9, 16) : box(7, 0, 7, 9, 16, 9);
    return { ...info, shape: "boxes", boxes: [b], opaque: false, collide: 0 };
  }
  if (n === "cactus") return { ...info, shape: "boxes", boxes: [box(1, 0, 1, 15, 16, 15)], opaque: false };
  if (n === "scaffolding") return { ...info, shape: "boxes", boxes: [box(0, 14, 0, 16, 16, 16), box(0, 0, 0, 2, 14, 2), box(14, 0, 0, 16, 14, 2), box(0, 0, 14, 2, 14, 16), box(14, 0, 14, 16, 14, 16)], opaque: false, collide: 0 };
  if (/^(anvil|chipped_anvil|damaged_anvil|hopper|cauldron|water_cauldron|lava_cauldron|powder_snow_cauldron|brewing_stand|bell|grindstone|lectern|composter|conduit|decorated_pot|heavy_core|dragon_egg|end_portal_frame)$/.test(n))
    return { ...info, opaque: false };         // cube-ish: drawn as a block, but you can see past it
  if (n === "end_portal" || n === "nether_portal") return { ...info, opaque: false, pass: 1, collide: 0 };
  if (CROSS.test(n) || /_sapling$|_coral$|propagule/.test(n)) return { ...info, shape: "cross", opaque: false, collide: 0 };
  if (/shulker_box$/.test(n)) return { ...info, opaque: false };
  // a block we don't know that sounds like a plant (lots of modpack flowers and grasses) draws as a plant
  if (!C[n] && !TOP[n] && PLANTISH.test(n) && !/leaves|leaf|block|planks|log|stem$|pot/.test(n)) return { ...info, shape: "cross", opaque: false, collide: 0, label: ns ? pretty(name.replace(":", ": ")) : info.label };
  if (ns && !C[n]) info.label = pretty(name.replace(":", ": "));
  return info;
}
