// ACE Tabletop NPC generator: rolls a name, race, job, look, quirk, motive, secret and voice, and paints a
// portrait for the token. All the words and the portrait drawing are original to ACE (no book text).
// window.AceNpc = { roll, reroll, paint, open }. dnd.js calls open(ctx) with what the window needs.
(function () {
  "use strict";
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  function rng(seed) {                         // mulberry32: the same seed always paints the same face
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const newSeed = () => Math.floor(Math.random() * 2 ** 31);

  // ---- Words ------------------------------------------------------------------------------------
  // race: [name, how often, first names, family names (or "" for none)]
  const RACES = {
    human: ["Human", 30,
      ["Aldric", "Bren", "Cassia", "Dunstan", "Edda", "Fenwick", "Garran", "Hilde", "Isolde", "Jory", "Kestra", "Lowell", "Maren", "Nils", "Odessa",
        "Perrin", "Quenna", "Roderick", "Sabine", "Tobin", "Ursa", "Vance", "Wren", "Yorick", "Tamsin", "Corwin", "Mabel", "Elric", "Hester", "Ansel"],
      ["Ashford", "Blackwood", "Coldwater", "Dunmore", "Fairweather", "Greaves", "Hollis", "Kettering", "Larkspur", "Marsh", "Oakes", "Pembrook",
        "Ravensworth", "Stout", "Thatcher", "Underhill", "Vale", "Whitlock", "Brightwater", "Fenn"]],
    elf: ["Elf", 10,
      ["Aelindra", "Caelith", "Elowen", "Faelar", "Ilyndra", "Lirael", "Naeris", "Sylvaris", "Thalion", "Vaeril", "Ysolde", "Aerith", "Ivellen",
        "Saelwyn", "Taranel", "Mythrin", "Elandor", "Quilliath", "Rhovan", "Nimwen"],
      ["Moonbrook", "Silverfrond", "Starwhisper", "Dawnpetal", "Nightbreeze", "Leafsong", "Mistvale", "Sunwillow", "Amberglen", "Thornshade"]],
    dwarf: ["Dwarf", 10,
      ["Borin", "Dagna", "Eberk", "Gunnhild", "Harbek", "Kathra", "Morgran", "Orsik", "Rurik", "Thrain", "Vistra", "Brottor", "Helja", "Torgga",
        "Dolgrin", "Barra", "Kildrak", "Sannl", "Fargrim", "Ilde"],
      ["Ironfist", "Stonebeard", "Copperkettle", "Deepdelver", "Anvilborn", "Goldhand", "Hammerfall", "Flintheart", "Graniteshield", "Blackforge"]],
    halfling: ["Halfling", 9,
      ["Bramble", "Cora", "Daisy", "Eldon", "Finnick", "Gilly", "Hob", "Lavinia", "Merric", "Nedda", "Pip", "Rosie", "Tolly", "Wim", "Poppy",
        "Milo", "Tansy", "Jem", "Bertie", "Clover"],
      ["Applebottom", "Brushgather", "Goodbarrel", "Greenbottle", "Highhill", "Kettlewhistle", "Tealeaf", "Thorngage", "Underbough", "Puddlefoot"]],
    gnome: ["Gnome", 7,
      ["Alston", "Bimpnottin", "Carlin", "Dimble", "Ellyjobell", "Fonkin", "Gimble", "Lilli", "Nackle", "Orla", "Pock", "Roondar", "Seebo",
        "Tana", "Wrenn", "Zook", "Fizzwick", "Nyx", "Quibble", "Tinker"],
      ["Beren", "Cogsworth", "Fiddlefen", "Gearspinner", "Murnig", "Nackleby", "Sprocket", "Timbers", "Whistlebrass", "Brassbuckle"]],
    halfelf: ["Half-elf", 8, null, null],
    halforc: ["Half-orc", 8,
      ["Dench", "Feng", "Gell", "Henk", "Holg", "Imsh", "Krusk", "Ront", "Shump", "Thokk", "Baggi", "Emen", "Engong", "Kansif", "Myev", "Neega",
        "Ovak", "Sutha", "Vola", "Yevelda"],
      ""],
    tiefling: ["Tiefling", 8,
      ["Akmen", "Barakas", "Damakos", "Ekemon", "Iados", "Kairon", "Leucis", "Mordai", "Skamos", "Anakis", "Bryseis", "Criella", "Kallista",
        "Nemeia", "Orianna", "Rieta"],
      ["Hope", "Ardent", "Sorrow", "Quiet", "Ember", "Ruin", "Lament", "Glory", "Temperance", "Wander", "Mercy", "Vigil"]],
    dragonborn: ["Dragonborn", 7,
      ["Arjhan", "Balasar", "Donaar", "Ghesh", "Kriv", "Medrash", "Nadarr", "Pandjed", "Rhogar", "Torinn", "Akra", "Biri", "Daar", "Harann",
        "Kava", "Mishann", "Sora", "Thava", "Uadjit", "Vrakh"],
      ["Clethtinthiallor", "Delmirev", "Kepeshkmolik", "Kimbatuul", "Myastan", "Nemmonis", "Prexijandilin", "Verthisathurgiesh", "Yarjerit", "Daardendrian"]],
  };
  const RACE_KEYS = Object.keys(RACES);
  const AGES = [["young", "Young", 3], ["adult", "Adult", 5], ["old", "Old", 2]];

  // job: [name, clothes colour, hat, game-icons fallback]
  const JOBS = {
    innkeeper: ["Innkeeper", "#8a5a2b", "", "beer-stein"], smith: ["Blacksmith", "#3f3f46", "", "anvil"], guard: ["Town guard", "#5b6b7e", "helm", "guards"],
    merchant: ["Merchant", "#7c3aed", "cap", "shop"], farmer: ["Farmer", "#7a8b3a", "straw", "farmer"], priest: ["Priest", "#e8e0c8", "hood", "sun-priest"],
    scholar: ["Scholar", "#2b4a7a", "", "book-cover"], sailor: ["Sailor", "#1f5f8b", "bandana", "anchor"], hunter: ["Hunter", "#4d5d2f", "hood", "bow-arrow"],
    thief: ["Pickpocket", "#2a2a33", "hood", "hood"], noble: ["Noble", "#7f1d1d", "circlet", "crown"], healer: ["Healer", "#3a7d6b", "", "holy-symbol"],
    bard: ["Bard", "#b4235a", "feather", "lyre"], beggar: ["Beggar", "#6b5e4d", "", "hood"], miner: ["Miner", "#57534e", "cap", "anvil"],
    fisher: ["Fisher", "#40707a", "cap", "sailboat"], cook: ["Cook", "#d6d3d1", "", "beer-stein"], stable: ["Stablehand", "#8a6a3f", "straw", "horse-head"],
    alchemist: ["Alchemist", "#4a6b2a", "", "witch-face"], ferry: ["Ferryman", "#3b4d5c", "hood", "sailboat"], grave: ["Gravedigger", "#3a3a3a", "cap", "grim-reaper"],
    merc: ["Sellsword", "#6b4226", "helm", "crossed-swords"], scribe: ["Scribe", "#4b5a75", "", "book-cover"], baker: ["Baker", "#e7d8b5", "", "farmer"],
    tailor: ["Tailor", "#9d4edd", "", "shop"], herbalist: ["Herbalist", "#3f7a3a", "", "oak-leaf"], captain: ["Watch captain", "#3c4a63", "helm", "black-knight-helm"],
    rat: ["Rat catcher", "#5e4b3c", "cap", "rat"], candle: ["Candlemaker", "#a16207", "", "shop"], tax: ["Tax collector", "#1f2937", "cap", "crown"],
    hermit: ["Hermit", "#5a5245", "hood", "hood"], wizard: ["Hedge wizard", "#3730a3", "wizard", "wizard-face"],
  };
  const JOB_KEYS = Object.keys(JOBS);

  // look: [what the DM reads out, portrait tag]
  const LOOKS = [
    ["A scar runs through one eyebrow", "scar"], ["Wears a patch over one eye", "patch"], ["Freckles everywhere", "freckles"],
    ["Ink-stained fingers and squinting eyes", ""], ["Missing a front tooth, grins anyway", "gap"], ["Spotless clothes, not a hair out of place", ""],
    ["Wears far too much jewellery", "earring"], ["A faded tattoo on the cheek", "tattoo"], ["Rosy cheeks and a big laugh", "blush"],
    ["Tired eyes with dark rings under them", "tired"], ["Burn marks up both arms", ""], ["Always has a pipe between their teeth", "pipe"],
    ["Wears spectacles mended with string", "specs"], ["Smells of woodsmoke", ""], ["A crooked, often-broken nose", "nose"],
    ["Hair braided with little bells", ""], ["Mud up to the knees, always", ""], ["A bright silk scarf, the only clean thing on them", "scarf"],
    ["Very tall and stoops through every door", ""], ["Bandaged hand they won't explain", ""], ["A single gold earring", "earring"],
    ["Painted nails, chipped", ""], ["A nervous twitch in one eye", ""], ["Weathered and sun-browned", "tan"],
  ];
  const QUIRKS = [
    "Hums the same three notes when thinking", "Counts things out loud: coins, steps, people", "Never sits with their back to a door",
    "Collects buttons and asks for yours", "Finishes other people's sentences, usually wrong", "Talks to a pet that isn't there any more",
    "Can't tell a lie without scratching their nose", "Names every animal they meet", "Always eating something, offers some round",
    "Laughs at their own jokes before the punchline", "Speaks about themselves by name", "Keeps a tiny notebook of everyone's names",
    "Superstitious: salt over the shoulder, knocks on wood", "Bows far too low to everyone", "Quotes a proverb for every occasion, some made up",
    "Polishes something whenever nervous", "Gets every name slightly wrong", "Whispers, as if someone's listening",
    "Bargains over everything, even free things", "Very afraid of birds", "Sniffs food, coins and letters before touching them",
    "Tells long stories about a cousin who did it better", "Taps the table in rhythm while others talk", "Compliments everyone's boots",
    "Won't step on cracks", "Says \"mark my words\" and is always wrong", "Keeps their hat on indoors, even in a temple",
    "Writes down any word they don't know", "Gives everyone a nickname within a minute", "Answers questions with questions",
    "Laughs loudly at funerals and cries at weddings", "Always cold, wrapped in three cloaks", "Insists on shaking hands twice",
    "Carries a lucky stone and rubs it before deciding anything", "Keeps glancing out of the nearest window", "Remembers every debt, to the copper",
  ];
  const MOTIVES = [
    "Pay off a debt to someone dangerous", "Find a brother who went missing on the road", "Get out of this town before winter",
    "Win back the love of someone they wronged", "Prove they are braver than everyone thinks", "Earn enough coin to buy their own shop",
    "Get revenge on whoever burned down their home", "Protect a child who isn't theirs", "Be remembered in a song", "Keep their job, whatever it takes",
    "Find a cure for a sick parent", "Learn to read before their grandchild does", "See the ocean once before they die",
    "Clear their family's name", "Be left alone, finally", "Get the town to listen to their warnings", "Become a real adventurer",
    "Find out who their real parents were", "Get rich quick, by any scheme", "Keep the old ways alive", "Make amends for a past mistake",
    "Return something they stole", "Climb one rank higher, then one more", "Win a bet they never should have made",
    "Keep a promise to someone who's dead", "Make the local lord pay for what they did", "Find a new home for their people",
    "Get a letter to someone far away", "Be taken seriously by their guild", "Keep their village safe from what's in the woods",
  ];
  const SECRETS = [
    "Is a spy for a rival town", "Owes money to a thieves' guild and is running out of time", "Is the one who's been stealing from the temple",
    "Isn't who they say they are: took a dead friend's name", "Saw the murder and kept quiet", "Is secretly noble, run away from a marriage",
    "Is hiding a wanted fugitive in the cellar", "Can do a little magic and is terrified of it", "Sold the party's route to bandits (or is about to)",
    "Is slowly being blackmailed", "Buried something in the garden that isn't treasure", "Is in love with their sworn enemy",
    "Was a soldier who ran from the battle everyone talks about", "Has a forged licence for their trade", "Knows where the old tunnels under the town go",
    "Is a werecreature, and the moon is getting full", "Is passing letters for a cult without reading them", "Poisoned someone once and got away with it",
    "Has a twin who is causing all sorts of trouble", "Lost the town's charter and has been faking it", "Is working off a deal with a fey creature",
    "Is the anonymous writer of the rude songs about the mayor", "Keeps a stolen relic under their bed", "Is gravely ill and hiding it",
    "Started the fire everyone blames on someone else", "Takes bribes from smugglers to look the other way", "Has a map to treasure they're too scared to find",
    "Is the heir to a fortune and doesn't know it", "Is an informant for the town guard", "Once worked for the villain the party is after",
    "Hears a voice at night that tells them things that come true", "Is planning to leave town tonight with the strongbox",
  ];
  const VOICES = [
    "Slow and drawling, every word takes its time", "Fast and breathless, trips over words", "Deep and gravelly, short sentences",
    "Sing-song, goes up at the end of everything", "Very formal, never uses contractions", "Loud, as if everyone is far away",
    "Soft and kind, calls everyone \"dear\"", "Nasal and fussy, sighs a lot", "Clipped military style: \"Yes. No. Move along.\"",
    "Rambling, loses the thread halfway", "Dry and sarcastic, deadpan", "Hoarse whisper, leans in close", "Cheerful and booming, slaps backs",
    "Nervous, lots of \"um\" and apologies", "Old-fashioned words: \"aye\", \"verily\", \"ere\"", "Rough country accent, drops the h's",
    "Smooth and charming, a little too friendly", "Grumpy, answers in grunts", "Theatrical, every line a performance", "Very precise, corrects small details",
    "Calls everyone \"friend\" in a way that sounds like a threat", "Gentle lilt, sings little bits of songs", "Mumbles into their collar",
    "Speaks in questions, never quite commits",
  ];
  const FIELDS = [                             // key, label, what can roll it
    ["name", "Name"], ["race", "Race"], ["age", "Age"], ["job", "Job"], ["look", "Look"],
    ["quirk", "Quirk"], ["motive", "Wants"], ["secret", "Secret"], ["voice", "How they talk"],
  ];

  function weighted(r, list) {                 // [[value, weight], ...]
    let n = r() * list.reduce((a, [, w]) => a + w, 0);
    for (const [v, w] of list) if ((n -= w) < 0) return v;
    return list[0][0];
  }
  const raceOf = k => RACES[k] || RACES.human;
  function nameFor(r, race) {
    if (race === "halfelf") return nameFor(r, r() < 0.5 ? "human" : "elf").split(" ")[0] + " " + pick(r, r() < 0.5 ? RACES.human[3] : RACES.elf[3]);
    const [, , firsts, families] = raceOf(race);
    const first = pick(r, firsts);
    return families ? `${first} ${pick(r, families)}` : first;
  }
  // One part of an NPC. race/job/age are keys; the rest are words the DM can change.
  function rollPart(k, n, r = Math.random, opts = {}) {
    switch (k) {
      case "race": return opts.race || weighted(r, RACE_KEYS.map(x => [x, RACES[x][1]]));
      case "age": return weighted(r, AGES.map(([v, , w]) => [v, w]));
      case "job": return opts.job || pick(r, JOB_KEYS);
      case "name": return nameFor(r, n.race);
      case "look": return pick(r, LOOKS)[0];
      case "quirk": return pick(r, QUIRKS);
      case "motive": return pick(r, MOTIVES);
      case "secret": return pick(r, SECRETS);
      case "voice": return pick(r, VOICES);
      case "face": return newSeed();
    }
    return "";
  }
  // A whole NPC. keep: an NPC whose locked fields stay as they are.
  function roll(opts = {}, keep = null, locked = new Set()) {
    const n = {};
    for (const k of ["race", "age", "job", "name", "look", "quirk", "motive", "secret", "voice", "face"]) {
      n[k] = keep && locked.has(k) ? keep[k] : rollPart(k, n, Math.random, opts);
    }
    return n;
  }
  const reroll = (n, k, opts = {}) => ({ ...n, [k]: rollPart(k, n, Math.random, opts), ...(k === "race" || k === "age" || k === "look" ? { face: newSeed() } : {}) });
  const raceName = k => (RACES[k] ? RACES[k][0] : k || "");
  const jobName = k => (JOBS[k] ? JOBS[k][0] : k || "");
  const ageName = k => ((AGES.find(a => a[0] === k) || [0, k || ""])[1]);
  const lookTag = look => (LOOKS.find(l => l[0] === look) || [0, ""])[1];
  // How the NPC reads in one line, for lists and token cards.
  const summary = n => [ageName(n.age), raceName(n.race).toLowerCase(), jobName(n.job).toLowerCase()].filter(Boolean).join(" ");

  // ---- Portrait ----------------------------------------------------------------------------------
  const SKIN = {
    human: ["#f6d7c3", "#eac0a0", "#d9a07a", "#b97a56", "#8d5a3b", "#5e3a26"],
    halfelf: ["#f3d5c0", "#e2b896", "#c99470", "#9a6a4a"],
    elf: ["#f7e3d4", "#ead2bd", "#c9a27c", "#8a6a8f", "#6d7fa6"],
    dwarf: ["#f0c8a8", "#e0a888", "#c78a64", "#9c6644"],
    halfling: ["#f5d2b8", "#e6b998", "#cf9a74", "#a8744f"],
    gnome: ["#f4cdb0", "#e3b08f", "#c68f6a", "#9a6f52"],
    halforc: ["#9bb07a", "#7f9a6a", "#8a9a8a", "#6f8a5a", "#a3a38a"],
    tiefling: ["#c0453f", "#a33a5c", "#8a4fa3", "#d0705a", "#5f6fb0", "#b8807a"],
    dragonborn: ["#b8862f", "#a0522d", "#2f6fb0", "#3f8a4f", "#c0392b", "#9aa3ad", "#d4a72c", "#3b3b44"],
  };
  const HAIR = ["#1d1a17", "#3b2a1e", "#5c3a21", "#8a5a2b", "#b8843f", "#d9b56a", "#e6d6a8", "#8f2d1f", "#c0532b"];
  const ELF_HAIR = [...HAIR, "#e8e8f0", "#3d4f8a", "#6b3f8a"];
  const shade = (hex, f) => {                  // f < 0 darker, f > 0 lighter
    const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
    const m = c.map(v => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
    return "#" + m.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
  };

  // Paints the NPC onto a square canvas (any size). Returns the canvas.
  function paint(n, size = 256, cv = null) {
    cv = cv || document.createElement("canvas");
    cv.width = cv.height = size;
    const g = cv.getContext("2d");
    g.setTransform(size / 256, 0, 0, size / 256, 0, 0);
    const r = rng(n.face || 1);
    const race = RACES[n.race] ? n.race : "human", job = JOBS[n.job] || JOBS.farmer, tag = lookTag(n.look);
    const old = n.age === "old", young = n.age === "young";
    const skin = pick(r, SKIN[race]), dark = shade(skin, -0.25);
    const hairCol = old ? pick(r, ["#cfcfcf", "#e8e8e8", "#a8a8a8", "#bdb6aa"]) : pick(r, race === "elf" || race === "halfelf" ? ELF_HAIR : race === "tiefling" ? ["#1d1a17", "#2b1d3a", "#5c1f2a", "#3b2a1e", "#e8e8f0"] : HAIR);
    const scaly = race === "dragonborn";
    // background
    const bgHue = pick(r, ["#2b3a55", "#3b2b55", "#2b553f", "#553b2b", "#55302b", "#2b4f55", "#45452b", "#3a3a44"]);
    const bg = g.createRadialGradient(128, 100, 20, 128, 128, 180);
    bg.addColorStop(0, shade(bgHue, 0.25));
    bg.addColorStop(1, shade(bgHue, -0.35));
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 256);

    const small = race === "halfling" || race === "gnome", stout = race === "dwarf";
    const hx = 128, hy = small ? 124 : 116, hw = scaly ? 46 : stout ? 52 : race === "elf" ? 42 : 46, hh = scaly ? 60 : race === "elf" ? 58 : stout ? 54 : 56;
    const ell = (x, y, rx, ry, fill, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fillStyle = fill; g.fill(); };

    // shoulders and clothes
    const cloth = job[1];
    g.fillStyle = cloth;
    g.beginPath();
    const sw = stout ? 108 : small ? 86 : 96;
    g.moveTo(hx - sw, 256);
    g.bezierCurveTo(hx - sw, 200, hx - 40, 188, hx, 188);
    g.bezierCurveTo(hx + 40, 188, hx + sw, 200, hx + sw, 256);
    g.closePath();
    g.fill();
    g.fillStyle = shade(cloth, -0.25);
    g.beginPath(); g.moveTo(hx - 30, 192); g.lineTo(hx, 230); g.lineTo(hx + 30, 192); g.closePath(); g.fill();
    if (tag === "scarf") { g.fillStyle = pick(r, ["#e11d48", "#f59e0b", "#14b8a6", "#8b5cf6"]); g.fillRect(hx - 38, 186, 76, 16); }
    // neck
    g.fillStyle = dark;
    g.fillRect(hx - 16, hy + hh - 20, 32, 38);

    // hair at the back (long hair)
    const style = old && r() < 0.35 ? "bald" : pick(r, scaly ? ["none"] : ["short", "long", "long", "bun", "messy", "short", race === "halforc" ? "mohawk" : "short", "bald"]);
    if (style === "long") {
      g.fillStyle = shade(hairCol, -0.1);
      g.beginPath(); g.ellipse(hx, hy + 18, hw + 12, hh + 22, 0, Math.PI, 0); g.lineTo(hx + hw + 12, hy + 70); g.lineTo(hx - hw - 12, hy + 70); g.closePath(); g.fill();
    }
    // frills behind the head (dragonborn)
    if (scaly) {
      g.fillStyle = shade(skin, -0.35);
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(hx + s * 20, hy - 40); g.lineTo(hx + s * 58, hy - 86); g.lineTo(hx + s * 38, hy - 30); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(hx + s * 36, hy - 20); g.lineTo(hx + s * 70, hy - 52); g.lineTo(hx + s * 46, hy - 6); g.closePath(); g.fill();
      }
    }
    // ears
    const earY = hy + 2;
    for (const s of [-1, 1]) {
      g.fillStyle = skin;
      g.beginPath();
      if (race === "elf" || race === "halfelf" || race === "gnome") {
        const len = race === "elf" ? 34 : race === "gnome" ? 22 : 18;
        g.moveTo(hx + s * (hw - 6), earY - 12);
        g.quadraticCurveTo(hx + s * (hw + len), earY - 20 - len * 0.6, hx + s * (hw + len * 0.7), earY - 30 - len * 0.4);
        g.quadraticCurveTo(hx + s * (hw + 6), earY + 4, hx + s * (hw - 4), earY + 16);
      } else if (!scaly) g.ellipse(hx + s * (hw - 2), earY, 10, 15, 0, 0, Math.PI * 2);
      g.fill();
      if (!scaly) { g.fillStyle = dark; g.beginPath(); g.ellipse(hx + s * (hw + 1), earY + 2, 4, 7, 0, 0, Math.PI * 2); g.fill(); }
      if (tag === "earring" && s === 1 && !scaly) ell(hx + s * (hw + 2), earY + 18, 4, 4, "#facc15");
    }
    // head
    if (scaly) {
      ell(hx, hy - 6, hw, hh - 6, skin);
      ell(hx, hy + 30, hw - 8, 30, skin);                   // the snout
      g.fillStyle = shade(skin, 0.18);
      g.beginPath(); g.ellipse(hx, hy + 44, 26, 16, 0, 0, Math.PI); g.fill();
      g.fillStyle = shade(skin, -0.3);                     // scales
      for (let i = 0; i < 14; i++) {
        const a = r() * Math.PI * 2, d = r() * 34;
        g.beginPath(); g.arc(hx + Math.cos(a) * d, hy - 20 + Math.sin(a) * d * 0.8, 3 + r() * 2, 0, Math.PI); g.fill();
      }
      ell(hx - 9, hy + 36, 3, 2, "#1a1a1a");             // nostrils
      ell(hx + 9, hy + 36, 3, 2, "#1a1a1a");
      g.strokeStyle = shade(skin, -0.45); g.lineWidth = 3;
      g.beginPath(); g.moveTo(hx - 30, hy + 50); g.quadraticCurveTo(hx, hy + 58, hx + 30, hy + 50); g.stroke();
    } else {
      ell(hx, hy, hw, hh, skin);
      if (stout || r() < 0.3) ell(hx, hy + hh - 18, hw - 10, 22, skin);   // a heavier jaw
    }
    if (tag === "tan" && !scaly) { g.globalAlpha = 0.18; ell(hx, hy, hw, hh, "#7a4a1a"); g.globalAlpha = 1; }
    // eyes
    const eyeY = scaly ? hy - 10 : hy - 4, eyeX = scaly ? 22 : 18;
    const iris = pick(r, race === "tiefling" ? ["#f5c518", "#e03131", "#f8f9fa", "#9b59b6"] : scaly ? ["#f5c518", "#e67e22", "#e03131"] : ["#4b3621", "#2e6b8a", "#3f7a3a", "#6b6b6b", "#8a5a2b", race === "elf" ? "#6a4fb0" : "#4b3621"]);
    for (const s of [-1, 1]) {
      if (tag === "patch" && s === 1) continue;
      if (race === "tiefling") ell(hx + s * eyeX, eyeY, 9, 6, iris);
      else {
        ell(hx + s * eyeX, eyeY, 9, 6, "#fbfbf8");
        if (scaly) { ell(hx + s * eyeX, eyeY, 7, 5.5, iris); ell(hx + s * eyeX, eyeY, 1.8, 5, "#111"); }
        else { ell(hx + s * eyeX, eyeY, 4.5, 5, iris); ell(hx + s * eyeX, eyeY, 2.2, 2.6, "#111"); }
      }
      if (tag === "tired") { g.strokeStyle = shade(skin, -0.35); g.lineWidth = 2; g.beginPath(); g.ellipse(hx + s * eyeX, eyeY + 7, 8, 3, 0, 0, Math.PI); g.stroke(); }
    }
    if (tag === "patch") {
      g.strokeStyle = "#111"; g.lineWidth = 3;
      g.beginPath(); g.moveTo(hx - hw + 4, hy - 26); g.lineTo(hx + hw - 4, eyeY + 6); g.stroke();
      ell(hx + eyeX, eyeY, 12, 10, "#111");
    }
    // brows
    if (!scaly) {
      g.strokeStyle = old ? "#bdbdbd" : shade(hairCol, -0.2);
      g.lineWidth = stout ? 6 : 4;
      g.lineCap = "round";
      const tilt = (r() - 0.5) * 8;
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(hx + s * (eyeX - 9), eyeY - 11 - (s > 0 ? tilt : 0)); g.lineTo(hx + s * (eyeX + 9), eyeY - 13 + (s > 0 ? 0 : tilt) * 0.3); g.stroke();
      }
      if (tag === "scar") { g.strokeStyle = shade(skin, -0.4); g.lineWidth = 3; g.beginPath(); g.moveTo(hx - eyeX + 4, eyeY - 22); g.lineTo(hx - eyeX - 6, eyeY + 14); g.stroke(); }
    }
    // nose
    if (!scaly) {
      const big = race === "gnome" ? 1.7 : race === "halforc" ? 1.3 : stout ? 1.3 : 1;
      g.fillStyle = shade(skin, -0.12);
      g.beginPath();
      if (race === "halforc") { g.ellipse(hx, eyeY + 20, 10, 7, 0, 0, Math.PI * 2); }
      else {
        g.moveTo(hx, eyeY + 2);
        g.quadraticCurveTo(hx + (tag === "nose" ? 10 : 4), eyeY + 14, hx + 7 * big, eyeY + 22 * Math.min(big, 1.3));
        g.quadraticCurveTo(hx, eyeY + 26 * Math.min(big, 1.3), hx - 7 * big, eyeY + 22 * Math.min(big, 1.3));
        g.closePath();
      }
      g.fill();
      if (race === "gnome") ell(hx, eyeY + 22, 9, 8, shade(skin, -0.05));
    }
    // cheeks, freckles, tattoo
    if (tag === "blush" || young && r() < 0.4) { g.globalAlpha = 0.25; ell(hx - 28, eyeY + 20, 10, 6, "#e0607a"); ell(hx + 28, eyeY + 20, 10, 6, "#e0607a"); g.globalAlpha = 1; }
    if (tag === "freckles") { g.fillStyle = shade(skin, -0.3); for (let i = 0; i < 16; i++) { g.beginPath(); g.arc(hx + (r() - 0.5) * 60, eyeY + 12 + r() * 14, 1.4, 0, 7); g.fill(); } }
    if (tag === "tattoo") { g.strokeStyle = "#1e3a8a"; g.lineWidth = 2.5; g.beginPath(); g.arc(hx + 30, eyeY + 22, 7, 0, Math.PI * 1.5); g.stroke(); g.beginPath(); g.moveTo(hx + 30, eyeY + 12); g.lineTo(hx + 30, eyeY + 32); g.stroke(); }
    // mouth
    if (!scaly) {
      const my = eyeY + 38, mw = 12 + r() * 6, mood = (r() - 0.35) * 8;
      g.strokeStyle = shade(skin, -0.5); g.lineWidth = 3;
      g.beginPath(); g.moveTo(hx - mw, my); g.quadraticCurveTo(hx, my + mood, hx + mw, my); g.stroke();
      if (tag === "gap") { g.fillStyle = "#fff"; g.fillRect(hx - 8, my + 1, 5, 5); g.fillRect(hx + 3, my + 1, 5, 5); }
      if (race === "halforc") {
        g.fillStyle = "#f3efe0";
        for (const s of [-1, 1]) { g.beginPath(); g.moveTo(hx + s * (mw - 4), my + 2); g.lineTo(hx + s * (mw - 1), my - 12); g.lineTo(hx + s * (mw + 3), my + 2); g.closePath(); g.fill(); }
      }
      if (tag === "pipe") {
        g.strokeStyle = "#5a3a1e"; g.lineWidth = 4; g.beginPath(); g.moveTo(hx + 6, my); g.lineTo(hx + 36, my + 10); g.stroke();
        g.fillStyle = "#5a3a1e"; g.fillRect(hx + 32, my, 10, 14);
      }
    }
    // wrinkles
    if (old && !scaly) {
      g.strokeStyle = shade(skin, -0.25); g.lineWidth = 1.6;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(hx + s * (eyeX + 11), eyeY - 2); g.lineTo(hx + s * (eyeX + 16), eyeY + 4); g.stroke(); }
      g.beginPath(); g.moveTo(hx - 14, hy - hh + 26); g.quadraticCurveTo(hx, hy - hh + 22, hx + 14, hy - hh + 26); g.stroke();
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(hx + s * 12, eyeY + 24); g.quadraticCurveTo(hx + s * 22, eyeY + 34, hx + s * 20, eyeY + 44); g.stroke(); }
    }
    // beard
    const beard = !scaly && (stout ? r() < 0.92 : race === "human" || race === "halforc" ? !young && r() < 0.35 : race === "gnome" ? !young && r() < 0.3 : false);
    if (beard) {
      const bc = old ? hairCol : shade(hairCol, -0.05), long = stout ? 40 + r() * 30 : 14 + r() * 20;
      g.fillStyle = bc;
      g.beginPath();
      g.moveTo(hx - hw + 4, hy + 6);
      g.quadraticCurveTo(hx - hw + 2, hy + hh + long * 0.6, hx, hy + hh + long);
      g.quadraticCurveTo(hx + hw - 2, hy + hh + long * 0.6, hx + hw - 4, hy + 6);
      g.quadraticCurveTo(hx + 30, hy + 30, hx + 18, eyeY + 30);
      g.quadraticCurveTo(hx, eyeY + 26, hx - 18, eyeY + 30);
      g.quadraticCurveTo(hx - 30, hy + 30, hx - hw + 4, hy + 6);
      g.fill();
      if (stout && r() < 0.5) { g.fillStyle = "#c9a227"; g.fillRect(hx - 6, hy + hh + long * 0.6, 12, 8); }   // a beard ring
      g.strokeStyle = shade(skin, -0.5); g.lineWidth = 3;
      g.beginPath(); g.moveTo(hx - 10, eyeY + 38); g.lineTo(hx + 10, eyeY + 38); g.stroke();
    }
    // hair on top
    if (!scaly && style !== "bald" && style !== "none") {
      g.fillStyle = hairCol;
      g.beginPath();
      if (style === "mohawk") {
        g.ellipse(hx, hy - hh + 10, 10, 30, 0, Math.PI, 0);
      } else {
        g.ellipse(hx, hy - hh / 2 + 2, hw + 4, hh / 2 + 8, 0, Math.PI, 0);
        g.lineTo(hx + hw + 4, hy - 6);
        g.quadraticCurveTo(hx + hw - 6, hy - hh / 2 + 10, hx + 10, hy - hh / 2 + 4 + (style === "messy" ? 6 : 0));
        g.quadraticCurveTo(hx - 20, hy - hh / 2 + 14, hx - hw - 4, hy - 6);
        g.closePath();
      }
      g.fill();
      if (style === "messy") for (let i = 0; i < 7; i++) { g.beginPath(); const x = hx - hw + 8 + i * (hw * 2 - 16) / 6; g.moveTo(x - 6, hy - hh + 14); g.lineTo(x + 2, hy - hh - 8 - r() * 6); g.lineTo(x + 8, hy - hh + 14); g.fill(); }
      if (style === "bun") ell(hx, hy - hh - 6, 18, 15, hairCol);
    }
    // horns (tiefling), over the hair
    if (race === "tiefling") {
      const hc = pick(r, ["#2a2420", "#5a4a3a", "#3a2f45", "#7a6a5a"]), tall = 40 + r() * 30, out = 30 + r() * 26;
      for (const s of [-1, 1]) {
        g.fillStyle = hc;
        g.beginPath();
        g.moveTo(hx + s * 14, hy - hh + 16);
        g.bezierCurveTo(hx + s * 16, hy - hh - tall * 0.5, hx + s * (out - 6), hy - hh - tall * 0.8, hx + s * out, hy - hh - tall);
        g.bezierCurveTo(hx + s * (out - 2), hy - hh - tall * 0.5, hx + s * 40, hy - hh - 4, hx + s * 34, hy - hh + 22);
        g.closePath();
        g.fill();
        g.strokeStyle = shade(hc, 0.25); g.lineWidth = 1.5;
        for (let i = 1; i < 4; i++) { const t = i / 4; g.beginPath(); g.moveTo(hx + s * (16 + t * (out - 20)), hy - hh + 10 - t * tall * 0.9); g.lineTo(hx + s * (30 + t * (out - 30)), hy - hh + 14 - t * tall * 0.85); g.stroke(); }
      }
    }
    // spectacles
    if (tag === "specs") {
      g.strokeStyle = "#c9a227"; g.lineWidth = 2.5;
      for (const s of [-1, 1]) { g.beginPath(); g.arc(hx + s * eyeX, eyeY, 11, 0, Math.PI * 2); g.stroke(); }
      g.beginPath(); g.moveTo(hx - eyeX + 11, eyeY); g.lineTo(hx + eyeX - 11, eyeY); g.stroke();
    }
    // hats
    const hat = job[2];
    const top = hy - hh;
    if (hat === "hood") {
      g.fillStyle = shade(cloth, -0.1);
      g.beginPath();
      g.moveTo(hx - hw - 16, hy + hh - 4);
      g.bezierCurveTo(hx - hw - 22, top - 34, hx + hw + 22, top - 34, hx + hw + 16, hy + hh - 4);
      g.lineTo(hx + hw - 2, hy + hh - 10);
      g.bezierCurveTo(hx + hw + 4, top + 6, hx - hw - 4, top + 6, hx - hw + 2, hy + hh - 10);
      g.closePath();
      g.fill();
    } else if (hat === "helm") {
      g.fillStyle = "#8a9099";
      g.beginPath(); g.ellipse(hx, top + 24, hw + 8, 34, 0, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = "#6b7079"; g.fillRect(hx - hw - 8, top + 20, hw * 2 + 16, 9);
      g.fillRect(hx - 4, top + 24, 8, 26);
    } else if (hat === "cap") {
      g.fillStyle = shade(cloth, 0.1);
      g.beginPath(); g.ellipse(hx, top + 22, hw + 2, 26, 0, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = shade(cloth, -0.2); g.beginPath(); g.ellipse(hx + 16, top + 22, hw - 4, 7, 0, 0, Math.PI * 2); g.fill();
    } else if (hat === "straw") {
      g.fillStyle = "#d9b26a";
      g.beginPath(); g.ellipse(hx, top + 20, hw + 36, 12, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(hx, top + 14, hw - 6, 24, 0, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = "#8a5a2b"; g.fillRect(hx - hw + 6, top + 8, hw * 2 - 12, 7);
    } else if (hat === "bandana") {
      g.fillStyle = pick(r, ["#c0392b", "#1f5f8b", "#2f855a"]);
      g.beginPath(); g.ellipse(hx, top + 26, hw + 4, 28, 0, Math.PI, 0); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(hx + hw, top + 22); g.lineTo(hx + hw + 22, top + 36); g.lineTo(hx + hw + 4, top + 40); g.fill();
    } else if (hat === "circlet") {
      g.strokeStyle = "#e0b84a"; g.lineWidth = 5;
      g.beginPath(); g.ellipse(hx, top + 26, hw - 2, 8, 0, Math.PI * 0.05, Math.PI * 0.95, true); g.stroke();
      ell(hx, top + 18, 5, 5, pick(r, ["#e03131", "#1c7ed6", "#37b24d"]));
    } else if (hat === "feather") {
      g.fillStyle = shade(cloth, -0.1);
      g.beginPath(); g.ellipse(hx, top + 18, hw + 10, 20, -0.15, Math.PI, 0); g.closePath(); g.fill();
      g.fillStyle = "#f8f0d8";
      g.beginPath(); g.ellipse(hx + hw - 4, top - 8, 7, 30, 0.6, 0, Math.PI * 2); g.fill();
    } else if (hat === "wizard") {
      g.fillStyle = cloth;
      g.beginPath(); g.moveTo(hx - hw - 14, top + 22); g.lineTo(hx + 18, top - 72); g.lineTo(hx + hw + 14, top + 22); g.closePath(); g.fill();
      g.fillStyle = shade(cloth, -0.25); g.beginPath(); g.ellipse(hx, top + 22, hw + 22, 9, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#facc15"; g.beginPath(); g.arc(hx + 2, top - 18, 4, 0, 7); g.fill();
    }
    // a soft ring round it, so it sits nicely in a token
    g.globalCompositeOperation = "source-over";
    const vg = g.createRadialGradient(128, 128, 100, 128, 128, 182);
    vg.addColorStop(0, "#0000");
    vg.addColorStop(1, "#0008");
    g.fillStyle = vg;
    g.fillRect(0, 0, 256, 256);
    return cv;
  }
  const portraitKey = n => JSON.stringify([n.face, n.race, n.age, n.job, lookTag(n.look)]);

  // ---- The window ------------------------------------------------------------------------------
  // ctx: { box, esc, isDm, lib(), assetUrl(name), send(type, data) -> Promise<res>, place(entry, spot|null), note(msg), spot }
  let cur = null, locked = new Set(), opts = { race: "", job: "" }, editing = null, editKey = "", ctx = null, picked = new Set();
  function open(c) {
    ctx = c;
    if (!cur) cur = roll(opts);
    render();
  }
  function saved() { return (ctx.lib() || []).filter(e => e.npc).sort((a, b) => a.name.localeCompare(b.name)); }
  function render() {
    const { box, esc } = ctx;
    const n = cur;
    const opt = (list, on, any) => `<option value="">${any}</option>` + list.map(([v, t]) => `<option value="${v}"${v === on ? " selected" : ""}>${esc(t)}</option>`).join("");
    const field = (k, label) => {
      const lk = locked.has(k);
      let input;
      if (k === "race") input = `<select data-f="race">${RACE_KEYS.map(x => `<option value="${x}"${x === n.race ? " selected" : ""}>${RACES[x][0]}</option>`).join("")}</select>`;
      else if (k === "job") input = `<select data-f="job">${JOB_KEYS.map(x => `<option value="${x}"${x === n.job ? " selected" : ""}>${JOBS[x][0]}</option>`).join("")}</select>`;
      else if (k === "age") input = `<select data-f="age">${AGES.map(([v, t]) => `<option value="${v}"${v === n.age ? " selected" : ""}>${t}</option>`).join("")}</select>`;
      else if (k === "secret" || k === "motive" || k === "quirk" || k === "look" || k === "voice") input = `<textarea data-f="${k}" rows="2" maxlength="200">${esc(n[k])}</textarea>`;
      else input = `<input data-f="${k}" maxlength="40" value="${esc(n[k])}">`;
      return `<div class="npc-f${k === "secret" ? " secret" : ""}"><span class="lbl">${label}${k === "secret" ? ` <small>(only you)</small>` : ""}</span>${input}
        <button type="button" class="ib${lk ? " on" : ""}" data-lock="${k}" title="${lk ? "Locked: rolling again keeps it" : "Lock it, so rolling again keeps it"}" aria-label="Lock ${label}" aria-pressed="${lk}">${lk ? "🔒" : "🔓"}</button>
        <button type="button" class="ib" data-re="${k}" title="Roll just this again" aria-label="Roll ${label} again">🎲</button></div>`;
    };
    const list = saved();
    box.innerHTML = `<div class="win npc-win">
      <div class="row between"><h2 style="margin:0">NPC generator</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="row npc-opts"><label class="small muted">Race <select data-o="race">${opt(RACE_KEYS.map(k => [k, RACES[k][0]]), opts.race, "Any race")}</select></label>
        <label class="small muted">Job <select data-o="job">${opt(JOB_KEYS.map(k => [k, JOBS[k][0]]).sort((a, b) => a[1].localeCompare(b[1])), opts.job, "Any job")}</select></label>
        <button type="button" class="btn primary small-btn" data-roll>🎲 Roll an NPC</button></div>
      ${editing ? `<p class="small npc-editing">Changing <b>${esc((list.find(e => e.id === editing) || {}).name || "a saved NPC")}</b>. Save keeps the changes; tokens already on a map stay as they are. <button type="button" class="link-btn" data-new>Make a new one instead</button></p>` : ""}
      <div class="npc-body">
        <div class="npc-face"><canvas width="200" height="200" aria-label="Portrait"></canvas>
          <button type="button" class="btn small-btn" data-face title="Same NPC, a different face">New face</button>
          <p class="muted small">${esc(summary(n))}</p></div>
        <div class="npc-fields">${FIELDS.map(([k, l]) => field(k, l)).join("")}</div>
      </div>
      <div class="row npc-btns">
        <button type="button" class="btn small-btn" data-save>${editing ? "Save changes" : "Save to the campaign"}</button>
        <button type="button" class="btn primary small-btn" data-place>${ctx.spot ? "Save and put it here" : "Save and put it on the map"}</button>
        <button type="button" class="btn small-btn" data-copy title="Copy the NPC as text, to paste into your notes">Copy as text</button>
      </div>
      <p class="muted small" style="margin:0">Saved NPCs go on the NPCs list in the Tokens tab and in the campaign file. Players only ever see the name and the portrait: the race, job, wants, secret and voice are yours.</p>
      <h3 style="margin:4px 0 0">Saved NPCs <small class="muted">${list.length}</small></h3>
      ${list.length ? `<div class="npc-saved">${list.map(e => `<div class="npc-s${e.id === editing ? " on" : ""}" data-id="${e.id}">
          <label class="npc-pick" title="Pick it, to put several on the map at once"><input type="checkbox" data-pick="${e.id}"${picked.has(e.id) ? " checked" : ""} aria-label="Pick ${esc(e.name)}"></label>
          <span class="face" style="background-color:${esc(e.c || "#2f9e44")};${e.img ? `background-image:url('${ctx.assetUrl(e.img)}')` : ""}"></span>
          <span class="nm"><b>${esc(e.name)}</b><span class="muted small">${esc(summary(e.npc))}</span><span class="small">Wants: ${esc(e.npc.motive || "?")}</span></span>
          <span class="acts"><button type="button" class="btn small-btn" data-edit="${e.id}">Open</button><button type="button" class="btn small-btn" data-put="${e.id}">${ctx.spot ? "Put it here" : "Put on map"}</button>
          <button type="button" class="ib" data-del="${e.id}" title="Take it off the list" aria-label="Delete ${esc(e.name)}">✕</button></span></div>`).join("")}</div>
        ${picked.size ? `<div class="row"><button type="button" class="btn small-btn" data-putpicked>Put the ${picked.size} picked on the map</button><button type="button" class="link-btn" data-unpick>Unpick</button></div>` : ""}`
        : `<p class="muted small" style="margin:0">None yet. Roll one you like and save it.</p>`}
    </div>`;
    paint(n, 200, box.querySelector(".npc-face canvas"));
    box.hidden = false;
  }
  function readFields() {
    for (const el of ctx.box.querySelectorAll("[data-f]")) cur[el.dataset.f] = el.value;
  }
  function entryFor() {
    const n = cur;
    return { name: (n.name || "").trim() || "Stranger", voice: n.voice, c: "#2f9e44",
      npc: { race: n.race, age: n.age, job: n.job, look: n.look, quirk: n.quirk, motive: n.motive, secret: n.secret, face: n.face } };
  }
  async function save() {
    readFields();
    const data = entryFor(), was = editing && saved().find(e => e.id === editing);
    if (!was || was.npc && portraitKey({ ...was.npc }) !== portraitKey(cur) || !was.img) data.src = paint(cur, 256).toDataURL("image/png");
    data.id = editing || newId();
    const res = await ctx.send("npc_save", data);
    if (!res || res.error) return null;
    editing = data.id;
    for (let i = 0; i < 30; i++) {                 // the campaign update comes with (or just before) the answer
      const e = saved().find(x => x.id === data.id);
      if (e && (!data.src || e.img)) return e;
      await new Promise(ok => setTimeout(ok, 100));
    }
    return saved().find(x => x.id === data.id) || null;
  }
  const newId = () => { const a = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"; let s = ""; for (let i = 0; i < 12; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
  const close = () => { ctx.box.hidden = true; ctx.box.innerHTML = ""; };
  function asText(n) {
    return `${n.name}\n${summary(n)}\nLook: ${n.look}\nQuirk: ${n.quirk}\nWants: ${n.motive}\nSecret: ${n.secret}\nHow they talk: ${n.voice}`;
  }
  function load(e) {
    cur = { ...e.npc, name: e.name, voice: e.voice || "", face: e.npc.face || newSeed() };
    editing = e.id;
  }
  function bind(box) {
    box.addEventListener("change", e => {
      const el = e.target;
      if (!ctx || box.hidden) return;
      if (el.dataset.o) { opts[el.dataset.o] = el.value; return; }
      if (el.dataset.pick) { el.checked ? picked.add(el.dataset.pick) : picked.delete(el.dataset.pick); readFields(); render(); return; }
      if (el.dataset.f === "race" || el.dataset.f === "age" || el.dataset.f === "job") {
        readFields();
        if (el.dataset.f === "race" && !locked.has("name")) cur.name = rollPart("name", cur);
        render();
      }
    });
    box.addEventListener("input", e => {
      if (e.target.dataset.f === "look") { cur.look = e.target.value; paint(cur, 200, box.querySelector(".npc-face canvas")); }
    });
    box.addEventListener("click", async e => {
      if (!ctx) return;
      if (e.target === box) { close(); return; }
      const b = e.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (d.close != null) { close(); return; }
      readFields();
      if (d.roll != null) { cur = roll(opts, cur, locked); if (editing && !locked.size) editing = null; render(); }
      else if (d.new != null) { editing = null; cur = roll(opts); render(); }
      else if (d.lock) { locked.has(d.lock) ? locked.delete(d.lock) : locked.add(d.lock); render(); }
      else if (d.re) { cur = reroll(cur, d.re, opts); if (d.re === "race" && !locked.has("name")) cur.name = rollPart("name", cur); render(); }
      else if (d.face != null) { cur.face = newSeed(); render(); }
      else if (d.copy != null) {
        try { await navigator.clipboard.writeText(asText(cur)); ctx.note("Copied. Paste it into your notes."); } catch { ctx.note("Your browser didn't let the page copy. Select the words by hand instead."); }
      } else if (d.save != null) {
        b.disabled = true;
        const en = await save();
        if (en) { ctx.note(`${en.name} is saved to the campaign. Find them on the NPCs list in the Tokens tab.`); render(); }
        else b.disabled = false;
      } else if (d.place != null) {
        b.disabled = true;
        const en = await save();
        if (!en) { b.disabled = false; return; }
        close();
        ctx.place(en, ctx.spot);
      } else if (d.edit) { const en = saved().find(x => x.id === d.edit); if (en) { load(en); render(); } }
      else if (d.put) { const en = saved().find(x => x.id === d.put); if (en) { close(); ctx.place(en, ctx.spot); } }
      else if (d.putpicked != null) {
        const list = saved().filter(x => picked.has(x.id));
        close();
        list.forEach((en, i) => ctx.place(en, ctx.spot ? { x: ctx.spot.x + i, y: ctx.spot.y } : null, i));
        picked.clear();
      } else if (d.unpick != null) { picked.clear(); render(); }
      else if (d.del) {
        const en = saved().find(x => x.id === d.del);
        if (!en || !await aceAsk.yes(`Take ${en.name} off the saved NPCs? Their tokens already on a map stay.`, { ok: "Take off" })) return;
        await ctx.send("lib_del", { id: en.id });
        picked.delete(en.id);
        if (editing === en.id) editing = null;
        setTimeout(render, 150);
      }
    });
    box.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  }
  let bound = null;
  window.AceNpc = {
    roll, reroll, paint, summary, raceName, jobName, RACES, JOBS, QUIRKS, MOTIVES, SECRETS, VOICES, LOOKS,
    open(c) { if (bound !== c.box) { bind(c.box); bound = c.box; } open(c); },
    edit(c, entry) { if (bound !== c.box) { bind(c.box); bound = c.box; } ctx = c; load(entry); render(); },
    fresh() { cur = null; editing = null; },
  };
})();
