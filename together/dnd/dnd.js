// ACE Tabletop: an online table for roleplaying campaigns. The server (server/games/tabletop.py) keeps the
// campaign (scenes, tokens, fog, drawings, characters, notes, chat and the turn order), rolls every die, and only
// sends players what they may see: no hidden tokens, no monsters under the fog, no DM notes.
//
// The map is one canvas. World units are squares of the grid; cam.z is how many screen pixels a square is.
// Room updates carry the whole campaign view (pictures are just names; the files come from
// /api/dnd/asset/...). Quick things travel as "live" messages: a token being dragged, the ruler, pings.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const TOKEN_COLOURS = ["#e5484d", "#f76b15", "#d6a100", "#2f9e44", "#12a594", "#3e63dd", "#8e4ec6", "#d6409f", "#6b7280", "#f4f1ea"];
  const INK = ["#ffd43b", "#ff6b6b", "#69db7c", "#4dabf7", "#da77f2", "#ffffff", "#111111"];
  const ABIL = ["str", "dex", "con", "int", "wis", "cha"];
  const ABIL_NAME = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const ZMIN = 6, ZMAX = 220;
  // Which side panels are on. Character sheets (charsheet.js, also games.aceclan.lol/sheet/) came back Dec 8 2026,
  // with the dice log and turn order; chat and notes stay off (the party talks on Discord). The server keeps all of them.
  const FEAT = { sheets: true, dice: true, turns: true, chat: false, notes: false };
  const EXTRAS = FEAT.chat && FEAT.notes;
  // Inside the ACE Hangout's Tabletop room (hangout/rooms/tabletop.js) the page sits in a frame: the 3D table copies this
  // canvas onto its top ("table view": just the map, filling the frame), and Play shows the page as it is.
  const EMBED = (q => q.get("embed") === "1" && q.get("table") === "3d")(new URLSearchParams(location.search));
  // The 2D map opened from the Hangout Walk-in Dungeon (V or "Back to 3D" goes back there)
  const IN_DUNGEON = new URLSearchParams(location.search).get("from") === "dungeon" && parent !== window;
  let tableView = EMBED, paints = 0;
  const embedHooks = [];
  const MONSTERS = [
    ["Commoner", 4, 10, 0, 1], ["Kobold", 5, 12, 2, 1], ["Goblin", 7, 15, 2, 1], ["Giant rat", 7, 12, 2, 1],
    ["Cultist", 9, 12, 1, 1], ["Bandit", 11, 12, 1, 1], ["Guard", 11, 16, 1, 1], ["Wolf", 11, 13, 2, 1],
    ["Hobgoblin", 11, 18, 1, 1], ["Skeleton", 13, 13, 2, 1], ["Orc", 15, 13, 1, 1], ["Zombie", 22, 8, -2, 1],
    ["Ghoul", 22, 12, 2, 1], ["Gnoll", 22, 15, 1, 1], ["Giant spider", 26, 14, 3, 2], ["Priest", 27, 13, 0, 1],
    ["Bugbear", 27, 16, 2, 1], ["Brown bear", 34, 11, 0, 2], ["Dire wolf", 37, 14, 2, 2], ["Mage", 40, 12, 2, 1],
    ["Wight", 45, 14, 1, 1], ["Ghost", 45, 11, 1, 1], ["Knight", 52, 18, 0, 1], ["Ogre", 59, 11, -1, 2],
    ["Owlbear", 59, 13, 1, 2], ["Bandit captain", 65, 15, 3, 1], ["Troll", 84, 15, 1, 2], ["Young dragon", 133, 18, 0, 2],
  ];

  // Stat blocks for the ready-made monsters: speed | STR DEX CON INT WIS CHA | skills | saves | senses |
  // languages | challenge | traits (";" between) | actions (";" between, "Name +hit dice type").
  const STAT_DATA = {
    "Commoner": "30 ft|10 10 10 10 10 10|||passive Perception 10|any one language|0||Club +2 1d4 bludgeoning",
    "Kobold": "30 ft|7 15 9 8 7 8|||darkvision 60 ft, passive Perception 8|Common, Draconic|1/8|Sunlight Sensitivity: disadvantage on attacks and sight-based Perception in sunlight.;Pack Tactics: advantage on an attack if an ally is next to the target.|Dagger +4 1d4+2 piercing;Sling +4 1d4+2 bludgeoning (range 30/120)",
    "Goblin": "30 ft|8 14 10 10 8 8|Stealth +6||darkvision 60 ft, passive Perception 9|Common, Goblin|1/4|Nimble Escape: can Disengage or Hide as a bonus action.|Scimitar +4 1d6+2 slashing;Shortbow +4 1d6+2 piercing (range 80/320)",
    "Giant rat": "30 ft|7 15 11 2 10 4|||darkvision 60 ft, passive Perception 10||1/8|Keen Smell: advantage on smell-based Perception.;Pack Tactics: advantage on an attack if an ally is next to the target.|Bite +4 1d4+2 piercing",
    "Cultist": "30 ft|11 12 10 10 11 10|Deception +2, Religion +2||passive Perception 10|any one language|1/8|Dark Devotion: advantage on saves against being charmed or frightened.|Scimitar +3 1d6+1 slashing",
    "Bandit": "30 ft|11 12 12 10 10 10|||passive Perception 10|any one language|1/8||Scimitar +3 1d6+1 slashing;Light crossbow +3 1d8+1 piercing (range 80/320)",
    "Guard": "30 ft|13 12 12 10 11 10|Perception +2||passive Perception 12|any one language|1/8||Spear +3 1d6+1 piercing",
    "Wolf": "40 ft|12 15 12 3 12 6|Perception +3, Stealth +4||passive Perception 13||1/4|Keen Hearing and Smell: advantage on Perception that relies on hearing or smell.;Pack Tactics: advantage on an attack if an ally is next to the target.|Bite +4 2d4+2 piercing (DC 11 Strength save or knocked prone)",
    "Hobgoblin": "30 ft|13 12 12 10 10 9|||darkvision 60 ft, passive Perception 10|Common, Goblin|1/2|Martial Advantage: once a turn, 2d6 extra damage if an ally is next to the target.|Longsword +3 1d8+1 slashing;Longbow +3 1d8+1 piercing (range 150/600)",
    "Skeleton": "30 ft|10 14 15 6 8 5|||darkvision 60 ft, passive Perception 9|understands the languages it knew in life|1/4|Vulnerable to bludgeoning. Immune to poison, exhaustion and being poisoned.|Shortsword +4 1d6+2 piercing;Shortbow +4 1d6+2 piercing (range 80/320)",
    "Orc": "30 ft|16 12 16 7 11 10|Intimidation +2||darkvision 60 ft, passive Perception 10|Common, Orc|1/2|Aggressive: as a bonus action, moves up to its speed toward an enemy it can see.|Greataxe +5 1d12+3 slashing;Javelin +5 1d6+3 piercing (range 30/120)",
    "Zombie": "20 ft|13 6 16 3 6 5||Wis +0|darkvision 60 ft, passive Perception 8|understands the languages it knew in life|1/4|Undead Fortitude: dropped to 0 HP by anything but radiant damage or a crit, it makes a Con save (DC 5 + the damage) to drop to 1 HP instead. Immune to poison.|Slam +3 1d6+1 bludgeoning",
    "Ghoul": "30 ft|13 15 10 7 10 6|||darkvision 60 ft, passive Perception 10|Common|1|Immune to poison, being charmed, exhaustion and being poisoned.|Bite +2 2d6+2 piercing;Claws +4 2d4+2 slashing (DC 10 Constitution save or paralysed for 1 minute, save again each turn; elves are immune)",
    "Gnoll": "30 ft|14 12 11 6 10 7|||darkvision 60 ft, passive Perception 10|Gnoll|1/2|Rampage: when it drops a creature to 0 HP, it can move half its speed and bite as a bonus action.|Bite +4 1d4+2 piercing;Spear +4 1d6+2 piercing;Longbow +3 1d8+1 piercing (range 150/600)",
    "Giant spider": "30 ft, climb 30 ft|14 16 12 2 11 4|Stealth +7||blindsight 10 ft, darkvision 60 ft, passive Perception 10||1|Spider Climb: climbs walls and ceilings.;Web Sense and Web Walker: knows where anything touching its web is, and moves through webs freely.|Bite +5 1d8+3 piercing (plus 2d8 poison, DC 11 Constitution save for half);Web +5 0d1 restrained (recharge 5-6, range 30/60, escape DC 12)",
    "Priest": "30 ft|10 10 12 13 16 13|Medicine +7, Persuasion +3, Religion +4||passive Perception 13|any two languages|2|Divine Eminence: as a bonus action, a melee hit deals 3d6 extra radiant damage (uses a spell slot).;Spellcasting: Wisdom, save DC 13, +5 to hit with spells.|Mace +2 1d6 bludgeoning",
    "Bugbear": "30 ft|15 14 13 8 11 9|Stealth +6, Survival +2||darkvision 60 ft, passive Perception 10|Common, Goblin|1|Brute: melee weapons deal one extra die (included).;Surprise Attack: 2d6 extra damage against a surprised creature in the first round.|Morningstar +4 2d8+2 piercing;Javelin +4 2d6+2 piercing",
    "Brown bear": "40 ft, climb 30 ft|19 10 16 2 13 7|Perception +3||passive Perception 13||1|Keen Smell: advantage on smell-based Perception.;Multiattack: one bite and one claws attack.|Bite +6 1d8+4 piercing;Claws +6 2d6+4 slashing",
    "Dire wolf": "50 ft|17 15 15 3 12 7|Perception +3, Stealth +4||passive Perception 13||1|Keen Hearing and Smell.;Pack Tactics: advantage on an attack if an ally is next to the target.|Bite +5 2d6+3 piercing (DC 13 Strength save or knocked prone)",
    "Mage": "30 ft|9 14 11 17 12 11|Arcana +6, History +6|Int +6, Wis +4|passive Perception 11|any four languages|6|Spellcasting: Intelligence, save DC 14, +6 to hit with spells (fireball, counterspell, misty step, shield...).|Dagger +5 1d4+2 piercing;Fire bolt +6 2d10 fire (range 120)",
    "Wight": "30 ft|15 14 16 10 13 15|Perception +3, Stealth +4||darkvision 60 ft, passive Perception 13|the languages it knew in life|3|Sunlight Sensitivity. Resists necrotic; immune to poison.;Multiattack: two longsword attacks, or two longbow attacks; it can use Life Drain in place of one longsword attack.|Longsword +4 1d8+2 slashing;Life Drain +4 1d6+2 necrotic (DC 13 Constitution save or max HP drops by the damage);Longbow +4 1d8+2 piercing (range 150/600)",
    "Ghost": "0 ft, fly 40 ft (hover)|7 13 10 10 12 17|||darkvision 60 ft, passive Perception 11|the languages it knew in life|4|Incorporeal Movement: moves through creatures and objects.;Etherealness and Horrifying Visage (DC 13 Wisdom save or frightened).|Withering Touch +5 4d6+3 necrotic",
    "Knight": "30 ft|16 11 14 11 11 15||Con +4, Wis +2|passive Perception 10|any one language|3|Brave: advantage on saves against being frightened.;Multiattack: two melee attacks.;Parry: +2 AC against one melee hit (reaction).|Greatsword +5 2d6+3 slashing;Heavy crossbow +2 1d10 piercing (range 100/400)",
    "Ogre": "40 ft|19 8 16 5 7 7|||darkvision 60 ft, passive Perception 8|Common, Giant|2||Greatclub +6 2d8+4 bludgeoning;Javelin +6 2d6+4 piercing (range 30/120)",
    "Owlbear": "40 ft|20 12 17 3 12 7|Perception +3||darkvision 60 ft, passive Perception 13||3|Keen Sight and Smell.;Multiattack: one beak and one claws attack.|Beak +7 1d10+5 piercing;Claws +7 2d8+5 slashing",
    "Bandit captain": "30 ft|15 16 14 14 11 14|Athletics +4, Deception +4|Str +4, Dex +5, Wis +2|passive Perception 10|any two languages|2|Multiattack: two scimitar attacks and one dagger attack.;Parry: +2 AC against one melee hit (reaction).|Scimitar +5 1d6+3 slashing;Dagger +5 1d4+3 piercing",
    "Troll": "30 ft|18 13 20 7 9 7|Perception +2||darkvision 60 ft, passive Perception 12|Giant|5|Regeneration: regains 10 HP at the start of its turn unless it took acid or fire damage.;Multiattack: one bite and two claw attacks.|Bite +7 1d6+4 piercing;Claw +7 2d6+4 slashing",
    "Young dragon": "40 ft, climb 40 ft, fly 80 ft|23 10 21 14 11 19|Perception +8, Stealth +4|Dex +4, Con +9, Wis +4, Cha +8|blindsight 30 ft, darkvision 120 ft, passive Perception 18|Common, Draconic|10|Multiattack: one bite and two claw attacks.;Breath Weapon (recharge 5-6): 30 ft cone, DC 17 Dexterity save, 16d6 damage, half on a success.|Bite +10 2d10+6 piercing;Claw +10 2d6+6 slashing;Breath weapon +0 16d6 damage (DC 17 Dexterity save for half)",
  };
  function statsOf(name) {
    const d = STAT_DATA[name];
    if (!d) return null;
    const [speed, ab, skills, saves, senses, langs, cr, traits, actions] = d.split("|");
    return { speed, abil: ab.split(" ").map(Number), skills, saves, senses, langs, cr,
      traits: traits.split(";").filter(Boolean).join("\n"), actions: actions.split(";").filter(Boolean).join("\n") };
  }
  const LIM = { image: 900000, grid: 120, linePts: 4000 };

  let socket = null, S = null, me = "", slug = null, viewSc = null, firstState = true;
  const cam = { x: -1, y: -1, z: 48 };
  let tool = "select", sel = null;
  // The DM's main tabs: each shows its own tools. Players only ever have Play.
  const MODES = [["play", "DM play"], ["map", "Map making"], ["script", "Scripting"], ["tokens", "Tokens"]];
  const MODE_TOOL = { play: "select", map: "build", script: "script", tokens: "lib" };             // what a tab starts on
  const TOOL_MODE = { fog: "map", walls: "map", build: "map", script: "script", lib: "tokens" };   // select is in every tab, the rest are Play
  const TRIG = "#f59f00";
  let popSeen = -1;
  // The Tokens tab: ready tokens by kind, to drag (or click, then click the map) onto the map.
  const LIB_TABS = [["players", "Players"], ["enemy", "Enemies"], ["boss", "Bosses"], ["npc", "NPCs"], ["srd", "SRD"]];
  let libCat = "enemy", libArm = null, libHidden = false, libKey = "";
  const libSent = new Map();
  let mode = "play";
  const picked = new Set();                 // selected tokens (sel is the one clicked last)
  let wallMode = "wall", wallPts = null;    // the wall being drawn (grid corners x, y, x, y ...)
  let drawShape = "free", ink = INK[0], inkW = 3;
  let fogShow = true, fogBrush = 1, fogBox = false;
  let rollMode = "";
  const images = new Map();                 // asset name -> Image
  const rulers = new Map();                 // player id -> { p, t } (other people's rulers)
  const drags = new Map();                  // token id -> { x, y, t } (other people dragging)
  const slides = new Map();                 // token id -> { path, t } (a player's token walking its route)
  const pings = [];                         // { x, y, t, c }
  const fogLocal = new Map();               // cell index -> "0"/"1", painted but not confirmed yet
  const tilesLocal = new Map();             // cell index -> square + "1"/"0" (walls round it), painted but not confirmed yet
  let tilesLocalSc = null;
  const build = { mode: "room", tile: "f", brush: 1, prop: "barrel", rot: 0, dmLabel: false, size: "", kind: "dungeon", secret: false, walls: true,
    gen: { rooms: 2, traps: 1, locked: 1, secret: 1, treasure: 1, water: 2, clutter: 2, trees: 2 } };   // random map sliders, 0 to 3
  let act = null;                           // what the pointer is doing right now
  let noteTimer = 0, spaceDown = false;

  const viewport = $("viewport"), canvas = $("map"), ctx = canvas.getContext("2d");

  // ---- Little helpers ------------------------------------------------------------------------
  let asPlayer = false;                     // a DM looking at the map the way players see it
  let wantAny = false, spawnShown = false, trigPick = null;   // trigPick: a trigger form waiting for its target area  // wantAny: go to "any player" once back from someone's view
  const isDm = () => !!(S && S.dm) && !asPlayer;
  const rawScene = () => S && (S.scenes.find(s => s.id === viewSc) || S.scenes[0]);
  const scene = () => { const sc = rawScene(); return sc && asPlayer ? playerScene(sc) : sc; };
  const assetUrl = name => `${AceLive.SERVER}/api/dnd/asset/${slug}/${name}`;
  const nameOf = pid => (S && S.names[pid]) || "Someone";
  const colourOf = pid => FX.color(S ? Math.max(0, Object.keys(S.names).indexOf(pid)) : 0);
  const mod = v => Math.floor((v - 10) / 2);
  const sign = n => (n >= 0 ? "+" : "") + n;
  const per = () => (S ? S.settings.per : 5);
  const unit = () => (S ? S.settings.unit : "ft");
  const squares = (a, b) => Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
  const distText = n => `${Math.round(n * 10) / 10} sq · ${Math.round(n * per() * 10) / 10} ${unit()}`;
  const ownsChar = ch => ch && (ch.owner === me || isDm());
  const controls = t => !!t && (isDm() || t.owner === me || (charById(t.char) || {}).owner === me);
  const charById = id => S && id ? S.chars.find(c => c.id === id) : null;
  const tokenById = id => { const sc = scene(); return sc ? sc.tokens.find(t => t.id === id) : null; };
  const pb = ch => ch.pb ?? (2 + Math.floor((ch.level - 1) / 4));
  const skillBonus = (ch, sk) => mod(ch.abil[S.skills[sk]]) + (ch.skills.includes(sk) ? pb(ch) : 0) + (ch.expert.includes(sk) ? pb(ch) : 0);
  const saveBonus = (ch, a) => mod(ch.abil[a]) + (ch.saves.includes(a) ? pb(ch) : 0);
  const initBonus = ch => mod(ch.abil.dex) + (ch.initb || 0);
  function picture(name) {
    if (!name) return null;
    let img = images.get(name);
    if (!img) {
      img = new Image();
      if (EMBED) img.crossOrigin = "anonymous";   // the 3D table copies this canvas, so it mustn't be "tainted"
      img.onload = () => { redraw(); if (act === null) refreshSceneEdit(); };
      img.src = assetUrl(name);
      images.set(name, img);
    }
    return img.complete && img.naturalWidth ? img : null;
  }
  function note(msg) {
    const n = $("note");
    n.textContent = msg || "";
    n.hidden = !msg;
    clearTimeout(noteTimer);
    if (msg) noteTimer = setTimeout(() => { n.hidden = true; }, Math.min(15000, 5000 + msg.length * 40));   // longer notes stay up longer
  }
  const LOOK_OK = ["play_as", "fake_add", "fake_del", "rename"];
  function action(type, extra = {}, failed = null) {
    if (!socket) return;
    if (S && S.look && !LOOK_OK.includes(type)) {          // looking through a real player's eyes changes nothing
      note(`You're only looking as ${S.names[S.playAs] || "them"}. Click Back to DM view to do things.`);
      if (failed) failed();
      return;
    }
    socket.timeout(15000).emit("action", asFake(type, { type, ...extra }), (err, res) => {
      if (err) note("The server didn't answer. Check your connection and try again.");
      else if (res && res.error) { note(res.error); if (failed) failed(); }
    });
  }
  // A DM playing as a pretend player sends everything as them (except what's about the pretend players).
  const asFake = (type, msg) => (S && S.playAs && !S.look && !LOOK_OK.includes(type) ? { ...msg, as: S.playAs } : msg);
  const live = msg => socket && !(S && S.look) && socket.emit("live", asFake("live", msg));
  function throttle(fn, ms) {
    let last = 0, timer = 0, args = null;
    return (...a) => {
      args = a;
      const now = Date.now();
      if (now - last >= ms) { last = now; fn(...args); }
      else if (!timer) timer = setTimeout(() => { timer = 0; last = Date.now(); fn(...args); }, ms - (now - last));
    };
  }

  // Shrink a picture to fit what the server takes. Square: crop to a square (tokens and portraits).
  function loadFile(file) {
    return new Promise((ok, bad) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => { URL.revokeObjectURL(url); bad(new Error("not a picture")); };
      img.src = url;
    });
  }
  async function shrink(file, maxSide, square) {
    const img = await loadFile(file);
    let w = img.naturalWidth, h = img.naturalHeight, sx = 0, sy = 0, sw = w, sh = h;
    if (square) { const m = Math.min(w, h); sx = (w - m) / 2; sy = (h - m) / 2; sw = sh = m; w = h = m; }
    let scale = Math.min(1, maxSide / Math.max(w, h));
    for (let tries = 0; tries < 12; tries++) {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      for (const q of [0.85, 0.72, 0.6]) {
        let url = c.toDataURL("image/webp", q);
        if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", q);
        if (url.length < LIM.image - 2000) return { url, w: img.naturalWidth, h: img.naturalHeight };
      }
      scale *= 0.8;
    }
    throw new Error("too big");
  }
  // A proper box for typing (instead of the browser's one-line prompt): fields = [{ label, value, multi, rows, number, max }].
  // Resolves to the values typed, or null when cancelled. Ctrl+Enter saves a long text.
  function askFields(title, fields, okText = "Save") {
    return new Promise(done => {
      const box = $("askBox");
      box.innerHTML = `<form class="win tt-ask${fields.some(f => f.multi) ? "" : " narrow"}" autocomplete="off"><div class="row between"><h2 style="margin:0">${esc(title)}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
        ${fields.map((f, i) => `<label class="field">${f.label ? `<span>${esc(f.label)}</span>` : ""}${f.multi
          ? `<textarea name="f${i}" rows="${f.rows || 8}" maxlength="${f.max || 4000}">${esc(f.value || "")}</textarea>`
          : `<input name="f${i}" ${f.number ? `type="number" inputmode="numeric"` : `maxlength="${f.max || 200}"`} value="${esc(String(f.value ?? ""))}">`}</label>`).join("")}
        <div class="row tt-ask-btns">${fields.some(f => f.multi) ? `<span class="muted small">Ctrl+Enter to save</span>` : ""}<button type="button" class="btn small-btn" data-close>Cancel</button><button type="submit" class="btn primary small-btn">${esc(okText)}</button></div></form>`;
      box.hidden = false;
      const form = box.querySelector("form");
      const finish = v => { box.hidden = true; box.innerHTML = ""; box.onclick = null; done(v); };
      form.addEventListener("submit", e => { e.preventDefault(); finish(fields.map((f, i) => form.elements["f" + i].value)); });
      box.onclick = e => { if (e.target === box || e.target.closest("[data-close]")) finish(null); };
      form.addEventListener("keydown", e => {
        e.stopPropagation();                         // typing here never works the map's shortcuts
        if (e.key === "Escape") finish(null);
        else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
      });
      const first = form.querySelector("input, textarea");
      first.focus();
      if (first.tagName === "INPUT") first.select();
    });
  }
  const askText = async (title, value, opt = {}) => { const r = await askFields(title, [{ ...opt, value }], opt.ok); return r ? r[0] : null; };
  function pickFile() {
    return new Promise(ok => {
      const f = $("fileIn");
      f.value = "";
      f.onchange = () => ok(f.files[0] || null);
      f.click();
    });
  }

  // ---- Start screen --------------------------------------------------------------------------
  const cleanSlug = v => String(v || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
  const campLink = s => location.origin + location.pathname + "?c=" + s;
  let pendingSlug = "", camps = [], listTimer = 0, serverUp = false;
  function startError(msg) { $("startError").textContent = msg || ""; $("startError").hidden = !msg; }
  function showStart(s, error) {
    if (EMBED) {                                  // the 3D table shows what went wrong instead of the campaign list
      try { parent.postMessage({ type: "ace-table-error", error: error || "" }, location.origin); } catch { /* not framed */ }
    }
    $("gameView").hidden = true;
    $("startView").hidden = false;
    document.body.classList.remove("on-table", "is-dm");
    pendingSlug = s || "";
    history.replaceState(null, "", location.pathname);
    document.title = "ACE Tabletop";
    $("playerName").value = AceLive.name();
    startError(error);
    loadList();
  }
  function needName() {
    const n = $("playerName").value.trim();
    if (!n) { startError("Type your name first, so the party knows who's who."); $("playerName").focus(); return null; }
    AceLive.setName(n);
    return n;
  }
  function openCamp(s) {
    if (!serverUp) return startError("The game server is offline right now, so campaigns can't be opened.");
    if (!needName()) { pendingSlug = s; return; }
    play({ slug: s });
  }
  function ago(t) {
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400 * 2) return Math.round(s / 3600) + " h ago";
    return Math.round(s / 86400) + " days ago";
  }
  async function copyText(text, say) {
    try { await navigator.clipboard.writeText(text); say("Link copied. Paste it to the party, like in Discord."); }
    catch { say("Copy this link: " + text); }
  }
  function renderList() {
    const q = $("campSearch").value.trim().toLowerCase();
    const list = $("campList");
    list.innerHTML = "";
    const shown = camps.filter(c => !q || c.name.toLowerCase().includes(q));
    for (const c of shown) {
      const li = document.createElement("li");
      li.className = "camp-row" + (c.slug === pendingSlug ? " wanted" : "") + (c.online ? " live" : "");
      li.innerHTML = `<div class="camp-info"><a href="?c=${esc(c.slug)}">${esc(c.name)}</a>
        <span class="muted small">${c.scenes} scene${c.scenes === 1 ? "" : "s"} · ${c.chars} character${c.chars === 1 ? "" : "s"} · changed ${ago(c.updated)}${c.online ? ` · ${c.online} here now` : ""}</span></div>
        <button type="button" class="btn small-btn" data-copy>Copy link</button><button type="button" class="btn primary small-btn" data-open>Open</button>`;
      li.querySelector("a").addEventListener("click", e => { e.preventDefault(); openCamp(c.slug); });
      li.querySelector("[data-open]").addEventListener("click", () => openCamp(c.slug));
      li.querySelector("[data-copy]").addEventListener("click", () => copyText(campLink(c.slug), m => { $("listNote").textContent = m; }));
      list.append(li);
    }
    $("campCount").textContent = camps.length ? `(${camps.length})` : "";
    if (!serverUp) $("listNote").textContent = "The list shows while the game server is running.";
    else if (!camps.length) $("listNote").textContent = "No campaigns yet. Start the first one!";
    else if (!shown.length) $("listNote").textContent = "No campaigns match that search.";
  }
  async function loadList() {
    clearTimeout(listTimer);
    serverUp = await AceLive.isOnline();
    const st = $("serverStatus");
    st.className = "server-status " + (serverUp ? "up" : "down");
    st.textContent = serverUp ? "The game server is on." : "The game server is off right now. Campaigns open when it's back.";
    $("createBtn").disabled = !serverUp;
    if (serverUp) {
      try {
        const r = await fetch(AceLive.SERVER + "/api/dnd/list", { cache: "no-store" });
        camps = (await r.json()).campaigns || [];
      } catch { camps = []; }
    }
    renderList();
    listTimer = setTimeout(loadList, 20000);
  }
  function initStart() {
    FX.soundButton();
    $("startForm").addEventListener("submit", e => {
      e.preventDefault();
      if (!needName()) return;
      const name = $("campName").value.trim();
      if (!name && pendingSlug) return openCamp(pendingSlug);
      if (!name) { startError("Give the campaign a name, like \"The Sunken Keep\"."); $("campName").focus(); return; }
      play({ create: name });
    });
    $("campSearch").addEventListener("input", renderList);
    if (!EMBED) initShelf();                      // the 3D table frame never shows the start screen
    const s = cleanSlug(new URLSearchParams(location.search).get("c"));
    if (EMBED && s && window.io) {
      if (!AceLive.name()) AceLive.setName("Adventurer");
      play({ slug: s });
      return;
    }
    if (s && AceLive.name() && window.io) play({ slug: s });
    else {
      showStart(s);
      if (s) startError("Type your name, then press Open on the campaign (it's highlighted in the list).");
    }
  }

  // ---- Campaign files: export everything to one file, import it back ------------------------
  let pendingImport = null;
  function pickCampFile() {
    return new Promise(ok => {
      const f = $("campFileIn");
      f.value = "";
      f.onchange = () => ok(f.files[0] || null);
      f.click();
    });
  }
  async function readCampFile() {
    const f = await pickCampFile();
    if (!f) return null;
    try {
      const text = await f.text(), j = JSON.parse(text);
      if (j.ace_tabletop !== 1 || !j.campaign) throw new Error();
      return { text, name: String(j.campaign.name || f.name.replace(/\.acetable\.json$|\.json$/i, "")).slice(0, 40) };
    } catch { aceAsk.tell("That file isn't an ACE Tabletop campaign file."); return null; }
  }
  const blobData = b => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(b); });
  function exportCamp() {
    note("Packing up the campaign…");
    socket.timeout(30000).emit("action", { type: "export" }, async (err, res) => {
      if (err || !res || res.error || !res.camp) return note((res && res.error) || "The server didn't answer. Try again.");
      const f = res.camp, names = f.assets || [], pics = {};
      let done = 0, missed = 0;
      for (const name of names) {
        try {
          const r = await fetch(assetUrl(name));
          if (!r.ok) throw new Error();
          pics[name] = await blobData(await r.blob());
        } catch { missed++; }
        if (++done % 5 === 0) note(`Packing pictures ${done} of ${names.length}…`);
      }
      f.assets = pics;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(f)], { type: "application/json" }));
      a.download = `${cleanSlug(S.camp.name.replace(/\s+/g, "-")) || "campaign"}-${new Date().toISOString().slice(0, 10)}.acetable.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      note(missed ? `Saved, but ${missed} picture${missed > 1 ? "s" : ""} couldn't be fetched.` : "Campaign saved to a file.");
    });
  }
  async function uploadCamp(text) {
    const up = Math.random().toString(36).slice(2, 12), size = 300000, n = Math.max(1, Math.ceil(text.length / size));
    for (let i = 0; i < n; i++) {
      const res = await new Promise(ok => socket.timeout(60000).emit("action", { type: "import_part", up, i, n, part: text.slice(i * size, (i + 1) * size) },
        (err, r) => ok(err ? { error: "The server didn't answer. Try the import again." } : r || {})));
      if (res.error) { note(res.error); return false; }
      if (n > 1) note(`Loading the campaign… ${Math.round((i + 1) / n * 100)}%`);
    }
    viewSc = S.active;
    fitView();
    redraw();
    note("Campaign loaded from the file.");
    return true;
  }
  function initCampFiles() {
    $("exportCamp").addEventListener("click", () => { if (isDm()) exportCamp(); });
    $("importCamp").addEventListener("click", async () => {
      if (!isDm()) return;
      const f = await readCampFile();
      if (!f) return;
      if (!await aceAsk.yes(`Replace EVERYTHING in "${S.camp.name}" with "${f.name}" from the file? Every scene, token, item and note here now is swapped for the file's. Export this one first if you want to keep it.`, { ok: "Replace", danger: true })) return;
      uploadCamp(f.text);
    });
    $("importNew").addEventListener("click", async () => {
      if (!needName()) return;
      const f = await readCampFile();
      if (!f) return;
      pendingImport = f.text;
      play({ create: freeName($("campName").value.trim() || f.name || "Imported campaign") });
    });
  }
  // A campaign name whose link isn't taken yet: "The Hollow Deep", then "The Hollow Deep 2", "The Hollow Deep 3"...
  function freeName(name) {
    const slugOf = n => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const taken = new Set(camps.map(c => c.slug));
    for (let i = 2, base = name.slice(0, 34); taken.has(slugOf(name)) && i < 100; i++) name = `${base} ${i}`;
    return name;
  }

  // ---- Ready-made adventures: a shelf of campaign files that ship with the site ----------------
  // adventures/index.json is made by adventures/make_index.py. Start = make a new campaign and load the file into it,
  // the same way "Start from a campaign file" does (pendingImport is sent once the new campaign says we're its DM).
  let shelf = [];
  async function initShelf() {
    try {
      const r = await fetch("adventures/index.json", { cache: "no-cache" });
      shelf = (await r.json()).adventures || [];
    } catch { shelf = []; }                       // no list (offline copy, old deploy): the section just stays hidden
    const list = $("shelfList");
    list.innerHTML = "";
    for (const a of shelf) {
      const li = document.createElement("li");
      li.className = "shelf-card";
      const facts = [a.kind, a.level, a.players, a.length].filter(Boolean).map(esc).join(" · ");
      li.innerHTML = `<canvas class="shelf-map" width="480" height="300" aria-hidden="true"></canvas>
        <div class="shelf-info">
          <h3>${esc(a.name)}</h3>
          <p class="shelf-facts">${facts}</p>
          <p class="shelf-blurb">${esc(a.blurb)}</p>
          <div class="shelf-btns">
            <button type="button" class="btn primary small-btn" data-start>Start</button>
            ${a.guide ? `<a class="btn small-btn" href="adventures/${esc(a.guide)}" download>DM guide</a>` : ""}
            ${a.handouts ? `<a class="btn small-btn" href="adventures/${esc(a.handouts)}" download>Handouts</a>` : ""}
          </div>
        </div>`;
      drawShelfMap(li.querySelector("canvas"), a.preview);
      li.querySelector("[data-start]").addEventListener("click", e => startAdventure(a, e.currentTarget));
      list.append(li);
    }
    $("shelf").hidden = !shelf.length;
  }
  // The card's picture: the adventure's map drawn square by square in the map maker's colours (no image files needed).
  function drawShelfMap(cv, p) {
    if (!p || !p.tiles || p.tiles.length !== p.cols * p.rows) return;
    const g = cv.getContext("2d"), cell = Math.min(cv.width / p.cols, cv.height / p.rows);
    const ox = (cv.width - cell * p.cols) / 2, oy = (cv.height - cell * p.rows) / 2;
    g.fillStyle = "#14110e";                      // rock / outside the map
    g.fillRect(0, 0, cv.width, cv.height);
    for (let y = 0; y < p.rows; y++) {
      for (let x = 0; x < p.cols; x++) {
        const t = p.tiles[y * p.cols + x];
        if (t === ".") continue;
        g.fillStyle = t === "w" || t === "h" || t === "H" ? "#4a433b" : t === "D" || t === "S" ? "#a0662c" : tileColour(t);
        g.fillRect(ox + x * cell, oy + y * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
  async function startAdventure(a, btn) {
    if (!serverUp) return startError("The game server is off right now, so adventures can't be started.");
    if (!needName()) return;
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = "Loading…";
    try {
      const r = await fetch("adventures/" + a.file, { cache: "no-cache" });
      const text = await r.text(), j = JSON.parse(text);
      if (!r.ok || j.ace_tabletop !== 1 || !j.campaign) throw new Error("not a campaign file");
      pendingImport = text;
      play({ create: freeName(a.name) });
    } catch {
      startError(`Couldn't load "${a.name}". Try again in a moment.`);
    } finally {
      btn.disabled = false;
      btn.textContent = was;
    }
  }

  // ---- Connection ----------------------------------------------------------------------------
  let playing = false, leave = null;
  function play(opts) {
    if (playing) return;
    playing = true;
    clearTimeout(listTimer);
    slug = opts.slug || null;
    let create = opts.create || "";
    $("startView").hidden = true;
    $("gameView").hidden = false;
    document.body.classList.add("on-table");
    setPanel(innerWidth > 860);
    resize();
    socket = AceLive.connect();
    const setConn = msg => { $("connNote").textContent = msg || ""; $("connNote").hidden = !msg; };
    const fail = msg => {
      socket.disconnect();
      socket = null;
      playing = false;
      pendingImport = null;
      S = null;
      firstState = true;
      sel = null;
      closeModal("sheet");
      closeModal("tokenForm");
      showStart(slug, msg);
    };
    leave = fail;
    function enter() {
      const base = { playerId: AceLive.playerId(), name: AceLive.name() };
      if (create) {
        socket.timeout(8000).emit("create", { ...base, game: "dnd", options: { name: create } }, (err, res) => {
          if (err) return fail("The game server didn't answer. Try again in a moment.");
          if (res.error) { slug = null; return fail(res.error); }
          create = "";
          slug = res.room.slice(2);
          history.replaceState(null, "", "?c=" + slug);
        });
      } else {
        history.replaceState(null, "", "?c=" + slug);
        socket.timeout(8000).emit("join", { ...base, room: "c:" + slug }, (err, res) => {
          if (err) return setConn("Can't reach the game server. Retrying…");
          if (res.error) return fail("There's no campaign at that link. It may have been deleted.");
        });
      }
    }
    socket.on("connect", () => { setConn(""); enter(); });
    socket.on("disconnect", () => setConn("Connection lost. Reconnecting…"));
    socket.on("connect_error", () => setConn(S ? "Connection lost. Reconnecting…" : "Can't reach the game server. It may be switched off. Retrying…"));
    socket.on("state", onState);
    socket.on("live", onLive);
  }

  // ---- Room updates --------------------------------------------------------------------------
  let lastActive = null, lastLog = 0, myTurnSeen = null;
  function trapCheck(old, s) {
    if (!old || !s.dm) return;
    const was = new Map();
    for (const sc of old.scenes) for (const t of sc.tokens) was.set(t.id, `${sc.id}:${Math.floor(t.x)},${Math.floor(t.y)}`);
    for (const sc of s.scenes) {
      const traps = (sc.props || []).filter(pr => pr.k === "trap" && !pr.off);
      if (!traps.length) continue;
      for (const t of sc.tokens) {
        if (!(t.owner || t.char) || was.get(t.id) === `${sc.id}:${Math.floor(t.x)},${Math.floor(t.y)}`) continue;
        const n = Math.max(1, Math.floor(t.size));
        const hit = traps.find(pr => pr.x >= Math.floor(t.x) && pr.x < Math.floor(t.x) + n && pr.y >= Math.floor(t.y) && pr.y < Math.floor(t.y) + n);
        if (hit) {
          note(`⚠ ${t.name} stepped on ${hit.name ? `the ${hit.name}` : "a trap"}${sc.id === viewSc ? "" : ` in ${sc.name}`}!${hit.dm ? ` ${hit.dm}` : ""} Right-click it to set it off or disarm it.`);
          pings.push({ x: hit.x + 0.5, y: hit.y + 0.5, t: Date.now(), c: "#ff6b6b", sc: sc.id });
          FX.sound("buzz");
          redraw();
        }
      }
    }
  }
  function onState(s) {
    const old = S;
    trapCheck(old, s);
    const switched = !!old && (old.playAs || null) !== (s.playAs || null);     // into or out of a pretend player
    if (switched) popSeen = -1;
    S = s;
    showPops(s);
    me = s.playAs || s.you;
    if (s.camp) slug = s.camp.slug;
    if (s.deleted) { leave && leave("That campaign was deleted."); return; }
    Object.assign(LIM, s.limits || {});
    if (!s.dm) asPlayer = false;
    document.body.classList.toggle("is-dm", isDm());
    document.body.classList.toggle("real-dm", !!(s.dm || s.playAs));
    document.body.classList.toggle("as-player", asPlayer || !!s.playAs);
    if (switched) {
      if (act) cancelAct();
      wallPts = null;
      selectToken(null);
      if (s.playAs) {
        setMode("play"); setTab("room");
        note(s.look ? `You're looking through ${s.names[s.playAs]}'s eyes: just what their fog and sight show. Click Back to DM view when you're done.`
          : `You're playing as ${s.names[s.playAs]}: you see and do just what they would. Click Back to DM view when you're done.`);
      }
      else if (!wantAny) setTab("scenes");
    }
    showMode();
    if (!isDm() && TOOL_MODE[tool]) setTool("select");
    document.title = `${s.camp.name} · ACE Tabletop`;
    // Which scene to look at: players always see the active one; a DM follows it unless they're looking elsewhere.
    if (!isDm() || !viewSc || !s.scenes.some(x => x.id === viewSc) || viewSc === lastActive) viewSc = s.active;
    const moved = lastActive !== null && lastActive !== s.active;
    lastActive = s.active;
    fogLocal.clear();
    tilesLocal.clear();
    drags.clear();
    noteSlides(old);
    for (const id of [...picked]) if (!tokenById(id)) picked.delete(id);
    if (sel && !picked.has(sel)) sel = [...picked].pop() || null;
    if (pendingImport && s.dm && slug) { const t = pendingImport; pendingImport = null; setTimeout(() => uploadCamp(t), 0); }
    if (firstState && !EXTRAS) { setTab(s.dm ? "scenes" : FEAT.sheets ? "party" : "room"); if (!s.dm) setPanel(false); }
    if (firstState || switched || (moved && viewSc === s.active) || tableView) { fitView(); firstState = false; }
    renderAll(old);
    renderCut(old);
    if (wantAny && !s.playAs && s.dm) { wantAny = false; setAsPlayer(true); }
    for (const f of embedHooks) { try { f(s, old); } catch (e) { console.error(e); } }
  }
  function renderAll(old) {
    $("campTitle").textContent = S.camp.name;
    const sc = scene();
    $("sceneTitle").textContent = sc ? sc.name + (isDm() && sc.id !== S.active ? " (players can't see this)" : "") : "";
    const pick = $("scenePick");
    pick.hidden = !isDm();
    if (isDm()) {
      pick.innerHTML = S.scenes.map(x => `<option value="${x.id}"${x.id === viewSc ? " selected" : ""}>${esc(x.name)}${x.id === S.active ? " ★" : ""}</option>`).join("");
    }
    $("showScene").hidden = !isDm() || viewSc === S.active;
    renderTurnBanner();
    renderLog(old);
    renderTurns();
    renderParty();
    renderNotes();
    renderItems();
    if (window.aceTreasure) aceTreasure.render();
    renderWorldBtn();
    if (!$("worldMap").hidden) renderWorld();
    if (!$("boardBox").hidden) renderBoard();
    renderCheat();
    renderScenes();
    renderRoom();
    showAsBtn();
    fitTop();
    if (!statEdit || !tokenById(statTok)) renderStats();
    renderCard();
    refreshSheet();
    if (tool === "script" && !act) renderToolOpts();
    if (tool === "build" && !act && !!(sc && sc.spawn) !== spawnShown) renderToolOpts();
    if (tool === "lib") {
      const k = libSignature();
      if (k !== libKey) { libKey = k; if (libArm && !libArm.enc) libArm = libFind(libArm.id) || null; renderToolOpts(); }
    }
    redraw();
  }

  function onLive(m) {
    if (!S) return;
    const now = Date.now();
    if (m.k === "ping") { pings.push({ x: m.x, y: m.y, t: now, c: colourOf(m.by), sc: m.sc }); FX.sound("tick"); }
    else if (m.k === "ruler") { if (m.off) rulers.delete(m.by); else rulers.set(m.by, { p: m.p, t: now, sc: m.sc }); }
    // "off": a monster was dragged into the fog. Players aren't told where, so it leaves the map until the drop.
    else if (m.k === "drag") drags.set(m.id, m.off ? { x: -1e4, y: -1e4, t: now, sc: m.sc, off: true } : { x: m.x, y: m.y, t: now, sc: m.sc });
    redraw();
  }

  // ---- Camera --------------------------------------------------------------------------------
  let dpr = 1;
  // The top bar: when its buttons don't fit next to the panel, the rarely used ones lose their words first, then all of them
  function fitTop() {
    const top = document.querySelector(".tt-top"), b = $("campTitle");
    if (!top || $("gameView").hidden) return;
    top.classList.remove("tight", "tighter");
    const over = () => top.scrollWidth > top.clientWidth + 1 || b.scrollWidth > b.clientWidth + 1 || top.getBoundingClientRect().right > innerWidth - panelW() - 10;
    if (over()) top.classList.add("tight");
    if (over()) top.classList.add("tighter");
  }
  function resize() {
    fitTop();
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(viewport.clientWidth * dpr);
    canvas.height = Math.round(viewport.clientHeight * dpr);
    if (tableView) fitView();
    redraw();
  }
  const panelW = () => (innerWidth > 860 && $("panel").offsetWidth ? $("panel").offsetWidth + 20 : 0);   // 0 when the panel is closed (or a phone sheet)
  function fitView() {
    const sc = scene();
    if (!sc) return;
    if (tableView) {                              // the 3D table: the whole map, as big as it fits
      const W = viewport.clientWidth, H = viewport.clientHeight;
      cam.z = Math.max(1, Math.min(ZMAX, Math.min((W - 12) / sc.cols, (H - 12) / sc.rows)));
      cam.x = sc.cols / 2 - W / 2 / cam.z;
      cam.y = sc.rows / 2 - H / 2 / cam.z;
      redraw();
      return;
    }
    const w = viewport.clientWidth - panelW() - 80, h = viewport.clientHeight - 100;
    cam.z = Math.max(ZMIN, Math.min(80, Math.min(w / sc.cols, h / sc.rows)));
    cam.x = sc.cols / 2 - (w / 2 + 70) / cam.z;
    cam.y = sc.rows / 2 - (h / 2 + 60) / cam.z;
    if (!isDm() && cam.z < 22) {                  // a big map on a small screen: the whole thing is too tiny to play on,
      const t = sc.tokens.find(x => !x.hidden && (x.owner === me || (charById(x.char) || {}).owner === me));
      if (t) { cam.z = Math.min(26, ZMAX); centreOn(t.x + (t.size || 1) / 2, t.y + (t.size || 1) / 2); return; }   // so start on your own mini
    }
    redraw();
  }
  // Dec 29: "Find my token" (H, or the button under Show the whole map). Players jump to their own token at a
  // comfortable zoom; pressing again goes to the next one they control. The DM steps through the party's tokens.
  // It also picks the token, so the arrow keys move it straight away.
  let findIx = -1;
  function findMine() {
    const sc = scene();
    if (!sc) return;
    const ownerOf = t => t.owner || (charById(t.char) || {}).owner;
    const list = sc.tokens.filter(t => !t.hidden && (isDm() ? !!(t.char || (t.owner && !(S.dms || []).includes(t.owner))) : (ownerOf(t) === me)));
    if (!list.length) {
      note(isDm() ? "No player tokens on this scene yet." : "You don't have a token on this scene. The DM can give you one, or add yours from your character sheet.");
      return;
    }
    findIx = (findIx + 1) % list.length;
    const t = list[findIx];
    if (cam.z < 34) cam.z = Math.min(40, ZMAX);
    centreOn(t.x + (t.size || 1) / 2, t.y + (t.size || 1) / 2);
    pings.push({ x: t.x + (t.size || 1) / 2, y: t.y + (t.size || 1) / 2, t: Date.now(), c: t.c || colourOf(me), sc: sc.id });   // a ring only you see
    if (controls(t)) selectToken(t.id);
    redraw();
  }
  function zoomAt(z, sx = viewport.clientWidth / 2, sy = viewport.clientHeight / 2) {
    z = Math.max(ZMIN, Math.min(ZMAX, z));
    const wx = cam.x + sx / cam.z, wy = cam.y + sy / cam.z;
    cam.z = z;
    cam.x = wx - sx / z;
    cam.y = wy - sy / z;
    redraw();
  }
  function screenPt(e) {
    const r = viewport.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }
  function worldPt(e) {
    const { sx, sy } = screenPt(e);
    return { x: cam.x + sx / cam.z, y: cam.y + sy / cam.z };
  }
  function centreOn(x, y) {
    cam.x = x - (viewport.clientWidth - panelW()) / 2 / cam.z;
    cam.y = y - viewport.clientHeight / 2 / cam.z;
    redraw();
  }

  // ---- Drawing the map -----------------------------------------------------------------------
  let frame = 0;
  function redraw() { if (!frame) frame = requestAnimationFrame(paint); }
  // A player's move comes back with the squares they walked through: the token walks them, so everyone sees the way it went.
  const SLIDE_SPEED = 9, SLIDE_MAX = 2.2;          // squares a second, longest walk in seconds
  function noteSlides(old) {
    const was = new Map();
    if (old) for (const x of old.scenes || []) for (const t of x.tokens || []) was.set(t.id, t.path ? JSON.stringify(t.path) : "");
    for (const x of S.scenes) for (const t of x.tokens) {
      const k = t.path ? JSON.stringify(t.path) : "";
      if (!k || t.path.length < 2) { slides.delete(t.id); continue; }
      if (old && was.has(t.id) && was.get(t.id) !== k) slides.set(t.id, { path: t.path, t: Date.now(), k });
      else if (slides.has(t.id) && slides.get(t.id).k !== k) slides.delete(t.id);
    }
  }
  function slideAt(t) {
    const sl = slides.get(t.id);
    if (!sl) return null;
    const p = sl.path, last = p[p.length - 1];
    if (Math.abs(last[0] - t.x) > 0.01 || Math.abs(last[1] - t.y) > 0.01) { slides.delete(t.id); return null; }
    const speed = Math.max(SLIDE_SPEED, (p.length - 1) / SLIDE_MAX);
    const along = (Date.now() - sl.t) / 1000 * speed;
    if (along >= p.length - 1) { slides.delete(t.id); return null; }
    const i = Math.floor(along), f = along - i, a = p[i], b = p[i + 1];
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, i };
  }
  function tokenPos(t) {
    if (act && act.kind === "token" && act.moved) {
      const g = act.group.find(x => x.id === t.id);
      if (g) return { x: g.ox + act.x - act.ox, y: g.oy + act.y - act.oy };
    }
    const d = drags.get(t.id);
    if (d && (d.off || Date.now() - d.t < 3000)) return d;
    return slideAt(t) || t;
  }
  function paint() {
    frame = 0;
    paints++;
    const W = canvas.width, H = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Dec 27: leave the canvas see-through around the map so the walnut table drawn in look.css shows (it used
    // to be painted over with near-black, which is why the table looked like a void). The Hangout table view keeps
    // its own solid colour.
    if (tableView) { ctx.fillStyle = "#120d09"; ctx.fillRect(0, 0, W, H); }
    else ctx.clearRect(0, 0, W, H);
    const sc = scene();
    if (!sc) return;
    const z = cam.z * dpr, px = n => n / cam.z;
    ctx.setTransform(z, 0, 0, z, -cam.x * z, -cam.y * z);
    taken.length = 0;                               // words on the map keep out of each other's way, and off tokens
    for (const t of sc.tokens) { const pos = tokenPos(t), g = px(2); taken.push([pos.x + g, pos.y + g, pos.x + t.size - g, pos.y + t.size - g]); }

    // the map, lying on the table: one soft shadow under the sheet so it reads as paper on wood (shadowBlur is in
    // screen pixels, so it looks the same at any zoom), then the sheet itself
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, .55)";
    ctx.shadowBlur = 28 * dpr;
    ctx.shadowOffsetY = 10 * dpr;
    ctx.fillStyle = "#23262f";
    ctx.fillRect(0, 0, sc.cols, sc.rows);
    ctx.restore();
    const img = picture(sc.img);
    if (img) {
      const iw = sc.cols, ih = sc.cols * img.naturalHeight / img.naturalWidth;
      ctx.drawImage(img, sc.ox, sc.oy, iw, ih);
    }
    const T = tilesOf(sc), drawn = /[^.?]/.test(T);
    if (drawn) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(tileLayer(sc, T.replace(/[hH]/g, "w"), wallsOf(sc), !!img), 0, 0, sc.cols, sc.rows);
      if (isDm() && /[hH]/.test(T)) paintHiddenWalls(sc, T, n => n / cam.z);
      if (isDm() && sc.hp) paintBreakable(sc, n => n / cam.z);
    }
    for (const pr of sc.props || []) if (!pr.hidden) paintProp(ctx, pr, pr.off ? 0.4 : 0);     // a disarmed trap is faint
    if (isDm()) for (const pr of sc.props || []) if (pr.hidden) paintHiddenProp(pr);
    if (isDm() && sc.spawn) paintSpawn(sc.spawn, n => n / cam.z);
    if (cam.z > 12) for (const pr of sc.props || []) {          // where stairs lead
      const to = isDm() && pr.to && (S.scenes.find(x => x.id === pr.to) || {}).name;   // players never see where stairs lead
      if (to) tag(`→ ${to}`, pr.x + 0.5, pr.y + 1 + px(8), isDm() && !pr.open ? "#adb5bd" : "#ffd43b", px, 11);
    }
    // auras and reach
    for (const t of sc.tokens) if (t.aura) {
      const pos = tokenPos(t), r = t.size / 2 + t.aura / per();
      ctx.beginPath();
      ctx.arc(pos.x + t.size / 2, pos.y + t.size / 2, r, 0, Math.PI * 2);
      ctx.fillStyle = (t.ac2 || t.c) + "1f";
      ctx.fill();
      ctx.strokeStyle = (t.ac2 || t.c) + "aa";
      ctx.lineWidth = px(2);
      ctx.setLineDash([px(6), px(4)]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (sc.grid && cam.z >= 7 && !(drawn && !img)) {
      ctx.beginPath();
      for (let x = 0; x <= sc.cols; x++) { ctx.moveTo(x, 0); ctx.lineTo(x, sc.rows); }
      for (let y = 0; y <= sc.rows; y++) { ctx.moveTo(0, y); ctx.lineTo(sc.cols, y); }
      ctx.strokeStyle = sc.gc;
      ctx.globalAlpha = img ? 0.35 : 0.5;
      ctx.lineWidth = px(1);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (!img && !drawn) {
      ctx.strokeStyle = "#3a3f4d";
      ctx.lineWidth = px(2);
      ctx.strokeRect(0, 0, sc.cols, sc.rows);
    }

    // drawings and spell areas
    for (const ln of sc.lines) paintLine(ln, px);
    if (act && act.kind === "draw") paintLine(act.line, px, true);

    // fog of war, then walls and doors on top
    if (sc.fog) paintFog(sc, px);
    paintWalls(sc, px);

    // tokens
    const cur = FEAT.turns && S.init.cur && S.init.list.find(e => e.id === S.init.cur);
    for (const t of sc.tokens) {               // the rest of a walking token's route, faintly
      const at = slides.has(t.id) && slideAt(t);
      if (!at) continue;
      const h = t.size / 2;
      ctx.beginPath();
      ctx.moveTo(at.x + h, at.y + h);
      for (const q of slides.get(t.id).path.slice(at.i + 1)) ctx.lineTo(q[0] + h, q[1] + h);
      ctx.strokeStyle = t.c || colourOf(t.owner || "");
      ctx.globalAlpha = 0.45; ctx.lineWidth = px(3); ctx.setLineDash([px(6), px(6)]);
      ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    for (const t of sc.tokens) paintToken(t, px, cur && cur.tok === t.id);
    for (const t of sc.tokens) if (t.elev) {
      const pos = tokenPos(t);
      tag(`${t.elev > 0 ? "▲" : "▼"} ${Math.abs(t.elev)} ${unit()}`, pos.x + t.size * 0.85, pos.y + px(2), t.elev > 0 ? "#74c0fc" : "#e8b86d", px, 10);
    }
    for (const lb of sc.labels || []) paintLabel(lb, px);     // after the tokens, so labels move out of their way

    // a token being dragged: the path and how far
    if (act && act.kind === "token" && act.moved) {
      const t = tokenById(act.id);
      if (t) {
        const r = t.size / 2;
        const a = { x: act.ox + r, y: act.oy + r }, b = { x: act.x + r, y: act.y + r };
        paintRuler([a.x, a.y, b.x, b.y], "#ffffff", px, squares({ x: act.ox, y: act.oy }, act), null, t.speed);
      }
    }
    // rulers
    for (const [pid, r] of rulers) {
      if (Date.now() - r.t > 8000) { rulers.delete(pid); continue; }
      if (r.sc === sc.id) paintRuler(r.p, colourOf(pid), px, null, nameOf(pid));
    }
    if (act && act.kind === "ruler") paintRuler(act.p, colourOf(me), px);

    // a box being dragged to select tokens
    if (act && act.kind === "box") {
      ctx.strokeStyle = "#fff";
      ctx.fillStyle = "rgba(167, 139, 250, 0.12)";
      ctx.lineWidth = px(1.5);
      ctx.setLineDash([px(5), px(4)]);
      const x = Math.min(act.a.x, act.b.x), y = Math.min(act.a.y, act.b.y), w = Math.abs(act.b.x - act.a.x), h = Math.abs(act.b.y - act.a.y);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }
    // the wall being drawn
    if (tool === "walls" && wallPts && wallPts.length) {
      const q = [...wallPts];
      if (hover) { const v = vertex(hover); q.push(v.x, v.y); }
      ctx.strokeStyle = wallMode === "door" ? "#f59f00" : "#c4b5fd";
      ctx.lineWidth = px(wallMode === "door" ? 7 : 4);
      ctx.beginPath();
      ctx.moveTo(q[0], q[1]);
      for (let i = 2; i < q.length; i += 2) ctx.lineTo(q[i], q[i + 1]);
      ctx.stroke();
    }
    if (tool === "walls" && hover && (wallMode === "wall" || wallMode === "door")) {
      const v = vertex(hover);
      ctx.beginPath();
      ctx.arc(v.x, v.y, px(5), 0, Math.PI * 2);
      ctx.fillStyle = "#c4b5fd";
      ctx.fill();
    }
    // fog box being dragged
    if (act && act.kind === "fogbox") {
      const [x0, y0, x1, y1] = boxCells(act.a, act.b);
      ctx.strokeStyle = fogShow ? "#69db7c" : "#ff6b6b";
      ctx.lineWidth = px(2);
      ctx.setLineDash([px(6), px(4)]);
      ctx.strokeRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      ctx.setLineDash([]);
    }
    if (tool === "build" && isDm()) paintBuildPreview(sc, px);
    if (mode === "script" && isDm()) paintTriggers(sc, px);
    if (tool === "lib" && libArm && hover && isDm()) {
      const n = libArm.size || 1, at = libSpot(sc, libArm, hover);
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = libArm.c || "#e5484d";
      ctx.beginPath(); ctx.arc(at.x + n / 2, at.y + n / 2, n * 0.42, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    if (tool === "fog" && hover && !act) {
      const c = cellAt(hover), n = fogBox ? 1 : fogBrush, o = Math.floor(n / 2);
      ctx.strokeStyle = fogShow ? "#69db7c" : "#ff6b6b";
      ctx.lineWidth = px(2);
      ctx.strokeRect(c.x - o, c.y - o, n, n);
    }

    // pings
    const now = Date.now();
    for (let i = pings.length - 1; i >= 0; i--) {
      const p = pings[i], age = (now - p.t) / 1000;
      if (age > 2.2) { pings.splice(i, 1); continue; }
      if (p.sc !== sc.id) continue;
      for (let k = 0; k < 3; k++) {
        const a = age - k * 0.25;
        if (a < 0 || a > 1.4) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.2 + a * 1.6, 0, Math.PI * 2);
        ctx.strokeStyle = p.c;
        ctx.globalAlpha = Math.max(0, 1 - a / 1.4);
        ctx.lineWidth = px(4);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    paintPingArrows(sc, now);
    if (pings.length || slides.size) redraw();
    if (voiceOn) placeVoice();
  }

  // Dec 29: a ping somewhere you can't see (off the edge of your screen, or under the panel) shows as a pulsing
  // arrow at the edge, in the pinger's colour, pointing at it. Pings used to happen unseen when you were zoomed in.
  function paintPingArrows(sc, now) {
    const W = viewport.clientWidth - panelW(), H = viewport.clientHeight;
    const pad = 46;                                      // keep clear of the tool bar and the top bar
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const p of pings) {
      if (p.sc !== sc.id) continue;
      const age = (now - p.t) / 1000;
      const sx = (p.x - cam.x) * cam.z, sy = (p.y - cam.y) * cam.z;
      if (sx >= 0 && sy >= 0 && sx <= W && sy <= H) continue;     // on screen: the rings are enough
      const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
      const k = Math.min((W / 2 - pad) / Math.abs(dx || 1e-6), (H / 2 - pad) / Math.abs(dy || 1e-6));
      const ax = cx + dx * k, ay = cy + dy * k, ang = Math.atan2(dy, dx);
      ctx.globalAlpha = Math.max(0, Math.min(1, (2.2 - age) / 0.6)) * (0.75 + 0.25 * Math.sin(age * 12));
      ctx.translate(ax, ay); ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(16, 0); ctx.lineTo(-10, -12); ctx.lineTo(-4, 0); ctx.lineTo(-10, 12); ctx.closePath();
      ctx.fillStyle = p.c; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "rgba(0, 0, 0, .7)"; ctx.stroke();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.restore();
  }

  function paintWalls(sc, px) {
    const dm = isDm(), strong = tool === "walls";
    ctx.lineCap = "round";
    for (const w of sc.walls || []) {
      const [x1, y1, x2, y2] = w.p;
      if (!w.door && (!dm || (w.auto && !strong))) continue;
      if (w.door) { paintDoor(w, dm, px); continue; }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      {
        ctx.strokeStyle = strong ? "rgba(196, 181, 253, 0.95)" : "rgba(167, 139, 250, 0.45)";
        ctx.lineWidth = px(strong ? 4 : 3);
        ctx.stroke();
      }
    }
  }

  // ---- View as player: the DM sees exactly what the players get ---------------------------------
  let pvMemo = { src: null, seen: null, out: null };
  function playerScene(sc) {
    if (pvMemo.src === sc && pvMemo.seen === sc.seen) return pvMemo.out;
    const fog = sc.fog, cols = sc.cols, rows = sc.rows, seen = sc.seen || "";
    const at = (x, y) => seen[Math.min(rows - 1, Math.max(0, Math.floor(y))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(x)))];
    const clear = (x, y) => !fog || at(x, y) === "1";
    const pc = t => !!(t.owner || t.char);
    const tokens = sc.tokens.filter(t => !t.hidden && (pc(t) || !fog || !covered(sc, t, t.size))).map(t => {
      if (t.stats) t = { ...t, stats: null };
      if (pc(t) || t.showhp) return t;
      const v = { ...t, hp: null, mhp: null, ac: null, init: null, note: "" };   // players see how hurt it looks
      if (t.hp != null && t.mhp) v.look = t.hp <= 0 ? "down" : t.hp <= t.mhp / 2 ? "bloodied" : t.hp < t.mhp ? "hurt" : "fine";
      return v;
    });
    let tiles = (sc.tiles || "").replace(/S/g, ".");
    if (/[hH]/.test(tiles)) {                      // hidden walls look like the floor beside them; shown ones are wall
      const T = Array.from(tiles.replace(/H/g, "w"));
      T.forEach((t, i) => {
        if (t !== "h") return;
        const x = i % cols, y = Math.floor(i / cols);
        const near = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < cols && b < rows).map(([a, b]) => T[b * cols + a]);
        T[i] = near.find(n => "fogd".includes(n)) || "f";
      });
      tiles = T.join("");
    }
    if (fog && /[^.]/.test(tiles)) tiles = Array.from(tiles, (t, i) => (seen[i] === "1" ? t : "?")).join("");
    const doorSeen = w => {
      if (!fog) return true;
      const mx = (w.p[0] + w.p[2]) / 2, my = (w.p[1] + w.p[3]) / 2;
      return [[-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]].some(([dx, dy]) => {
        const x = Math.floor(mx + dx), y = Math.floor(my + dy);
        return x >= 0 && y >= 0 && x < cols && y < rows && seen[y * cols + x] === "1";
      });
    };
    const out = {
      ...sc, tokens, tiles,
      props: (sc.props || []).filter(pr => clear(pr.x, pr.y) && (pr.k !== "trap" || pr.found) && !pr.hidden).map(pr => {
        return { id: pr.id, k: pr.k, x: pr.x, y: pr.y, r: pr.r, ...(pr.off ? { off: true } : {}) };
      }),
      labels: (sc.labels || []).filter(lb => !lb.dm && [-1, 0, 1].every(k => clear(Math.max(0, Math.min(sc.cols - 1, lb.x + k * lb.text.length * 0.16)), Math.min(lb.y, sc.rows - 1)))),
      walls: (sc.walls || []).filter(w => w.door && !w.secret && doorSeen(w)).map(w => ({ id: w.id, p: w.p, door: true, open: !!w.open, ...(w.locked && w.showlock ? { locked: true } : {}) })),
    };
    pvMemo = { src: sc, seen: sc.seen, out };
    return out;
  }
  function showAsBtn() {
    const on = asPlayer || !!(S && S.playAs);
    const asB = $("asPlayerBtn"), asText = S && S.playAs ? `Back to DM view (${S.look ? "looking" : "playing"} as ${S.names[S.playAs] || "someone"})` : on ? "Back to DM view" : "View as player";
    let asL = asB.querySelector(".lbl");             // keep the eye icon: only the words change
    if (!asL) { asL = document.createElement("span"); asL.className = "lbl"; asB.append(asL); }
    asL.textContent = asText;
    asB.title = on ? asText : "See the map exactly as your players do";
    asB.classList.toggle("primary", on);
    // the picker: everyone at once (what any player sees), or one player's own fog and sight
    const pick = $("viewAsPick"), who = Object.entries(S ? S.viewable || {} : {});
    pick.hidden = !(S && (S.dm || S.playAs)) || !who.length;
    if (document.activeElement !== pick) {
      const fakes = (S && S.fakes) || {};
      pick.innerHTML = `<option value="">View as…</option><option value="*">Any player</option>` +
        who.sort((a, b) => a[1].localeCompare(b[1])).map(([q, n]) => `<option value="${q}">${esc(n)}${q in fakes ? " (pretend)" : ""}</option>`).join("");
      pick.value = (S && S.playAs) || (asPlayer ? "*" : "");
    }
  }
  async function makeFake() {
    const name = await askText("Make a pretend player", `Pretend player ${Object.keys(S.fakes || {}).length + 1}`, { label: "You'll play as them to try things out.", max: 20, ok: "Make" });
    if (name !== null) action("fake_add", { name: name.trim() });
  }
  function setAsPlayer(on) {
    if (on && !(S && S.dm)) return;
    asPlayer = on;
    document.body.classList.toggle("is-dm", isDm());
    document.body.classList.toggle("as-player", on);
    if (act) cancelAct();
    wallPts = null;
    if (on) {
      viewSc = S.active;
      setMode("play");
      selectToken(null);
      setTab("room");
      fitView();
      note("This is what your players see. Click Back to DM view when you're done.");
    } else setTab("scenes");
    showMode();
    showAsBtn();
    renderAll();
    renderToolOpts();
    redraw();
  }

  function paintDoor(w, dm, px) {
    const [x1, y1, x2, y2] = w.p, L = Math.hypot(x2 - x1, y2 - y1);
    if (!L) return;
    const th = Math.min(0.28, L * 0.3), lw = Math.max(px(1.5), 0.045);
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
    ctx.lineWidth = lw;
    ctx.lineJoin = "round";
    const edge = w.locked && dm ? "#e03131" : w.secret && dm ? "#7048e8" : "#1c1a18";
    if (w.secret && dm) ctx.setLineDash([0.1, 0.07]);
    if (!w.open) {
      ctx.beginPath();
      ctx.rect(0.04, -th / 2, L - 0.08, th);
      ctx.fillStyle = "#e9cf9f";
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.stroke();
      ctx.setLineDash([]);
      if (w.secret && dm && L > 0.5) {             // an S, so the DM knows players see wall here
        ctx.fillStyle = "#7048e8";
        ctx.font = `700 ${th * 0.9}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("S", L / 2, th * 0.05);
      }
      if (w.locked) {                             // a padlock: players only get locked doors the DM shows them
        const r = th * 0.28, shown = !dm || w.showlock;
        ctx.beginPath();
        ctx.arc(L / 2, -r * 0.7, r * 0.75, Math.PI, 0);
        ctx.strokeStyle = shown ? "#f2c94c" : "#e03131";
        ctx.lineWidth = lw * 0.9;
        ctx.stroke();
        ctx.beginPath();
        ctx.rect(L / 2 - r, -r * 0.7, r * 2, r * 1.6);
        ctx.fillStyle = shown ? "#f2c94c" : "#e03131";
        ctx.fill();
      }
    } else {
      // swung open on its hinge, with the path it swings along
      ctx.beginPath();
      ctx.arc(0, 0, L * 0.9, 0, Math.PI / 2);
      ctx.strokeStyle = "rgba(28, 26, 24, 0.35)";
      ctx.setLineDash([0.08, 0.08]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.rotate(Math.PI / 2);
      if (w.secret && dm) ctx.setLineDash([0.1, 0.07]);
      ctx.beginPath();
      ctx.rect(0, -th * 0.3, L * 0.9, th * 0.6);
      ctx.fillStyle = "#e9cf9f";
      ctx.fill();
      ctx.strokeStyle = edge;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ---- The map maker's drawing: paper, ink walls, hatching round the rock ----------------------
  const PAPER = "#f2ede1", INKC = "#1c1a18";
  const OPEN = "fogdslpDS";
  const solidT = t => t === "." || t === "w";
  const TILE_INFO = [["f", "Stone", "#f7f4ec"], ["o", "Wood", "#d9b483"], ["g", "Grass", "#c9dea0"], ["d", "Dirt", "#dcc59a"],
    ["s", "Water", "#94c2e4"], ["l", "Lava", "#f08a3c"], ["p", "Pit", "#34302c"], ["w", "Wall", "#5c554d"],
    ["h", "Hidden wall", "#9775fa"]];        // a wall players see as floor until you show it
  const PROP_INFO = [["table", "Table"], ["chair", "Chair"], ["bed", "Bed"], ["shelf", "Shelf"], ["rug", "Rug"], ["chest", "Chest"],
    ["barrel", "Barrel"], ["crate", "Crate"], ["stairs", "Stairs"], ["pillar", "Pillar"], ["statue", "Statue"], ["altar", "Altar"],
    ["torch", "Torch"], ["campfire", "Fire"], ["well", "Well"], ["tree", "Tree"], ["bush", "Bush"], ["rock", "Rock"],
    ["rubble", "Rubble"], ["web", "Web"], ["trap", "Trap (DM)"], ["lever", "Lever"], ["plate", "Pressure plate"]];
  const tileColour = t => (TILE_INFO.find(x => x[0] === t) || TILE_INFO[0])[2];
  let tileCache = { key: "", canvas: null };
  function rnd(x, y, k = 0) {
    let h = (Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263) + Math.imul(k + 1, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // The squares (k = 0) or whether each gets walls (k = 1), with what's been painted but not confirmed yet.
  function layerOf(sc, k) {
    const n = sc.cols * sc.rows;
    let T = k ? sc.wl || "" : sc.tiles || "";
    if (T.length !== n) T = (k ? "1" : ".").repeat(n);
    const live = act && act.kind === "paint" ? act.cells : null;
    const mine = tilesLocalSc === sc.id && tilesLocal.size;
    if (!mine && !(live && live.size)) return T;
    const a = T.split("");
    if (mine) for (const [i, v] of tilesLocal) a[i] = v[k];
    if (live) for (const [i, v] of live) a[i] = v[k];
    return a.join("");
  }
  const tilesOf = sc => layerOf(sc, 0), wallsOf = sc => layerOf(sc, 1);
  function tileLayer(sc, T, W, hasImg) {
    const key = `${sc.id}|${sc.cols}|${hasImg ? 1 : 0}|${sc.grid ? 1 : 0}|${T}|${W}`;
    if (tileCache.key === key) return tileCache.canvas;
    const cols = sc.cols, rows = sc.rows;
    const R = Math.max(8, Math.min(64, Math.floor(4096 / Math.max(cols, rows)), Math.floor(Math.sqrt(14e6 / (cols * rows)))));
    const cv = tileCache.canvas || document.createElement("canvas");
    cv.width = cols * R;
    cv.height = rows * R;
    const g = cv.getContext("2d");
    g.setTransform(R, 0, 0, R, 0, 0);
    const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? "." : T[y * cols + x]);
    const isOpen = t => OPEN.includes(t);
    const walled = (x, y) => { const t = at(x, y); return isOpen(t) && (t === "D" || t === "S" || W[y * cols + x] === "1"); };
    const wallEdge = (x1, y1, x2, y2) => {             // the same rule the server uses for sight
      const a = at(x1, y1), b = at(x2, y2);
      if (a === "?" || b === "?") return false;
      return (walled(x1, y1) && solidT(b)) || (walled(x2, y2) && solidT(a)) || (a === "w" && isOpen(b)) || (b === "w" && isOpen(a));
    };
    if (!hasImg) { g.fillStyle = PAPER; g.fillRect(0, 0, cols, rows); }

    // hatching on the rock round the rooms (it fades out two squares away)
    g.lineCap = "round";
    g.strokeStyle = "#3b3631";
    g.lineWidth = 0.032;
    g.beginPath();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (at(x, y) !== ".") continue;
      let d = 9;
      for (let dy = -2; dy <= 2 && d > 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (isOpen(at(x + dx, y + dy))) d = Math.min(d, Math.max(Math.abs(dx), Math.abs(dy)));
      }
      if (d > 2 || (d === 2 && rnd(x, y, 9) < 0.45)) continue;
      for (let k = 0; k < (d === 1 ? 3 : 2); k++) {
        const a = rnd(x, y, k) * Math.PI, cx = x + rnd(x, y, k + 3), cy = y + rnd(x, y, k + 6);
        const ux = Math.cos(a), uy = Math.sin(a), len = 0.32 + rnd(x, y, k + 11) * 0.18;
        for (let j = -1.5; j <= 1.5; j++) {
          const ox = cx - uy * j * 0.12, oy = cy + ux * j * 0.12;
          g.moveTo(ox - ux * len, oy - uy * len);
          g.lineTo(ox + ux * len, oy + uy * len);
        }
      }
    }
    g.stroke();

    // a soft shadow down and right of everything you can stand on
    g.fillStyle = "rgba(40, 30, 20, 0.22)";
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (isOpen(at(x, y))) g.fillRect(x + 0.12, y + 0.14, 1, 1);

    // the squares themselves
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      let t = at(x, y);
      if (t === "D" || t === "S") t = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].includes("o") ? "o" : "f";
      if (t === "." || t === "?") continue;
      g.fillStyle = tileColour(t);
      g.fillRect(x, y, 1.02, 1.02);
      tileDetail(g, t, x, y);
    }

    // the grid, on the floor only
    if (sc.grid) {
      g.strokeStyle = "rgba(60, 50, 40, 0.2)";
      g.lineWidth = 1 / R;
      g.beginPath();
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (isOpen(at(x, y))) g.rect(x, y, 1, 1);
      g.stroke();
    }

    // thick ink walls wherever a room meets rock
    g.beginPath();
    for (let y = 0; y <= rows; y++) for (let x = 0; x < cols; x++) {
      if (wallEdge(x, y - 1, x, y)) { g.moveTo(x, y); g.lineTo(x + 1, y); }
    }
    for (let x = 0; x <= cols; x++) for (let y = 0; y < rows; y++) {
      if (wallEdge(x - 1, y, x, y)) { g.moveTo(x, y); g.lineTo(x, y + 1); }
    }
    g.strokeStyle = INKC;
    g.lineWidth = 0.16;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.stroke();
    tileCache = { key, canvas: cv };
    return cv;
  }
  function tileDetail(g, t, x, y) {
    const r = k => rnd(x, y, k);
    g.lineWidth = 0.03;
    g.lineCap = "round";
    if (t === "f") {                             // the odd flagstone or crack
      if (r(1) < 0.3) {
        g.strokeStyle = "rgba(60, 50, 40, 0.22)";
        const cx = x + 0.25 + r(2) * 0.5, cy = y + 0.25 + r(3) * 0.5, s = 0.1 + r(4) * 0.12;
        g.beginPath();
        g.moveTo(cx - s, cy - s * 0.6); g.lineTo(cx + s * 0.7, cy - s); g.lineTo(cx + s, cy + s * 0.5); g.lineTo(cx - s * 0.4, cy + s);
        g.closePath();
        g.stroke();
      }
    } else if (t === "o") {                      // floorboards
      g.strokeStyle = "rgba(90, 60, 30, 0.38)";
      g.beginPath();
      for (const yy of [0.33, 0.66]) { g.moveTo(x, y + yy); g.lineTo(x + 1, y + yy); }
      for (let k = 0; k < 3; k++) if (r(k + 20) < 0.4) { const sx = x + 0.1 + r(k) * 0.8, sy = y + k * 0.33; g.moveTo(sx, sy); g.lineTo(sx, sy + 0.33); }
      g.stroke();
    } else if (t === "g") {                      // tufts of grass
      g.strokeStyle = "rgba(85, 120, 50, 0.7)";
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const cx = x + 0.15 + r(k) * 0.7, cy = y + 0.2 + r(k + 5) * 0.65;
        g.moveTo(cx - 0.07, cy - 0.1); g.lineTo(cx, cy); g.lineTo(cx + 0.07, cy - 0.11);
      }
      g.stroke();
    } else if (t === "d") {                      // pebbles
      g.fillStyle = "rgba(120, 90, 50, 0.35)";
      for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x + 0.1 + r(k) * 0.8, y + 0.1 + r(k + 4) * 0.8, 0.03 + r(k + 8) * 0.03, 0, 7); g.fill(); }
    } else if (t === "s") {                      // little waves
      g.strokeStyle = "rgba(255, 255, 255, 0.7)";
      g.beginPath();
      for (let k = 0; k < 2; k++) {
        const cx = x + 0.2 + r(k) * 0.5, cy = y + 0.25 + k * 0.45;
        g.moveTo(cx, cy); g.quadraticCurveTo(cx + 0.08, cy - 0.08, cx + 0.16, cy); g.quadraticCurveTo(cx + 0.24, cy + 0.08, cx + 0.32, cy);
      }
      g.stroke();
    } else if (t === "l") {                      // dark crust floating on glowing rock
      g.fillStyle = "#ff8a1e";
      g.fillRect(x, y, 1.02, 1.02);
      const hot = g.createRadialGradient(x + r(40), y + r(41), 0, x + r(40), y + r(41), 0.6);
      hot.addColorStop(0, "rgba(255, 230, 110, 0.9)"); hot.addColorStop(1, "rgba(255, 230, 110, 0)");
      g.fillStyle = hot;
      g.fillRect(x, y, 1.02, 1.02);
      if (r(30) > 0.2) {                          // most squares have a cooling crust plate on them
        const cx = x + 0.5 + (r(31) - 0.5) * 0.3, cy = y + 0.5 + (r(32) - 0.5) * 0.3, size = 0.28 + r(33) * 0.16;
        g.beginPath();
        for (let k = 0; k < 7; k++) {
          const a = k / 7 * Math.PI * 2 + r(34), d = size * (0.7 + r(k + 50) * 0.5);
          g[k ? "lineTo" : "moveTo"](cx + Math.cos(a) * d, cy + Math.sin(a) * d);
        }
        g.closePath();
        g.fillStyle = "#4a1a0c";
        g.fill();
        g.strokeStyle = "#ff5a1a";
        g.lineWidth = 0.045;
        g.stroke();
      } else {                                    // or a bubble
        g.strokeStyle = "rgba(255, 245, 180, 0.9)";
        g.lineWidth = 0.035;
        g.beginPath(); g.arc(x + 0.3 + r(35) * 0.4, y + 0.3 + r(36) * 0.4, 0.08, 0, 7); g.stroke();
      }
    } else if (t === "p") {                      // a pit, darker in the middle
      g.fillStyle = "#16130f";
      g.fillRect(x + 0.12, y + 0.12, 0.76, 0.76);
    } else if (t === "w") {                      // stonework
      g.strokeStyle = "rgba(255, 255, 255, 0.12)";
      g.beginPath();
      g.moveTo(x, y + 0.5); g.lineTo(x + 1, y + 0.5);
      const o = (y % 2) * 0.5;
      g.moveTo(x + 0.25 + o * 0.5, y); g.lineTo(x + 0.25 + o * 0.5, y + 0.5);
      g.moveTo(x + 0.75 - o * 0.5, y + 0.5); g.lineTo(x + 0.75 - o * 0.5, y + 1);
      g.stroke();
    }
  }

  // props are drawn in ink too, a square each
  function paintHiddenWalls(sc, T, px) {     // DM only: hidden walls in purple, shown ones outlined
    ctx.save();
    ctx.lineWidth = px(1.5);
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      if (t !== "h" && t !== "H") continue;
      const x = i % sc.cols, y = Math.floor(i / sc.cols);
      if (t === "h") { ctx.fillStyle = "rgba(151, 117, 250, 0.45)"; ctx.fillRect(x, y, 1, 1); }
      ctx.strokeStyle = "#9775fa";
      ctx.setLineDash(t === "h" ? [px(4), px(3)] : []);
      ctx.strokeRect(x + 0.08, y + 0.08, 0.84, 0.84);
    }
    ctx.restore();
  }
  function paintBreakable(sc, px) {          // DM only: breakable walls and doors show their HP
    ctx.save();
    for (const [k, [hp, mhp]] of Object.entries(sc.hp || {})) {
      const [x, y] = k.split(",").map(Number), f = mhp ? hp / mhp : 0;
      ctx.fillStyle = "#000b";
      ctx.fillRect(x + 0.1, y + 0.78, 0.8, 0.14);
      ctx.fillStyle = f > 0.5 ? "#40c057" : f > 0.25 ? "#fab005" : "#fa5252";
      ctx.fillRect(x + 0.1, y + 0.78, 0.8 * f, 0.14);
      if (cam.z > 28) {
        ctx.font = `700 ${px(10)}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = "#000";
        ctx.lineWidth = px(3);
        ctx.strokeText(`${hp}/${mhp}`, x + 0.5, y + 0.76);
        ctx.fillText(`${hp}/${mhp}`, x + 0.5, y + 0.76);
      }
    }
    ctx.restore();
  }
  function paintHiddenProp(pr) {            // only the DM sees these: faint, in a dashed box
    const px = n => n / cam.z;
    paintProp(ctx, pr, 0.5);
    ctx.save();
    ctx.lineWidth = px(1.5);
    ctx.setLineDash([px(4), px(3)]);
    ctx.strokeStyle = "#da77f2";
    ctx.strokeRect(pr.x + 0.06, pr.y + 0.06, 0.88, 0.88);
    ctx.restore();
  }
  function paintProp(g, pr, alpha) {
    g.save();
    g.translate(pr.x + 0.5, pr.y + 0.5);
    g.rotate((pr.r || 0) * Math.PI / 2);
    if (alpha) g.globalAlpha = alpha;
    g.lineWidth = 0.045;
    g.strokeStyle = INKC;
    g.lineJoin = "round";
    g.lineCap = "round";
    const fs = fill => { g.fillStyle = fill; g.fill(); g.stroke(); };
    const box = (x, y, w, h, fill) => { g.beginPath(); g.rect(x, y, w, h); fs(fill); };
    const disc = (r, fill, x = 0, y = 0) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); fs(fill); };
    const ln = (...q) => { g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke(); };
    const poly = (q, fill) => { g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath(); fs(fill); };
    const glow = (r, c) => {
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, c); gr.addColorStop(1, "rgba(255, 170, 60, 0)");
      g.fillStyle = gr; g.fillRect(-r, -r, r * 2, r * 2);
    };
    switch (pr.k) {
      case "table": box(-0.42, -0.3, 0.84, 0.6, "#c8a272"); g.lineWidth = 0.02; ln(-0.42, 0, 0.42, 0); break;
      case "chair": box(-0.18, -0.12, 0.36, 0.32, "#c8a272"); box(-0.2, -0.24, 0.4, 0.1, "#9c7647"); break;
      case "barrel": disc(0.32, "#b9824a"); disc(0.2, "#c99560"); break;
      case "crate": box(-0.33, -0.33, 0.66, 0.66, "#c9a06a"); ln(-0.33, -0.33, 0.33, 0.33); ln(0.33, -0.33, -0.33, 0.33); break;
      case "chest": box(-0.34, -0.22, 0.68, 0.44, "#a8692f"); ln(-0.34, -0.06, 0.34, -0.06); disc(0.06, "#f2c94c", 0, 0.02); break;
      case "bed": box(-0.32, -0.45, 0.64, 0.9, "#f4f1ea"); box(-0.25, -0.4, 0.5, 0.18, "#ffffff"); box(-0.32, -0.12, 0.64, 0.57, "#7f9ccf"); break;
      case "shelf": box(-0.45, -0.17, 0.9, 0.34, "#9b6b3d"); ln(-0.15, -0.17, -0.15, 0.17); ln(0.15, -0.17, 0.15, 0.17); break;
      case "rug": box(-0.45, -0.45, 0.9, 0.9, "#b5523b"); g.strokeStyle = "#f0c36d"; g.lineWidth = 0.035; g.strokeRect(-0.34, -0.34, 0.68, 0.68); break;
      case "pillar": disc(0.38, "#d6d1c8"); disc(0.25, "#ece8e0"); break;
      case "statue": box(-0.36, -0.36, 0.72, 0.72, "#d6d1c8"); disc(0.13, "#f3f0ea", 0, -0.12); ln(0, 0.02, 0, 0.24); ln(-0.15, 0.1, 0.15, 0.1); break;
      case "altar": box(-0.42, -0.28, 0.84, 0.56, "#cfc7b8"); ln(0, -0.18, 0, 0.18); ln(-0.11, -0.07, 0.11, -0.07); break;
      case "stairs":
        box(-0.45, -0.45, 0.9, 0.9, "#ece8e0");
        g.lineWidth = 0.03;
        for (let i = 1; i < 6; i++) { const y = -0.45 + i * 0.15; ln(-0.45 + i * 0.04, y, 0.45 - i * 0.04, y); }
        break;
      case "torch": glow(0.75, "rgba(255, 170, 60, 0.5)"); disc(0.09, "#ffb347"); break;
      case "campfire":
        glow(0.9, "rgba(255, 150, 50, 0.45)");
        for (let k = 0; k < 7; k++) disc(0.075, "#9a948a", Math.cos(k * 0.9) * 0.3, Math.sin(k * 0.9) * 0.3);
        disc(0.17, "#ff8a3d"); g.lineWidth = 0; disc(0.08, "#ffd35a");
        break;
      case "well": disc(0.42, "#a59f94"); disc(0.27, "#3f6e8f"); break;
      case "tree":
        g.fillStyle = "rgba(30, 40, 20, 0.25)"; g.beginPath(); g.arc(0.08, 0.1, 0.5, 0, 7); g.fill();
        disc(0.5, "#6f9a4a");
        g.lineWidth = 0.025;
        for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(Math.cos(k * 1.3) * 0.22, Math.sin(k * 1.3) * 0.22, 0.12, 0, 7); g.fillStyle = "#86b25c"; g.fill(); g.stroke(); }
        break;
      case "bush": disc(0.3, "#7fa955"); g.lineWidth = 0.025; disc(0.14, "#98c46a", 0.05, -0.05); break;
      case "rock": poly([-0.32, -0.08, -0.1, -0.33, 0.24, -0.24, 0.35, 0.1, 0.06, 0.32, -0.28, 0.22], "#b9b3a8"); break;
      case "rubble":
        poly([-0.35, -0.2, -0.18, -0.32, -0.08, -0.15, -0.25, -0.05], "#b9b3a8");
        poly([0.05, 0.05, 0.25, -0.05, 0.33, 0.18, 0.12, 0.28], "#a9a398");
        poly([-0.2, 0.15, -0.05, 0.12, -0.08, 0.3], "#c4beb3");
        break;
      case "lever":                              // a lever in its slot
        box(-0.3, 0.06, 0.6, 0.22, "#8d8479");
        g.lineWidth = 0.07; ln(0, 0.14, 0.22, -0.3); g.lineWidth = 0.045;
        disc(0.09, "#e03131", 0.22, -0.3);
        break;
      case "plate":                              // a stone pressure plate, a little raised
        box(-0.36, -0.36, 0.72, 0.72, "#bdb5a8");
        g.strokeStyle = "rgba(28, 26, 24, 0.45)"; g.strokeRect(-0.26, -0.26, 0.52, 0.52); g.strokeStyle = INKC;
        break;
      case "trap":                               // only the DM ever gets these
        g.strokeStyle = "#e03131"; g.lineWidth = 0.05;
        g.setLineDash([0.09, 0.06]); g.strokeRect(-0.42, -0.42, 0.84, 0.84); g.setLineDash([]);
        g.fillStyle = "rgba(224, 49, 49, 0.15)"; g.fillRect(-0.42, -0.42, 0.84, 0.84);
        for (const [x, y] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) poly([x - 0.09, y + 0.08, x, y - 0.1, x + 0.09, y + 0.08], "#c9c4bb");
        break;
      case "web":
        g.strokeStyle = "rgba(70, 70, 70, 0.75)"; g.lineWidth = 0.02;
        for (let k = 0; k <= 4; k++) { const a = k * Math.PI / 8; ln(-0.5, -0.5, -0.5 + Math.cos(a) * 0.95, -0.5 + Math.sin(a) * 0.95); }
        for (const r of [0.3, 0.55, 0.8]) { g.beginPath(); g.arc(-0.5, -0.5, r, 0, Math.PI / 2); g.stroke(); }
        break;
    }
    g.restore();
  }
  const labelDrawn = new Map();               // label id -> the box it was drawn in, for clicking it
  function paintLabel(lb, px) {
    const size = Math.min(px(14), 0.62);       // steady on screen, but never bigger than about half a square
    if (size * cam.z < 6) { labelDrawn.delete(lb.id); return; }
    ctx.font = `700 ${size}px Georgia, "Times New Roman", serif`;
    const w = ctx.measureText(lb.text).width + size * 0.9, h = size * 1.55;
    const { x, y } = fit(lb.x, lb.y, w, h, px, true);
    labelDrawn.set(lb.id, [x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - w / 2, y - h / 2, w, h, size * 0.3) : ctx.rect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = lb.dm ? "rgba(243, 240, 255, 0.94)" : "rgba(250, 246, 236, 0.94)";
    ctx.fill();
    ctx.lineWidth = Math.max(px(1), size * 0.07);
    ctx.setLineDash(lb.dm ? [size * 0.3, size * 0.2] : []);
    ctx.strokeStyle = lb.dm ? "#7048e8" : "rgba(60, 50, 40, 0.55)";
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = lb.dm ? "#5f3dc4" : "#2b2116";
    ctx.fillText(lb.text, x, y + size * 0.05);
  }
  function paintTriggers(sc, px) {
    ctx.save();
    ctx.lineWidth = px(2);
    ctx.setLineDash([px(7), px(4)]);
    for (const tr of sc.trig || []) {
      const c = tr.used ? "#9ca3af" : TRIG;
      ctx.strokeStyle = c;
      if (tr.tok) {
        const t = sc.tokens.find(x => x.id === tr.tok);
        if (!t) continue;
        const pos = tokenPos(t), r = t.size / 2;
        ctx.beginPath(); ctx.arc(pos.x + r, pos.y + r, r + 0.18, 0, Math.PI * 2); ctx.stroke();
        tag(`⚡ ${tr.name}`, pos.x + r, pos.y - px(14), c, px);
      } else {
        ctx.fillStyle = tr.used ? "rgba(156,163,175,0.12)" : "rgba(245,159,0,0.14)";
        ctx.fillRect(tr.x, tr.y, tr.w, tr.h);
        ctx.strokeRect(tr.x, tr.y, tr.w, tr.h);
        tag(`⚡ ${tr.name}`, tr.x + tr.w / 2, tr.y + px(12), c, px);
      }
    }
    for (const tr of sc.trig || []) {               // what a lever (or such) works on, somewhere else
      if (!tr.tgt) continue;
      const g = tr.tgt, from = tr.tok ? (() => { const t = sc.tokens.find(x => x.id === tr.tok); return t ? { x: t.x + t.size / 2, y: t.y + t.size / 2 } : null; })()
        : { x: tr.x + tr.w / 2, y: tr.y + tr.h / 2 };
      ctx.strokeStyle = "#da77f2";
      ctx.strokeRect(g.x, g.y, g.w, g.h);
      if (from) { ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(g.x + g.w / 2, g.y + g.h / 2); ctx.stroke(); }
      tag(`${tr.do === "open" ? "opens" : "reveals"}: ${tr.name}`, g.x + g.w / 2, g.y + g.h + px(10), "#da77f2", px);
    }
    if (act && act.kind === "tgtbox") {
      const [x0, y0, x1, y1] = boxCells(act.a, act.b);
      ctx.strokeStyle = "#da77f2";
      ctx.fillStyle = "rgba(218,119,242,0.18)";
      ctx.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      ctx.strokeRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    }
    if (act && act.kind === "trig") {
      const [x0, y0, x1, y1] = boxCells(act.a, act.b);
      ctx.strokeStyle = TRIG;
      ctx.fillStyle = "rgba(245,159,0,0.2)";
      ctx.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      ctx.strokeRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    }
    ctx.restore();
  }
  function paintSpawn(sp, px, live) {          // the player spawn (DM only)
    ctx.save();
    ctx.fillStyle = "rgba(64, 192, 87, 0.14)";
    ctx.fillRect(sp.x, sp.y, sp.w, sp.h);
    ctx.strokeStyle = "#40c057";
    ctx.lineWidth = px(2);
    ctx.setLineDash([px(6), px(4)]);
    ctx.strokeRect(sp.x + 0.04, sp.y + 0.04, sp.w - 0.08, sp.h - 0.08);
    ctx.restore();
    tag(live ? `Spawn ${sp.w} × ${sp.h}` : "Player spawn", sp.x + sp.w / 2, sp.y - px(12), "#40c057", px);
  }
  function paintBuildPreview(sc, px) {
    if (act && act.kind === "spawnbox") {
      const [x0, y0, x1, y1] = boxCells(act.a, act.b);
      paintSpawn({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, px, true);
    }
    if (act && act.kind === "room") {
      const [x0, y0, x1, y1] = boxCells(act.a, act.b);
      ctx.fillStyle = act.code === "." ? "rgba(255, 107, 107, 0.18)" : "rgba(255, 255, 255, 0.35)";
      ctx.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      ctx.strokeStyle = act.code === "." ? "#ff6b6b" : INKC;
      ctx.lineWidth = px(2);
      ctx.setLineDash([px(6), px(4)]);
      ctx.strokeRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      ctx.setLineDash([]);
      tag(`${x1 - x0 + 1} × ${y1 - y0 + 1}`, (x0 + x1 + 1) / 2, y0 - px(14), "#fff", px);
      return;
    }
    if (!hover || act) return;
    const c = cellAt(hover);
    if (build.mode === "prop") return build.hidden ? paintHiddenProp({ k: build.prop, x: c.x, y: c.y, r: build.rot })
      : paintProp(ctx, { k: build.prop, x: c.x, y: c.y, r: build.rot }, 0.55);
    if (build.mode === "label") return;
    const n = build.mode === "brush" || build.mode === "erase" ? build.brush : 1, o = Math.floor(n / 2);
    ctx.strokeStyle = build.mode === "erase" ? "#ff6b6b" : "#7048e8";
    ctx.lineWidth = px(2);
    ctx.strokeRect(c.x - o, c.y - o, n, n);
  }

  function paintFog(sc, px) {
    const dm = isDm();
    ctx.fillStyle = dm ? "rgba(8, 10, 16, 0.55)" : "#07080b";
    ctx.beginPath();
    for (let y = 0; y < sc.rows; y++) {
      let run = -1;
      for (let x = 0; x <= sc.cols; x++) {
        const i = y * sc.cols + x;
        const v = x < sc.cols ? (fogLocal.has(i) ? fogLocal.get(i) : sc.seen[i]) : "1";
        if (v !== "1" && run < 0) run = x;
        if (v === "1" && run >= 0) { ctx.rect(run, y, x - run, 1); run = -1; }
      }
    }
    ctx.fill();
    if (dm) {
      ctx.strokeStyle = "rgba(167, 139, 250, 0.6)";
      ctx.lineWidth = px(2);
      ctx.strokeRect(0, 0, sc.cols, sc.rows);
    }
  }

  function paintLine(ln, px, live) {
    const p = ln.p;
    if (!p || p.length < 4) return;
    ctx.strokeStyle = ln.c;
    ctx.fillStyle = ln.c;
    ctx.lineWidth = px(ln.w);
    ctx.lineCap = ctx.lineJoin = "round";
    const a = { x: p[0], y: p[1] }, b = { x: p[p.length - 2], y: p[p.length - 1] };
    ctx.beginPath();
    let label = null;
    if (!ln.shape) {
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      ctx.stroke();
      return;
    }
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (ln.shape === "line") {
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      label = { at: b, n: len };
    } else if (ln.shape === "rect") {
      ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      label = { at: b, n: Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) };
    } else if (ln.shape === "circle") {
      ctx.arc(a.x, a.y, len, 0, Math.PI * 2);
      label = { at: b, n: len, r: true };
    } else if (ln.shape === "cone") {
      const ang = Math.atan2(b.y - a.y, b.x - a.x), half = Math.atan(0.5);
      const reach = len / Math.cos(half);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + Math.cos(ang - half) * reach, a.y + Math.sin(ang - half) * reach);
      ctx.lineTo(a.x + Math.cos(ang + half) * reach, a.y + Math.sin(ang + half) * reach);
      ctx.closePath();
      label = { at: b, n: len };
    }
    ctx.globalAlpha = 0.18;
    if (ln.shape !== "line") ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    if (label && (live || cam.z > 20)) {
      const n = Math.round(label.n * 2) / 2;
      tag(`${label.r ? "r " : ""}${Math.round(n * per())} ${unit()}`, label.at.x, label.at.y - px(14), ln.c, px);
    }
  }

  // Boxes already holding words (and tokens) this frame: [x0, y0, x1, y1] on the map.
  const taken = [];
  const hits = (b, pad) => taken.some(o => b[0] < o[2] + pad && b[2] > o[0] - pad && b[1] < o[3] + pad && b[3] > o[1] - pad);
  // Where a box w × h centred on x, y can go without covering other words: the spot itself, or a little below or above.
  const FIT_STEPS = [];                           // nearest first: straight down or up, then a bit to the side
  for (let j = -6; j <= 6; j++) for (const i of [0, -0.5, 0.5, -1, 1]) FIT_STEPS.push([i, j]);
  FIT_STEPS.sort((a, b) => Math.hypot(a[0] * 1.5, a[1]) - Math.hypot(b[0] * 1.5, b[1]) || b[1] - a[1]);
  function fit(x, y, w, h, px, wide) {
    const step = h + px(3);
    for (const [i, j] of FIT_STEPS) {
      if (i && !wide) continue;
      const cx = x + i * w, cy = y + j * step, b = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
      if (!hits(b, px(1))) { taken.push(b); return { x: cx, y: cy }; }
    }
    taken.push([x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
    return { x, y };
  }
  function tag(text, x, y, c, px, size = 12) {
    ctx.font = `600 ${px(size)}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + px(10), h = px(size + 6);
    ({ x, y } = fit(x, y, w, h, px));
    ctx.fillStyle = "rgba(10, 11, 15, 0.85)";
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x - w / 2, y - h / 2, w, h, px(4)) : ctx.rect(x - w / 2, y - h / 2, w, h);
    ctx.fill();
    ctx.fillStyle = c || "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + px(0.5));
  }

  function paintRuler(p, c, px, n, who, speed) {
    ctx.strokeStyle = c;
    ctx.lineWidth = px(3);
    ctx.setLineDash([px(8), px(5)]);
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
    ctx.setLineDash([]);
    let total = n;
    if (total == null) {
      total = 0;
      for (let i = 2; i < p.length; i += 2) total += squares({ x: Math.floor(p[i - 2]), y: Math.floor(p[i - 1]) }, { x: Math.floor(p[i]), y: Math.floor(p[i + 1]) });
    }
    const e = { x: p[p.length - 2], y: p[p.length - 1] };
    ctx.beginPath();
    ctx.arc(e.x, e.y, px(5), 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
    const over = speed && total * per() > speed;
    tag((who ? who + ": " : "") + distText(total) + (speed ? ` / ${speed} ${unit()}` : ""), e.x, e.y - px(20), over ? "#ff6b6b" : c, px, 13);
  }

  const COND_COLOUR = { dead: "#111", unconscious: "#6b7280", prone: "#b45309", poisoned: "#2f9e44", concentrating: "#3e63dd",
    blessed: "#d6a100", hasted: "#12a594", invisible: "#a78bfa", stunned: "#d6409f", restrained: "#f76b15" };
  // Token icons (game-icons.net, CC BY 3.0): the one picked, or one whose word is in the token's name.
  const ICON_KEYS = Object.keys(window.ICON_WORDS || {}).sort((a, b) => b.length - a.length);
  const iconCache = new Map();
  function iconName(t) {
    const I = window.GAME_ICONS || {};
    if (t.icon === "none") return null;
    if (t.icon && I[t.icon]) return t.icon;
    const n = " " + String(t.name || "").toLowerCase().replace(/[^a-z ]+/g, " ") + " ";
    const k = ICON_KEYS.find(w => n.includes(" " + w + " ") || n.includes(" " + w + "s "));
    return k ? window.ICON_WORDS[k] : null;
  }
  function iconPath(t) {
    const n = iconName(t);
    if (!n) return null;
    if (!iconCache.has(n)) iconCache.set(n, new Path2D(window.GAME_ICONS[n]));
    return iconCache.get(n);
  }
  function paintToken(t, px, isTurn) {
    const pos = tokenPos(t), r = t.size / 2, cx = pos.x + r, cy = pos.y + r;
    const rad = Math.max(r * 0.9, r - px(2));
    const img = picture(t.img);
    const sc = scene();
    const fogged = isDm() && sc.fog && !t.owner && !t.char && covered(sc, pos, t.size);
    ctx.globalAlpha = t.hidden ? 0.45 : 1;
    if (isTurn) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad + px(7), 0, Math.PI * 2);
      ctx.strokeStyle = "#c89b3c";
      ctx.lineWidth = px(4);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = t.c;
    ctx.fill();
    if (img) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(img, cx - rad, cy - rad, rad * 2, rad * 2);
      ctx.restore();
    } else if (iconPath(t)) {                      // a game-icons.net icon that fits its name (or the one picked)
      ctx.save();
      ctx.clip();
      const k = rad * 1.5 / 512;
      ctx.translate(cx - 256 * k, cy - 256 * k);
      ctx.scale(k, k);
      ctx.fillStyle = t.c === "#f4f1ea" ? "#15171d" : "#fff";
      ctx.fill(iconPath(t));
      ctx.restore();
    } else if (cam.z * t.size > 22) {
      ctx.fillStyle = t.c === "#f4f1ea" ? "#15171d" : "#fff";
      ctx.font = `700 ${rad * 0.95}px Rajdhani, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initials(t.name), cx, cy + rad * 0.05);
    }
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.strokeStyle = t.conds.includes("dead") ? "#111" : t.c;
    ctx.lineWidth = px(3);
    if (fogged || t.hidden) ctx.setLineDash([px(5), px(4)]);
    if (fogged) ctx.strokeStyle = "#a78bfa";
    ctx.stroke();
    ctx.setLineDash([]);
    if (t.conds.includes("dead") || (t.hp != null && t.hp <= 0 && t.mhp) || t.look === "down") {
      ctx.strokeStyle = "rgba(0,0,0,.75)";
      ctx.lineWidth = px(5);
      ctx.beginPath();
      ctx.moveTo(cx - rad * 0.6, cy - rad * 0.6); ctx.lineTo(cx + rad * 0.6, cy + rad * 0.6);
      ctx.moveTo(cx + rad * 0.6, cy - rad * 0.6); ctx.lineTo(cx - rad * 0.6, cy + rad * 0.6);
      ctx.stroke();
    }
    if (picked.has(t.id)) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad + px(4), 0, Math.PI * 2);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = px(2);
      ctx.setLineDash([px(5), px(3)]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // condition dots round the top
    t.conds.filter(c => c !== "dead").slice(0, 6).forEach((c, i) => {
      const a = -Math.PI / 2 + (i - 1) * 0.55;
      const dx = cx + Math.cos(a) * rad, dy = cy + Math.sin(a) * rad, cr = Math.max(px(5), rad * 0.18);
      ctx.beginPath();
      ctx.arc(dx, dy, cr, 0, Math.PI * 2);
      ctx.fillStyle = COND_COLOUR[c] || "#8e4ec6";
      ctx.fill();
      ctx.lineWidth = px(1.5);
      ctx.strokeStyle = "#000";
      ctx.stroke();
      if (cr * cam.z > 6) {
        ctx.fillStyle = "#fff";
        ctx.font = `700 ${cr * 1.2}px system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(c[0].toUpperCase(), dx, dy + cr * 0.05);
      }
    });
    // HP bar
    if (t.hp != null && t.mhp) {
      const w = t.size * 0.86, h = Math.max(px(5), 0.09), x = cx - w / 2, y = pos.y + t.size - h * 0.6;
      ctx.fillStyle = "#3b1720";
      ctx.fillRect(x, y, w, h);
      const f = Math.max(0, Math.min(1, t.hp / t.mhp));
      ctx.fillStyle = f > 0.5 ? "#2f9e44" : f > 0.25 ? "#f59e0b" : "#e5484d";
      ctx.fillRect(x, y, w * f, h);
    }
    ctx.globalAlpha = 1;
    if (cam.z * Math.max(1, t.size) >= 30) {
      const look = t.look && t.look !== "fine" ? ` · ${t.look}` : "";
      nameTag(t.name + look, cx, cy, r, px, t.look === "bloodied" ? "#ff8787" : "#fff");
    }
  }
  // A token's name, kept next to its own token (Dec 29). It used to slide up to six rows down or up to dodge other
  // words, and in a crowded room it ended up under the next token, reading as that one's name. Now it tries under,
  // over, right and left of its token, then a row further, and if it still had to move it gets a thin line home.
  function nameTag(text, cx, cy, r, px, c) {
    const size = 12;
    ctx.font = `600 ${px(size)}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + px(10), h = px(size + 6), gap = px(10);
    const spots = [
      [cx, cy + r + gap], [cx, cy - r - gap], [cx + r + w / 2 + px(4), cy], [cx - r - w / 2 - px(4), cy],
      [cx, cy + r + gap + h + px(3)], [cx, cy - r - gap - h - px(3)],
    ];
    let at = null;
    for (const [x, y] of spots) {
      const b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      if (!hits(b, px(1))) { taken.push(b); at = { x, y }; break; }
    }
    if (!at) { at = fit(cx, cy + r + gap, w, h, px); }   // nowhere free next to it: the old search, as far as it must go
    if (Math.abs(at.y - (cy + r + gap)) > 1e-6 && Math.abs(at.y - (cy - r - gap)) > 1e-6 && Math.abs(at.y - cy) > 1e-6) {
      ctx.strokeStyle = "rgba(10, 11, 15, 0.7)";        // a thin leader line back to its token
      ctx.lineWidth = px(1.5);
      ctx.beginPath();
      ctx.moveTo(cx, cy + (at.y > cy ? r : -r));
      ctx.lineTo(at.x, at.y + (at.y > cy ? -h / 2 : h / 2));
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(10, 11, 15, 0.85)";
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(at.x - w / 2, at.y - h / 2, w, h, px(4)) : ctx.rect(at.x - w / 2, at.y - h / 2, w, h);
    ctx.fill();
    ctx.fillStyle = c || "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, at.x, at.y + px(0.5));
  }
  const initials = n => (String(n).trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "?").toUpperCase();
  function covered(sc, pos, size) {
    const n = Math.max(1, Math.floor(size)), x0 = Math.floor(pos.x + 0.001), y0 = Math.floor(pos.y + 0.001);
    for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) {
      if (x >= 0 && y >= 0 && x < sc.cols && y < sc.rows && sc.seen[y * sc.cols + x] === "1") return false;
    }
    return true;
  }

  // ---- Pointer: tokens, panning, tools ----------------------------------------------------------
  const pointers = new Map();
  let pinch = null, hover = null;
  const cellAt = p => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
  function tokenAt(p) {
    const sc = scene();
    if (!sc) return null;
    for (let i = sc.tokens.length - 1; i >= 0; i--) {
      const t = sc.tokens[i], pos = tokenPos(t), r = t.size / 2;
      if (Math.hypot(p.x - pos.x - r, p.y - pos.y - r) <= Math.max(r, 0.3)) return t;
    }
    return null;
  }
  function snap(t, x, y) {
    const step = t.size < 1 ? 0.5 : 1;
    return { x: Math.round(x / step) * step, y: Math.round(y / step) * step };
  }
  const sendDrags = throttle(list => { for (const m of list) live({ k: "drag", sc: viewSc, id: m.id, x: +m.x.toFixed(2), y: +m.y.toFixed(2) }); }, 60);
  const vertex = p => ({ x: Math.round(p.x), y: Math.round(p.y) });
  function segDist(p, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
    const k = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / l2));
    return Math.hypot(p.x - x1 - k * dx, p.y - y1 - k * dy);
  }
  function wallAt(p, doorsOnly, near = 0.3) {
    const sc = scene();
    let best = null, bd = near;
    for (const w of sc.walls || []) {
      if ((doorsOnly && !w.door) || (w.auto && !w.door)) continue;
      const d = segDist(p, ...w.p);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }
  const inScene = (sc, x, y) => x >= 0 && y >= 0 && x < sc.cols && y < sc.rows;
  // ---- Undo and redo (Ctrl+Z, Ctrl+Y) for the map maker -------------------------------------------
  // Each step knows how to undo and redo itself. Props and labels get new ids from the server, so
  // undoing an added one looks it up again by where it is.
  const undoStack = [], redoStack = [];
  function remember(step) {
    setTimeout(() => { if (tool === "build") renderToolOpts(); });
    step.sc = viewSc;
    undoStack.push(step);
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }
  function undoRedo(redo) {
    const from = redo ? redoStack : undoStack, to = redo ? undoStack : redoStack;
    let step = from.pop();
    while (step && !S.scenes.some(x => x.id === step.sc)) step = from.pop();     // its scene was deleted
    if (!step) return note(redo ? "Nothing to redo." : "Nothing to undo.");
    if (viewSc !== step.sc) { viewSc = step.sc; renderAll(); fitView(); }
    (redo ? step.redo : step.undo)();
    to.push(step);
    if (tool === "build") renderToolOpts();
    note((redo ? "Redone: " : "Undone: ") + step.what);
  }
  const propSnap = pr => ({ k: pr.k, x: pr.x, y: pr.y, r: pr.r || 0, hidden: !!pr.hidden });
  function addProp(pr) { action("prop_add", { sc: viewSc, ...propSnap(pr) }); }
  function delPropAt(pr) { const q = (scene().props || []).find(x => x.x === pr.x && x.y === pr.y && x.k === pr.k && !!x.hidden === !!pr.hidden); if (q) action("prop_del", { sc: viewSc, id: q.id }); }
  function addLabel(lb) { action("label_add", { sc: viewSc, x: lb.x, y: lb.y, text: lb.text, dm: lb.dm }); }
  function delLabelAt(lb) { const q = (scene().labels || []).find(x => x.x === lb.x && x.y === lb.y && x.text === lb.text); if (q) action("label_del", { sc: viewSc, id: q.id }); }
  function setMap(sc, payload, what) {
    const before = {
      sc: sc.id, tiles: (sc.tiles || "").length === sc.cols * sc.rows ? sc.tiles : ".".repeat(sc.cols * sc.rows), wl: sc.wl,
      props: (sc.props || []).map(propSnap), labels: true, cols: sc.cols, rows: sc.rows,
      locked: (sc.walls || []).filter(w => w.door && w.locked && w.tile).map(w => w.tile),
    };
    const oldLabels = (sc.labels || []).map(lb => ({ x: lb.x, y: lb.y, text: lb.text, dm: lb.dm }));
    remember({
      what,
      undo: () => { action("map_set", { ...before, sc: viewSc }); oldLabels.forEach(addLabel); },
      redo: () => action("map_set", { ...payload, sc: viewSc }),
    });
    action("map_set", payload);
  }

  // The generators (gen/*.js): they make scenes in the page and the server adds them in one go ("gen_add").
  function openGenerator() {
    const ctx = {
      get S() { return S; }, scene: scene(), note, isDm: isDm(),
      send: data => new Promise(done => {
        if (!socket) return done({ error: "Not connected." });
        socket.timeout(30000).emit("action", { type: "gen_add", ...data }, (err, res) => done(err ? { error: "The server didn't answer. Try again." } : res || {}));
      }),
      go: (before, tries = 0) => {                // show the first new scene (its state can arrive just after the reply)
        const sc = S && S.scenes.find(x => !before.has(x.id));
        if (sc) { viewSc = sc.id; renderAll(); fitView(); }
        else if (tries < 30) setTimeout(() => ctx.go(before, tries + 1), 100);
      },
    };
    window.ACEGen.open(ctx);
  }

  function sendTiles(edits, record = true) {
    const sc = scene();
    if (!sc || !edits.length) return;
    if (record) {
      const T = tilesOf(sc), W = wallsOf(sc), prev = [], now = [];
      for (const [x, y, t, w = 1] of edits) {
        const i = y * sc.cols + x, old = T[i], oldW = +W[i];
        if (old !== t || oldW !== +w) { prev.push([x, y, old, oldW]); now.push([x, y, t, +w]); }
      }
      if (!now.length) return;
      edits = now;
      remember({ what: "drawing", undo: () => sendTiles(prev, false), redo: () => sendTiles(now, false) });
    }
    if (tilesLocalSc !== sc.id) { tilesLocal.clear(); tilesLocalSc = sc.id; }
    for (const [x, y, t, w = 1] of edits) tilesLocal.set(y * sc.cols + x, t + (w ? "1" : "0"));
    action("tiles", { sc: sc.id, edits });
    redraw();
  }
  function paintTileAt(p) {
    const sc = scene(), c = cellAt(p), o = Math.floor(build.brush / 2);
    for (let y = c.y - o; y < c.y - o + build.brush; y++) for (let x = c.x - o; x < c.x - o + build.brush; x++) {
      if (inScene(sc, x, y)) act.cells.set(y * sc.cols + x, act.code + act.w);
    }
    redraw();
  }
  const propsAt = c => (scene().props || []).filter(pr => pr.x === c.x && pr.y === c.y).sort((a, b) => !!a.hidden - !!b.hidden);
  const propAt = c => propsAt(c)[0];
  function labelAt(p) {
    for (const lb of scene().labels || []) {      // where it was drawn (it may have moved out of the way)
      const b = labelDrawn.get(lb.id);
      if (b && p.x >= b[0] && p.x <= b[2] && p.y >= b[1] && p.y <= b[3]) return lb;
    }
    let best = null, bd = 0.8;
    for (const lb of scene().labels || []) {
      const d = Math.hypot((lb.x - p.x) / Math.max(1, lb.text.length * 0.16), lb.y - p.y);
      if (d < bd) { bd = d; best = lb; }
    }
    return best;
  }
  function doorFloor(sc, T, c) {
    const near = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) => inScene(sc, c.x + dx, c.y + dy) ? T[(c.y + dy) * sc.cols + c.x + dx] : ".");
    return near.includes("o") ? "o" : "f";
  }
  // Alt+middle-click: pick what's there to draw more of it (a floor, a prop, a door), or copy a token
  function pickAt(p) {
    const tok = tokenAt(p);
    if (tok) return openTokenForm({ copy: tok });
    if (mode === "play") return note("Picking floors and props is for Map making.");
    const sc = scene(), c = cellAt(p);
    if (!inScene(sc, c.x, c.y)) return;
    const pr = propAt(c);
    let what;
    if (pr) {
      build.mode = "prop"; build.prop = pr.k; build.rot = pr.r || 0;
      what = (PROP_INFO.find(x => x[0] === pr.k) || [0, pr.k])[1];
    } else {
      const t = tilesOf(sc)[c.y * sc.cols + c.x];
      if (t === "D" || t === "S") { build.mode = "door"; build.secret = t === "S"; what = t === "S" ? "Secret door" : "Door"; }
      else if (t === "." || t === "?") { build.mode = "erase"; what = "Erase"; }
      else {
        build.tile = t;
        build.walls = wallsOf(sc)[c.y * sc.cols + c.x] === "1";
        if (build.mode !== "room" && build.mode !== "brush") build.mode = "brush";
        what = (TILE_INFO.find(x => x[0] === t) || [0, t])[1];
      }
    }
    if (tool !== "build") setTool("build"); else renderToolOpts();
    redraw();
    note(`Picked: ${what}`);
  }
  async function buildDown(e, p) {
    const sc = scene(), c = cellAt(p), rub = e.button === 2;
    const w = rub || build.mode === "erase" || build.walls ? "1" : "0";
    if (build.mode === "spawn") {
      if (rub) action("spawn_set", { sc: sc.id, clear: true });
      else act = { kind: "spawnbox", a: p, b: p };
      return;
    }
    if (build.mode === "room") { act = { kind: "room", a: p, b: p, code: rub ? "." : build.tile, w }; redraw(); return; }
    if (build.mode === "brush" || build.mode === "erase") {
      act = { kind: "paint", code: rub || build.mode === "erase" ? "." : build.tile, w, cells: new Map() };
      paintTileAt(p);
      return;
    }
    if (!inScene(sc, c.x, c.y)) return;
    if (build.mode === "door") {
      const T = tilesOf(sc), t = T[c.y * sc.cols + c.x];
      if (rub) { if (t === "D" || t === "S") sendTiles([[c.x, c.y, doorFloor(sc, T, c)]]); return; }
      if (t === "S" && !build.secret) { sendTiles([[c.x, c.y, "D"]]); note("Revealed: players can see that door now."); }
      else if (t === "D" && build.secret) sendTiles([[c.x, c.y, "S"]]);
      else if (t === "D" || t === "S") sendTiles([[c.x, c.y, doorFloor(sc, T, c)]]);
      else sendTiles([[c.x, c.y, build.secret ? "S" : "D"]]);
      return;
    }
    if (build.mode === "link") {
      const pr = propAt(c);
      if (pr) openLinkForm(pr);
      else note("Click stairs (or any prop) to choose where it leads.");
      return;
    }
    if (build.mode === "prop" && build.hidden && !rub) {      // hidden: goes under whatever is there
      const pr = propsAt(c).find(x => x.hidden);
      if (pr) {
        const was = propSnap(pr);
        remember({ what: "taking a hidden prop away", undo: () => addProp(was), redo: () => delPropAt(was) });
        action("prop_del", { sc: sc.id, id: pr.id });
      } else {
        const now = { k: build.prop, x: c.x, y: c.y, r: build.rot, hidden: true };
        remember({ what: "hiding a prop", undo: () => delPropAt(now), redo: () => addProp(now) });
        addProp(now);
        if (propAt(c)) note("Hidden under it. When it's revealed, what's on top gets pushed aside.");
      }
      return;
    }
    if (build.mode === "prop") {
      const pr = propAt(c);
      if (pr) {
        const was = propSnap(pr);
        remember({ what: "taking a prop away", undo: () => addProp(was), redo: () => delPropAt(was) });
        action("prop_del", { sc: sc.id, id: pr.id });
      } else if (!rub) {
        const now = { k: build.prop, x: c.x, y: c.y, r: build.rot };
        remember({ what: "adding a prop", undo: () => delPropAt(now), redo: () => addProp(now) });
        addProp(now);
      }
      return;
    }
    if (build.mode === "label") {
      const lb = labelAt(p);
      if (lb) {
        const was = { x: lb.x, y: lb.y, text: lb.text, dm: lb.dm };
        const t = rub ? "" : await askText("Change the label", lb.text, { label: "Leave it empty to take the label away.", max: 40, ok: "Save" });
        if (t === null) return;
        if (!t.trim()) {
          remember({ what: "taking a label away", undo: () => addLabel(was), redo: () => delLabelAt(was) });
          action("label_del", { sc: sc.id, id: lb.id });
        } else {
          const id = lb.id, text = t.trim();
          remember({ what: "changing a label", undo: () => action("label_edit", { sc: viewSc, id, text: was.text }), redo: () => action("label_edit", { sc: viewSc, id, text }) });
          action("label_edit", { sc: sc.id, id, text });
        }
        return;
      }
      if (rub) return;
      const t = await askText(build.dmLabel ? "A label only you can see" : "A label everyone can see", "", { max: 40, ok: "Add" });
      if (t && t.trim()) {
        const now = { x: +p.x.toFixed(2), y: +p.y.toFixed(2), text: t.trim().replace(/\s+/g, " ").slice(0, 40), dm: build.dmLabel };
        remember({ what: "adding a label", undo: () => delLabelAt(now), redo: () => addLabel(now) });
        addLabel(now);
      }
    }
  }
  function buildUp(a) {
    const sc = scene();
    if (a.kind === "paint") sendTiles([...a.cells].map(([i, v]) => [i % sc.cols, Math.floor(i / sc.cols), v[0], +v[1]]));
    else if (a.kind === "room") {
      const [x0, y0, x1, y1] = boxCells(a.a, a.b), edits = [];
      for (let y = Math.max(0, y0); y <= Math.min(sc.rows - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(sc.cols - 1, x1); x++) edits.push([x, y, a.code, +a.w]);
      sendTiles(edits);
    }
  }

  // ---- Random maps: a dungeon, a forest or a house ----------------------------------------------
  // o holds the sliders, each 0 (none) to 3 (lots).
  function makeMap(kind, cols, rows, o = build.gen) {
    const T = Array(cols * rows).fill(kind === "dungeon" ? "." : "g"), props = [], taken = new Set(), locked = [];
    const R = Math.random, ri = (a, b) => a + Math.floor(R() * (b - a + 1));
    const lv = (k, a) => a[Math.max(0, Math.min(3, o[k] | 0))];
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = ri(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const lockSome = (doors, chance) => { for (const [x, y] of doors) if (R() < chance) locked.push(`${x},${y}`); };
    const spread = (k, n, cells, r = () => 0) => {          // n of a prop on random free squares from cells
      for (const [x, y] of shuffle(cells.slice())) { if (n <= 0) break; if (put(k, x, y, r())) n--; }
    };
    const ok = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
    const get = (x, y) => (ok(x, y) ? T[y * cols + x] : ".");
    const set = (x, y, t) => { if (ok(x, y)) T[y * cols + x] = t; };
    const put = (k, x, y, r = 0) => {
      if (!ok(x, y) || taken.has(y * cols + x)) return false;
      taken.add(y * cols + x);
      props.push({ k, x, y, r });
      return true;
    };
    const near = (x, y, f) => [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => f(get(x + dx, y + dy)));
    const overlaps = (list, x, y, w, h, gap) => list.some(r => x < r.x + r.w + gap && x + w + gap > r.x && y < r.y + r.h + gap && y + h + gap > r.y);

    if (kind === "forest") {
      // a winding dirt path, a pond, a clearing with a campfire, then trees everywhere else
      let y = ri(Math.floor(rows / 3), Math.floor(rows * 2 / 3));
      for (let x = 0; x < cols; x++) {
        set(x, y, "d"); set(x, y + 1, "d");
        if (R() < 0.35) y = Math.max(1, Math.min(rows - 3, y + (R() < 0.5 ? -1 : 1)));
        set(x, y, "d"); set(x, y + 1, "d");
      }
      const ponds = lv("water", [0, 1, 1, 2]), big = lv("water", [0, 0.7, 1, 1.3]);
      for (let k = 0; k < ponds; k++) {
        const pw = Math.min(cols - 4, Math.round(ri(4, 7) * big)), ph = Math.min(rows - 4, Math.round(ri(3, 5) * big));
        const pond = { x: ri(2, Math.max(2, cols - pw - 2)), y: (k ? R() < 0.5 : R() >= 0.5) ? ri(1, 3) : Math.max(1, rows - ph - 2), w: pw, h: ph };
        const pcx = pond.x + pond.w / 2, pcy = pond.y + pond.h / 2;
        for (let yy = pond.y; yy < pond.y + pond.h; yy++) for (let xx = pond.x; xx < pond.x + pond.w; xx++) {
          const d = ((xx + 0.5 - pcx) / (pond.w / 2)) ** 2 + ((yy + 0.5 - pcy) / (pond.h / 2)) ** 2;
          if (d < 1 - R() * 0.25 && get(xx, yy) === "g") set(xx, yy, "s");
        }
      }
      const cx = ri(Math.floor(cols / 3), Math.floor(cols * 2 / 3)), cy = ri(3, rows - 4);
      const clear = (x, y) => Math.hypot(x - cx, y - cy) < 3.2;
      put("campfire", cx, cy);
      for (let yy = 0; yy < rows; yy++) for (let xx = 0; xx < cols; xx++) {
        if (get(xx, yy) !== "g" || clear(xx, yy) || near(xx, yy, t => t === "d")) continue;
        const r = R(), tr = lv("trees", [0.06, 0.12, 0.2, 0.32]), rk = lv("clutter", [0, 0.015, 0.03, 0.06]);
        if (r < tr) put("tree", xx, yy, ri(0, 3));
        else if (r < tr * 1.3) put("bush", xx, yy);
        else if (r < tr * 1.3 + rk) put("rock", xx, yy, ri(0, 3));
      }
      for (let k = 0; k < lv("clutter", [0, 2, 3, 5]); k++) put("rock", cx + ri(-2, 2), cy + (R() < 0.5 ? -2 : 2), ri(0, 3));
      // snares and pits on the path, and something worth finding off it
      const path = [], wild = [];
      for (let yy = 0; yy < rows; yy++) for (let xx = 0; xx < cols; xx++) {
        if (get(xx, yy) === "d") path.push([xx, yy]);
        else if (get(xx, yy) === "g" && !clear(xx, yy) && !near(xx, yy, t => t === "d")) wild.push([xx, yy]);
      }
      spread("trap", lv("traps", [0, 2, 4, 8]), path);
      spread("chest", lv("treasure", [0, 1, 2, 4]), wild);
      return { tiles: T.join(""), wl: T.map(t => (t === "g" || t === "d" || t === "s" ? "0" : "1")).join(""), props, locked };
    }

    if (kind === "house") {
      // a stone-walled house with wooden floors, split into rooms, in a garden with a path to the door
      const w = Math.min(cols - 4, ri(12, 18)), h = Math.min(rows - 5, ri(9, 13));
      const hx = Math.floor((cols - w) / 2), hy = Math.max(1, Math.floor((rows - h) / 2) - 1);
      for (let y = hy; y < hy + h; y++) for (let x = hx; x < hx + w; x++) {
        set(x, y, x === hx || y === hy || x === hx + w - 1 || y === hy + h - 1 ? "w" : "o");
      }
      // split the inside into rooms with walls one square thick, each with a door
      const inner = [];
      const rooms = [], split = (x, y, rw, rh, depth) => {
        const across = rw >= rh;
        if (depth > 2 || (across ? rw : rh) < 7) { rooms.push({ x, y, w: rw, h: rh }); return; }
        const at = (across ? x : y) + ri(3, (across ? rw : rh) - 4);
        if (across) {
          for (let yy = y; yy < y + rh; yy++) set(at, yy, "w");
          const dy = ri(y + 1, y + rh - 2); set(at, dy, "D"); inner.push([at, dy]);
          split(x, y, at - x, rh, depth + 1); split(at + 1, y, x + rw - at - 1, rh, depth + 1);
        } else {
          for (let xx = x; xx < x + rw; xx++) set(xx, at, "w");
          const dx = ri(x + 1, x + rw - 2); set(dx, at, "D"); inner.push([dx, at]);
          split(x, y, rw, at - y, depth + 1); split(x, at + 1, rw, y + rh - at - 1, depth + 1);
        }
      };
      split(hx + 1, hy + 1, w - 2, h - 2, 0);
      const fx = ri(hx + 2, hx + w - 3), fy = hy + h - 1;               // the front door and the garden path
      set(fx, fy, "D");
      for (let y = fy + 1; y < rows; y++) set(fx, y, "d");
      lockSome([[fx, fy]], lv("locked", [0, 0.25, 0.5, 1]));
      const sec = lv("secret", [0, 0.15, 0.3, 0.6]);
      for (const [x, y] of inner) if (R() < sec) set(x, y, "S");
      lockSome(inner.filter(([x, y]) => get(x, y) === "D"), lv("locked", [0, 0.2, 0.4, 0.8]));
      // furniture by room: the first is the hall, the biggest the main room
      rooms.sort((a, b) => b.w * b.h - a.w * a.h);
      const free = (x, y) => get(x, y) === "o" && !taken.has(y * cols + x) && !near(x, y, t => t === "D");
      const kinds = ["main", "bed", "kitchen", "store", "bed", "study"];
      rooms.forEach((r, i) => {
        const k = kinds[i % kinds.length], X = r.x, Y = r.y, mx = X + Math.floor(r.w / 2), my = Y + Math.floor(r.h / 2);
        const keep = lv("clutter", [0.25, 0.6, 1, 1]);
        const try_ = (p, x, y, rot) => (p === "bed" || R() < keep) && free(x, y) && put(p, x, y, rot);
        if (k === "main") {
          if (r.w >= 4 && r.h >= 4) { try_("rug", mx, my); try_("rug", mx - 1, my); try_("rug", mx, my - 1); try_("rug", mx - 1, my - 1); }
          try_("shelf", X + 1, Y, 0); try_("campfire", X + r.w - 1, Y);
          try_("chair", mx + 1, my + 1, 2);
        } else if (k === "bed") {
          try_("bed", X, Y); if (r.w > 2) try_("bed", X + 2, Y); try_("chest", X, Y + r.h - 1);
        } else if (k === "kitchen") {
          try_("table", mx, my); try_("chair", mx - 1, my, 3); try_("chair", mx + 1, my, 1); try_("chair", mx, my + 1, 2);
          try_("barrel", X, Y); try_("barrel", X + 1, Y); try_("shelf", X + r.w - 1, Y, 1);
        } else if (k === "store") {
          try_("crate", X, Y); try_("crate", X + 1, Y); try_("barrel", X, Y + 1); try_("barrel", X + r.w - 1, Y + r.h - 1); try_("web", X, Y);
        } else {
          try_("table", mx, my); try_("chair", mx, my + 1, 2); try_("shelf", X, Y, 0); try_("shelf", X + 1, Y, 0);
        }
      });
      const floor = [];
      for (let y = hy; y < hy + h; y++) for (let x = hx; x < hx + w; x++) if (free(x, y)) floor.push([x, y]);
      if (o.clutter >= 3) spread("crate", 3, floor);
      spread("chest", lv("treasure", [0, 1, 2, 4]), floor);
      // traps just inside doors and in the rooms
      const byDoor = [];
      for (let y = hy; y < hy + h; y++) for (let x = hx; x < hx + w; x++) {
        if (get(x, y) === "o" && !taken.has(y * cols + x) && near(x, y, t => t === "D" || t === "S")) byDoor.push([x, y]);
      }
      const nTraps = lv("traps", [0, 1, 2, 4]);
      spread("trap", Math.ceil(nTraps / 2), byDoor);
      spread("trap", Math.floor(nTraps / 2), floor);
      // the garden
      const tr = lv("trees", [0.03, 0.06, 0.09, 0.15]);
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        if (get(x, y) !== "g" || near(x, y, t => t === "w" || t === "d" || t === "D") || Math.abs(x - fx) < 2) continue;
        const r = R();
        if (r < tr) put("tree", x, y, ri(0, 3));
        else if (r < tr * 1.55) put("bush", x, y);
      }
      put("well", Math.max(0, hx - 3), Math.min(rows - 2, hy + h + 1));
      if (o.water >= 3) {                                // a garden pond
        const px = hx + w + 2 < cols - 2 ? hx + w + 1 : 1, py = ri(1, Math.max(1, rows - 4));
        for (let y = py; y < py + 3; y++) for (let x = px; x < px + 3; x++) if (get(x, y) === "g" && !taken.has(y * cols + x)) set(x, y, "s");
      }
      return { tiles: T.join(""), wl: T.map(t => (t === "g" || t === "d" || t === "s" ? "0" : "1")).join(""), props, locked };
    }

    // a dungeon: rooms, then corridors joining each to the nearest one already joined, then doors
    const rooms = [], want = Math.max(2, Math.min(18, Math.round(cols * rows / 110 * lv("rooms", [0.5, 0.75, 1, 1.35]))));
    for (let tries = 0; tries < 500 && rooms.length < want; tries++) {
      const w = ri(3, Math.min(9, cols - 4)), h = ri(3, Math.min(7, rows - 4));
      const x = ri(1, cols - w - 1), y = ri(1, rows - h - 1);
      if (overlaps(rooms, x, y, w, h, 2)) continue;
      rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) });
    }
    const inRoom = new Set();
    for (const r of rooms) {
      r.t = R() < 0.22 ? "o" : "f";
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { set(x, y, r.t); inRoom.add(y * cols + x); }
    }
    const corr = new Set();
    const dig = (a, b) => {
      const path = [], hFirst = R() < 0.5;
      const run = (x1, y1, x2, y2) => {
        for (let x = x1; x !== x2 + Math.sign(x2 - x1 || 1); x += Math.sign(x2 - x1 || 1)) path.push([x, y1]);
        for (let y = y1; y !== y2 + Math.sign(y2 - y1 || 1); y += Math.sign(y2 - y1 || 1)) path.push([x2, y]);
      };
      if (hFirst) run(a.cx, a.cy, b.cx, b.cy);
      else { for (let y = a.cy; y !== b.cy + Math.sign(b.cy - a.cy || 1); y += Math.sign(b.cy - a.cy || 1)) path.push([a.cx, y]); run(a.cx, b.cy, b.cx, b.cy); }
      for (const [x, y] of path) if (get(x, y) === ".") { set(x, y, "f"); corr.add(y * cols + x); }
    };
    const joined = rooms.slice(0, 1);
    for (const r of rooms.slice(1)) {
      const o = joined.reduce((best, q) => Math.hypot(q.cx - r.cx, q.cy - r.cy) < Math.hypot(best.cx - r.cx, best.cy - r.cy) ? q : best);
      dig(r, o);
      joined.push(r);
    }
    if (rooms.length > 4) for (let k = 0; k < 2; k++) dig(rooms[ri(0, rooms.length - 1)], rooms[ri(0, rooms.length - 1)]);
    // doors where a narrow corridor meets a room
    for (const i of corr) {
      const x = i % cols, y = Math.floor(i / cols);
      if (get(x, y) !== "f") continue;
      const lr = solidT(get(x - 1, y)) && solidT(get(x + 1, y)), ud = solidT(get(x, y - 1)) && solidT(get(x, y + 1));
      const meets = (lr && (inRoom.has((y - 1) * cols + x) || inRoom.has((y + 1) * cols + x))) ||
        (ud && (inRoom.has(y * cols + x - 1) || inRoom.has(y * cols + x + 1)));
      let doorNear = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ("DS".includes(get(x + dx, y + dy))) doorNear = true;
      if (meets && !doorNear && R() < 0.6) set(x, y, R() < lv("secret", [0, 0.06, 0.12, 0.3]) ? "S" : "D");
    }
    const doors = [];
    for (let i = 0; i < T.length; i++) if (T[i] === "D") doors.push([i % cols, Math.floor(i / cols)]);
    lockSome(doors, lv("locked", [0, 0.15, 0.3, 0.6]));
    // a pool or a pit in some big rooms
    for (const r of rooms) {
      if (r.w >= 6 && r.h >= 5 && R() < lv("water", [0, 0.15, 0.3, 0.6])) {
        const t = R() < 0.7 ? "s" : "p";
        for (let y = r.y + 2; y < r.y + r.h - 2; y++) for (let x = r.x + 2; x < r.x + r.w - 2; x++) set(x, y, t);
      }
    }
    // furniture: stairs in the first room, treasure in the one furthest from it, the rest dressed at random
    const free = (x, y) => "fo".includes(get(x, y)) && !taken.has(y * cols + x) && inRoom.has(y * cols + x)
      && !near(x, y, t => t === "D") && !near(x, y, t => t === "s" || t === "p") &&
      ![[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => corr.has((y + dy) * cols + x + dx));
    const corners = r => [[r.x, r.y], [r.x + r.w - 1, r.y], [r.x, r.y + r.h - 1], [r.x + r.w - 1, r.y + r.h - 1]];
    if (rooms.length) {
      const first = rooms[0];
      const far = rooms.reduce((b, q) => Math.hypot(q.cx - first.cx, q.cy - first.cy) > Math.hypot(b.cx - first.cx, b.cy - first.cy) ? q : b);
      for (const [x, y] of corners(first)) if (free(x, y)) { put("stairs", x, y, ri(0, 3)); break; }
      if (o.treasure > 0) {
        if (free(far.cx, far.cy)) put(R() < 0.5 ? "chest" : "altar", far.cx, far.cy); else for (const [x, y] of corners(far)) if (free(x, y)) { put("chest", x, y); break; }
      }
      let extra = lv("treasure", [0, 0, 1, 3]);
      for (const r of shuffle(rooms.filter(q => q !== first && q !== far))) {
        if (extra <= 0) break;
        for (const [x, y] of corners(r)) if (free(x, y)) { put("chest", x, y); extra--; break; }
      }
      const dress = lv("clutter", [0, 0.45, 1, 1]);
      for (const r of rooms) {
        if (r === first || r === far || R() >= dress) continue;
        const theme = ri(0, 4);
        if (theme === 0) for (const [x, y] of corners(r)) { if (free(x, y) && R() < 0.7) put(R() < 0.5 ? "barrel" : "crate", x, y); }
        else if (theme === 1 && r.w >= 5 && r.h >= 5) for (const [x, y] of [[r.x + 1, r.y + 1], [r.x + r.w - 2, r.y + 1], [r.x + 1, r.y + r.h - 2], [r.x + r.w - 2, r.y + r.h - 2]]) { if (free(x, y)) put("pillar", x, y); }
        else if (theme === 2 && free(r.cx, r.cy)) { put("table", r.cx, r.cy); if (free(r.cx - 1, r.cy)) put("chair", r.cx - 1, r.cy, 3); if (free(r.cx + 1, r.cy)) put("chair", r.cx + 1, r.cy, 1); }
        else if (theme === 3) { if (free(r.cx, r.cy)) put("statue", r.cx, r.cy); for (const [x, y] of corners(r).slice(0, 2)) if (free(x, y)) put("torch", x, y); }
        else { for (const [x, y] of corners(r)) if (free(x, y) && R() < 0.5) put(R() < 0.6 ? "rubble" : "web", x, y, ri(0, 3)); }
      }
    }
    for (const i of corr) if (R() < lv("clutter", [0, 0.02, 0.04, 0.1])) put(R() < 0.5 ? "rubble" : "web", i % cols, Math.floor(i / cols), ri(0, 3));
    // traps: most in corridors and just inside doors, the rest in rooms
    const nTraps = Math.round(rooms.length * lv("traps", [0, 0.35, 0.7, 1.4]));
    const halls = [...corr].map(i => [i % cols, Math.floor(i / cols)]).filter(([x, y]) => get(x, y) === "f");
    const inside = [...inRoom].map(i => [i % cols, Math.floor(i / cols)]).filter(([x, y]) => "fo".includes(get(x, y)));
    spread("trap", Math.ceil(nTraps * 0.6), halls);
    spread("trap", Math.floor(nTraps * 0.4), inside);
    return { tiles: T.join(""), wl: "1".repeat(T.length), props, locked };
  }

  // ---- The DM's right-click menu: what's on that square and what you can do with it ---------------
  // "Player interacts" triggers: a player clicks a square or a token while standing next to it. The server checks.
  function interact(what) {
    if (!S || isDm() || S.look || asPlayer || !scene()) return;
    action("interact", { sc: scene().id, ...what });
  }
  function showScene(id) {
    const sc = S.scenes.find(x => x.id === id);
    action("scene_show", { sc: id });
    if (sc && !sc.spawn) note(`${sc.name} has no player spawn, so the party's tokens stay where they were. Mark one in Map making (Spawn).`);
  }
  function closeMenu() { const m = $("ctxMenu"); if (m) m.remove(); }
  function openMenu(mx, my, p) {
    closeMenu();
    const sc = scene();
    if (!sc || !isDm()) return;
    const c = cellAt(p), on = inScene(sc, c.x, c.y), groups = [], play = mode === "play";   // DM play: nothing that reshapes the map
    const group = title => { const g = { title, items: [] }; groups.push(g); return (txt, fn, cls) => g.items.push({ txt, fn, cls }); };
    const t = tokenAt(p);
    if (t) {
      const add = group(t.name);
      add("Open its card", () => selectToken(t.id));
      add(t.hidden ? "Show to players" : "Hide from players", () => action("tok_edit", { sc: sc.id, id: t.id, set: { hidden: !t.hidden } }));
      add("Bring to front", () => action("tok_front", { sc: sc.id, id: t.id }));
      add("Trigger: when a player sees it", () => openTrigForm({ tok: t.id }));
      if (!t.owner && !t.char) add("Trigger: start a fight in 2D when a player sees it", () => openTrigForm({ tok: t.id, when: "see", do: "fight", name: `${t.name} attacks!` }));
      add("Delete", async () => { if (await aceAsk.yes(`Delete ${t.name}?`, { ok: "Delete", danger: true })) action("tok_del", { sc: sc.id, id: t.id }); }, "danger");
    }
    const door = wallAt(p, true, 0.35);
    if (door) {
      const T = tilesOf(rawScene()), dc = door.tile ? door.tile.split(",").map(Number) : null;
      const add = group(door.secret ? "Secret door" : "Door");
      add(door.open ? "Shut it" : "Open it", () => action("door", { sc: sc.id, id: door.id }));
      add(door.locked ? "Unlock it" : "Lock it", () => action("door_lock", { sc: sc.id, id: door.id }));
      if (door.locked) add(door.showlock ? "Hide the padlock from players" : "Show players it's locked", () => action("door_showlock", { sc: sc.id, id: door.id }));
      for (const k of itemList().filter(it => it.kind === "key")) {
        if (door.key !== k.id) add(`🔑 Opens with the ${k.name}`, () => action("door_key", { sc: sc.id, id: door.id, key: k.id }));
        else add(`🔑 No key (the ${k.name} won't open it)`, () => action("door_key", { sc: sc.id, id: door.id, key: "" }));
      }
      if (!itemList().some(it => it.kind === "key")) add("Give it a key… (make one in the Items tab)", () => { setPanel(true); setTab("items"); $("itemKind").value = "key"; $("itemName").focus(); });
      if (dc && door.secret) add("They found it (players see a door now)", () => sendTiles([[dc[0], dc[1], "D"]], !play));
      if (!play) {
        if (dc && !door.secret) add("Make it a secret door", () => sendTiles([[dc[0], dc[1], "S"]]));
        if (dc) add("Take the door away", () => sendTiles([[dc[0], dc[1], doorFloor(sc, T, { x: dc[0], y: dc[1] })]]), "danger");
        else add("Take the door away", () => action("wall_del", { sc: sc.id, id: door.id }), "danger");
      }
    }
    for (const pr of on ? propsAt(c) : []) {
      const name = (PROP_INFO.find(x => x[0] === pr.k) || [0, pr.k])[1].replace(" (DM)", ""), to = pr.to && S.scenes.find(x => x.id === pr.to);
      const add = group((pr.k === "trap" && pr.name ? pr.name : name) + (pr.hidden ? " (hidden)" : "") + (pr.k === "trap" ? (pr.off ? " (disarmed)" : " (armed)") : "") + (to ? ` → ${to.name}` : ""));
      if (pr.k === "trap") {
        add("Set it off…", async () => {
          const text = await askText(pr.name ? `Set off: ${pr.name}` : "Set off the trap", pr.text || "Click! You set off a trap.", { label: `What happens? The player on it sees this.${pr.dm ? ` (Your notes: ${pr.dm})` : ""}`, multi: true, rows: 4, max: 1000, ok: "Set it off" });
          if (text !== null) action("trap_fire", { sc: sc.id, id: pr.id, text });
        });
        add(pr.name || pr.text ? "Change what it does…" : "Write what it does…", async () => {     // kept with the trap, so setting it off later is one click
          const r = await askFields("The trap", [{ label: "Name (only you see it)", value: pr.name || "", max: 40 },
            { label: "What the player on it sees when it goes off", value: pr.text || "", multi: true, rows: 3, max: 1000 },
            { label: "Your notes: DCs, damage, how to find or disarm it", value: pr.dm || "", multi: true, rows: 3, max: 1000 }]);
          if (r) action("prop_edit", { sc: sc.id, id: pr.id, name: r[0], text: r[1], dm: r[2] });
        });
        add(pr.off ? "Re-arm it" : "Disarm it", () => action("prop_edit", { sc: sc.id, id: pr.id, off: !pr.off }));
        add(pr.found ? "Hide it from players again" : "Show players where it is", () => action("prop_edit", { sc: sc.id, id: pr.id, found: !pr.found }));
      } else add(pr.hidden ? "Reveal it to players" : "Hide it from players", () => action("prop_edit", { sc: sc.id, id: pr.id, hidden: !pr.hidden }));
      add("Turn it", () => action("prop_edit", { sc: sc.id, id: pr.id, r: ((pr.r || 0) + 1) % 4 }));
      if (pr.k !== "trap" || to) add(to ? "Change where it leads" : "Make it lead to another scene", () => openLinkForm(pr));
      if (to) add(`Take the party to ${to.name}`, async () => { if (await aceAsk.yes(`Take the party to "${to.name}"? Everyone's tokens on this map go with them.`, { ok: "Go" })) action("link_go", { sc: sc.id, id: pr.id }); });
      const mine = (sc.trig || []).filter(tr => !tr.tok && c.x >= tr.x && c.x < tr.x + tr.w && c.y >= tr.y && c.y < tr.y + tr.h);
      if (!mine.length && pr.k === "lever") add("Make it work: open something when pulled…", () => openTrigForm({ x: c.x, y: c.y, w: 1, h: 1, when: "use", do: "open", name: "Lever", once: false }));
      if (!mine.length && pr.k === "plate") add("Make it work: something happens when stepped on…", () => openTrigForm({ x: c.x, y: c.y, w: 1, h: 1, when: "enter", do: "open", name: "Pressure plate" }));
      if (!mine.length && pr.k === "chest") add("Make it a loot chest…", () => openTrigForm({ x: c.x, y: c.y, w: 1, h: 1, when: "use", do: "give", name: "Chest", text: "You open the chest." }));
      if (pr.k === "chest" && window.aceTreasure) add("Fill it with random treasure…", () => aceTreasure.openLoot({ chest: { sc: sc.id, x: c.x, y: c.y } }));
      if (pr.hidden) add("Trigger: reveal it when a player steps here", () => openTrigForm({ x: c.x, y: c.y, w: 1, h: 1, do: "reveal", when: "enter", name: `Find the ${name.toLowerCase()}` }));
      else if (pr.k !== "trap" && !propsAt(c).some(x => x.hidden)) add("Hide stairs under it", () => { addProp({ k: "stairs", x: c.x, y: c.y, r: 0, hidden: true }); note("Hidden stairs added. Right-click again to choose where they lead, or to add a trigger that finds them."); });
      add("Delete", () => { const was = propSnap(pr); remember({ what: "taking a prop away", undo: () => addProp(was), redo: () => delPropAt(was) }); action("prop_del", { sc: sc.id, id: pr.id }); }, "danger");
    }
    const ht = on ? tilesOf(rawScene())[c.y * sc.cols + c.x] : "";
    if (ht === "h" || ht === "H") {
      const add = group(ht === "h" ? "Hidden wall (players see floor)" : "Hidden wall (shown to players)");
      add(ht === "h" ? "Show it to players" : "Hide it again", () => action("hwall", { sc: sc.id, x: c.x, y: c.y, show: ht === "h" }));
      if (ht === "h") add("Trigger: show it when a player steps here", () => openTrigForm({ x: c.x, y: c.y, w: 1, h: 1, do: "reveal", when: "enter", name: "Hidden wall" }));
    }
    const dcell = door && door.tile ? door.tile.split(",").map(Number) : null;
    const bc = on && "whHDS".includes(ht || "-") ? c : dcell ? { x: dcell[0], y: dcell[1] } : null;
    if (bc) {
      const k = bc.x + "," + bc.y, hp = (sc.hp || {})[k], what = "DS".includes(tilesOf(rawScene())[bc.y * sc.cols + bc.x]) ? "door" : "wall";
      const add = group(hp ? `Breakable ${what}: ${hp[0]}/${hp[1]} HP` : `Breakable ${what}`);
      if (hp) {
        add("Hit it… (take off HP)", async () => {
          const n = await askText("Hit it", "", { label: `How much damage? It has ${hp[0]} HP left.`, number: true, ok: "Hit" });
          if (n !== null && n.trim() && !isNaN(+n)) action("break_hit", { sc: sc.id, x: bc.x, y: bc.y, dmg: +n });
        });
        add("Break it now", () => action("break_hit", { sc: sc.id, x: bc.x, y: bc.y, dmg: hp[0] }));
        add("Change its HP…", async () => { const n = await askText("Change its HP", String(hp[1]), { number: true }); if (n !== null && +n > 0) action("break_set", { sc: sc.id, x: bc.x, y: bc.y, hp: +n }); });
        add("Make it unbreakable", () => action("break_set", { sc: sc.id, x: bc.x, y: bc.y, hp: 0 }));
      } else add(`Make it breakable (give it HP)…`, async () => {
        const n = await askText(`Make this ${what} breakable`, what === "door" ? "15" : "30", { label: "HP for this square. Players never see it.", number: true });
        if (n !== null && +n > 0) action("break_set", { sc: sc.id, x: bc.x, y: bc.y, hp: +n });
      });
    }
    const lb = labelAt(p);
    if (lb) {
      const add = group(`Label: ${lb.text}`);
      add("Change the words", async () => { const text = await askText("Change the label", lb.text, { max: 40 }); if (text && text.trim()) action("label_edit", { sc: sc.id, id: lb.id, text: text.trim() }); });
      add(lb.dm ? "Let players see it" : "Only for DMs", () => action("label_edit", { sc: sc.id, id: lb.id, dm: !lb.dm }));
      add("Delete", () => action("label_del", { sc: sc.id, id: lb.id }), "danger");
    }
    for (const tr of on ? (sc.trig || []).filter(tr => !tr.tok && c.x >= tr.x && c.x < tr.x + tr.w && c.y >= tr.y && c.y < tr.y + tr.h) : []) {
      const add = group(`⚡ ${tr.name}` + (tr.pending ? ` (waiting: ${tr.pending.name})` : tr.used ? " (gone off)" : ""));
      if (tr.pending) {
        add("Set it off (they rolled)", () => action("trig_go", { sc: sc.id, id: tr.id }));
        add("Skip it this time", () => action("trig_go", { sc: sc.id, id: tr.id, skip: true }));
      }
      if (tr.used && !tr.pending) add("Set it again", () => action("trig_edit", { sc: sc.id, id: tr.id, trig: { who: tr.who, reset: true } }));
      add("Edit the trigger", () => openTrigForm(tr));
      add("Delete", () => action("trig_del", { sc: sc.id, id: tr.id }), "danger");
    }
    if (on && !propsAt(c).length && !"hHw".includes(ht || "-")) {
      const add = group(`Square ${c.x + 1}, ${c.y + 1}`);
      add("Hide stairs here", () => { addProp({ k: "stairs", x: c.x, y: c.y, r: 0, hidden: true }); note("Hidden stairs added. Right-click them to choose where they lead."); });
      add("Trigger here", () => openTrigForm({ x: c.x, y: c.y, w: 1, h: 1 }));
      if (window.aceEncounter && window.aceEncounter.ready()) add(`⚔️ Built encounter here (${window.aceEncounter.label()})`, () => window.aceEncounter.dropAt({ x: c.x + 0.5, y: c.y + 0.5 }));
      add("🎲 Roll an NPC here…", () => openNpcGen({ x: c.x + 0.5, y: c.y + 0.5 }));
      add(`🎲 Random encounter here (${encLabel()})`, () => { const g = rollEncounter(); if (g) dropEncounter(g, { x: c.x + 0.5, y: c.y + 0.5 }); });
      add(sc.spawn ? "Move the player spawn here" : "Put the player spawn here", () => {
        const x = Math.max(0, Math.min(sc.cols - 3, c.x - 1)), y = Math.max(0, Math.min(sc.rows - 3, c.y - 1));
        action("spawn_set", { sc: sc.id, x, y, w: Math.min(3, sc.cols), h: Math.min(3, sc.rows) });
      });
    }
    if (viewSc === S.active) {
      const add = group("🎬 Cutscene");
      add(S.cut ? "Point everyone's camera here instead" : "Cutscene: everyone looks here", async () => {
        const text = await askText("Cutscene", (S.cut && S.cut.text) || "", { label: "A line for the players to read (optional). Nobody can move till you end it.", max: 120, ok: "Start" });
        if (text !== null) action("cut_set", { x: p.x, y: p.y, z: cam.z, text });
      });
      if (S.cut) add("End the cutscene", () => action("cut_end"));
    }
    if (!groups.length) return;
    const m = document.createElement("div");
    m.id = "ctxMenu";
    m.className = "tt-menu";
    m.setAttribute("role", "menu");
    for (const g of groups) {
      m.append(Object.assign(document.createElement("div"), { className: "tt-menu-head", textContent: g.title }));
      for (const it of g.items) {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "menuitem");
        b.className = it.cls || "";
        b.textContent = it.txt;
        b.addEventListener("click", () => { closeMenu(); it.fn(); redraw(); });
        m.append(b);
      }
    }
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(mx, innerWidth - r.width - 8)) + "px";
    m.style.top = Math.max(8, Math.min(my, innerHeight - r.height - 8)) + "px";
    m.querySelector("button").focus({ preventScroll: true });
  }
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#ctxMenu")) closeMenu(); }, true);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    closeMenu();
    if (trigPick) { const tr = trigPick.tr; trigPick = null; if (act && act.kind === "tgtbox") act = null; openTrigForm(tr); }
  });
  addEventListener("blur", closeMenu);
  viewport.addEventListener("wheel", closeMenu, { passive: true });

  function openLinkForm(pr) {
    const box = $("linkForm"), sc = scene();
    const others = S.scenes.filter(x => x.id !== sc.id);
    box.innerHTML = `<form class="win narrow" autocomplete="off">
      <div class="row between"><h2 style="margin:0">Where does it lead?</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      ${others.length ? `<label class="field">Goes to<select name="to"><option value="">Nowhere</option>${others.map(x => `<option value="${x.id}"${pr.to === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <label class="check"><input type="checkbox" name="open"${pr.open ? " checked" : ""}> Players can walk onto it to go there by themselves</label>
      <p class="muted small">Then players can split up across scenes. You click it with the select tool to take the whole party. Tokens arrive next to whatever leads back.</p>`
      : `<p class="muted">Make another scene first (Scenes tab), then come back and link it.</p>`}
      <div class="row"><button class="btn primary" type="submit">Save</button></div>
    </form>`;
    box.hidden = false;
    const form = box.querySelector("form");
    form.addEventListener("click", e => { if (e.target.closest("[data-close]")) closeModal("linkForm"); });
    form.addEventListener("submit", e => {
      e.preventDefault();
      if (form.elements.to) action("prop_link", { sc: sc.id, id: pr.id, to: form.elements.to.value, open: form.elements.open.checked });
      closeModal("linkForm");
    });
  }

  async function importMap(sc) {
    const f = await pickFile();
    if (!f) return;
    note("Getting the map ready…");
    try {
      const r = await shrink(f, 3200, false);
      // a first guess at the grid: most battle maps are 70 or 100 pixels a square
      const ppsq = [70, 100, 140, 50, 128, 256, 200].find(n => r.w % n === 0 && r.h % n === 0 && r.w / n <= LIM.grid) || 70;
      const cols = Math.max(1, Math.min(LIM.grid, Math.round(r.w / ppsq)));
      const rows = Math.max(1, Math.min(LIM.grid, Math.round(cols * r.h / r.w)));
      action("scene_img", { sc: sc.id, src: r.url, cols, rows });
      note(`Map added as ${cols} × ${rows} squares. Change Squares across (Scenes tab) if the grid doesn't match.`);
    } catch { note("That picture couldn't be used. Try a PNG or JPG."); }
  }

  function finishWall() {
    if (wallPts && wallPts.length >= 4) action("wall_add", { sc: viewSc, p: wallPts, door: wallMode === "door" });
    wallPts = null;
    redraw();
  }
  // Dec 29: a DM's ruler is theirs alone unless they tick "Players see my ruler" (remembered on this browser):
  // measuring to a monster in the fog used to show the players where it was. Players' rulers are always shared.
  let rulerShare = localStorage.getItem("ace-tt-ruler-share") === "1";
  const sendRuler = throttle(p => live({ k: "ruler", sc: viewSc, p, share: rulerShare }), 70);
  function boxCells(a, b) {
    const sc = scene();
    const c1 = cellAt(a), c2 = cellAt(b);
    return [Math.max(0, Math.min(c1.x, c2.x)), Math.max(0, Math.min(c1.y, c2.y)),
      Math.min(sc.cols - 1, Math.max(c1.x, c2.x)), Math.min(sc.rows - 1, Math.max(c1.y, c2.y))];
  }
  function paintFogAt(p) {
    const sc = scene(), c = cellAt(p), o = Math.floor(fogBrush / 2);
    for (let y = c.y - o; y < c.y - o + fogBrush; y++) for (let x = c.x - o; x < c.x - o + fogBrush; x++) {
      if (x >= 0 && y >= 0 && x < sc.cols && y < sc.rows) { fogLocal.set(y * sc.cols + x, fogShow ? "1" : "0"); act.cells.add(y * sc.cols + x); }
    }
    redraw();
  }
  function sendFog(cells) {
    const sc = scene(), list = [];
    for (const i of cells) list.push(i % sc.cols, Math.floor(i / sc.cols));
    if (list.length) action("fog", { sc: sc.id, cells: list, show: fogShow });
  }
  function eraseAt(p) {
    const sc = scene();
    for (const ln of sc.lines) {
      if (ln.by !== me && !isDm()) continue;
      if (lineHit(ln, p) && !act.gone.has(ln.id)) {
        act.gone.add(ln.id);
        sc.lines = sc.lines.filter(x => x.id !== ln.id);
        action("line_del", { sc: sc.id, id: ln.id });
        redraw();
      }
    }
  }
  function lineHit(ln, p) {
    const q = ln.p, near = 0.35;
    const a = { x: q[0], y: q[1] }, b = { x: q[q.length - 2], y: q[q.length - 1] };
    if (ln.shape === "circle") return Math.hypot(p.x - a.x, p.y - a.y) <= Math.hypot(b.x - a.x, b.y - a.y) + near;
    if (ln.shape === "rect" || ln.shape === "cone") {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (ln.shape === "cone") return Math.hypot(p.x - a.x, p.y - a.y) <= len * 1.12 && Math.hypot(p.x - (a.x + b.x) / 2, p.y - (a.y + b.y) / 2) <= len * 0.75;
      return p.x >= Math.min(a.x, b.x) - near && p.x <= Math.max(a.x, b.x) + near && p.y >= Math.min(a.y, b.y) - near && p.y <= Math.max(a.y, b.y) + near;
    }
    for (let i = 2; i < q.length; i += 2) {
      const x1 = q[i - 2], y1 = q[i - 1], x2 = q[i], y2 = q[i + 1];
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
      const k = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.y - y1) * dy) / l2));
      if (Math.hypot(p.x - x1 - k * dx, p.y - y1 - k * dy) <= near) return true;
    }
    return false;
  }
  function ping(p) {
    pings.push({ x: p.x, y: p.y, t: Date.now(), c: colourOf(me), sc: viewSc });
    live({ k: "ping", sc: viewSc, x: +p.x.toFixed(2), y: +p.y.toFixed(2) });
    FX.sound("tick");
    redraw();
  }

  viewport.addEventListener("pointerdown", e => {
    if (!S) return;
    viewport.focus({ preventScroll: true });
    try { viewport.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ }
    pointers.set(e.pointerId, screenPt(e));
    if (pointers.size === 2) {                      // two fingers: pinch to zoom, drag to move
      cancelAct();
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy), z: cam.z, mx: (a.sx + b.sx) / 2, my: (a.sy + b.sy) / 2 };
      return;
    }
    if (pointers.size > 2) return;
    const p = worldPt(e), { sx, sy } = screenPt(e);
    if (e.button === 2 && e.shiftKey && isDm()) { e.preventDefault(); openMenu(e.clientX, e.clientY, p); return; }   // the menu in any tool
    if (tool === "walls" && isDm() && e.button === 2) { finishWall(); return; }
    if (tool === "build" && isDm() && !spaceDown && !e.altKey && (e.button === 0 || e.button === 2) && !(e.button === 0 && tokenAt(p))) { buildDown(e, p); return; }
    if (e.button === 1 && e.altKey && isDm()) { e.preventDefault(); pickAt(p); return; }     // like pick block
    if (tool === "script" && isDm() && e.button === 0 && trigPick) { act = { kind: "tgtbox", a: p, b: p }; return; }
    if (tool === "script" && isDm() && e.button === 0 && !spaceDown && !e.altKey && !e.shiftKey) {
      const sc = scene(), c = cellAt(p), t = tokenAt(p);
      const hit = (sc.trig || []).find(tr => (tr.tok && t && tr.tok === t.id)) ||
        (sc.trig || []).find(tr => !tr.tok && c.x >= tr.x && c.x < tr.x + tr.w && c.y >= tr.y && c.y < tr.y + tr.h);
      if (hit) { openTrigForm(hit); return; }
      if (t) { openTrigForm({ tok: t.id }); return; }
      act = { kind: "trig", a: p, b: p };
      return;
    }
    if (tool === "lib" && libArm && isDm() && !spaceDown && !e.altKey) {
      if (e.button === 0) { if (libArm.enc) { dropEncounter(libArm.enc, p, libArm.label); libArm = null; renderToolOpts(); redraw(); } else placeFromLib(libArm, p); return; }
      if (e.button === 2) { libArm = null; renderToolOpts(); redraw(); return; }
    }
    if (e.button === 1 || e.button === 2 || spaceDown) {
      act = { kind: "pan", sx, sy, cx: cam.x, cy: cam.y, menu: e.button === 2 && isDm() && !spaceDown, p, mx: e.clientX, my: e.clientY };
      viewport.classList.add("panning"); e.preventDefault(); return;
    }
    if (e.button !== 0) return;
    if (e.altKey || tool === "ping") { ping(p); return; }
    if (tool === "ruler") {
      const c = { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 };
      act = { kind: "ruler", p: [c.x, c.y, c.x, c.y] };
      return;
    }
    if (tool === "draw") {
      const snapped = drawShape === "free" ? p : { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 };
      act = { kind: "draw", line: { c: ink, w: inkW, shape: drawShape === "free" ? null : drawShape, p: [+snapped.x.toFixed(2), +snapped.y.toFixed(2), +snapped.x.toFixed(2), +snapped.y.toFixed(2)] } };
      return;
    }
    if (tool === "erase") { act = { kind: "erase", gone: new Set() }; eraseAt(p); return; }
    if (tool === "walls" && isDm()) {
      if (wallMode === "lock" || wallMode === "remove") {
        const w = wallAt(p, wallMode === "lock");
        if (w) action(wallMode === "lock" ? "door_lock" : "wall_del", { sc: viewSc, id: w.id });
        return;
      }
      const v = vertex(p);
      if (!wallPts) wallPts = [v.x, v.y];
      else if (wallPts[wallPts.length - 2] === v.x && wallPts[wallPts.length - 1] === v.y) finishWall();   // same corner twice: done
      else {
        wallPts.push(v.x, v.y);
        if (wallMode === "door") finishWall();
      }
      redraw();
      return;
    }
    if (tool === "fog" && isDm()) {
      if (fogBox) act = { kind: "fogbox", a: p, b: p };
      else { act = { kind: "fog", cells: new Set() }; paintFogAt(p); }
      return;
    }
    const door = wallAt(p, true, 0.22);
    if (door) {
      action("door", { sc: viewSc, id: door.id }); FX.sound("flip");
      interact({ x: Math.floor((door.p[0] + door.p[2]) / 2), y: Math.floor((door.p[1] + door.p[3]) / 2) });
      return;
    }
    const t = tokenAt(p);
    if (t && e.pointerType === "touch") {          // phones: a tap opens its card, a drag just moves it (or the map)
      if (controls(t) && !(S.cut && !isDm())) {
        const group = (picked.has(t.id) ? [...picked].map(tokenById) : [t]).filter(x => x && controls(x)).map(x => ({ id: x.id, ox: x.x, oy: x.y }));
        act = { kind: "token", id: t.id, ox: t.x, oy: t.y, x: t.x, y: t.y, dx: p.x - t.x, dy: p.y - t.y, group, moved: false, sx, sy, tap: t.id };
      } else act = { kind: "pan", sx, sy, cx: cam.x, cy: cam.y, click: true, tapTok: t.id };
      return;
    }
    if (t && !controls(t)) interact({ tok: t.id });
    if (t) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) { selectToken(t.id, true); return; }
      if (!picked.has(t.id)) selectToken(t.id);
      else { sel = t.id; renderCard(true); }
      if (isDm() && t.voice) showVoice(t);
      if (controls(t) && S.cut && !isDm()) { note("Hold on: the DM is showing you something."); return; }
      if (controls(t)) {
        const group = [...picked].map(tokenById).filter(x => x && controls(x)).map(x => ({ id: x.id, ox: x.x, oy: x.y }));
        act = { kind: "token", id: t.id, ox: t.x, oy: t.y, x: t.x, y: t.y, dx: p.x - t.x, dy: p.y - t.y, group, moved: false, sx, sy };
        return;
      }
      return;
    }
    const link = (scene().props || []).find(pr => pr.x === Math.floor(p.x) && pr.y === Math.floor(p.y) && (isDm() ? pr.to : pr.go));
    if (link && !e.shiftKey) {
      if (isDm()) {
        const to = S.scenes.find(x => x.id === link.to);
        if (to) { const sc0 = viewSc; aceAsk.yes(`Take the party to "${to.name}"? Everyone's tokens on this map go with them.`, { ok: "Go" }).then(y => { if (y) action("link_go", { sc: sc0, id: link.id }); }); }
      } else { note(`Drag your token onto it to go to ${link.go}.`); interact(cellAt(p)); }
      return;
    }
    if (e.shiftKey) { act = { kind: "box", a: p, b: p }; return; }
    if (picked.size) selectToken(null);
    act = { kind: "pan", sx, sy, cx: cam.x, cy: cam.y, click: true, p };
  });
  viewport.addEventListener("pointermove", e => {
    if (!S) return;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, screenPt(e));
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.sx - b.sx, a.sy - b.sy), mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2;
      const wx = cam.x + pinch.mx / cam.z, wy = cam.y + pinch.my / cam.z;
      cam.z = Math.max(ZMIN, Math.min(ZMAX, pinch.z * d / pinch.d));
      cam.x = wx - mx / cam.z;
      cam.y = wy - my / cam.z;
      pinch.mx = mx; pinch.my = my;
      redraw();
      return;
    }
    const p = worldPt(e), { sx, sy } = screenPt(e);
    hover = p;
    if (!act) {
      if (tool === "select") { const t = tokenAt(p); viewport.classList.toggle("on-token", !!(t && controls(t))); }
      if (tool === "fog" || tool === "walls" || tool === "build" || (tool === "lib" && libArm)) redraw();
      if (tool === "select") viewport.classList.toggle("on-door", !!wallAt(p, true, 0.22));
      return;
    }
    if (act.kind === "pan") {
      cam.x = act.cx - (sx - act.sx) / cam.z;
      cam.y = act.cy - (sy - act.sy) / cam.z;
      if (Math.abs(sx - act.sx) + Math.abs(sy - act.sy) > 4) { act.click = false; viewport.classList.add("panning"); }
      redraw();
    } else if (act.kind === "token") {
      if (!act.moved && Math.abs(sx - act.sx) + Math.abs(sy - act.sy) < 4) return;
      act.moved = true;
      act.x = p.x - act.dx;
      act.y = p.y - act.dy;
      sendDrags(act.group.map(g => ({ id: g.id, x: g.ox + act.x - act.ox, y: g.oy + act.y - act.oy })));
      redraw();
    } else if (act.kind === "ruler") {
      const c = { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 };
      act.p[act.p.length - 2] = c.x;
      act.p[act.p.length - 1] = c.y;
      sendRuler(act.p);
      redraw();
    } else if (act.kind === "draw") {
      const q = act.line.p;
      if (!act.line.shape) {
        const lx = q[q.length - 2], ly = q[q.length - 1];
        if (Math.hypot(p.x - lx, p.y - ly) > 0.08 && q.length < LIM.linePts - 2) q.push(+p.x.toFixed(2), +p.y.toFixed(2));
      } else {
        const s = { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 };
        q[2] = s.x; q[3] = s.y;
      }
      redraw();
    } else if (act.kind === "erase") eraseAt(p);
    else if (act.kind === "fog") paintFogAt(p);
    else if (act.kind === "paint") paintTileAt(p);
    else if (act.kind === "fogbox" || act.kind === "box" || act.kind === "room" || act.kind === "trig" || act.kind === "spawnbox" || act.kind === "tgtbox") { act.b = p; redraw(); }
  });
  // Put tokens back where they were when the server won't have the move (a wall in the way, say).
  function moveTokens(sc, moves) {
    const was = moves.map(m => { const t = tokenById(m.id); return t && { t, x: t.x, y: t.y }; }).filter(Boolean);
    const back = () => { for (const w of was) { w.t.x = w.x; w.t.y = w.y; } redraw(); };
    for (const m of moves) { const t = tokenById(m.id); if (t) { t.x = m.x; t.y = m.y; } }
    if (moves.length === 1) action("tok_move", { sc, id: moves[0].id, x: moves[0].x, y: moves[0].y }, back);
    else action("tok_group", { sc, op: "move", moves }, back);
  }
  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    if (!act) return;
    const a = act;
    act = null;
    viewport.classList.remove("panning");
    if (a.kind === "pan" && a.menu && a.click !== false) { openMenu(a.mx, a.my, a.p); return; }
    if (a.kind === "pan" && !a.menu && a.click && a.p) interact(cellAt(a.p));      // a plain click on a square
    if (a.kind === "pan" && a.tapTok && a.click) tapToken(a.tapTok);
    if (a.kind === "token" && a.tap && !a.moved) tapToken(a.tap);
    if (a.kind === "token") {
      if (a.moved) {
        // snap the token that was grabbed; the others keep their places around it
        const t = tokenById(a.id), s = snap(t, a.x, a.y), dx = s.x - a.ox, dy = s.y - a.oy;
        const moves = a.group.map(g => ({ id: g.id, x: g.ox + dx, y: g.oy + dy }));
        if (moves.length === 1) { moves[0].x = s.x; moves[0].y = s.y; }
        moveTokens(viewSc, moves);
      }
    } else if (a.kind === "box") {
      const x0 = Math.min(a.a.x, a.b.x), x1 = Math.max(a.a.x, a.b.x), y0 = Math.min(a.a.y, a.b.y), y1 = Math.max(a.a.y, a.b.y);
      for (const t of scene().tokens) {
        const cx = t.x + t.size / 2, cy = t.y + t.size / 2;
        if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) picked.add(t.id);
      }
      sel = [...picked].pop() || null;
      renderCard(true);
    } else if (a.kind === "ruler") {
      live({ k: "ruler", sc: viewSc, off: true });
    } else if (a.kind === "draw") {
      const q = a.line.p;
      const big = a.line.shape ? Math.hypot(q[2] - q[0], q[3] - q[1]) > 0.2 : q.length > 4 || Math.hypot(q[2] - q[0], q[3] - q[1]) > 0.05;
      if (big) {
        scene().lines.push({ ...a.line, id: "tmp", by: me });
        action("line_add", { sc: viewSc, line: a.line });
      }
    } else if (a.kind === "paint" || a.kind === "room") buildUp(a);
    else if (a.kind === "tgtbox" && trigPick) {
      const sc = scene(), [x0, y0, x1, y1] = boxCells(a.a, a.b), x = Math.max(0, x0), y = Math.max(0, y0);
      const tr = trigPick.tr;
      trigPick = null;
      if (x < sc.cols && y < sc.rows) tr.tgt = { x, y, w: Math.min(sc.cols - 1, x1) - x + 1, h: Math.min(sc.rows - 1, y1) - y + 1 };
      openTrigForm(tr);
    }
    else if (a.kind === "spawnbox") {
      const sc = scene(), [x0, y0, x1, y1] = boxCells(a.a, a.b);
      const x = Math.max(0, x0), y = Math.max(0, y0);
      if (x < sc.cols && y < sc.rows) action("spawn_set", { sc: sc.id, x, y, w: Math.min(sc.cols - 1, x1) - x + 1, h: Math.min(sc.rows - 1, y1) - y + 1 });
    }
    else if (a.kind === "trig") {
      const sc = scene(), [x0, y0, x1, y1] = boxCells(a.a, a.b);
      const x = Math.max(0, x0), y = Math.max(0, y0);
      if (x < sc.cols && y < sc.rows) openTrigForm({ x, y, w: Math.min(sc.cols - 1, x1) - x + 1, h: Math.min(sc.rows - 1, y1) - y + 1 });
    }
    else if (a.kind === "fog") sendFog(a.cells);
    else if (a.kind === "fogbox") {
      const sc = scene(), [x0, y0, x1, y1] = boxCells(a.a, a.b), cells = new Set();
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { cells.add(y * sc.cols + x); fogLocal.set(y * sc.cols + x, fogShow ? "1" : "0"); }
      sendFog(cells);
    }
    redraw();
  }
  function cancelAct() {
    if (act && act.kind === "ruler") live({ k: "ruler", sc: viewSc, off: true });
    act = null;
    viewport.classList.remove("panning");
    redraw();
  }
  viewport.addEventListener("pointerup", endPointer);
  viewport.addEventListener("pointercancel", e => { pointers.delete(e.pointerId); pinch = null; cancelAct(); });
  viewport.addEventListener("pointerleave", () => { hover = null; if (tool === "fog" || tool === "build") redraw(); });
  viewport.addEventListener("contextmenu", e => e.preventDefault());
  viewport.addEventListener("dblclick", e => {
    const t = tokenAt(worldPt(e));
    if (t && t.char && FEAT.sheets) openSheet(t.char);
  });
  // Dec 29: laptop trackpads. Two fingers sliding now moves the map (it used to zoom, so the map shot in and out
  // whenever you tried to look around) and pinching zooms (the browser sends a pinch as a wheel with Ctrl held).
  // A mouse wheel still zooms. A trackpad gives itself away by scrolling sideways or by small fractional steps;
  // once it has, every slide on this page pans.
  let trackpad = false;
  viewport.addEventListener("wheel", e => {
    e.preventDefault();
    const { sx, sy } = screenPt(e);
    if (!e.ctrlKey && e.deltaMode === 0 && (e.deltaX !== 0 || (Math.abs(e.deltaY) < 40 && !Number.isInteger(e.deltaY)))) trackpad = true;
    if (e.ctrlKey) {                                     // a pinch (or Ctrl+wheel): zoom, a bit quicker
      zoomAt(cam.z * Math.pow(1.01, -e.deltaY), sx, sy);
      return;
    }
    if (trackpad && e.deltaMode === 0) {                 // a two-finger slide: move the map
      cam.x += e.deltaX / cam.z;
      cam.y += e.deltaY / cam.z;
      redraw();
      return;
    }
    if (e.shiftKey) {                                    // Shift+wheel slides sideways on any mouse
      cam.x += (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 30 : 1) / cam.z;
      redraw();
      return;
    }
    zoomAt(cam.z * Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 30 : 1)), sx, sy);
  }, { passive: false });
  addEventListener("resize", resize);

  const typing = () => { const a = document.activeElement; return a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable); };
  addEventListener("keydown", e => {
    if (!S || $("gameView").hidden) return;
    if (e.key === "Escape") {
      if (!$("askBox").hidden) return $("askBox").querySelector("[data-close]").click();
      if (!$("sheet").hidden) return closeModal("sheet");
      if (!$("tokenForm").hidden) return closeModal("tokenForm");
      if (!$("npcGen").hidden) return closeModal("npcGen");
      if (!$("handout").hidden) return closeModal("handout");
      if (!$("statBlock").hidden) return closeModal("statBlock");
      if (!$("linkForm").hidden) return closeModal("linkForm");
      if (libArm) { libArm = null; renderToolOpts(); return redraw(); }
      if (!$("trigForm").hidden) return closeModal("trigForm");
      if (!$("popMsg").hidden) return closeModal("popMsg");
      if (!$("boardBox").hidden) return closeModal("boardBox");
      if (!$("worldMap").hidden) return closeModal("worldMap");
      // Any other window (Rules, Shop, Find a picture, encounter builder...): Esc closes the top one the way its ✕ does
      const top = [...document.querySelectorAll(".tt-modal:not([hidden])")].pop();
      if (top) { const x = top.querySelector("[data-close]"); return x ? x.click() : closeModal(top.id); }
      if (act) return cancelAct();
      if (wallPts) { wallPts = null; return redraw(); }
      if (tool !== "select") { setTool("select"); return; }   // Esc puts the tool down (V used to)
      selectToken(null);
      return;
    }
    if (e.key === "Enter" && wallPts && !typing()) { finishWall(); return; }
    if (typing() || !$("sheet").hidden || !$("tokenForm").hidden || !$("handout").hidden) return;
    if ((e.ctrlKey || e.metaKey) && isDm() && !act && /^[zy]$/i.test(e.key)) {
      e.preventDefault();
      if (mode === "play") { note("Undo and redo work in Map making, so a stray Ctrl+Z can't change the map mid-game."); return; }
      undoRedo(e.key.toLowerCase() === "y" || e.shiftKey);
      return;
    }
    if (e.key === " ") { spaceDown = true; e.preventDefault(); return; }
    // One set of keys for the 2D table and the 3D Walk-in Dungeon: the list (and the "?" card) is in keys.js.
    if (window.ACE_KEYS && ACE_KEYS.isHelp(e)) { e.preventDefault(); ACE_KEYS.toggle(IN_DUNGEON ? "2d-in-3d" : "2d", isDm()); return; }
    if (e.altKey) return;
    const keys = { u: "ruler", d: "draw", x: "erase", g: "ping", f: "fog", w: "walls", b: "build", l: "lib", k: "script" };
    const k = e.key.toLowerCase();
    const plain = !e.ctrlKey && !e.metaKey;
    if (k === "r" && plain && tool === "build" && build.mode === "prop") { build.rot = (build.rot + 1) % 4; renderToolOpts(); return redraw(); }
    if ((k === "[" || k === "]") && plain && tool === "build" && (build.mode === "brush" || build.mode === "erase")) {
      const sizes = [1, 2, 3, 5], i = sizes.indexOf(build.brush);
      build.brush = sizes[Math.max(0, Math.min(sizes.length - 1, (i < 0 ? 0 : i) + (k === "]" ? 1 : -1)))];
      renderToolOpts();
      return redraw();
    }
    if (plain && hotKey(k, e)) { e.preventDefault(); return; }
    if (keys[k] && plain && (!"fwblk".includes(k) || isDm())) {
      if (mode === "play" && TOOL_MODE[keys[k]] && k !== "b") { note("That's for Map making, Scripting or Tokens. Pick that tab at the top first (B goes straight to building)."); return; }   // DM play: no stray map edits
      setTool(keys[k]);
      return;
    }
    if (k === "a" && (e.ctrlKey || e.metaKey)) {             // select every token you can move
      e.preventDefault();
      picked.clear();
      for (const t of scene().tokens) if (controls(t)) picked.add(t.id);
      sel = [...picked].pop() || null;
      renderCard(true);
      return redraw();
    }
    const mine = [...picked].map(tokenById).filter(t => t && controls(t));
    if (mine.length) {
      const step = mine.every(t => t.size < 1) ? 0.5 : 1;
      const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (mv) {
        e.preventDefault();
        moveTokens(viewSc, mine.map(t => ({ id: t.id, x: t.x + mv[0], y: t.y + mv[1] })));
        redraw();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        const sc0 = viewSc, ids = mine.map(t => t.id);
        const go = () => { action("tok_group", { sc: sc0, op: "del", ids }); selectToken(null); };
        if (mine.length > 1) aceAsk.yes(`Delete ${mine.length} tokens?`, { ok: "Delete", danger: true }).then(y => y && go());
        else go();
      }
    }
  });
  addEventListener("keyup", e => { if (e.key === " ") spaceDown = false; });
  // The keys that do the same thing here and in the 3D dungeon (keys.js): R dice, C sheet, N turn, V 3D.
  function hotKey(k, e) {
    if (k === "r" && FEAT.dice) {                         // roll: open the dice box, cursor in it
      setPanel(true);
      setTab("chat");
      const i = $("chatInput");
      if (i) { i.focus(); i.select(); }
      return true;
    }
    if (k === "c" && FEAT.sheets) {                       // your character sheet (DM: the party list)
      const mine = S.chars.filter(c => c.owner === me);
      if (isDm() && !mine.length) { setPanel(true); setTab("party"); return true; }
      if (mine.length) openSheet((mine.find(c => sheetOn(c)) || mine[0]).id);
      else openSheet(null, "build");
      return true;
    }
    if (k === "n" && FEAT.turns && S.init && S.init.list.length) {
      if (e.shiftKey) { if (isDm()) action("init_prev"); }
      else action("init_next");                           // the server only lets a player end their own turn
      return true;
    }
    if (k === "h") { findMine(); return true; }            // Dec 29: jump to your token (again: the next one)
    if (k === "v" && IN_DUNGEON) { try { parent.postMessage({ type: "ace-dg-3d" }, location.origin); } catch { /* not framed */ } return true; }
    return false;
  }
  // a character that has a token on the scene you're looking at comes first
  const sheetOn = c => { const sc = scene(); return !!sc && sc.tokens.some(t => t.char === c.id); };

  // ---- Tools ---------------------------------------------------------------------------------
  function showMode() {
    if (!isDm()) mode = "play";
    document.querySelectorAll("#modeBar button").forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
    document.querySelectorAll(".tt-tools [data-modes]").forEach(b => { b.hidden = !b.dataset.modes.split(" ").includes(mode); });
  }
  function setMode(m) {
    if (!isDm()) m = "play";
    if (act) cancelAct();
    mode = m;
    setTool(MODE_TOOL[m] || "select");
  }
  function setTool(t) {
    if (t !== "walls") wallPts = null;
    if (t !== "select") mode = TOOL_MODE[t] || "play";
    showMode();
    tool = t;
    viewport.dataset.tool = t;
    document.querySelectorAll(".tt-tools [data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t));
    renderToolOpts();
    redraw();
  }
  function seg(items, on, pick) {
    const d = document.createElement("div");
    d.className = "seg";
    for (const [v, label] of items) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.classList.toggle("on", v === on);
      b.addEventListener("click", () => { pick(v); renderToolOpts(); });
      d.append(b);
    }
    return d;
  }
  function renderToolOpts() {
    const box = $("toolOpts"), typing = document.activeElement && document.activeElement.matches && document.activeElement.matches("[data-srd-q]");
    if (typing) queueMicrotask(() => { const q = box.querySelector("[data-srd-q]"); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } });
    box.innerHTML = "";
    box.hidden = !["draw", "fog", "ruler", "erase", "ping", "walls", "build", "lib", "script"].includes(tool);
    box.classList.toggle("build", tool === "build");
    box.classList.toggle("lib", tool === "lib");
    const p = html => { const el = document.createElement("p"); el.className = "muted small"; el.style.margin = 0; el.innerHTML = html; return el; };
    if (tool === "draw") {
      box.append(seg([["free", "Pen"], ["line", "Line"], ["rect", "Square"], ["circle", "Circle"], ["cone", "Cone"]], drawShape, v => { drawShape = v; }));
      const sw = document.createElement("div");
      sw.className = "row";
      for (const c of INK) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sw" + (c === ink ? " on" : "");
        b.style.setProperty("--c", c);
        b.setAttribute("aria-label", "Colour " + c);
        b.addEventListener("click", () => { ink = c; renderToolOpts(); });
        sw.append(b);
      }
      box.append(sw, seg([[2, "Thin"], [4, "Medium"], [8, "Thick"]], inkW, v => { inkW = v; }));
      box.append(p(drawShape === "free" ? "Draw on the map. Everyone sees it." : "Drag out a spell area. It shows its size as you go."));
    } else if (tool === "fog") {
      box.append(seg([[true, "Reveal"], [false, "Hide"]], fogShow, v => { fogShow = v; }));
      box.append(seg([[false, "Brush"], [true, "Box"]], fogBox, v => { fogBox = v; }));
      if (!fogBox) box.append(seg([[1, "1 sq"], [3, "3 sq"], [5, "5 sq"]], fogBrush, v => { fogBrush = v; }));
      const sc = scene();
      if (sc && !sc.fog) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn primary small-btn";
        b.textContent = "Turn fog on for this scene";
        b.addEventListener("click", () => action("scene_edit", { sc: sc.id, fog: true }));
        box.append(p("Fog is off on this scene, so players see the whole map."), b);
      } else box.append(p("Paint squares to reveal or hide them. Players see hidden squares as black, and monsters there aren't shown to them."));
    } else if (tool === "walls") {
      box.append(seg([["wall", "Wall"], ["door", "Door"], ["lock", "Lock"], ["remove", "Remove"]], wallMode, v => { wallMode = v; wallPts = null; }));
      box.append(p({
        wall: "Click grid corners along a wall. Click the last corner again, press Enter or right-click to finish.",
        door: "Click the two ends of a door. Anyone can click a door to open or shut it.",
        lock: "Click a door to lock or unlock it. Players can't open locked doors (red padlock to you). They aren't told it's locked unless you right-click it and choose Show players it's locked (gold padlock).",
        remove: "Click a wall or door to take it away.",
      }[wallMode]));
      const sc = scene();
      if (sc && !sc.auto) box.append(p("Walls and doors stop the party's sight when <b>Reveal as the party explores</b> is on (Scenes tab)."));
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "btn danger small-btn";
      clear.textContent = "Remove every wall";
      clear.addEventListener("click", async () => { const sc0 = viewSc; if (await aceAsk.yes("Remove every wall and door on this scene?", { ok: "Remove", danger: true })) action("walls_clear", { sc: sc0 }); });
      box.append(clear);
    } else if (tool === "build") renderBuildOpts(box, p);
    else if (tool === "lib") renderLib(box, p);
    else if (tool === "script") renderTrigs(box, p);
    else if (tool === "ruler") {
      const drag = matchMedia("(pointer: coarse)").matches ? "Drag a finger" : "Drag";
      if (!isDm()) box.append(p(`${drag} to measure. Everyone here sees your ruler. Each square is ${per()} ${esc(unit())}.`));
      else {
        box.append(p(`${drag} to measure. Each square is ${per()} ${esc(unit())}.`));
        const lab = document.createElement("label");
        lab.className = "check small";
        lab.innerHTML = `<input type="checkbox"${rulerShare ? " checked" : ""}> Players see my ruler (off: only DMs do, so it can't give away what's in the fog)`;
        lab.querySelector("input").addEventListener("change", e => {
          rulerShare = e.target.checked;
          localStorage.setItem("ace-tt-ruler-share", rulerShare ? "1" : "0");
        });
        box.append(lab);
      }
    }
    else if (tool === "erase") box.append(p(isDm() ? "Drag over drawings to rub them out." : "Drag over your drawings to rub them out."));
    else if (tool === "ping") box.append(p(matchMedia("(pointer: coarse)").matches ? "Tap the map to make everyone look at a spot." : "Click to make everyone look at a spot. Alt+click pings with any tool."));
  }

  // ---- The Scripting tab: triggers -------------------------------------------------------------
  function trigSummary(tr) {
    const sc = scene(), t = tr.tok && sc.tokens.find(x => x.id === tr.tok);
    const when = tr.when === "use" ? `A player next to ${tr.tok ? (t ? t.name : "a token that's gone") : "it"} clicks it`
      : tr.tok ? `A player sees ${t ? t.name : "a token that's gone"}` : tr.when === "see" ? "A player sees it" : "A player steps in";
    const to = S.scenes.find(x => x.id === tr.to);
    const who = tr.who === "all" ? "everyone" : "them";
    const then = { tell: "tell me", text: `show ${who} a message`, scene: to ? `send ${tr.who === "all" ? "the party" : "them"} to ${to.name}` : "send them… (pick a scene)", reveal: "reveal hidden tokens in it", open: "open things", give: "give the party items", fight: "start a fight in 2D" }[tr.do];
    return `${when} → ${then}${tr.once ? ", once" : ""}`;
  }
  function renderTrigs(box, p) {
    const sc = scene();
    if (!sc) return;
    const list = sc.trig || [];
    if (list.length) {
      const ul = document.createElement("ul");
      ul.className = "tt-trigs";
      for (const tr of list) {
        const li = document.createElement("li");
        li.innerHTML = `<button type="button"><span>⚡ ${esc(tr.name)}${tr.used ? ' <span class="used">(gone off)</span>' : ""}</span><span class="sub">${esc(trigSummary(tr))}</span></button>`;
        li.querySelector("button").addEventListener("click", () => {
          const pos = tr.tok ? tokenById(tr.tok) : { x: tr.x + tr.w / 2, y: tr.y + tr.h / 2 };
          if (pos) centreOn(pos.x, pos.y);
          openTrigForm(tr);
        });
        ul.append(li);
      }
      box.append(ul);
    }
    box.append(p(list.length ? "Drag out another area, or click a token, to add one. Click one to change it."
      : "Drag out an area of squares, or click a token, to make a trigger: something that happens when a player's token steps in, or can see it."));
    box.append(p("Seeing works from any distance; walls and shut doors block it, and a token you've hidden can't be seen. Only you see triggers."));
  }
  function openTrigForm(tr) {
    const box = $("trigForm"), sc = scene(), isNew = !tr.id;
    const t = tr.tok && sc.tokens.find(x => x.id === tr.tok);
    const others = S.scenes.filter(x => x.id !== sc.id);
    const v = { name: tr.name || (t ? `${t.name} is seen` : "Trigger"), when: tr.when || (t ? "see" : "enter"), do: tr.do || "text",
      who: tr.who || "them", once: tr.once ?? true, text: tr.text || "", to: tr.to || "", ask: !!tr.ask, tgt: tr.tgt || null, items: tr.items || [], place: tr.place || "" };
    const items = S.items || [], places = (S.world && S.world.marks) || [];
    box.innerHTML = `<form class="win narrow" autocomplete="off">
      <div class="row between"><h2 style="margin:0">${isNew ? "New trigger" : "Trigger"}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <label class="field">Name<input name="name" maxlength="40" value="${esc(v.name)}"></label>
      <label class="field">When<select name="when">
        ${t ? "" : `<option value="enter"${v.when === "enter" ? " selected" : ""}>A player's token steps into it</option>`}
        <option value="see"${v.when === "see" ? " selected" : ""}>A player's token can see ${t ? esc(t.name) : "it"}</option>
        <option value="use"${v.when === "use" ? " selected" : ""}>Player interacts: clicks ${t ? esc(t.name) : "it"} from right next to it</option></select></label>
      <label class="field">Then<select name="do">
        <option value="text"${v.do === "text" ? " selected" : ""}>Show a message</option>
        <option value="scene"${v.do === "scene" ? " selected" : ""}>Send them to another scene</option>
        <option value="reveal"${v.do === "reveal" ? " selected" : ""}>Reveal the hidden tokens, props and walls ${t ? "in an area" : "in it"}</option>
        <option value="open"${v.do === "open" ? " selected" : ""}>Open doors, secret doors and hidden walls (a lever)</option>
        <option value="give"${v.do === "give" ? " selected" : ""}>Give the party items (a loot chest)</option>
        <option value="fight"${v.do === "fight" ? " selected" : ""}>Start a fight: everyone rolls and goes to the 2D map</option>
        <option value="tell"${v.do === "tell" ? " selected" : ""}>Just tell me</option></select></label>
      <div class="field" data-for="reveal open fight">Where<span class="small">${v.tgt ? `An area ${v.tgt.w} × ${v.tgt.h} at ${v.tgt.x + 1}, ${v.tgt.y + 1} <button type="button" class="link-btn" data-tgtclear>Use its own squares</button>` : t ? "Pick an area for it to work on" : "Its own squares"}</span>
        <button type="button" class="btn small-btn" data-tgtpick>${v.tgt ? "Pick another area" : "Pick an area somewhere else"}</button></div>
      <div class="field" data-for="give">Items${items.length ? `<div class="tt-itemchecks">${items.map(i => `<label class="check"><input type="checkbox" name="item" value="${i.id}"${v.items.includes(i.id) ? " checked" : ""}> ${esc(i.name)}${i.given ? " (the party has it)" : ""}</label>`).join("")}</div>`
        : `<span class="muted small">Make the items first, in the Items tab.</span>`}</div>
      <label class="field" data-for="text give open reveal fight">Message<textarea name="text" rows="4" maxlength="1000" placeholder="The floor gives way beneath you!">${esc(v.text)}</textarea></label>
      <label class="field" data-for="scene">Scene<select name="to">${others.length ? others.map(x => `<option value="${x.id}"${v.to === x.id ? " selected" : ""}>${esc(x.name)}</option>`).join("") : `<option value="">Make another scene first</option>`}</select></label>
      <label class="field" data-for="text scene open reveal fight">Who<select name="who">
        <option value="them"${v.who === "them" ? " selected" : ""}>The player who set it off</option>
        <option value="all"${v.who === "all" ? " selected" : ""}>Everyone on this map</option></select></label>
      ${places.length ? `<label class="field">Also show a world map place<select name="place"><option value="">No</option>${places.map(m => `<option value="${m.id}"${v.place === m.id ? " selected" : ""}>${esc(m.name)}${m.shown ? "" : " (hidden now)"}</option>`).join("")}</select>
        <span class="muted small">For a quest: when the NPC tells them where to go, the place shows up on their world map.</span></label>` : ""}
      <label class="check"><input type="checkbox" name="once"${v.once ? " checked" : ""}> Only the first time</label>
      <label class="check" title="It doesn't do anything by itself: you're told, have them roll, then right-click it to set it off or skip"><input type="checkbox" name="ask"${v.ask ? " checked" : ""}> Ask me first (they roll for it)</label>
      ${tr.used ? `<label class="check"><input type="checkbox" name="reset" checked> It's gone off: set it again</label>` : ""}
      <p class="muted small">You get told every time it goes off.</p>
      <div class="row"><button class="btn primary" type="submit">${isNew ? "Make it" : "Save"}</button>
        ${isNew ? "" : `<button type="button" class="btn danger" data-del>Delete</button>`}</div>
    </form>`;
    box.hidden = false;
    const form = box.querySelector("form"), F = form.elements;
    const show = () => form.querySelectorAll("[data-for]").forEach(el => { el.hidden = !el.dataset.for.split(" ").includes(F.do.value); });
    F.do.addEventListener("change", show);
    show();
    F.name.select();
    const collect = () => {
      const d = { name: F.name.value.trim(), do: F.do.value, who: F.who.value, once: F.once.checked, text: F.text.value, to: F.to.value || null,
        ask: F.ask.checked, tgt: v.tgt, items: [...form.querySelectorAll('[name="item"]:checked')].map(x => x.value) };
      if (F.when) d.when = F.when.value;
      if (F.place) d.place = F.place.value || null;
      return d;
    };
    form.addEventListener("click", e => {
      if (e.target.closest("[data-close]")) closeModal("trigForm");
      else if (e.target.closest("[data-del]")) { action("trig_del", { sc: sc.id, id: tr.id }); closeModal("trigForm"); }
      else if (e.target.closest("[data-tgtclear]")) openTrigForm({ ...tr, ...collect(), tgt: null });
      else if (e.target.closest("[data-tgtpick]")) {          // drag a box on the map, then the form comes back
        trigPick = { tr: { ...tr, ...collect() } };
        closeModal("trigForm");
        if (tool !== "script") setTool("script");
        note("Drag a box over what it should open or reveal. Esc to cancel.");
      }
    });
    form.addEventListener("submit", e => {
      e.preventDefault();
      const d = collect();
      if (F.reset && F.reset.checked) d.reset = true;
      if (isNew) action("trig_add", { sc: sc.id, trig: { ...d, ...(t ? { tok: t.id } : { x: tr.x, y: tr.y, w: tr.w, h: tr.h }) } });
      else action("trig_edit", { sc: sc.id, id: tr.id, trig: d });
      closeModal("trigForm");
    });
  }
  // Messages from triggers: the DM is told, players get a box to read.
  function showPops(s) {
    const list = s.pops || [], top = list.length ? list[list.length - 1].n : 0;
    if (popSeen < 0 || top < popSeen) { popSeen = top; return; }        // don't replay old ones when the page opens
    for (const p of list) {
      if (p.n <= popSeen) continue;
      if (p.dm) {
        note(`⚡ ${p.title}: ${p.text}`);
        FX.sound("buzz");
        if (p.at && p.sc) pings.push({ x: p.at[0], y: p.at[1], t: Date.now(), c: TRIG, sc: p.sc });
      } else {
        const box = $("popMsg");
        if (box.hidden) {
          box.innerHTML = `<div class="win narrow pop-msg"><div class="msgs"></div><button type="button" class="btn primary" data-close>OK</button></div>`;
          box.querySelector("[data-close]").addEventListener("click", () => closeModal("popMsg"));
          box.hidden = false;
        }
        box.querySelector(".msgs").insertAdjacentHTML("beforeend", `<h2>${esc(p.title)}</h2><p>${esc(p.text)}</p>`);
        box.querySelector("[data-close]").focus();
        FX.sound("flip");
      }
    }
    popSeen = top;
    redraw();
  }

  // ---- SRD 5.1 library (CC BY 4.0, srd/LICENSE.md): monsters to drop on the map, spells, conditions and items to look up
  const SRD = window.ACE_SRD || null;
  const SRD_KINDS = ["", "person", "goblin", "orc", "dwarf", "lizard", "hag", "vampire", "ogre", "skeleton", "zombie", "ghost", "demon", "angel",
    "dragon", "wolf", "cat", "bear", "boar", "horse", "rat", "bat", "bird", "snake", "spider", "beetle", "fish", "ooze", "shroom", "tree",
    "elemental", "golem", "aberration", "mimic"];
  const CR_BANDS = [["", "Any challenge"], ["0-0.5", "CR 0 to 1/2"], ["1-2", "CR 1 to 2"], ["3-5", "CR 3 to 5"], ["6-10", "CR 6 to 10"],
    ["11-16", "CR 11 to 16"], ["17-30", "CR 17 and up"]];
  let srdQ = "", srdCr = "", srdType = "", srdWaiting = false;
  let srdRollHp = localStorage.getItem("ace-tt-srd-hp") === "1", encSrd = localStorage.getItem("ace-tt-srd-enc") === "1";
  const srdData = () => (SRD && SRD.data) || null;
  function srdNeed(then) {                         // true once the data is here; otherwise starts loading it and calls then()
    if (!SRD) return false;
    if (SRD.data) return true;
    if (!srdWaiting) {
      srdWaiting = true;
      SRD.load().then(() => { srdWaiting = false; then(); },
        () => { srdWaiting = false; note("The SRD library didn't load. Check your connection and try again."); });
    }
    return false;
  }
  function condRule(c) {                         // the SRD's wording for a condition, as a tooltip ("" until the library has loaded)
    const d = srdData(), k = c === "exhausted" ? "exhaustion" : c;
    const x = d && d.conditions.find(y => y.id === k);
    return x ? x.txt.split("\n").slice(0, 3).join("\n") + "\n\n" : "";
  }
  function srdEntry(m) {                           // an SRD monster as a Tokens-tab entry (placeFromLib takes it like a saved one)
    return m ? { id: "srd:" + m.id, srd: m, name: m.n, c: m.c, size: m.size, mhp: m.hp, ac: m.ac, stats: { ...m.st }, model: m.model, hd: m.hd,
      speed: parseInt(m.st.speed, 10) || null } : null;
  }
  function srdRollHpOf(e) {                        // "2d6" hit dice plus Con for each die
    const n = parseInt(e.hd, 10), con = mod((e.stats.abil || [])[2] || 10);
    if (!n) return e.mhp;
    return Math.max(1, rollExpr(e.hd).total + con * n);
  }
  function srdMonsters(q, cr, type) {
    const d = srdData();
    if (!d) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), [lo, hi] = cr ? cr.split("-").map(Number) : [0, 99];
    const hits = d.monsters.filter(m => m.crn >= lo && m.crn <= hi && (!type || m.type === type) && words.every(w => (m.n + " " + m.t).toLowerCase().includes(w)));
    if (words.length) { const w = words.join(" "); hits.sort((a, b) => (b.n.toLowerCase().startsWith(w) - a.n.toLowerCase().startsWith(w)) || a.n.localeCompare(b.n)); }
    return hits;
  }
  const crLabel = m => `CR ${m.cr}`;
  function renderSrdLib(box, p) {
    if (!SRD) { box.append(p("The SRD library isn't on this page. Refresh it.")); return; }
    if (!srdNeed(() => { if (tool === "lib" && libCat === "srd") renderToolOpts(); })) { box.append(p("Opening the SRD library…")); return; }
    const d = srdData(), types = [...new Set(d.monsters.map(m => m.type))].sort();
    const f = document.createElement("div");
    f.className = "srd-find";
    f.innerHTML = `<input type="search" data-srd-q value="${esc(srdQ)}" placeholder="Search ${d.monsters.length} monsters: goblin, dragon, undead…" aria-label="Search SRD monsters">
      <div class="row"><select data-srd-cr aria-label="Challenge rating">${CR_BANDS.map(([v, l]) => `<option value="${v}"${v === srdCr ? " selected" : ""}>${l}</option>`).join("")}</select>
      <select data-srd-type aria-label="Creature type"><option value="">Any type</option>${types.map(t => `<option${t === srdType ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
    const grid = document.createElement("div");
    grid.className = "tt-lib srd-grid";
    const more = p("");
    const fill = () => {
      const list = srdMonsters(srdQ, srdCr, srdType), shown = list.slice(0, 60);
      grid.innerHTML = shown.map(m => `<div class="lt${libArm && libArm.id === "srd:" + m.id ? " on" : ""}" draggable="true" tabindex="0" data-id="srd:${m.id}" title="${esc(m.t)}">
        <span class="face" style="background-color:${esc(m.c)}">${esc(m.n.slice(0, 1))}</span><span class="nm">${esc(m.n)}</span>
        <span class="sub">${esc(crLabel(m))} · HP ${m.hp} · AC ${m.ac}${m.size > 1 ? ` · ${m.size}×${m.size}` : ""}</span>
        <button type="button" class="del info" data-srd-info="${m.id}" title="Read its stat block" aria-label="Read the ${esc(m.n)} stat block">i</button></div>`).join("");
      more.textContent = !list.length ? "Nothing matches. Try fewer words." : list.length > shown.length ? `Showing ${shown.length} of ${list.length}. Search to narrow it down.` : `${list.length} monster${list.length > 1 ? "s" : ""}.`;
    };
    f.querySelector("[data-srd-q]").addEventListener("input", ev => { srdQ = ev.target.value; fill(); });
    f.querySelector("[data-srd-cr]").addEventListener("change", ev => { srdCr = ev.target.value; fill(); });
    f.querySelector("[data-srd-type]").addEventListener("change", ev => { srdType = ev.target.value; fill(); });
    fill();
    box.append(f, grid, more);
    const opt = (txt, on, set) => {
      const l = document.createElement("label");
      l.className = "check small";
      l.innerHTML = `<input type="checkbox" ${on ? "checked" : ""}> ${txt}`;
      l.querySelector("input").addEventListener("change", ev => set(ev.target.checked));
      box.append(l);
    };
    opt("Roll each one's hit points (hit dice)", srdRollHp, v => { srdRollHp = v; localStorage.setItem("ace-tt-srd-hp", v ? "1" : "0"); });
    opt("Put them down hidden from players", libHidden, v => { libHidden = v; });
    box.append(p(libArm && libArm.srd ? `Click the map to put down ${esc(libArm.name)}. Right-click or Esc when you're done.`
      : "Click one, then click the map (as many as you like), or drag it on. They come with HP, AC and a stat block. The <b>i</b> opens the full stat block."));
    const credit = document.createElement("p");
    credit.className = "muted tiny";
    credit.innerHTML = `From the <a href="srd/LICENSE.md" target="_blank" rel="noopener">SRD 5.1</a> by Wizards of the Coast, CC BY 4.0.`;
    box.append(credit);
  }

  // The SRD book: anyone can look up spells, conditions and items; the DM also gets monsters
  let srdTab = "spells", srdSel = null, srdF = { q: "", lv: "", cls: "", rar: "" };
  const SRD_TABS = [["monsters", "Monsters"], ["spells", "Spells"], ["conditions", "Conditions"], ["gear", "Equipment"], ["magic", "Magic items"]];
  const ORD = n => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");
  const paras = t => String(t || "").split(/\n+/).filter(Boolean).map(x => `<p>${diceChips(esc(x), "")}</p>`).join("");
  function diceChips(html, label) {                // "2d6 + 3" in already-escaped text -> a roll button (stat block and SRD book)
    return html.replace(/\b(\d+d\d+(?:\s*[+-]\s*\d+)?)\b/g, x => `<button type="button" class="chip roll" data-dmg="${x.replace(/\s+/g, "")}" data-label="${esc(label || x)}">${x}</button>`);
  }
  function openSrd(tabName, id) {
    srdTab = tabName || srdTab;
    srdSel = id || null;
    $("srdBox").hidden = false;
    renderSrd();
  }
  function srdTabs() { return SRD_TABS.filter(([k]) => k !== "monsters" || isDm()); }
  function srdItems() {
    const d = srdData(), f = srdF, words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (x, extra) => words.every(w => (x.n + " " + (extra || "")).toLowerCase().includes(w));
    if (srdTab === "monsters") return srdMonsters(f.q, "", "");
    if (srdTab === "spells") return d.spells.filter(s => (f.lv === "" || s.lv === Number(f.lv)) && (!f.cls || s.cls.includes(f.cls)) && has(s, s.sch));
    if (srdTab === "magic") return d.magic.filter(m => (!f.rar || m.rar === f.rar) && has(m, m.cat));
    if (srdTab === "gear") return d.gear.filter(g => has(g, g.cat));
    return d.conditions.filter(c => has(c));
  }
  function srdSub(x) {
    if (srdTab === "monsters") return `${crLabel(x)} · ${x.type}`;
    if (srdTab === "spells") return x.lv ? `${ORD(x.lv)} level` : "Cantrip";
    if (srdTab === "magic") return x.rar || x.cat;
    if (srdTab === "gear") return [x.cat, x.cost].filter(Boolean).join(" · ");
    return "";
  }
  function renderSrd() {
    const box = $("srdBox");
    if (box.hidden) return;
    if (!SRD) { box.innerHTML = `<div class="win narrow"><p>The SRD library isn't on this page. Refresh it.</p><button type="button" class="btn" data-close>OK</button></div>`; return; }
    if (!srdNeed(renderSrd)) { box.innerHTML = `<div class="win narrow"><p>Opening the SRD library…</p></div>`; return; }
    const d = srdData(), tabs = srdTabs();
    if (!tabs.some(([k]) => k === srdTab)) srdTab = "spells";
    let filters = "";
    if (srdTab === "spells") {
      const cls = [...new Set(d.spells.flatMap(s => s.cls))].sort();
      filters = `<select data-f="lv" aria-label="Spell level"><option value="">Any level</option>${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<option value="${n}"${String(n) === srdF.lv ? " selected" : ""}>${n ? ORD(n) + " level" : "Cantrips"}</option>`).join("")}</select>
        <select data-f="cls" aria-label="Class"><option value="">Any class</option>${cls.map(c => `<option${c === srdF.cls ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>`;
    } else if (srdTab === "magic") {
      filters = `<select data-f="rar" aria-label="Rarity"><option value="">Any rarity</option>${["common", "uncommon", "rare", "very rare", "legendary"].map(r => `<option${r === srdF.rar ? " selected" : ""}>${r}</option>`).join("")}</select>`;
    }
    box.innerHTML = `<div class="win srd-win">
      <div class="row between"><h2 style="margin:0">SRD library</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="seg srd-tabs">${tabs.map(([k, l]) => `<button type="button" data-srd-tab="${k}" class="${k === srdTab ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="row srd-bar"><input type="search" data-f="q" value="${esc(srdF.q)}" placeholder="Search" aria-label="Search">${filters}</div>
      <div class="srd-cols"><ul class="srd-list" role="listbox"></ul><div class="srd-detail"></div></div>
      <p class="muted tiny srd-credit">${esc(d.attribution)}</p></div>`;
    srdFill();
  }
  function srdFill() {
    const box = $("srdBox"), ul = box.querySelector(".srd-list");
    if (!ul) return;
    const list = srdItems(), shown = list.slice(0, 400);
    if (!srdSel || !list.some(x => x.id === srdSel)) srdSel = list.length && innerWidth > 700 ? list[0].id : srdSel;
    ul.innerHTML = shown.map(x => `<li><button type="button" data-srd-id="${x.id}" class="${x.id === srdSel ? "on" : ""}"><b>${esc(x.n)}</b><span class="muted small">${esc(srdSub(x))}</span></button></li>`).join("")
      + (list.length ? "" : `<li class="muted small">Nothing matches.</li>`);
    srdShow();
  }
  function srdShow() {
    const box = $("srdBox"), el = box.querySelector(".srd-detail");
    if (!el) return;
    box.querySelectorAll("[data-srd-id]").forEach(b => b.classList.toggle("on", b.dataset.srdId === srdSel));
    const d = srdData(), x = srdSel && (d[srdTab] || []).find(y => y.id === srdSel);
    if (!x) { el.innerHTML = `<p class="muted">Pick something on the left.</p>`; return; }
    const dm = isDm(), give = `<div class="row">${dm ? `<button type="button" class="btn small-btn" data-srd-item>Add to party items</button><button type="button" class="btn primary small-btn" data-srd-item="give">Add and give to the party</button>` : ""}</div>`;
    if (srdTab === "monsters") {
      const st = x.st, ab = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
      el.innerHTML = `<h3>${esc(x.n)}</h3><p class="muted small">${esc(x.t)}</p>
        <p class="small"><b>AC</b> ${x.ac} · <b>HP</b> ${x.hp} (${esc(x.hd)}) · <b>Speed</b> ${esc(st.speed)}</p>
        <div class="stat-abil">${ab.map((a, i) => `<span>${a}<b>${st.abil[i]}</b><span>${sign(mod(st.abil[i]))}</span></span>`).join("")}</div>
        ${[["Saving throws", st.saves], ["Skills", st.skills], ["Senses", st.senses], ["Languages", st.langs]].filter(r => r[1]).map(([k, v]) => `<p class="small"><b>${k}</b> ${esc(v)}</p>`).join("")}
        <p class="small"><b>Challenge</b> ${esc(x.cr)} (${x.xp.toLocaleString()} XP)</p>
        ${st.traits ? `<div class="small srd-lines">${st.traits.split("\n").map(l => { const i = l.indexOf(":"); return `<p>${i > 0 && i < 60 ? `<b>${esc(l.slice(0, i))}.</b>${diceChips(esc(l.slice(i + 1)), l.slice(0, i))}` : diceChips(esc(l), "")}</p>`; }).join("")}</div>` : ""}
        <h4>Actions</h4><div class="small srd-lines">${st.actions.split("\n").map(l => { const m = l.match(/^(.*?)\s+([+-]\d+)\s+(\d+d\d+(?:[+-]\d+)?)\s+(\w+)\.\s*(.*)$/), c = l.indexOf(":");
          return m ? `<p><b>${esc(m[1])}.</b> <button type="button" class="chip roll" data-d20="${m[2]}" data-label="${esc(m[1])} attack">${m[2]} to hit</button> ${diceChips(esc(m[5]), m[1] + " damage")}</p>`
            : `<p>${c > 0 && c < 60 ? `<b>${esc(l.slice(0, c))}.</b>${diceChips(esc(l.slice(c + 1)), l.slice(0, c))}` : esc(l)}</p>`; }).join("")}</div>
        <div class="row"><button type="button" class="btn primary small-btn" data-srd-place>Put it on the map</button></div>
        <ul class="stat-rolls srd-rolls"></ul>`;
    } else if (srdTab === "spells") {
      const kind = x.lv ? `${ORD(x.lv)}-level ${x.sch.toLowerCase()}` : `${x.sch} cantrip`;
      el.innerHTML = `<h3>${esc(x.n)}</h3><p class="muted small">${esc(kind)}${x.rit ? " (ritual)" : ""}</p>
        <p class="small"><b>Casting time</b> ${esc(x.time)}<br><b>Range</b> ${esc(x.range)}<br><b>Components</b> ${esc(x.comp)}<br><b>Duration</b> ${x.conc ? "Concentration, " : ""}${esc(x.dur)}</p>
        <div class="srd-lines">${paras(x.txt)}</div>${x.hl ? `<p><b>At higher levels.</b></p><div class="srd-lines">${paras(x.hl)}</div>` : ""}
        <p class="muted small">${esc(x.cls.join(", "))}</p><ul class="stat-rolls srd-rolls"></ul>`;
    } else if (srdTab === "conditions") {
      el.innerHTML = `<h3>${esc(x.n)}</h3><ul class="srd-lines">${x.txt.split("\n").map(l => `<li>${esc(l)}</li>`).join("")}</ul>`;
    } else if (srdTab === "gear") {
      el.innerHTML = `<h3>${esc(x.n)}</h3><p class="muted small">${esc([x.cat, x.cost, x.wt ? x.wt + " lb" : ""].filter(Boolean).join(" · "))}</p>
        ${x.info ? `<p class="small">${esc(x.info)}</p>` : ""}${paras(x.txt)}${give}<ul class="stat-rolls srd-rolls"></ul>`;
    } else {
      el.innerHTML = `<h3>${esc(x.n)}</h3><p class="muted small">${esc([x.cat, x.rar, x.att ? "requires attunement" : ""].filter(Boolean).join(", "))}</p>
        <div class="srd-lines">${paras(x.txt)}</div>${give}<ul class="stat-rolls srd-rolls"></ul>`;
    }
    el.scrollTop = 0;
  }
  function srdAddItem(x, giveIt) {
    const name = x.n.slice(0, 40), text = [srdTab === "magic" ? [x.cat, x.rar, x.att ? "requires attunement" : ""].filter(Boolean).join(", ") : [x.cat, x.cost].filter(Boolean).join(", "),
      x.info || "", x.txt].filter(Boolean).join("\n\n").slice(0, 4000);
    const before = new Set(itemList().map(i => i.id));
    action("item_add", { item: { name, kind: "item", text } }, null);
    if (giveIt) {
      const wait = Date.now(), tick = setInterval(() => {
        const it = itemList().find(i => !before.has(i.id) && i.name === name);
        if (it) { clearInterval(tick); action("item_edit", { id: it.id, set: { given: true } }); }
        else if (Date.now() - wait > 8000) clearInterval(tick);
      }, 150);
    }
    note(giveIt ? `${name} given to the party (Items tab).` : `${name} added to the party's items, not given yet.`);
  }
  function srdRoll(label, txt) {
    const ul = $("srdBox").querySelector(".srd-rolls");
    if (!ul) return;
    ul.insertAdjacentHTML("afterbegin", `<li class="new"><b>${txt.total}</b> ${esc(label)} <span class="muted small">${esc(txt.detail)}</span></li>`);
    [...ul.children].slice(5).forEach(li => li.remove());
    [...ul.children].slice(1).forEach(li => li.classList.remove("new"));
  }
  function initSrd() {
    const box = $("srdBox");
    $("srdBtn").addEventListener("click", () => openSrd());
    box.addEventListener("click", e => {
      if (e.target === box || e.target.closest("[data-close]")) return closeModal("srdBox");
      const t = e.target.closest("[data-srd-tab]");
      if (t) { srdTab = t.dataset.srdTab; srdSel = null; srdF = { ...srdF, lv: "", cls: "", rar: "" }; return renderSrd(); }
      const pick = e.target.closest("[data-srd-id]");
      if (pick) { srdSel = pick.dataset.srdId; return srdShow(); }
      const d = srdData(), x = d && srdSel && (d[srdTab] || []).find(y => y.id === srdSel);
      if (!x) return;
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.srdPlace != null) {
        closeModal("srdBox");
        libCat = "srd"; libArm = srdEntry(x);
        setTool("lib");
        return;
      }
      if (b.dataset.srdItem != null) return srdAddItem(x, b.dataset.srdItem === "give");
      if (b.dataset.d20 != null) {
        const r = 1 + Math.floor(Math.random() * 20), n = Number(b.dataset.d20);
        return srdRoll(b.dataset.label, { total: r + n, detail: `${r} ${sign(n)}` });
      }
      if (b.dataset.dmg) { const r = rollExpr(b.dataset.dmg); return srdRoll(b.dataset.label, { total: r.total, detail: `${b.dataset.dmg}: ${r.detail}` }); }
    });
    box.addEventListener("input", e => { const k = e.target.dataset.f; if (k) { srdF[k] = e.target.value; srdFill(); } });
    box.addEventListener("change", e => { const k = e.target.dataset.f; if (k && k !== "q") { srdF[k] = e.target.value; srdFill(); } });
  }

  // ---- NPC generator (npcgen.js): roll one, save it to the NPCs list, put it on the map -----------
  function openNpcGen(spot = null, entry = null) {
    if (!window.AceNpc || !isDm()) return;
    voiceOn = null;
    $("voicePop").hidden = true;
    const ctx = {
      box: $("npcGen"), esc, isDm, note, spot, assetUrl,
      lib: () => S.lib || [],
      send: (type, data) => new Promise(ok => {
        if (!socket || (S && S.look)) { action(type, data); return ok(null); }
        socket.timeout(15000).emit("action", { type, ...data }, (err, res) => {
          if (err) note("The server didn't answer. Check your connection and try again.");
          else if (res && res.error) note(res.error);
          ok(err ? null : res);
        });
      }),
      place: (e, p, i) => {
        const sc = scene();
        if (!sc || !e) return;
        if (p) return placeFromLib(e, p);
        if (i != null) {                          // several at once: a row in the middle of the screen
          const cx = cam.x + (viewport.clientWidth - panelW()) / 2 / cam.z, cy = cam.y + viewport.clientHeight / 2 / cam.z;
          return placeFromLib(e, { x: cx + i, y: cy });
        }
        libCat = "npc";
        if (tool !== "lib") setTool("lib");
        libArm = libFind(e.id) || e;
        renderToolOpts();
        redraw();
        note(`Click the map to put down ${e.name}. Right-click or Esc when you're done.`);
      },
    };
    if (entry) window.AceNpc.edit(ctx, entry);
    else window.AceNpc.open(ctx);
  }

  // ---- The Tokens tab ---------------------------------------------------------------------------
  function libEntries(cat) {
    if (cat !== "players") return (S.lib || []).filter(e => e.cat === cat).sort((a, b) => a.name.localeCompare(b.name));
    return Object.entries(S.names).filter(([q]) => !S.dms.includes(q))
      .map(([q, n]) => ({ id: "p:" + q, pid: q, name: n, c: colourOf(q), size: 1 }));
  }
  const libFind = id => id.startsWith("srd:") ? srdEntry(SRD && SRD.monster(id.slice(4))) : libEntries(id.startsWith("p:") ? "players" : (S.lib.find(e => e.id === id) || {}).cat || "").find(e => e.id === id);
  function libSpot(sc, e, p) {
    const n = Math.max(1, e.size || 1), half = n > 1 ? (n - 1) / 2 : 0;
    return { x: Math.max(0, Math.min(sc.cols - n, Math.floor(p.x - half))), y: Math.max(0, Math.min(sc.rows - n, Math.floor(p.y - half))) };
  }
  function placeFromLib(e, p) {
    const sc = scene();
    if (!sc || !e) return;
    const { x, y } = libSpot(sc, e, p);
    if (e.pid) {                                   // a player's token: move theirs here, or make one
      const t = sc.tokens.find(t => t.owner === e.pid || (charById(t.char) || {}).owner === e.pid);
      if (t) { action("tok_move", { sc: sc.id, id: t.id, x, y }); t.x = x; t.y = y; }
      else action("tok_add", { sc: sc.id, tok: { name: e.name, owner: e.pid, c: e.c, size: 1, x, y } });
      redraw();
      return;
    }
    // number them: Bandit, Bandit 2... counting ones still on their way to the server
    const k = sc.id + "|" + e.name, sent = libSent.get(k);
    const same = Math.max(sc.tokens.filter(t => t.name.replace(/\s+\d+$/, "") === e.name).length, sent && Date.now() - sent.t < 3000 ? sent.n : 0);
    libSent.set(k, { n: same + 1, t: Date.now() });
    const tok = { name: same ? `${e.name} ${same + 1}` : e.name, c: e.c, size: e.size || 1, x, y, hp: e.mhp ?? null, mhp: e.mhp ?? null, ac: e.ac ?? null, init: e.init ?? null };
    for (const k of ["sight", "aura", "speed", "elev", "ac2", "img", "voice", "npc", "icon"]) if (e[k] != null && e[k] !== "") tok[k] = e[k];
    tok.stats = e.stats || statsOf(e.name);
    if (e.model) tok.model = e.model;
    if (e.srd && srdRollHp) tok.hp = tok.mhp = srdRollHpOf(e);
    if (!tok.stats) delete tok.stats;
    else if (tok.speed == null) tok.speed = parseInt(tok.stats.speed, 10) || null;
    if (libHidden) tok.hidden = true;
    action("tok_add", { sc: sc.id, tok });
  }

  // ---- Random encounters: party level + difficulty -> a fair group from the ready enemies ------
  const CR_XP = { "0": 10, "1/8": 25, "1/4": 50, "1/2": 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900,
    11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000 };
  const ENC_XP = [[25, 50, 75, 100], [50, 100, 150, 200], [75, 150, 225, 400], [125, 250, 375, 500], [250, 500, 750, 1100], [300, 600, 900, 1400],
    [350, 750, 1100, 1700], [450, 900, 1400, 2100], [550, 1100, 1600, 2400], [600, 1200, 1900, 2800], [800, 1600, 2400, 3600], [1000, 2000, 3000, 4500],
    [1100, 2200, 3400, 5100], [1250, 2500, 3800, 5700], [1400, 2800, 4300, 6400], [1600, 3200, 4800, 7200], [2000, 3900, 5900, 8800],
    [2100, 4200, 6300, 9500], [2400, 4900, 7300, 10900], [2800, 5700, 8500, 12700]];
  const ENC_DIFFS = [["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"], ["deadly", "Deadly"]];
  const encMult = n => n <= 1 ? 1 : n === 2 ? 1.5 : n <= 6 ? 2 : n <= 10 ? 2.5 : n <= 14 ? 3 : 4;
  const encCfg = () => Object.assign({ lvl: 1, diff: "medium", size: 0 }, S.enc || {});
  function encParty() {
    const c = encCfg();
    if (c.size) return c.size;
    const sc = scene(), on = sc ? sc.tokens.filter(t => t.owner || t.char).length : 0;
    return Math.max(1, on || Object.keys(S.names).filter(q => !S.dms.includes(q)).length || 4);
  }
  const encLabel = () => { const c = encCfg(); return `${(ENC_DIFFS.find(d => d[0] === c.diff) || ENC_DIFFS[1])[1].toLowerCase()}, ${encParty()} × level ${c.lvl}`; };
  function crXp(e) {
    const st = e.stats || statsOf(e.name);
    const cr = st && String(st.cr || "").trim().split(/\s/)[0];
    return cr != null && CR_XP[cr] != null ? CR_XP[cr] : null;
  }
  function rollEncounter() {
    const c = encCfg(), n = encParty(), row = ENC_XP[Math.max(0, Math.min(19, c.lvl - 1))], di = Math.max(0, ENC_DIFFS.findIndex(d => d[0] === c.diff));
    const lo = row[di] * n, hi = (di < 3 ? row[di + 1] : row[3] * 1.6) * n;
    let pool = (S.lib || []).filter(e => (e.cat === "enemy" || e.cat === "boss") && crXp(e) > 10).map(e => ({ e, xp: crXp(e) }));
    if (encSrd) {                                  // the whole SRD bestiary, leaving out anything too strong on its own
      if (!srdNeed(() => note("SRD monsters loaded. Roll again."))) { note("Loading the SRD monsters…"); return null; }
      pool = srdData().monsters.filter(m => m.xp > 10 && m.xp <= hi / 2).map(m => ({ e: srdEntry(m), xp: m.xp }));
    }
    if (!pool.length) { note("No enemies with a challenge rating in the Tokens tab. Add some with stat blocks first."); return null; }
    const score = g => { const cnt = g.reduce((a, x) => a + x.n, 0); return g.reduce((a, x) => a + x.xp * x.n, 0) * encMult(cnt); };
    const fits = [];
    let best = null, bestD = Infinity;
    for (let i = 0; i < 400; i++) {
      const a = pool[Math.floor(Math.random() * pool.length)];
      const g = [{ ...a, n: 1 }];
      if (pool.length > 1 && Math.random() < 0.45) {         // sometimes a leader plus their minions
        const kin = encSrd ? pool.filter(x => x.e.srd.type === a.e.srd.type) : pool;   // SRD groups stick to one creature type
        const b = kin[Math.floor(Math.random() * kin.length)];
        if (b.e.id !== a.e.id) g.push({ ...b, n: 1 + Math.floor(Math.random() * 4) });
      }
      g[0].n = 1 + Math.floor(Math.random() * (g.length > 1 ? 2 : 8));
      const v = score(g), cnt = g.reduce((t, x) => t + x.n, 0);
      if (cnt > 12) continue;
      if (v >= lo && v < hi) fits.push(g);
      const d = v < lo ? lo - v : v >= hi ? v - hi : 0;
      if (d < bestD) { bestD = d; best = g; }
    }
    const g = fits.length ? fits[Math.floor(Math.random() * fits.length)] : best;
    if (!fits.length) note("Nothing on your enemy list fits that exactly, so this is the closest.");
    return g;
  }
  function dropEncounter(g, p, label) {
    const sc = scene();
    if (!sc || !g) return;
    const T = tilesOf(rawScene()), drawn = /[^.?]/.test(T), taken = new Set();
    for (const t of sc.tokens) for (let dx = 0; dx < (t.size || 1); dx++) for (let dy = 0; dy < (t.size || 1); dy++) taken.add((t.x + dx) + "," + (t.y + dy));
    const okCell = (x, y) => inScene(sc, x, y) && !taken.has(x + "," + y) && (!drawn || "fogd".includes(T[y * sc.cols + x]));
    const cx = Math.floor(p.x), cy = Math.floor(p.y), spots = [];
    for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) === r) spots.push([cx + dx, cy + dy]);
    }
    const names = [];
    for (const { e, n } of g) {
      for (let i = 0; i < n; i++) {
        const k = Math.max(1, e.size || 1);
        const at = spots.find(([x, y]) => { for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) if (!okCell(x + a, y + b)) return false; return true; });
        if (!at) continue;
        for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) taken.add((at[0] + a) + "," + (at[1] + b));
        placeFromLib(e, { x: at[0] + (k - 1) / 2, y: at[1] + (k - 1) / 2 });
      }
      names.push(n > 1 ? `${n} × ${e.name}` : e.name);
    }
    note(`Encounter (${label || encLabel()}): ${names.join(", ")}`);
  }
  function renderEncounter(box, p) {
    const c = encCfg(), wrap = document.createElement("div");
    wrap.className = "tt-enc";
    wrap.innerHTML = `<h4 style="margin:6px 0 2px">🎲 Random encounter</h4>
      <div class="row"><label class="small">Party level <input type="number" min="1" max="20" value="${c.lvl}" class="num" data-lvl></label>
      <label class="small">Players <input type="number" min="0" max="12" value="${c.size || ""}" placeholder="${encParty()}" class="num" data-size title="Leave empty to count the players' tokens on this map"></label></div>`;
    const set = d => action("enc_set", d);
    wrap.querySelector("[data-lvl]").addEventListener("change", ev => set({ lvl: ev.target.value }));
    wrap.querySelector("[data-size]").addEventListener("change", ev => set({ size: ev.target.value || 0 }));
    wrap.append(seg(ENC_DIFFS, c.diff, v => { S.enc = { ...c, diff: v }; set({ diff: v }); }));
    const all = document.createElement("label");
    all.className = "check small";
    all.innerHTML = `<input type="checkbox" ${encSrd ? "checked" : ""}> Pick from every SRD monster, not just my list`;
    all.querySelector("input").addEventListener("change", ev => { encSrd = ev.target.checked; localStorage.setItem("ace-tt-srd-enc", encSrd ? "1" : "0"); renderToolOpts(); });
    wrap.append(all);
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn primary small-btn";
    b.textContent = libArm && libArm.enc ? "Click the map to drop them (Esc to cancel)" : "Roll an encounter";
    b.addEventListener("click", () => {
      const g = rollEncounter();
      if (!g) return;
      const lead = g[0].e;
      libArm = { id: "enc", enc: g, name: g.map(x => (x.n > 1 ? x.n + " × " : "") + x.e.name).join(", "), c: lead.c, size: lead.size || 1 };
      renderToolOpts(); redraw();
    });
    wrap.append(b);
    if (libArm && libArm.enc) wrap.append(p(`${libArm.built ? "Built" : "Rolled"}: ${esc(libArm.name)}. Click where they should be, or roll again.`));
    else wrap.append(p(encSrd ? "Picks from the SRD monsters (one creature type a fight). You can also right-click an empty square." : "Uses the enemies and bosses on your list that have a challenge rating. You can also right-click an empty square."));
    box.append(wrap);
  }
  // ---- Encounter builder hooks (the builder itself is encounter.js) ---------------------------
  window.aceTT = {
    get state() { return S; },
    action, note, esc, scene, isDm, statsOf, closeModal, assetUrl,
    MONSTERS, CR_XP, ENC_XP,
    get hidden() { return libHidden; }, set hidden(v) { libHidden = !!v; },
    /** Arm a group [{ e, n }] so the next click on the map drops it (e is a Tokens-tab style entry). */
    arm(g, name, label) {
      const lead = g[0].e;
      if (tool !== "lib") setTool("lib");
      libArm = { id: "enc", enc: g, name, label, built: true, c: lead.c, size: lead.size || 1 };
      renderToolOpts(); redraw();
    },
    drop: (g, p, label) => dropEncounter(g, p, label),
    viewCentre: () => ({ x: cam.x + (viewport.clientWidth - panelW()) / 2 / cam.z, y: cam.y + viewport.clientHeight / 2 / cam.z }),
  };
  function renderLib(box, p) {
    const sc = scene();
    if (!sc) return;
    const keep = box.scrollTop;
    box.append(seg(LIB_TABS, libCat, v => { libCat = v; libArm = null; }));
    if (libCat === "srd") { renderSrdLib(box, p); box.scrollTop = keep; return; }
    if (window.AceNpc && libCat !== "players") {
      const g = document.createElement("button");
      g.type = "button";
      g.className = "btn small-btn npc-gen-btn";
      g.textContent = "🎲 NPC generator";
      g.title = "Roll up an NPC: name, race, quirk, what they want, a secret and a portrait";
      g.addEventListener("click", () => openNpcGen());
      box.append(g);
    }
    const list = libEntries(libCat);
    const grid = document.createElement("div");
    grid.className = "tt-lib";
    for (const e of list) {
      const b = document.createElement("div");
      b.className = "lt" + (libArm && libArm.id === e.id ? " on" : "");
      b.draggable = true;
      b.tabIndex = 0;
      b.dataset.id = e.id;
      if (e.npc) b.title = `${e.name}: ${e.npc.motive || ""}. Right-click to open it in the NPC generator.`;
      const onMap = e.pid && sc.tokens.some(t => t.owner === e.pid || (charById(t.char) || {}).owner === e.pid);
      const pic = e.img ? `background-image:url('${assetUrl(e.img)}');` : "";
      const sub = e.pid ? (onMap ? "On this map" : "Not on this map") : e.npc && window.AceNpc ? window.AceNpc.summary(e.npc) : [e.mhp != null ? `HP ${e.mhp}` : "", e.ac != null ? `AC ${e.ac}` : "", e.size > 1 ? `${e.size}×${e.size}` : ""].filter(Boolean).join(" · ");
      b.innerHTML = `<span class="face" style="background-color:${esc(e.c || "#6b7280")};${pic}">${e.img ? "" : esc(e.name.slice(0, 1).toUpperCase())}</span>
        <span class="nm">${esc(e.name)}</span><span class="sub">${esc(sub)}</span>
        ${e.pid ? "" : `<button type="button" class="del" title="Take it off the list" aria-label="Take ${esc(e.name)} off the list">✕</button>`}`;
      grid.append(b);
    }
    box.append(grid);
    if (!list.length) box.append(p(libCat === "players" ? "Players show up here once they've opened the campaign link." : "Nothing here yet. Put a token on the map, select it, then save it here."));
    if (libCat !== "players") {
      const l = document.createElement("label");
      l.className = "check small";
      l.innerHTML = `<input type="checkbox" ${libHidden ? "checked" : ""}> Put them down hidden from players`;
      l.querySelector("input").addEventListener("change", ev => { libHidden = ev.target.checked; });
      box.append(l);
      const r = document.createElement("div");
      r.className = "row";
      const t = sel && tokenById(sel);
      const save = document.createElement("button");
      save.type = "button";
      save.className = "btn small-btn";
      save.disabled = !t || !!(t.owner || t.char);
      save.textContent = t && !save.disabled ? `Save ${t.name} here` : "Save the selected token here";
      save.title = "Select a monster or NPC on the map, then save it to this list to use again";
      save.addEventListener("click", () => { if (t) action("lib_add", { sc: sc.id, id: t.id, cat: libCat }); });
      const make = document.createElement("button");
      make.type = "button";
      make.className = "btn small-btn";
      make.textContent = "Make a new token";
      make.addEventListener("click", () => openTokenForm());
      r.append(save, make);
      box.append(r);
      renderEncounter(box, p);
      const eb = document.createElement("button");
      eb.type = "button";
      eb.className = "btn small-btn";
      eb.textContent = "⚔️ Encounter builder";
      eb.title = "Pick monsters, see how hard the fight is for your party, then drop it on the map";
      eb.addEventListener("click", () => window.aceEncounter && window.aceEncounter.open());
      box.append(eb);
    }
    box.append(p(libArm && !libArm.enc ? `Click the map to put down ${esc(libArm.name)}. Right-click or Esc when you're done.`
      : libCat === "players" ? "Drag a player onto the map. If they already have a token here, it moves there."
      : "Drag one onto the map, or click it and then click the map (as many times as you like)."));
    box.scrollTop = keep;
  }
  function libSignature() {
    const sc = scene();
    return JSON.stringify([S.lib, S.enc, S.names, S.dms, sel, sc && sc.id, sc && sc.tokens.map(t => t.owner || (t.char ? "c" : ""))]);
  }
  function initLib() {
    const box = $("toolOpts");
    box.addEventListener("click", e => {
      const card = e.target.closest(".tt-lib .lt");
      if (!card) return;
      const en = libFind(card.dataset.id);
      if (!en) return;
      if (e.target.closest(".del")) {
        aceAsk.yes(`Take ${en.name} off the list? Tokens already on the map stay.`, { ok: "Take off" }).then(y => { if (y) action("lib_del", { id: en.id }); });
        return;
      }
      libArm = libArm && libArm.id === en.id ? null : en;
      renderToolOpts();
      redraw();
    });
    box.addEventListener("contextmenu", e => {
      const card = e.target.closest(".tt-lib .lt"), en = card && libFind(card.dataset.id);
      if (!en || !en.npc) return;
      e.preventDefault();
      openNpcGen(null, en);
    });
    box.addEventListener("keydown", e => {
      const card = e.target.closest && e.target.closest(".tt-lib .lt");
      if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); card.click(); }
    });
    box.addEventListener("dragstart", e => {
      const card = e.target.closest && e.target.closest(".tt-lib .lt");
      if (!card) return;
      e.dataTransfer.setData("text/x-ace-lib", card.dataset.id);
      e.dataTransfer.effectAllowed = "copy";
    });
    viewport.addEventListener("dragover", e => {
      if (e.dataTransfer && [...e.dataTransfer.types].includes("text/x-ace-lib")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }
    });
    viewport.addEventListener("drop", e => {
      const id = e.dataTransfer && e.dataTransfer.getData("text/x-ace-lib");
      if (!id || !isDm()) return;
      e.preventDefault();
      placeFromLib(libFind(id), worldPt(e));
    });
  }

  // ---- Selected token(s) ----------------------------------------------------------------------
  function renderBuildOpts(box, p) {
    const sc = scene();
    if (!sc) return;
    const btn = (label, cls, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = cls;
      b.innerHTML = label;
      b.addEventListener("click", fn);
      return b;
    };
    const row = () => { const r = document.createElement("div"); r.className = "row"; return r; };
    const ur = row();
    const ub = btn("↶ Undo", "btn small-btn", () => undoRedo(false)), rb = btn("↷ Redo", "btn small-btn", () => undoRedo(true));
    ub.title = "Undo (Ctrl+Z)";
    rb.title = "Redo (Ctrl+Y)";
    ub.disabled = !undoStack.length;
    rb.disabled = !redoStack.length;
    ur.append(ub, rb);
    box.append(ur);
    const modes = seg([["room", "Room"], ["brush", "Brush"], ["erase", "Erase"], ["door", "Door"], ["prop", "Props"], ["link", "Stairs"], ["label", "Label"], ["spawn", "Spawn"]],
      build.mode, v => { build.mode = v; });
    modes.classList.add("tt-modes");                    // two rows, so none get cut off
    box.append(modes);
    if (build.mode === "room" || build.mode === "brush") {
      const r = row();
      r.classList.add("tt-swatches");
      for (const [t, name, c] of TILE_INFO) {
        const b = btn(`<i style="background:${c}"></i>${name}`, "tt-swatch" + (build.tile === t ? " on" : ""), () => { build.tile = t; renderToolOpts(); });
        r.append(b);
      }
      box.append(r);
      const l = document.createElement("label");
      l.className = "check small";
      l.title = "Walls go where what you paint meets rock. Turn this off for open ground: fields, a pond, a forest";
      l.innerHTML = `<input type="checkbox" ${build.walls ? "checked" : ""}> Walls round it`;
      l.querySelector("input").addEventListener("change", e => { build.walls = e.target.checked; });
      box.append(l);
    }
    if (build.mode === "brush" || build.mode === "erase") {
      const r = row();
      r.append(Object.assign(document.createElement("span"), { className: "muted small", textContent: "Size" }),
        seg([[1, "1"], [2, "2"], [3, "3"], [5, "5"]], build.brush, v => { build.brush = v; }));
      box.append(r);
    }
    if (build.mode === "prop") {
      const grid = document.createElement("div");
      grid.className = "tt-props";
      for (const [k, name] of PROP_INFO) {
        const b = document.createElement("button");
        b.type = "button";
        b.title = name;
        b.className = build.prop === k ? "on" : "";
        const cv = document.createElement("canvas");
        cv.width = cv.height = 64;
        const g = cv.getContext("2d");
        g.fillStyle = PAPER; g.fillRect(0, 0, 64, 64);
        g.setTransform(64, 0, 0, 64, 0, 0);
        paintProp(g, { k, x: 0, y: 0, r: 0 });
        b.append(cv, Object.assign(document.createElement("span"), { textContent: name }));
        b.addEventListener("click", () => { build.prop = k; renderToolOpts(); });
        grid.append(b);
      }
      box.append(grid);
      const r = row();
      r.append(btn("Turn (R)", "btn small-btn", () => { build.rot = (build.rot + 1) % 4; redraw(); }));
      box.append(r);
      const hid = document.createElement("label");
      hid.className = "check";
      hid.title = "Players don't see it, and hidden stairs don't go anywhere, until you or a trigger reveal it";
      hid.innerHTML = `<input type="checkbox"${build.hidden ? " checked" : ""}> Hidden (it can go under another prop, like stairs under a rug)`;
      hid.querySelector("input").addEventListener("change", e => { build.hidden = e.target.checked; redraw(); });
      box.append(hid);
    }
    if (build.mode === "door") box.append(seg([[false, "Door"], [true, "Secret door"]], build.secret, v => { build.secret = v; }));
    if (build.mode === "spawn") box.append(p("Drag a box where the party arrives when you send them to this scene (Show to players, a link or a trigger). Right-click to take it away."));
    { const sc = scene(); spawnShown = !!(sc && sc.spawn); if (sc && !sc.spawn) box.append(p("⚠ This map has no player spawn yet. Pick <b>Spawn</b> and drag where the party should arrive.")); }
    if (build.mode === "label") {
      const l = document.createElement("label");
      l.className = "check small";
      l.innerHTML = `<input type="checkbox" ${build.dmLabel ? "checked" : ""}> Only I can see it`;
      l.querySelector("input").addEventListener("change", e => { build.dmLabel = e.target.checked; });
      box.append(l);
    }
    box.append(p({
      room: "Drag out a room. Walls go round it by themselves (untick Walls round it for open ground), and rooms that touch join up. Right-drag to dig it back out.",
      brush: "Paint corridors, pools or a river. Turn off Walls round it for open ground like fields and ponds. Right-drag rubs out.",
      erase: "Drag to rub squares back out to solid rock.",
      door: build.secret ? "Players see plain wall where a secret door is, until you click it with Door picked to reveal it."
        : "Click a square in a gap between walls to put a door there, and click it again to take it away. Click a secret door to reveal it.",
      link: "Click stairs (or any prop) to choose which scene it leads to. Click it with the select tool to take the party there.",
      prop: "Click a square to put it there. Click a prop to take it away. T turns it.",
      label: "Click to add a label. Click a label to change it, or right-click to take it away.",
    }[build.mode] + " Alt+middle-click picks what's on a square."));
    // random maps and pictures
    const r = row();
    const kind = document.createElement("select");
    kind.innerHTML = [["dungeon", "Dungeon"], ["forest", "Forest"], ["house", "House"]]
      .map(([v, n]) => `<option value="${v}" ${build.kind === v ? "selected" : ""}>${n}</option>`).join("");
    kind.addEventListener("change", () => { build.kind = kind.value; renderToolOpts(); });
    const size = document.createElement("select");
    size.innerHTML = [["", `This size (${sc.cols} × ${sc.rows})`], ["24x16", "Small (24 × 16)"], ["36x24", "Medium (36 × 24)"], ["50x34", "Large (50 × 34)"]]
      .map(([v, n]) => `<option value="${v}" ${build.size === v ? "selected" : ""}>${n}</option>`).join("");
    size.addEventListener("change", () => { build.size = size.value; });
    r.append(kind, size);
    box.append(r);
    const make = btn("Make a random map", "btn small-btn", async () => {
      const sc = scene();
      const [cols, rows] = build.size ? build.size.split("x").map(Number) : [sc.cols, sc.rows];
      if (cols < 12 || rows < 10) return note("Make the scene at least 12 × 10 squares first.");
      if ((/[^.]/.test(sc.tiles || "") || (sc.props || []).length) && !await aceAsk.yes("Swap the map you've drawn for a new one?", { ok: "Swap" })) return;
      const m = makeMap(build.kind, cols, rows);
      setMap(sc, { sc: sc.id, tiles: m.tiles, wl: m.wl, props: m.props, locked: m.locked, labels: true, cols, rows }, "the random map");
    });
    const gen = document.createElement("div");
    gen.className = "tt-gen";
    const SLIDERS = {
      dungeon: [["rooms", "Rooms"], ["traps", "Traps"], ["locked", "Locked doors"], ["secret", "Secret doors"], ["treasure", "Treasure"], ["water", "Pools and pits"], ["clutter", "Clutter"]],
      forest: [["trees", "Trees"], ["water", "Ponds"], ["traps", "Traps"], ["treasure", "Treasure"], ["clutter", "Rocks"]],
      house: [["locked", "Locked doors"], ["secret", "Secret doors"], ["traps", "Traps"], ["treasure", "Treasure"], ["clutter", "Furniture"], ["trees", "Garden"]],
    }[build.kind] || [];
    const AMOUNT = ["None", "A few", "Some", "Lots"];
    for (const [k, name] of SLIDERS) {
      const l = document.createElement("label");
      const low = k === "rooms" ? ["Fewest", "Fewer", "Normal", "Lots"] : k === "trees" ? ["Sparse", "Light", "Normal", "Dense"] : AMOUNT;
      l.innerHTML = `<span>${name}</span><input type="range" min="0" max="3" step="1" value="${build.gen[k]}"><b>${low[build.gen[k]]}</b>`;
      const inp = l.querySelector("input"), out = l.querySelector("b");
      inp.addEventListener("input", () => { build.gen[k] = +inp.value; out.textContent = low[+inp.value]; });
      gen.append(l);
    }
    box.append(gen, make, p("Only you can see the traps and which doors are locked. Players find out the hard way."));
    if (window.ACEGen) {                     // gen/core.js: whole dungeons, towns and wilds, with monsters, loot and triggers
      const g = btn("✨ Generate a dungeon, town or wilderness…", "btn primary small-btn", () => openGenerator());
      g.style.marginTop = "4px";
      box.append(g);
    }
    const r2 = row();
    r2.append(btn("Import a map picture", "btn small-btn", () => importMap(sc)));
    if (sc.img) r2.append(btn("Take the picture off", "btn small-btn", () => action("scene_img", { sc: sc.id, src: "" })));
    r2.append(btn("Clear what I've drawn", "btn danger small-btn", () => {
      const sc = scene();
      aceAsk.yes("Clear the floors, props and labels you've drawn on this scene? (Ctrl+Z brings them back.)", { ok: "Clear", danger: true }).then(y => y && setMap(sc, { sc: sc.id, tiles: ".".repeat(sc.cols * sc.rows), wl: "1".repeat(sc.cols * sc.rows), props: [], locked: [], labels: true }, "clearing the map"));
    }));
    box.append(r2);
    if (!sc.fog || !sc.auto) {
      box.append(p("Turn on fog to have the walls you draw hide the rest of the map until the party explores it."),
        btn("Turn on fog and exploring", "btn small-btn", () => action("scene_edit", { sc: sc.id, fog: true, auto: true })));
    }
  }

  // ---- Portraits: upload one, drop one on a token, or find a free one online -------------------------
  async function setPicture(t, file) {
    try { action("tok_img", { sc: viewSc, id: t.id, src: (await shrink(file, 256, true)).url }); }
    catch { note("That picture couldn't be used. Try a PNG or JPG."); }
  }
  const COMMONS = "https://commons.wikimedia.org/w/api.php";
  function openPicFind(t) {
    const box = $("picFind");
    box.innerHTML = `<div class="win wide"><div class="row between"><h2 style="margin:0">Find a picture for ${esc(t.name)}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <form class="row" data-search><input name="q" maxlength="80" value="${esc(t.name)}" placeholder="dwarf portrait, goblin, wizard…" style="flex:1"><button class="btn primary small-btn">Search</button></form>
      <p class="muted small" style="margin:0">Free pictures from Wikimedia Commons. Click one to use it. Paintings and drawings work best: try adding "painting" or "illustration".</p>
      <div class="tt-picgrid" data-res></div></div>`;
    box.hidden = false;
    const res = box.querySelector("[data-res]"), form = box.querySelector("form");
    const search = async q => {
      res.innerHTML = `<p class="muted small">Searching…</p>`;
      const u = `${COMMONS}?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=24&gsrsearch=${encodeURIComponent("filetype:bitmap " + q)}`
        + "&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=320&iiextmetadatafilter=LicenseShortName|Artist";
      try {
        const pages = Object.values(((await (await fetch(u)).json()).query || {}).pages || {}).sort((a, b) => a.index - b.index);
        const strip = h => { const d = document.createElement("div"); d.innerHTML = h || ""; return d.textContent.trim(); };
        const got = pages.map(p => p.imageinfo && p.imageinfo[0]).filter(i => i && i.thumburl);
        res.innerHTML = got.length ? got.map(i => {
          const m = i.extmetadata || {}, by = [strip(m.Artist && m.Artist.value).slice(0, 40), m.LicenseShortName && m.LicenseShortName.value].filter(Boolean).join(" · ");
          return `<button type="button" class="tt-picpick" data-url="${esc(i.thumburl)}" title="${esc(by)}"><img src="${esc(i.thumburl)}" alt="" loading="lazy"><span>${esc(by)}</span></button>`;
        }).join("") : `<p class="muted small">Nothing found. Try other words.</p>`;
      } catch { res.innerHTML = `<p class="muted small">Couldn't reach Wikimedia Commons. Upload a picture instead.</p>`; }
    };
    form.addEventListener("submit", e => { e.preventDefault(); const q = form.elements.q.value.trim(); if (q) search(q); });
    form.addEventListener("keydown", e => e.stopPropagation());
    box.onclick = async e => {
      if (e.target === box || e.target.closest("[data-close]")) { box.onclick = null; return closeModal("picFind"); }
      const b = e.target.closest("[data-url]");
      if (!b) return;
      try {
        const blob = await (await fetch(b.dataset.url)).blob();
        await setPicture(t, new File([blob], "picture", { type: blob.type || "image/jpeg" }));
        box.onclick = null; closeModal("picFind");
      } catch { note("That picture couldn't be fetched. Try another one."); }
    };
    search(t.name);
  }

  // ---- D&D Beyond: a character's share link (the server fetches it) or its exported PDF fills in a token -----
  const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  let pdfjsLoad = null;
  function loadPdfJs() {
    if (!pdfjsLoad) pdfjsLoad = new Promise((ok, bad) => {
      const sc = document.createElement("script");
      sc.src = PDFJS + "pdf.min.js";
      sc.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js"; ok(window.pdfjsLib); };
      sc.onerror = () => { pdfjsLoad = null; bad(new Error("pdf.js")); };
      document.head.append(sc);
    });
    return pdfjsLoad;
  }
  async function ddbFromLink() {
    const u = await askText("Import from D&D Beyond", "", { label: "Paste the character's link, like dndbeyond.com/characters/12345678. The character has to be Public (Character Settings > Character Privacy).", max: 200, ok: "Import" });
    if (!u || !u.trim()) return null;
    note("Getting the character from D&D Beyond…");
    try {
      const r = await (await fetch(`${AceLive.SERVER}/api/dnd/lookup/ddb?u=${encodeURIComponent(u.trim())}`)).json();
      if (!r.ok) { note(r.error); return null; }
      return r.char;
    } catch { note("Couldn't reach the game server. Try again, or use the PDF."); return null; }
  }
  function pickPdf() {
    return new Promise(ok => {
      const f = document.createElement("input");
      f.type = "file"; f.accept = "application/pdf,.pdf";
      f.onchange = () => ok(f.files[0] || null);
      f.click();
    });
  }
  // The fields D&D Beyond's PDF (and the official sheet) fill in; names vary, so match loosely.
  function ddbFromFields(fields) {
    const val = {};
    for (const [k, list] of Object.entries(fields || {})) {
      const v = (Array.isArray(list) ? list : [list]).map(o => o && o.value).find(x => x != null && String(x).trim() !== "" && x !== "Off");
      if (v != null) val[k.toLowerCase().replace(/[^a-z0-9]/g, "")] = String(v).trim();
    }
    const pick = (...re) => { for (const r of re) { const k = Object.keys(val).find(x => r.test(x)); if (k) return val[k]; } return ""; };
    const n = v => { const m = String(v || "").match(/-?\d+/); return m ? Number(m[0]) : null; };
    const name = pick(/^charactername$/, /^charactername\d*$/, /^name$/);
    const mhp = n(pick(/^(maxhp|hpmax)\d*$/, /hitpointmax/, /maxhitpoints/));
    const hp = n(pick(/^(currenthp|hpcurrent)\d*$/, /currenthitpoints/));
    const ac = n(pick(/^ac\d*$/, /^armou?rclass/));
    const speed = n(pick(/^speed\d*$/));
    const init = n(pick(/^init(iative)?\d*$/));
    const cls = pick(/^classlevel/, /^class\d*$/);
    if (!name && mhp == null && ac == null) return null;
    return { name: name.slice(0, 40), mhp, hp: hp ?? mhp, ac, speed, init, cls };
  }
  async function ddbFromPdf() {
    const f = await pickPdf();
    if (!f) return null;
    note("Reading the PDF…");
    try {
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      const c = ddbFromFields(await doc.getFieldObjects());
      if (!c) { note("That PDF has no character sheet in it. On D&D Beyond, open the character and use Export to PDF, or paste the link instead."); return null; }
      return c;
    } catch { note("Couldn't read that PDF. Try exporting it again from D&D Beyond, or paste the link instead."); return null; }
  }
  // Put an imported character on an existing token.
  async function ddbOnToken(t, how) {
    const c = await (how === "pdf" ? ddbFromPdf() : ddbFromLink());
    if (!c) return;
    const set = {};
    for (const k of ["name", "mhp", "hp", "ac", "speed", "init"]) if (c[k] != null && c[k] !== "") set[k] = c[k];
    if (c.cls && !t.note) set.note = c.cls + (c.race ? ", " + c.race : "");
    editToken(t, set);
    if (c.img) { try { action("tok_img", { sc: viewSc, id: t.id, src: (await shrink(await (await fetch(c.img)).blob(), 256, true)).url }); } catch { /* no picture then */ } }
    note(`${c.name || t.name}: HP ${c.hp ?? "?"}/${c.mhp ?? "?"}, AC ${c.ac ?? "?"}${how === "pdf" ? ". Add a picture with Upload." : ""}`);
    renderCard(true);
  }

  // ---- NPC voice: a reminder of how they talk pops up over them when the DM clicks one ---------------
  let voiceOn = null, voiceTimer = 0;
  function showVoice(t) {
    voiceOn = t.id;
    const v = $("voicePop");
    v.textContent = "🗣 " + t.voice;
    v.hidden = false;
    clearTimeout(voiceTimer);
    voiceTimer = setTimeout(() => { voiceOn = null; v.hidden = true; }, 7000);
    placeVoice();
  }
  function placeVoice() {
    const v = $("voicePop"), t = voiceOn && tokenById(voiceOn);
    if (!t || !t.voice || !isDm()) { v.hidden = true; return; }
    const pos = tokenPos(t), r = viewport.getBoundingClientRect();
    v.style.left = r.left + (pos.x + t.size / 2 - cam.x) * cam.z + "px";
    v.style.top = r.top + (pos.y - cam.y) * cam.z - 8 + "px";
  }

  // ---- Cutscene: the DM points every player's camera at one spot, and nobody can move till it's over ----
  function panTo(x, y, z) {
    const from = { x: cam.x, y: cam.y, z: cam.z }, zz = z || cam.z;
    const to = { x: x - (viewport.clientWidth - panelW()) / 2 / zz, y: y - viewport.clientHeight / 2 / zz, z: zz };
    const t0 = performance.now(), ms = 900;
    const step = now => {
      const f = Math.min(1, (now - t0) / ms), e = f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2;
      cam.x = from.x + (to.x - from.x) * e; cam.y = from.y + (to.y - from.y) * e; cam.z = from.z + (to.z - from.z) * e;
      redraw();
      if (f < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function renderCut(old) {
    const c = S.cut, bars = $("cutBars");
    bars.hidden = !c;
    if (!c) return;
    bars.querySelector("[data-cap]").textContent = c.text || "";
    bars.querySelector("[data-cap]").hidden = !c.text;
    bars.querySelector("[data-end]").hidden = !isDm();
    const was = old && old.cut;
    if (!isDm() && (!was || was.n !== c.n)) panTo(c.x, c.y, c.z);
  }

  // ---- Scene cheat sheet (DM): what's read aloud, who's here, traps and triggers, in one list ----------
  let cheatOpen = false;
  function renderCheat() {
    const box = $("cheat"), sc = scene();
    box.hidden = !cheatOpen || !isDm() || !sc;
    $("cheatBtn").classList.toggle("on", cheatOpen && isDm());
    if (box.hidden) return;
    box.style.right = panelW() + 12 + "px";
    const trig = sc.trig || [], tokName = id => (sc.tokens.find(x => x.id === id) || {}).name || "a token";
    const DO = { text: "shows a message", scene: "moves them", reveal: "reveals", open: "opens", give: "gives items", fight: "starts a fight (2D)", tell: "tells you" };
    const WHEN = { enter: "step in", see: "see it", use: "click it" };
    const status = tr => tr.pending ? `<b class="warn">waiting on you</b>` : tr.used ? `<span class="muted">gone off</span>` : `<span class="ok">ready</span>`;
    const read = trig.filter(tr => tr.text && (tr.do === "text" || tr.do === "give"));
    const npcs = sc.tokens.filter(t => !t.owner && !t.char);
    const traps = (sc.props || []).filter(p => p.k === "trap");
    const other = trig.filter(tr => !read.includes(tr));
    const sec = (title, list, row) => `<details open data-sec="${title}"><summary>${title} <span class="muted">${list.length}</span></summary>${list.length ? `<ul>${list.map(row).join("")}</ul>` : `<p class="muted small">None.</p>`}</details>`;
    box.innerHTML = `<div class="row between"><h3>${esc(sc.name)}</h3><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <p class="muted small" style="margin:0">Click anything to jump to it.</p>
      ${sec("Read aloud", read, tr => `<li data-trig="${tr.id}"><b>${esc(tr.name)}</b> ${status(tr)}<span class="txt">${esc(tr.text)}</span></li>`)}
      ${sec("NPCs and monsters", npcs, t => `<li data-tok="${t.id}"><b>${esc(t.name)}</b>${t.hidden ? ` <span class="muted">hidden</span>` : ""}${t.hp != null ? ` <span class="muted">${t.hp}/${t.mhp ?? "?"} HP</span>` : ""}${t.ac != null ? ` <span class="muted">AC ${t.ac}</span>` : ""}${t.voice ? `<span class="txt">🗣 ${esc(t.voice)}</span>` : ""}${t.npc ? `<span class="txt muted">${t.npc.motive ? `Wants: ${esc(t.npc.motive)}. ` : ""}${t.npc.secret ? `Secret: ${esc(t.npc.secret)}` : ""}</span>` : ""}${t.note ? `<span class="txt muted">${esc(t.note)}</span>` : ""}</li>`)}
      ${sec("Traps", traps, p => `<li data-prop="${p.id}"><b>Trap</b> ${p.off ? `<span class="muted">disarmed</span>` : `<span class="warn">armed</span>`}${p.hidden ? ` <span class="muted">hidden</span>` : ""} <span class="muted">square ${p.x + 1}, ${p.y + 1}</span></li>`)}
      ${sec("Triggers", other, tr => `<li data-trig="${tr.id}"><b>${esc(tr.name)}</b> ${status(tr)}<span class="txt muted">When they ${WHEN[tr.when] || tr.when}${tr.tok ? ` (${esc(tokName(tr.tok))})` : ""}, it ${DO[tr.do] || tr.do}${tr.ask ? ", asks you first" : ""}${tr.place ? ", shows a world map place" : ""}</span></li>`)}`;
  }
  function initCheat() {
    $("cheatBtn").addEventListener("click", () => { cheatOpen = !cheatOpen; renderCheat(); });
    $("keysBtn").addEventListener("click", () => window.ACE_KEYS && ACE_KEYS.toggle(IN_DUNGEON ? "2d-in-3d" : "2d", isDm()));
    $("cheat").addEventListener("click", e => {
      if (e.target.closest("[data-close]")) { cheatOpen = false; return renderCheat(); }
      const li = e.target.closest("li"), sc = scene();
      if (!li || !sc) return;
      if (li.dataset.tok) { const t = sc.tokens.find(x => x.id === li.dataset.tok); if (t) { panTo(t.x + t.size / 2, t.y + t.size / 2); selectToken(t.id); } }
      if (li.dataset.prop) { const p = (sc.props || []).find(x => x.id === li.dataset.prop); if (p) panTo(p.x + 0.5, p.y + 0.5); }
      if (li.dataset.trig) {
        const tr = (sc.trig || []).find(x => x.id === li.dataset.trig), t = tr && tr.tok && sc.tokens.find(x => x.id === tr.tok);
        if (t) panTo(t.x + t.size / 2, t.y + t.size / 2);
        else if (tr) panTo(tr.x + tr.w / 2, tr.y + tr.h / 2);
      }
    });
    $("cutBars").addEventListener("click", e => { if (e.target.closest("[data-end]")) action("cut_end"); });
    canvas.addEventListener("dragover", e => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
    canvas.addEventListener("drop", e => {                  // drop a picture on your token to make it its portrait
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (!f || !/^image\//.test(f.type)) return;
      e.preventDefault();
      const t = tokenAt(worldPt(e));
      if (!t) return note("Drop the picture on a token.");
      if (!controls(t)) return note("That isn't your token.");
      setPicture(t, f);
    });
  }

  function tapToken(id) {                          // a tap on a phone: what a click does on a computer
    const t = tokenById(id);
    if (!t) return;
    if (!controls(t)) interact({ tok: t.id });
    selectToken(t.id);
    if (isDm() && t.voice) showVoice(t);
    if (controls(t) && S.cut && !isDm()) note("Hold on: the DM is showing you something.");
  }
  function selectToken(id, add) {
    if (tool === "lib") setTimeout(renderToolOpts);          // the Save button names the selected token
    if (!id) picked.clear();
    else if (add) { if (picked.has(id)) picked.delete(id); else picked.add(id); }
    else { picked.clear(); picked.add(id); }
    sel = id && picked.has(id) ? id : ([...picked].pop() || null);
    renderCard(true);
    redraw();
  }
  const SIZES = [[0.5, "Tiny"], [1, "Medium (1 sq)"], [2, "Large (2)"], [3, "Huge (3)"], [4, "Gargantuan (4)"], [6, "Colossal (6)"]];
  function renderCard(force) {
    const card = $("tokenCard");
    const list = [...picked].map(tokenById).filter(Boolean);
    if (!list.length) { card.hidden = true; card.dataset.id = ""; return; }
    const key = list.length > 1 ? "group:" + list.map(t => t.id).join(",") : list[0].id;
    const a = document.activeElement;
    if (!force && card.dataset.id === key && card.contains(a)) {
      if (a.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")) {   // typing in the card: leave it alone, but the HP bar still shows the new HP
        const hp = card.querySelector(".hpbar"), fresh = list.length > 1 ? null : document.createElement("div");
        if (hp && fresh) { fresh.innerHTML = tokenCard(tokenById(sel) || list[0]); const n = fresh.querySelector(".hpbar"); if (n) hp.replaceWith(n); }
        return;
      }
      a.blur();                                    // a button (Damage, Heal, a condition) kept focus: redraw so the card shows what it did
    }
    const open = new Set([...card.querySelectorAll("details[open]")].map(d => d.dataset.sec));
    const shut = card.dataset.id === key ? new Set([...card.querySelectorAll("details:not([open])")].map(d => d.dataset.sec)) : new Set();
    card.dataset.id = key;
    card.hidden = false;
    card.innerHTML = list.length > 1 ? groupCard(list) : tokenCard(tokenById(sel) || list[0]);
    card.querySelectorAll("details").forEach(d => { if (open.has(d.dataset.sec)) d.open = true; else if (shut.has(d.dataset.sec)) d.open = false; });
  }
  function hpRow() {
    return `<div class="row hp-row"><input type="number" class="num" id="hpDelta" min="0" placeholder="Amount" aria-label="Damage or healing">
      <button type="button" class="btn danger small-btn" data-hp="-1">Damage</button><button type="button" class="btn small-btn" data-hp="1">Heal</button></div>`;
  }
  function tokenCard(t) {
    const can = controls(t), dm = isDm(), ch = charById(t.char);
    const hpKnown = t.hp != null || t.mhp != null;
    let h = `<div class="row between card-head">${t.img ? `<img class="tt-face" src="${assetUrl(t.img)}" alt="">` : ""}${can ? `<input class="name" data-k="name" value="${esc(t.name)}" maxlength="40" aria-label="Token name">` : `<h3>${esc(t.name)}</h3>`}
      ${t.ac != null ? `<span class="badge" title="Armour class">AC ${t.ac}</span>` : ""}<button type="button" class="x" data-close aria-label="Close">✕</button></div>`;
    if (dm && t.voice) h += `<p class="tt-voice" title="How they talk (only you see this)">🗣 ${esc(t.voice)}</p>`;
    if (dm && t.npc && window.AceNpc) h += npcBlock(t.npc);
    if (ch && FEAT.sheets) h += `<button type="button" class="link-btn" data-sheet>Open ${esc(ch.name)}'s sheet</button>`;
    if (can) h += `<div class="row tt-picrow"><span class="small muted">Picture</span><button type="button" class="btn small-btn" data-pic>${t.img ? "Change" : "Upload"}</button>
      <button type="button" class="btn small-btn" data-picfind title="Search free pictures on Wikimedia Commons">Find one online</button>
      ${t.img ? `<button type="button" class="btn small-btn" data-picdel>Remove</button>` : ""}</div>`;
    if (can) h += `<div class="row tt-picrow"><span class="small muted">D&amp;D Beyond</span><button type="button" class="btn small-btn" data-ddb="link" title="Fill in name, HP, AC, speed and picture from a public D&D Beyond character">Paste link</button>
      <button type="button" class="btn small-btn" data-ddb="pdf" title="Fill in name, HP, AC and speed from the PDF D&D Beyond exports">Upload PDF</button></div>`;
    if (can && !t.img) {
      const auto = iconName({ name: t.name });
      h += `<label class="small muted row tt-picrow">Icon <select data-k="icon"><option value="">${auto ? `Match its name (${esc(auto.replace(/-/g, " "))})` : "Match its name (none fits)"}</option>
        <option value="none"${t.icon === "none" ? " selected" : ""}>No icon: initials</option>
        ${Object.keys(window.GAME_ICONS || {}).map(n => `<option value="${n}"${t.icon === n ? " selected" : ""}>${n.replace(/-/g, " ")}</option>`).join("")}</select></label>`;
    }
    if (dm) h += `<button type="button" class="btn small-btn more-btn" data-more>${t.stats ? "More info: stats, skills, attacks" : "More info"}</button>`;
    if (hpKnown) {
      const f = t.mhp ? Math.max(0, Math.min(1, t.hp / t.mhp)) : 0;
      h += `<div class="hpbar"><i style="width:${f * 100}%"></i><b>${t.hp ?? "?"} / ${t.mhp ?? "?"} HP</b></div>`;
    } else if (t.look) h += `<p class="small">Looks <span class="look ${t.look}">${t.look}</span></p>`;
    if (can) h += hpRow();
    if (t.conds.length) h += `<div class="conds">${t.conds.map(c => `<button type="button" class="chip on" data-cond="${c}" title="${esc(condRule(c))}${can ? "Click to remove" : ""}"${can ? "" : " disabled"}>${c}</button>`).join("")}</div>`;
    if (can) {
      h += `<details data-sec="conds"><summary>Conditions</summary><div class="conds">${S.conditions.map(c => `<button type="button" class="chip${t.conds.includes(c) ? " on" : ""}" data-cond="${c}">${c}</button>`).join("")}</div></details>
        <details data-sec="stats"><summary>Stats, size and look</summary>
          <div class="row"><label class="small muted">HP <input type="number" class="num" data-k="hp" value="${t.hp ?? ""}"></label>
            <label class="small muted">Max <input type="number" class="num" data-k="mhp" value="${t.mhp ?? ""}"></label>
            <label class="small muted">AC <input type="number" class="num" data-k="ac" value="${t.ac ?? ""}"></label></div>
          <div class="row"><label class="small muted">Size <select data-k="size">${SIZES.map(([v, l]) => `<option value="${v}"${v === t.size ? " selected" : ""}>${l}</option>`).join("")}</select></label>
            ${ch ? "" : `<label class="small muted">Init <input type="number" class="num" data-k="init" value="${t.init ?? ""}"></label>`}
            ${dm ? `<label class="small muted" title="How far it sees, in squares, when the fog clears as the party explores">Sight <input type="number" class="num" data-k="sight" min="0" max="60" value="${t.sight ?? (t.owner || t.char ? 12 : 0)}"></label>` : ""}</div>
          <div class="row"><label class="small muted" title="How far it can move in a turn">Speed <input type="number" class="num" data-k="speed" min="0" value="${t.speed ?? ""}"></label>
            <label class="small muted" title="Flying (more than 0) or burrowing (less than 0), in ${esc(unit())}">Height <input type="number" class="num" data-k="elev" value="${t.elev ?? ""}"></label>
            <label class="small muted" title="A ring round it, in ${esc(unit())}: its reach, an aura, the light of a torch">Aura <input type="number" class="num" data-k="aura" min="0" value="${t.aura ?? ""}"></label></div>
          <div class="row">${TOKEN_COLOURS.map(c => `<button type="button" class="sw${c === t.c ? " on" : ""}" style="--c:${c}" data-colour="${c}" aria-label="Colour"></button>`).join("")}</div>
        </details>`;
      if (dm) {
        const people = Object.entries(S.names).filter(([q]) => !S.dms.includes(q));
        h += `<details data-sec="dm" open><summary>DM</summary>
          <div class="row"><label class="check"><input type="checkbox" data-k="hidden"${t.hidden ? " checked" : ""}> Hidden from players</label>
            <label class="check"><input type="checkbox" data-k="showhp"${t.showhp ? " checked" : ""}> Players see its HP</label></div>
          <div class="row"><label class="small muted">Moved by <select data-k="owner"><option value="">DM only</option>${people.map(([q, n]) => `<option value="${q}"${t.owner === q ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
            <label class="small muted" title="Which creature it is in the Hangout's 3D Walk-in Dungeon (Guess = from its name)">3D look <select data-k="model">${SRD_KINDS.map(k => `<option value="${k}"${(t.model || "") === k ? " selected" : ""}>${k ? k[0].toUpperCase() + k.slice(1) : "Guess"}</option>`).join("")}</select></label>
            <label class="small muted feat-sheets">Sheet <select data-k="char"><option value="">None</option>${S.chars.map(c => `<option value="${c.id}"${t.char === c.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label></div>
          ${t.owner || t.char ? "" : `<label class="small muted tt-stack">How they talk (only you see it)<input data-k="voice" maxlength="150" value="${esc(t.voice || "")}" placeholder="Gruff, short sentences, calls everyone 'friend'"></label>`}
          <label class="small muted">Note<textarea data-k="note" rows="2" maxlength="500" placeholder="Only DMs and whoever moves it see this">${esc(t.note || "")}</textarea></label>
        </details>`;
      } else h += `<label class="small muted">Note<textarea data-k="note" rows="2" maxlength="500">${esc(t.note || "")}</textarea></label>`;
      h += `<div class="row card-btns"><button type="button" class="btn small-btn feat-turns" data-init>Initiative</button>
        <button type="button" class="btn small-btn" data-front>To front</button><button type="button" class="btn danger small-btn" data-del>Delete</button></div>`;
    } else if (t.note) h += `<p class="small">${esc(t.note)}</p>`;
    return h;
  }
  function npcBlock(n) {
    const row = (k, v) => v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "";
    return `<details data-sec="npc" class="tt-npc" open><summary>NPC <span class="muted">${esc(window.AceNpc.summary(n))}</span></summary>
      <dl>${row("Look", n.look)}${row("Quirk", n.quirk)}${row("Wants", n.motive)}${row("Secret", n.secret)}</dl>
      <p class="muted small" style="margin:0">Only you see this.</p></details>`;
  }
  function groupCard(list) {
    const mine = list.filter(controls);
    let h = `<div class="row between card-head"><h3>${list.length} tokens</h3><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <p class="muted small" style="margin:0">${esc(list.map(t => t.name).join(", "))}</p>`;
    if (!mine.length) return h + `<p class="small">None of these are yours to change.</p>`;
    if (mine.length < list.length) h += `<p class="small muted" style="margin:0">Changes only reach the ${mine.length} that are yours.</p>`;
    h += hpRow();
    h += `<details data-sec="gconds" open><summary>Conditions (on all of them)</summary><div class="conds">${S.conditions.map(c => {
      const all = mine.every(t => t.conds.includes(c));
      return `<button type="button" class="chip${all ? " on" : ""}" data-gcond="${c}" data-on="${all ? "" : "1"}">${c}</button>`;
    }).join("")}</div></details>
      <div class="row card-btns"><button type="button" class="btn small-btn feat-turns" data-init>Initiative for all</button>
      ${isDm() ? `<button type="button" class="btn small-btn" data-ghide="${mine.every(t => t.hidden) ? "" : "1"}">${mine.every(t => t.hidden) ? "Show all" : "Hide all"}</button>` : ""}
      <button type="button" class="btn danger small-btn" data-del>Delete all</button></div>
      <p class="muted small" style="margin:0">Shift+click a token to add it or take it out. Drag one to move them all.</p>`;
    return h;
  }
  function editToken(t, set) {
    Object.assign(t, set);
    action("tok_edit", { sc: viewSc, id: t.id, set });
    redraw();
  }
  function initCard() {
    const card = $("tokenCard");
    card.addEventListener("click", async e => {
      const list = [...picked].map(tokenById).filter(Boolean);
      const group = list.length > 1;
      const t = group ? null : tokenById(sel) || list[0];
      if (!list.length) return;
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.close != null) return selectToken(null);
      const ids = list.filter(controls).map(x => x.id);
      if (b.dataset.hp) {
        const n = Math.abs(parseInt($("hpDelta").value, 10));
        if (!n) { $("hpDelta").focus(); return note("Type how much damage or healing first."); }
        const delta = n * Number(b.dataset.hp);
        if (group) action("tok_group", { sc: viewSc, op: "hp", ids, delta });
        else action("tok_edit", { sc: viewSc, id: t.id, set: { hpd: delta } });
        $("hpDelta").value = "";
        return;
      }
      if (b.dataset.init != null) return action("init_add", { sc: viewSc, ids, roll: true });
      if (b.dataset.del != null) {
        if (group) { const sc0 = viewSc; aceAsk.yes(`Delete ${ids.length} tokens?`, { ok: "Delete", danger: true }).then(y => { if (y) { action("tok_group", { sc: sc0, op: "del", ids }); selectToken(null); } }); return; }
        else action("tok_del", { sc: viewSc, id: t.id });
        return selectToken(null);
      }
      if (b.dataset.gcond) return action("tok_group", { sc: viewSc, op: "cond", ids, cond: b.dataset.gcond, on: !!b.dataset.on });
      if (b.dataset.ghide != null) { for (const id of ids) action("tok_edit", { sc: viewSc, id, set: { hidden: !!b.dataset.ghide } }); return; }
      if (!t) return;
      if (b.dataset.sheet != null) return openSheet(t.char);
      if (b.dataset.more != null) return openStats(t.id);
      if (b.dataset.cond) {
        const conds = t.conds.includes(b.dataset.cond) ? t.conds.filter(c => c !== b.dataset.cond) : [...t.conds, b.dataset.cond];
        editToken(t, { conds });
        return renderCard(true);
      }
      if (b.dataset.colour) { editToken(t, { c: b.dataset.colour }); return renderCard(true); }
      if (b.dataset.front != null) return action("tok_front", { sc: viewSc, id: t.id });
      if (b.dataset.pic != null) {
        const f = await pickFile();
        if (f) setPicture(t, f);
      }
      if (b.dataset.picfind != null) openPicFind(t);
      if (b.dataset.ddb) ddbOnToken(t, b.dataset.ddb);
      if (b.dataset.picdel != null) action("tok_img", { sc: viewSc, id: t.id, src: null });
    });
    card.addEventListener("change", e => {
      const t = picked.size === 1 && tokenById(sel), k = e.target.dataset.k;
      if (!t || !k) return;
      let v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
      if (["hp", "mhp", "ac", "init", "sight", "speed", "elev", "aura"].includes(k)) v = v === "" ? null : Number(v);
      if (k === "size") v = Number(v);
      editToken(t, { [k]: v });
      if (k !== "name" && k !== "note" && k !== "voice") renderCard(true);
    });
    card.addEventListener("keydown", e => {
      if (e.key === "Enter" && e.target.id === "hpDelta") { e.preventDefault(); card.querySelector('[data-hp="-1"]').click(); }
    });
  }

  // ---- Stat blocks (DM only): click anything to roll it -----------------------------------------
  let statTok = null, statEdit = false, statMode = "", statRolls = [], statDock = false, statTarget = null, dmTurnSeen = null;
  let autoStat = localStorage.getItem("tt-auto-stat") !== "0";   // DM: open a monster's stat block when its turn comes up
  const ABBR = ["STR", "DEX", "CON", "INT", "WIS", "CHA"], ABNAME = ["Strength", "Dexterity", "Constitution", "Intelligence", "Wisdom", "Charisma"];
  function rollExpr(expr) {
    let total = 0, parts = [];
    for (const m of expr.replace(/\s+/g, "").matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)) {
      const sgn = m[1] === "-" ? -1 : 1;
      if (m[3]) {
        const n = Math.min(100, Number(m[2] || 1)), d = Number(m[3]), rolls = [];
        for (let i = 0; i < n; i++) rolls.push(d ? 1 + Math.floor(Math.random() * d) : 0);
        total += sgn * rolls.reduce((a, b) => a + b, 0);
        parts.push(`${sgn < 0 ? "−" : parts.length ? "+" : ""}[${rolls.join(", ")}]`);
      } else if (m[4]) { total += sgn * Number(m[4]); parts.push(`${sgn < 0 ? "−" : "+"}${m[4]}`); }
    }
    return { total, detail: parts.join(" ") };
  }
  function d20(label, bonus) {
    const a = 1 + Math.floor(Math.random() * 20), b = 1 + Math.floor(Math.random() * 20);
    const die = statMode === "adv" ? Math.max(a, b) : statMode === "dis" ? Math.min(a, b) : a;
    const both = statMode ? ` (${a}, ${b} ${statMode === "adv" ? "advantage" : "disadvantage"})` : "";
    statRolls.unshift({ label, total: die + bonus, detail: `${die}${both} ${sign(bonus)}`, crit: die === 20 ? "crit" : die === 1 ? "fail" : "" });
    statRolls = statRolls.slice(0, 6);
    renderStats();
  }
  function dmgRoll(label, expr) {
    const r = rollExpr(expr);
    statRolls.unshift({ label, total: r.total, detail: `${expr}: ${r.detail}`, crit: "" });
    statRolls = statRolls.slice(0, 6);
    renderStats();
  }
  function openStats(id, dock) {
    srdNeed(renderStats);
    if (statTok !== id) statTarget = null;
    statTok = id;
    statEdit = !(tokenById(id) || {}).stats;
    statRolls = [];
    statDock = !!dock;
    $("statBlock").classList.toggle("dock", statDock);
    $("statBlock").setAttribute("aria-modal", statDock ? "false" : "true");
    $("statBlock").hidden = false;
    renderStats();
  }

  // ---- Monster turns (DM): the stat block opens by itself, aimed at the nearest hero ----------------
  const srdName = n => String(n || "").replace(/\s*(#\s*)?\d+$/, "").replace(/\s*\([^)]*\)$/, "").trim();
  function srdStatsFor(t) {                         // an SRD stat block for a token with none, by its name or its 3D look
    if (!SRD || !SRD.data) return null;
    const m = SRD.monster(srdName(t.name)) || SRD.monster(t.name);
    return m ? { ...m.st } : null;
  }
  function monsterTurn(en) {
    if (!isDm() || !en || !en.tok || en.pc) return false;
    if (en.sc && en.sc !== viewSc && S.scenes.some(x => x.id === en.sc)) { viewSc = en.sc; renderAll(); }
    const t = tokenById(en.tok);
    if (!t || t.owner || t.char) return false;
    if (!t.stats) {
      if (SRD && !SRD.data) {                       // fetch the library once, then try again (if it's still this turn)
        SRD.load().then(() => { if (S.init.cur === en.id) monsterTurn(en); }, () => {});
        return false;
      }
      const st = srdStatsFor(t);
      if (!st) return false;                         // a home-made monster with no stat block: leave the DM alone
      editToken(t, { stats: st });
    }
    centreOn(t.x + t.size / 2, t.y + t.size / 2);
    selectToken(t.id);
    openStats(t.id, true);
    return true;
  }
  function targetsFor(t) {                          // other tokens on this map, heroes first, nearest first
    const sc = scene();
    if (!sc) return [];
    const cx = t.x + t.size / 2, cy = t.y + t.size / 2;
    return sc.tokens.filter(x => x.id !== t.id).map(x => ({ x, d: Math.max(Math.abs(x.x + x.size / 2 - cx), Math.abs(x.y + x.size / 2 - cy)) - (x.size + t.size) / 2 }))
      .sort((a, b) => (!!(b.x.owner || b.x.char) - !!(a.x.owner || a.x.char)) || a.d - b.d).map(o => ({ ...o, d: Math.max(0, Math.round(o.d)) }));
  }
  function parseAttack(l) {                         // "Bite +14 2d10+8 piercing. reach 10 ft... plus 7 (2d6) fire damage."
    const m = l.match(/^(.*?)\s+([+-]\d+)\s+(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*(.*)$/);
    if (!m) return null;
    const type = (m[4].match(/^([a-z]+)/i) || [])[1] || "";
    const extra = [...m[4].matchAll(/plus\s+\d+\s+\((\d+d\d+(?:\s*[+-]\s*\d+)?)\)\s+([a-z]+)\s+damage/gi)].map(x => ({ expr: x[1].replace(/\s+/g, ""), type: x[2] }));
    return { name: m[1], hit: Number(m[2]), expr: m[3].replace(/\s+/g, ""), type, extra, rest: m[4] };
  }
  const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  function multiPlan(st) {                          // "makes three attacks: one with its bite and two with its claws" -> [bite, claw, claw]
    const lines = (st.actions || "").split("\n"), multi = lines.find(l => /^multiattack\b[^:]*:/i.test(l));
    if (!multi) return [];
    // the sentence that says what it makes ("It then makes five attacks: ..."), and only its first choice
    // ("... two with its claws or three with its tail spikes" -> the bite and the claws)
    const said = multi.replace(/^multiattack\b[^:]*:/i, "").split(/(?<=\.)\s+/);
    const txt = (said.find(x => /\bmakes?\b[^.]*\battacks?\b/i.test(x)) || said[0] || "").toLowerCase().split(/\s+or\s+|,\s*either\b/)[0];
    const NUM = "one|two|three|four|five|six";
    const atks = lines.map(parseAttack).filter(Boolean), plan = [];
    for (const a of atks) {
      const name = a.name.toLowerCase().replace(/\s*\(.*$/, "").replace(/[.:]+$/, "").trim();
      const stems = [...new Set([name, name.split(/\s+/).pop()])].map(n => n.replace(/s$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
      for (const stem of stems) {                   // the number word nearest the attack's name counts ("three claw attacks and one bite")
        const m = txt.match(new RegExp(`\\b(${NUM})\\b(?:\\s+(?!(?:${NUM})\\b)[\\w-]+){0,4}?\\s+${stem}(?:s|es)?\\b`));
        if (m) { for (let i = 0; i < NUMW[m[1]]; i++) plan.push(a); break; }
      }
    }
    if (!plan.length) {                             // "makes two melee attacks" with only one melee attack to make
      const n = NUMW[(txt.match(new RegExp(`\\bmakes?\\s+(${NUM})\\b`)) || [])[1]];
      const kind = /\bmelee\b/.test(txt) ? /\breach\b/ : /\branged\b/.test(txt) ? /\brange\b/ : null;
      const can = kind ? atks.filter(a => kind.test(a.rest)) : atks;
      if (n && can.length === 1) for (let i = 0; i < n; i++) plan.push(can[0]);
    }
    return plan;
  }
  function critExpr(expr) { return expr.replace(/(\d*)d(\d+)/g, (_, n, d) => `${2 * Number(n || 1)}d${d}`); }
  function attackRoll(a, quiet) {                   // one click: to hit vs the target's AC, then damage (doubled dice on a 20)
    const t = tokenById(statTok), tg = statTarget && tokenById(statTarget);
    const x = 1 + Math.floor(Math.random() * 20), y = 1 + Math.floor(Math.random() * 20);
    const die = statMode === "adv" ? Math.max(x, y) : statMode === "dis" ? Math.min(x, y) : x;
    const total = die + a.hit, crit = die === 20, fumble = die === 1;
    const hits = crit || (!fumble && (!tg || tg.ac == null || total >= tg.ac));
    const parts = [{ expr: a.expr, type: a.type }, ...a.extra].map(p => { const r = rollExpr(crit ? critExpr(p.expr) : p.expr); return { ...p, r }; });
    const dmg = parts.reduce((n, p) => n + Math.max(0, p.r.total), 0);
    const verdict = crit ? "Critical hit!" : fumble ? "Miss (rolled a 1)" : !tg || tg.ac == null ? "" : hits ? "Hit" : "Miss";
    const both = statMode ? ` (${x}, ${y})` : "";
    statRolls.unshift({
      label: `${a.name}${tg ? " → " + tg.name : ""}`, total, crit: crit ? "crit" : fumble ? "fail" : "", atk: true,
      verdict, hits, dmg, tg: tg ? tg.id : null,
      detail: `${die}${both} ${sign(a.hit)}${tg && tg.ac != null ? ` vs AC ${tg.ac}` : ""}`,
      dmgText: parts.map(p => `${p.r.total} ${p.type}`.trim()).join(" + "),
      dmgDetail: parts.map(p => `${crit ? critExpr(p.expr) : p.expr}: ${p.r.detail}`).join(" · "),
    });
    statRolls = statRolls.slice(0, 8);
    if (!quiet) renderStats();
  }
  function applyRoll(r, half) {
    const tg = r && tokenById(r.tg);
    if (!tg || r.applied) return;
    const n = half ? Math.floor(r.dmg / 2) : r.dmg;
    action("tok_edit", { sc: viewSc, id: tg.id, set: { hpd: -n } });
    r.applied = n;
    renderStats();
  }
  function renderStats() {
    const box = $("statBlock");
    if (box.hidden || !statTok) return;
    const t = tokenById(statTok);
    if (!t || !isDm()) return closeModal("statBlock");
    const st = t.stats;
    const turnNow = FEAT.turns && S.init.cur && (S.init.list.find(e => e.id === S.init.cur) || {}).tok === t.id;
    const head = `<div class="row between"><h2 style="margin:0">${turnNow ? `<span class="stat-turn">Its turn</span> ` : ""}${esc(t.name)}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>`;
    if (statEdit || !st) {
      const s0 = st || { speed: t.speed ? t.speed + " " + unit() : "30 ft", abil: [10, 10, 10, 10, 10, 10], skills: "", saves: "", senses: "", langs: "", cr: "", traits: "", actions: "" };
      box.innerHTML = `<form class="win stat" autocomplete="off">${head}
        <label class="field">Start from a ready-made monster<select name="ready"><option value="">Pick one to fill it in…</option>${MONSTERS.map(m => `<option value="${esc(m[0])}">${esc(m[0])}</option>`).join("")}${srdData() ? `<optgroup label="SRD monsters">${srdData().monsters.map(m => `<option value="srd:${m.id}">${esc(m.n)} (CR ${esc(m.cr)})</option>`).join("")}</optgroup>` : ""}</select></label>
        <div class="stat-abil">${ABBR.map((a, i) => `<label>${a}<input type="number" name="a${i}" min="1" max="30" value="${s0.abil[i]}"></label>`).join("")}</div>
        <div class="form-grid">
          <label class="field">Speed<input name="speed" value="${esc(s0.speed)}" placeholder="30 ft, fly 60 ft"></label>
          <label class="field">Challenge<input name="cr" value="${esc(s0.cr)}" placeholder="1/2"></label>
          <label class="field full">Skills<input name="skills" value="${esc(s0.skills)}" placeholder="Intimidation +2, Stealth +4"></label>
          <label class="field full">Saving throws<input name="saves" value="${esc(s0.saves)}" placeholder="Dex +5, Wis +2 (the rest use the ability)"></label>
          <label class="field full">Senses<input name="senses" value="${esc(s0.senses)}" placeholder="darkvision 60 ft, passive Perception 10"></label>
          <label class="field full">Languages<input name="langs" value="${esc(s0.langs)}"></label>
          <label class="field full">Traits (one a line)<textarea name="traits" rows="3" placeholder="Pack Tactics: advantage when an ally is next to the target.">${esc(s0.traits)}</textarea></label>
          <label class="field full">Actions (one a line: name, to hit, damage)<textarea name="actions" rows="3" placeholder="Greataxe +5 1d12+3 slashing">${esc(s0.actions)}</textarea></label>
        </div>
        <div class="row"><button class="btn primary" type="submit">Save</button>${st ? `<button type="button" class="btn" data-cancel>Cancel</button>` : ""}</div>
      </form>`;
      return;
    }
    const mods = st.abil.map(mod);
    const listed = (txt, what) => (txt || "").split(",").map(x => x.trim()).filter(Boolean).map(x => {
      const m = x.match(/^(.+?)\s*([+-]\d+)$/);
      return m ? `<button type="button" class="chip roll" data-d20="${m[2]}" data-label="${esc(m[1])} ${what}">${esc(m[1])} ${esc(m[2])}</button>` : `<span class="chip">${esc(x)}</span>`;
    }).join("");
    const saveTxt = ABBR.map((a, i) => {
      const m = (st.saves || "").match(new RegExp(a.slice(0, 1) + a.slice(1).toLowerCase() + "\\s*([+-]\\d+)"));
      const b = m ? Number(m[1]) : mods[i];
      return `<button type="button" class="chip roll${m ? " on" : ""}" data-d20="${b}" data-label="${ABNAME[i]} save">${a} ${sign(b)}</button>`;
    }).join("");
    const actions = (st.actions || "").split("\n").filter(Boolean).map((l, li) => {
      const a = parseAttack(l);
      if (!a) { const c = l.indexOf(":"); return `<li>${diceChips(esc(l), c > 0 && c < 60 ? l.slice(0, c) : "")}</li>`; }
      return `<li><button type="button" class="btn primary small-btn stat-atk" data-atk="${li}" title="Roll to hit and damage in one go">⚔ ${esc(a.name)}</button>
        <button type="button" class="chip roll" data-d20="${a.hit}" data-label="${esc(a.name)} attack">${sign(a.hit)} to hit</button>
        <button type="button" class="chip roll" data-dmg="${esc(a.expr)}" data-label="${esc(a.name)} damage">${esc(a.expr)}</button> <span class="muted stat-rest">${esc(a.rest)}</span></li>`;
    }).join("");
    const plan = multiPlan(st);
    const tgs = targetsFor(t);
    if (statTarget && !tgs.some(o => o.x.id === statTarget)) statTarget = null;
    if (!statTarget && tgs.length && (tgs[0].x.owner || tgs[0].x.char)) statTarget = tgs[0].x.id;
    const tgPick = tgs.length ? `<label class="field stat-target">Target<select data-target>
        <option value="">Nobody (just roll)</option>${tgs.map(o => `<option value="${o.x.id}"${o.x.id === statTarget ? " selected" : ""}>${esc(o.x.name)}${o.x.ac != null ? ` · AC ${o.x.ac}` : ""}${o.x.mhp != null ? ` · HP ${o.x.hp ?? "?"}/${o.x.mhp}` : ""} · ${o.d ? o.d * per() + " " + unit() + " away" : "next to it"}</option>`).join("")}</select></label>` : "";
    const rollLi = (r, i) => r.atk
      ? `<li class="${i ? "" : "new "}${r.crit} atk"><div class="atk-line"><b>${r.total}</b><span>${esc(r.label)}</span><span class="muted small">${esc(r.detail)}</span>
          ${r.verdict ? `<span class="verdict ${r.hits ? "hit" : "miss"}">${esc(r.verdict)}</span>` : ""}</div>
          ${r.hits ? `<div class="dmg"><b>${r.dmg}</b> damage <span class="small">(${esc(r.dmgText)})</span> <span class="muted small">${esc(r.dmgDetail)}</span>
            ${r.tg && tokenById(r.tg) ? (r.applied != null ? `<span class="muted small">Took ${r.applied}</span>` : `<button type="button" class="btn small-btn" data-apply="${i}">Take ${r.dmg} off ${esc(tokenById(r.tg).name)}</button><button type="button" class="btn small-btn ghost" data-apply="${i}" data-half title="Resisted: half damage">Half</button>`) : ""}</div>` : ""}</li>`
      : `<li class="${i ? "" : "new "}${r.crit}"><b>${r.total}</b> ${esc(r.label)} <span class="muted small">${esc(r.detail)}</span></li>`;
    const traits = (st.traits || "").split("\n").filter(Boolean).map(l => {
      const i = l.indexOf(":");
      return `<p>${i > 0 && i < 60 ? `<b>${esc(l.slice(0, i))}.</b>${diceChips(esc(l.slice(i + 1)), l.slice(0, i))}` : diceChips(esc(l), "")}</p>`;
    }).join("");
    box.innerHTML = `<div class="win stat">${head}
      <p class="muted small">${t.ac != null ? `AC ${t.ac} · ` : ""}${t.mhp != null ? `HP ${t.hp ?? "?"} / ${t.mhp} · ` : ""}Speed ${esc(st.speed || "?")}${st.cr ? ` · Challenge ${esc(st.cr)}` : ""}</p>
      <div class="row">${seg([["", "Normal"], ["adv", "Advantage"], ["dis", "Disadvantage"]], statMode, v => { statMode = v; renderStats(); }).outerHTML}</div>
      ${tgPick}
      ${plan.length > 1 ? `<div class="row"><button type="button" class="btn primary" data-multi>⚔ Multiattack (${plan.map(a => a.name).join(", ")})</button></div>` : ""}
      ${actions ? `<h4>Actions</h4><ul class="stat-actions small">${actions}</ul>` : ""}
      ${statRolls.length ? `<ul class="stat-rolls">${statRolls.map(rollLi).join("")}</ul>` : `<p class="muted small">Press an attack to roll to hit and damage in one go, or click any number to roll it. Only you see these rolls.</p>`}
      ${traits ? `<div class="stat-traits small">${traits}</div>` : ""}
      <div class="stat-abil">${ABBR.map((a, i) => `<button type="button" class="roll" data-d20="${mods[i]}" data-label="${ABNAME[i]} check">${a}<b>${st.abil[i]}</b><span>${sign(mods[i])}</span></button>`).join("")}</div>
      <h4>Saving throws</h4><div class="conds">${saveTxt}</div>
      ${st.skills ? `<h4>Skills</h4><div class="conds">${listed(st.skills, "check")}</div>` : ""}
      ${st.senses ? `<p class="small"><b>Senses</b> ${esc(st.senses)}</p>` : ""}
      ${st.langs ? `<p class="small"><b>Languages</b> ${esc(st.langs)}</p>` : ""}
      <div class="row"><button type="button" class="btn small-btn" data-edit>Edit</button><button type="button" class="btn small-btn" data-roll-init>Roll initiative</button>${turnNow ? `<button type="button" class="btn small-btn primary" data-end-turn>End its turn ▸</button>` : ""}</div>
      ${FEAT.turns ? `<label class="small muted stat-auto"><input type="checkbox" data-auto${autoStat ? " checked" : ""}> Open stat blocks by themselves on monster turns</label>` : ""}
    </div>`;
    // the seg's buttons were copied as HTML, so wire them up again
    box.querySelectorAll(".seg button").forEach((b, i) => b.addEventListener("click", () => { statMode = ["", "adv", "dis"][i]; renderStats(); }));
  }
  function initStats() {
    const box = $("statBlock");
    box.addEventListener("click", e => {
      if (e.target === box) return closeModal("statBlock");
      const b = e.target.closest("button");
      if (!b) return;
      const t = tokenById(statTok);
      if (b.dataset.close != null) return closeModal("statBlock");
      if (b.dataset.edit != null) { statEdit = true; return renderStats(); }
      if (b.dataset.cancel != null) { statEdit = false; return renderStats(); }
      if (b.dataset.rollInit != null && t) return d20("Initiative", t.init ?? mod(t.stats.abil[1]));
      if (b.dataset.d20 != null) return d20(b.dataset.label, Number(b.dataset.d20));
      if (b.dataset.dmg) return dmgRoll(b.dataset.label, b.dataset.dmg);
      if (b.dataset.atk != null && t && t.stats) { const a = parseAttack(t.stats.actions.split("\n").filter(Boolean)[Number(b.dataset.atk)] || ""); return a && attackRoll(a); }
      if (b.dataset.multi != null && t && t.stats) { const plan = multiPlan(t.stats); for (const a of plan.slice().reverse()) attackRoll(a, true); statRolls = statRolls.slice(0, Math.max(8, plan.length)); return renderStats(); }
      if (b.dataset.apply != null) return applyRoll(statRolls[Number(b.dataset.apply)], b.dataset.half != null);
      if (b.dataset.endTurn != null) return action("init_next");
    });
    box.addEventListener("change", e => {
      if (e.target.dataset.target != null) { statTarget = e.target.value || null; return renderStats(); }
      if (e.target.dataset.auto != null) { autoStat = e.target.checked; localStorage.setItem("tt-auto-stat", autoStat ? "1" : "0"); return; }
      if (e.target.name !== "ready" || !e.target.value) return;
      const sm = e.target.value.startsWith("srd:") && SRD && SRD.monster(e.target.value.slice(4));
      const st = sm ? { ...sm.st } : statsOf(e.target.value), F = e.target.form.elements;
      if (!st) return;
      st.abil.forEach((v, i) => { F["a" + i].value = v; });
      for (const k of ["speed", "cr", "skills", "saves", "senses", "langs", "traits", "actions"]) F[k].value = st[k];
    });
    box.addEventListener("submit", e => {
      e.preventDefault();
      const t = tokenById(statTok), F = e.target.elements;
      if (!t) return;
      const stats = { abil: ABBR.map((_, i) => Number(F["a" + i].value) || 10) };
      for (const k of ["speed", "cr", "skills", "saves", "senses", "langs", "traits", "actions"]) stats[k] = F[k].value.trim();
      const set = { stats };
      if (t.speed == null && parseInt(stats.speed, 10)) set.speed = parseInt(stats.speed, 10);
      editToken(t, set);
      t.stats = stats;
      statEdit = false;
      renderStats();
    });
  }

  // ---- Adding tokens -------------------------------------------------------------------------
  let newTokPic = null;
  function openTokenForm(prefill = {}) {
    const box = $("tokenForm"), dm = isDm();
    newTokPic = null;
    const mine = S.chars.filter(c => dm || c.owner === me);
    const players = Object.entries(S.names).filter(([q]) => !S.dms.includes(q));
    box.innerHTML = `<form class="win narrow" autocomplete="off">
      <div class="row between"><h2 style="margin:0">Add a token</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      ${mine.length && FEAT.sheets ? `<label class="field">From a character<select name="char"><option value="">None, a new token</option>${mine.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>` : ""}
      ${dm ? `<label class="field">Ready-made<select name="monster"><option value="">Pick one to fill in the numbers…</option>${MONSTERS.map(([n, hp, ac], i) => `<option value="${i}">${n} (HP ${hp}, AC ${ac})</option>`).join("")}</select></label>` : ""}
      <div class="form-grid">
        <label class="field full">Name<input name="name" maxlength="40" value="${esc(prefill.name || "")}" placeholder="${dm ? "Goblin, Guard captain…" : "Your character"}"></label>
        <label class="field">HP<input name="hp" type="number" min="0"></label>
        <label class="field">AC<input name="ac" type="number" min="0"></label>
        <label class="field">Initiative bonus<input name="init" type="number"></label>
        <label class="field">Size<select name="size"><option value="0.5">Tiny</option><option value="1" selected>Medium (1 square)</option><option value="2">Large (2)</option><option value="3">Huge (3)</option><option value="4">Gargantuan (4)</option></select></label>
        ${dm ? `<label class="field full">For player<select name="owner"><option value="">No one, it's the DM's</option>${players.map(([q, n]) => `<option value="${q}">${esc(n)}</option>`).join("")}</select>
          <span class="muted small">${players.length ? "Only that player (and you) can move it, and the fog clears round it." : "Players show up here once they've opened the campaign link."}</span></label>
        <label class="field">How many<input name="count" type="number" min="1" max="20" value="1"></label>
        <label class="check full"><input name="hidden" type="checkbox"> Hidden from players for now</label>` : ""}
      </div>
      <div class="row">${TOKEN_COLOURS.map((c, i) => `<button type="button" class="sw${i === (dm ? 0 : 5) ? " on" : ""}" style="--c:${c}" data-colour="${c}" aria-label="Colour"></button>`).join("")}</div>
      <div class="row"><button type="button" class="btn small-btn" data-pic>Add a picture</button><span class="muted small" data-picnote></span></div>
      <div class="row"><span class="small muted">From D&amp;D Beyond</span><button type="button" class="btn small-btn" data-ddb="link">Paste link</button><button type="button" class="btn small-btn" data-ddb="pdf">Upload PDF</button></div>
      <button class="btn primary" type="submit">Put it on the map</button>
    </form>`;
    let c = TOKEN_COLOURS[dm ? 0 : 5], ddbSpeed = null, ddbHp = null;
    const form = box.querySelector("form");
    box.hidden = false;
    form.elements.name.focus();
    const copy = prefill.copy;
    if (copy) {                                   // a copy of a token (Alt+middle-click)
      const F = form.elements, v = x => (x == null ? "" : x);
      F.name.value = copy.name;
      F.hp.value = v(copy.mhp ?? copy.hp);
      F.ac.value = v(copy.ac);
      F.init.value = v(copy.init);
      F.size.value = String(copy.size);
      if (dm && copy.hidden) F.hidden.checked = true;
      c = copy.c || c;
      form.querySelectorAll(".sw").forEach(x => x.classList.toggle("on", x.dataset.colour === c));
      if (copy.img) form.querySelector("[data-picnote]").textContent = "Same picture as " + copy.name;
      F.name.select();
    }
    if (form.elements.monster) form.elements.monster.addEventListener("change", () => {
      const m = MONSTERS[form.elements.monster.value];
      if (!m) return;
      const F = form.elements;
      [F.name.value, F.hp.value, F.ac.value, F.init.value, F.size.value] = [m[0], m[1], m[2], m[3], String(m[4])];
    });
    form.addEventListener("click", async e => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.close != null) closeModal("tokenForm");
      else if (b.dataset.colour) { c = b.dataset.colour; form.querySelectorAll(".sw").forEach(x => x.classList.toggle("on", x === b)); }
      else if (b.dataset.ddb) {
        const c = await (b.dataset.ddb === "pdf" ? ddbFromPdf() : ddbFromLink());
        if (!c) return;
        const F = form.elements;
        if (c.name) F.name.value = c.name;
        if (c.mhp != null) F.hp.value = c.mhp;
        if (c.ac != null) F.ac.value = c.ac;
        if (c.init != null) F.init.value = c.init;
        ddbSpeed = c.speed ?? null; ddbHp = c.hp ?? null;
        if (c.img) { try { newTokPic = (await shrink(await (await fetch(c.img)).blob(), 256, true)).url; form.querySelector("[data-picnote]").textContent = "Picture from D&D Beyond"; } catch { /* no picture then */ } }
        note(`Filled in ${c.name || "the character"} from D&D Beyond. Check it, then put it on the map.`);
      }
      else if (b.dataset.pic != null) {
        const f = await pickFile();
        if (!f) return;
        try { newTokPic = (await shrink(f, 256, true)).url; form.querySelector("[data-picnote]").textContent = f.name; }
        catch { note("That picture couldn't be used. Try a PNG or JPG."); }
      }
    });
    form.addEventListener("submit", e => {
      e.preventDefault();
      const F = form.elements, sc = scene();
      const chId = F.char ? F.char.value : "";
      const ch = charById(chId);
      const vx = cam.x + (viewport.clientWidth - panelW()) / 2 / cam.z, vy = cam.y + viewport.clientHeight / 2 / cam.z;
      const size = Number(F.size.value);
      const tok = {
        name: F.name.value.trim() || (ch ? ch.name : "Token"), c: ch ? ch.c : c, size,
        x: Math.max(0, Math.min(sc.cols - size, Math.floor(vx))), y: Math.max(0, Math.min(sc.rows - size, Math.floor(vy))),
        hp: F.hp.value === "" ? null : Number(F.hp.value), mhp: F.hp.value === "" ? null : Number(F.hp.value),
        ac: F.ac.value === "" ? null : Number(F.ac.value), init: F.init.value === "" ? null : Number(F.init.value),
      };
      if (ch) tok.char = ch.id;
      if (ddbSpeed != null) tok.speed = ddbSpeed;
      if (ddbHp != null && tok.mhp != null && ddbHp <= tok.mhp) tok.hp = ddbHp;
      if (dm && F.hidden.checked) tok.hidden = true;
      const ready = F.monster && MONSTERS[F.monster.value];
      if (ready && F.name.value.trim().startsWith(ready[0])) {
        tok.stats = statsOf(ready[0]);
        if (tok.stats) tok.speed = parseInt(tok.stats.speed, 10) || null;
      }
      if (copy) for (const k of ["stats", "speed", "aura", "elev", "ac2", "sight"]) if (copy[k] != null && tok[k] == null) tok[k] = copy[k];
      if (dm && F.owner && F.owner.value) {
        tok.owner = F.owner.value;
        if (!F.name.value.trim() && !ch) tok.name = nameOf(F.owner.value);
      }
      if (newTokPic) tok.src = newTokPic;
      else if (copy && copy.img) tok.img = copy.img;
      action("tok_add", { sc: sc.id, tok, count: dm ? Number(F.count.value) || 1 : 1 });
      closeModal("tokenForm");
    });
  }
  function closeModal(id) {
    const m = $(id);
    m.hidden = true;
    m.innerHTML = "";
    if (id === "sheet") sheetId = null;
    if (id === "statBlock") { statTok = null; statDock = false; m.classList.remove("dock"); }
  }

  // ---- Chat and dice -------------------------------------------------------------------------
  function rollHtml(r) {
    const parts = r.parts.map(p => {
      if (p.n != null) return p.n < 0 ? `− ${-p.n}` : `+ ${p.n}`;
      const sides = Number(p.d.replace(/^-/, "").split("d")[1].replace(/\D.*$/, ""));
      const dice = p.r.map((v, i) => {
        const cls = sides > 2 && v === sides ? "max" : sides > 2 && v === 1 ? "min" : "";
        const txt = `<span class="${cls}">${v}</span>`;
        return p.k.includes(i) ? txt : `<s>${txt}</s>`;
      }).join(", ");
      return `${p.d.startsWith("-") ? "− " : "+ "}${p.d.replace(/^-/, "")} [${dice}]`;
    }).join(" ").replace(/^\+ /, "");
    return parts;
  }
  function logItem(e) {
    const li = document.createElement("li");
    if (e.to) li.classList.add("priv");
    const time = new Date(e.at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const priv = e.to ? `<span class="priv-tag">to DM</span>` : "";
    if (e.kind === "sys") li.innerHTML = `<span class="sys">${esc(e.text)}</span>`;
    else if (e.kind === "show") li.innerHTML = `<span class="sys">The DM showed everyone <button type="button" class="link-btn" data-note="${esc(e.note)}">${esc(e.text)}</button></span>`;
    else if (e.kind === "chat") li.innerHTML = `<span class="who" style="color:${colourOf(e.by)}">${esc(e.who)}</span>${priv}<span class="time">${time}</span><br>${esc(e.text)}`;
    else {
      const r = e.roll;
      li.innerHTML = `<div class="roll${r.crit ? " crit-" + r.crit : ""}"><div class="top"><span><span class="who" style="color:${colourOf(e.by)}">${esc(e.who)}</span>${esc(e.text || "rolled")}${priv}</span>
        <span class="total">${r.total}</span></div><span class="how">${esc(r.expr)}: ${rollHtml(r)}${r.crit === "hit" ? " · natural 20!" : r.crit === "miss" ? " · natural 1" : ""}</span></div>`;
    }
    return li;
  }
  function renderLog(old) {
    const ol = $("log");
    const list = S.log;
    const lastId = list.length ? list[list.length - 1].id : 0;
    const near = ol.scrollHeight - ol.scrollTop - ol.clientHeight < 60;
    const fresh = !old || !list.length || !ol.children.length || list[0].id > lastLog || lastId < lastLog;
    if (fresh) {
      ol.innerHTML = "";
      for (const e of list) ol.append(logItem(e));
    } else {
      const added = list.filter(e => e.id > lastLog);
      // "fresh" lets look.css slide just the new lines in (a full redraw above stays still)
      for (const e of added) { const li = logItem(e); li.classList.add("fresh"); ol.append(li); }
      while (ol.children.length > list.length) ol.firstChild.remove();
      if (added.length) {
        const r = [...added].reverse().find(e => e.kind === "roll");
        if (r && (FEAT.dice || FEAT.sheets)) popRoll(r);
        const shown = [...added].reverse().find(e => e.kind === "show");
        if (shown && FEAT.notes) openHandout(shown.note);
        if (added.some(e => e.kind === "roll")) FX.sound("roll");
        else if (added.some(e => e.kind === "chat" && e.by !== me)) FX.sound("tick");
        if (tab !== "chat") $$tab("chat").classList.add("ping");
      }
    }
    lastLog = lastId;
    if (near || fresh) ol.scrollTop = ol.scrollHeight;
  }
  let popTimer = 0;
  function popRoll(e) {
    const r = e.roll, pop = $("rollPop");
    pop.className = "tt-pop" + (r.crit ? " crit-" + r.crit : "") + (e.to ? " priv" : "");
    pop.innerHTML = `<span class="who" style="color:${colourOf(e.by)}">${esc(e.who)}</span><span class="what">${esc(e.text || r.expr)}${e.to ? " · to DM" : ""}</span>
      <b>${r.total}</b>${r.crit === "hit" ? "<span>Natural 20!</span>" : r.crit === "miss" ? "<span>Natural 1</span>" : ""}`;
    pop.hidden = false;
    pop.style.animation = "none";
    void pop.offsetWidth;
    pop.style.animation = "";
    clearTimeout(popTimer);
    popTimer = setTimeout(() => { pop.hidden = true; }, 2600);
  }
  function openHandout(id) {
    const n = S.notes.find(x => x.id === id);
    if (!n) return;
    const box = $("handout");
    box.innerHTML = `<div class="win"><div class="row between"><h2 style="margin:0">${esc(n.title)}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      ${n.img ? `<img class="handout-img" src="${assetUrl(n.img)}" alt="">` : ""}${n.text ? `<div class="note-text">${esc(n.text)}</div>` : ""}</div>`;
    box.hidden = false;
  }
  function roll(expr, label, as) {
    action("roll", { expr, label: label || "", who: as || "", mode: rollMode, to: $("toDm").checked ? "dm" : "" });
  }
  function initChat() {
    const db = $("diceBtns");
    for (const n of [4, 6, 8, 10, 12, 20, 100]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "die";
      b.textContent = "d" + n;
      b.addEventListener("click", () => roll("1d" + n, n === 20 && rollMode ? (rollMode === "adv" ? "with advantage" : "with disadvantage") : ""));
      db.append(b);
    }
    $("log").addEventListener("click", e => { const b = e.target.closest("[data-note]"); if (b) openHandout(b.dataset.note); });
    $("handout").addEventListener("click", e => { if (e.target === $("handout") || e.target.closest("[data-close]")) closeModal("handout"); });
    $("rollMode").addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b) return;
      rollMode = b.dataset.mode;
      $("rollMode").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    });
    $("chatForm").addEventListener("submit", e => {
      e.preventDefault();
      const v = $("chatInput").value.trim();
      if (!v) return;
      const m = v.match(/^\/(?:r|roll)\s+(.+)$/i);
      if (m) roll(m[1]);
      else if (/^\d*d(\d+|%)([\s+\-\dkhld%]|adv|dis)*$/i.test(v)) roll(v);
      else if (!FEAT.chat) note("Type dice like 2d6+3 or 1d20+5 adv. Chat is off: talk on Discord.");
      else action("chat", { text: v, to: $("toDm").checked ? "dm" : "" });
      $("chatInput").value = "";
    });
  }

  // ---- Turn order ----------------------------------------------------------------------------
  function renderTurnBanner() {
    if (!FEAT.turns) return;
    const b = $("turnBanner"), init = S.init;
    document.body.classList.toggle("in-fight", !!init.cur);       // the big roll card sits below the turn banner then
    if (!init.cur) { b.hidden = true; dmTurnSeen = "none"; if (statDock && !$("statBlock").hidden) closeModal("statBlock"); return; }
    const cur = init.list.find(e => e.id === init.cur);
    b.hidden = false;
    const mine = cur && cur.tok && (() => { for (const sc of S.scenes) { const t = sc.tokens.find(x => x.id === cur.tok); if (t) return t.owner === me || (charById(t.char) || {}).owner === me; } return false; })();
    b.innerHTML = `<span>Round ${init.round} · ${cur ? esc(cur.name) + "'s turn" : "the DM's turn"}</span>` +
      (isDm() ? `<button type="button" class="btn small-btn" data-next>Next ▸</button>` : mine ? `<button type="button" class="btn primary small-btn" data-next>End my turn</button>` : "");
    b.classList.toggle("mine", !!mine);
    if (mine && myTurnSeen !== init.cur + ":" + init.round) { FX.sound("ding"); note("It's your turn!"); }
    else if (!mine && $("note").textContent === "It's your turn!") note("");      // the turn moved on: don't leave it up
    myTurnSeen = init.cur + ":" + init.round;
    if (isDm()) {
      const key = init.cur + ":" + init.round, was = dmTurnSeen;
      dmTurnSeen = key;
      if (was !== null && was !== key) {
        const opened = autoStat && monsterTurn(cur);
        if (!opened && statDock && !$("statBlock").hidden) closeModal("statBlock");   // a hero's turn: tuck the docked one away
      }
    }
  }
  /** Someone is typing in el (a box, not a button or tick box they just pressed): a redraw would eat their words. */
  const typingIn = el => { const a = document.activeElement; return !!a && el.contains(a) && a.matches("input:not([type=checkbox]):not([type=radio]), textarea, select"); };
  function renderTurns() {
    const init = S.init, ol = $("initList");
    $("roundLabel").textContent = init.round ? `Round ${init.round}` : "Turn order";
    $("initEmpty").hidden = init.list.length > 0;
    if (typingIn(ol)) return;                       // only while typing a number: a pressed 🎲 used to freeze the list
    ol.innerHTML = init.list.map(e => {
      const can = isDm() || e.by === me;
      return `<li class="${e.id === init.cur ? "cur" : ""}${e.hidden ? " hid" : ""}" data-id="${e.id}">
        ${can ? `<input type="number" value="${e.val ?? ""}" data-val aria-label="Initiative for ${esc(e.name)}">` : `<span class="val">${e.val ?? "–"}</span>`}
        <span class="nm" data-go>${esc(e.name)}${e.hidden ? "<small>hidden</small>" : ""}${e.pc ? "" : ""}</span>
        ${can ? `<button type="button" class="tb" data-roll title="Roll initiative" aria-label="Roll initiative" style="width:30px;height:30px">🎲</button><button type="button" class="x" data-del aria-label="Remove">✕</button>` : ""}</li>`;
    }).join("");
    $("nextTurn").textContent = init.cur ? "Next turn" : "Start fight";
  }
  function initTurns() {
    const ol = $("initList");
    ol.addEventListener("change", e => {
      const li = e.target.closest("li");
      if (li && e.target.dataset.val != null) action("init_set", { id: li.dataset.id, val: e.target.value === "" ? null : Number(e.target.value) });
    });
    ol.addEventListener("click", e => {
      const li = e.target.closest("li");
      if (!li) return;
      const en = S.init.list.find(x => x.id === li.dataset.id);
      if (e.target.closest("[data-roll]")) action("init_roll", { id: li.dataset.id });
      else if (e.target.closest("[data-del]")) action("init_del", { id: li.dataset.id });
      else if (e.target.closest("[data-go]") && en && en.tok) {
        if (isDm() && en.sc && en.sc !== viewSc) { viewSc = en.sc; renderAll(); }
        const t = tokenById(en.tok);
        if (t) { centreOn(t.x + t.size / 2, t.y + t.size / 2); selectToken(t.id); }
      }
    });
    $("nextTurn").addEventListener("click", () => action("init_next"));
    $("turnBanner").addEventListener("click", e => { if (e.target.closest("[data-next]")) action("init_next"); });
    $("prevTurn").addEventListener("click", () => action("init_prev"));
    $("initEnd").addEventListener("click", async () => { if (await aceAsk.yes("End the fight and clear the turn order?", { ok: "End the fight" })) action("init_clear"); });
    $("initSel").addEventListener("click", () => {
      if (!sel) return note("Click a token on the map first.");
      action("init_add", { sc: viewSc, ids: [sel], roll: true });
    });
    $("initAll").addEventListener("click", () => {
      const sc = scene();
      if (!sc.tokens.length) return note("There are no tokens on this map.");
      action("init_add", { sc: sc.id, ids: sc.tokens.map(t => t.id), roll: true });
    });
    $("initForm").addEventListener("submit", e => {
      e.preventDefault();
      const name = $("initName").value.trim();
      if (!name) return $("initName").focus();
      action("init_add", { name, val: $("initVal").value === "" ? null : Number($("initVal").value) });
      $("initName").value = $("initVal").value = "";
    });
  }


  // ---- Party items (keys, handouts, loot) ----------------------------------------------------
  const ITEM_ICON = { item: "🎒", key: "🔑", handout: "📜" };
  let itemPic = null, itemsSeen = -1;
  const itemList = () => (S.items || []);
  function renderItems() {
    const list = itemList(), dm = isDm();
    const given = list.filter(it => it.given).length;
    if (!dm && itemsSeen >= 0 && given > itemsSeen && tab !== "items") $$tab("items").classList.add("ping");
    itemsSeen = given;
    $("itemEmpty").textContent = list.length ? "" : dm ? "Nothing yet. Add keys, letters, maps or loot below, then give them to the party." : "The party hasn't got anything yet.";
    $("itemEmpty").hidden = !!list.length;
    const keep = $("itemList").scrollTop;
    $("itemList").innerHTML = list.map(it => {
      const pic = it.img ? `<span class="face" style="background-image:url('${assetUrl(it.img)}')"></span>` : `<span class="face ico">${(it.src && window.aceTreasure && aceTreasure.icon(it)) || ITEM_ICON[it.kind] || "🎒"}</span>`;
      const doors = it.kind === "key" ? S.scenes.reduce((n, sc) => n + (sc.walls || []).filter(w => w.key === it.id).length, 0) : 0;
      const sub = [it.kind === "key" ? "Key" : it.kind === "handout" ? "Handout" : (it.qty > 1 ? `×${it.qty}` : "") + (it.rar ? ` ${it.rar[0].toUpperCase() + it.rar.slice(1)}${it.att ? ", attunement" : ""}` : it.src === "gem" ? " Gem" : it.src === "art" ? " Art" : it.coins ? " Coins" : " Item"),
        it.value && window.aceTreasure ? aceTreasure.money(it.value) : "",
        dm ? (it.given ? "Given" : "Not given yet") : "", dm && it.kind === "key" ? (doors ? `opens ${doors} door${doors > 1 ? "s" : ""}` : "no doors yet") : ""].filter(Boolean).join(" · ");
      return `<li data-id="${it.id}" class="${dm && !it.given ? "ungiven" : ""}"><button type="button" class="it-open" data-open>${pic}<span class="info"><b>${esc(it.name)}</b><span class="muted small">${esc(sub)}</span></span></button>
        ${dm ? `<div class="btns"><button type="button" class="btn small-btn${it.given ? "" : " primary"}" data-give>${it.given ? "Take back" : "Give"}</button><button type="button" class="btn small-btn" data-pin title="Put it on the handout board, or take it down">${it.pin ? "Unpin" : "Pin"}</button><button type="button" class="btn small-btn" data-edit>Edit</button><button type="button" class="btn small-btn" data-pic>${it.img ? "New picture" : "Picture"}</button><button type="button" class="btn danger small-btn" data-del aria-label="Delete ${esc(it.name)}">✕</button></div>` : ""}</li>`;
    }).join("");
    $("itemList").scrollTop = keep;
  }
  function openItem(id) {
    const it = itemList().find(x => x.id === id);
    if (!it) return;
    const box = $("handout");
    box.innerHTML = `<div class="win"><div class="row between"><h2 style="margin:0">${ITEM_ICON[it.kind] || ""} ${esc(it.name)}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      ${it.img ? `<img class="handout-img" src="${assetUrl(it.img)}" alt="">` : ""}${it.text ? `<div class="note-text">${esc(it.text)}</div>` : ""}
      ${it.kind === "key" ? `<p class="muted small">Walk up to a locked door and open it. If this is its key, it opens.</p>` : ""}
      ${window.aceTreasure ? aceTreasure.itemExtra(it) : ""}</div>`;
    box.hidden = false;
  }
  async function itemPicture() {
    const f = await pickFile();
    if (!f) return null;
    try { return (await shrink(f, 1400)).url; }
    catch { note("That picture didn't work. Try a PNG or JPG."); return null; }
  }
  function initItems() {
    $("itemPic").addEventListener("click", async () => {
      const url = await itemPicture();
      if (!url) return;
      itemPic = url;
      $("itemPicName").textContent = "Picture added";
    });
    $("itemForm").addEventListener("submit", e => {
      e.preventDefault();
      const name = $("itemName").value.trim();
      if (!name) return;
      const give = e.submitter && e.submitter.dataset.give === "1";
      const item = { name, kind: $("itemKind").value, text: $("itemText").value.trim() };
      if (itemPic) item.src = itemPic;
      const before = new Set(itemList().map(x => x.id));
      action("item_add", { item }, null);
      if (give) {   // give it once the server has it
        const wait = Date.now(), tick = setInterval(() => {
          const it = itemList().find(x => !before.has(x.id) && x.name === name);
          if (it) { clearInterval(tick); action("item_edit", { id: it.id, set: { given: true } }); }
          else if (Date.now() - wait > 8000) clearInterval(tick);
        }, 150);
      }
      $("itemName").value = ""; $("itemText").value = ""; itemPic = null; $("itemPicName").textContent = "";
    });
    $("itemList").addEventListener("click", async e => {
      const li = e.target.closest("li"), it = li && itemList().find(x => x.id === li.dataset.id);
      if (!it) return;
      if (e.target.closest("[data-give]")) return action("item_edit", { id: it.id, set: { given: !it.given } });
      if (e.target.closest("[data-pin]")) return action("item_edit", { id: it.id, set: { pin: !it.pin } });
      if (e.target.closest("[data-del]")) { aceAsk.yes(`Delete ${it.name}?` + (it.kind === "key" ? " Doors it opened won't have a key any more." : ""), { ok: "Delete", danger: true }).then(y => { if (y) action("item_del", { id: it.id }); }); return; }
      if (e.target.closest("[data-pic]")) { const url = await itemPicture(); if (url) action("item_img", { id: it.id, src: url }); return; }
      if (e.target.closest("[data-edit]")) {
        const r = await askFields(`Edit ${it.name}`, [{ label: "Name", value: it.name, max: 40 }, { label: "What players read when they open it", value: it.text || "", multi: true, rows: 12, max: 4000 }]);
        if (!r) return;
        return action("item_edit", { id: it.id, set: { name: r[0].trim() || it.name, text: r[1] } });
      }
      if (e.target.closest("[data-open]")) openItem(it.id);
    });
  }


  // ---- World map: a picture with places; the DM sends the party to a place's scene ------------
  let worldSel = null;
  function renderWorldBtn() {
    $("worldBtn").hidden = !(isDm() || (S.world && S.world.open));
  }
  function renderWorld() {
    const w = S.world, box = $("worldMap"), dm = isDm();
    if (!w) return closeModal("worldMap");
    const marks = w.marks || [], m = worldSel && marks.find(x => x.id === worldSel);
    if (!m) worldSel = null;
    box.innerHTML = `<div class="win wide"><div class="row between"><h2 style="margin:0">World map</h2>
      <div class="row">${dm ? `<label class="check small"><input type="checkbox" data-open ${w.open ? "checked" : ""}> Players can open it</label>
      <button type="button" class="btn small-btn" data-img>${w.img ? "New picture" : "Add a picture"}</button>` : ""}
      <button type="button" class="x" data-close aria-label="Close">✕</button></div></div>
      <div class="tt-world${dm ? " dm" : ""}"><div class="tt-wi">${w.img ? `<img src="${assetUrl(w.img)}" alt="" draggable="false">` : `<div class="tt-world-empty">${dm ? "Add a picture of your world, then click it to add places." : "No map yet."}</div>`}
      ${marks.map(x => `<button type="button" class="tt-mark${x.here || (dm && x.sc === S.active) ? " here" : ""}${dm && !x.shown ? " hid" : ""}${x.id === worldSel ? " on" : ""}" data-mark="${x.id}" style="left:${x.x * 100}%;top:${x.y * 100}%" title="${esc(x.name)}"><i></i><span>${esc(x.name)}${x.here || (dm && x.sc === S.active) ? " (you are here)" : ""}${dm && !x.shown ? " (hidden)" : ""}</span></button>`).join("")}</div></div>
      ${dm && m ? `<div class="tt-markedit row"><b>${esc(m.name)}</b>
        <label class="small">Scene <select data-msc><option value="">None</option>${S.scenes.map(x => `<option value="${x.id}"${x.id === m.sc ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
        <label class="check small"><input type="checkbox" data-mhide ${m.shown ? "" : "checked"}> Hidden from players</label>
        <button type="button" class="btn primary small-btn" data-go ${m.sc ? "" : "disabled"}>Take the party there</button>
        <button type="button" class="btn small-btn" data-rename>Rename</button>
        <button type="button" class="btn danger small-btn" data-mdel>Delete</button></div>`
        : dm ? `<p class="muted small" style="margin:0">Click the map to add a place. New places are hidden from players until you show them: right-click a place, tick it off, or have a trigger show it (an NPC giving the quest). Taking the party there shows it too. Click a place to link it to a scene and send the party there (they land on that scene's player spawn). Drag places to move them.</p>` : ""}</div>`;
    box.hidden = false;
  }
  function initWorld() {
    $("worldBtn").addEventListener("click", () => { worldSel = null; renderWorld(); });
    // Walk in 3D: the same campaign in the Hangout's Walk-in Dungeon (hangout/rooms/dungeon.js reads these keys).
    // Not shown when this page already is the 3D table's or the dungeon's 2D view.
    $("walk3dBtn").hidden = EMBED || IN_DUNGEON;
    $("walk3dBtn").addEventListener("click", () => {
      if (!slug) return;
      AceLive.store.set("ace-dg-camp", slug);
      AceLive.store.set("ace-dg-view", "3d");                // not the flat view it opens in if you left it in 2D
      if (isDm() && viewSc) AceLive.store.set("ace-dg-scene:" + slug, viewSc);
      location.href = "../../hangout/?room=dungeon";
    });
    const box = $("worldMap");
    let drag = null;
    box.addEventListener("click", async e => {
      if (e.target === box || e.target.closest("[data-close]")) return closeModal("worldMap");
      if (!isDm()) return;
      if (e.target.closest("[data-img]")) {
        const f = await pickFile();
        if (!f) return;
        try { action("world_img", { src: (await shrink(f, 2400)).url }); } catch { note("That picture didn't work. Try a PNG or JPG."); }
        return;
      }
      const m = worldSel && (S.world.marks || []).find(x => x.id === worldSel);
      if (m && e.target.closest("[data-go]")) { aceAsk.yes(`Take the party to ${m.name}?`, { ok: "Go" }).then(y => { if (y) { action("mark_go", { id: m.id }); closeModal("worldMap"); } }); return; }
      if (m && e.target.closest("[data-mdel]")) { action("mark_del", { id: m.id }); worldSel = null; return; }
      if (m && e.target.closest("[data-rename]")) { const n = await askText("Rename this place", m.name, { max: 40 }); if (n && n.trim()) action("mark_edit", { id: m.id, set: { name: n.trim() } }); return; }
    });
    box.addEventListener("contextmenu", e => {         // right-click a place: show it to the players, or hide it again
      const mk = e.target.closest("[data-mark]");
      if (!mk || !isDm()) return;
      e.preventDefault();
      const m = (S.world.marks || []).find(x => x.id === mk.dataset.mark);
      if (!m) return;
      action("mark_edit", { id: m.id, set: { shown: !m.shown } });
      note(m.shown ? `${m.name} is hidden from players again.` : `Players can see ${m.name} now.`);
    });
    box.addEventListener("change", e => {
      if (!isDm()) return;
      if (e.target.matches("[data-open]")) return action("world_open", { open: e.target.checked });
      const m = worldSel && (S.world.marks || []).find(x => x.id === worldSel);
      if (m && e.target.matches("[data-msc]")) action("mark_edit", { id: m.id, set: { sc: e.target.value } });
      if (m && e.target.matches("[data-mhide]")) action("mark_edit", { id: m.id, set: { shown: !e.target.checked } });
    });
    const frac = (e, area) => { const r = area.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
    box.addEventListener("pointerdown", e => {
      const area = e.target.closest(".tt-wi");
      if (!area || e.button !== 0) return;
      const mk = e.target.closest("[data-mark]");
      if (mk) { e.preventDefault(); drag = { id: mk.dataset.mark, el: mk, area, x0: e.clientX, y0: e.clientY, moved: false }; return; }
      if (!isDm() || !S.world.img) return;
      const f = frac(e, area);
      askText("Name of this place", "", { max: 40, ok: "Add" }).then(name => { if (name && name.trim()) action("mark_add", { x: f.x, y: f.y, name: name.trim(), shown: false }); });
    });
    addEventListener("pointermove", e => {
      if (!drag || !isDm()) return;
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) drag.moved = true;
      if (!drag.moved) return;
      const f = frac(e, drag.area);
      drag.el.style.left = f.x * 100 + "%"; drag.el.style.top = f.y * 100 + "%";
    });
    addEventListener("pointerup", e => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved && isDm()) { const f = frac(e, d.area); action("mark_edit", { id: d.id, set: { x: f.x, y: f.y } }); }
      else { worldSel = worldSel === d.id ? null : d.id; if (isDm()) renderWorld(); }
    });
  }

  // ---- Handout board: pinned handouts and pictures, plus notes anyone can stick up -------------
  function renderBoard() {
    const box = $("boardBox"), dm = isDm();
    const pins = itemList().filter(it => it.pin && (dm || it.given)), notes = S.board || [];
    const keep = box.querySelector(".tt-cork");
    box.innerHTML = `<div class="win wide"><div class="row between"><h2 style="margin:0">Handout board</h2>
      <div class="row"><button type="button" class="btn primary small-btn" data-add>Add a note</button><button type="button" class="x" data-close aria-label="Close">✕</button></div></div>
      <div class="tt-cork">${pins.map((it, i) => `<div class="tt-pin card${it.given ? "" : " ungiven"}" data-item="${it.id}" style="left:${(it.bx ?? (0.03 + (i % 5) * 0.19)) * 100}%;top:${(it.by ?? (0.05 + Math.floor(i / 5) * 0.3)) * 100}%">
        ${it.img ? `<img src="${assetUrl(it.img)}" alt="" draggable="false">` : `<span class="ico">${ITEM_ICON[it.kind] || "📜"}</span>`}<b>${esc(it.name)}</b>${dm && !it.given ? `<small>not given yet</small>` : ""}</div>`).join("")}
      ${notes.map(n => `<div class="tt-pin note" data-note="${n.id}" style="left:${n.x * 100}%;top:${n.y * 100}%"><p>${esc(n.text)}</p><small>${esc(n.name || "")}</small>
        ${dm || n.by === me ? `<button type="button" class="x" data-ndel aria-label="Take it down">✕</button>` : ""}</div>`).join("")}
      ${!pins.length && !notes.length ? `<div class="tt-world-empty">Nothing pinned yet. Handouts and pictures the DM gives you go up here, and anyone can add a note.</div>` : ""}</div></div>`;
    box.hidden = false;
  }
  function initBoard() {
    $("boardBtn").addEventListener("click", renderBoard);
    const box = $("boardBox");
    let drag = null;
    box.addEventListener("click", async e => {
      if (e.target === box || e.target.closest("[data-close]")) return closeModal("boardBox");
      if (e.target.closest("[data-add]")) {
        const t = await askText("Pin a note", "", { label: "Everyone can read it.", multi: true, rows: 5, max: 600, ok: "Pin it" });
        if (t && t.trim()) action("board_add", { text: t.trim(), x: 0.05 + Math.random() * 0.6, y: 0.05 + Math.random() * 0.6 });
        return;
      }
      const nd = e.target.closest("[data-ndel]");
      if (nd) { action("board_del", { id: nd.closest("[data-note]").dataset.note }); return; }
    });
    box.addEventListener("pointerdown", e => {
      const el = e.target.closest(".tt-pin");
      if (!el || e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      drag = { el, area: el.parentElement, dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, moved: false };
      el.classList.add("lift");
    });
    const spot = e => { const r = drag.area.getBoundingClientRect(); return { x: Math.max(0, Math.min(0.92, (e.clientX - drag.dx - r.left) / r.width)), y: Math.max(0, Math.min(0.9, (e.clientY - drag.dy - r.top) / r.height)) }; };
    addEventListener("pointermove", e => {
      if (!drag) return;
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 4) drag.moved = true;
      if (!drag.moved) return;
      const f = spot(e);
      drag.el.style.left = f.x * 100 + "%"; drag.el.style.top = f.y * 100 + "%";
    });
    addEventListener("pointerup", async e => {
      if (!drag) return;
      const d = drag, f = spot(e);
      drag = null;
      d.el.classList.remove("lift");
      if (d.moved) {
        if (d.el.dataset.item) action("board_move", { item: d.el.dataset.item, x: f.x, y: f.y });
        else action("board_move", { id: d.el.dataset.note, x: f.x, y: f.y });
      } else if (d.el.dataset.item) openItem(d.el.dataset.item);
      else if (d.el.dataset.note) {
        const n = (S.board || []).find(x => x.id === d.el.dataset.note);
        if (n && (isDm() || n.by === me)) { const t = await askText("Change the note", n.text, { multi: true, rows: 5, max: 600 }); if (t && t.trim()) action("board_edit", { id: n.id, text: t.trim() }); }
      }
    });
  }

  // ---- Party (character list) ----------------------------------------------------------------
  function face(ch, big) {
    const img = ch.img ? `background-image:url('${assetUrl(ch.img)}');` : "";
    return `<span class="face"${big ? " data-portrait" : ""} style="--c:${ch.c};${img}">${ch.img ? "" : esc(initials(ch.name))}</span>`;
  }
  function renderParty() {
    const ul = $("charList");
    $("charEmpty").hidden = S.chars.length > 0;
    ul.innerHTML = S.chars.map(ch => {
      const f = ch.mhp ? Math.max(0, Math.min(1, ch.hp / ch.mhp)) : 0;
      const can = ownsChar(ch);
      return `<li data-id="${ch.id}">${face(ch)}<div class="info"><b>${esc(ch.name)}</b>
        <span class="muted small">${esc((ch.cls || []).length ? ch.cls.map(c => `${c.n} ${c.lv}`).join(" / ") : ch.kind || "Level " + ch.level)} · ${esc(nameOf(ch.owner))}</span>
        <div class="hpbar"><i style="width:${f * 100}%"></i><b>${ch.hp}/${ch.mhp} HP${ch.thp ? ` +${ch.thp}` : ""} · AC ${ch.ac}</b></div></div>
        <div class="btns"><button type="button" class="btn small-btn" data-open>Sheet</button>${can ? `<button type="button" class="btn small-btn" data-place>On map</button>` : ""}</div></li>`;
    }).join("");
  }
  function placeChar(ch) {
    const sc = scene();
    if (sc.tokens.some(t => t.char === ch.id)) {
      const t = sc.tokens.find(x => x.char === ch.id);
      centreOn(t.x + 0.5, t.y + 0.5);
      selectToken(t.id);
      return note(`${ch.name} is already on this map.`);
    }
    const vx = cam.x + (viewport.clientWidth - panelW()) / 2 / cam.z, vy = cam.y + viewport.clientHeight / 2 / cam.z;
    action("tok_add", { sc: sc.id, tok: { name: ch.name, char: ch.id, c: ch.c, x: Math.max(0, Math.min(sc.cols - 1, Math.floor(vx))), y: Math.max(0, Math.min(sc.rows - 1, Math.floor(vy))) } });
  }
  function initParty() {
    $("newChar").addEventListener("click", () => openSheet(null, "build"));
    $("sheetSite").addEventListener("click", () => { $("sheetSite").href = `../../sheet/?c=${encodeURIComponent(slug || "")}`; });
    $("charList").addEventListener("click", e => {
      const li = e.target.closest("li");
      const ch = li && charById(li.dataset.id);
      if (!ch) return;
      if (e.target.closest("[data-place]")) placeChar(ch);
      else openSheet(ch.id);
    });
  }

  // ---- Character sheet -----------------------------------------------------------------------
  // The sheet, builder and level up live in charsheet.js (window.AceSheet), shared with games.aceclan.lol/sheet/.
  let sheetId = null, sheetMode = "sheet";
  function sheetIo(ch) {
    return {
      can: ownsChar(ch), dm: isDm(), names: S.names, conditions: S.conditions || [],
      send: (type, data) => action(type, data), roll: (expr, label) => roll(expr, label, ch.name),
      asset: assetUrl, note, close: () => closeModal("sheet"),
      place: () => { placeChar(ch); closeModal("sheet"); },
      levelUp: c => openSheet(c.id, "level"), rebuild: c => openSheet(c.id, "rebuild"),
      pickImage: async c => {
        const f = await pickFile();
        if (!f) return;
        try { action("char_img", { id: c.id, src: (await shrink(f, 256, true)).url }); }
        catch { note("That picture couldn't be used. Try a PNG or JPG."); }
      },
    };
  }
  function sheetWin() {
    const box = $("sheet");
    if (!box.firstElementChild || !box.firstElementChild.classList.contains("cs-win")) box.innerHTML = `<div class="win cs-win"></div>`;
    return box.firstElementChild;
  }
  function openSheet(id, mode = "sheet") {
    sheetId = id;
    sheetMode = mode;
    $("sheet").hidden = false;
    $("sheet").innerHTML = "";
    const win = sheetWin(), ch = id && charById(id);
    if (mode === "build" || mode === "rebuild") {
      AceSheet.builder(win, {
        name: mode === "build" ? "" : ch && ch.name, from: mode === "rebuild" ? ch : null,
        cancel: () => (mode === "rebuild" ? openSheet(id) : closeModal("sheet")),
        done: set => {
          if (mode === "rebuild") { action("char_edit", { id, set }); return openSheet(id); }
          const cid = newCharId();
          action("char_add", { cid, name: set.name, set });
          sheetId = cid; sheetMode = "sheet";
          $("sheet").innerHTML = "";
          sheetWin().innerHTML = `<p class="muted">Making ${esc(set.name)}…</p>`;
        },
      });
      return;
    }
    if (mode === "level") {
      AceSheet.levelUp(win, ch, {
        roll: (expr, label) => roll(expr, label, ch.name),
        cancel: () => openSheet(id),
        done: set => { action("char_edit", { id, set }); note(`${ch.name} is now level ${set.level}!`); FX.sound("ding"); openSheet(id); },
      });
      return;
    }
    renderSheet();
  }
  function newCharId() {
    const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), b => abc[b % abc.length]).join("");
  }
  function refreshSheet() {
    if (!sheetId || $("sheet").hidden) return;
    if (sheetMode !== "sheet") return;                    // the builder and level up keep their own state
    if (!charById(sheetId)) return;
    renderSheet();
  }
  function renderSheet() {
    const ch = charById(sheetId);
    if (!ch) return;
    AceSheet.render(sheetWin(), ch, sheetIo(ch));
  }
  function initSheet() {
    const box = $("sheet");
    box.addEventListener("click", e => { if (e.target === box) closeModal("sheet"); });
    AceSheet.data().catch(() => {});
  }

  // ---- Notes ---------------------------------------------------------------------------------
  const noteTimers = new Map();
  function renderNotes() {
    const ul = $("noteList");
    if (!ul.contains(document.activeElement)) {
      ul.innerHTML = S.notes.map(n => isDm()
        ? `<li data-id="${n.id}" class="${n.shared ? "shared" : ""}"><div class="row"><input class="title" value="${esc(n.title)}" data-k="title" maxlength="60" aria-label="Note title">
            <label class="check"><input type="checkbox" data-k="shared"${n.shared ? " checked" : ""}> Shared</label><button type="button" class="x" data-del aria-label="Delete note">✕</button></div>
            ${n.img ? `<img class="note-img" src="${assetUrl(n.img)}" alt="" data-open>` : ""}
            <textarea data-k="text" rows="4" aria-label="Note">${esc(n.text)}</textarea>
            <div class="row"><button type="button" class="btn small-btn" data-img>${n.img ? "Change picture" : "Add picture"}</button>${n.img ? `<button type="button" class="link-btn" data-noimg>Remove picture</button>` : ""}
            <button type="button" class="btn primary small-btn" data-show>Show everyone</button></div></li>`
        : `<li class="shared" data-id="${n.id}"><b>${esc(n.title)}</b>${n.img ? `<img class="note-img" src="${assetUrl(n.img)}" alt="" data-open>` : ""}<div class="note-text">${esc(n.text)}</div></li>`).join("");
    }
    $("noteEmpty").hidden = S.notes.length > 0;
    if (document.activeElement !== $("myNotes")) $("myNotes").value = S.mine || "";
  }
  function initNotes() {
    $("newNote").addEventListener("click", () => action("note_add", { title: "New note" }));
    const ul = $("noteList");
    ul.addEventListener("input", e => {
      const li = e.target.closest("li"), k = e.target.dataset.k;
      if (!li || !k || k === "shared") return;
      clearTimeout(noteTimers.get(li.dataset.id + k));
      noteTimers.set(li.dataset.id + k, setTimeout(() => action("note_edit", { id: li.dataset.id, [k]: e.target.value }), 700));
    });
    ul.addEventListener("change", e => {
      const li = e.target.closest("li");
      if (li && e.target.dataset.k === "shared") action("note_edit", { id: li.dataset.id, shared: e.target.checked });
    });
    ul.addEventListener("click", async e => {
      const li = e.target.closest("li");
      if (!li) return;
      const id = li.dataset.id;
      if (e.target.closest("[data-del]")) { aceAsk.yes("Delete this note?", { ok: "Delete", danger: true }).then(y => { if (y) action("note_del", { id }); }); }
      else if (e.target.closest("[data-open]")) openHandout(id);
      else if (e.target.closest("[data-show]")) action("note_show", { id });
      else if (e.target.closest("[data-noimg]")) action("note_img", { id, src: "" });
      else if (e.target.closest("[data-img]")) {
        const f = await pickFile();
        if (!f) return;
        note("Getting the picture ready…");
        try { action("note_img", { id, src: (await shrink(f, 2000, false)).url }); }
        catch { note("That picture couldn't be used. Try a PNG or JPG."); }
      }
    });
    let t = 0;
    $("myNotes").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => action("my_notes", { text: $("myNotes").value }), 700); });
  }

  // ---- Scenes (DM) ---------------------------------------------------------------------------
  function renderScenes() {
    if (!isDm()) return;
    const ul = $("sceneList");
    ul.innerHTML = S.scenes.map((sc, i) => `<li data-id="${sc.id}" class="${sc.id === viewSc ? "viewing" : ""}">
      <span class="nm">${esc(sc.name)}</span>${(() => {
        const here = Object.entries(S.at || {}).filter(([, id]) => id === sc.id).map(([q]) => nameOf(q));
        if (sc.id === S.active && here.length === Object.keys(S.at || {}).length) return `<span class="badge dm">Players here</span>`;
        return here.length ? `<span class="badge dm" title="${esc(here.join(", "))}">${esc(here.length > 2 ? here.length + " players" : here.join(", "))}</span>` : "";
      })()}
      <button type="button" class="mini" data-up${i === 0 ? " disabled" : ""} aria-label="Move up">↑</button>
      <button type="button" class="mini" data-down${i === S.scenes.length - 1 ? " disabled" : ""} aria-label="Move down">↓</button></li>`).join("");
    refreshSceneEdit();
  }
  function refreshSceneEdit() {
    if (!isDm()) return;
    const box = $("sceneEdit"), sc = scene();
    if (!sc || typingIn(box)) return;
    const img = picture(sc.img);
    box.innerHTML = `<label class="field">Scene name<input data-k="name" value="${esc(sc.name)}" maxlength="40"></label>
      <div class="row"><button type="button" class="btn small-btn" data-map>${sc.img ? "Change map picture" : "Add a map picture"}</button>
        ${sc.img ? `<button type="button" class="btn small-btn" data-nomap>Remove picture</button>` : ""}</div>
      <p class="muted small" style="margin:0">${sc.img ? "Line the grid up with the map: set how many squares wide the map is, then nudge it." : "No picture: a blank grid. Draw on it, or add a map picture."}</p>
      <div class="row"><label class="small muted">Squares across <input type="number" class="num" data-k="cols" value="${sc.cols}" min="1" max="${LIM.grid}"></label>
        <label class="small muted">Down <input type="number" class="num" data-k="rows" value="${sc.rows}" min="1" max="${LIM.grid}"${img ? " title=\"Worked out from the picture\"" : ""}></label></div>
      ${sc.img ? `<label class="small muted">Nudge map left / right<input type="range" min="-1" max="1" step="0.01" data-k="ox" value="${sc.ox}"></label>
        <label class="small muted">Nudge map up / down<input type="range" min="-1" max="1" step="0.01" data-k="oy" value="${sc.oy}"></label>` : ""}
      <div class="row"><label class="check"><input type="checkbox" data-k="grid"${sc.grid ? " checked" : ""}> Show grid</label>
        ${["#000000", "#ffffff", "#7c3aed"].map(c => `<button type="button" class="sw${sc.gc === c ? " on" : ""}" style="--c:${c}" data-gc="${c}" aria-label="Grid colour"></button>`).join("")}</div>
      <div class="row"><label class="check"><input type="checkbox" data-k="fog"${sc.fog ? " checked" : ""}> Fog of war</label>
        ${sc.fog ? `<button type="button" class="btn small-btn" data-fogall="1">Reveal all</button><button type="button" class="btn small-btn" data-fogall="0">Hide all</button>` : ""}</div>
      <label class="check" title="Players can't move their tokens through walls or shut doors (the DM always can)"><input type="checkbox" data-k="block"${sc.block !== false ? " checked" : ""}> Walls stop players</label>
      ${sc.fog ? `<label class="check"><input type="checkbox" data-k="auto"${sc.auto ? " checked" : ""}> Reveal as the party explores</label>
        <p class="muted small" style="margin:0">The fog clears around the players' tokens as they move, as far as each one sees (Sight on its card) and not through walls or shut doors. Draw walls with the wall tool (W).</p>` : ""}
      <div class="row">${sc.id !== S.active ? `<button type="button" class="btn primary small-btn" data-show>Show to players</button>` : ""}
        <button type="button" class="btn small-btn" data-copy>Copy scene</button><button type="button" class="btn danger small-btn" data-del>Delete scene</button></div>`;
  }
  function rowsFor(sc, cols) {
    const img = picture(sc.img);
    return img ? Math.max(1, Math.min(LIM.grid, Math.round(cols * img.naturalHeight / img.naturalWidth))) : sc.rows;
  }
  function initScenes() {
    $("newScene").addEventListener("click", async () => {
      const name = await askText("New scene", "Scene " + (S.scenes.length + 1), { label: "Name", max: 40, ok: "Make it" });
      if (name !== null) action("scene_add", { name: name.trim() || "New scene", cols: 24, rows: 16 });
    });
    $("sceneList").addEventListener("click", e => {
      const li = e.target.closest("li");
      if (!li) return;
      if (e.target.closest("[data-up]")) return action("scene_move", { sc: li.dataset.id });
      if (e.target.closest("[data-down]")) return action("scene_move", { sc: li.dataset.id, down: true });
      viewSc = li.dataset.id;
      selectToken(null);
      fitView();
      renderAll();
    });
    const box = $("sceneEdit");
    box.addEventListener("input", e => {
      const sc = scene(), k = e.target.dataset.k;
      if ((k === "ox" || k === "oy") && sc) { sc[k] = Number(e.target.value); redraw(); }
    });
    box.addEventListener("change", e => {
      const sc = scene(), k = e.target.dataset.k;
      if (!sc || !k) return;
      if (k === "grid" || k === "fog" || k === "auto" || k === "block") action("scene_edit", { sc: sc.id, [k]: e.target.checked });
      else if (k === "name") action("scene_edit", { sc: sc.id, name: e.target.value });
      else if (k === "cols") { const cols = Number(e.target.value) || sc.cols; action("scene_edit", { sc: sc.id, cols, rows: rowsFor(sc, cols) }); }
      else if (k === "rows") action("scene_edit", { sc: sc.id, rows: Number(e.target.value) || sc.rows });
      else action("scene_edit", { sc: sc.id, [k]: Number(e.target.value) });
      e.target.blur();
    });
    box.addEventListener("click", async e => {
      const sc = scene(), b = e.target.closest("button");
      if (!sc || !b) return;
      if (b.dataset.gc) action("scene_edit", { sc: sc.id, gc: b.dataset.gc });
      else if (b.dataset.fogall) action("fog_all", { sc: sc.id, show: b.dataset.fogall === "1" });
      else if (b.dataset.show != null) showScene(sc.id);
      else if (b.dataset.copy != null) action("scene_copy", { sc: sc.id });
      else if (b.dataset.nomap != null) action("scene_img", { sc: sc.id, src: "" });
      else if (b.dataset.del != null) { aceAsk.yes(`Delete the scene "${sc.name}", with its tokens and drawings?`, { ok: "Delete", danger: true }).then(y => { if (y) action("scene_del", { sc: sc.id }); }); }
      else if (b.dataset.map != null) importMap(sc);
    });
    $("scenePick").addEventListener("change", e => { viewSc = e.target.value; wallPts = null; selectToken(null); fitView(); renderAll(); });
    $("showScene").addEventListener("click", () => showScene(viewSc));
    $("asPlayerBtn").addEventListener("click", () => { if (S && S.playAs) action("play_as", { id: null }); else setAsPlayer(!asPlayer); });
    $("fakeBtn").addEventListener("click", makeFake);
    $("viewAsPick").addEventListener("change", e => {
      const v = e.target.value;
      e.target.blur();
      if (v === "*") { if (S.playAs) { wantAny = true; action("play_as", { id: null }); } else setAsPlayer(true); }
      else if (v) { if (asPlayer) setAsPlayer(false); action("play_as", { id: v }); }
      else if (S.playAs) action("play_as", { id: null });
      else if (asPlayer) setAsPlayer(false);
    });
    $("fakeBtn2").addEventListener("click", makeFake);
  }

  // ---- Room ----------------------------------------------------------------------------------
  function renderRoom() {
    $("campLink").value = campLink(slug);
    $("myName").textContent = nameOf(me);
    $("myRole").textContent = isDm() ? "DM" : "Player";
    $("myRole").className = "badge" + (isDm() ? " dm" : "");
    const online = new Set(S.players.filter(p => p.online).map(p => p.id));
    const ids = Object.keys(S.names).sort((a, b) => online.has(b) - online.has(a));
    const fakes = S.fakes || {};
    $("people").innerHTML = ids.map(q => {
      const dm = S.dms.includes(q), owner = q === S.owner;
      if (q in fakes) return `<li><span class="dot off"></span><span class="nm" style="color:${colourOf(q)}">${esc(S.names[q])}${q === me ? " (you)" : ""}</span>
        <span class="badge">pretend</span>${q === S.playAs ? "" : `<button type="button" class="link-btn" data-playas="${q}">Play as</button>`}
        <button type="button" class="link-btn" data-unfake="${q}">Delete</button></li>`;
      return `<li><span class="dot${online.has(q) ? "" : " off"}"></span><span class="nm" style="color:${colourOf(q)}">${esc(S.names[q])}${q === me ? " (you)" : ""}</span>
        ${dm ? `<span class="badge dm">${owner ? "DM, maker" : "DM"}</span>` : ""}
        ${S.isOwner && !owner ? `<button type="button" class="link-btn" data-dm="${q}" data-on="${dm ? "" : "1"}">${dm ? "Make player" : "Make DM"}</button>` : ""}</li>`;
    }).join("");
    $("dmCode").textContent = S.dmcode || "";
    $("newCode").hidden = !S.isOwner;
    if (document.activeElement !== $("perSq")) $("perSq").value = S.settings.per;
    if (document.activeElement !== $("unit")) $("unit").value = S.settings.unit;
    $("splitOk").checked = !!S.settings.split;
    $("deleteCamp").hidden = !S.isOwner;
  }
  function initRoom() {
    $("copyLink").addEventListener("click", () => copyText(campLink(slug), m => { $("linkNote").textContent = m; }));
    $("renameBtn").addEventListener("click", () => { $("renameForm").hidden = false; $("renameInput").value = AceLive.name(); $("renameInput").focus(); });
    $("renameForm").addEventListener("submit", e => {
      e.preventDefault();
      const n = $("renameInput").value.trim();
      if (!n) return;
      AceLive.setName(n);
      action("rename", { name: n });
      $("renameForm").hidden = true;
    });
    $("people").addEventListener("click", e => {
      const b = e.target.closest("[data-dm]");
      if (b) action("set_dm", { player: b.dataset.dm, on: !!b.dataset.on });
      const pa = e.target.closest("[data-playas]");
      if (pa) action("play_as", { id: pa.dataset.playas });
      const un = e.target.closest("[data-unfake]");
      if (un) { const fid = un.dataset.unfake; aceAsk.yes(`Delete ${S.names[fid]}? Their tokens go too.`, { ok: "Delete", danger: true }).then(y => { if (y) action("fake_del", { id: fid }); }); }
    });
    $("newCode").addEventListener("click", () => action("new_dm_code"));
    $("claimForm").addEventListener("submit", e => { e.preventDefault(); action("claim_dm", { code: $("claimCode").value }); $("claimCode").value = ""; });
    $("perSq").addEventListener("change", () => action("settings", { per: Number($("perSq").value) || 5 }));
    $("unit").addEventListener("change", () => action("settings", { unit: $("unit").value }));
    $("splitOk").addEventListener("change", () => action("settings", { split: $("splitOk").checked }));
    $("clearChat").addEventListener("click", async () => { if (await aceAsk.yes("Clear the whole chat and roll history?", { ok: "Clear", danger: true })) action("clear_chat"); });
    $("deleteCamp").addEventListener("click", () => {
      aceAsk.yes(`Delete "${S.camp.name}" for everyone, with all its maps, characters and notes? This can't be undone.`, { ok: "Delete campaign", danger: true }).then(y => { if (y) action("delete_campaign"); });
    });
  }

  // ---- Panel and tabs ------------------------------------------------------------------------
  let tab = "chat";
  const $$tab = name => document.querySelector(`.tt-tabs [data-tab="${name}"]`);
  function setTab(name) {
    tab = name;
    document.querySelectorAll(".tt-tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".tt-pane").forEach(p => { p.hidden = p.dataset.pane !== name; });
    $$tab(name).classList.remove("ping");
    if (name === "chat") $("log").scrollTop = $("log").scrollHeight;
  }
  function setPanel(open) {
    $("panel").classList.toggle("closed", !open);
    $("panelBtn").setAttribute("aria-expanded", String(open));
    $("panelBtn").textContent = open ? "Close" : "Panel";
    $("gameView").classList.toggle("panel-closed", !open);    // wide screens: the map takes the panel's room too
    resize();
  }

  // ---- Start ---------------------------------------------------------------------------------
  function init() {
    document.body.classList.toggle("extras", EXTRAS);
    for (const [k, on] of Object.entries(FEAT)) document.body.classList.toggle("f-" + k, on);
    initStats();
    initSrd();
    document.querySelectorAll(".tt-tools [data-tool]").forEach(b => b.addEventListener("click", () => setTool(b.dataset.tool)));
    const MODE_ICON = {"play": "<svg class=\"ic\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><polyline points=\"14.5 17.5 3 6 3 3 6 3 17.5 14.5\"/> <line x1=\"13\" x2=\"19\" y1=\"19\" y2=\"13\"/> <line x1=\"16\" x2=\"20\" y1=\"16\" y2=\"20\"/> <line x1=\"19\" x2=\"21\" y1=\"21\" y2=\"19\"/> <polyline points=\"14.5 6.5 18 3 21 3 21 6 17.5 9.5\"/> <line x1=\"5\" x2=\"9\" y1=\"14\" y2=\"18\"/> <line x1=\"7\" x2=\"4\" y1=\"17\" y2=\"20\"/> <line x1=\"3\" x2=\"5\" y1=\"19\" y2=\"21\"/></svg>", "map": "<svg class=\"ic\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z\"/> <path d=\"M15 5.764v15\"/> <path d=\"M9 3.236v15\"/></svg>", "script": "<svg class=\"ic\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z\"/></svg>", "tokens": "<svg class=\"ic\" viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path d=\"M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2\"/> <circle cx=\"9\" cy=\"7\" r=\"4\"/> <path d=\"M22 21v-2a4 4 0 0 0-3-3.87\"/> <path d=\"M16 3.13a4 4 0 0 1 0 7.75\"/></svg>"};   // Lucide icons (ISC licence, see dnd/CREDITS.md)
    $("modeBar").innerHTML = MODES.map(([m, label]) => `<button type="button" data-mode="${m}" title="${label}">${MODE_ICON[m]}<span class="lbl">${label}</span></button>`).join("");
    $("modeBar").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setMode(b.dataset.mode); });
    $("addTokenBtn").addEventListener("click", () => openTokenForm());
    $("tokenForm").addEventListener("click", e => { if (e.target === $("tokenForm")) closeModal("tokenForm"); });
    $("zoomIn").addEventListener("click", () => zoomAt(cam.z * 1.25));
    $("zoomOut").addEventListener("click", () => zoomAt(cam.z / 1.25));
    $("fitBtn").addEventListener("click", fitView);
    $("findBtn").addEventListener("click", findMine);
    document.querySelectorAll(".tt-tabs button").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
    $("panelBtn").addEventListener("click", () => setPanel($("panel").classList.contains("closed")));
    initCard();
    initLib();
    initChat();
    initTurns();
    initParty();
    initItems();
    initCampFiles();
    initWorld();
    initCheat();
    initBoard();
    initSheet();
    initNotes();
    initScenes();
    initRoom();
    setTool("select");
    if (!EXTRAS) setTab(FEAT.sheets ? "party" : "room");
    if (EMBED) initEmbed();
    initStart();
  }

  // ---- In the ACE Hangout (a frame on the 3D Tabletop room) ------------------------------------
  function initEmbed() {
    document.body.classList.add("tt-embed", "tt-tableview");
    const back = document.querySelector(".tt-top a.tb");
    if (back) {
      back.title = "Back to the 3D table (Esc)";
      back.setAttribute("aria-label", "Back to the 3D table");
      back.addEventListener("click", e => { e.preventDefault(); toParent({ type: "ace-table-back" }); });
    }
    addEventListener("keydown", e => {               // Esc with nothing else open goes back to the table
      if (e.key !== "Escape" || tableView || act || document.querySelector(".tt-modal:not([hidden])")) return;
      toParent({ type: "ace-table-back" });
    });
    const toParent = m => { try { parent.postMessage(m, location.origin); } catch { /* not framed */ } };
    window.aceTable = {
      canvas,
      get paints() { return paints; },
      get state() { return S; },
      get me() { return me; },
      get table() { return tableView; },
      isDm: () => isDm(),
      scene: () => scene(),
      /** Is something waiting for you on the full tabletop (a handout, a question, a sheet)? */
      attention: () => !!document.querySelector(".tt-modal:not([hidden])") || !$("cutBars").hidden,
      /** true: the 3D table's view (just the map, fitted). false: the full tabletop to play on. */
      setTable(on) {
        tableView = !!on;
        document.body.classList.toggle("tt-tableview", tableView);
        if (tableView && act) cancelAct();
        resize();
        if (tableView || firstState) fitView();
        else if (S) { firstState = false; fitView(); }
        if (!tableView) viewport.focus();
      },
      /** The scene as the table shows it: where each token stands on this canvas. */
      view() {
        const sc = scene();
        if (!sc) return null;
        return {
          cols: sc.cols, rows: sc.rows, cam: { ...cam }, dpr, W: canvas.width, H: canvas.height, sc: sc.id,
          tokens: sc.tokens.filter(t => !drags.get(t.id)?.off).map(t => { const p = tokenPos(t); return { id: t.id, name: t.name, c: t.c, size: t.size, x: p.x, y: p.y,
            hidden: !!t.hidden, hp: t.hp, mhp: t.mhp, owner: t.owner || "", img: picture(t.img) || null, icon: iconPath(t) || null }; }),
        };
      },
      /** A dice roll on the server (fair for everyone): cb(error or null). */
      roll(expr, label, opts = {}, cb) {
        if (!socket) return cb && cb("Not at a campaign yet.");
        socket.timeout(8000).emit("action", { type: "roll", expr, label, mode: opts.mode || "", to: opts.dm ? "dm" : null },
          (err, res) => cb && cb(err ? "The game server didn't answer." : (res && res.error) || null));
      },
      onState(fn) { embedHooks.push(fn); if (S) fn(S, null); },
    };
    toParent({ type: "ace-table-ready" });
  }
  // For treasure.js (loot and shops): more hooks on the same window.aceTT the encounter builder uses.
  Object.defineProperties(window.aceTT, Object.getOwnPropertyDescriptors({
    get me() { return me; },
    askFields, askText, setTab, setPanel,
    /** An action whose answer you want back (like loot_roll): resolves to the reply, or null on an error. */
    ask(type, extra = {}) {
      return new Promise(done => {
        if (!socket) return done(null);
        socket.timeout(15000).emit("action", { type, ...extra }, (err, res) => {
          if (err) { note("The server didn't answer. Check your connection and try again."); return done(null); }
          if (res && res.error) { note(res.error); return done(null); }
          done(res || {});
        });
      });
    },
  }));
  init();
})();
