// ACE Tabletop: town and village generator (gen/town.js).
// Makes one scene: streets, a market square or village green, buildings you walk straight into (roofless, like
// every other Tabletop map) with furniture by what they are (inn, temple, smithy, shops, houses...), named NPC
// tokens with a look, a manner, what they want and sometimes a secret (DM-only notes), a town trouble that ties
// some of them together, a DM note with the who's who and shop prices (SRD), a rumours and hooks table (d10 rumours, true or false, and
// quest hooks with who offers them and the reward), a player handout and a
// world map pin. Every name is made up here from syllables and word lists: no names from published settings.
// Registers itself with the shared generator core (gen/core.js, window.ACEGen). makeTown is pure, so node can
// test it: node -e "require('./town.js').makeTown({size:'town'}, Math.random)".
(function () {
  "use strict";

  // ---- words -------------------------------------------------------------------------------------
  const FIRST_A = ["Ar", "Bel", "Bran", "Cor", "Da", "Del", "El", "Fen", "Gar", "Hal", "Is", "Jor", "Ka", "Lor", "Mar",
    "Ned", "Os", "Per", "Quin", "Ros", "Sel", "Tam", "Ul", "Ver", "Wil", "Yar", "Zel", "Ced", "Mab", "Tob", "Hes", "Odo",
    "Pip", "Rue", "Ser", "Wen", "Ald", "Bri", "Gil", "Lin", "Mor", "Nel", "Ot", "Ram", "Sim", "Tib", "Ys"];
  const FIRST_B = ["a", "en", "ic", "or", "wyn", "ra", "is", "an", "eth", "ia", "o", "ric", "ella", "mund", "ard", "ina",
    "ley", "rin", "dra", "bert", "isa", "nor", "et", "win", "y", "ock", "ette", "us"];
  const SUR_A = ["Ash", "Brook", "Copper", "Dun", "Fern", "Gold", "Hollow", "Iron", "Kettle", "Marsh", "Oak", "Pike",
    "Quill", "Reed", "Stone", "Thorn", "Wick", "Barley", "Hay", "Mill", "Moss", "Pebble", "Rook", "Salt", "Tallow",
    "Under", "Wether", "Bramble", "Cinder", "Flint", "Hearth", "Lark", "Nettle", "Penny", "Rush", "Swift", "Tumble"];
  const SUR_B = ["wood", "field", "more", "bottom", "hand", "son", "well", "ridge", "ley", "ford", "wright", "brook",
    "shaw", "ton", "foot", "kettle", "down", "by", "worth", "hill", "mantle", "weather", "dale"];
  const TOWN_A = ["Ash", "Bram", "Cold", "Dun", "Elder", "Fair", "Gorse", "Hart", "Kings", "Lark", "Mill", "Nettle",
    "Oak", "Pen", "Red", "Sedge", "Thorn", "Wil", "Wolf", "Yew", "Black", "Brack", "Crow", "Fox", "Glen", "Holly",
    "Lang", "Moor", "Old", "Rush", "Stag", "Tall", "Whit"];
  const TOWN_B = ["ford", "by", "wick", "stead", "bury", "holm", "dale", "mere", "ton", "well", "field", "combe",
    "hurst", "ley", "minster", "thorpe", "brook", "march"];
  const INN_A = ["Gilded", "Drowsy", "Crooked", "Laughing", "Rusty", "Silver", "Wandering", "Merry", "Sleeping", "Lucky",
    "Red", "Hungry", "Three-Legged", "Blind", "Green", "Jolly", "Muddy", "Lame", "Patient", "Painted", "Copper"];
  const INN_B = ["Tankard", "Goose", "Lantern", "Stag", "Kettle", "Badger", "Hearth", "Fiddle", "Boar", "Wheel", "Owl",
    "Plough", "Pony", "Cockerel", "Ferret", "Harp", "Ox", "Hound", "Candle", "Barrel", "Heron", "Toad"];

  const LOOKS = ["a broad, sunburnt face", "ink-stained fingers", "a missing front tooth", "a neat grey beard",
    "a braid down to the waist", "a crooked nose from an old break", "freckles everywhere", "a leather eyepatch",
    "flour up to the elbows", "a booming laugh", "very small spectacles", "a scar across one cheek",
    "a fine embroidered vest that has seen better days", "bare feet, always", "a pipe that is never lit",
    "a cough that never quite goes away", "bright red hair", "a silver ring on every finger", "a limp from a bad knee",
    "soot in every crease", "a straw hat with a feather", "an enormous moustache", "hands that never stop moving",
    "a tattoo of a fish on one forearm", "a heavy wool cloak, even indoors", "a shaved head", "kind, tired eyes"];
  const MANNERS = ["talks too much and too fast", "suspicious of strangers", "warm and nosy", "says as little as possible",
    "laughs at their own jokes", "quick to haggle", "very proud of the town", "polite but clearly busy",
    "gossips about everyone", "always complains about the weather", "nervous, jumps at loud noises",
    "blunt to the point of rude", "flirts with everyone", "religious and quotes proverbs", "dreams of leaving one day",
    "treats the party like their own children", "has a story for everything", "half deaf and shouts"];
  const SECRETS = ["owes a lot of money to someone out of town", "is not who they say they are: they ran from a debt in another town",
    "once robbed a merchant on the road and still has the coin buried", "is secretly in love with another NPC here",
    "steals small things from the market", "knows the town trouble better than they let on",
    "waters down what they sell", "writes anonymous letters about their neighbours",
    "has a sibling in the bandit gang on the road", "keeps a pet that is very much not allowed",
    "found an old map in a wall and hasn't told anyone", "can't read, and hides it carefully"];
  const WANTS_ANY = ["wants someone to fetch a parcel from the next town", "wants help fixing a roof before the rain",
    "wants news of a cousin who went off adventuring", "wants a rare herb from the woods for a sick relative",
    "wants a quiet life and no trouble from the party", "wants the party to settle a bet", "wants a letter delivered and no questions asked",
    "wants to sell the party something they don't need", "wants an escort to the next village",
    "wants a stray goat found", "wants to hear stories of the party's travels", "wants to join the party, badly"];

  // The town's trouble: a hook the DM can pull. wants: given to the reeve and a couple of others.
  const TROUBLES = [
    { t: "Something is taking livestock", hook: "Sheep and goats vanish from the edge of town at night. The tracks are too big for wolves.",
      wants: ["wants whatever is taking the sheep dealt with, and will pay 25 gp", "wants the night watch doubled",
        "lost two goats last week and wants someone to sit up with the herd"],
      rumours: ["Old tracks by the stream look like a bear's, but with too many claws.", "The shepherd's dog won't go past the last field any more."] },
    { t: "A missing apprentice", hook: "A young apprentice went to the old watchtower on a dare three nights ago and hasn't come back.",
      wants: ["wants the missing apprentice found, alive", "wants the old watchtower boarded up for good",
        "dared the apprentice to go, and feels sick about it"],
      rumours: ["Lights were seen in the old watchtower the night the apprentice went.", "The apprentice was asking about buried treasure."] },
    { t: "The well water has turned bad", hook: "The town well tastes of iron and people who drink it fall ill. Some blame a curse, some blame a neighbour.",
      wants: ["wants to know what is wrong with the well", "wants clean water carted in, and is charging too much for it",
        "is sick from the water and wants a healer"],
      rumours: ["Someone was seen at the well after dark with a sack.", "The sickness started the week the mine upstream reopened."] },
    { t: "Bandits on the road", hook: "A gang is charging a 'road toll' on travellers and carts. The guard says it's out of their hands.",
      wants: ["wants the toll gang driven off, and will pay 50 gp", "wants to get a cart of goods past the gang safely",
        "paid the toll and was robbed anyway, and wants their things back"],
      rumours: ["The gang's leader used to live in town.", "The guard captain's purse got heavier the week the toll began."] },
    { t: "Strange lights at the old chapel", hook: "Green lights flicker in the ruined chapel on the hill, and the bell rang last night though it has no rope.",
      wants: ["wants someone brave to look inside the old chapel", "wants the chapel left alone, nervously",
        "swears they saw their dead grandmother walking up the hill"],
      rumours: ["A stranger in a grey hood bought candles, lots of them.", "The chapel was shut after a priest went mad there, years ago."] },
    { t: "A stolen strongbox", hook: "A travelling merchant's strongbox was stolen from the inn. The town blames the newest arrival: possibly the party.",
      wants: ["wants the strongbox back and the thief in irons", "wants the party gone before there's more trouble",
        "knows who took the box but is scared to say"],
      rumours: ["The merchant was seen burying something the night before.", "The box was too heavy for one person to carry."] },
    { t: "A feud between two families", hook: "Two old families are one insult away from bloodshed over a boundary stone and a broken engagement.",
      wants: ["wants the feud ended before someone dies", "wants the other family humiliated",
        "wants to marry into the other family, secretly"],
      rumours: ["The boundary stone was moved, and someone saw who did it.", "Both families hired sellswords from the city."] },
    { t: "The harvest is rotting", hook: "Crops in the fields rot overnight in perfect circles. The farmers are frightened of a hungry winter.",
      wants: ["wants the rot stopped before the last field goes", "wants to buy grain cheap from desperate neighbours",
        "wants proof it isn't their fault"],
      rumours: ["A circle of mushrooms grew by the mill the day before the first rot.", "A pedlar sold 'blessed seed' here last spring."] },
  ];
  // Rumours: [text, true?]. The table marks which are true so the DM knows what pays off.
  const RUMOURS = [["The innkeeper waters the ale on market days.", true], ["A hermit in the woods pays gold for owl feathers.", true],
    ["There's an old smugglers' tunnel under one of the houses.", true], ["A noble's carriage went through at night without stopping.", true],
    ["The smith once made a sword for a famous hero.", false], ["Wolves have been heard closer to the road this year.", true],
    ["The temple keeps a relic in a locked chest behind the altar.", true], ["Someone in town is writing letters to a wizard.", true],
    ["The old mill is haunted, but only on rainy nights.", false], ["Prices doubled after the last tax collector came through.", true],
    ["A dragon was seen over the hills last month.", false], ["The reeve's grandfather was hanged as a bandit.", false],
    ["There's a cave behind the waterfall up the valley where goblins keep stolen sheep.", true],
    ["A travelling circus is coming next week.", false], ["Dig under the old oak by the crossroads and you'll find a dead man's coin.", true],
    ["The guard sergeant can be bribed with good brandy.", true], ["Somebody has been stealing washing off the lines.", true],
    ["The well is bottomless.", false]];
  // Hooks that aren't about the trouble: [who offers it, what, reward]
  const HOOKS = [["Shopkeeper", "a delivery of goods was lost on the road two miles out; find the cart", "15 gp and a discount"],
    ["Priest", "carry a sealed letter to a shrine three days away, and don't open it", "a potion of healing"],
    ["Smith", "fetch a sack of good ore from an old mine the miners are scared of", "a free weapon (up to 15 gp)"],
    ["Innkeeper", "a guest left without paying and took the inn's silver spoons", "free rooms for a month"],
    ["Farmer", "giant rats in the grain store, more every night", "10 gp and a cart ride anywhere"],
    ["Stablehand", "a prize horse was stolen, and the tracks lead into the woods", "a pony of your own"],
    ["Apothecary", "pick a rare moonflower that only blooms one night, deep in the marsh", "two potions of healing"],
    ["Reeve", "map the old ruins on the hill for the town records", "25 gp"],
    ["Retired adventurer", "find the sword they dropped in a cave thirty years ago", "the story of where it came from, and 30 gp"],
    ["Child", "their dog ran into the old crypt and won't come out", "a shiny button and undying love"]];
  // SRD prices (5e SRD basic rules equipment), so the DM has numbers ready.
  const SELLS = {
    store: "Backpack 2 gp, bedroll 1 gp, rope (50 ft) 1 gp, torch 1 cp, rations (1 day) 5 sp, waterskin 2 sp, tinderbox 5 sp, lantern (hooded) 5 gp, oil (flask) 1 sp, crowbar 2 gp, chalk 1 cp, blanket 5 sp",
    smithy: "Dagger 2 gp, handaxe 5 gp, spear 1 gp, mace 5 gp, shortsword 10 gp, longsword 15 gp, battleaxe 10 gp, shield 10 gp, chain shirt 50 gp, scale mail 50 gp, chain mail 75 gp, crossbow bolts (20) 1 gp, repairs 1 sp to 5 gp",
    apothecary: "Potion of healing 50 gp, antitoxin 50 gp, healer's kit 5 gp, herbalism kit 5 gp, perfume 5 gp, soap 2 cp, vial 1 gp",
    inn: "Ale (mug) 4 cp, wine (pitcher) 2 sp, modest meal 3 sp, comfortable meal 5 sp, modest room 5 sp a night, comfortable room 8 sp a night, stabling 5 sp a night",
    temple: "Healing (cure wounds) offering 10 gp, holy water (flask) 25 gp, a blessing for the road: whatever you can spare",
    bakery: "Bread (loaf) 2 cp, pie 1 sp, a week of trail biscuits (rations) 3 gp",
    tailor: "Common clothes 5 sp, traveller's clothes 2 gp, fine clothes 15 gp, a cloak mended 1 sp",
    stable: "Riding horse 75 gp, pony 30 gp, mule 8 gp, saddle (riding) 10 gp, feed 5 cp a day, stabling 5 sp a night",
    carpenter: "Ten-foot pole 5 cp, crowbar 2 gp, wooden shield 10 gp, cart 15 gp, ladder (10 ft) 1 sp, repairs by the job",
    fletcher: "Shortbow 25 gp, longbow 50 gp, arrows (20) 1 gp, quiver 1 gp, sling 1 sp, sling bullets (20) 4 cp",
  };
  // Shop kinds for the loot/shop thread's make_shop (general/smith/alchemist/magic/stable).
  const SHOP_KIND = { store: "general", smithy: "smith", apothecary: "alchemist", stable: "stable" };

  // What each building is: name on the sign, the job of whoever runs it, base NPC stats (SRD-ish), read-aloud.
  const KINDS = {
    inn: { job: "Innkeeper", floor: "o", read: n => `The warmth of ${n} hits you as you step in: a crackling hearth, the smell of stew and spilled ale, and a dozen heads turning to see who just walked in.` },
    tavern: { job: "Tavern keeper", floor: "o", read: n => `${n} is low, smoky and loud. Someone is losing badly at dice in the corner.` },
    temple: { job: "Priest", floor: "f", stat: "priest", read: n => `${n} is cool and quiet. Candles burn in rows before the altar, and your footsteps echo off the stone.` },
    store: { job: "Shopkeeper", floor: "o", read: n => `Shelves at ${n} sag under rope, lanterns, sacks and boots. A bell over the door announces you.` },
    smithy: { job: "Smith", floor: "f", read: n => `The heat of the forge at ${n} is like a wall. Hammer blows ring out, and half-finished blades hang on hooks.` },
    apothecary: { job: "Apothecary", floor: "o", read: n => `Bunches of drying herbs hang from the beams of ${n}, and the air smells of mint, smoke and something sour.` },
    bakery: { job: "Baker", floor: "o", read: n => `Fresh bread! ${n} smells wonderful, and the oven at the back glows orange.` },
    tailor: { job: "Tailor", floor: "o", read: n => `Bolts of cloth in every colour line the walls of ${n}. A half-made coat hangs on a wooden dummy.` },
    carpenter: { job: "Carpenter", floor: "o", read: n => `Sawdust covers the floor of ${n}, and the place smells of fresh pine.` },
    fletcher: { job: "Fletcher", floor: "o", read: n => `Bows of every length hang along the walls of ${n}, and goose feathers drift about the floor.` },
    stable: { job: "Stablehand", floor: "d", read: n => `${n} smells of hay and horse. Something in the back stall snorts at you.` },
    hall: { job: "Reeve", floor: "f", stat: "noble", read: n => `${n} has a long table, tall chairs and a faded banner of the town on the wall.` },
    guard: { job: "Guard sergeant", floor: "f", stat: "guard", read: n => `Bunks, a rack of spears and a table of half-eaten bread: ${n} is not tidy.` },
    house: { job: "Resident", floor: "o" },
  };
  const STATS = {       // SRD stat lines, as HP / AC
    commoner: { mhp: 4, ac: 10, init: 0 }, guard: { mhp: 11, ac: 16, init: 1 }, priest: { mhp: 27, ac: 13, init: 0 },
    noble: { mhp: 9, ac: 15, init: 1 }, veteran: { mhp: 58, ac: 17, init: 1 }, acolyte: { mhp: 9, ac: 10, init: 0 },
  };
  const NPC_COLOUR = "#2f9e44";

  // ---- the generator --------------------------------------------------------------------------------
  function makeTown(o, R) {
    o = o || {};
    R = typeof R === "function" ? R : Math.random;
    const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const pick = a => a[Math.floor(R() * a.length)];
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

    const size = ["hamlet", "village", "town"].includes(o.size) ? o.size : "village";
    const [cols, rows] = { hamlet: [44, 32], village: [60, 42], town: [80, 56] }[size];
    const walled = o.walls === "yes" || (o.walls !== "no" && size === "town");
    const river = !!o.river;
    const folk = Math.max(0, Math.min(3, o.people == null ? 2 : +o.people));
    const paved = size === "town";

    // names: never the same one twice
    const used = new Set();
    const uniq = f => { for (let i = 0; i < 40; i++) { const n = f(); if (!used.has(n)) { used.add(n); return n; } } return f(); };
    const first = () => pick(FIRST_A) + pick(FIRST_B);
    const surname = () => { let a = pick(SUR_A), b = pick(SUR_B); while (a.slice(-1).toLowerCase() === b[0]) b = pick(SUR_B); return a + b; };
    const person = () => uniq(() => `${first()} ${surname()}`);
    const town = (o.name && String(o.name).trim().slice(0, 30)) || uniq(() => { const a = pick(TOWN_A), b = pick(TOWN_B); return a + (a.toLowerCase().endsWith(b[0]) ? "e" : "") + b; });

    // ---- the grid. wl: "1" = walls go round this square (buildings), "0" = open ground
    const T = Array(cols * rows).fill("g"), WL = Array(cols * rows).fill("0");
    const ok = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
    const get = (x, y) => (ok(x, y) ? T[y * cols + x] : "#");
    const set = (x, y, t, walls = false) => { if (ok(x, y)) { T[y * cols + x] = t; WL[y * cols + x] = walls ? "1" : "0"; } };
    const reserved = new Set();         // squares nothing may be built on (the square, gate approaches)
    const taken = new Set();            // squares with a prop or a token on them
    const props = [], labels = [], tokens = [], trig = [], locked = [];
    const put = (k, x, y, r = 0, extra) => {
      if (!ok(x, y) || taken.has(y * cols + x)) return false;
      taken.add(y * cols + x);
      props.push({ k, x, y, r, ...(extra || {}) });
      return true;
    };
    const road = paved ? "f" : "d";
    const isRoad = (x, y) => reserved.has(`r${x},${y}`);
    const paveRoad = (x, y) => { if (!ok(x, y)) return; set(x, y, road); reserved.add(`r${x},${y}`); reserved.add(`${x},${y}`); };

    // ---- streets: a main street across, side lanes, cross streets down, and a square in the middle
    const W = paved ? 3 : 2;
    const mainY = Math.floor(rows / 2) - 1;
    const lanes = [mainY];
    if (size === "town") lanes.push(Math.max(4, mainY - 13), Math.min(rows - 6, mainY + 13));
    else if (size === "village") lanes.push(R() < 0.5 ? mainY - 11 : mainY + 11);
    const crossN = { hamlet: 1, village: 2, town: 3 }[size];
    const sqW = { hamlet: 7, village: 9, town: 13 }[size], sqH = { hamlet: 6, village: 7, town: 9 }[size];
    const cx = Math.floor(cols / 2) + ri(-3, 3), sq = { x: cx - (sqW >> 1), y: mainY + (W >> 1) - (sqH >> 1), w: sqW, h: sqH };
    const crossX = [cx - (W >> 1)];
    if (crossN >= 2) crossX.push(R() < 0.5 ? Math.floor(cols * 0.22) : Math.floor(cols * 0.76));
    if (crossN >= 3) crossX.push(crossX[1] < cols / 2 ? Math.floor(cols * 0.76) : Math.floor(cols * 0.22));
    const wallM = walled ? 3 : 0;                         // the town wall sits this far in from the edge
    for (const ly of lanes) {
      const main = ly === mainY, w = main ? W : 2;
      const x0 = main ? 0 : wallM + 1, x1 = main ? cols - 1 : cols - wallM - 2;
      for (let x = x0; x <= x1; x++) for (let k = 0; k < w; k++) paveRoad(x, ly + k);
    }
    const lo = Math.min(...lanes), hi = Math.max(...lanes);
    crossX.forEach((x, i) => {
      // the middle street runs right through (gates north and south in a walled town); the others join the lanes
      const y0 = i === 0 ? (size === "hamlet" ? mainY : 0) : lo, y1 = i === 0 ? rows - 1 : hi + 1;
      for (let y = y0; y <= y1; y++) for (let k = 0; k < 2; k++) paveRoad(x + k, y);
    });
    for (let y = sq.y; y < sq.y + sq.h; y++) for (let x = sq.x; x < sq.x + sq.w; x++) {
      if (size === "hamlet") { set(x, y, "g"); reserved.add(`${x},${y}`); } else paveRoad(x, y);
    }

    // ---- a river down one side, with bridges where the roads cross it
    let riverX = null;
    if (river) {
      riverX = crossX[0] > cols / 2 ? ri(Math.floor(cols * 0.12), Math.floor(cols * 0.3)) : ri(Math.floor(cols * 0.68), Math.floor(cols * 0.86));
      while (crossX.some(x => Math.abs(x - riverX) < 6)) riverX += riverX < cols / 2 ? -1 : 1;
      const ph = R() * 6;
      for (let y = 0; y < rows; y++) {
        const c = riverX + Math.round(Math.sin(y / 6 + ph) * 2);
        for (let x = c - 1; x <= c + 1; x++) {
          if (!ok(x, y)) continue;
          if (isRoad(x, y)) set(x, y, "o");               // a wooden bridge
          else set(x, y, "s");
          reserved.add(`${x},${y}`);
        }
        for (const x of [c - 2, c + 2]) if (ok(x, y) && !isRoad(x, y)) reserved.add(`${x},${y}`);   // the banks
      }
    }

    // ---- the town wall, with gates where the streets go out
    const gates = [];
    if (walled) {
      const m = wallM, x0 = m, y0 = m, x1 = cols - m - 1, y1 = rows - m - 1;
      const ring = [];
      for (let x = x0; x <= x1; x++) ring.push([x, y0], [x, y1]);
      for (let y = y0 + 1; y < y1; y++) ring.push([x0, y], [x1, y]);
      for (const [x, y] of ring) {
        if (isRoad(x, y)) { gates.push([x, y]); continue; }
        if (get(x, y) === "s") continue;                 // the river runs under the wall
        set(x, y, "w", true);
        reserved.add(`${x},${y}`);
      }
      for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {      // nothing built outside the wall
        if (x <= x0 || y <= y0 || x >= x1 || y >= y1) reserved.add(`${x},${y}`);
      }
    }

    // ---- buildings along the streets, doors facing the street
    const want = { hamlet: ri(6, 8), village: ri(12, 15), town: ri(22, 28) }[size];
    const bmax = { hamlet: [9, 8], village: [10, 8], town: [11, 9] }[size];
    const buildings = [];
    const free = (x, y, w, h) => {
      for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) {
        if (!ok(xx, yy) || xx < 1 || yy < 1 || xx > cols - 2 || yy > rows - 2) return false;
        if (reserved.has(`${xx},${yy}`) || get(xx, yy) !== "g") return false;
      }
      return true;
    };
    // street edges: [axis, fixed coordinate of the first square beyond the road, side (+1 / -1), from, to]
    const edges = [];
    for (const ly of lanes) {
      const w = ly === mainY ? W : 2;
      edges.push(["h", ly - 1, -1, 1, cols - 2], ["h", ly + w, 1, 1, cols - 2]);
    }
    for (const x of crossX) edges.push(["v", x - 1, -1, 1, rows - 2], ["v", x + 2, 1, 1, rows - 2]);
    // main street first, so the inn and shops end up there
    const order = edges.map((e, i) => ({ e, i, main: (e[0] === "h" && (e[1] === mainY - 1 || e[1] === mainY + W)) ? 0 : 1 }));
    order.sort((a, b) => a.main - b.main || R() - 0.5);
    for (const { e: [axis, at, side, from, to] } of order) {
      let p = from + ri(0, 2);
      while (p < to && buildings.length < want) {
        const along = ri(5, bmax[0]), deep = ri(5, bmax[1]);
        const gap = 1;                                    // a step between the road and the front wall
        let x, y, w, h, face;
        if (axis === "h") { w = along; h = deep; x = p; y = side < 0 ? at - gap - h + 1 : at + gap; face = side < 0 ? "S" : "N"; }
        else { w = deep; h = along; y = p; x = side < 0 ? at - gap - w + 1 : at + gap; face = side < 0 ? "E" : "W"; }
        if (free(x, y, w, h)) {
          buildings.push({ x, y, w, h, face, gap });
          for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) reserved.add(`${xx},${yy}`);
          p += along + ri(1, 3);
        } else p += 1;
      }
    }

    // ---- what each building is
    const sqC = [sq.x + sq.w / 2, sq.y + sq.h / 2];
    const dist = b => Math.hypot(b.x + b.w / 2 - sqC[0], b.y + b.h / 2 - sqC[1]);
    const area = b => b.w * b.h;
    const pool = buildings.slice().sort((a, b) => dist(a) - dist(b));
    const take = (kind, how) => {
      if (!pool.length) return null;
      let b;
      if (how === "big") b = pool.slice(0, 5).reduce((m, q) => (area(q) > area(m) ? q : m));
      else if (how === "biggest") b = pool.reduce((m, q) => (area(q) > area(m) ? q : m));
      else if (how === "far") b = pool[pool.length - 1];
      else b = pool[0];
      pool.splice(pool.indexOf(b), 1);
      b.kind = kind;
      return b;
    };
    const SHOPS = shuffle(["apothecary", "bakery", "tailor", "carpenter", "fletcher"]);
    take("inn", "big");
    if (size === "hamlet") { take("smithy"); if (buildings.length >= 7) take("store"); }
    else {
      take("temple", "biggest"); take("store"); take("smithy"); take("stable", "far");
      if (size === "village") SHOPS.slice(0, ri(1, 2)).forEach(k => take(k));
      else { take("hall"); take("guard"); take("tavern", "big"); SHOPS.slice(0, ri(3, 4)).forEach(k => take(k)); }
    }
    pool.forEach(b => { b.kind = "house"; });

    // ---- people
    const trouble = pick(TROUBLES);
    const troubleWants = shuffle(trouble.wants.slice());
    const npcs = [];                                      // for the DM note
    const npcTok = (name, job, x, y, stat, extra = {}) => {
      if (!ok(x, y) || taken.has(y * cols + x) || !"ofdg".includes(get(x, y))) return null;
      taken.add(y * cols + x);
      const s = STATS[stat] || STATS.commoner;
      const look = pick(LOOKS), manner = pick(MANNERS);
      const want = extra.want || pick(WANTS_ANY);
      const secret = extra.secret !== undefined ? extra.secret : (R() < 0.35 ? pick(SECRETS) : "");
      const where = extra.where ? ` at ${extra.where}` : "";
      let note = `${job}${where}. Has ${look}; ${manner}. Wants: ${want.replace(/^wants /, "")}.`;
      if (secret) note += ` Secret: ${secret}.`;
      if (extra.sells) note += " Prices in the town note.";
      note = note.slice(0, 500);
      tokens.push({ name, x, y, cat: "npc", c: NPC_COLOUR, size: 1, mhp: s.mhp, ac: s.ac, init: s.init, hidden: false, note });
      npcs.push({ name, job, where: extra.where || "", look, manner, want: want.replace(/^wants /, ""), secret });
      return name;
    };

    // ---- each building: walls, floor, door, inside
    const SIGN = {
      store: n => pick([`${n}'s Goods`, `${n} & Daughters`, "The Full Sack", "Odds and Ends"]),
      smithy: n => pick([`${n}'s Forge`, "The Anvil", "Hammer and Tongs", "The Red Iron"]),
      apothecary: n => pick([`${n}'s Remedies`, "The Green Bottle", "Herbs and Tinctures", "The Bitter Root"]),
      bakery: n => pick([`${n}'s Bakery`, "The Warm Loaf", "Crust and Crumb"]),
      tailor: n => pick([`${n}'s Tailoring`, "The Needle's Eye", "Thread and Thimble"]),
      carpenter: n => pick([`${n}'s Workshop`, "The Sawhorse", "Plank and Peg"]),
      fletcher: n => pick([`${n}'s Bows`, "The True Arrow", "Goose and Bowstring"]),
      stable: n => pick([`${n}'s Stables`, "The Horseshoe", "The Hay Barn"]),
      temple: () => pick(["Temple of the Dawn", "Shrine of the Harvest", "Chapel of the Quiet Light", "House of the Hearth Mother", "Temple of the Open Hand"]),
      hall: () => `${town} Town Hall`,
      guard: () => "Guard House",
    };
    const places = [];                                     // for the notes: name, kind, who runs it
    const shops = [];
    let innName = null;
    for (const b of buildings) {
      const kind = b.kind, K = KINDS[kind];
      const fl = K.floor;
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
        const edge = x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1;
        set(x, y, edge ? "w" : fl, true);
      }
      // local frame: u runs along the front wall, v goes back from it (0 = just inside the front wall)
      const I = { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 };
      const U = b.face === "N" || b.face === "S" ? I.w : I.h, V = b.face === "N" || b.face === "S" ? I.h : I.w;
      const at = (u, v) => {
        if (b.face === "N") return [I.x + u, I.y + v];
        if (b.face === "S") return [I.x + u, I.y + I.h - 1 - v];
        if (b.face === "W") return [I.x + v, I.y + u];
        return [I.x + I.w - 1 - v, I.y + u];
      };
      const rotFace = { N: 0, E: 1, S: 2, W: 3 }[b.face];      // props turned to face the door
      // the door: on the front wall, off-centre a little; a path out to the street
      const du = Math.max(0, Math.min(U - 1, (U >> 1) + ri(-1, 1)));
      const [ix, iy] = at(du, 0);
      const out = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] }[b.face];
      const dx = ix + out[0], dy = iy + out[1];
      set(dx, dy, "D", true);
      b.door = [dx, dy];
      for (let k = 1; k <= b.gap + 1; k++) {
        const px = dx + out[0] * k, py = dy + out[1] * k;
        if (ok(px, py) && get(px, py) === "g") set(px, py, paved ? road : "d");
      }
      if (kind === "house" && R() < 0.25) locked.push(`${dx},${dy}`);
      const nearDoor = (x, y) => Math.abs(x - ix) + Math.abs(y - iy) <= 1;
      const pu = (k, u, v, r = 0, extra) => {
        if (u < 0 || v < 0 || u >= U || v >= V) return false;
        const [x, y] = at(u, v);
        if (nearDoor(x, y) || !"ofd".includes(get(x, y))) return false;
        return put(k, x, y, r, extra);
      };
      const who = (name, job, u, v, stat, extra) => {
        for (const [a, c] of [[u, v], [u + 1, v], [u - 1, v], [u, v - 1], [u, v + 1], [u + 1, v - 1], [u - 1, v - 1]]) {
          if (a < 0 || c < 0 || a >= U || c >= V) continue;
          const [x, y] = at(a, c);
          if (nearDoor(x, y)) continue;
          const r = npcTok(name, job, x, y, stat, extra);
          if (r) return r;
        }
        return null;
      };
      const wallLocal = (u, v) => { const [x, y] = at(u, v); set(x, y, "w", true); };
      const doorLocal = (u, v) => { const [x, y] = at(u, v); set(x, y, "D", true); };
      const mid = U >> 1;
      const owner = person(), ownerSur = owner.split(" ")[1];
      let sign = null;

      if (kind === "inn" || kind === "tavern") {
        sign = `The ${pick(INN_A)} ${pick(INN_B)}`;
        while (used.has(sign)) sign = `The ${pick(INN_A)} ${pick(INN_B)}`;
        used.add(sign);
        if (kind === "inn") innName = sign;
        let hallV = V;
        if (kind === "inn" && V >= 7 && U >= 6) {        // guest rooms along the back, each with its own door
          const pv = V - 3;
          for (let u = 0; u < U; u++) wallLocal(u, pv);
          for (let u0 = 0; u0 + 1 < U; u0 += 3) {
            // a divider, unless it would leave a one-square closet with no door at the end: that room gets it instead
            if (u0 + 2 < U && u0 + 4 < U) { wallLocal(u0 + 2, V - 2); wallLocal(u0 + 2, V - 1); }
            doorLocal(u0, pv);
            pu("bed", u0 + 1, V - 1, (rotFace + 2) % 4);
            pu("chest", u0, V - 1);
          }
          hallV = pv;
        }
        pu("campfire", 0, hallV - 1);                    // the hearth
        pu("rug", 1, hallV - 1); pu("rug", 1, hallV - 2);
        for (let v = 1; v < Math.min(hallV - 1, 4); v++) pu("table", U - 2, v);   // the bar
        pu("barrel", U - 1, 1); pu("barrel", U - 1, hallV - 1); pu("shelf", U - 1, Math.min(hallV - 1, 3));
        for (let u = 1; u < U - 3; u += 3) for (let v = 2; v < hallV - 1; v += 3) {
          if (pu("table", u, v)) { pu("chair", u - 1, v, 1); pu("chair", u + 1, v, 3); }
        }
        who(owner, K.job, U - 1, 2, "commoner", { where: sign, sells: true });
        if (kind === "inn") {
          who(person(), "Serving hand", 2, 1, "commoner", { where: sign });
          const patrons = [0, 1, 2, 3][folk];
          for (let i = 0; i < patrons; i++) {
            const u = 1 + 3 * ri(0, Math.max(0, Math.floor((U - 4) / 3) - 1)), v = 2 + 3 * ri(0, Math.max(0, Math.floor((hallV - 3) / 3) - 1));
            who(person(), pick(["Traveller", "Farmer", "Pedlar", "Off-duty guard", "Drover", "Retired adventurer", "Minstrel"]), u - 1, v, R() < 0.15 ? "veteran" : "commoner", { where: sign });
          }
        }
      } else if (kind === "temple") {
        sign = SIGN.temple();
        pu("altar", mid, V - 1);
        pu("statue", Math.max(0, mid - 2), V - 1); pu("statue", Math.min(U - 1, mid + 2), V - 1);
        for (let v = 1; v < V - 1; v++) pu("rug", mid, v);
        for (let v = 1; v < V - 1; v += 2) { if (U > 4) { pu("pillar", 0, v); pu("pillar", U - 1, v); } }
        pu("torch", 0, V - 1); pu("torch", U - 1, V - 1);
        if (U >= 5 && V >= 5) for (let v = 1; v < V - 2; v += 2) { pu("chair", mid - 1, v, rotFace); pu("chair", mid + 1, v, rotFace); }
        who(owner, K.job, mid, V - 2, "priest", { where: sign, sells: true });
        who(person(), "Acolyte", mid + 1, V - 2, "acolyte", { where: sign });
      } else if (kind === "hall") {
        sign = SIGN.hall();
        for (let u = 1; u < U - 1; u++) pu("table", u, V >> 1);
        for (let u = 1; u < U - 1; u += 2) { pu("chair", u, (V >> 1) - 1, 2); pu("chair", u, (V >> 1) + 1, 0); }
        pu("shelf", 0, V - 1); pu("chest", U - 1, V - 1); pu("statue", mid, V - 1);
      } else if (kind === "guard") {
        sign = SIGN.guard();
        pu("bed", 0, V - 1); pu("bed", 2, V - 1); if (U > 5) pu("bed", 4, V - 1);
        pu("table", mid, 1); pu("chair", mid + 1, 1, 3); pu("chest", U - 1, V - 1); pu("barrel", U - 1, 1); pu("torch", 0, 1);
        who(owner, K.job, mid - 1, 2, "veteran", { where: sign });
        who(person(), "Guard", 1, V - 2, "guard", { where: sign });
      } else if (kind === "house") {
        pu("bed", 0, V - 1, (rotFace + 2) % 4);
        if (U > 4 && R() < 0.6) pu("bed", 2, V - 1, (rotFace + 2) % 4);
        pu("chest", 1, V - 1);
        pu("table", U - 2, 1); pu("chair", U - 3, 1, 1);
        if (R() < 0.6) pu("campfire", U - 1, V - 1);
        if (R() < 0.5) pu("shelf", U - 1, Math.max(1, V - 3));
        if (R() < 0.3) pu("barrel", 0, 1);
        if (R() < 0.3) pu("rug", mid, V >> 1);
        const live = [0.25, 0.45, 0.65, 0.9][folk];
        b.resident = R() < live ? who(`${first()} ${ownerSur}`, pick(["Farmer", "Weaver", "Fisher", "Shepherd", "Woodcutter", "Labourer", "Widow", "Retired soldier", "Midwife", "Cooper", "Potter", "Beekeeper"]), mid, V - 2, "commoner", { where: `the ${ownerSur} home` }) : null;
        b.family = ownerSur;
      } else {
        // shops: a counter across the room, stock behind it, the keeper behind the counter
        sign = (SIGN[kind] || (n => n))(ownerSur);
        const cv = Math.max(1, V - 3);
        for (let u = 1; u < U - 1; u++) if (u !== U - 2) pu("table", u, cv);
        for (let u = 0; u < U; u += 2) pu(kind === "stable" ? "crate" : "shelf", u, V - 1, (rotFace + 2) % 4);
        if (kind === "smithy") { pu("campfire", 0, V - 2); pu("rock", 1, V - 2); pu("barrel", U - 1, 1); pu("crate", 0, 1); }
        else if (kind === "bakery") { pu("campfire", U - 1, V - 2); pu("barrel", 0, 1); pu("barrel", 1, 1); }
        else if (kind === "apothecary") { pu("barrel", 0, 1); pu("table", U - 1, 1); }
        else if (kind === "stable") { for (let v = 1; v < V - 1; v += 2) { pu("crate", 0, v); pu("barrel", U - 1, v); } }
        else { pu("crate", 0, 1); pu("barrel", U - 1, 1); }
        who(owner, K.job, mid, Math.min(V - 2, cv + 1), "commoner", { where: sign, sells: !!SELLS[kind] });
        if (kind === "smithy" && folk >= 2) who(person(), "Apprentice smith", 1, V - 3, "commoner", { where: sign });
      }
      b.sign = sign; b.owner = owner;
      if (sign) {
        labels.push({ x: b.x + b.w / 2, y: b.y + 0.5, text: sign.slice(0, 40), dm: false });
        places.push({ name: sign, kind, owner, sells: SELLS[kind] || "" });
        if (SHOP_KIND[kind]) shops.push({ kind: SHOP_KIND[kind], size, name: sign, keeper: owner });
        if (K.read) {
          trig.push({ name: sign.slice(0, 40), when: "enter", do: "text", who: "them", once: true,
            x: I.x, y: I.y, w: I.w, h: I.h, text: K.read(sign) });
        }
      } else {
        labels.push({ x: b.x + b.w / 2, y: b.y + 0.5, text: `${b.family} home`.slice(0, 40), dm: true });
      }
    }

    // ---- the square: the well, market stalls, a statue in a town; the green with a big tree in a hamlet
    const scx = sq.x + (sq.w >> 1), scy = sq.y + (sq.h >> 1);
    put("well", scx, scy);
    if (size === "town") put("statue", scx, sq.y + 1);
    if (size === "hamlet") { put("tree", sq.x, sq.y); put("tree", sq.x + sq.w - 1, sq.y + sq.h - 1); }
    else {
      const stalls = [[sq.x + 1, sq.y + 1], [sq.x + sq.w - 2, sq.y + 1], [sq.x + 1, sq.y + sq.h - 2], [sq.x + sq.w - 2, sq.y + sq.h - 2]];
      for (const [x, y] of stalls) { if (put("table", x, y)) { put("crate", x + (x < scx ? -1 : 1), y); } }
      if (size === "town") { put("barrel", sq.x + 3, sq.y + 1); put("crate", sq.x + sq.w - 4, sq.y + sq.h - 2); }
    }
    labels.push({ x: scx + 0.5, y: sq.y + sq.h - 0.5, text: size === "hamlet" ? `${town} green` : `${town} market square`, dm: false });
    // the reeve (or the elder in a hamlet) is out in the square, worried about the trouble
    const reeveJob = size === "town" ? "Reeve" : size === "village" ? "Village elder" : "Hamlet elder";
    const hall = buildings.find(b => b.kind === "hall");
    const reeveSpot = hall ? null : [scx + 1, scy];
    const reeve = person();
    if (hall) {
      const I = { x: hall.x + 1, y: hall.y + 1, w: hall.w - 2, h: hall.h - 2 };
      for (let y = I.y; y < I.y + I.h; y++) for (let x = I.x; x < I.x + I.w; x++) {
        if (npcTok(reeve, reeveJob, x, y, "noble", { where: hall.sign, want: troubleWants[0] })) { y = 1e9; break; }
      }
    } else npcTok(reeve, reeveJob, reeveSpot[0], reeveSpot[1], "commoner", { where: "the square", want: troubleWants[0] });
    // two more people tied to the trouble: pick from the shopkeepers and residents
    const others = tokens.filter(t => t.name !== reeve);
    shuffle(others).slice(0, 2).forEach((t, i) => {
      const w = troubleWants[i + 1];
      const n = npcs.find(q => q.name === t.name);
      if (!n || !w) return;
      n.want = w.replace(/^wants /, "");
      t.note = t.note.replace(/Wants: [^.]*\./, `Wants: ${n.want}.`).slice(0, 500);
    });
    // guards: at each gate in a walled town, and a pair in the square
    if (size !== "hamlet") {
      const spots = [];
      const seen = new Set();
      for (const [x, y] of gates) {                       // one guard just inside each gate
        const key = `${Math.round(x / 4)},${Math.round(y / 4)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const ix = x <= wallM ? x + 1 : x >= cols - wallM - 1 ? x - 1 : x, iy = y <= wallM ? y + 1 : y >= rows - wallM - 1 ? y - 1 : y;
        spots.push([ix, iy]);
      }
      spots.push([sq.x, sq.y + (sq.h >> 1)]);
      if (size === "town") spots.push([sq.x + sq.w - 1, sq.y + (sq.h >> 1)]);
      for (const [x, y] of spots) npcTok(person(), "Town guard", x, y, "guard", { where: "on watch" });
    }
    // people out on the streets
    const streetFolk = [0, 1, 3, 6][folk] + (size === "town" ? 2 : 0);
    const roadSquares = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (isRoad(x, y) && get(x, y) === road) roadSquares.push([x, y]);
    shuffle(roadSquares);
    let placed = 0;
    for (const [x, y] of roadSquares) {
      if (placed >= streetFolk) break;
      if (walled && (x <= wallM || y <= wallM || x >= cols - wallM - 1 || y >= rows - wallM - 1)) continue;
      if (npcTok(person(), pick(["Pedlar", "Child chasing a hen", "Town crier", "Pilgrim", "Beggar", "Cart driver", "Washerwoman", "Busker", "Herb seller", "Chimney sweep"]), x, y, "commoner", { where: "the street" })) placed++;
    }

    // ---- the countryside: trees and bushes on open grass, a few rocks and fences of bushes
    const treeP = [0.05, 0.08, 0.1][["town", "village", "hamlet"].indexOf(size)];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (get(x, y) !== "g" || taken.has(y * cols + x)) continue;
      const nearStuff = [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([a, c]) => "wDdfos".includes(get(x + a, y + c)));
      if (nearStuff || (x >= sq.x - 1 && x <= sq.x + sq.w && y >= sq.y - 1 && y <= sq.y + sq.h)) continue;
      const inside = walled && x > wallM && y > wallM && x < cols - wallM - 1 && y < rows - wallM - 1;
      const r = R(), p = inside ? treeP * 0.35 : treeP;
      if (r < p) put("tree", x, y, ri(0, 3));
      else if (r < p * 1.6) put("bush", x, y);
      else if (r < p * 1.75) put("rock", x, y, ri(0, 3));
    }

    // ---- where the party comes in: the west end of the main street
    const spawn = { x: 0, y: mainY, w: 2, h: W };

    // ---- notes
    const lines = [];
    lines.push(`${town} is a ${size}${walled ? " behind a stone wall" : ""}${river ? " on a river" : ""}, about ${({ hamlet: "40", village: "200", town: "1,500" })[size]} people.`);
    lines.push("");
    lines.push(`TROUBLE: ${trouble.t}. ${trouble.hook}`);
    lines.push("");
    lines.push("PLACES");
    for (const p of places) lines.push(`- ${p.name} (${p.kind === "hall" ? "town hall" : p.kind === "guard" ? "guard house" : p.kind}), run by ${p.owner}.${p.sells ? ` Sells: ${p.sells}.` : ""}`);
    const homes = buildings.filter(b => b.kind === "house");
    if (homes.length) lines.push(`- Homes: ${homes.map(b => `the ${b.family} family`).join(", ")}.`);
    lines.push("", "People are in their own note, and each one's token carries their full note.");
    const notes = [{ title: `${town} (DM)`.slice(0, 60), text: lines.join("\n").slice(0, 6000), shared: false }];
    // the people, split over more than one note if a busy town needs it (a note holds 6,000 characters)
    const ppl = npcs.map(n => `- ${n.name}, ${n.job.toLowerCase()}${n.where ? ` (${n.where})` : ""}: ${n.manner}. Wants ${n.want}.${n.secret ? ` Secret: ${n.secret}.` : ""}`);
    const pages = [[]];
    let len = 0;
    for (const l of ppl) { if (len + l.length > 5800) { pages.push([]); len = 0; } pages[pages.length - 1].push(l); len += l.length + 1; }
    pages.forEach((pg, i) => notes.push({ title: `${town}: people${pages.length > 1 ? ` ${i + 1}` : ""}`.slice(0, 60), text: pg.join("\n"), shared: false }));
    // the rumours and hooks table: d10 rumours (true or not), d6 quest hooks with who offers them and the reward
    const rum = shuffle(RUMOURS.slice()).slice(0, 8).concat(trouble.rumours.map(r => [r, true]));
    shuffle(rum);
    const byJob = j => npcs.find(n => n.job.toLowerCase().startsWith(j.toLowerCase()));
    const hooks = [[(npcs.find(n => n.name === reeve) || {}).name || reeve, `${trouble.t.toLowerCase()}: ${trouble.hook}`, size === "hamlet" ? "10 gp each and the town's thanks" : "25 gp each"]];
    npcs.filter(n => trouble.wants.some(w => w.replace(/^wants /, "") === n.want) && n.name !== reeve)
      .forEach(n => hooks.push([n.name, `wants ${n.want} (part of the town's trouble).`, pick(["whatever they can scrape together (2d10 gp)", "a family heirloom", "free meals for a month", "10 gp"])]));
    for (const [job, what, pay] of shuffle(HOOKS.slice())) {
      if (hooks.length >= 6) break;
      const n = byJob(job);
      if (job !== "Child" && job !== "Farmer" && job !== "Retired adventurer" && !n) continue;
      hooks.push([n ? n.name : `A local ${job.toLowerCase()}`, what + ".", pay]);
    }
    const rh = [`Rumours heard in ${town}. Roll a d10 when someone asks around, buys a round or chats at the well.`, ""];
    rum.forEach(([r, t], i) => rh.push(`${i + 1}. ${r}${t ? "" : "  (FALSE)"}`));
    rh.push("", `Quest hooks. Roll a d${hooks.length} or pick one.`, "");
    hooks.forEach(([who, what, pay], i) => rh.push(`${i + 1}. ${who}: ${cap(what)} Reward: ${pay}.`));
    notes.push({ title: `${town}: rumours and hooks`.slice(0, 60), text: rh.join("\n").slice(0, 6000), shared: false });
    if (o.handout !== false) {
      const h = [`Welcome to ${town}, a ${size}${river ? " on the river" : ""}${walled ? " inside a sturdy wall" : ""}.`, ""];
      if (innName) h.push(`Beds and hot food at ${innName}.`);
      for (const p of places) if (p.name !== innName && p.kind !== "guard") h.push(`- ${p.name}`);
      h.push("", `Folk here are talking about one thing: ${trouble.t.toLowerCase()}.`);
      notes.push({ title: `Welcome to ${town}`.slice(0, 60), text: h.join("\n"), shared: true });
    }
    const marks = o.pin !== false ? [{ name: town, text: `A ${size}. ${trouble.t}.`, x: 0.3 + R() * 0.4, y: 0.3 + R() * 0.4, shown: false, sc: "town" }] : [];

    return {
      scenes: [{
        key: "town", name: town.slice(0, 40), cols, rows,
        tiles: T.join(""), wl: WL.join(""), props, locked, labels, tokens, trig, spawn, fog: !!o.fog,
      }],
      notes, marks, shops,
      done: "The people, the town's trouble, rumours and hooks are in Notes, and every NPC token has its own note.",
      // handy for tests and for the dialog's summary line
      summary: `${town}: ${buildings.length} buildings, ${tokens.length} people. Trouble: ${trouble.t}.`,
    };
  }

  const def = {
    id: "town", name: "Town", icon: "🏘️",
    blurb: "A hamlet, village or town: streets, a market square, buildings you walk into (inn, temple, smithy, shops, homes), named NPCs with what they want, a town trouble, a rumours and hooks table, and a hidden pin on the world map.",
    fields: [
      { k: "size", name: "Size", type: "select", values: ["hamlet", "village", "town"], labels: ["Hamlet (44 × 32)", "Village (60 × 42)", "Town (80 × 56)"], def: "village" },
      { k: "name", name: "Name (blank for a random one)", type: "text", def: "" },
      { k: "walls", name: "Town wall", type: "select", values: ["auto", "yes", "no"], labels: ["Towns only", "Yes, with gates", "No wall"], def: "auto" },
      { k: "river", name: "River with bridges", type: "check", def: false },
      { k: "people", name: "Townsfolk", type: "range", values: [0, 1, 2, 3], labels: ["Just the keepers", "A few", "Some", "Busy"], def: 2 },
      { k: "fog", name: "Fog of war", type: "check", def: false },
      { k: "handout", name: "Player handout note", type: "check", def: true },
      { k: "pin", name: "Pin on the world map (hidden)", type: "check", def: true },
    ],
    make(opts, G) {
      const R = G && (typeof G.rng === "function" ? G.rng : typeof G.random === "function" ? G.random : null);
      return makeTown(opts || {}, R || Math.random);
    },
  };

  if (typeof module !== "undefined" && module.exports) module.exports = { makeTown, def };
  if (typeof window !== "undefined") {
    (window.ACEGen && window.ACEGen.add) ? window.ACEGen.add(def) : ((window.ACEGenQueue = window.ACEGenQueue || []).push(def));
  }
})();
