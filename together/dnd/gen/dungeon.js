// ACE Tabletop: the dungeon generator. Pick a theme, a size and the party's level, and it builds whole floors:
// rooms and corridors (or natural caves), doors (some locked, one with its key in a chest), secret rooms, traps
// with DCs and damage for the level, loot chests that give their items when opened, SRD monsters in fights
// balanced with the SRD's XP budgets, an ambush, a boss, room descriptions that pop up as the party walks in,
// numbered DM labels, and a DM note with the whole room key. Several floors are linked by stairs.
(() => {
  "use strict";
  if (!window.ACEGen) return;

  // ---- Themes ----------------------------------------------------------------------------------
  // mon: SRD names that fit; types: whole creature types that fit (when the SRD library is loaded); boss: favourites.
  const THEMES = {
    crypt: {
      name: "Crypt", floor: "f", pool: "p", icon: "⚰️",
      mon: ["Skeleton", "Zombie", "Ghoul", "Ghast", "Shadow", "Specter", "Wight", "Mummy", "Wraith", "Ghost", "Swarm of Rats", "Swarm of Bats",
        "Giant Rat", "Crawling hand", "Cultist", "Cult Fanatic", "Vampire Spawn", "Minotaur Skeleton", "Ogre Zombie", "Will-o'-Wisp", "Banshee"],
      types: ["undead"], boss: ["Wight", "Mummy", "Wraith", "Vampire Spawn", "Mummy Lord", "Vampire", "Lich", "Ghost", "Ghast", "Banshee"],
      names: ["The Crypt of {N}", "The {A} Tombs", "{N}'s Barrow", "The Ossuary of {N}", "The {A} Catacombs"],
      adj: ["Silent", "Weeping", "Ashen", "Forgotten", "Hollow", "Sunken", "Candlelit", "Bone"],
      rooms: [
        ["Burial niches", "Every wall is cut into shelves, and every shelf holds a wrapped body. The air is dry and tastes of dust."],
        ["Embalming room", "Stone tables with drains at their corners. Jars of something that was once oil, and a hook-handled knife nobody has cleaned."],
        ["Chapel of rest", "Benches face a cracked altar. Someone has left fresh candles here, and they're lit."],
        ["Ossuary", "Skulls stacked to the ceiling in neat rows, femurs crossed under them like a fence. A few of the skulls are turned to face the door."],
        ["Mourners' hall", "Long and cold. Stone mourners kneel along both walls, their faces worn smooth by centuries of hands."],
        ["Collapsed tomb", "Half the ceiling is on the floor. A broken sarcophagus spills bones across the rubble."],
        ["Family vault", "Six sarcophagi, carved with the same face at six different ages."],
        ["Charnel pit", "The floor slopes down to a pit full of old bones. Something has been chewing them."],
        ["Bell chamber", "A rope hangs from a hole in the ceiling. Far above, a bell you can't see shifts in a draught."],
        ["Priest's cell", "A narrow bed, a writing desk, a prayer book open at a page that's been torn out."],
      ],
      entrance: ["The way down", "Steps worn into a dip by centuries of feet lead down into the dark. The air gets colder with every step, and smells of old stone and older dust."],
      bossRoom: ["The sealed tomb", "A great sarcophagus stands on a dais, ringed by candles that burn without melting. The lid is pushed aside from the inside."],
      ambush: "The dead were only pretending. They rise from the niches all at once.",
      traps: [["Collapsing floor", "The floor gives way into a pit of broken bones.", "bludgeoning", "Dex"], ["Necrotic glyph", "A rune flares green under your foot and the cold goes straight into your bones.", "necrotic", "Con"],
        ["Poison needle", "A needle springs from the coffin's handle. It burns.", "poison", "Con"], ["Scything blade", "A rusted blade swings out of a slot in the wall.", "slashing", "Dex"],
        ["Falling sarcophagus lid", "A stone lid propped on the wall topples over.", "bludgeoning", "Dex"]],
    },
    caves: {
      name: "Caves", floor: "f", pool: "s", icon: "🪨", caves: true,
      mon: ["Giant Rat", "Giant Bat", "Stirge", "Giant Spider", "Kobold", "Winged Kobold", "Goblin", "Bugbear", "Gray Ooze", "Ochre Jelly", "Black Pudding",
        "Gelatinous Cube", "Darkmantle", "Grick", "Hook Horror", "Troglodyte", "Gibbering Mouther", "Rust Monster", "Basilisk", "Otyugh", "Roper", "Troll",
        "Ogre", "Owlbear", "Violet Fungus", "Shrieker", "Ettin", "Stone Giant", "Purple Worm", "Swarm of Bats", "Giant Centipede", "Cloaker", "Umber Hulk"],
      types: ["ooze"], boss: ["Owlbear", "Basilisk", "Hook Horror", "Roper", "Troll", "Otyugh", "Ettin", "Stone Giant", "Purple Worm", "Gibbering Mouther", "Ogre"],
      names: ["The {A} Caves", "{N}'s Hollow", "The {A} Deep", "The Caverns of {N}", "The {A} Grotto"],
      adj: ["Dripping", "Glimmering", "Echoing", "Black", "Fungal", "Whispering", "Winding", "Sunless"],
      rooms: [
        ["Dripping cavern", "Water drips from a hundred stalactites into a hundred small pools. The sound never stops."],
        ["Fungus grove", "Pale mushrooms taller than a person crowd the floor, glowing faintly blue. They sway when nothing touches them."],
        ["Bone-strewn den", "The floor is covered in gnawed bones and something's droppings. It smells of wet fur."],
        ["Crystal grotto", "Veins of crystal in the walls catch your light and throw it back in every colour."],
        ["Narrow crawl", "The ceiling comes down to meet you. You go on hands and knees, then on your belly."],
        ["Underground stream", "A fast, cold stream cuts across the cave and vanishes under the rock."],
        ["Echoing chamber", "Every footstep comes back three times. Something else's footsteps come back too."],
        ["Bat roost", "The ceiling is moving. Thousands of bats, packed tight, rustling in their sleep."],
        ["Old camp", "A ring of stones, cold ashes, a torn bedroll. Whoever camped here left in a hurry."],
        ["Chasm edge", "The cave floor ends in a crack so deep your light doesn't find the bottom."],
      ],
      entrance: ["The cave mouth", "Daylight fades behind you. Ahead, the cave slopes down into the dark, and a cold breath of air comes up out of it."],
      bossRoom: ["The great cavern", "A cavern so big your light can't find the roof. Bones crunch underfoot. Something huge is breathing in the dark."],
      ambush: "The rocks move. What you took for boulders unfold and come for you.",
      traps: [["Loose rocks", "The ceiling gives way and rocks come down on you.", "bludgeoning", "Dex"], ["Hidden pit", "The ground is only a crust over a deep hole.", "bludgeoning", "Dex"],
        ["Spore cloud", "A fat fungus bursts as you brush it, filling the air with choking spores.", "poison", "Con"], ["Sticky web", "Thick webs wrap round you and something feels the tug.", "piercing", "Dex"],
        ["Slippery slope", "The floor is slick with slime and tips you toward a sharp drop.", "bludgeoning", "Dex"]],
    },
    forge: {
      name: "Dwarven forge", floor: "f", pool: "l", icon: "⚒️",
      mon: ["Magma Mephit", "Steam Mephit", "Smoke Mephit", "Magmin", "Animated Armor", "Flying Sword", "Azer", "Duergar", "Fire Elemental", "Salamander", "Hell Hound",
        "Gargoyle", "Flesh Golem", "Clay Golem", "Stone Golem", "Iron Golem", "Shield Guardian", "Fire Giant", "Red Dragon Wyrmling", "Young Red Dragon", "Imp", "Fire Snake"],
      types: ["construct", "elemental"], boss: ["Salamander", "Fire Elemental", "Flesh Golem", "Shield Guardian", "Clay Golem", "Stone Golem", "Iron Golem", "Fire Giant", "Young Red Dragon", "Hell Hound"],
      names: ["The {A} Forge", "{N}'s Anvil", "The Halls of {N}", "The {A} Foundry", "The Deepforge of {N}"],
      adj: ["Ember", "Iron", "Smouldering", "Molten", "Black", "Brass", "Ringing", "Cinder"],
      rooms: [
        ["Smelting hall", "Great clay furnaces line the walls. One of them is still warm."],
        ["Anvil room", "Anvils in rows, each with a hammer left on it as if the smiths stepped out for a moment."],
        ["Bellows chamber", "Giant leather bellows, cracked with age, hang from chains. A faint wind still moves through the pipes."],
        ["Ore store", "Carts of ore stand on rails that lead off into the dark. Some of the ore glows."],
        ["Cooling channels", "Stone channels of black water hiss where they pass under the floor grates."],
        ["Armoury", "Racks of half-finished blades and helmets. A suit of armour stands in the corner, too still."],
        ["Rune hall", "Runes are cut into every surface. Some of them flicker when you look away."],
        ["Mess hall", "Long stone tables, stone benches, stone tankards. A dwarf-sized chair at the head is carved with a hammer."],
        ["Slag heap", "Hills of glassy black slag. Heat comes off it in waves."],
        ["Foreman's office", "A desk under a heap of plans and ledgers, all in Dwarvish, all about something called 'the great work'."],
      ],
      entrance: ["The great door", "A round stone door, rolled aside long ago. Beyond it, a hall carved with marching dwarves, and the faint ring of a hammer somewhere deep below."],
      bossRoom: ["The great forge", "A river of lava runs through a forge the size of a temple. At its heart, something stands at the anvil and turns to face you."],
      ambush: "The suits of armour on their stands lift their heads.",
      traps: [["Fire jet", "A vent in the floor roars and a column of flame shoots up.", "fire", "Dex"], ["Steam burst", "A pipe splits and scalding steam blasts across the passage.", "fire", "Con"],
        ["Falling hammer", "A great hammer on a chain swings down from the ceiling.", "bludgeoning", "Dex"], ["Slag pit", "The floor tips you into a trough of hot slag.", "fire", "Dex"],
        ["Rune of thunder", "A rune on the floor booms like a struck bell.", "thunder", "Con"]],
    },
    sewers: {
      name: "Sewers", floor: "f", pool: "s", icon: "🐀", wide: true,
      mon: ["Rat", "Giant Rat", "Swarm of Rats", "Wererat", "Otyugh", "Gray Ooze", "Black Pudding", "Ochre Jelly", "Crocodile", "Giant Crocodile", "Swarm of Poisonous Snakes",
        "Giant Centipede", "Kobold", "Thug", "Bandit", "Bandit Captain", "Cultist", "Cult Fanatic", "Ghoul", "Water Weird", "Giant Frog", "Chuul", "Gibbering Mouther", "Hydra", "Aboleth", "Spy", "Assassin"],
      types: ["ooze"], boss: ["Otyugh", "Wererat", "Bandit Captain", "Chuul", "Giant Crocodile", "Hydra", "Aboleth", "Black Pudding", "Assassin"],
      names: ["The {A} Drains", "The Undercity of {N}", "The {A} Sewers", "{N}'s Outflow", "The {A} Cisterns"],
      adj: ["Old", "Foul", "Flooded", "Rat-run", "Green", "Black", "Echoing", "Dripping"],
      rooms: [
        ["Cistern", "A great square tank of still, dark water. A walkway runs round the edge, and something ripples in the middle."],
        ["Junction", "Four tunnels meet here, and so do four smells. The water swirls round a drain in the middle."],
        ["Smugglers' cache", "Crates on a dry ledge, marked with a sign you don't recognise. Fresh footprints in the muck."],
        ["Overflow chamber", "Water pours from a pipe high in the wall. The floor is ankle-deep and rising."],
        ["Collapsed cellar", "Someone's cellar wall has fallen in. Wine racks, a broken stair going up, daylight a long way above."],
        ["Rat nest", "A mound of rags, bones and rubbish, and the whole thing is squeaking."],
        ["Grate room", "Light falls through a grate in the ceiling. You can hear the street above: carts, voices, a dog."],
        ["Old pump room", "A rusted pump wheel the size of a cart, and a lever that might still work."],
        ["Dry shelter", "Someone lives here: a bed of sacks, a pot, a candle, a wall of scratched tallies."],
        ["Outflow", "The tunnel opens onto a grille over a long drop. The roar of water is deafening."],
      ],
      entrance: ["The manhole", "An iron ladder goes down from the street into the stink. Your boots land in a slow stream of something you'd rather not name."],
      bossRoom: ["The great cistern", "A vaulted chamber like a drowned cathedral. In the black water, something very big turns over."],
      ambush: "The muck stands up. What's hiding under the water comes out all at once.",
      traps: [["Rotten walkway", "The planks give way and drop you into the sludge.", "bludgeoning", "Dex"], ["Gas pocket", "A bubble of foul gas bursts in your face.", "poison", "Con"],
        ["Floodgate", "A gate above opens and a wall of water knocks you off your feet.", "bludgeoning", "Str"], ["Spiked grate", "A grate slams down from the ceiling.", "piercing", "Dex"],
        ["Tripwire bell", "A wire catches your ankle. Bells ring somewhere off in the tunnels.", "none", "Dex"]],
    },
    temple: {
      name: "Ruined temple", floor: "f", pool: "p", icon: "🕯️",
      mon: ["Cultist", "Cult Fanatic", "Acolyte", "Priest", "Mage", "Imp", "Quasit", "Gargoyle", "Shadow", "Specter", "Wight", "Animated Armor", "Hell Hound",
        "Barbed Devil", "Bone Devil", "Succubus/Incubus", "Vrock", "Hezrou", "Glabrezu", "Archmage", "Ghost", "Medusa", "Lamia", "Guardian Naga", "Spirit Naga"],
      types: ["fiend"], boss: ["Cult Fanatic", "Priest", "Mage", "Medusa", "Spirit Naga", "Bone Devil", "Glabrezu", "Archmage", "Lamia", "Vrock"],
      names: ["The Temple of {N}", "The {A} Sanctum", "The Shrine of {N}", "The {A} Cloister", "The Fane of {N}"],
      adj: ["Fallen", "Hidden", "Defiled", "Moonlit", "Sunken", "Silent", "Shattered", "Veiled"],
      rooms: [
        ["Nave", "Rows of pillars hold up a painted ceiling, the faces scratched out. Your footsteps echo all the way to the far end."],
        ["Vestry", "Robes hang on pegs, red and black. Not old robes: these were worn this week."],
        ["Shrine", "A small altar with a bowl of something dark and still. The statue above it has had its head knocked off."],
        ["Cloister", "A square walk round a dead garden. Every pillar is carved with the same eye."],
        ["Scriptorium", "Desks and inkpots. The books are written in two hands: one neat and old, one cramped and new."],
        ["Dormitory", "Narrow beds in rows, one of them still warm."],
        ["Reliquary", "Niches in the wall, each with a little bronze door. All the doors are open, and all the niches are empty but one."],
        ["Ritual chamber", "A circle is painted on the floor in something that dried brown. Candles stand at its points."],
        ["Bell tower stair", "Stairs spiral up into the dark. The bell rope has been cut."],
        ["Penitents' cells", "Tiny stone cells with iron doors. Scratched on the inside of one: 'it's listening'."],
      ],
      entrance: ["The temple steps", "Broken steps lead up to doors of bronze gone green. One of them hangs open. Inside, a smell of incense, fresh."],
      bossRoom: ["The inner sanctum", "A vast statue of a god you don't know looks down on an altar where a ceremony is about to finish."],
      ambush: "Hooded figures step out from behind the pillars, and the doors swing shut behind you.",
      traps: [["Glyph of warding", "A glyph on the floor flares and explodes in light.", "radiant", "Dex"], ["Falling portcullis", "An iron grate crashes down from the doorway.", "bludgeoning", "Dex"],
        ["Poisoned censer", "A censer swings and fills the room with sweet, choking smoke.", "poison", "Con"], ["Collapsing stair", "The steps fold flat into a slide.", "bludgeoning", "Dex"],
        ["Spear wall", "Spears shoot out of holes in the wall.", "piercing", "Dex"]],
    },
    hideout: {
      name: "Bandit hideout", floor: "o", pool: "s", icon: "🗡️",
      mon: ["Bandit", "Thug", "Bandit Captain", "Scout", "Spy", "Veteran", "Gladiator", "Assassin", "Goblin", "Hobgoblin", "Bugbear", "Wolf", "Worg", "Orc",
        "Ogre", "Berserker", "Mastiff", "Knight", "Mage", "Hill Giant", "Ettin", "Bandit Captain"],
      types: [], boss: ["Bandit Captain", "Veteran", "Gladiator", "Assassin", "Ogre", "Bugbear", "Hill Giant", "Mage", "Knight"],
      names: ["{N}'s Hideout", "The {A} Den", "The {A} Warren", "{N}'s Lair", "The Cutthroats' {A} Rest"],
      adj: ["Rats'", "Crooked", "Red", "Smugglers'", "Black", "Low", "Broken", "Hidden"],
      rooms: [
        ["Guard post", "A stool, a crossbow, a half-eaten loaf. The guard can't have gone far."],
        ["Bunk room", "Rows of straw beds, a dice cup, someone's boots. It stinks of sweat and cheap ale."],
        ["Mess", "A long table scarred with knife marks, a pot of cold stew, a lot of empty bottles."],
        ["Storeroom", "Crates stamped with merchant marks: stolen, all of it."],
        ["Kennels", "Chains on the wall, water bowls, bones. The chains are empty."],
        ["Lookout", "A slit in the rock looks out over the road. Someone has drawn a map of the patrols on the wall."],
        ["Cells", "Barred cells. One of them has someone in it, and they look up hopefully."],
        ["Gambling den", "A card table under a lamp, coins still on it. The game was interrupted."],
        ["Armoury", "Swords, spears and bows on racks, more than this gang has hands for."],
        ["Kitchen", "A fire still smouldering under a spit. Something was cooking."],
      ],
      entrance: ["The hidden way in", "Behind a curtain of ivy, a tunnel goes into the hillside. The ground is trampled flat, and someone has put up a sign: KEEP OUT."],
      bossRoom: ["The boss's hall", "A big room with a big chair, a rug stolen from some lord's house, and the boss, who doesn't look pleased to see you."],
      ambush: "Crossbows click all round you. It was a trap, and you walked right into it.",
      traps: [["Tripwire crossbow", "A wire snaps and a crossbow fires from the shadows.", "piercing", "Dex"], ["Bear trap", "Iron jaws snap shut on your leg.", "piercing", "Dex"],
        ["Net", "A weighted net drops from the ceiling.", "none", "Dex"], ["Alarm bells", "A string of bells jangles. Shouts answer from deeper in.", "none", "Dex"],
        ["Pit with spikes", "The floor was only a mat over a spiked pit.", "piercing", "Dex"]],
    },
  };
  const THEME_IDS = Object.keys(THEMES);

  // ---- Numbers from the SRD for traps and treasure, by tier of play --------------------------------
  const tierOf = lvl => (lvl <= 4 ? 0 : lvl <= 10 ? 1 : lvl <= 16 ? 2 : 3);
  const TRAP_DMG = [["1d10", "2d10"], ["2d10", "4d10"], ["4d10", "10d10"], ["10d10", "18d10"]];
  const GEMS = [[10, ["azurite", "banded agate", "blue quartz", "hematite", "malachite", "tiger eye"]],
    [50, ["bloodstone", "carnelian", "chalcedony", "citrine", "jasper", "moonstone", "onyx", "zircon"]],
    [100, ["amber", "amethyst", "coral", "garnet", "jade", "pearl", "spinel", "tourmaline"]],
    [500, ["alexandrite", "aquamarine", "black pearl", "blue spinel", "peridot", "topaz"]],
    [1000, ["black opal", "blue sapphire", "emerald", "fire opal", "star ruby", "yellow sapphire"]],
    [5000, ["black sapphire", "diamond", "jacinth", "ruby"]]];
  const MAGIC = [
    [["Potion of healing", "Drink it to regain 2d4 + 2 hit points."], ["Potion of climbing", "For an hour you climb as fast as you walk."],
      ["Spell scroll (1st level)", "One 1st-level spell, chosen by the DM, cast once from the scroll."], ["Bag of holding", "Holds 500 lb in a space far bigger than the bag."],
      ["Goggles of night", "Darkvision out to 60 feet."], ["Cloak of elvenkind", "Advantage on Stealth checks; others have disadvantage to spot you."],
      ["Rope of climbing", "60 ft of silk rope that moves and knots itself when told."], ["Immovable rod", "Press the button and it stays where it is, holding up to 8,000 lb."],
      ["Wand of magic missiles", "7 charges: cast magic missile (1 charge per spell level)."], ["Weapon +1", "A weapon (DM's choice) with +1 to attack and damage rolls."],
      ["Shield +1", "+1 AC on top of the shield's usual bonus."], ["Boots of elvenkind", "Your steps make no sound: advantage on Stealth checks to move silently."]],
    [["Potion of greater healing", "Drink it to regain 4d4 + 4 hit points."], ["Weapon +1", "A weapon (DM's choice) with +1 to attack and damage rolls."],
      ["Armor +1", "Armour (DM's choice) with +1 AC."], ["Ring of protection", "+1 to AC and saving throws (attunement)."], ["Cloak of protection", "+1 to AC and saving throws (attunement)."],
      ["Flame tongue", "Say the word and the blade bursts into flame: +2d6 fire damage (attunement)."], ["Gauntlets of ogre power", "Your Strength is 19 (attunement)."],
      ["Bracers of defense", "+2 AC while you wear no armour and no shield (attunement)."], ["Necklace of fireballs", "Beads you throw to cast fireball."],
      ["Wand of web", "7 charges: cast web (attunement by a spellcaster)."], ["Winged boots", "A flying speed equal to your walking speed, 4 hours a day."]],
    [["Potion of superior healing", "Drink it to regain 8d4 + 8 hit points."], ["Weapon +2", "A weapon (DM's choice) with +2 to attack and damage rolls."],
      ["Armor +2", "Armour (DM's choice) with +2 AC."], ["Ring of spell storing", "Stores up to 5 levels of spells to cast later (attunement)."],
      ["Staff of fire", "Cast burning hands, fireball or wall of fire from its charges (attunement)."], ["Belt of hill giant strength", "Your Strength is 21 (attunement)."],
      ["Cloak of displacement", "Attacks against you have disadvantage until you're hit (attunement)."], ["Frost brand", "+1d6 cold damage and fire resistance (attunement)."]],
    [["Potion of supreme healing", "Drink it to regain 10d4 + 20 hit points."], ["Weapon +3", "A weapon (DM's choice) with +3 to attack and damage rolls."],
      ["Armor +3", "Armour (DM's choice) with +3 AC."], ["Belt of fire giant strength", "Your Strength is 25 (attunement)."],
      ["Cloak of invisibility", "Pull up the hood to turn invisible (attunement)."], ["Robe of the archmagi", "A wizard's robe: AC 15 + Dex, advantage on saves against spells (attunement)."],
      ["Holy avenger", "A +3 sword that deals extra radiant damage to fiends and undead (attunement by a paladin)."]],
  ];

  const roll = (G, n, d) => { let t = 0; for (let i = 0; i < n; i++) t += G.ri(1, d); return t; };
  function coins(G, tier, hoard) {
    const c = {};
    if (hoard) {
      [[() => roll(G, 2, 6) * 25, () => roll(G, 3, 6) * 50],
        [() => roll(G, 2, 6) * 100, () => roll(G, 2, 6) * 10],
        [() => roll(G, 4, 6) * 250, () => roll(G, 5, 6) * 10],
        [() => roll(G, 12, 6) * 500, () => roll(G, 8, 6) * 50]][tier].forEach((f, i) => { c[i ? (tier ? "pp" : "sp") : "gp"] = f(); });
    } else {
      c.gp = [roll(G, 2, 6) * 5, roll(G, 4, 6) * 10, roll(G, 4, 6) * 50, roll(G, 8, 6) * 50][tier];
      c[tier ? "pp" : "sp"] = [roll(G, 4, 6) * 10, roll(G, 1, 6) * 5, roll(G, 2, 6) * 10, roll(G, 2, 6) * 10 * 10][tier];
    }
    return c;
  }
  // "ruby" -> "rubies", "topaz" -> "topazes", "tiger eye" -> "tiger eyes"
  const plural = (w, n) => (n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : /(x|z|s|ch|sh)$/.test(w) ? w + "es" : w + "s");
  const coinText = c => ["pp", "gp", "sp"].filter(k => c[k]).map(k => `${c[k]} ${k}`).join(", ");

  // ---- The generator ----------------------------------------------------------------------------
  const SIZES = { small: [32, 24, 6], medium: [44, 32, 10], large: [58, 42, 15], huge: [76, 54, 22] };

  function make(o, G) {
    const th = THEMES[o.theme] || THEMES.crypt;
    const [cols, rows, want] = SIZES[o.size] || SIZES.medium;
    const nFloors = Math.max(1, Math.min(5, o.floors | 0 || 1));
    const party = Math.max(1, Math.min(8, o.party | 0 || 4));
    const title = (o.name || "").trim() || G.pick(th.names).replace("{N}", G.name()).replace("{A}", G.pick(th.adj));
    const scenes = [], items = [], notesText = [];
    let iN = 0, nMon = 0, nTraps = 0, nChests = 0, nRooms = 0, xpTotal = 0;
    const addItem = (name, text, kind = "item") => { const key = `it${iN++}`; items.push({ key, name, text, kind }); return key; };
    const avoid = /dragon|dracolich|sphinx|solar|planetar|deva|empyrean|kraken|tarrasque|lich|hag|unicorn|couatl|pegasus|^ice |^air |^water |^earth |frost|rug of|broom/i;
    const odd = m => avoid.test(m.name) && !th.mon.concat(th.boss).some(n => n.toLowerCase() === m.name.toLowerCase());
    const theme = G.monsters({ names: th.mon, types: th.types, min: 0, max: 30 }).filter(m => !odd(m));
    const pool = G.pool.filter(m => !odd(m));

    for (let f = 0; f < nFloors; f++) {
      const lvl = Math.min(20, (o.level | 0 || 1) + (o.harder ? f : 0)), tier = tierOf(lvl);
      const last = f === nFloors - 1;
      const key = `floor${f}`;
      let L = null;
      for (let tries = 0; tries < 8 && !(L && L.rooms.length >= Math.min(4, want)); tries++) L = th.caves ? caves(G, cols, rows, want, th) : dungeon(G, cols, rows, want, th);
      const { g, rooms, corr } = L;
      const ckey = (x, y) => `${x},${y}`;
      const tok = [], trig = [], labels = [], locked = [], keys = {}, room_notes = [];
      const tokTaken = new Set();
      const inRoom = new Map();
      rooms.forEach((r, i) => r.cells.forEach(c => inRoom.set(c, i)));

      // which room is which: the entrance, the boss (furthest away), the rest shuffled into jobs
      const ent = rooms.reduce((a, b) => (a.x + a.y * 0.6 < b.x + b.y * 0.6 ? a : b));
      const dist = bfsDist(g, ent.cx, ent.cy);
      const dOf = r => dist.get(g.i(r.cx, r.cy)) ?? 0;
      const others = rooms.filter(r => r !== ent);
      const boss = others.reduce((a, b) => (dOf(b) * (b.cells.length >= 30 ? 1.25 : 1) > dOf(a) * (a.cells.length >= 30 ? 1.25 : 1) ? b : a), others[0]);
      ent.role = "entrance";
      if (boss) boss.role = "boss";
      const rest = G.shuffle(others.filter(r => r !== boss));
      const nFight = Math.round(rest.length * 0.5), nTrapRooms = Math.round(rest.length * [0, 0.12, 0.2, 0.32][o.traps | 0]);
      rest.forEach((r, i) => { r.role = i < nFight ? "fight" : i < nFight + nTrapRooms ? "trap" : G.chance(0.45 + 0.1 * (o.loot | 0)) ? "treasure" : "empty"; });
      const fights = rest.filter(r => r.role === "fight");
      if (fights.length) G.pick(fights).ambush = true;

      // numbering by distance from the entrance, so the DM's key reads in walking order
      const order = [...rooms].sort((a, b) => dOf(a) - dOf(b));
      order.forEach((r, i) => { r.n = i + 1; });
      const usedNames = new Set();
      for (const r of order) {
        let nm;
        if (r.role === "entrance") nm = f === 0 ? th.entrance : ["Foot of the stairs", "The stairs come down into a quiet room. The air is different down here: older, and closer."];
        else if (r.role === "boss" && last) nm = th.bossRoom;
        else if (r.role === "boss") nm = [th.bossRoom[0].replace(/^The /, "The lesser "), th.bossRoom[1].replace(/huge|great|vast/i, "large")];
        else { const free = th.rooms.filter(x => !usedNames.has(x[0])); nm = G.pick(free.length ? free : th.rooms); usedNames.add(nm[0]); }
        r.name = nm[0]; r.desc = nm[1];
      }

      // free squares in a room for things: not by a door, not in a pool
      const freeIn = (r, n = 1, edge = false) => G.shuffle([...r.cells].map(i => [i % cols, Math.floor(i / cols)])).filter(([x, y]) => {
        for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) {
          const k = g.i(x + dx, y + dy);
          if (!r.cells.has(k) || !g.free(x + dx, y + dy) || tokTaken.has(k) || g.near4(x + dx, y + dy, t => "DS".includes(t))) return false;
        }
        return !edge || g.near4(x, y, t => ".wh".includes(t));
      });

      // stairs and the spawn
      // a 2 x 2 spot inside the room (cave rooms are lumpy, so a box in the room's corner can be rock), else one square
      const big2 = freeIn(ent, 2)[0], one = big2 || freeIn(ent)[0] || (() => { const c = [...ent.cells][0]; return [c % cols, Math.floor(c / cols)]; })();
      const spawn = { x: one[0], y: one[1], w: big2 ? 2 : 1, h: big2 ? 2 : 1 };
      for (let yy = spawn.y; yy < spawn.y + spawn.h; yy++) for (let xx = spawn.x; xx < spawn.x + spawn.w; xx++) tokTaken.add(g.i(xx, yy));
      const up = freeIn(ent, 1, true)[0];
      if (up) {
        if (f === 0) { g.put("stairs", up[0], up[1], { name: "The way out" }); labels.push({ x: up[0] + 0.5, y: up[1] - 0.2, text: "Way out", dm: false }); }
        else g.put("stairs", up[0], up[1], { to: `floor${f - 1}`, open: true, name: "Stairs up" });
      }
      if (!last && boss) {
        const dn = freeIn(boss, 1, true)[0] || freeIn(boss)[0];
        if (dn) { g.put("stairs", dn[0], dn[1], { to: `floor${f + 1}`, open: true, name: "Stairs down", r: 2 }); labels.push({ x: dn[0] + 0.5, y: dn[1] + 1.4, text: "Stairs down", dm: true }); }
      }

      // dressing: what's in each room, by theme
      for (const r of rooms) dress(G, g, r, th, freeIn);

      // monsters
      const budgetOf = d => G.budget(lvl, party, d);
      const span = (lo, hi) => theme.filter(m => m.cr >= lo && m.cr <= hi);
      const lowCr = lvl <= 2 ? 0.125 : lvl <= 4 ? 0.25 : lvl / 6, hiCr = Math.max(1, lvl <= 4 ? lvl * 0.75 : lvl);
      let normal = span(lowCr, hiCr);
      if (normal.length < 3) normal = pool.filter(m => m.cr >= lowCr && m.cr <= hiCr && th.types.concat(["humanoid", "beast", "monstrosity"]).includes(m.type));
      if (!normal.length) normal = pool.filter(m => m.cr <= hiCr);
      const place = (r, m, n, extra = {}) => {
        const out = [];
        for (let k = 0; k < n; k++) {
          const sz = Math.max(1, Math.round(m.size || 1));
          const at = freeIn(r, sz)[0];
          if (!at) break;
          for (let dy = 0; dy < sz; dy++) for (let dx = 0; dx < sz; dx++) tokTaken.add(g.i(at[0] + dx, at[1] + dy));
          tok.push({
            key: `t${tok.length}`, name: n > 1 ? `${m.name} ${k + 1}` : m.name, x: at[0], y: at[1], size: m.size || 1,
            mhp: m.hp, ac: m.ac, init: m.dex || 0, speed: m.speed || 30, stats: m.stats || undefined, model: m.model || undefined,
            c: extra.cat === "boss" ? "#8e4ec6" : (m.c || "#e5484d"), cat: extra.cat || "enemy", hidden: !!extra.hidden,
            note: `CR ${G.crText(m.cr)}, ${m.xp} XP. ${extra.note || ""}`.trim(),
          });
          out.push(m);
          nMon++;
        }
        return out.length;
      };
      const groupText = grp => grp.map(({ m, n }) => `${n} × ${m.name} (CR ${G.crText(m.cr)})`).join(" and ");
      for (const r of rooms) {
        if (r.role === "fight") {
          const d = r.ambush ? "hard" : G.weighted([[o.diff || "medium", 6], ["easy", 2], ["hard", 2]]);
          const grp = G.fight(G.rng, normal, budgetOf(d), { max: Math.max(2, Math.min(8, Math.floor(r.cells.length / 5))) });
          let placed = 0;
          for (const { m, n } of grp) placed += place(r, m, n, { hidden: !!r.ambush });
          if (placed) {
            const x = G.xpOf(grp);
            xpTotal += x.raw;
            r.fight = `${groupText(grp)}: ${x.raw} XP (${d} for ${party} at level ${lvl})${r.ambush ? ". AMBUSH: hidden until the party walks in" : ""}.`;
          }
          if (r.ambush) trig.push({ name: "Ambush!", when: "enter", do: "reveal", who: "all", once: true, text: th.ambush, x: r.x, y: r.y, w: r.w, h: r.h, tgt: { x: r.x, y: r.y, w: r.w, h: r.h } });
        } else if (r.role === "boss") {
          const B = budgetOf(last ? "deadly" : "hard");
          let cands = G.monsters({ names: th.boss, min: Math.max(0.5, lvl - 3), max: lvl + 3 }).filter(m => m.xp <= B * 0.75);
          if (!cands.length) cands = theme.filter(m => m.cr >= Math.max(0.5, lvl - 3) && m.cr <= lvl + 3 && m.xp <= B * 0.75);
          if (!cands.length) cands = theme.filter(m => m.xp <= B * 0.75);           // the theme's strongest that fits
          if (!cands.length) cands = pool.filter(m => m.cr <= lvl + 2 && m.xp <= B * 0.75 && m.cr >= lvl / 3 && th.types.concat(["humanoid", "giant", "monstrosity"]).includes(m.type));
          if (!cands.length) cands = normal;
          cands.sort((a, b) => b.xp - a.xp);
          const lead = G.pick(cands.slice(0, Math.max(1, Math.ceil(cands.length / 3))));
          const grp = [{ m: lead, n: 1 }];
          const left = B - lead.xp * 2;
          const mins = normal.filter(m => m.xp <= Math.max(25, left / 3) && m !== lead);
          if (mins.length && left > 0) {
            const mm = G.pick(mins);
            let n = 0;
            while (n < 6 && (lead.xp + mm.xp * (n + 1)) * G.mult(n + 2) <= B) n++;
            if (n) grp.push({ m: mm, n });
          }
          place(r, lead, 1, { cat: "boss", note: last ? "The boss." : "Guards the stairs down." });
          if (grp[1]) place(r, grp[1].m, grp[1].n);
          const x = G.xpOf(grp);
          xpTotal += x.raw;
          r.fight = `${groupText(grp)}: ${x.raw} XP (${last ? "deadly" : "hard"} for ${party} at level ${lvl}). ${G.chance(0.5) ? "The boss talks before it fights: it wants something." : "No talking: it attacks as soon as it sees light."}`;
        }
      }

      // doors: some locked; the boss room's doors locked with a key that's somewhere you can reach
      const doorCells = [];
      for (let i = 0; i < g.T.length; i++) if (g.T[i] === "D") doorCells.push([i % cols, Math.floor(i / cols)]);
      const bossDoors = boss ? doorCells.filter(([x, y]) => g.near4(x, y, (t, nx, ny) => boss.cells.has(g.i(nx, ny)))) : [];
      const keyItem = bossDoors.length && G.chance(0.75) ? addItem(`${G.pick(["Rusty iron", "Bone-handled", "Heavy brass", "Black iron", "Silver"])} key (floor ${f + 1})`,
        `A key found on floor ${f + 1} of ${title}. It opens the doors to ${boss.name.toLowerCase()}.`, "key") : null;
      if (keyItem) for (const [x, y] of bossDoors) keys[ckey(x, y)] = keyItem;
      const lockNote = `thieves' tools DC ${[12, 15, 18, 20][tier]} to pick, or Strength (Athletics) DC ${[15, 18, 20, 23][tier]} to force`;
      for (const [x, y] of doorCells) if (!keys[ckey(x, y)] && G.chance([0, 0.1, 0.18, 0.28][o.traps | 0] + 0.04)) locked.push(ckey(x, y));

      // loot chests: (keyItem first, in a room you can reach without the boss's key)
      const chest = (r, at, list, name, text, hidden = false) => {
        if (!at) return false;
        g.put("chest", at[0], at[1], { name, hidden });
        tokTaken.add(g.i(at[0], at[1]));
        trig.push({ name, when: "use", do: "give", who: "all", once: true, x: at[0], y: at[1], w: 1, h: 1, items: list, text });
        nChests++;
        return true;
      };
      const lootFor = (hoard, extra = 0) => {
        const out = [], c = coins(G, tier, hoard);
        out.push(addItem(`Coins: ${coinText(c)}`, `${coinText(c)}${hoard ? ", in heavy sacks" : ", loose in the bottom"}.`));
        const nG = hoard ? G.ri(1, 3) : G.chance(0.35) ? 1 : 0;
        for (let k = 0; k < nG; k++) {
          const [v, list] = GEMS[Math.min(GEMS.length - 1, tier + G.ri(0, hoard ? 2 : 1))];
          const n = G.ri(1, hoard ? 4 : 2);
          out.push(addItem(`${n} ${plural(G.pick(list), n)} (${v} gp${n > 1 ? " each" : ""})`, `Gemstones worth ${v} gp each, ${n * v} gp in all.`));
        }
        const pM = hoard ? 1 : [0, 0.15, 0.25, 0.4][o.loot | 0] + extra;
        let nM = hoard ? G.ri(1, 2) + ((o.loot | 0) >= 3 ? 1 : 0) : G.chance(pM) ? 1 : 0;
        while (nM-- > 0) {
          const t2 = Math.min(3, tier + (hoard && G.chance(0.3) ? 1 : 0));
          const [n2, d2] = G.pick(MAGIC[t2]);
          out.push(addItem(n2, `${d2} (SRD magic item.)`));
        }
        if (!hoard && G.chance(0.4)) out.push(addItem("Potion of healing", "Drink it to regain 2d4 + 2 hit points."));
        return out;
      };
      let keyOk = !!keyItem;
      const reach = keyItem ? floodAvoid(g, ent.cx, ent.cy, new Set(bossDoors.map(([x, y]) => g.i(x, y)))) : null;
      if (keyItem) {
        const can = G.shuffle(rooms.filter(r => r !== ent && r !== boss && reach.has(g.i(r.cx, r.cy))));
        const r = can.find(q => q.role === "fight") || can[0] || ent;
        const at = freeIn(r, 1, true)[0] || freeIn(r)[0];
        if (!chest(r, at, [keyItem, ...((o.loot | 0) ? lootFor(false) : [])], "Chest", "Under a pile of junk, a key.")) { for (const k of Object.keys(keys)) delete keys[k]; keyOk = false; items.splice(items.findIndex(i => i.key === keyItem), 1); }
        else r.loot = (r.loot || "") + " The key to the boss's room is in the chest here.";
      }
      if ((o.loot | 0) > 0) {
        for (const r of rooms) {
          if (r === ent) continue;
          const want2 = r.role === "boss" ? 1 : r.role === "treasure" ? 1 : r.role === "fight" && G.chance(0.25 + 0.1 * (o.loot | 0)) ? 1 : 0;
          if (!want2) continue;
          const list = lootFor(r.role === "boss" && last, r.role === "boss" ? 0.3 : 0);
          const at = freeIn(r, 1, true)[0] || freeIn(r)[0];
          if (chest(r, at, list, r.role === "boss" ? "Treasure chest" : "Chest", r.role === "boss" ? "The lid groans open on everything the dungeon's master hoarded." : "The lid creaks open."))
            r.loot = (r.loot || "") + ` Chest: ${list.map(k => items.find(i => i.key === k).name).join("; ")}.`;
        }
      }

      // secret rooms behind secret doors: search the wall to open it
      const nSecret = o.secrets ? (cols * rows > 2000 ? 2 : 1) : 0;
      for (let s = 0; s < nSecret; s++) {
        const host = G.shuffle(rooms.filter(r => r !== ent)).find(r => secretRoom(G, g, r, th, rooms));
        if (!host) break;
        const sr = rooms[rooms.length - 1];
        sr.n = rooms.length; sr.name = "Secret room"; sr.desc = "A small, dusty room nobody has opened in a long time.";
        const dc = [12, 14, 16, 18][tier];
        trig.push({ name: `Search the wall (Investigation DC ${dc})`, when: "use", do: "open", ask: true, who: "all", once: true,
          x: sr.front[0], y: sr.front[1], w: 1, h: 1, tgt: { x: sr.door[0], y: sr.door[1], w: 1, h: 1 },
          text: "Your fingers find a seam in the stone. You push, and a section of wall swings inward on silent hinges." });
        host.secret = `A secret door in this room's wall leads to room ${sr.n} (Investigation DC ${dc}; players use the square in front of it).`;
        if ((o.loot | 0) > 0) {
          const list = lootFor(false, 0.5);
          const at = freeIn(sr, 1)[0];
          if (chest(sr, at, list, "Hidden chest", "Dust everywhere, and in the middle of it, a chest.")) sr.loot = ` Chest: ${list.map(k => items.find(i => i.key === k).name).join("; ")}.`;
        }
      }

      // traps: in trap rooms, just inside doors, and along corridors
      const trapAt = (x, y) => {
        if (!g.free(x, y) || tokTaken.has(g.i(x, y))) return false;
        const [nm, txt, dtype, save] = G.pick(th.traps);
        const bad = G.chance(0.35);
        const dmg = TRAP_DMG[tier][bad ? 1 : 0], dc = bad ? [12, 13, 14, 15][G.ri(0, 3)] + Math.min(3, tier) : G.ri(10, 11) + Math.min(2, tier);
        const spot = 10 + G.ri(1, 4) + tier * 2, dis = 10 + G.ri(1, 4) + tier * 2;
        const effect = dtype === "none" ? "No damage, but it alerts the nearest monsters (they come in 1d4 rounds)" + (nm === "Net" ? "; restrained until freed (Str DC 10, or 5 slashing to the net)" : "")
          : `DC ${dc} ${save} save or ${dmg} ${dtype} damage (half on a success)`;
        g.put("trap", x, y, { name: nm, text: txt, dm: `${bad ? "Dangerous" : "Setback"} trap. Spot: Perception DC ${spot}. Disarm: thieves' tools DC ${dis}. Sprung: ${effect}.` });
        tokTaken.add(g.i(x, y));
        nTraps++;
        return `${nm} (spot DC ${spot}, ${dtype === "none" ? "alarm" : `${dmg} ${dtype}`})`;
      };
      for (const r of rooms) {
        if (r.role !== "trap" && !(r.role === "treasure" && G.chance(0.3 * (o.traps | 0)))) continue;
        const got = [];
        for (const at of freeIn(r).slice(0, r.role === "trap" ? G.ri(1, 2) : 1)) { const t = trapAt(at[0], at[1]); if (t) got.push(t); }
        if (got.length) r.trap = `Trap: ${got.join("; ")}.`;
      }
      const halls = G.shuffle([...corr].map(i => [i % cols, Math.floor(i / cols)]).filter(([x, y]) => g.free(x, y) && !g.near8(x, y, t => "DS".includes(t))));
      const nHall = Math.round([0, 1, 2, 4][o.traps | 0] * (cols * rows) / 1400);
      for (let k = 0, j = 0; k < nHall && j < halls.length; j++) if (trapAt(halls[j][0], halls[j][1])) k++;

      // room triggers and labels
      for (const r of order.concat(rooms.filter(r => !order.includes(r)))) {
        nRooms++;
        labels.push({ x: +(r.lx ?? r.x + r.w / 2).toFixed(2), y: +(r.ly ?? r.y + 0.55).toFixed(2), text: `${r.n}. ${r.name}`.slice(0, 40), dm: true });
        if (r.name !== "Secret room") trig.push({ name: `${r.n}. ${r.name}`.slice(0, 40), when: "enter", do: "text", who: "all", once: true, text: r.desc, x: r.x, y: r.y, w: r.w, h: r.h });
        room_notes.push(`${r.n}. ${r.name}${r.role === "boss" ? (last ? " (BOSS)" : " (guardian, stairs down)") : r.role === "entrance" ? " (start)" : ""}: ${r.desc}` +
          [r.fight && ` Monsters: ${r.fight}`, r.trap && ` ${r.trap}`, r.loot, r.secret && ` ${r.secret}`].filter(Boolean).join(""));
      }
      room_notes.sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
      const floorName = nFloors > 1 ? `${title}: floor ${f + 1}` : title;
      notesText.push(`${floorName.toUpperCase()} (party level ${lvl})\n` + (locked.length ? `Locked doors (padlock on the map): ${lockNote}.\n` : "") +
        (keyOk ? `The doors to room ${boss.n} are locked; the key is in a chest on this floor (or ${lockNote}).\n` : "") + "\n" + room_notes.join("\n\n"));

      const out = g.out();
      scenes.push({ key, name: floorName.slice(0, 40), ...out, fog: o.fog !== false, spawn, props: g.props, locked, keys, labels, tokens: tok, trig });
    }

    const head = `${title}: a ${THEMES[o.theme] ? THEMES[o.theme].name.toLowerCase() : "dungeon"} for ${party} players starting at level ${o.level | 0 || 1}` +
      `${nFloors > 1 ? `, ${nFloors} floors linked by stairs` : ""}. Made with the dungeon generator (seed "${G.seed.replace(/^dungeon:/, "")}").\n` +
      `Monster XP on the map: ${xpTotal.toLocaleString()}. Every room has a description that pops up for the party the first time they walk in; ` +
      `traps are only on your map (right-click one to spring it); chests give their loot when a player uses them.\n\n`;
    return {
      scenes, items,
      // one note a floor when there are several (a note holds 20,000 characters, and five big floors go over that)
      notes: nFloors > 1 ? notesText.map((t, i) => ({ title: `${title}: floor ${i + 1} (DM key)`.slice(0, 60), text: (i ? "" : head) + t, shared: false }))
        : [{ title: `${title} (DM key)`.slice(0, 60), text: head + notesText.join("\n\n\n"), shared: false }],
      summary: `${title}: ${nFloors > 1 ? `${nFloors} floors, ` : ""}${nRooms} rooms, ${nMon} monsters, ${nTraps} traps, ${nChests} chests.`,
    };
  }

  // ---- Layouts ---------------------------------------------------------------------------------
  // Rooms and corridors: rooms placed apart, joined by a spanning tree plus a few loops, doors where a corridor meets a room.
  function dungeon(G, cols, rows, want, th) {
    const g = G.grid(cols, rows, ".");
    const rooms = [];
    const overlaps = (x, y, w, h, gap) => rooms.some(r => x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y);
    for (let tries = 0; tries < 900 && rooms.length < want; tries++) {
      const big = rooms.length < 2 && G.chance(0.6);
      const w = big ? G.ri(8, 12) : G.ri(4, 9), h = big ? G.ri(6, 8) : G.ri(4, 7);
      const x = G.ri(1, cols - w - 2), y = G.ri(1, rows - h - 2);
      if (x < 1 || y < 1 || overlaps(x, y, w, h, 3)) continue;
      rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
    }
    for (const r of rooms) {
      g.fill(r.x, r.y, r.w, r.h, th.floor, true);
      r.cells = new Set();
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) r.cells.add(g.i(x, y));
    }
    const roomOf = i => rooms.find(r => r.cells.has(i));
    // edges: a spanning tree (Prim) by distance, then loops
    const edges = [], inTree = [rooms[0]], left = rooms.slice(1);
    const d = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);
    while (left.length) {
      let best = null;
      for (const a of inTree) for (const b of left) if (!best || d(a, b) < d(best[0], best[1])) best = [a, b];
      edges.push(best);
      inTree.push(best[1]);
      left.splice(left.indexOf(best[1]), 1);
    }
    const extra = Math.max(1, Math.round(rooms.length / 5));
    for (let k = 0; k < extra; k++) {
      const a = G.pick(rooms), near = rooms.filter(b => b !== a && !edges.some(([p, q]) => (p === a && q === b) || (p === b && q === a))).sort((p, q) => d(a, p) - d(a, q));
      if (near[0] && d(a, near[0]) < (cols + rows) / 2.5) edges.push([a, near[0]]);
    }
    const corr = new Set(), doorTry = [];
    for (const [a, b] of edges) {
      const path = [], hFirst = G.chance(0.5);
      const step = (x1, y1, x2, y2) => {                   // straight lines, horizontal then vertical
        const sx = Math.sign(x2 - x1), sy = Math.sign(y2 - y1);
        for (let x = x1; x !== x2; x += sx) path.push([x, y1, "h"]);
        for (let y = y1; y !== y2; y += sy) path.push([x2, y, "v"]);
      };
      const ax = G.ri(a.x + 1, a.x + a.w - 2), ay = G.ri(a.y + 1, a.y + a.h - 2), bx = G.ri(b.x + 1, b.x + b.w - 2), by = G.ri(b.y + 1, b.y + b.h - 2);
      if (hFirst) step(ax, ay, bx, by);
      else { const sy = Math.sign(by - ay); for (let y = ay; y !== by; y += sy) path.push([ax, y, "v"]); const sx = Math.sign(bx - ax); for (let x = ax; x !== bx; x += sx) path.push([x, by, "h"]); }
      path.push([bx, by, "h"]);
      const wide = th.wide && G.chance(0.6);
      let prevIn = true;
      for (let k = 0; k < path.length; k++) {
        const [x, y, dir] = path[k], i = g.i(x, y), here = roomOf(i);
        if (!here) {
          if (g.get(x, y) === ".") { g.set(x, y, wide ? "s" : th.floor, true); corr.add(i); }
          if (wide) for (const s of [-1, 1]) {
            const nx = dir === "h" ? x : x + s, ny = dir === "h" ? y + s : y;
            if (g.get(nx, ny) === "." && !roomOf(g.i(nx, ny))) { g.set(nx, ny, th.floor, true); corr.add(g.i(nx, ny)); }
          }
          if (prevIn) doorTry.push([x, y]);
          prevIn = false;
        } else {
          if (!prevIn && k > 0) doorTry.push([path[k - 1][0], path[k - 1][1]]);
          prevIn = true;
        }
      }
    }
    // doors only in a narrow gap: walls on both sides across, a room on one side along
    for (const [x, y] of doorTry) {
      if (g.get(x, y) !== th.floor || g.near8(x, y, t => "DS".includes(t))) continue;
      const solid = t => t === ".";
      const lr = solid(g.get(x - 1, y)) && solid(g.get(x + 1, y)), ud = solid(g.get(x, y - 1)) && solid(g.get(x, y + 1));
      const meets = (lr && (roomOf(g.i(x, y - 1)) || roomOf(g.i(x, y + 1)))) || (ud && (roomOf(g.i(x - 1, y)) || roomOf(g.i(x + 1, y))));
      if (meets && G.chance(0.8)) { g.set(x, y, "D", true); corr.delete(g.i(x, y)); }
    }
    return { g, rooms, corr };
  }

  // Natural caves: lumpy chambers where rooms would be, joined by winding tunnels, then smoothed.
  function caves(G, cols, rows, want, th) {
    const g = G.grid(cols, rows, ".");
    const nz = G.noise(3), spots = [];
    const overlaps = (x, y, w, h, gap) => spots.some(r => x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y);
    for (let tries = 0; tries < 900 && spots.length < want; tries++) {
      const big = spots.length < 2 && G.chance(0.6);
      const w = big ? G.ri(9, 13) : G.ri(5, 9), h = big ? G.ri(7, 10) : G.ri(5, 7);
      const x = G.ri(1, cols - w - 2), y = G.ri(1, rows - h - 2);
      if (x < 1 || y < 1 || overlaps(x, y, w, h, 2)) continue;
      spots.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
    }
    const open = new Uint8Array(cols * rows), inside = (x, y) => x > 0 && y > 0 && x < cols - 1 && y < rows - 1;
    for (const r of spots) {
      const rx = r.w / 2, ry = r.h / 2, mx = r.x + rx, my = r.y + ry;
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
        const d = ((x + 0.5 - mx) / rx) ** 2 + ((y + 0.5 - my) / ry) ** 2;
        if (d < 0.85 + (nz(x, y) - 0.5) * 0.9) open[y * cols + x] = 1;
      }
      open[r.cy * cols + r.cx] = 1;
    }
    // tunnels: a spanning tree plus a loop or two, walked a bit drunkenly
    const edges = [], inTree = [spots[0]], left = spots.slice(1), dist = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);
    while (left.length) {
      let best = null;
      for (const a of inTree) for (const b of left) if (!best || dist(a, b) < dist(best[0], best[1])) best = [a, b];
      edges.push(best); inTree.push(best[1]); left.splice(left.indexOf(best[1]), 1);
    }
    for (let k = 0; k < Math.max(1, Math.round(spots.length / 5)); k++) { const a = G.pick(spots), b = G.pick(spots); if (a !== b) edges.push([a, b]); }
    for (const [a, b] of edges) {
      let x = a.cx, y = a.cy, steps = 0;
      while ((x !== b.cx || y !== b.cy) && steps++ < 600) {
        if (G.chance(0.72)) { if (x !== b.cx && (y === b.cy || G.chance(0.5))) x += Math.sign(b.cx - x); else y += Math.sign(b.cy - y); }
        else { const [dx, dy] = G.pick([[1, 0], [-1, 0], [0, 1], [0, -1]]); if (inside(x + dx, y + dy)) { x += dx; y += dy; } }
        open[y * cols + x] = 1;
        if (G.chance(0.35)) { const [dx, dy] = G.pick([[1, 0], [0, 1]]); if (inside(x + dx, y + dy)) open[(y + dy) * cols + x + dx] = 1; }
      }
    }
    // smooth: fill single-square nooks, open rock squares mostly surrounded by open ground
    for (let pass = 0; pass < 2; pass++) {
      const nx = open.slice();
      for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && open[(y + dy) * cols + x + dx]) n++;
        if (!open[y * cols + x] && n >= 6) nx[y * cols + x] = 1;
      }
      open.set(nx);
    }
    const main = new Set();
    for (let i = 0; i < open.length; i++) if (open[i]) { main.add(i); g.T[i] = th.floor; }
    // pools by noise, in the middle of open ground
    const pz = G.noise(5);
    for (const c of main) {
      const x = c % cols, y = Math.floor(c / cols);
      if (pz(x, y) > 0.8 && !g.near8(x, y, t => t === ".")) g.T[c] = th.pool === "l" ? "l" : "s";
    }
    const rooms = spots.map(r => {
      const cells = new Set();
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (main.has(y * cols + x)) cells.add(y * cols + x);
      return { ...r, cells, lx: r.cx + 0.5, ly: r.y + 0.6 };
    }).filter(r => r.cells.size >= 12);
    const inR = new Set(rooms.flatMap(r => [...r.cells]));
    const corr = new Set([...main].filter(c => !inR.has(c) && g.T[c] === th.floor));
    return { g, rooms, corr };
  }

  // A small room behind a secret door next to room r (into solid rock). Adds it to rooms.
  function secretRoom(G, g, r, th, rooms) {
    const sides = G.shuffle(["n", "s", "e", "w"]);
    for (const side of sides) {
      const w = G.ri(3, 5), h = G.ri(3, 4);
      let x, y, door, front;
      for (let tries = 0; tries < 8; tries++) {
        if (side === "n" || side === "s") {
          const dx = G.ri(r.x + 1, r.x + r.w - 2);
          const col = [...r.cells].map(i => [i % g.cols, Math.floor(i / g.cols)]).filter(([cx]) => cx === dx);
          if (!col.length) continue;
          const edge = side === "n" ? col.reduce((a, b) => (b[1] < a[1] ? b : a)) : col.reduce((a, b) => (b[1] > a[1] ? b : a));
          door = [dx, edge[1] + (side === "n" ? -1 : 1)]; front = edge;
          x = dx - (w >> 1); y = side === "n" ? door[1] - h : door[1] + 1;
        } else {
          const dy = G.ri(r.y + 1, r.y + r.h - 2);
          const rowc = [...r.cells].map(i => [i % g.cols, Math.floor(i / g.cols)]).filter(([, cy]) => cy === dy);
          if (!rowc.length) continue;
          const edge = side === "w" ? rowc.reduce((a, b) => (b[0] < a[0] ? b : a)) : rowc.reduce((a, b) => (b[0] > a[0] ? b : a));
          door = [edge[0] + (side === "w" ? -1 : 1), dy]; front = edge;
          x = side === "w" ? door[0] - w : door[0] + 1; y = dy - (h >> 1);
        }
        if (x < 1 || y < 1 || x + w > g.cols - 1 || y + h > g.rows - 1) continue;
        let ok = g.get(door[0], door[1]) === "." && g.free(front[0], front[1]);
        for (let yy = y - 1; ok && yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) if (g.get(xx, yy) !== "." && !(xx === door[0] && yy === door[1])) { ok = false; break; }
        // the door square must have rock on both sides across
        if (ok && (side === "n" || side === "s")) ok = g.get(door[0] - 1, door[1]) === "." && g.get(door[0] + 1, door[1]) === ".";
        if (ok && (side === "e" || side === "w")) ok = g.get(door[0], door[1] - 1) === "." && g.get(door[0], door[1] + 1) === ".";
        if (!ok) continue;
        g.fill(x, y, w, h, th.floor === "o" ? "f" : th.floor, true);
        g.set(door[0], door[1], "S", true);
        const cells = new Set();
        for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) cells.add(g.i(xx, yy));
        rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1), cells, role: "secret", door, front, lx: x + w / 2, ly: y + 0.55 });
        g.put("web", x, y);
        return true;
      }
    }
    return false;
  }

  // Props by theme and by what the room is for.
  function dress(G, g, r, th, freeIn) {
    const edge = () => freeIn(r, 1, true)[0], mid = () => freeIn(r)[0];
    const corners = [[r.x, r.y], [r.x + r.w - 1, r.y], [r.x, r.y + r.h - 1], [r.x + r.w - 1, r.y + r.h - 1]].filter(([x, y]) => r.cells.has(g.i(x, y)));
    const putC = (k, extra) => { for (const [x, y] of G.shuffle(corners.slice())) if (g.free(x, y) && !g.near4(x, y, t => "DS".includes(t))) return g.put(k, x, y, extra); return null; };
    const put = (k, at, extra) => at && g.put(k, at[0], at[1], extra);
    const big = r.cells.size >= 36;
    // pillars in big rectangular rooms
    if (big && !th.caves && G.chance(0.6) && r.w >= 7 && r.h >= 6) {
      for (const [x, y] of [[r.x + 1, r.y + 1], [r.x + r.w - 2, r.y + 1], [r.x + 1, r.y + r.h - 2], [r.x + r.w - 2, r.y + r.h - 2]]) if (g.free(x, y) && !g.near4(x, y, t => "DS".includes(t))) g.put("pillar", x, y);
    }
    // a pool or a pit (lava in the forge) in some big rooms
    if (big && G.chance(th.caves ? 0.2 : 0.35) && r.w >= 7 && r.h >= 6 && r.role !== "entrance") {
      const t = th.pool, x0 = r.x + 2 + G.ri(0, 1), y0 = r.y + 2 + G.ri(0, 1);
      for (let y = y0; y < r.y + r.h - 2; y++) for (let x = x0; x < r.x + r.w - 2; x++) if (g.free(x, y)) g.set(x, y, t, true);
    }
    const torch = () => { if (G.chance(th.caves ? 0.15 : 0.55)) put("torch", edge()); };
    switch (th === THEMES.crypt ? "crypt" : th === THEMES.caves ? "caves" : th === THEMES.forge ? "forge" : th === THEMES.sewers ? "sewers" : th === THEMES.temple ? "temple" : "hideout") {
      case "crypt":
        for (let k = 0; k < G.ri(1, big ? 4 : 2); k++) put("altar", mid(), { name: "Sarcophagus" });
        if (G.chance(0.4)) put("statue", edge(), { name: "Mourning statue" });
        for (let k = 0; k < G.ri(0, 2); k++) putC(G.chance(0.6) ? "web" : "rubble");
        if (G.chance(0.4)) put("shelf", edge(), { name: "Bone niche" });
        torch();
        break;
      case "caves":
        for (let k = 0; k < G.ri(1, 4); k++) put(G.chance(0.55) ? "rock" : "rubble", mid(), { r: G.ri(0, 3) });
        if (G.chance(0.35)) for (let k = 0; k < G.ri(1, 3); k++) put("web", edge());
        if (G.chance(0.25)) put("bush", mid(), { name: "Giant mushroom" });
        if (r.role === "entrance" && G.chance(0.5)) put("campfire", mid(), { name: "Old campfire" });
        break;
      case "forge":
        if (G.chance(0.6)) put("campfire", edge(), { name: "Forge" });
        for (let k = 0; k < G.ri(0, 2); k++) put("table", mid(), { name: "Anvil" });
        for (let k = 0; k < G.ri(0, 3); k++) putC(G.chance(0.5) ? "barrel" : "crate");
        if (G.chance(0.3)) put("statue", edge(), { name: "Dwarf statue" });
        torch();
        break;
      case "sewers":
        for (let k = 0; k < G.ri(0, 3); k++) putC(G.pick(["barrel", "crate", "rubble"]));
        if (G.chance(0.4)) put("web", edge());
        if (G.chance(0.25)) put("lever", edge(), { name: "Old sluice lever" });
        if (G.chance(0.2) && !big) for (let y = r.y; y < r.y + r.h; y++) { const x = r.x + (r.w >> 1); if (g.free(x, y) && !g.near4(x, y, t => "DS".includes(t))) g.set(x, y, "s", true); }
        break;
      case "temple":
        if (G.chance(0.5)) put("altar", edge(), { name: "Altar" });
        if (G.chance(0.5)) put("statue", edge());
        if (big && G.chance(0.6)) { const m = [r.cx, r.cy]; if (g.free(m[0], m[1])) g.put("rug", m[0], m[1]); }
        for (let k = 0; k < G.ri(0, 2); k++) put("chair", mid(), { name: "Pew", r: G.ri(0, 3) });
        torch();
        break;
      default:
        if (G.chance(0.5)) { const at = mid(); if (at) { g.put("table", at[0], at[1]); if (g.free(at[0] + 1, at[1])) g.put("chair", at[0] + 1, at[1], { r: 1 }); if (g.free(at[0] - 1, at[1])) g.put("chair", at[0] - 1, at[1], { r: 3 }); } }
        for (let k = 0; k < G.ri(0, 3); k++) putC(G.pick(["barrel", "crate", "bed"]));
        if (G.chance(0.3)) put("campfire", mid());
        torch();
    }
  }

  // ---- Grid walks ----------------------------------------------------------------------------------
  function bfsDist(g, x, y) {
    const d = new Map(), q = [[x, y]];
    d.set(g.i(x, y), 0);
    for (let h = 0; h < q.length; h++) {
      const [cx, cy] = q[h], cd = d.get(g.i(cx, cy));
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = cx + dx, ny = cy + dy, k = g.i(nx, ny);
        if (!g.ok(nx, ny) || d.has(k) || ".wh".includes(g.get(nx, ny))) continue;
        d.set(k, cd + 1);
        q.push([nx, ny]);
      }
    }
    return d;
  }
  function floodAvoid(g, x, y, blocked) {
    const seen = new Set([g.i(x, y)]), q = [[x, y]];
    while (q.length) {
      const [cx, cy] = q.pop();
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = cx + dx, ny = cy + dy, k = g.i(nx, ny);
        if (!g.ok(nx, ny) || seen.has(k) || blocked.has(k) || ".whS".includes(g.get(nx, ny))) continue;
        seen.add(k);
        q.push([nx, ny]);
      }
    }
    return seen;
  }

  ACEGen.add({
    id: "dungeon", name: "Dungeon", icon: "🏰",
    blurb: "A whole dungeon: rooms and corridors (or natural caves), doors, traps, loot chests, SRD monsters balanced for your party, an ambush, a boss, room descriptions that pop up as the party walks in, and a DM key in Notes.",
    fields: [
      { k: "theme", name: "Theme", type: "select", values: THEME_IDS, labels: THEME_IDS.map(k => `${THEMES[k].icon} ${THEMES[k].name}`), def: "crypt" },
      { k: "size", name: "Size", type: "select", values: ["small", "medium", "large", "huge"], labels: ["Small (about 6 rooms)", "Medium (about 10 rooms)", "Large (about 15 rooms)", "Huge (about 22 rooms)"], def: "medium" },
      { k: "level", name: "Party level", type: "number", min: 1, max: 20, def: 1 },
      { k: "party", name: "Players", type: "number", min: 1, max: 8, def: 4 },
      { k: "diff", name: "Fights", type: "select", values: ["easy", "medium", "hard", "deadly"], labels: ["Easy", "Medium", "Hard", "Deadly"], def: "medium" },
      { k: "floors", name: "Floors (linked by stairs)", type: "range", min: 1, max: 5, def: 1 },
      { k: "harder", name: "Each floor is one level harder", type: "check", def: true },
      { k: "traps", name: "Traps and locked doors", type: "range", min: 0, max: 3, labels: ["None", "A few", "Some", "Lots"], def: 2 },
      { k: "loot", name: "Treasure", type: "range", min: 0, max: 3, labels: ["None", "A little", "Normal", "Lots"], def: 2 },
      { k: "secrets", name: "Secret rooms", type: "check", def: true },
      { k: "fog", name: "Fog: players only see what they've explored", type: "check", def: true },
      { k: "name", name: "Name (leave empty to make one up)", type: "text", def: "", placeholder: "e.g. The Weeping Tombs" },
    ],
    make,
  });
  ACEGen.dungeonThemes = THEMES;
})();
