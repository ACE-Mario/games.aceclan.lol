// Stand-in game data for testing the daily games (ACEdle, Squads, Map Pin, ACE Mini, Sound Check) without the
// internet: Data Dragon, valorant-api.com, CommunityDragon sounds and the RIOT API (leaderboards, today's puzzle)
// are answered from made-up data that has the same shape as the real thing. Champion and agent NAMES are the
// real ones (from acedle/champions.txt and agents.txt) so the pickers behave like the real game; the stats,
// pictures and maps are invented. Pictures are little SVG cards with the name on them.
//
//   const mocks = require("./daily_mocks");
//   await mocks.route(context, { day: 38, riot: true });   // riot: false = the clan PC is "offline"
//
// Used by daily_browsers.js.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..", "..");

const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rows = f => fs.readFileSync(path.join(ROOT, f), "utf8").split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith("#")).map(l => l.split("|").map(s => s.trim()));

const CLASSES = ["Fighter", "Mage", "Assassin", "Tank", "Marksman", "Support"];
const RES = ["Mana", "Mana", "Mana", "Energy", "None", "Fury", "Rage"];
const VER = "16.24.1";
const DD = "https://ddragon.leagueoflegends.com";

const champions = rows("daily/acedle/champions.txt").map(([name, , reach = ""]) => {
  const id = name.replace(/[^A-Za-z]/g, "").replace(/^./, c => c.toUpperCase());
  const h = hash(name);
  const melee = /melee/i.test(reach) || (!/ranged/i.test(reach) && h % 2);
  return {
    id, key: String(1 + (h % 900)), name, title: `the ${["Wanderer", "Storm", "Blade", "Lantern", "Tide", "Ember"][h % 6]} of ${name}`,
    tags: [CLASSES[h % 6], CLASSES[(h >> 3) % 6]].filter((t, i, a) => a.indexOf(t) === i),
    partype: RES[(h >> 5) % RES.length], stats: { attackrange: melee ? 125 + (h % 50) : 475 + (h % 200) },
    blurb: `${name} grew up far from the fields of war, but trouble always found them. Today ${name.split(" ")[0]} walks the Rift looking for a fight worth having, and nobody who has met ${name} forgets it.`,
    image: { full: `${id}.png` },
  };
});
const ITEM_WORDS = ["Dusk", "Ember", "Frost", "Tide", "Storm", "Ruin", "Dawn", "Thorn", "Echo", "Vow"];
const ITEM_KINDS = ["Blade", "Plate", "Staff", "Bow", "Crown", "Greaves", "Mantle", "Edge"];
const TAGS = ["CriticalStrike", "LifeSteal", "SpellBlock", "Armor", "Mana", "AttackSpeed", "Boots"];
const items = {};
let iid = 3000;
for (const w of ITEM_WORDS) for (const k of ITEM_KINDS.slice(0, 4)) {
  const name = `${k} of ${w}`, h = hash(name);
  const tags = [TAGS[h % 7], TAGS[(h >> 4) % 7]];
  items[iid] = { name, maps: { 11: true }, gold: { purchasable: true, total: 900 + (h % 23) * 100 }, into: [], tags, image: { full: `${iid}.png` },
                 description: `<mainText><stats>${tags.map(t => `<attention>${10 + h % 40}</attention> ${t}`).join("<br>")}</stats></mainText>` };
  iid++;
}
// Summoner spells and keystone runes (real names, so hand-made Squads tiles find their pictures).
const SPELLS = ["Flash", "Ignite", "Teleport", "Exhaust", "Heal", "Barrier", "Ghost", "Cleanse", "Smite"];
const RUNES = [["Precision", ["Press the Attack", "Lethal Tempo", "Fleet Footwork", "Conqueror"]], ["Domination", ["Electrocute", "Dark Harvest", "Hail of Blades"]],
  ["Sorcery", ["Summon Aery", "Arcane Comet", "Phase Rush"]], ["Resolve", ["Grasp of the Undying", "Aftershock", "Guardian"]],
  ["Inspiration", ["Glacial Augment", "Unsealed Spellbook", "First Strike"]]];
const ROLES = ["Duelist", "Initiator", "Controller", "Sentinel"];
const agents = rows("daily/acedle/agents.txt").map(([name]) => {
  const h = hash(name), slug = name.toLowerCase().replace(/[^a-z]/g, "");
  return {
    displayName: name, isPlayableCharacter: true, role: { displayName: ROLES[h % 4] },
    displayIcon: `https://media.valorant-api.com/agents/${slug}/displayicon.png`,
    abilities: ["Ability1", "Ability2", "Grenade", "Ultimate", "Passive"].map((slot, i) => ({
      slot, displayName: `${name} ${["Dash", "Veil", "Snare", "Finale", "Instinct"][i]}`,
      displayIcon: slot === "Passive" ? null : `https://media.valorant-api.com/agents/${slug}/abilities/${slot.toLowerCase()}.png` })),
  };
});
const WEAPONS = [["Classic", "Sidearm", 0], ["Shorty", "Sidearm", 150], ["Frenzy", "Sidearm", 450], ["Ghost", "Sidearm", 500], ["Sheriff", "Sidearm", 800],
  ["Stinger", "SMG", 1100], ["Spectre", "SMG", 1600], ["Bucky", "Shotgun", 850], ["Judge", "Shotgun", 1850], ["Bulldog", "Rifle", 2050],
  ["Guardian", "Rifle", 2250], ["Phantom", "Rifle", 2900], ["Vandal", "Rifle", 2900], ["Marshal", "Sniper", 950], ["Outlaw", "Sniper", 2400],
  ["Operator", "Sniper", 4700], ["Ares", "Heavy", 1600], ["Odin", "Heavy", 3200]];
const weapons = WEAPONS.map(([n, cat, cost]) => ({ displayName: n, category: `EEquippableCategory::${cat}`, shopData: cost ? { cost } : (n === "Classic" ? { cost: 0 } : null),
  displayIcon: `https://media.valorant-api.com/weapons/${n.toLowerCase()}/displayicon.png`, weaponStats: { fireRate: 2 + (hash(n) % 12) } }));
const MAPS = ["Abyss", "Ascent", "Bind", "Breeze", "Fracture", "Haven", "Icebox", "Lotus", "Pearl", "Split", "Sunset"];
const REGIONS = [["A", "Main"], ["A", "Site"], ["A", "Lobby"], ["A", "Heaven"], ["B", "Main"], ["B", "Site"], ["B", "Link"], ["Mid", "Courtyard"],
  ["Mid", "Top"], ["Attacker Side", "Spawn"], ["Defender Side", "Spawn"], ["Mid", "Catwalk"]];
const maps = MAPS.map(n => {
  const slug = n.toLowerCase(), h = hash(n);
  return {
    displayName: n, tacticalDescription: h % 3 ? "A/B Sites" : "A/B/C Sites",
    displayIcon: `https://media.valorant-api.com/maps/${slug}/displayicon.png`, listViewIcon: `https://media.valorant-api.com/maps/${slug}/listviewicon.png`,
    splash: `https://media.valorant-api.com/maps/${slug}/splash.png`, xMultiplier: 1e-4, yMultiplier: 1e-4, xScalarToAdd: 0, yScalarToAdd: 0,
    callouts: REGIONS.map(([sup, reg], i) => ({ superRegionName: sup, regionName: reg,
      location: { x: 800 + (hash(n + i) % 8400), y: 800 + (hash(i + n) % 8400) } })),
  };
});
const clan = ["ACE Mario", "ACE Dan", "ACE Kiwi", "ACE Lulu", "ACE Bean", "ACE Jet", "ACE Moss", "ACE Pip"].map((name, i) => ({
  name, region: ["oce", "oce", "na", "oce", "euw", "oce", "oce", "na"][i], rank: ["Gold II", "Platinum IV", "Silver I", "Emerald III", "Unranked", "Diamond IV", "Bronze II", "Gold IV"][i],
  roles: [["Mid"], ["Jungle", "Top"], ["Support"], ["ADC"], ["Top"], ["Mid", "Support"], ["Jungle"], ["ADC", "Mid"]][i],
  topChamp: champions[i * 7 % champions.length].name, agent: agents[i * 3 % agents.length].displayName, games: i % 3 ? ["league", "valorant"] : ["league"],
}));

// A small SVG card: the name on a colour from it. Wide = a weapon or map banner.
function svg(label, w = 120, h = 120) {
  const hue = hash(label) % 360;
  const t = String(label).replace(/[<&>"]/g, "").slice(0, 18);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},45%,38%)"/><stop offset="1" stop-color="hsl(${(hue + 50) % 360},50%,22%)"/></linearGradient></defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * 0.7}" cy="${h * 0.3}" r="${Math.min(w, h) * 0.22}" fill="hsl(${hue},60%,60%)" opacity=".5"/>
  <text x="50%" y="58%" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${Math.max(10, Math.min(w, h) / 7)}" fill="#fff">${t}</text></svg>`;
}
// A made-up minimap: lanes and a river for the Rift, rooms and corridors for VALORANT maps.
function minimap(name, rift) {
  if (rift) return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="#1d3b2a"/>
    <path d="M84 925 L84 71 L920 71 M84 925 L920 925 L920 71 M84 925 L920 71" stroke="#c8b48a" stroke-width="34" fill="none"/>
    <path d="M60 300 Q500 520 700 940" stroke="#2c5d7a" stroke-width="60" fill="none" opacity=".7"/></svg>`;
  const h = hash(name);
  const rooms = Array.from({ length: 9 }, (_, i) => { const x = 80 + (hash(name + i * 7) % 760), y = 80 + (hash(i * 13 + name) % 760); return `<rect x="${x}" y="${y}" width="${90 + h % 60}" height="${70 + i * 9}" rx="8" fill="#9aa3b5"/>`; });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 1000 1000"><rect width="1000" height="1000" fill="none"/>
    <path d="M120 500 H880 M500 120 V880" stroke="#9aa3b5" stroke-width="70"/>${rooms.join("")}</svg>`;
}
// A short tone, so Sound Check's player has something to play.
// A made-up "voice line": 1.2 to 2.2 seconds of tone with a few syllable-like swells, so the waveform has a shape.
function wav(seed) {
  const rate = 8000, n = Math.round(rate * (1.2 + (hash(seed) % 10) / 10)), f = 300 + (hash(seed) % 500);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const swell = 0.35 + 0.65 * Math.abs(Math.sin(i / rate * Math.PI * (2 + hash(seed) % 3)));
    b.writeInt16LE(Math.round(Math.sin(i / rate * f * 2 * Math.PI) * 9000 * swell * Math.min(1, (n - i) / 800)), 44 + i * 2);
  }
  return b;
}

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });

async function route(ctx, o = {}) {
  const day = o.day || 38, boards = {};
  // Per-stage results for ACEdle's board rows (keyed by stage, like RIOT API's): Dan gets most, Kiwi misses some.
  const ACEDLE_KEYS = ["word", "champion", "lore", "ability", "emoji", "splash", "item", "valagent", "agent", "gear", "ace"];
  const runOf = miss => Object.fromEntries(ACEDLE_KEYS.map((k, i) => [k, { solved: i % miss !== 0, guesses: i % miss ? 1 + i % 3 : 6 }]));
  const lb = () => ({ scores: [{ name: "ACE Dan", points: 840, stages: runOf(5), detail: { solved: 4, mistakes: 1, pins: [950, 700, 300, 0, 1000], checks: 1, reveals: 0, time: 75 } },
                               { name: "ACE Kiwi", points: 610, stages: runOf(3), detail: { solved: 3, mistakes: 4, pins: [500, 200, 900, 600, 100], checks: 0, reveals: 2, time: 140 } }],
                      allTime: [{ name: "ACE Dan", points: 9120, days: 31, best: -61 }, { name: "ACE Kiwi", points: 7400, days: 28, best: -80 }] });
  await ctx.route(/^https:\/\/ddragon\.leagueoflegends\.com\//, r => {
    const u = r.request().url();
    if (u.endsWith("/api/versions.json")) return json(r, [VER, "16.23.1"]);
    if (/champion\.json$/.test(u)) return json(r, { data: Object.fromEntries(champions.map(c => [c.id, c])) });
    if (/item\.json$/.test(u)) return json(r, { data: items });
    if (/summoner\.json$/.test(u)) return json(r, { data: Object.fromEntries(SPELLS.map(n => [n, { name: n, modes: ["CLASSIC"], image: { full: `Summoner${n}.png` } }])) });
    if (/runesReforged\.json$/.test(u)) return json(r, RUNES.map(([name, keys]) => ({ name, slots: [{ runes: keys.map(k => ({ name: k, icon: `perk-images/Styles/${name}/${k.replace(/\W/g, "")}.png` })) }] })));
    const one = /\/champion\/(\w+)\.json$/.exec(u);
    if (one) {
      const c = champions.find(x => x.id === one[1]) || champions[0];
      return json(r, { data: { [c.id]: { ...c, passive: { name: `${c.name}'s Gift`, image: { full: `${c.id}_P.png` } },
        spells: ["Q", "W", "E", "R"].map(k => ({ name: `${c.name.split(" ")[0]} ${{ Q: "Strike", W: "Ward", E: "Leap", R: "Finale" }[k]}`, image: { full: `${c.id}${k}.png` } })) } } });
    }
    if (/map11\.png$/.test(u)) return r.fulfill({ contentType: "image/svg+xml", body: minimap("rift", true) });
    const name = decodeURIComponent(u.split("/").pop().replace(/\.(png|jpg)$/, "")).replace(/_0$/, "");
    if (/splash/.test(u)) return r.fulfill({ contentType: "image/svg+xml", body: svg(name, 1215, 717) });
    return r.fulfill({ contentType: "image/svg+xml", body: svg(name) });
  });
  await ctx.route(/^https:\/\/valorant-api\.com\//, r => {
    const u = r.request().url();
    if (/\/agents/.test(u)) return json(r, { data: agents });
    if (/\/weapons/.test(u)) return json(r, { data: weapons });
    if (/\/maps/.test(u)) return json(r, { data: maps });
    return json(r, { data: [] });
  });
  await ctx.route(/^https:\/\/media\.valorant-api\.com\//, r => {
    const p = r.request().url().split("/"), what = p[3], name = p[4], file = p.pop();
    if (what === "maps" && file === "displayicon.png") return r.fulfill({ contentType: "image/svg+xml", body: minimap(name) });
    const wide = what === "weapons" || /splash|listview/.test(file);
    return r.fulfill({ contentType: "image/svg+xml", body: wide ? svg(name, /splash/.test(file) ? 1200 : 400, /splash/.test(file) ? 675 : 120) : svg(/abilities/.test(p.join("/")) ? file.replace(".png", "") : name) });
  });
  // Sounds. o.noSound = every sound 404s; o.missing = a regex of sound URLs that 404 (Sound Check should swap
  // those for another before you see them); o.noCors = no CORS header (the game falls back to plain <audio>).
  await ctx.route(/^https:\/\/raw\.communitydragon\.org\//, r => {
    const url = r.request().url(), cors = o.noCors ? {} : { "Access-Control-Allow-Origin": "*" };
    if (o.noSound || (o.missing && o.missing.test(url))) return r.fulfill({ status: 404, headers: cors, body: "" });
    return r.fulfill({ contentType: "audio/wav", headers: cors, body: wav(url) });
  });
  await ctx.route(/^https:\/\/universe-meeps\.leagueoflegends\.com\//, r => r.abort());
  await ctx.route(/^https:\/\/aceclan\.lol\//, r => r.fulfill({ contentType: "text/html", body: `<script>const players = [\n${clan.map(m => JSON.stringify(m)).join(",\n")}\n  ];</script>` }));
  await ctx.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, r => r.abort());
  await ctx.route(/^http:\/\/localhost:5080\//, r => {
    if (o.riot === false) return r.abort("connectionrefused");
    const u = new URL(r.request().url());
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST" } });
    if (u.pathname === "/acedle/today") return json(r, { day, skipped: 0, ace: clan[day % clan.length].name });
    if (u.pathname === "/clan") return json(r, { members: clan });
    const m = /^\/(?:daily\/([\w-]+)|acedle)\/(leaderboard|score)$/.exec(u.pathname);
    if (m) {
      const g = m[1] || "acedle", b = (boards[g] ||= lb());
      if (m[2] === "score") {
        const body = JSON.parse(r.request().postData() || "{}");
        b.scores.splice(1, 0, { name: body.name, points: 700, stages: Object.fromEntries((body.stages || []).map(s => [s.stage, s])), detail: { solved: 4, mistakes: 0, pins: [1000, 900, 500, 200, 0], checks: 0, reveals: 0, time: 90, ...(body.run || {}) } });
        return json(r, { ok: true });
      }
      return json(r, b);
    }
    return json(r, { error: "not found" }, 404);
  });
}

module.exports = { route, champions, agents, weapons, maps, clan, items };
