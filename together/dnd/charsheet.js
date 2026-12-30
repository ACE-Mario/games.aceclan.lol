// ACE Tabletop character sheets: the sheet itself (D&D Beyond style: abilities, saves, skills, actions, spells,
// inventory, features), the step-by-step character builder and the level-up wizard, all from the SRD 5.1
// (srd/chars.json for races, classes and backgrounds; srd/srd.js, when it's there, for spell and item text).
// Used by the 2D table (dnd.js, in its pop-up) and by the stand-alone sheet site (games.aceclan.lol/sheet/).
//
// The host page gives each call an "io" object:
//   io.can        may this person change the sheet (owner or DM)
//   io.dm         is this person a DM
//   io.names      {playerId: name}
//   io.send(type, data)          a Tabletop room action ("char_edit", "char_rest", "char_add", ...)
//   io.roll(expr, label)         roll on the server for this character, so everyone (and the 3D dungeon) sees it
//   io.place()    optional: put this character's token on the map
//   io.close()    optional: shows a close button
//   io.conditions the campaign's list of conditions
// The sheet keeps both the plain numbers every reader uses (abil, ac, hp, mhp, slots, saves, skills, pb, level...)
// and how it was built (cls, race, bg, build) so levelling up knows what to add.
window.AceSheet = (() => {
  "use strict";
  const BASE = (() => {
    const s = document.currentScript && document.currentScript.src;
    return s ? s.slice(0, s.lastIndexOf("/") + 1) : "../together/dnd/";
  })();
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ABIL = ["str", "dex", "con", "int", "wis", "cha"];
  const ABIL_NAME = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
  const mod = v => Math.floor(((Number(v) || 10) - 10) / 2);
  const sign = n => (n >= 0 ? "+" : "") + n;
  const ord = n => n + (["th", "st", "nd", "rd"][(n % 100 - 20) % 10] || ["th", "st", "nd", "rd"][n % 100] || "th");
  const cap = s => String(s || "").replace(/\b\w/g, c => c.toUpperCase()).replace(/ Of /g, " of ");
  const STD_ARRAY = [15, 14, 13, 12, 10, 8];
  const POINT_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  // Cantrips that attack: dice at 1st level, spell attack or the save it asks for, damage type.
  const CANTRIP_ATK = {
    "Fire Bolt": ["1d10", "atk", "fire"], "Eldritch Blast": ["1d10", "atk", "force"], "Ray of Frost": ["1d8", "atk", "cold"],
    "Shocking Grasp": ["1d8", "atk", "lightning"], "Chill Touch": ["1d8", "atk", "necrotic"], "Produce Flame": ["1d8", "atk", "fire"],
    "Sacred Flame": ["1d8", "dex", "radiant"], "Vicious Mockery": ["1d4", "wis", "psychic"], "Poison Spray": ["1d12", "con", "poison"],
    "Acid Splash": ["1d6", "dex", "acid"], "Thorn Whip": ["1d6", "atk", "piercing"],
  };
  const RACE_SRC = ["Tiefling", "High Elf"];       // racial spells: cast without a slot (Hellish Rebuke, Darkness once per long rest)
  const COLOURS = ["#e5484d", "#f76b15", "#d6a100", "#2f9e44", "#12a594", "#3e63dd", "#8e4ec6", "#d6409f"];

  // ---- Data --------------------------------------------------------------------------------------------------------
  let D = null, loading = null, SRD = null;
  const spellInfo = new Map(), gearInfo = new Map();
  function data() {
    if (D) return Promise.resolve(D);
    if (loading) return loading;
    loading = fetch(BASE + "srd/chars.json?v=20261208").then(r => r.json()).then(async d => {
      D = d;
      D.cls = Object.fromEntries(d.classes.map(c => [c.n, c]));
      D.race = Object.fromEntries(d.races.map(r => [r.id, r]));
      D.wep = Object.fromEntries(d.weapons.map(w => [w.n.toLowerCase(), w]));
      D.arm = Object.fromEntries(d.armor.map(a => [a.n.toLowerCase(), a]));
      D.sp = Object.fromEntries(d.spells.map(s => [s.n.toLowerCase(), s]));
      D.spId = Object.fromEntries(d.spells.map(s => [s.id, s]));
      try { await loadSrd(); } catch { /* the spell text is a nice extra */ }
      return D;
    });
    return loading;
  }
  function loadSrd() {
    const go = () => window.ACE_SRD && window.ACE_SRD.load ? window.ACE_SRD.load().then(x => {
      SRD = x;
      for (const s of x.spells || []) spellInfo.set(String(s.n).toLowerCase(), s);
      for (const g of x.gear || []) gearInfo.set(String(g.n).toLowerCase(), g);
    }) : Promise.resolve();
    if (window.ACE_SRD) return go();
    return new Promise(ok => {
      const s = document.createElement("script");
      s.src = BASE + "srd/srd.js?v=20261211b";
      s.onload = () => go().then(ok, ok);
      s.onerror = () => ok();
      document.head.append(s);
    });
  }

  // ---- Working things out ------------------------------------------------------------------------------------------
  const lvlOf = ch => Math.max(1, Number(ch.level) || 1);
  const pbOf = ch => ch.pb != null && ch.pb !== "" ? Number(ch.pb) : 2 + Math.floor((lvlOf(ch) - 1) / 4);
  const classes = ch => (ch.cls || []).filter(c => D && D.cls[c.n]);
  const clsLv = (ch, n) => ((ch.cls || []).find(c => c.n === n) || {}).lv || 0;
  function joat(ch) { return clsLv(ch, "Bard") >= 2; }
  function saveB(ch, a) { return mod(ch.abil[a]) + ((ch.saves || []).includes(a) ? pbOf(ch) : 0); }
  function skillAb(sk) { return (D && D.skills[sk]) || { acrobatics: "dex", "animal handling": "wis", arcana: "int", athletics: "str", deception: "cha", history: "int", insight: "wis", intimidation: "cha", investigation: "int", medicine: "wis", nature: "int", perception: "wis", performance: "cha", persuasion: "cha", religion: "int", "sleight of hand": "dex", stealth: "dex", survival: "wis" }[sk]; }
  function skillB(ch, sk) {
    const P = pbOf(ch);
    const prof = (ch.expert || []).includes(sk) ? 2 * P : (ch.skills || []).includes(sk) ? P : joat(ch) ? Math.floor(P / 2) : 0;
    return mod(ch.abil[skillAb(sk)]) + prof;
  }
  const passive = (ch, sk) => 10 + skillB(ch, sk);
  const ppOf = ch => ch.pp != null && ch.pp !== "" ? Number(ch.pp) : passive(ch, "perception");
  const initOf = ch => mod(ch.abil.dex) + (joat(ch) ? Math.floor(pbOf(ch) / 2) : 0) + (Number(ch.initb) || 0);   // a Dexterity check: Jack of All Trades counts
  function castAb(ch) {
    if (ch.sa) return ch.sa;
    for (const c of classes(ch)) if (D.cls[c.n].sa) return D.cls[c.n].sa;
    return "";
  }
  const spellDc = ch => 8 + pbOf(ch) + mod(ch.abil[castAb(ch)]);
  const spellAtk = ch => pbOf(ch) + mod(ch.abil[castAb(ch)]);
  const allSkills = () => Object.keys((D && D.skills) || {});

  // Spell slots: one class uses its own table; more than one adds up caster levels (half casters round down).
  function slotsFor(cls) {
    const casters = cls.map(c => [D.cls[c.n], c.lv]).filter(([k]) => k && (k.cast === "full" || k.cast === "half"));
    let cl = 0;
    if (casters.length === 1) { const [k, lv] = casters[0]; cl = k.cast === "full" ? lv : lv >= 2 ? Math.ceil(lv / 2) : 0; }
    else for (const [k, lv] of casters) cl += k.cast === "full" ? lv : Math.floor(lv / 2);
    const row = cl ? D.full[Math.min(20, cl) - 1] : [];
    return Array.from({ length: 9 }, (_, i) => row[i] || 0);
  }
  function pactFor(cls) {
    const w = cls.find(c => c.n === "Warlock");
    return w ? [D.pact[w.lv - 1][0], D.pact[w.lv - 1][1]] : [0, 0];
  }
  function resFor(ch, cls) {
    const out = [];
    for (const c of cls) {
      const k = D.cls[c.n];
      if (!k) continue;
      for (const r of k.res || []) {
        let mx = 0;
        if (Array.isArray(r.max)) mx = r.max[c.lv - 1] || 0;
        else if (r.max === "5lvl") mx = 5 * c.lv;
        else if (r.max.startsWith("1+mod:")) mx = 1 + Math.max(0, mod(ch.abil[r.max.slice(6)]));
        else if (r.max.startsWith("mod:")) mx = Math.max(1, mod(ch.abil[r.max.slice(4)]));
        if (!mx) continue;
        const rest = r.rest === "long5short" ? (c.lv >= 5 ? "short" : "long") : r.rest;
        const old = (ch.res || []).find(x => x.n === r.n);
        out.push({ n: r.n, max: mx, used: old ? Math.min(mx, old.used) : 0, rest });
      }
    }
    for (const r of ch.res || []) if (!out.some(x => x.n === r.n) && r.custom) out.push(r);
    return out;
  }
  function hdText(cls) { return cls.map(c => `${c.lv}d${(D.cls[c.n] || {}).hd || 8}`).join(" + "); }
  function scaleOf(ch) {
    const out = [];
    for (const c of classes(ch)) for (const s of D.cls[c.n].scale || []) { const v = s.v[c.lv - 1]; if (v) out.push([s.n, v]); }
    return out;
  }
  function unarmoredAC(ch) {
    const dex = mod(ch.abil.dex);
    let best = 10 + dex;
    if (clsLv(ch, "Barbarian")) best = Math.max(best, 10 + dex + mod(ch.abil.con));
    if (clsLv(ch, "Monk")) best = Math.max(best, 10 + dex + mod(ch.abil.wis));
    if ((ch.cls || []).some(c => c.n === "Sorcerer" && /draconic/i.test(c.sub || ""))) best = Math.max(best, 13 + dex);
    return best;
  }
  /** The AC from what the character has equipped (armour, shield), or null when nothing on the sheet says. */
  function autoAC(ch) {
    if (!D) return null;
    const worn = (ch.inv || []).filter(i => i.eq).map(i => D.arm[i.n.toLowerCase()]).filter(Boolean);
    const armour = worn.find(a => a.k !== "shield"), shield = worn.some(a => a.k === "shield");
    let ac;
    if (armour) {
      const dex = mod(ch.abil.dex);
      ac = armour.ac + (armour.dex === 0 ? 0 : armour.dex ? Math.min(armour.dex, dex) : dex);
    } else {
      ac = unarmoredAC(ch);
      if (shield && clsLv(ch, "Monk") && !clsLv(ch, "Barbarian")) ac = 10 + mod(ch.abil.dex);
    }
    return ac + (shield ? 2 : 0);
  }
  function profText(ch) { return String(ch.prof || "").toLowerCase(); }
  function wepProf(ch, w) {
    const p = profText(ch) + " " + classes(ch).map(c => D.cls[c.n].prof.join(", ").toLowerCase()).join(", ");
    const simple = /simple/i.test(w.cat), n = w.n.toLowerCase(), [base, kind] = n.split(/,\s*/);
    // "Crossbow, hand" is written "hand crossbows" or "crossbows, hand": it is not every crossbow
    const names = kind ? [`${kind} ${base}`, `${base}s, ${kind}`, n] : [n];
    return (simple && p.includes("simple weapons")) || (!simple && p.includes("martial weapons"))
      || names.some(x => new RegExp(`(^|[^a-z])${x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?($|[^a-z])`).test(p));
  }
  /** Attacks worked out from the weapons the character carries, plus attack cantrips. */
  function autoAttacks(ch) {
    if (!D) return [];
    const out = [], P = pbOf(ch), seen = new Set();
    for (const it of ch.inv || []) {
      const w = D.wep[it.n.toLowerCase()];
      if (!w || seen.has(w.n)) continue;
      seen.add(w.n);
      const fin = w.p.includes("finesse"), ranged = /ranged/i.test(w.cat);
      const monk = clsLv(ch, "Monk") && (w.p.includes("monk") || w.n === "Shortsword");
      let m = ranged ? mod(ch.abil.dex) : mod(ch.abil.str);
      if (fin || monk) m = Math.max(mod(ch.abil.str), mod(ch.abil.dex));
      const hit = m + (wepProf(ch, w) ? P : 0);
      let dice = w.dmg;
      if (monk) {
        const md = (scaleOf(ch).find(s => s[0] === "Martial Arts die") || [])[1];
        if (md && Number(md.slice(1)) > Number((dice.split("d")[1]) || 0)) dice = "1" + md;
      }
      const dmg = /d/.test(dice) ? `${dice}${m ? sign(m) : ""}` : String(Math.max(1, Number(dice) + m));
      out.push({ n: w.n, hit: sign(hit), dmg, type: w.type, note: [w.r ? `range ${w.r}` : "", w.two ? `two hands ${w.two}${m ? sign(m) : ""}` : ""].filter(Boolean).join(", "), auto: true });
    }
    const steps = lvlOf(ch) >= 17 ? 4 : lvlOf(ch) >= 11 ? 3 : lvlOf(ch) >= 5 ? 2 : 1;
    for (const sp of ch.spl || []) {
      const c = CANTRIP_ATK[sp.n];
      if (!c || sp.lv) continue;
      let [dice, kind, type] = c;
      const [n, s] = dice.split("d");
      dice = sp.n === "Eldritch Blast" ? dice : `${Number(n) * steps}d${s}`;
      out.push({ n: sp.n, hit: kind === "atk" ? sign(spellAtk(ch)) : `DC ${spellDc(ch)} ${kind.toUpperCase()}`, dmg: dice, type,
        note: sp.n === "Eldritch Blast" && steps > 1 ? `${steps} beams` : "", auto: true, spell: true });
    }
    return out;
  }
  function featuresOf(ch) {
    if (!D) return [];
    const b = ch.build || {}, out = [];
    const race = D.race[b.race];
    if (race) {
      for (const t of race.traits) out.push({ from: race.n, n: t.n, d: t.d });
      const sub = race.subs.find(s => s.id === b.sub);
      if (sub) for (const t of sub.traits) out.push({ from: sub.n, n: t.n, d: t.d });
      if (b.dragon) { const dr = D.dragon.find(x => x.n === b.dragon); if (dr) out.push({ from: race.n, n: `Draconic Ancestry: ${dr.n}`, d: `Breath weapon: ${dr.dmg} damage, ${dr.area}. Resistance to ${dr.dmg} damage.` }); }
    }
    for (const c of classes(ch)) {
      const k = D.cls[c.n], subId = (k.subs.find(s => s.n === c.sub) || {}).id;
      for (const f of k.feats) if (f.lv <= c.lv && (!f.sub || f.sub === subId) && !/ feature$/.test(f.n)) out.push({ from: `${c.n} ${f.lv}`, n: f.n, d: f.d });
    }
    const bg = (D.backgrounds.find(x => x.n === ch.bg) || null);
    if (bg) out.push({ from: bg.n, n: bg.feature.n, d: bg.feature.d });
    for (const f of b.feats || []) { const ft = D.feats.find(x => x.n === f); if (ft) out.push({ from: "Feat", n: ft.n, d: ft.d }); }
    // the SRD repeats some features under a new name as they grow ("Action Surge (2 uses)"): keep the latest
    const seen = new Map();
    for (const f of out) seen.set(f.n.replace(/\s*\(.*\)$/, "") + "|" + f.from.split(" ")[0], f);
    return [...seen.values()];
  }

  // ---- The sheet ---------------------------------------------------------------------------------------------------
  const tabs = new WeakMap();
  function render(el, ch, io) {
    if (!ch) { el.innerHTML = ""; return; }
    if (!D) { el.innerHTML = `<div class="cs"><p class="muted">Loading the rules…</p></div>`; data().then(() => render(el, ch, io)); return; }
    if (el.contains(document.activeElement) && document.activeElement.matches("input:not([type=checkbox]):not([type=button]), textarea, select")) {
      el._stale = [ch, io];                     // don't redraw under someone's typing; the blur redraws it
      return;
    }
    el._stale = null;
    el._ch = ch; el._io = io;
    const tab = tabs.get(el) || "actions";
    const can = !!io.can, dis = can ? "" : " disabled";
    const P = pbOf(ch), cls = classes(ch);
    const R = (expr, label, html, cls_ = "") => `<button type="button" class="cs-roll ${cls_}" data-roll="${esc(expr)}" data-label="${esc(label)}"${can ? "" : " disabled"}>${html}</button>`;
    const sub = [ch.race, (ch.cls || []).length ? ch.cls.map(c => `${c.n}${c.sub ? ` (${c.sub})` : ""} ${c.lv}`).join(" / ") : ch.kind, ch.bg].filter(Boolean).join(" · ");
    const img = ch.img ? (io.asset ? io.asset(ch.img) : ch.img) : "";
    const face = `<div class="cs-face" style="--c:${esc(ch.c || "#3e63dd")}"${img ? ` data-img` : ""}>${img ? `<img src="${esc(img)}" alt="">` : esc((ch.name || "?")[0])}</div>`;
    const conds = io.conditions || [];
    const hpPct = ch.mhp ? Math.max(0, Math.min(100, 100 * ch.hp / ch.mhp)) : 100;
    const abil = ABIL.map(a => `<div class="cs-ab">
        <span class="cs-ab-n">${ABIL_NAME[a]}</span>${R("1d20" + sign(mod(ch.abil[a])), ABIL_NAME[a] + " check", sign(mod(ch.abil[a])), "big")}
        <span class="cs-ab-s">${ch.abil[a]}</span></div>`).join("");
    const saves = ABIL.map(a => `<li><span class="dot${(ch.saves || []).includes(a) ? " on" : ""}"></span><span class="nm">${ABIL_NAME[a].slice(0, 3).toUpperCase()}</span>${R("1d20" + sign(saveB(ch, a)), ABIL_NAME[a] + " save", sign(saveB(ch, a)))}</li>`).join("");
    const skills = allSkills().map(sk => {
      const b = skillB(ch, sk), ex = (ch.expert || []).includes(sk), pr = (ch.skills || []).includes(sk);
      return `<li><span class="dot${ex ? " ex" : pr ? " on" : ""}" title="${ex ? "Expertise" : pr ? "Proficient" : ""}"></span><span class="ab">${skillAb(sk).toUpperCase()}</span><span class="nm">${cap(sk)}</span>${R("1d20" + sign(b), cap(sk), sign(b))}</li>`;
    }).join("");
    const dark = (D.race[(ch.build || {}).race] || {}).dark;
    const top = `
      <div class="cs-head">${face}
        <div class="cs-title"><input class="cs-name" data-f="name" value="${esc(ch.name)}" maxlength="40"${dis} aria-label="Character name">
          <div class="cs-sub">${esc(sub || "No class yet")} · Level ${lvlOf(ch)}${io.names && ch.owner ? ` · played by ${esc(io.names[ch.owner] || "someone")}` : ""}</div></div>
        <div class="cs-headbtns">
          ${can ? `<button type="button" class="cs-btn${ch.insp ? " on" : ""}" data-act="insp" title="Inspiration">★ Inspiration</button>
          <button type="button" class="cs-btn" data-act="short">Short rest</button><button type="button" class="cs-btn" data-act="long">Long rest</button>
          <button type="button" class="cs-btn gold" data-act="levelup">Level up</button>` : ""}
          <button type="button" class="cs-btn" data-act="print" title="Print, save as PDF or download a Word copy">Print / Word</button>
          ${io.place && can ? `<button type="button" class="cs-btn" data-act="place">Put on map</button>` : ""}
          ${io.close ? `<button type="button" class="cs-x" data-act="close" aria-label="Close">✕</button>` : ""}
        </div></div>
      <div class="cs-abils">${abil}</div>
      <div class="cs-stats">
        <div class="cs-box"><span>Proficiency</span><b>${sign(P)}</b></div>
        <div class="cs-box"><span>Speed</span><b>${ch.speed} ft</b></div>
        <div class="cs-box"><span>Initiative</span>${R("1d20" + sign(initOf(ch)), "Initiative", sign(initOf(ch)), "big")}</div>
        <div class="cs-box shield"><span>Armor class</span><b>${ch.ac}</b></div>
        <div class="cs-hp">
          <div class="cs-hp-top"><span>Hit points</span>${can ? `<span class="cs-hpctl"><input type="number" class="cs-hpn" data-hpn min="0" placeholder="0" aria-label="Amount"><button type="button" class="cs-btn heal" data-act="heal">Heal</button><button type="button" class="cs-btn dmg" data-act="dmg">Damage</button></span>` : ""}</div>
          <div class="cs-hp-nums"><b>${ch.hp}</b><span>/ ${ch.mhp}</span><label>Temp <input type="number" data-f="thp" value="${ch.thp || 0}" min="0"${dis}></label></div>
          <div class="cs-bar"><i style="width:${hpPct}%;background:${hpPct > 50 ? "#2f9e44" : hpPct > 25 ? "#d6a100" : "#e5484d"}"></i></div>
          ${ch.hp <= 0 && ch.mhp ? `<div class="cs-ds">Death saves <span>${[0, 1, 2].map(j => `<input type="checkbox" class="ok" data-ds="0.${j}"${ch.ds[0] > j ? " checked" : ""}${dis}>`).join("")}</span> <span>${[0, 1, 2].map(j => `<input type="checkbox" class="bad" data-ds="1.${j}"${ch.ds[1] > j ? " checked" : ""}${dis}>`).join("")}</span>${R("1d20", "Death save", "Roll")}</div>` : ""}
        </div>
      </div>
      <div class="cs-conds">${conds.filter(c => can || (ch.conds || []).includes(c)).map(c => `<button type="button" class="cs-cond${(ch.conds || []).includes(c) ? " on" : ""}" data-cond="${c}"${dis}>${cap(c)}</button>`).join("")}</div>`;
    const left = `
      <div class="cs-card"><h4>Saving throws</h4><ul class="cs-list">${saves}</ul></div>
      <div class="cs-card"><h4>Senses</h4><ul class="cs-plain">
        <li><b>${ppOf(ch)}</b> Passive Wisdom (Perception)</li><li><b>${passive(ch, "investigation")}</b> Passive Intelligence (Investigation)</li>
        <li><b>${passive(ch, "insight")}</b> Passive Wisdom (Insight)</li>${dark ? `<li>Darkvision ${dark} ft.</li>` : ""}</ul></div>
      <div class="cs-card"><h4>Proficiencies and languages</h4><div class="cs-prof">${esc(ch.prof || "None written down yet.").replace(/\n/g, "<br>")}</div></div>`;
    const mid = `<div class="cs-card"><h4>Skills</h4><ul class="cs-list skills">${skills}</ul></div>`;
    const TABS = [["actions", "Actions"], ["spells", "Spells"], ["inv", "Inventory"], ["feats", "Features"], ["bio", "Background"], ["edit", can ? "Edit" : "Details"]];
    const body = { actions: tabActions, spells: tabSpells, inv: tabInv, feats: tabFeats, bio: tabBio, edit: tabEdit }[tab](ch, io, can, dis, R);
    el.innerHTML = `<div class="cs${can ? "" : " ro"}">${top}
      <div class="cs-main"><div class="cs-col">${left}</div><div class="cs-col">${mid}</div>
        <div class="cs-col wide"><div class="cs-tabs">${TABS.map(([k, n]) => `<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}">${n}</button>`).join("")}</div>
          <div class="cs-tab">${body}</div></div></div></div>`;
    if (!el._wired) wire(el);
  }

  function tabActions(ch, io, can, dis, R) {
    const atks = autoAttacks(ch).concat((ch.attacks || []).map((a, i) => ({ ...a, i })));
    const row = a => {
      const dmg = (String(a.dmg).match(/^[\dd+\-\s]+/i) || [""])[0].trim();
      const hitRoll = /^[+-]?\d+$/.test(String(a.hit).trim()) ? R("1d20" + sign(parseInt(a.hit, 10)), `${a.n}: attack`, esc(a.hit)) : `<span class="cs-dc">${esc(a.hit || "-")}</span>`;
      return `<tr><td><b>${esc(a.n)}</b>${a.note ? `<small>${esc(a.note)}</small>` : ""}</td><td>${hitRoll}</td>
        <td>${dmg ? R(dmg, `${a.n}: damage${a.type ? " (" + a.type + ")" : ""}`, `${esc(dmg)} <small>${esc(a.type || String(a.dmg).replace(dmg, "").trim())}</small>`, "dmg") : esc(a.dmg)}</td>
        <td>${a.auto || !can ? "" : `<button type="button" class="cs-x sm" data-atkdel="${a.i}" aria-label="Remove">✕</button>`}</td></tr>`;
    };
    const res = (ch.res || []).map((r, i) => `<div class="cs-res"><span>${esc(r.n)} <small>${r.rest === "short" ? "short rest" : r.rest === "long" ? "long rest" : ""}</small></span>
      ${r.max <= 10 ? `<span class="pips">${Array.from({ length: r.max }, (_, j) => `<input type="checkbox" data-res="${i}.${j}"${r.used > j ? " checked" : ""}${dis} aria-label="Used">`).join("")}</span>`
        : `<span class="cs-count"><input type="number" data-resn="${i}" value="${r.max - r.used}" min="0" max="${r.max}"${dis}> / ${r.max}</span>`}</div>`).join("");
    const scale = scaleOf(ch).map(([n, v]) => `<span class="cs-chip">${esc(n)}: <b>${esc(v)}</b></span>`).join("");
    return `<table class="cs-atk"><thead><tr><th>Attack</th><th>Hit / DC</th><th>Damage</th><th></th></tr></thead><tbody>${atks.map(row).join("") || `<tr><td colspan="4" class="muted">No attacks yet. Add a weapon in Inventory, or a custom attack below.</td></tr>`}</tbody></table>
      <p class="cs-hint">Click a number to roll it. Shift+click damage for a critical hit.</p>
      ${can ? `<form class="cs-add" data-form="atk"><input name="n" placeholder="Custom attack" maxlength="40" required><input name="hit" placeholder="+5" maxlength="20" style="width:70px"><input name="dmg" placeholder="1d8+3 slashing" maxlength="40"><button class="cs-btn">Add</button></form>` : ""}
      ${scale ? `<div class="cs-chips">${scale}</div>` : ""}
      ${res ? `<h4>Class abilities</h4>${res}` : ""}
      <h4>Every turn</h4><p class="cs-small">Action: Attack, Cast a Spell, Dash, Disengage, Dodge, Help, Hide, Ready, Search, Use an Object. Bonus action and reaction if a feature gives one. Move up to your speed.</p>`;
  }

  function tabSpells(ch, io, can, dis, R) {
    const sa = castAb(ch), spl = ch.spl || [];
    const slots = (ch.slots || []).map((s, i) => [i + 1, s[0], s[1]]).filter(s => s[1]);
    const pact = ch.pact && ch.pact[0] ? ch.pact : null;
    if (!sa && !spl.length && !slots.length) return `<p class="muted">${esc(ch.name)} doesn't cast spells.</p>${can ? `<button type="button" class="cs-btn" data-act="addspell">Add a spell anyway</button>` : ""}`;
    const head = sa ? `<div class="cs-spellhead"><div class="cs-box"><span>Ability</span><b>${sa.toUpperCase()}</b></div>
      <div class="cs-box"><span>Spell attack</span>${R("1d20" + sign(spellAtk(ch)), "Spell attack", sign(spellAtk(ch)), "big")}</div>
      <div class="cs-box"><span>Save DC</span><b>${spellDc(ch)}</b></div></div>` : "";
    const slotRow = slots.map(([lv, mx, used]) => `<div class="cs-res"><span>${ord(lv)} level slots</span><span class="pips">${Array.from({ length: mx }, (_, j) => `<input type="checkbox" data-slot="${lv - 1}.${j}"${used > j ? " checked" : ""}${dis}>`).join("")}</span></div>`).join("")
      + (pact ? `<div class="cs-res"><span>Pact slots (${ord(pact[2])} level, short rest)</span><span class="pips">${Array.from({ length: pact[0] }, (_, j) => `<input type="checkbox" data-pact="${j}"${pact[1] > j ? " checked" : ""}${dis}>`).join("")}</span></div>` : "");
    const byLv = {};
    spl.forEach((s, i) => (byLv[s.lv] = byLv[s.lv] || []).push([s, i]));
    const prepCls = classes(ch).some(c => D.cls[c.n].prep);
    const lists = Object.keys(byLv).sort((a, b) => a - b).map(lv => `<h4>${lv === "0" ? "Cantrips" : ord(Number(lv)) + " level"}</h4><ul class="cs-spells">${byLv[lv].map(([s, i]) => {
      const inf = spellInfo.get(s.n.toLowerCase());
      return `<li><details><summary>${lv !== "0" && prepCls ? `<input type="checkbox" data-prep="${i}"${s.prep || s.src ? " checked" : ""}${s.src ? " disabled" : dis} title="Prepared">` : ""}<b>${esc(s.n)}</b>
        <small>${inf ? esc([inf.time, inf.range, inf.conc ? "concentration" : "", inf.rit ? "ritual" : ""].filter(Boolean).join(" · ")) : ""}${s.src ? ` · ${esc(s.src)}` : ""}</small>
        ${can && Number(lv) > 0 && !RACE_SRC.includes(s.src) ? `<button type="button" class="cs-btn sm" data-cast="${i}">Cast</button>` : ""}</summary>
        ${inf ? `<div class="cs-spelltxt"><p><i>${esc([inf.sch, inf.comp, inf.dur].filter(Boolean).join(" · "))}</i></p>${esc(inf.txt || "").replace(/\n/g, "<br>")}${inf.hl ? `<p><b>At higher levels.</b> ${esc(inf.hl)}</p>` : ""}</div>` : `<div class="cs-spelltxt muted">The full spell text shows here once the SRD library is on the site.</div>`}
        ${can && !s.src ? `<button type="button" class="cs-btn sm danger" data-spdel="${i}">Remove from sheet</button>` : ""}</details></li>`;
    }).join("")}</ul>`).join("");
    return `${head}${slotRow}${can ? `<div class="row"><button type="button" class="cs-btn" data-act="addspell">Add spells</button>${prepCls ? `<span class="cs-hint">Tick the spells you have prepared today (up to ${prepMax(ch)}).</span>` : ""}</div>` : ""}${lists}`;
  }
  function prepMax(ch) {
    let n = 0;
    for (const c of classes(ch)) {
      const k = D.cls[c.n];
      if (k.prep === "lvl") n += Math.max(1, c.lv + mod(ch.abil[k.sa]));
      if (k.prep === "half") n += Math.max(1, Math.floor(c.lv / 2) + mod(ch.abil[k.sa]));
    }
    return n;
  }

  function tabInv(ch, io, can, dis) {
    const money = ["pp", "gp", "ep", "sp", "cp"].map(k => `<label class="cs-coin ${k}">${k.toUpperCase()}<input type="number" min="0" data-money="${k}" value="${(ch.money || {})[k] || 0}"${dis}></label>`).join("");
    const items = (ch.inv || []).map((it, i) => {
      const w = D.wep[it.n.toLowerCase()], a = D.arm[it.n.toLowerCase()], g = gearInfo.get(it.n.toLowerCase());
      const info = w ? `${w.dmg} ${w.type}${w.p.length ? " · " + w.p.join(", ") : ""}` : a ? (a.k === "shield" ? "+2 AC" : `AC ${a.ac}${a.dex === null ? " + Dex" : a.dex ? " + Dex (max 2)" : ""}${a.st ? " · stealth disadvantage" : ""}`) : g ? (g.info || "") : it.note || "";
      return `<tr><td>${w || a ? `<input type="checkbox" data-eq="${i}"${it.eq ? " checked" : ""}${dis} title="Equipped">` : ""}</td><td><b>${esc(it.n)}</b><small>${esc(info)}</small></td>
        <td><input type="number" min="0" class="cs-q" data-q="${i}" value="${it.q}"${dis} aria-label="How many"></td><td>${can ? `<button type="button" class="cs-x sm" data-invdel="${i}" aria-label="Remove">✕</button>` : ""}</td></tr>`;
    }).join("");
    const opts = D ? [...D.weapons.map(w => w.n), ...D.armor.map(a => a.n), ...(SRD ? (SRD.gear || []).map(g => g.n) : [])] : [];
    return `<div class="cs-money">${money}</div>
      <table class="cs-inv"><thead><tr><th title="Equipped">Eq</th><th>Item</th><th>Qty</th><th></th></tr></thead><tbody>${items || `<tr><td colspan="4" class="muted">Nothing carried.</td></tr>`}</tbody></table>
      <p class="cs-hint">Tick armour and a shield to wear them: the AC works itself out. Weapons you carry show on Actions.</p>
      ${can ? `<form class="cs-add" data-form="inv"><input name="n" list="csGear" placeholder="Add an item (type to search)" maxlength="60" required><input name="q" type="number" value="1" min="1" style="width:70px"><button class="cs-btn">Add</button></form>
      <datalist id="csGear">${[...new Set(opts)].map(n => `<option value="${esc(n)}">`).join("")}</datalist>` : ""}
      <label class="cs-field">Other gear and notes<textarea data-f="gear" rows="3"${dis}>${esc(ch.gear || "")}</textarea></label>`;
  }

  function tabFeats(ch, io, can, dis) {
    const fs = featuresOf(ch);
    return `${fs.map(f => `<details class="cs-feat"><summary><b>${esc(f.n)}</b> <small>${esc(f.from)}</small></summary><div>${esc(f.d).replace(/\n/g, "<br>")}</div></details>`).join("") || `<p class="muted">Build the character with the builder to see its features here.</p>`}
      <label class="cs-field">Other features, feats and traits<textarea data-f="feats" rows="5"${dis}>${esc(ch.feats || "")}</textarea></label>`;
  }

  function tabBio(ch, io, can, dis) {
    return `<div class="cs-grid2"><label class="cs-field">Alignment<input data-f="align" value="${esc(ch.align || "")}" maxlength="30"${dis}></label>
      <label class="cs-field">Experience points<input type="number" data-f="xp" value="${ch.xp || 0}" min="0"${dis}></label></div>
      <label class="cs-field">Personality, ideals, bonds and flaws<textarea data-f="pers" rows="5"${dis}>${esc(ch.pers || "")}</textarea></label>
      <label class="cs-field">Notes and backstory<textarea data-f="notes" rows="7"${dis}>${esc(ch.notes || "")}</textarea></label>`;
  }

  function tabEdit(ch, io, can, dis) {
    const people = Object.entries(io.names || {});
    const ab = ABIL.map(a => `<label class="cs-field">${ABIL_NAME[a]}<input type="number" min="1" max="30" data-f="abil.${a}" value="${ch.abil[a]}"${dis}></label>`).join("");
    const sv = ABIL.map(a => `<label class="cs-check"><input type="checkbox" data-list="saves:${a}"${(ch.saves || []).includes(a) ? " checked" : ""}${dis}>${ABIL_NAME[a]}</label>`).join("");
    const sk = allSkills().map(s => `<label class="cs-check"><input type="checkbox" data-list="skills:${s}"${(ch.skills || []).includes(s) ? " checked" : ""}${dis}>${cap(s)}<input type="checkbox" class="ex" data-list="expert:${s}"${(ch.expert || []).includes(s) ? " checked" : ""}${dis} title="Expertise"></label>`).join("");
    return `<p class="cs-hint">The builder and Level up fill these in. Change anything by hand here (for a magic item, a house rule or a D&D Beyond import).</p>
      <div class="cs-grid3">${ab}</div>
      <div class="cs-grid3">
        <label class="cs-field">Armor class<input type="number" data-f="ac" value="${ch.ac}"${dis}></label>
        <label class="cs-field">Hit points<input type="number" data-f="hp" value="${ch.hp}"${dis}></label>
        <label class="cs-field">Max hit points<input type="number" data-f="mhp" value="${ch.mhp}"${dis}></label>
        <label class="cs-field">Speed<input type="number" data-f="speed" value="${ch.speed}"${dis}></label>
        <label class="cs-field">Initiative extra<input type="number" data-f="initb" value="${ch.initb}"${dis}></label>
        <label class="cs-field">Proficiency bonus<input type="number" data-f="pb" value="${ch.pb ?? ""}" placeholder="auto ${sign(pbOf({ ...ch, pb: null }))}"${dis}></label>
        <label class="cs-field">Level<input type="number" data-f="level" value="${ch.level}" min="1" max="30"${dis}${(ch.cls || []).length ? " title=\"Set by the classes: use Level up\"" : ""}></label>
        <label class="cs-field">Passive Perception<input type="number" data-f="pp" value="${ch.pp ?? ""}" placeholder="auto ${passive(ch, "perception")}"${dis}></label>
        <label class="cs-field">Hit dice<input data-f="hd" value="${esc(ch.hd || "")}" maxlength="30"${dis}></label>
        <label class="cs-field">Race<input data-f="race" value="${esc(ch.race || "")}" maxlength="40"${dis}></label>
        <label class="cs-field">Background<input data-f="bg" value="${esc(ch.bg || "")}" maxlength="40"${dis}></label>
        <label class="cs-field">Class text (no builder)<input data-f="kind" value="${esc(ch.kind || "")}" maxlength="60"${dis}></label>
      </div>
      <h4>Saving throws</h4><div class="cs-checks">${sv}</div>
      <h4>Skills <small>(second box: expertise)</small></h4><div class="cs-checks">${sk}</div>
      <label class="cs-field">Proficiencies and languages<textarea data-f="prof" rows="3"${dis}>${esc(ch.prof || "")}</textarea></label>
      ${can ? `<h4>Look</h4><div class="row">${COLOURS.map(c => `<button type="button" class="cs-sw${c === ch.c ? " on" : ""}" style="--c:${c}" data-colour="${c}" aria-label="Colour"></button>`).join("")}
        ${io.pickImage ? `<button type="button" class="cs-btn" data-act="img">Picture…</button>` : ""}</div>` : ""}
      ${io.dm ? `<label class="cs-field">Played by<select data-f="owner">${people.map(([q, n]) => `<option value="${esc(q)}"${q === ch.owner ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>` : ""}
      ${can ? `<div class="row between"><button type="button" class="cs-btn" data-act="rebuild">Rebuild in the builder…</button><button type="button" class="cs-btn danger" data-act="del">Delete character</button></div>` : ""}`;
  }

  // ---- Sheet events ------------------------------------------------------------------------------------------------
  function set(el, s) { const ch = el._ch; Object.assign(ch, s); el._io.send("char_edit", { id: ch.id, set: s }); }
  function wire(el) {
    el._wired = true;
    el.addEventListener("focusout", () => setTimeout(() => { if (el._stale && !el.contains(document.activeElement)) render(el, ...el._stale); }, 0));
    el.addEventListener("submit", e => {
      e.preventDefault();
      const f = e.target, ch = el._ch, fd = Object.fromEntries(new FormData(f));
      if (f.dataset.form === "atk") set(el, { attacks: [...(ch.attacks || []), { n: fd.n, hit: fd.hit, dmg: fd.dmg }] });
      if (f.dataset.form === "inv") {
        const n = String(fd.n).trim(), known = [...D.weapons.map(w => w.n), ...D.armor.map(a => a.n), ...(SRD ? (SRD.gear || []).map(g => g.n) : [])].find(x => x.toLowerCase() === n.toLowerCase());
        set(el, { inv: [...(ch.inv || []), { n: known || n, q: Math.max(1, Number(fd.q) || 1), eq: false, note: "" }] });
      }
      render(el, ch, el._io);
    });
    el.addEventListener("click", e => {
      const ch = el._ch, io = el._io;
      if (!ch) return;
      const b = e.target.closest("button, [data-img]");
      if (!b || b.disabled) return;
      if (b.dataset.tab) { tabs.set(el, b.dataset.tab); return render(el, ch, io); }
      if (b.dataset.roll) {
        let expr = b.dataset.roll, label = b.dataset.label;
        if (e.shiftKey && b.classList.contains("dmg")) { expr = expr.replace(/(\d*)d(\d+)/gi, (_, n, s) => `${2 * (Number(n) || 1)}d${s}`); label += " (critical)"; }
        if (/1d20/.test(expr) && (e.altKey || e.ctrlKey || e.metaKey)) expr += e.altKey ? " adv" : " dis";
        b.classList.add("rolled"); setTimeout(() => b.classList.remove("rolled"), 500);
        return io.roll(expr, label);
      }
      const a = b.dataset.act;
      if (a === "close") return io.close && io.close();
      if (a === "print") return printSheet(ch, io);
      if (!io.can) return;
      if (a === "insp") { set(el, { insp: !ch.insp }); return render(el, ch, io); }
      if (a === "heal" || a === "dmg") {
        const n = Math.abs(Number(el.querySelector("[data-hpn]").value) || 0);
        if (!n) return el.querySelector("[data-hpn]").focus();
        let hp = ch.hp, thp = ch.thp || 0;
        const s = {};
        if (a === "heal") { hp = Math.min(ch.mhp || Infinity, Math.max(0, hp) + n); if (ch.hp <= 0) s.ds = [0, 0]; }
        else {                                    // HP stops at 0. Hurt at 0 HP: a failed death save. Left over >= max HP: dead.
          const soak = Math.min(thp, n), left = n - soak;
          thp -= soak;
          if (left && ch.hp <= 0 && ch.mhp) s.ds = [ch.ds[0], Math.min(3, ch.ds[1] + (left >= ch.mhp ? 3 : 1))];
          else if (left > hp && ch.mhp && left - Math.max(0, hp) >= ch.mhp) s.ds = [0, 3];
          hp = Math.max(0, hp - left);
        }
        Object.assign(s, { hp, thp });
        set(el, s);
        return render(el, ch, io);
      }
      if (a === "short") return shortRest(el);
      if (a === "long") { aceAsk.yes(`Long rest for ${ch.name}? HP, spell slots, abilities and half your hit dice come back.`, { ok: "Long rest" }).then(y => { if (y) io.send("char_rest", { id: ch.id, long: true }); }); return; }
      if (a === "levelup") return io.levelUp ? io.levelUp(ch) : null;
      if (a === "rebuild") return io.rebuild ? io.rebuild(ch) : null;
      if (a === "addspell") return spellPicker(el);
      if (a === "place") return io.place();
      if (a === "img") return io.pickImage(ch);
      if (a === "del") { aceAsk.yes(`Delete ${ch.name}? This can't be undone.`, { ok: "Delete", danger: true }).then(y => { if (y) { io.send("char_del", { id: ch.id }); io.close && io.close(); } }); return; }
      if (b.dataset.cond) {
        const on = !(ch.conds || []).includes(b.dataset.cond);
        set(el, { conds: (io.conditions || []).filter(c => c === b.dataset.cond ? on : (ch.conds || []).includes(c)) });
        return render(el, ch, io);
      }
      if (b.dataset.colour) { set(el, { c: b.dataset.colour }); return render(el, ch, io); }
      if (b.dataset.atkdel != null) { set(el, { attacks: ch.attacks.filter((_, i) => i !== Number(b.dataset.atkdel)) }); return render(el, ch, io); }
      if (b.dataset.invdel != null) { const inv = ch.inv.filter((_, i) => i !== Number(b.dataset.invdel)); set(el, withAC(ch, { inv })); return render(el, ch, io); }
      if (b.dataset.spdel != null) { set(el, { spl: ch.spl.filter((_, i) => i !== Number(b.dataset.spdel)) }); return render(el, ch, io); }
      if (b.dataset.cast != null) { e.preventDefault(); return castSpell(el, ch.spl[Number(b.dataset.cast)]); }
    });
    el.addEventListener("change", e => {
      const ch = el._ch, io = el._io, t = e.target;
      if (!ch || !io.can) return;
      const d = t.dataset;
      if (d.f) {
        let v = t.type === "checkbox" ? t.checked : t.value;
        if (d.f.startsWith("abil.")) { set(el, { abil: { ...ch.abil, [d.f.slice(5)]: Number(v) || 10 } }); return render(el, ch, io); }
        if (["ac", "hp", "mhp", "thp", "speed", "initb", "level", "xp"].includes(d.f)) v = Number(v) || 0;
        if (["pb", "pp"].includes(d.f)) v = v === "" ? null : Number(v);
        set(el, { [d.f]: v });
        if (t.tagName !== "TEXTAREA" && d.f !== "name") render(el, ch, io);
        return;
      }
      if (d.list) {
        const [k, v] = d.list.split(":"), cur = new Set(ch[k] || []);
        t.checked ? cur.add(v) : cur.delete(v);
        set(el, { [k]: [...cur] });
        return render(el, ch, io);
      }
      if (d.ds) { const [k, j] = d.ds.split(".").map(Number), ds = [...ch.ds]; ds[k] = t.checked ? j + 1 : j; set(el, { ds }); return render(el, ch, io); }
      if (d.slot) { const [i, j] = d.slot.split(".").map(Number), slots = ch.slots.map(s => [...s]); slots[i][1] = t.checked ? j + 1 : j; set(el, { slots }); return render(el, ch, io); }
      if (d.pact) { const j = Number(d.pact), p = [...ch.pact]; p[1] = t.checked ? j + 1 : j; set(el, { pact: p }); return render(el, ch, io); }
      if (d.res) { const [i, j] = d.res.split(".").map(Number), res = ch.res.map(r => ({ ...r })); res[i].used = t.checked ? j + 1 : j; set(el, { res }); return render(el, ch, io); }
      if (d.resn) { const i = Number(d.resn), res = ch.res.map(r => ({ ...r })); res[i].used = Math.max(0, Math.min(res[i].max, res[i].max - (Number(t.value) || 0))); set(el, { res }); return render(el, ch, io); }
      if (d.prep) { const spl = ch.spl.map(s => ({ ...s })); spl[Number(d.prep)].prep = t.checked; set(el, { spl }); return render(el, ch, io); }
      if (d.money) { set(el, { money: { ...(ch.money || {}), [d.money]: Math.max(0, Number(t.value) || 0) } }); return; }
      if (d.q) { const inv = ch.inv.map(x => ({ ...x })); inv[Number(d.q)].q = Math.max(0, Number(t.value) || 0); set(el, { inv }); return; }
      if (d.eq) {
        const inv = ch.inv.map(x => ({ ...x })), i = Number(d.eq), arm = D.arm[inv[i].n.toLowerCase()];
        inv[i].eq = t.checked;
        if (t.checked && arm) for (const [j, x] of inv.entries()) {        // one suit of armour and one shield at a time
          const o = D.arm[x.n.toLowerCase()];
          if (j !== i && o && (o.k === "shield") === (arm.k === "shield")) x.eq = false;
        }
        set(el, withAC(ch, { inv }));
        return render(el, ch, io);
      }
    });
  }
  function withAC(ch, s) {
    const ac = autoAC({ ...ch, ...s });
    return ac != null && (ch.build && ch.build.autoAC !== false) ? { ...s, ac } : s;
  }
  function shortRest(el) {
    const ch = el._ch, io = el._io;
    const total = classes(ch).reduce((n, c) => n + c.lv, 0) || lvlOf(ch);
    const left = Math.max(0, total - (ch.hdu || 0));
    // Dec 29: one box per hit die size. A Fighter 3 / Wizard 2 has 3d10 and 2d6; it used to spend only d10s.
    const sizes = {};
    for (const c of classes(ch)) { const d = D.cls[c.n].hd; if (d) sizes[d] = (sizes[d] || 0) + c.lv; }
    if (!Object.keys(sizes).length) sizes[Number(((ch.hd || "").match(/d(\d+)/) || [0, 8])[1])] = total;
    const dice = Object.keys(sizes).map(Number).sort((a, b) => b - a);
    const c = mod(ch.abil.con);
    const boxes = dice.map((d, i) => `<label class="cs-field">d${d} hit dice to spend${dice.length > 1 ? ` (up to ${sizes[d]})` : ""}
      <input type="number" name="d${d}" value="${left && !i ? 1 : 0}" min="0" max="${Math.min(left, sizes[d])}"></label>`).join("");
    modal(el, `<h3>Short rest</h3><p>Spend hit dice to heal. ${esc(ch.name)} has <b>${left}</b> of ${total} left (${dice.map(d => "d" + d).join(", ")}${c ? " " + sign(c) + " each" : ""}).</p>
      ${boxes}
      <div class="row between"><button type="button" class="cs-btn" data-x>Cancel</button><button type="button" class="cs-btn gold" data-ok>Rest</button></div>`, box => {
      let room = left, n = 0;
      const parts = [];
      for (const d of dice) {
        const k = Math.max(0, Math.min(room, sizes[d], Number(box.querySelector(`[name=d${d}]`).value) || 0));
        if (k) { parts.push(`${k}d${d}`); room -= k; n += k; }
      }
      const expr = n ? parts.join("+") + (c ? sign(c * n) : "") : "";
      io.send("char_rest", { id: ch.id, expr, dice: n });
    });
  }
  function castSpell(el, sp) {
    const ch = el._ch, io = el._io;
    if (!sp) return;
    const free = (ch.slots || []).map((s, i) => [i + 1, s[0] - s[1]]).filter(([lv, n]) => lv >= sp.lv && n > 0);
    const pact = ch.pact && ch.pact[0] && ch.pact[2] >= sp.lv && ch.pact[0] - ch.pact[1] > 0;
    if (!free.length && !pact) return io.note ? io.note(`No spell slots of ${ord(sp.lv)} level or higher left. A long rest brings them back.`) : aceAsk.tell("No spell slots left.");
    modal(el, `<h3>Cast ${esc(sp.n)}</h3><label class="cs-field">Use a slot<select name="lv">${pact ? `<option value="pact">Pact slot (${ord(ch.pact[2])} level)</option>` : ""}${free.map(([lv, n]) => `<option value="${lv}">${ord(lv)} level (${n} left)</option>`).join("")}</select></label>
      <div class="row between"><button type="button" class="cs-btn" data-x>Cancel</button><button type="button" class="cs-btn gold" data-ok>Cast</button></div>`, box => {
      const v = box.querySelector("[name=lv]").value;
      if (v === "pact") set(el, { pact: [ch.pact[0], ch.pact[1] + 1, ch.pact[2]] });
      else { const slots = ch.slots.map(s => [...s]); slots[Number(v) - 1][1]++; set(el, { slots }); }
      render(el, ch, io);
    });
  }
  function modal(el, html, ok) {
    const box = document.createElement("div");
    box.className = "cs-modal";
    box.innerHTML = `<div class="cs-modal-win">${html}</div>`;
    (el.closest(".tt-modal, body") || document.body).append(box);
    box.addEventListener("click", e => {
      if (e.target === box || e.target.closest("[data-x]")) box.remove();
      else if (e.target.closest("[data-ok]")) { ok(box); box.remove(); }
    });
    const f = box.querySelector("input, select");
    if (f) f.focus();
    return box;
  }
  /** Add spells: the lists of the character's classes, up to the highest slot they have (or any, as a DM fix). */
  function spellPicker(el) {
    const ch = el._ch, io = el._io;
    const clsN = classes(ch).map(c => c.n);
    const maxLv = Math.max(0, ...(ch.slots || []).map((s, i) => s[0] ? i + 1 : 0), ch.pact && ch.pact[0] ? ch.pact[2] : 0);
    const have = new Set((ch.spl || []).map(s => s.n));
    const box = modal(el, `<h3>Add spells</h3>
      <div class="row"><input name="q" placeholder="Search spells" style="flex:1"><label class="cs-check"><input type="checkbox" name="all"> Any class or level</label></div>
      <ul class="cs-pick"></ul><div class="row between"><button type="button" class="cs-btn" data-x>Done</button></div>`, () => {});
    const list = box.querySelector(".cs-pick");
    const draw = () => {
      const q = box.querySelector("[name=q]").value.trim().toLowerCase(), all = box.querySelector("[name=all]").checked;
      const rows = D.spells.filter(s => (all || ((!clsN.length || s.cls.some(c => clsN.includes(c))) && s.lv <= maxLv)) && (!q || s.n.toLowerCase().includes(q)))
        .sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n)).slice(0, 200);
      list.innerHTML = rows.map(s => `<li><button type="button" class="cs-btn sm" data-add="${esc(s.n)}"${have.has(s.n) ? " disabled" : ""}>${have.has(s.n) ? "Added" : "Add"}</button> <b>${esc(s.n)}</b> <small>${s.lv ? ord(s.lv) : "cantrip"} · ${esc(s.cls.join(", "))}</small></li>`).join("") || `<li class="muted">No spells match.</li>`;
    };
    box.addEventListener("input", draw);
    box.addEventListener("change", draw);
    list.addEventListener("click", e => {
      const b = e.target.closest("[data-add]");
      if (!b) return;
      const s = D.sp[b.dataset.add.toLowerCase()];
      have.add(s.n);
      set(el, { spl: [...(ch.spl || []), { n: s.n, lv: s.lv, prep: false, src: "" }] });
      render(el, ch, io);
      draw();
    });
    draw();
  }

  // ---- Print and Word ----------------------------------------------------------------------------------------------
  function sheetDoc(ch) {
    const P = pbOf(ch), atks = autoAttacks(ch).concat(ch.attacks || []);
    const td = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
    const spells = (ch.spl || []).slice().sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(ch.name)}</title><style>
      body{font:11pt/1.35 Georgia,serif;color:#111;margin:18px} h1{margin:0;font-size:22pt} h2{font-size:12pt;border-bottom:1.5px solid #7a1f1f;color:#7a1f1f;margin:14px 0 4px;text-transform:uppercase;letter-spacing:1px}
      table{border-collapse:collapse;width:100%} td,th{border:1px solid #bbb;padding:3px 6px;text-align:left;vertical-align:top} .ab td{text-align:center}
      .ab b{font-size:15pt;display:block} .cols{display:flex;gap:16px} .cols>div{flex:1} small{color:#555} p{margin:3px 0}
      @media print{body{margin:0} h2{break-after:avoid}}</style></head><body>
      <h1>${esc(ch.name)}</h1><p>${esc([ch.race, (ch.cls || []).map(c => `${c.n}${c.sub ? " (" + c.sub + ")" : ""} ${c.lv}`).join(" / ") || ch.kind, ch.bg, ch.align].filter(Boolean).join(" · "))} · Level ${lvlOf(ch)}</p>
      <table class="ab"><tr>${ABIL.map(a => `<td>${ABIL_NAME[a]}<b>${sign(mod(ch.abil[a]))}</b>${ch.abil[a]}</td>`).join("")}</tr></table>
      <h2>Core</h2><table><tr><td>Armor class <b>${ch.ac}</b></td><td>Hit points <b>${ch.hp} / ${ch.mhp}</b>${ch.thp ? ` (+${ch.thp} temp)` : ""}</td><td>Speed <b>${ch.speed} ft</b></td><td>Initiative <b>${sign(initOf(ch))}</b></td><td>Proficiency <b>${sign(P)}</b></td><td>Passive Perception <b>${ppOf(ch)}</b></td><td>Hit dice <b>${esc(ch.hd || "")}</b></td></tr></table>
      <div class="cols"><div><h2>Saving throws</h2><table>${ABIL.map(a => td(`${(ch.saves || []).includes(a) ? "●" : "○"} ${ABIL_NAME[a]}`, sign(saveB(ch, a)))).join("")}</table>
        <h2>Proficiencies and languages</h2><p>${esc(ch.prof || "").replace(/\n/g, "<br>")}</p></div>
      <div><h2>Skills</h2><table>${allSkills().map(s => td(`${(ch.expert || []).includes(s) ? "◆" : (ch.skills || []).includes(s) ? "●" : "○"} ${cap(s)} <small>(${skillAb(s).toUpperCase()})</small>`, sign(skillB(ch, s)))).join("")}</table></div></div>
      <h2>Attacks</h2><table><tr><th>Name</th><th>Hit / DC</th><th>Damage</th><th>Notes</th></tr>${atks.map(a => `<tr><td>${esc(a.n)}</td><td>${esc(a.hit)}</td><td>${esc(a.dmg)} ${esc(a.type || "")}</td><td>${esc(a.note || "")}</td></tr>`).join("")}</table>
      ${(ch.res || []).length || scaleOf(ch).length ? `<h2>Class abilities</h2><p>${(ch.res || []).map(r => `${esc(r.n)}: ${r.max} per ${r.rest} rest`).concat(scaleOf(ch).map(([n, v]) => `${esc(n)}: ${esc(v)}`)).join(" · ")}</p>` : ""}
      ${castAb(ch) ? `<h2>Spellcasting</h2><p>Ability ${castAb(ch).toUpperCase()} · Spell save DC ${spellDc(ch)} · Spell attack ${sign(spellAtk(ch))} · Slots: ${(ch.slots || []).map((s, i) => s[0] ? `${ord(i + 1)} ×${s[0]}` : "").filter(Boolean).join(", ")}${ch.pact && ch.pact[0] ? ` · Pact slots ${ch.pact[0]} at ${ord(ch.pact[2])}` : ""}</p>
        <table><tr><th>Level</th><th>Spell</th><th>Details</th></tr>${spells.map(s => { const i = spellInfo.get(s.n.toLowerCase()); return `<tr><td>${s.lv ? ord(s.lv) : "Cantrip"}${s.prep || s.src ? " ●" : ""}</td><td>${esc(s.n)}</td><td><small>${i ? esc([i.time, i.range, i.dur].join(" · ")) : ""}</small></td></tr>`; }).join("")}</table>` : ""}
      <h2>Equipment</h2><p>${["pp", "gp", "ep", "sp", "cp"].map(k => `${(ch.money || {})[k] || 0} ${k}`).join(" · ")}</p><p>${(ch.inv || []).map(i => `${esc(i.n)}${i.q > 1 ? " ×" + i.q : ""}${i.eq ? " (worn)" : ""}`).join(", ")}</p>${ch.gear ? `<p>${esc(ch.gear).replace(/\n/g, "<br>")}</p>` : ""}
      <h2>Features and traits</h2>${featuresOf(ch).map(f => `<p><b>${esc(f.n)}</b> <small>(${esc(f.from)})</small>. ${esc(f.d).replace(/\n/g, " ")}</p>`).join("")}${ch.feats ? `<p>${esc(ch.feats).replace(/\n/g, "<br>")}</p>` : ""}
      ${ch.pers ? `<h2>Personality</h2><p>${esc(ch.pers).replace(/\n/g, "<br>")}</p>` : ""}${ch.notes ? `<h2>Notes</h2><p>${esc(ch.notes).replace(/\n/g, "<br>")}</p>` : ""}
      <p><small>ACE Tabletop character sheet. Rules text from the System Reference Document 5.1 by Wizards of the Coast, CC BY 4.0.</small></p></body></html>`;
  }
  function printSheet(ch, io) {
    const box = modal({ closest: () => null }, `<h3>${esc(ch.name)} on paper</h3><p>Print it, save it as a PDF (pick "Save as PDF" as the printer), or download a copy that opens in Word.</p>
      <div class="row between"><button type="button" class="cs-btn" data-x>Close</button><span class="row"><button type="button" class="cs-btn" data-word>Word copy</button><button type="button" class="cs-btn gold" data-pdf>Print / PDF</button></span></div>`, () => {});
    box.addEventListener("click", e => {
      if (e.target.closest("[data-pdf]")) {
        const w = window.open("", "_blank");
        if (!w) return io.note ? io.note("Your browser blocked the print window. Allow pop-ups for this site.") : null;
        // No document.write: Discord's page shim blocks it inside the ACE Games activity. Put the parsed sheet in instead.
        const doc = new DOMParser().parseFromString(sheetDoc(ch), "text/html");
        w.document.replaceChild(w.document.importNode(doc.documentElement, true), w.document.documentElement);
        setTimeout(() => w.print(), 400);
        box.remove();
      }
      if (e.target.closest("[data-word]")) {
        const blob = new Blob(["﻿" + sheetDoc(ch).replace("<html>", '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">')], { type: "application/msword" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = (ch.name || "Character").replace(/[^\w\- ]+/g, "") + ".doc";
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        box.remove();
      }
    });
  }

  // ---- The character builder ---------------------------------------------------------------------------------------
  const STEPS = [["race", "Race"], ["class", "Class"], ["abil", "Abilities"], ["bg", "Background"], ["choices", "Skills and more"], ["spells", "Spells"], ["gear", "Equipment"], ["details", "Finish"]];
  /** opts: { name, done(set), cancel(), from: an existing character to rebuild (keeps its id and look) } */
  async function builder(el, opts) {
    await data();
    const b = opts.from && opts.from.build && opts.from.build.v ? JSON.parse(JSON.stringify(opts.from.build.b || {})) : {
      race: "", sub: "", cls: "", method: "array", base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, abPick: [],
      bg: "acolyte", cskills: [], bskills: [], rskills: [], expert: [], langs: [], tools: [], dragon: "", cantrips: [], spells: [], kit: 0,
      name: opts.name || "", align: "", pers: "", c: COLOURS[Math.floor(Math.random() * COLOURS.length)], land: "",
    };
    let step = 0;
    const draw = () => {
      const name = STEPS[step][0], skip = name === "spells" && !needsSpells(b);
      if (skip) { step += step > (el._dir || 0) ? 1 : -1; return draw(); }
      el.innerHTML = `<div class="cs cs-build"><div class="cs-head"><div class="cs-title"><h2>Character builder</h2><div class="cs-sub">Free SRD races, classes and spells. Every number is worked out for you.</div></div>
        <button type="button" class="cs-x" data-bx="cancel" aria-label="Close">✕</button></div>
        <ol class="cs-steps">${STEPS.map(([k, n], i) => `<li class="${i === step ? "on" : i < step ? "done" : ""}${k === "spells" && !needsSpells(b) ? " off" : ""}"><button type="button" data-step="${i}">${i + 1}. ${n}</button></li>`).join("")}</ol>
        <div class="cs-bstep">${STEP_HTML[name](b)}</div>
        <div class="cs-bfoot"><button type="button" class="cs-btn" data-bx="back"${step ? "" : " disabled"}>Back</button><span class="cs-why">${esc(problem(b, name) || "")}</span>
          ${step < STEPS.length - 1 ? `<button type="button" class="cs-btn gold" data-bx="next">Next</button>` : `<button type="button" class="cs-btn gold" data-bx="done">${opts.from ? "Save changes" : "Create character"}</button>`}</div></div>`;
      el._dir = step;
    };
    el.onclick = e => {
      const t = e.target.closest("button");
      if (!t) return;
      const d = t.dataset;
      if (d.bx === "cancel") return opts.cancel();
      if (d.bx === "back") { step--; return draw(); }
      if (d.bx === "next") { const p = problem(b, STEPS[step][0]); if (p) return flash(el, p); step++; return draw(); }
      if (d.step) { const to = Number(d.step); for (let i = 0; i < to; i++) { const p = problem(b, STEPS[i][0]); if (p) { step = i; draw(); return flash(el, p); } } step = to; return draw(); }
      if (d.bx === "done") {
        for (const [k] of STEPS) { const p = problem(b, k); if (p) { step = STEPS.findIndex(s => s[0] === k); draw(); return flash(el, p); } }
        if (opts.from && lvlOf(opts.from) > 1) { aceAsk.yes(`Rebuilding makes ${opts.from.name} level 1 again, with fresh hit points, spells and starting gear. Use Level up afterwards to get back to level ${lvlOf(opts.from)}. Rebuild?`, { ok: "Rebuild" }).then(y => { if (y) opts.done(makeSheet(b, opts.from)); }); return; }
        return opts.done(makeSheet(b, opts.from));
      }
      if (d.race) {
        b.race = d.race; b.sub = (D.race[d.race].subs[0] || {}).id || ""; b.abPick = []; b.rskills = []; b.dragon = ""; draw();
        return showMore(el);                         // subrace / ancestry picks open under the long list: bring them up (phones)
      }
      if (d.sub) { b.sub = d.sub; return draw(); }
      if (d.cls) { const fresh = b.cls !== d.cls; if (fresh) { b.cls = d.cls; b.cskills = []; b.cantrips = []; b.spells = []; b.kit = 0; b.expert = []; } draw(); return fresh && showMore(el); }
      if (d.method) { b.method = d.method; b.base = d.method === "array" ? { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } : d.method === "buy" ? Object.fromEntries(ABIL.map(a => [a, 8])) : b.base; return draw(); }
      if (d.roll4d6) { b.rolled = Array.from({ length: 6 }, () => { const r = [0, 0, 0, 0].map(() => 1 + (crypto.getRandomValues(new Uint8Array(1))[0] % 6)).sort((x, y) => y - x); return r[0] + r[1] + r[2]; }); b.base = Object.fromEntries(ABIL.map((a, i) => [a, b.rolled[i]])); return draw(); }
      if (d.bump) { const [a, n] = d.bump.split(":"); const v = b.base[a] + Number(n); if (v >= 8 && v <= 15 && buyLeft({ ...b, base: { ...b.base, [a]: v } }) >= 0) b.base[a] = v; return draw(); }
      if (d.bg) { b.bg = d.bg; b.bskills = []; return draw(); }
      if (d.kit) { b.kit = Number(d.kit); return draw(); }
      if (d.dragon) { b.dragon = d.dragon; return draw(); }
      if (d.colour) { b.c = d.colour; return draw(); }
      if (d.align) { b.align = d.align; return draw(); }
      if (d.land) { b.land = d.land; return draw(); }
      if (d.hec) { b.hecantrip = d.hec; return draw(); }
      if (d.toggle) {
        const [k, v, max] = d.toggle.split("|"), arr = b[k];
        const i = arr.indexOf(v);
        if (i >= 0) arr.splice(i, 1); else if (arr.length < Number(max)) arr.push(v); else { arr.shift(); arr.push(v); }
        return draw();
      }
      if (d.pers) { b.pers = (b.pers ? b.pers + "\n" : "") + d.pers; return draw(); }
    };
    el.onchange = e => {
      const t = e.target;
      if (t.dataset.swap) {             // standard array / rolled: pick which number goes where (swap the two)
        const a = t.dataset.swap, v = Number(t.value), other = ABIL.find(x => x !== a && b.base[x] === v);
        if (other) b.base[other] = b.base[a];
        b.base[a] = v;
        return draw();
      }
      if (t.name === "bname") b.name = t.value;
      if (t.name === "bpers") b.pers = t.value;
      if (t.name === "balign") b.align = t.value;
    };
    el.oninput = e => { if (e.target.name === "bname") b.name = e.target.value; if (e.target.name === "bpers") b.pers = e.target.value; };
    draw();
  }
  function showMore(el) {
    const h = el.querySelector(".cs-bstep > h4"), card = el.querySelector(".cs-card.on");
    if (!h || !card) return;
    const r = h.getBoundingClientRect();
    if (r.top > innerHeight - 140) h.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function flash(el, msg) { const w = el.querySelector(".cs-why"); if (w) { w.textContent = msg; w.classList.remove("flash"); void w.offsetWidth; w.classList.add("flash"); } }
  const raceOf = b => D.race[b.race];
  const subOf = b => raceOf(b) && raceOf(b).subs.find(s => s.id === b.sub);
  const clsOf = b => D.cls[b.cls];
  const bgOf = b => D.backgrounds.find(x => x.id === b.bg) || null;
  function racial(b) {
    const out = Object.fromEntries(ABIL.map(a => [a, 0])), r = raceOf(b), s = subOf(b);
    if (r) for (const [a, n] of Object.entries(r.ab)) out[a] += n;
    if (s) for (const [a, n] of Object.entries(s.ab)) out[a] += n;
    if (r && r.abPick) for (const a of b.abPick) out[a] += r.abPick.amt;
    return out;
  }
  function finalAbil(b) { const r = racial(b); return Object.fromEntries(ABIL.map(a => [a, Math.min(20, b.base[a] + r[a])])); }
  function buyLeft(b) { return 27 - ABIL.reduce((n, a) => n + (POINT_COST[b.base[a]] ?? 99), 0); }
  /** Spells a 1st-level subclass gives for free (the Life domain's), so the builder doesn't offer them as picks. */
  function freeSpells(b) {
    const k = clsOf(b), sub = k && k.subLv === 1 ? k.subs[0] : null;
    return sub && sub.id === "life" ? sub.spells.filter(x => x.lv <= 1).map(x => (D.spId[x.s] || {}).n).filter(Boolean) : [];
  }
  function needsSpells(b) { const k = clsOf(b); return !!(k && k.cast && k.cast !== "half") || !!(subOf(b) && subOf(b).cantrip); }
  function bgSkills(b) { const bg = bgOf(b); return bg ? bg.skills : b.bskills; }
  function fixedSkills(b) { return [...(raceOf(b) && raceOf(b).skills || []), ...bgSkills(b)]; }
  function spellCounts(b) {
    const k = clsOf(b);
    if (!k || !k.cast || k.cast === "half") return { cantrips: 0, spells: 0 };
    const ab = finalAbil(b);
    return { cantrips: k.cantrips ? k.cantrips[0] : 0, spells: k.known ? k.known[0] : k.id === "wizard" ? 6 : Math.max(1, 1 + mod(ab[k.sa])) };
  }
  function problem(b, step) {
    const r = raceOf(b), k = clsOf(b);
    if (step === "race") { if (!r) return "Pick a race."; if (r.subs.length && !subOf(b)) return "Pick a subrace."; if (r.abPick && b.abPick.length < r.abPick.n) return `Pick ${r.abPick.n} abilities for +${r.abPick.amt}.`; if (r.dragon && !b.dragon) return "Pick your dragon ancestry."; }
    if (step === "class" && !k) return "Pick a class.";
    if (step === "abil") { if (b.method === "buy" && buyLeft(b) < 0) return "That costs too many points."; if (b.method === "roll" && !b.rolled) return "Roll your scores first."; }
    if (step === "bg") { if (!bgOf(b) && b.bskills.length < 2) return "Pick two skills for your background."; }
    if (step === "choices" && k) {
      const fixed = fixedSkills(b);
      if (k.skills && b.cskills.filter(s => !fixed.includes(s)).length < k.skills.n) return `Pick ${k.skills.n} class skills.`;
      if (r && r.skillPick && b.rskills.length < r.skillPick) return `Pick ${r.skillPick} skills for Skill Versatility.`;
      if (k.id === "rogue" && b.expert.length < 2) return "Pick two skills for Expertise.";
    }
    if (step === "spells" && k && needsSpells(b)) {
      const c = spellCounts(b);
      if (b.cantrips.length < c.cantrips) return `Pick ${c.cantrips} cantrips.`;
      if (b.spells.length < c.spells) return `Pick ${c.spells} 1st-level spells.`;
      if (subOf(b) && subOf(b).cantrip && !b.hecantrip) return "Pick your High Elf wizard cantrip.";
    }
    if (step === "details" && !String(b.name || "").trim()) return "Give your character a name.";
    return "";
  }
  const card = (on, attrs, title, sub, body = "") => `<button type="button" class="cs-card pick${on ? " on" : ""}" ${attrs}><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}${body}</button>`;
  const abTxt = ab => Object.entries(ab).map(([a, n]) => `${a.toUpperCase()} ${sign(n)}`).join(", ");
  const STEP_HTML = {
    race(b) {
      const r = raceOf(b);
      return `<div class="cs-cards">${D.races.map(x => card(x.id === b.race, `data-race="${x.id}"`, x.n, `${abTxt(x.ab)}${x.abPick ? `, two others +1` : ""} · ${x.speed} ft · ${x.size}`)).join("")}</div>
        ${r ? `${r.subs.length ? `<h4>Subrace</h4><div class="cs-cards">${r.subs.map(s => card(s.id === b.sub, `data-sub="${s.id}"`, s.n, abTxt(s.ab))).join("")}</div>` : ""}
          ${r.abPick ? `<h4>+1 to two abilities</h4><div class="cs-chips">${ABIL.filter(a => !r.abPick.not.includes(a)).map(a => `<button type="button" class="cs-chip pick${b.abPick.includes(a) ? " on" : ""}" data-toggle="abPick|${a}|${r.abPick.n}">${ABIL_NAME[a]}</button>`).join("")}</div>` : ""}
          ${r.dragon ? `<h4>Draconic ancestry</h4><div class="cs-chips">${D.dragon.map(d => `<button type="button" class="cs-chip pick${b.dragon === d.n ? " on" : ""}" data-dragon="${d.n}">${d.n} <small>${d.dmg}</small></button>`).join("")}</div>` : ""}
          <h4>${esc(r.n)} traits</h4>${[...r.traits, ...((subOf(b) || {}).traits || [])].map(t => `<details class="cs-feat"><summary><b>${esc(t.n)}</b></summary><div>${esc(t.d)}</div></details>`).join("")}` : ""}`;
    },
    class(b) {
      const k = clsOf(b);
      return `<div class="cs-cards">${D.classes.map(c => card(c.n === b.cls, `data-cls="${c.n}"`, c.n, `d${c.hd} hit die · saves ${c.saves.map(s => s.toUpperCase()).join(", ")}${c.sa ? ` · casts with ${c.sa.toUpperCase()}` : ""}`)).join("")}</div>
        ${k ? `<h4>${esc(k.n)} at 1st level</h4><p class="cs-small">Hit points: ${k.hd} + Constitution modifier. Armour and weapons: ${esc(k.prof.join(", "))}.</p>
          ${k.subLv === 1 ? `<p class="cs-small">${esc(k.subKind)}: <b>${esc(k.subs[0].n)}</b> (the SRD's one choice).</p>` : `<p class="cs-small">You pick your ${esc(k.subKind)} at level ${k.subLv}.</p>`}
          ${k.feats.filter(f => f.lv === 1 && (!f.sub || f.sub === k.subs[0].id)).map(f => `<details class="cs-feat"><summary><b>${esc(f.n)}</b></summary><div>${esc(f.d).replace(/\n/g, "<br>")}</div></details>`).join("")}` : ""}`;
    },
    abil(b) {
      const r = racial(b), fin = finalAbil(b);
      const pool = b.method === "array" ? STD_ARRAY : b.method === "roll" && b.rolled ? b.rolled.slice().sort((x, y) => y - x) : null;
      return `<div class="cs-chips">${[["array", "Standard array"], ["buy", "Point buy"], ["roll", "Roll 4d6"]].map(([m, n]) => `<button type="button" class="cs-chip pick${b.method === m ? " on" : ""}" data-method="${m}">${n}</button>`).join("")}</div>
        <p class="cs-small">${b.method === "array" ? "Put 15, 14, 13, 12, 10 and 8 where you want them: pick a number and the two swap." : b.method === "buy" ? `Every score starts at 8. You have <b>${buyLeft(b)}</b> of 27 points left (scores 8 to 15).` : `Roll 4d6 six times and keep the best three each time. ${b.rolled ? "Then swap them around." : ""} <button type="button" class="cs-btn sm" data-roll4d6="1">${b.rolled ? "Roll again" : "Roll"}</button>`}</p>
        <div class="cs-abils build">${ABIL.map(a => `<div class="cs-ab"><span class="cs-ab-n">${ABIL_NAME[a]}</span>
          ${b.method === "buy" ? `<span class="row"><button type="button" class="cs-btn sm" data-bump="${a}:-1">−</button><b>${b.base[a]}</b><button type="button" class="cs-btn sm" data-bump="${a}:1">+</button></span>`
            : pool ? `<select data-swap="${a}">${[...new Set(pool)].map(v => `<option${v === b.base[a] ? " selected" : ""}>${v}</option>`).join("")}</select>` : `<b>${b.base[a]}</b>`}
          <small>${r[a] ? `${sign(r[a])} race` : "&nbsp;"}</small><span class="cs-ab-s">${fin[a]} <i>(${sign(mod(fin[a]))})</i></span></div>`).join("")}</div>
        ${clsOf(b) ? `<p class="cs-hint">Tip: ${esc(clsOf(b).n)}s want ${esc(({ barbarian: "Strength and Constitution", bard: "Charisma and Dexterity", cleric: "Wisdom", druid: "Wisdom", fighter: "Strength or Dexterity, then Constitution", monk: "Dexterity and Wisdom", paladin: "Strength and Charisma", ranger: "Dexterity and Wisdom", rogue: "Dexterity", sorcerer: "Charisma", warlock: "Charisma", wizard: "Intelligence" })[clsOf(b).id] || "")} high.</p>` : ""}`;
    },
    bg(b) {
      const bg = bgOf(b);
      return `<div class="cs-cards">${D.backgrounds.map(x => card(x.id === b.bg, `data-bg="${x.id}"`, x.n, `Skills: ${x.skills.map(cap).join(", ")}`)).join("")}
          ${card(b.bg === "custom", `data-bg="custom"`, "Your own background", "Any two skills, and write it up yourself")}</div>
        ${bg ? `<details class="cs-feat" open><summary><b>${esc(bg.feature.n)}</b></summary><div>${esc(bg.feature.d)}</div></details><p class="cs-small">Two extra languages, and: ${esc(bg.equip.join(", "))}.</p>`
          : `<h4>Pick two skills</h4><div class="cs-chips">${allSkills().map(s => `<button type="button" class="cs-chip pick${b.bskills.includes(s) ? " on" : ""}" data-toggle="bskills|${s}|2">${cap(s)}</button>`).join("")}</div>`}`;
    },
    choices(b) {
      const k = clsOf(b), r = raceOf(b), fixed = fixedSkills(b);
      if (!k) return `<p>Pick a class first.</p>`;
      const chip = (key, s, max, lock) => `<button type="button" class="cs-chip pick${lock ? " lock" : b[key].includes(s) ? " on" : ""}" ${lock ? "disabled title=\"You already have this one\"" : `data-toggle="${key}|${s}|${max}"`}>${cap(s)}</button>`;
      const allMine = [...new Set([...fixed, ...b.cskills, ...b.rskills])];
      const langs = (r ? r.langs : []).concat([]);
      const langN = (r ? r.langPick || 0 : 0) + ((subOf(b) || {}).langPick || 0) + (bgOf(b) ? bgOf(b).langPick : 2);
      return `<h4>${esc(k.n)} skills: pick ${k.skills.n}</h4><div class="cs-chips">${k.skills.from.map(s => chip("cskills", s, k.skills.n, fixed.includes(s))).join("")}</div>
        ${r && r.skillPick ? `<h4>Skill Versatility: pick ${r.skillPick}</h4><div class="cs-chips">${allSkills().map(s => chip("rskills", s, r.skillPick, fixed.includes(s) || b.cskills.includes(s))).join("")}</div>` : ""}
        ${k.id === "rogue" ? `<h4>Expertise: pick 2 of your skills (double proficiency)</h4><div class="cs-chips">${allMine.map(s => chip("expert", s, 2)).join("")}</div>` : ""}
        <h4>Languages: you know ${esc(langs.join(", ") || "Common")}${langN ? ` and pick ${langN} more` : ""}</h4>${langN ? `<div class="cs-chips">${D.langs.filter(l => !langs.includes(l)).map(l => chip("langs", l, langN)).join("")}</div>` : ""}
        ${r && r.toolPick ? `<h4>Dwarf tools: pick 1</h4><div class="cs-chips">${r.toolPick.map(t => chip("tools", t, 1)).join("")}</div>` : ""}
        ${k.id === "druid" ? `<p class="cs-small">Circle of the Land picks its land at level 2 (in Level up).</p>` : ""}
        <p class="cs-hint">Already yours from race and background: ${esc(fixed.map(cap).join(", ") || "none")}.</p>`;
    },
    spells(b) {
      const k = clsOf(b), c = spellCounts(b), sub = subOf(b);
      const free = freeSpells(b);
      const list = lv => D.spells.filter(s => s.lv === lv && s.cls.includes(k.n) && !free.includes(s.n)).sort((x, y) => x.n.localeCompare(y.n));
      const chip = (key, s, max) => { const i = spellInfo.get(s.n.toLowerCase()); return `<button type="button" class="cs-chip pick${b[key].includes(s.n) ? " on" : ""}" data-toggle="${key}|${esc(s.n)}|${max}" title="${esc(i ? (i.txt || "").slice(0, 300) : "")}">${esc(s.n)}</button>`; };
      return `${c.cantrips ? `<h4>Cantrips: pick ${c.cantrips} <small>(${b.cantrips.length} picked)</small></h4><div class="cs-chips">${list(0).map(s => chip("cantrips", s, c.cantrips)).join("")}</div>` : ""}
        ${c.spells ? `<h4>${k.id === "wizard" ? "Spellbook: pick 6 1st-level spells" : k.prep ? `Prepared spells: pick ${c.spells} (you can change them after every long rest)` : `Spells known: pick ${c.spells}`} <small>(${b.spells.length} picked)</small></h4><div class="cs-chips">${list(1).map(s => chip("spells", s, c.spells)).join("")}</div>` : ""}
        ${sub && sub.cantrip ? `<h4>High Elf cantrip (wizard list)</h4><div class="cs-chips">${D.spells.filter(s => s.lv === 0 && s.cls.includes("Wizard")).map(s => `<button type="button" class="cs-chip pick${b.hecantrip === s.n ? " on" : ""}" data-hec="${esc(s.n)}">${esc(s.n)}</button>`).join("")}</div>` : ""}
        <p class="cs-hint">Hover a spell for its text. ${k && k.subLv === 1 && k.subs[0].spells.some(s => s.lv === 1) ? `Your ${esc(k.subs[0].n)} spells are added for free.` : ""}</p>`;
    },
    gear(b) {
      const k = clsOf(b), bg = bgOf(b);
      if (!k) return `<p>Pick a class first.</p>`;
      return `<div class="cs-cards">${k.kits.map((kit, i) => card(b.kit === i, `data-kit="${i}"`, `Kit ${"AB"[i]}`, kit.join(", "))).join("")}</div>
        <p class="cs-small">Plus from your background: ${esc(bg ? bg.equip.join(", ") : "10 gp and common clothes")}.</p>
        <p class="cs-hint">Armour and shields are worn straight away, and your AC is worked out from them.</p>`;
    },
    details(b) {
      const sheet = makeSheet(b);
      return `<div class="cs-grid2"><label class="cs-field">Name<input name="bname" value="${esc(b.name)}" maxlength="40" placeholder="What are they called?"></label>
        <label class="cs-field">Alignment<select name="balign">${["", "Lawful good", "Neutral good", "Chaotic good", "Lawful neutral", "Neutral", "Chaotic neutral", "Lawful evil", "Neutral evil", "Chaotic evil"].map(a => `<option${a === b.align ? " selected" : ""}>${a}</option>`).join("")}</select></label></div>
        <h4>Token colour</h4><div class="row">${COLOURS.map(c => `<button type="button" class="cs-sw${c === b.c ? " on" : ""}" style="--c:${c}" data-colour="${c}" aria-label="Colour"></button>`).join("")}</div>
        <label class="cs-field">Personality, ideals, bonds and flaws<textarea name="bpers" rows="4">${esc(b.pers)}</textarea></label>
        ${bgOf(b) ? `<details class="cs-feat"><summary><b>Ideas from ${esc(bgOf(b).n)}</b> (click one to add it)</summary><div class="cs-chips">${[...bgOf(b).pers.personality_traits, ...bgOf(b).pers.ideals, ...bgOf(b).pers.bonds, ...bgOf(b).pers.flaws].map(p => `<button type="button" class="cs-chip pick" data-pers="${esc(p)}">${esc(p)}</button>`).join("")}</div></details>` : ""}
        <h4>Summary</h4><div class="cs-summary">
          <span>HP <b>${sheet.mhp}</b></span><span>AC <b>${sheet.ac}</b></span><span>Speed <b>${sheet.speed} ft</b></span>
          ${ABIL.map(a => `<span>${a.toUpperCase()} <b>${sheet.abil[a]}</b> (${sign(mod(sheet.abil[a]))})</span>`).join("")}
          <span>Skills: ${esc(sheet.skills.map(cap).join(", "))}</span></div>`;
    },
  };

  function parseKit(list) {
    const out = [];
    for (const raw of list) {
      const m = raw.match(/^(.*?)(?: x(\d+))?$/), n = m[1].trim(), q = Number(m[2] || 1);
      const ex = out.find(x => x.n === n);
      if (ex) ex.q += q; else out.push({ n, q, eq: false, note: "" });
    }
    return out;
  }
  /** Everything the sheet stores, from the builder's choices. */
  function makeSheet(b, from) {
    const r = raceOf(b), s = subOf(b), k = clsOf(b), bg = bgOf(b);
    const abil = finalAbil(b), con = mod(abil.con);
    const skills = [...new Set([...fixedSkills(b), ...b.cskills, ...b.rskills])];
    const sub = k && k.subLv === 1 ? k.subs[0] : null;
    const cls = k ? [{ n: k.n, sub: sub ? sub.n : "", lv: 1 }] : [];
    let mhp = k ? k.hd + con : 8 + con;
    if (s && s.hpLv) mhp += 1;
    if (sub && sub.id === "draconic") mhp += 1;
    const inv = parseKit([...(k ? k.kits[b.kit] : []), ...(bg ? bg.equip.filter(x => !/^Pouch/.test(x)) : ["Common clothes"])]);
    const money = { cp: 0, sp: 0, ep: 0, gp: bg ? 15 : 10, pp: 0 };
    let hasArmour = false, hasShield = false, hasWep = false;
    for (const it of inv) {
      const a = D.arm[it.n.toLowerCase()];
      if (a && a.k === "shield" && !hasShield) { it.eq = hasShield = true; }
      else if (a && a.k !== "shield" && !hasArmour) { it.eq = hasArmour = true; }
      else if (D.wep[it.n.toLowerCase()] && !hasWep) { it.eq = hasWep = true; }
    }
    const spl = [];
    const add = (n, lv, src, prep) => { if (n && !spl.some(x => x.n === n)) spl.push({ n, lv, prep: !!prep, src: src || "" }); };
    for (const n of freeSpells(b)) { const sp = D.sp[n.toLowerCase()]; if (sp) add(sp.n, sp.lv, "Domain"); }
    for (const n of b.cantrips) add(n, 0);
    const prepN = k && k.prep ? (k.id === "wizard" ? Math.max(1, 1 + mod(abil.int)) : Infinity) : 0;
    b.spells.forEach((n, i) => add(n, 1, "", i < prepN));          // a wizard prepares only some of the spellbook
    if (b.hecantrip) add(b.hecantrip, 0, "High Elf");
    if (r && r.spells) for (const x of r.spells) add(x.n, x.lv, r.n);
    const profBits = [];
    if (k) profBits.push(...k.prof);
    if (r && r.prof) profBits.push(...r.prof);
    if (s && s.prof) profBits.push(...s.prof);
    const tools = [...b.tools, ...((s && s.tools) || [])];
    const langs = [...new Set([...(r ? r.langs : ["Common"]), ...b.langs])];
    const prof = `Armour and weapons: ${profBits.join(", ") || "none"}\nTools: ${tools.join(", ") || (k && k.toolPick ? k.toolPick.d : "none")}\nLanguages: ${langs.join(", ")}`;
    const ch0 = { abil, cls, inv, build: { autoAC: true } };
    const ch = {
      name: String(b.name || "").trim().slice(0, 40) || "New character", c: b.c, abil, cls, level: 1, pb: null,
      race: s ? s.n : r ? r.n : "", bg: bg ? bg.n : "Custom", align: b.align || "", kind: "",
      saves: k ? k.saves.slice() : [], skills, expert: b.expert.slice(), hp: Math.max(1, mhp), mhp: Math.max(1, mhp), thp: 0,
      speed: r ? r.speed : 30, initb: 0, hd: k ? `1d${k.hd}` : "", hdu: 0,
      slots: k ? slotsFor(cls).map(n => [n, 0]) : Array.from({ length: 9 }, () => [0, 0]),
      sa: k && k.sa ? k.sa : sub ? "" : (s && s.cantrip ? "int" : ""), spl, inv, money, prof, pers: b.pers || "", attacks: [],
      conds: [], ds: [0, 0], insp: false,
    };
    ch.pact = k && k.cast === "pact" ? [pactFor(cls)[0], 0, pactFor(cls)[1]] : [0, 0, 0];
    ch.res = resFor({ ...ch, res: [] }, cls);
    ch.ac = autoAC({ ...ch0, ...ch }) || 10;
    ch.build = { v: 1, autoAC: true, race: b.race, sub: b.sub, dragon: b.dragon, b, cls: k ? [{ n: k.n, hp: [] }] : [], feats: [] };
    return ch;
  }

  // ---- Level up ----------------------------------------------------------------------------------------------------
  /** opts: { done(set), cancel(), roll(expr, label) } */
  async function levelUp(el, ch, opts) {
    await data();
    const cur = (ch.cls || []).filter(c => D.cls[c.n]);
    const u = { cls: cur.length ? cur[0].n : "", hp: "avg", rolled: "", asi: "two", a1: "", a2: "", feat: "", spells: [], cantrips: [], expert: [], sub: "", land: "" };
    if (lvlOf(ch) >= 20 && cur.length) {
      el.innerHTML = `<div class="cs cs-build"><div class="cs-head"><div class="cs-title"><h2>Level up</h2></div><button type="button" class="cs-x" data-lx="cancel">✕</button></div>
        <p>${esc(ch.name)} is level 20, the highest level there is. Epic boons from your DM go in Features.</p></div>`;
      el.onclick = e => { if (e.target.closest("[data-lx]")) opts.cancel(); };
      return;
    }
    if (!cur.length) {
      el.innerHTML = `<div class="cs cs-build"><div class="cs-head"><div class="cs-title"><h2>Level up</h2></div><button type="button" class="cs-x" data-lx="cancel">✕</button></div>
        <p>${esc(ch.name)} wasn't made with the builder, so this doesn't know their class. Use <b>Rebuild in the builder</b> on the Edit tab, or change the level and numbers by hand there.</p></div>`;
      el.onclick = e => { if (e.target.closest("[data-lx]")) opts.cancel(); };
      return;
    }
    const draw = () => {
      const k = D.cls[u.cls], had = clsLv(ch, u.cls), lv = had + 1, total = lvlOf(ch) + 1;
      const con = mod(ch.abil.con), avg = Math.floor(k.hd / 2) + 1;
      const asi = k.asi.includes(lv);
      const newFeats = k.feats.filter(f => f.lv === lv && !/ feature$/.test(f.n) && (!f.sub || f.sub === subIdOf(k, had ? (cur.find(c => c.n === u.cls) || {}).sub : "") || f.sub === u.sub));
      const needSub = lv === k.subLv;
      const sp = spellGain(ch, k, had, lv);
      const multi = D.classes.filter(c => !cur.some(x => x.n === c.n));
      const meetsMulti = c => Object.entries(c.multi || {}).every(([a, n]) => ch.abil[a] >= n);
      el.innerHTML = `<div class="cs cs-build"><div class="cs-head"><div class="cs-title"><h2>Level up ${esc(ch.name)}</h2><div class="cs-sub">Level ${lvlOf(ch)} → ${total}</div></div><button type="button" class="cs-x" data-lx="cancel" aria-label="Close">✕</button></div>
        <h4>Which class gets the level?</h4><div class="cs-chips">${cur.map(c => `<button type="button" class="cs-chip pick${u.cls === c.n ? " on" : ""}" data-lcls="${c.n}">${c.n} ${c.lv} → ${c.lv + 1}</button>`).join("")}
          <details class="cs-inline"><summary>Multiclass…</summary>${multi.map(c => `<button type="button" class="cs-chip pick${u.cls === c.n ? " on" : ""}" data-lcls="${c.n}"${meetsMulti(c) ? "" : ` title="Needs ${Object.entries(c.multi || {}).map(([a, n]) => `${a.toUpperCase()} ${n}`).join(" and ")}"`}>${c.n}${meetsMulti(c) ? "" : " *"}</button>`).join("")}</details></div>
        <h4>Hit points</h4><div class="cs-chips"><button type="button" class="cs-chip pick${u.hp === "avg" ? " on" : ""}" data-lhp="avg">Take the average: ${avg} ${sign(con)} = ${Math.max(1, avg + con)}</button>
          <button type="button" class="cs-chip pick${u.hp === "roll" ? " on" : ""}" data-lhp="roll">Roll 1d${k.hd}</button></div>
          ${u.hp === "roll" ? `<p class="row"><button type="button" class="cs-btn sm" data-lroll>Roll 1d${k.hd} for everyone to see</button> then type what you got: <input type="number" class="cs-hpn" name="lrolled" min="1" max="${k.hd}" value="${esc(u.rolled)}"></p>` : ""}
        ${needSub ? `<h4>${esc(k.subKind)}</h4><div class="cs-chips">${k.subs.map(s => `<button type="button" class="cs-chip pick${u.sub === s.id ? " on" : ""}" data-lsub="${s.id}">${esc(s.n)}</button>`).join("")}</div>
          ${k.id === "druid" ? `<h4>Your land (Circle spells)</h4><div class="cs-chips">${["arctic", "coast", "desert", "forest", "grassland", "mountain", "swamp"].map(l => `<button type="button" class="cs-chip pick${u.land === l ? " on" : ""}" data-lland="${l}">${cap(l)}</button>`).join("")}</div>` : ""}` : ""}
        ${asi ? `<h4>Ability Score Improvement</h4><div class="cs-chips">${[["two", "+1 to two"], ["one", "+2 to one"], ["feat", "A feat"]].map(([m, n]) => `<button type="button" class="cs-chip pick${u.asi === m ? " on" : ""}" data-lasi="${m}">${n}</button>`).join("")}</div>
          ${u.asi === "feat" ? `<div class="cs-chips">${D.feats.map(f => `<button type="button" class="cs-chip pick${u.feat === f.n ? " on" : ""}" data-lfeat="${esc(f.n)}" title="${esc(f.d)}">${esc(f.n)}</button>`).join("")}</div><p class="cs-hint">The SRD has one feat. Write any other your DM allows in Features.</p>`
            : `<div class="cs-chips">${ABIL.map(a => `<button type="button" class="cs-chip pick${u.a1 === a || u.a2 === a ? " on" : ""}" data-labil="${a}"${ch.abil[a] >= 20 ? " disabled" : ""}>${ABIL_NAME[a]} ${ch.abil[a]}</button>`).join("")}</div>`}` : ""}
        ${needExpert(k, lv) ? `<h4>Expertise: pick 2</h4><div class="cs-chips">${(ch.skills || []).filter(s => !(ch.expert || []).includes(s)).map(s => `<button type="button" class="cs-chip pick${u.expert.includes(s) ? " on" : ""}" data-lexp="${s}">${cap(s)}</button>`).join("")}</div>` : ""}
        ${sp.cantrips ? `<h4>New cantrips: pick ${sp.cantrips}</h4><div class="cs-chips">${D.spells.filter(s => s.lv === 0 && s.cls.includes(k.n) && !(ch.spl || []).some(x => x.n === s.n)).map(s => `<button type="button" class="cs-chip pick${u.cantrips.includes(s.n) ? " on" : ""}" data-lcan="${esc(s.n)}">${esc(s.n)}</button>`).join("")}</div>` : ""}
        ${sp.spells ? `<h4>${k.id === "wizard" ? "Add to your spellbook" : "New spells known"}: pick ${sp.spells} (up to ${ord(sp.max)} level)</h4><div class="cs-chips">${D.spells.filter(s => s.lv >= 1 && s.lv <= sp.max && s.cls.includes(k.n) && !(ch.spl || []).some(x => x.n === s.n)).sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n)).map(s => `<button type="button" class="cs-chip pick${u.spells.includes(s.n) ? " on" : ""}" data-lsp="${esc(s.n)}">${esc(s.n)} <small>${ord(s.lv)}</small></button>`).join("")}</div>` : ""}
        ${k.prep && k.id !== "wizard" ? `<p class="cs-hint">${esc(k.n)}s prepare spells: add new ones any time with Add spells on the Spells tab.</p>` : ""}
        <h4>New at ${esc(k.n)} ${lv}</h4>${newFeats.map(f => `<details class="cs-feat"><summary><b>${esc(f.n)}</b></summary><div>${esc(f.d).replace(/\n/g, "<br>")}</div></details>`).join("") || `<p class="muted">No new features: just more hit points${asi ? " and the improvement above" : ""}.</p>`}
        <div class="cs-bfoot"><button type="button" class="cs-btn" data-lx="cancel">Cancel</button><span class="cs-why"></span><button type="button" class="cs-btn gold" data-lx="done">Level up</button></div></div>`;
    };
    const subIdOf = (k, name) => (k.subs.find(s => s.n === name) || {}).id;
    const needExpert = (k, lv) => (k.id === "bard" && (lv === 3 || lv === 10)) || (k.id === "rogue" && lv === 6);
    const pick = (arr, v, max) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else { arr.push(v); while (arr.length > max) arr.shift(); } };
    el.onclick = e => {
      const t = e.target.closest("button");
      if (!t) return;
      const d = t.dataset, k = D.cls[u.cls];
      if (d.lx === "cancel") return opts.cancel();
      if (d.lcls) { u.cls = d.lcls; u.spells = []; u.cantrips = []; u.expert = []; u.sub = ""; }
      if (d.lhp) u.hp = d.lhp;
      if (d.lroll != null) opts.roll(`1d${k.hd}`, `${ch.name}: level ${lvlOf(ch) + 1} hit points`);
      if (d.lsub) u.sub = d.lsub;
      if (d.lland) u.land = d.lland;
      if (d.lasi) { u.asi = d.lasi; u.a1 = u.a2 = ""; }
      if (d.lfeat) u.feat = d.lfeat;
      if (d.labil) { if (u.asi === "one") u.a1 = d.labil; else if (u.a1 === d.labil) { u.a1 = u.a2; u.a2 = ""; } else if (u.a2 === d.labil) u.a2 = ""; else if (!u.a1) u.a1 = d.labil; else u.a2 = d.labil; }
      if (d.lexp) pick(u.expert, d.lexp, 2);
      const had = clsLv(ch, u.cls), sp = spellGain(ch, k, had, had + 1);
      if (d.lcan) pick(u.cantrips, d.lcan, sp.cantrips);
      if (d.lsp) pick(u.spells, d.lsp, sp.spells);
      if (d.lx === "done") {
        const p = luProblem();
        if (p) return flash(el, p);
        return opts.done(applyLevel(ch, u));
      }
      draw();
    };
    el.oninput = e => { if (e.target.name === "lrolled") u.rolled = e.target.value; };
    const luProblem = () => {
      const k = D.cls[u.cls], had = clsLv(ch, u.cls), lv = had + 1, sp = spellGain(ch, k, had, lv);
      if (u.hp === "roll" && !(Number(u.rolled) >= 1 && Number(u.rolled) <= k.hd)) return `Type the number you rolled (1 to ${k.hd}).`;
      if (lv === k.subLv && !u.sub) return `Pick your ${k.subKind}.`;
      if (lv === k.subLv && k.id === "druid" && !u.land) return "Pick your land.";
      if (k.asi.includes(lv)) { if (u.asi === "feat" ? !u.feat : u.asi === "one" ? !u.a1 : !(u.a1 && u.a2)) return u.asi === "feat" ? "Pick a feat." : "Pick the abilities to raise."; }
      if (needExpert(k, lv) && u.expert.length < Math.min(2, (ch.skills || []).filter(s => !(ch.expert || []).includes(s)).length)) return "Pick two skills for Expertise.";
      if (u.cantrips.length < sp.cantrips) return `Pick ${sp.cantrips} new cantrips.`;
      if (u.spells.length < sp.spells) return `Pick ${sp.spells} new spells.`;
      return "";
    };
    draw();
  }
  /** New cantrips and spells a level brings (known casters and the wizard's spellbook; preparers pick on the sheet). */
  function spellGain(ch, k, had, lv) {
    if (!k.cast) return { cantrips: 0, spells: 0, max: 0 };
    const cantrips = k.cantrips ? (k.cantrips[lv - 1] || 0) - (had ? k.cantrips[had - 1] || 0 : 0) : 0;
    let spells = 0;
    if (k.known) spells = (k.known[lv - 1] || 0) - (had ? k.known[had - 1] || 0 : 0);
    else if (k.id === "wizard") spells = had ? 2 : 6;
    const tmp = [{ n: k.n, lv }];
    const max = k.cast === "pact" ? D.pact[lv - 1][1] : Math.max(0, slotsFor(tmp).reduce((m, n, i) => n ? i + 1 : m, 0));
    return { cantrips: Math.max(0, cantrips), spells: Math.max(0, spells), max };
  }
  function applyLevel(ch, u) {
    const k = D.cls[u.cls], had = clsLv(ch, u.cls), lv = had + 1;
    const cls = (ch.cls || []).map(c => ({ ...c }));
    let c = cls.find(x => x.n === u.cls);
    if (!c) { c = { n: u.cls, sub: "", lv: 0 }; cls.push(c); }
    c.lv = lv;
    if (u.sub) c.sub = (k.subs.find(s => s.id === u.sub) || {}).n || "";
    const abil = { ...ch.abil };
    const b = JSON.parse(JSON.stringify(ch.build || {}));
    b.feats = b.feats || [];
    if (k.asi.includes(lv)) {
      if (u.asi === "feat") b.feats.push(u.feat);
      else if (u.asi === "one") abil[u.a1] = Math.min(20, abil[u.a1] + 2);
      else { abil[u.a1] = Math.min(20, abil[u.a1] + 1); abil[u.a2] = Math.min(20, abil[u.a2] + 1); }
    }
    const conGain = mod(abil.con) - mod(ch.abil.con);             // a Constitution increase counts for every level
    const total = cls.reduce((n, x) => n + x.lv, 0);
    let gain = Math.max(1, (u.hp === "roll" ? Number(u.rolled) : Math.floor(k.hd / 2) + 1) + mod(abil.con)) + conGain * (total - 1);
    if ((D.race[b.race] && (D.race[b.race].subs.find(s => s.id === b.sub) || {}).hpLv)) gain += 1;
    if (u.cls === "Sorcerer" && /draconic/i.test(c.sub)) gain += 1;
    b.cls = b.cls || [];
    const bc = b.cls.find(x => x.n === u.cls) || (b.cls.push({ n: u.cls, hp: [] }), b.cls[b.cls.length - 1]);
    bc.hp.push(u.hp === "roll" ? Number(u.rolled) : "avg");
    if (u.land) b.land = u.land;
    const spl = (ch.spl || []).map(s => ({ ...s }));
    const add = (n, src, prep) => { const s = D.sp[n.toLowerCase()]; if (s && !spl.some(x => x.n === s.n)) spl.push({ n: s.n, lv: s.lv, prep: !!prep, src: src || "" }); };
    for (const n of u.cantrips) add(n);
    for (const n of u.spells) add(n);
    const sub = k.subs.find(s => s.n === c.sub);
    if (sub && (sub.id === "life" || sub.id === "devotion" || sub.id === "land")) for (const x of sub.spells) {
      if (x.lv <= lv && (!x.land || x.land === b.land)) { const sp = D.spId[x.s]; if (sp) add(sp.n, sub.id === "life" ? "Domain" : sub.id === "land" ? "Circle" : "Oath"); }
    }
    if (b.race === "tiefling") {                 // Infernal Legacy: Hellish Rebuke at 3rd level, Darkness at 5th
      if (total >= 3) add("Hellish Rebuke", "Tiefling");
      if (total >= 5) add("Darkness", "Tiefling");
    }
    let prof = ch.prof || "";
    if (!had && cls.length > 1) prof += `\nMulticlass ${u.cls}: ${({ barbarian: "shields, simple and martial weapons", bard: "light armour, one skill, one instrument", cleric: "light and medium armour, shields", druid: "light and medium armour, shields (nonmetal)", fighter: "light and medium armour, shields, simple and martial weapons", monk: "simple weapons, shortswords", paladin: "light and medium armour, shields, simple and martial weapons", ranger: "light and medium armour, shields, simple and martial weapons, one skill", rogue: "light armour, one skill, thieves' tools", sorcerer: "none", warlock: "light armour, simple weapons", wizard: "none" })[k.id]}`;
    const next = {
      cls, level: total, abil, mhp: ch.mhp + gain, hp: ch.hp + gain, hd: hdText(cls), pb: null,
      expert: [...new Set([...(ch.expert || []), ...u.expert])], spl, build: b, prof,
      slots: slotsFor(cls).map((n, i) => [n, Math.min(n, (ch.slots[i] || [0, 0])[1])]),
    };
    const pact = pactFor(cls);
    next.pact = pact[0] ? [pact[0], Math.min(pact[0], (ch.pact || [0, 0])[1]), pact[1]] : [0, 0, 0];
    if (!ch.sa && k.sa) next.sa = k.sa;
    if (u.cls === "Monk") { const um = (D.cls.Monk.scale.find(s => s.n === "Unarmored Movement") || { v: [] }).v; const old = um[had - 1] || "", nw = um[lv - 1] || ""; next.speed = ch.speed - (parseInt(old) || 0) + (parseInt(nw) || 0); }
    if (u.cls === "Barbarian" && lv === 5 && had === 4) next.speed = ch.speed + 10;     // Fast Movement
    next.res = resFor({ ...ch, ...next }, cls);
    const ac = autoAC({ ...ch, ...next });
    if (ac != null && b.autoAC !== false) next.ac = ac;
    return next;
  }

  return { data, render, builder, levelUp, printSheet, calc: { pb: pbOf, skill: skillB, save: saveB, pp: ppOf, init: initOf, dc: spellDc, atk: spellAtk, ac: autoAC, attacks: autoAttacks, features: featuresOf } };
})();
