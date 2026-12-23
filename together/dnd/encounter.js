// ACE Tabletop encounter builder (DM only). Pick monsters from the SRD library (window.ACE_SRD, srd/srd.js),
// the campaign's own Tokens list, or the built-in starters; see how hard the fight is for the party's levels
// (the 5e DMG easy / medium / hard / deadly XP thresholds with the group multiplier), then drop it on the map.
// It talks to dnd.js through window.aceTT; built fights can be saved to the campaign (S.enc.saved).
(() => {
  "use strict";
  const T = () => window.aceTT;
  const LEVELS = ["easy", "medium", "hard", "deadly"];
  const NAMES = { trivial: "Trivial", easy: "Easy", medium: "Medium", hard: "Hard", deadly: "Deadly" };
  const MULTS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
  const CRS = ["0", "1/8", "1/4", "1/2", ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
  const crNum = cr => { const s = String(cr ?? "").trim().split(/\s/)[0]; if (!s) return null; if (s.includes("/")) { const [a, b] = s.split("/").map(Number); return b ? a / b : null; } const n = Number(s); return Number.isFinite(n) ? n : null; };

  let draft = [];                 // [{ key, n }]
  let draftId = "", draftName = "";
  let q = "", src = "all", type = "", crLo = "", crHi = "";
  let box = null, timer = 0, lastSig = "", srdTried = false;

  // ---- The rules (DMG 2014 encounter building) --------------------------------------------------
  /** Difficulty of `mons` ([{ xp, n }]) for `party` (levels). */
  function rate(mons, party) {
    const P = party.length ? party : [1];
    const th = LEVELS.map((_, i) => P.reduce((a, l) => a + T().ENC_XP[Math.max(0, Math.min(19, l - 1))][i], 0));
    const count = mons.reduce((a, m) => a + m.n, 0), base = mons.reduce((a, m) => a + (m.xp || 0) * m.n, 0);
    let mi = count <= 1 ? 1 : count === 2 ? 2 : count <= 6 ? 3 : count <= 10 ? 4 : count <= 14 ? 5 : 6;
    if (P.length < 3) mi += 1; else if (P.length >= 6) mi -= 1;
    const mult = count ? MULTS[Math.max(0, Math.min(7, mi))] : 1, adj = Math.round(base * mult);
    let diff = "trivial";
    LEVELS.forEach((d, i) => { if (adj >= th[i]) diff = d; });
    return { th, count, base, mult, adj, diff, each: Math.floor(base / P.length) };
  }
  const xpOf = cr => { const c = String(cr ?? "").trim().split(/\s/)[0]; return T().CR_XP[c] ?? null; };

  // ---- Where monsters come from --------------------------------------------------------------
  const srd = () => window.ACE_SRD && window.ACE_SRD.data && window.ACE_SRD.data.monsters;
  function sizeName(s) { return s <= 0.5 ? "Tiny" : s <= 1 ? "Medium" : s === 2 ? "Large" : s === 3 ? "Huge" : "Gargantuan"; }
  function catalogue() {
    const S = T().state, out = [], seen = new Set();
    for (const e of (S.lib || []).filter(e => ["enemy", "boss", "npc"].includes(e.cat))) {
      const st = e.stats || T().statsOf(e.name), cr = st && st.cr ? String(st.cr).trim().split(/\s/)[0] : "";
      out.push({ key: "lib:" + e.id, src: "lib", name: e.name, cr, crn: crNum(cr), xp: xpOf(cr), type: e.cat === "boss" ? "boss" : e.cat === "npc" ? "NPC" : "your list",
        hp: e.mhp, ac: e.ac, size: e.size || 1, c: e.c, img: e.img, entry: e });
    }
    const list = srd();
    if (list) {
      for (const m of list) {
        out.push({ key: "srd:" + m.id, src: "srd", name: m.n, cr: m.cr, crn: m.crn ?? crNum(m.cr), xp: m.xp ?? xpOf(m.cr), type: m.type || "", t: m.t,
          hp: m.hp, ac: m.ac, size: m.size || 1, c: m.c,
          entry: { name: m.n, c: m.c || "#e5484d", size: m.size || 1, mhp: m.hp ?? null, ac: m.ac ?? null, init: m.dex ?? null,
            stats: m.st || null, speed: m.st ? parseInt(m.st.speed, 10) || null : null, model: m.model || undefined } });
        seen.add(m.n.toLowerCase());
      }
    }
    for (const [name, hp, ac, init, size] of T().MONSTERS) {
      if (seen.has(name.toLowerCase())) continue;
      const st = T().statsOf(name), cr = st ? String(st.cr) : "";
      out.push({ key: "base:" + name, src: "base", name, cr, crn: crNum(cr), xp: xpOf(cr), type: "starter", hp, ac, size, c: "#e5484d",
        entry: { name, c: "#e5484d", size, mhp: hp, ac, init, stats: st, speed: st ? parseInt(st.speed, 10) || null : null } });
    }
    return out;
  }
  function find(cat, key) { return cat.find(m => m.key === key) || null; }
  /** A saved monster ({ name, lib?, srd? }) back to a catalogue key. */
  function keyFor(cat, m) {
    if (m.lib && find(cat, "lib:" + m.lib)) return "lib:" + m.lib;
    if (m.srd && find(cat, "srd:" + m.srd)) return "srd:" + m.srd;
    const n = String(m.name || "").toLowerCase(), hit = cat.find(x => x.name.toLowerCase() === n);
    return hit ? hit.key : null;
  }

  // ---- Party ---------------------------------------------------------------------------------
  function players() { const S = T().state; return Object.entries(S.names).filter(([pid]) => !S.dms.includes(pid)); }
  function party() {
    const e = T().state.enc || {};
    if (Array.isArray(e.party) && e.party.length) return e.party.slice();
    return Array(Math.max(1, e.size || players().length || 4)).fill(e.lvl || 1);
  }
  const setParty = p => { T().state.enc = { ...(T().state.enc || {}), party: p }; T().action("enc_set", { party: p }); render(); };

  // ---- Using the encounter -------------------------------------------------------------------
  function group(cat) { return draft.map(d => ({ m: find(cat, d.key), n: d.n })).filter(x => x.m); }
  function label(cat = catalogue()) {
    const g = group(cat), r = rate(g.map(x => ({ xp: x.m.xp, n: x.n })), party());
    return `${draftName || "built"}, ${NAMES[r.diff].toLowerCase()} for ${party().length}`;
  }
  function names(g) { return g.map(x => (x.n > 1 ? x.n + " × " : "") + x.m.name).join(", "); }
  function arm() {
    const cat = catalogue(), g = group(cat);
    if (!g.length) return T().note("Add a monster to the encounter first.");
    close();
    T().arm(g.map(x => ({ e: x.m.entry, n: x.n })), names(g), label(cat));
    T().note("Click the map where the fight should be. Esc to cancel.");
  }
  function dropAt(p) {
    const cat = catalogue(), g = group(cat);
    if (g.length) T().drop(g.map(x => ({ e: x.m.entry, n: x.n })), p, label(cat));
  }
  function save() {
    const cat = catalogue(), g = group(cat);
    if (!g.length) return T().note("Add a monster to the encounter first.");
    const nm = (box.querySelector("[data-name]").value || "").trim() || names(g).slice(0, 60);
    draftName = nm;
    T().action("enc_save", { id: draftId, name: nm, mons: g.map(x => ({ name: x.m.name, n: x.n, ...(x.m.src === "lib" ? { lib: x.m.entry.id } : x.m.src === "srd" ? { srd: x.m.key.slice(4) } : {}) })) });
    T().note(draftId ? `Saved changes to ${nm}.` : `Saved ${nm} to this campaign.`);
  }
  function load(sv, cat) {
    const miss = [];
    draft = [];
    for (const m of sv.mons || []) { const k = keyFor(cat, m); if (k) draft.push({ key: k, n: m.n || 1 }); else miss.push(m.name); }
    draftId = sv.id; draftName = sv.name;
    if (miss.length) T().note(`Couldn't find ${miss.join(", ")} any more, so they're left out.`);
  }
  function add(key, n = 1) {
    const d = draft.find(x => x.key === key);
    if (d) d.n = Math.max(1, Math.min(30, d.n + n));
    else if (n > 0) draft.push({ key, n });
  }

  // ---- The window ----------------------------------------------------------------------------
  function open() {
    const t = T();
    if (!t || !t.isDm()) return;
    box = document.getElementById("encBuilder");
    if (!box) {
      box = document.createElement("div");
      box.id = "encBuilder";
      box.className = "tt-modal tt-big";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.setAttribute("aria-label", "Encounter builder");
      document.body.append(box);
      wire();
    }
    box.hidden = false;
    if (window.ACE_SRD && !srd() && !srdTried) {
      srdTried = true;
      Promise.resolve(window.ACE_SRD.load()).then(() => { if (!box.hidden) render(); }).catch(() => T().note("The SRD monster list didn't load. Your own list still works."));
    }
    draw();
    const f = box.querySelector("[data-q]");
    if (f) f.focus();
    clearInterval(timer);
    timer = setInterval(() => {               // saved encounters / party changed on the server
      const S = T().state, sig = JSON.stringify([S && S.enc, S && (S.lib || []).length]);
      if (sig !== lastSig) render();
    }, 700);
  }
  function close() {
    clearInterval(timer);
    if (box) box.hidden = true;
  }
  let queued = 0;
  /** Re-draw on the next frame (never inside an input's own change/blur handling). */
  function render() {
    if (!queued) queued = requestAnimationFrame(() => { queued = 0; draw(); });
  }
  function draw() {
    if (!box || box.hidden) return;
    const t = T(), S = t.state, esc = t.esc;
    if (!S) return;
    lastSig = JSON.stringify([S.enc, (S.lib || []).length]);
    const cat = catalogue(), P = party(), g = group(cat), r = rate(g.map(x => ({ xp: x.m.xp, n: x.n })), P);
    const keepList = box.querySelector(".enc-list"), keepScroll = keepList ? keepList.scrollTop : 0;
    const focus = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.q != null;
    const types = [...new Set(cat.filter(m => m.src === "srd").map(m => m.type).filter(Boolean))].sort();
    const ql = q.trim().toLowerCase(), lo = crLo === "" ? -1 : crNum(crLo), hi = crHi === "" ? 99 : crNum(crHi);
    const shown = cat.filter(m => (src === "all" || m.src === src || (src === "srd" && m.src === "base"))
      && (!type || m.type === type)
      && (!ql || m.name.toLowerCase().includes(ql) || (m.t || "").toLowerCase().includes(ql))
      && (m.crn == null ? lo < 0 && hi >= 99 : m.crn >= lo && m.crn <= hi))
      .sort((a, b) => (a.src === "lib" ? -1 : 0) - (b.src === "lib" ? -1 : 0) || (a.crn ?? -1) - (b.crn ?? -1) || a.name.localeCompare(b.name));
    const LIMIT = 250;
    const pn = players().map(([, n]) => n);
    const top = Math.max(r.th[3] * 1.35, r.adj * 1.05, 1);
    const pct = v => Math.min(100, (v / top) * 100).toFixed(1) + "%";
    const saved = (S.enc && S.enc.saved) || [];
    const srdState = srd() ? `${srd().length} SRD monsters` : window.ACE_SRD ? "SRD loading…" : "";
    box.innerHTML = `<div class="win wide enc-win">
      <div class="row between"><h2 style="margin:0">⚔️ Encounter builder</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="enc-cols">
        <section class="enc-pick">
          <div class="row enc-filters">
            <input type="search" data-q placeholder="Search monsters (goblin, undead, dragon…)" value="${esc(q)}" aria-label="Search monsters">
            <select data-src aria-label="Where from">
              <option value="all"${src === "all" ? " selected" : ""}>All monsters</option>
              <option value="srd"${src === "srd" ? " selected" : ""}>SRD library</option>
              <option value="lib"${src === "lib" ? " selected" : ""}>Your Tokens list</option>
            </select>
            ${types.length ? `<select data-type aria-label="Type"><option value="">Any type</option>${types.map(x => `<option${x === type ? " selected" : ""}>${esc(x)}</option>`).join("")}</select>` : ""}
            <label class="small">CR <select data-lo aria-label="Lowest CR"><option value="">any</option>${CRS.map(c => `<option${c === crLo ? " selected" : ""}>${c}</option>`).join("")}</select>
              to <select data-hi aria-label="Highest CR"><option value="">any</option>${CRS.map(c => `<option${c === crHi ? " selected" : ""}>${c}</option>`).join("")}</select></label>
          </div>
          <div class="muted small">${shown.length} found${shown.length > LIMIT ? ` (showing ${LIMIT}, search to narrow it)` : ""}${srdState ? " · " + srdState : ""}</div>
          <div class="enc-list" role="list">
            ${shown.slice(0, LIMIT).map(m => `<div class="enc-mon" role="listitem" data-key="${esc(m.key)}">
              <span class="face" style="background-color:${esc(m.c || "#6b7280")};${m.img ? `background-image:url('${esc(t.assetUrl(m.img))}')` : ""}">${m.img ? "" : esc(m.name.slice(0, 1).toUpperCase())}</span>
              <span class="info"><b>${esc(m.name)}</b><span class="muted small">${esc([m.t || m.type, m.hp != null ? "HP " + m.hp : "", m.ac != null ? "AC " + m.ac : "", m.size > 1 ? sizeName(m.size) : ""].filter(Boolean).join(" · "))}</span></span>
              <span class="cr" title="Challenge rating and XP">${m.cr !== "" && m.cr != null ? `CR ${esc(m.cr)}<small>${m.xp != null ? m.xp.toLocaleString() + " XP" : ""}</small>` : `<small>no CR</small>`}</span>
              <button type="button" class="btn small-btn" data-add="${esc(m.key)}" aria-label="Add ${esc(m.name)}">＋ Add</button>
            </div>`).join("")}
            ${shown.length ? "" : `<p class="muted small">Nothing matches. ${srd() ? "" : "Monsters with a challenge rating on your Tokens list show up here too."}</p>`}
          </div>
        </section>
        <section class="enc-side">
          <h4>Party</h4>
          <div class="enc-party">
            ${P.map((l, i) => `<label class="enc-pc" title="${esc(pn[i] || "Player " + (i + 1))}"><span class="small">${esc((pn[i] || "Player " + (i + 1)).slice(0, 14))}</span>
              <span class="row"><span class="small muted">Lv</span><input type="number" min="1" max="20" value="${l}" class="num" data-lvl="${i}" aria-label="Level of ${esc(pn[i] || "player " + (i + 1))}">
              ${P.length > 1 ? `<button type="button" class="x" data-rm-pc="${i}" aria-label="Remove">✕</button>` : ""}</span></label>`).join("")}
            ${P.length < 12 ? `<button type="button" class="btn small-btn" data-add-pc>＋ Player</button>` : ""}
          </div>
          <div class="row small"><label class="small">Everyone to level <select data-all-lvl aria-label="Set everyone to this level"><option value="">…</option>${Array.from({ length: 20 }, (_, i) => `<option>${i + 1}</option>`).join("")}</select></label>
            ${pn.length && pn.length !== P.length ? `<button type="button" class="btn small-btn" data-use-players>Match ${pn.length} player${pn.length > 1 ? "s" : ""} in this campaign</button>` : ""}</div>

          <h4>Encounter</h4>
          <div class="enc-draft">
            ${g.length ? g.map(x => `<div class="enc-row"><span class="nm">${esc(x.m.name)} <span class="muted small">${x.m.cr !== "" && x.m.cr != null ? "CR " + esc(x.m.cr) : "no CR"}</span></span>
              <span class="row"><button type="button" class="btn small-btn" data-n="-1" data-k="${esc(x.m.key)}" aria-label="One fewer">−</button><b class="cnt">${x.n}</b>
              <button type="button" class="btn small-btn" data-n="1" data-k="${esc(x.m.key)}" aria-label="One more">+</button>
              <button type="button" class="x" data-del="${esc(x.m.key)}" aria-label="Remove ${esc(x.m.name)}">✕</button></span></div>`).join("")
              : `<p class="muted small" style="margin:0">Add monsters from the list on the left.</p>`}
          </div>

          <div class="enc-rate d-${r.diff}">
            <div class="row between"><span class="enc-diff">${NAMES[r.diff]}</span><span class="small">${r.adj.toLocaleString()} adjusted XP</span></div>
            <div class="enc-bar" aria-hidden="true">
              ${LEVELS.map((d, i) => `<span class="tick t-${d}" style="left:${pct(r.th[i])}" title="${NAMES[d]}: ${r.th[i].toLocaleString()} XP"><i>${NAMES[d]}</i></span>`).join("")}
              <span class="fill" style="width:${pct(r.adj)}"></span>
            </div>
            <div class="muted small">${LEVELS.map((d, i) => `${NAMES[d]} ${r.th[i].toLocaleString()}`).join(" · ")}</div>
            <div class="muted small">${r.count} monster${r.count === 1 ? "" : "s"}: ${r.base.toLocaleString()} XP × ${r.mult} for the group${P.length < 3 ? " (small party)" : P.length >= 6 ? " (big party)" : ""}. Each player earns ${r.each.toLocaleString()} XP.</div>
            ${g.some(x => x.m.xp == null) ? `<div class="small" style="color:#f59f00">Monsters with no CR count as 0 XP.</div>` : ""}
          </div>

          <label class="check small"><input type="checkbox" data-hidden ${t.hidden ? "checked" : ""}> Put them down hidden from players</label>
          <div class="row">
            <button type="button" class="btn primary" data-drop ${g.length ? "" : "disabled"}>Drop on the map</button>
            <button type="button" class="btn small-btn" data-clear ${g.length ? "" : "disabled"}>Clear</button>
          </div>
          <div class="row"><input data-name maxlength="60" placeholder="Name it (Goblin ambush…)" value="${esc(draftName)}" aria-label="Encounter name">
            <button type="button" class="btn small-btn" data-save ${g.length ? "" : "disabled"}>${draftId ? "Save changes" : "Save"}</button></div>

          ${saved.length ? `<h4>Saved encounters</h4><div class="enc-saved">${saved.map(sv => {
            const sg = (sv.mons || []).map(m => ({ m: find(cat, keyFor(cat, m) || ""), n: m.n })).filter(x => x.m);
            const sr = rate(sg.map(x => ({ xp: x.m.xp, n: x.n })), P);
            return `<div class="enc-row${sv.id === draftId ? " on" : ""}"><span class="nm"><b>${esc(sv.name)}</b> <span class="pill d-${sr.diff}">${NAMES[sr.diff]}</span>
              <span class="muted small" style="display:block">${esc((sv.mons || []).map(m => (m.n > 1 ? m.n + " × " : "") + m.name).join(", "))}</span></span>
              <span class="row"><button type="button" class="btn small-btn" data-load="${esc(sv.id)}">Edit</button><button type="button" class="btn small-btn" data-quick="${esc(sv.id)}">Drop</button>
              <button type="button" class="x" data-unsave="${esc(sv.id)}" aria-label="Delete ${esc(sv.name)}">✕</button></span></div>`;
          }).join("")}</div>` : ""}
        </section>
      </div>
    </div>`;
    const nl = box.querySelector(".enc-list");
    if (nl) nl.scrollTop = keepScroll;
    if (focus) { const f = box.querySelector("[data-q]"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }
  function wire() {
    box.addEventListener("click", e => {
      if (e.target === box) return close();
      const b = e.target.closest("button");
      if (!b) {
        const row = e.target.closest(".enc-mon");
        if (row && !e.target.closest("input,select")) { add(row.dataset.key); render(); }
        return;
      }
      const d = b.dataset, cat = catalogue();
      if (d.close != null) return close();
      if (d.add) add(d.add);
      else if (d.n) add(d.k, Number(d.n));
      else if (d.del) draft = draft.filter(x => x.key !== d.del);
      else if (d.clear != null) { draft = []; draftId = ""; draftName = ""; }
      else if (d.addPc != null) { const p = party(); return setParty([...p, p[p.length - 1] || 1]); }
      else if (d.rmPc) { const p = party(); p.splice(Number(d.rmPc), 1); return setParty(p); }
      else if (d.usePlayers != null) { const p = party(), n = players().length; return setParty(Array.from({ length: n }, (_, i) => p[i] || p[p.length - 1] || 1)); }
      else if (d.drop != null) return arm();
      else if (d.save != null) return save();
      else if (d.load || d.quick) {
        const sv = ((T().state.enc || {}).saved || []).find(x => x.id === (d.load || d.quick));
        if (!sv) return;
        load(sv, cat);
        if (d.quick) return arm();
      }
      else if (d.unsave) {
        const sv = ((T().state.enc || {}).saved || []).find(x => x.id === d.unsave);
        if (sv) aceAsk.yes(`Delete the saved encounter ${sv.name}?`, { ok: "Delete", danger: true }).then(y => { if (y) { T().action("enc_del", { id: sv.id }); if (draftId === sv.id) draftId = ""; } });
        return;
      }
      render();
    });
    box.addEventListener("input", e => {
      if (e.target.dataset.q != null) { q = e.target.value; render(); }
      else if (e.target.dataset.name != null) draftName = e.target.value;
    });
    box.addEventListener("change", e => {
      const d = e.target.dataset;
      if (d.src != null) src = e.target.value;
      else if (d.type != null) type = e.target.value;
      else if (d.lo != null) crLo = e.target.value;
      else if (d.hi != null) crHi = e.target.value;
      else if (d.lvl != null) { const p = party(), v = Math.round(Number(e.target.value)); if (v >= 1 && v <= 20) { p[Number(d.lvl)] = v; return setParty(p); } }
      else if (d.allLvl != null) { const v = Number(e.target.value); if (v >= 1 && v <= 20) return setParty(party().map(() => v)); return; }
      else if (d.hidden != null) { T().hidden = e.target.checked; return; }
      else return;
      render();
    });
    box.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  }

  window.aceEncounter = {
    open, close, dropAt, rate,
    ready: () => !!(T() && T().state && draft.length && group(catalogue()).length),
    label: () => label(),
  };
})();
