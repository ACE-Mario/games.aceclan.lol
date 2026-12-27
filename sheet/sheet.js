// games.aceclan.lol/sheet: a player's ACE Tabletop character on its own page (a phone, or a second screen while the
// map is on the big one). It joins the campaign's room like the table does (same player id on this browser), so the
// sheet is live both ways: HP, conditions, spell slots and rolls show on the 2D table and in the Hangout's 3D dungeon.
// ?c=<campaign>&ch=<character> opens straight to a sheet; ?p=<player id> (from "Use on another device") makes this
// browser play as you.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const q = new URLSearchParams(location.search);
  const store = AceLive.store;
  if (/^[A-Za-z0-9]{8,40}$/.test(q.get("p") || "")) {            // a link from "Use on another device"
    store.set("ace-player", q.get("p"));
    q.delete("p");
    history.replaceState(null, "", "?" + q.toString());
  }
  let slug = q.get("c") || store.get("ace-sheet-camp") || "", chId = q.get("ch") || store.get("ace-sheet-char:" + slug) || "";
  let socket = null, S = null, mode = "sheet", lastLog = null, joined = false, pending = 0;
  const me = () => (S && S.you) || AceLive.playerId();
  const isDm = () => !!(S && S.dm);
  const charById = id => S && S.chars.find(c => c.id === id);
  const owns = ch => ch && (ch.owner === me() || isDm());

  function toast(html, ms = 3200) {
    const t = $("toast");
    t.innerHTML = html; t.hidden = false;
    t.style.animation = "none"; void t.offsetWidth; t.style.animation = "";
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, ms);
  }
  const note = msg => toast(esc(msg), 4200);
  function setUrl() {
    const u = new URLSearchParams();
    if (slug) u.set("c", slug);
    if (chId) u.set("ch", chId);
    history.replaceState(null, "", "?" + u.toString());
  }

  // ---- Picking a campaign ------------------------------------------------------------------------------------------
  async function showPick(msg) {
    if (socket) { socket.disconnect(); socket = null; }
    S = null; joined = false;
    $("pick").hidden = false; $("party").hidden = true; $("campBtn").hidden = true; $("tableLink").hidden = true;
    $("campName").textContent = "";
    $("myName").value = AceLive.name();
    $("status").textContent = msg || "Looking for campaigns…";
    try {
      const r = await (await fetch(AceLive.SERVER + "/api/dnd/list", { cache: "no-store" })).json();
      const list = r.campaigns || [];
      $("status").textContent = msg || (list.length ? "" : "There are no campaigns yet. The DM makes one on ACE Tabletop.");
      $("camps").innerHTML = list.map(c => `<li><button type="button" class="sh-camp" data-slug="${esc(c.slug)}"><b>${esc(c.name)}</b>
        <small>${c.chars} character${c.chars === 1 ? "" : "s"}${c.online ? ` · <span class="on">${c.online} at the table now</span>` : ""}</small></button></li>`).join("");
    } catch {
      $("status").textContent = "Can't reach the game server. It may be switched off. Try again in a minute.";
    }
  }
  $("camps").addEventListener("click", e => {
    const b = e.target.closest("[data-slug]");
    if (!b) return;
    const n = $("myName").value.trim();
    if (!n) { $("myName").focus(); return note("Type your name first."); }
    AceLive.setName(n);
    slug = b.dataset.slug; chId = store.get("ace-sheet-char:" + slug) || "";
    join();
  });
  $("campBtn").addEventListener("click", () => { slug = ""; chId = ""; store.set("ace-sheet-camp", ""); setUrl(); showPick(); });

  // ---- In a campaign -----------------------------------------------------------------------------------------------
  function join() {
    if (!AceLive.name()) return showPick();
    store.set("ace-sheet-camp", slug);
    setUrl();
    $("pick").hidden = true; $("party").hidden = false;
    $("sheet").innerHTML = `<p class="muted">Joining the campaign…</p>`;
    socket = AceLive.connect();
    const conn = m => { $("conn").textContent = m || ""; $("conn").hidden = !m; };
    socket.on("connect", () => {
      conn("");
      socket.timeout(8000).emit("join", { playerId: AceLive.playerId(), name: AceLive.name(), room: "c:" + slug }, (err, res) => {
        if (err) return conn("Can't reach the game server. Retrying…");
        if (res && res.error) { store.set("ace-sheet-camp", ""); slug = ""; showPick("That campaign isn't there any more. Pick another."); }
      });
    });
    socket.on("disconnect", () => conn("Connection lost. Reconnecting…"));
    socket.on("connect_error", () => conn("Can't reach the game server. It may be switched off. Retrying…"));
    socket.on("state", onState);
  }
  function action(type, data = {}) {
    if (!socket) return;
    socket.timeout(15000).emit("action", { type, ...data }, (err, res) => {
      if (err) note("The server didn't answer. Check your connection.");
      else if (res && res.error) note(res.error);
    });
  }
  function roll(expr, label, who) {
    action("roll", { expr, label: label || "", who: who || "", to: $("toDm").checked ? "dm" : "" });
  }

  function onState(s) {
    const first = !S;
    S = s;
    if (s.deleted) return showPick("That campaign was deleted.");
    if (s.camp) { slug = s.camp.slug; $("campName").textContent = s.camp.name; }
    $("campBtn").hidden = false;
    $("tableLink").hidden = false;
    $("tableLink").href = `../together/dnd/?c=${encodeURIComponent(slug)}`;
    if (first || (!charById(chId) && Date.now() - pending > 6000)) {
      const mine = s.chars.filter(c => c.owner === me());
      if (!charById(chId)) chId = (mine[0] || {}).id || "";
      if (!chId && mode === "sheet" && !mine.length) mode = "empty";
      setUrl();
    }
    if (mode === "sheet" && charById(chId)) store.set("ace-sheet-char:" + slug, chId);
    renderSide();
    renderMain();
    rollsFrom(s.log || []);
  }

  function renderSide() {
    const card = c => {
      const f = c.mhp ? Math.max(0, Math.min(1, c.hp / c.mhp)) : 0;
      const sub = (c.cls && c.cls.length) ? c.cls.map(x => `${x.n} ${x.lv}`).join(" / ") : c.kind || `Level ${c.level}`;
      return `<li><button type="button" class="sh-char${c.id === chId && mode === "sheet" ? " on" : ""}" data-ch="${c.id}" style="--c:${esc(c.c)}">
        <span class="dot"></span><span class="nm"><b>${esc(c.name)}</b><small>${esc(sub)}${c.owner !== me() ? ` · ${esc(S.names[c.owner] || "")}` : ""}</small></span>
        <span class="hp"><i style="width:${f * 100}%"></i>${c.hp}/${c.mhp}</span></button></li>`;
    };
    const mine = S.chars.filter(c => c.owner === me()), others = S.chars.filter(c => c.owner !== me());
    $("mine").innerHTML = mine.map(card).join("") || `<li class="muted small">None yet.</li>`;
    // with no character yet the big box in the middle has the same two buttons (on a phone they sat one under the other)
    document.querySelector(".sh-sidebtns").classList.toggle("none-yet", !mine.length);
    $("others").innerHTML = others.map(card).join("") || `<li class="muted small">Nobody else yet.</li>`;
  }

  function tokenOf(ch) {
    for (const sc of S.scenes || []) { const t = (sc.tokens || []).find(x => x.char === ch.id); if (t) return [sc, t]; }
    return null;
  }
  function renderMain() {
    const box = $("sheet");
    if (mode === "build" || mode === "rebuild" || mode === "level") return;       // they keep their own state
    $("tokNote").hidden = true;
    if (mode === "empty" || !charById(chId)) {
      box.innerHTML = `<div class="sh-empty"><h2>No character yet</h2><p class="muted">Build one step by step (free SRD races, classes and spells, with the maths done for you), or bring one in from D&amp;D Beyond.</p>
        <p><button type="button" class="btn primary" data-go="build">Build a character</button> <button type="button" class="btn" data-go="ddb">Import from D&amp;D Beyond</button></p></div>`;
      return;
    }
    const ch = charById(chId), tok = tokenOf(ch);
    const tn = $("tokNote");
    tn.hidden = false;
    const init = S.init || {}, cur = init.cur && (init.list || []).find(x => x.id === init.cur);
    const myTurn = !!(cur && tok && cur.tok === tok[1].id);
    tn.classList.toggle("fight", !!cur);
    tn.classList.toggle("mine", myTurn);
    tn.innerHTML = tok && cur                    // in a fight: whose turn it is and your HP, up top where a phone sees it
      ? `<span class="live"></span> <b class="sh-hp">${ch.hp}/${ch.mhp} HP</b> · AC ${ch.ac} · ${myTurn ? `<b class="sh-turn">Your turn</b>`
        + (owns(ch) ? ` <button type="button" class="btn small primary" data-go="endturn">End my turn</button>` : "") : `Round ${init.round || 1} · ${esc(cur.name)}'s turn`}`
      : tok ? `<span class="live"></span> On the map in <b>${esc(tok[0].name)}</b>. Changes here show on the table straight away.`
      : `Not on the map yet.${owns(ch) ? ` <button type="button" class="btn small" data-go="place">Put my token on the map</button>` : ""}`;
    AceSheet.render(box, ch, {
      can: owns(ch), dm: isDm(), names: S.names, conditions: S.conditions || [],
      send: (type, data) => action(type, data), roll: (expr, label) => roll(expr, label, ch.name), note,
      asset: name => `${AceLive.SERVER}/api/dnd/asset/${slug}/${name}`,
      levelUp: c => openMode("level", c.id), rebuild: c => openMode("rebuild", c.id),
      pickImage: c => pickImage(c),
    });
  }
  function freshBox() {                     // the builder and level up hang their own handlers on the box: start clean
    const old = $("sheet"), box = old.cloneNode(false);
    old.replaceWith(box);
    return box;
  }
  function openMode(m, id) {
    mode = m;
    const box = freshBox(), ch = id && charById(id);
    $("tokNote").hidden = true;
    box.scrollIntoView({ block: "start" });
    const back = () => { mode = "sheet"; freshBox(); renderSide(); renderMain(); };
    if (m === "level") {
      AceSheet.levelUp(box, ch, {
        roll: (expr, label) => roll(expr, label, ch.name), cancel: back,
        done: set => { action("char_edit", { id, set }); toast(`<span class="who">${esc(ch.name)}</span> is now level ${set.level}!`); Object.assign(ch, set); back(); },
      });
      return;
    }
    AceSheet.builder(box, {
      name: m === "rebuild" ? ch.name : "", from: m === "rebuild" ? ch : null, cancel: back,
      done: set => {
        if (m === "rebuild") { action("char_edit", { id, set }); Object.assign(ch, set); return back(); }
        const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        chId = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => abc[b % abc.length]).join("");
        action("char_add", { cid: chId, name: set.name, set });
        pending = Date.now();
        toast(`Made <span class="who">${esc(set.name)}</span>!`);
        mode = "sheet";
        freshBox().innerHTML = `<p class="muted">Making ${esc(set.name)}…</p>`;
      },
    });
  }
  function pickImage(ch) {
    const f = document.createElement("input");
    f.type = "file"; f.accept = "image/*";
    f.onchange = () => {
      const file = f.files[0];
      if (!file) return;
      const img = new Image();
      img.onload = () => {
        const n = 256, cv = document.createElement("canvas"), k = Math.min(1, n / Math.max(img.width, img.height));
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        action("char_img", { id: ch.id, src: cv.toDataURL("image/webp", 0.85) });
        URL.revokeObjectURL(img.src);
      };
      img.onerror = () => note("That picture couldn't be used. Try a PNG or JPG.");
      img.src = URL.createObjectURL(file);
    };
    f.click();
  }
  function placeToken() {
    const ch = charById(chId);
    const sc = S.scenes.find(x => x.id === S.active) || S.scenes[0];
    if (!ch || !sc) return note("The DM hasn't shown a map yet.");
    const sp = sc.spawn;
    const x = sp ? sp.x + Math.floor(Math.random() * Math.max(1, sp.w)) : Math.floor(sc.cols / 2);
    const y = sp ? sp.y + Math.floor(Math.random() * Math.max(1, sp.h)) : Math.floor(sc.rows / 2);
    action("tok_add", { sc: sc.id, tok: { name: ch.name, char: ch.id, c: ch.c, x, y } });
  }

  async function ddbImport() {
    const u = await aceAsk.text("Paste your D&D Beyond character link (the character must be set to Public on D&D Beyond).", "", { ok: "Get it" });
    if (!u || !u.trim()) return;
    toast("Getting the character from D&amp;D Beyond…", 8000);
    let r;
    try { r = await (await fetch(`${AceLive.SERVER}/api/dnd/lookup/ddb?u=${encodeURIComponent(u.trim())}`)).json(); }
    catch { return note("Couldn't reach the game server. Try again in a minute."); }
    if (!r.ok) return note(r.error);
    const c = r.char, ab = ["str", "dex", "con", "int", "wis", "cha"];
    const cls = String(c.cls || "").split("/").map(x => x.trim().match(/^(.*?)\s+(\d+)$/)).filter(Boolean).map(m => ({ n: m[1], sub: "", lv: Number(m[2]) }));
    const set = { name: c.name, mhp: c.mhp, hp: c.hp, ac: c.ac, speed: c.speed, level: c.level, race: c.race, kind: c.cls, cls,
      abil: Object.fromEntries(ab.map((a, i) => [a, (c.stats || [])[i] || 10])),
      notes: "Imported from D&D Beyond. Tick saves, skills and add attacks and spells on the Edit tab." };
    const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    chId = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => abc[b % abc.length]).join("");
    action("char_add", { cid: chId, name: c.name, set });
    pending = Date.now();
    if (c.img) setTimeout(() => action("char_img", { id: chId, src: c.img }), 600);
    mode = "sheet";
    toast(`Imported <span class="who">${esc(c.name)}</span>. Check the Edit tab for saves and skills.`, 6000);
  }

  // ---- Rolls -------------------------------------------------------------------------------------------------------
  function rollsFrom(log) {
    const rolls = log.filter(e => e.kind === "roll" && e.roll);
    const top = rolls.length ? Math.max(...rolls.map(e => e.id || 0)) : 0;
    if (lastLog !== null) for (const e of rolls) if ((e.id || 0) > lastLog && e.by === me()) {
      const r = e.roll;
      toast(`<span class="who">${esc(e.who)}</span> ${esc(e.text || r.expr)}<b class="${r.crit === "hit" ? "crit" : r.crit === "miss" ? "fail" : ""}">${r.total}</b>
        <small>${esc(r.expr)}${r.crit === "hit" ? " · natural 20!" : r.crit === "miss" ? " · natural 1" : ""}</small>`, 3800);
    }
    lastLog = top;
    $("rolls").innerHTML = rolls.slice(-14).reverse().map(e => `<li class="${e.roll.crit === "hit" ? "crit" : e.roll.crit === "miss" ? "fail" : ""}">
      <b>${e.roll.total}</b> <span>${esc(e.who)}${e.text ? ` · ${esc(e.text)}` : ""}${e.to ? " · DM only" : ""}</span><small>${esc(e.roll.expr)}</small></li>`).join("") || `<li class="muted small">No rolls yet.</li>`;
  }
  for (const n of [4, 6, 8, 10, 12, 20, 100]) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn small"; b.textContent = "d" + n;
    b.addEventListener("click", () => { const ch = charById(chId); roll("1d" + n, "", ch && owns(ch) ? ch.name : ""); });
    $("dice").append(b);
  }
  $("diceForm").addEventListener("submit", e => {
    e.preventDefault();
    const v = $("diceIn").value.trim();
    if (!v) return;
    const ch = charById(chId);
    roll(v, "", ch && owns(ch) ? ch.name : "");
    $("diceIn").value = "";
  });

  // ---- Buttons -----------------------------------------------------------------------------------------------------
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-ch], [data-go]");
    if (!b || !S) return;
    if (b.dataset.ch) { chId = b.dataset.ch; mode = "sheet"; freshBox(); setUrl(); renderSide(); renderMain(); if (innerWidth < 900) $("sheet").scrollIntoView({ block: "start" }); return; }
    if (b.dataset.go === "build") return openMode("build");
    if (b.dataset.go === "ddb") return ddbImport();
    if (b.dataset.go === "place") return placeToken();
    if (b.dataset.go === "endturn") return action("init_next");
  });
  $("buildBtn").addEventListener("click", () => S && openMode("build"));
  $("ddbBtn").addEventListener("click", () => S && ddbImport());
  $("deviceBtn").addEventListener("click", () => {
    const link = `${location.origin}${location.pathname}?c=${encodeURIComponent(slug)}${chId ? `&ch=${encodeURIComponent(chId)}` : ""}&p=${AceLive.playerId()}`;
    const box = document.createElement("div");
    box.className = "cs-modal";
    box.innerHTML = `<div class="cs-modal-win"><h3>Use your sheet on another device</h3>
      <p>Open this link on your phone or other computer and it plays as you, with your characters. Keep it to yourself: anyone with it can change your sheet.</p>
      <input readonly value="${esc(link)}" style="width:100%">
      <div class="row between"><button type="button" class="btn" data-x>Close</button><button type="button" class="btn primary" data-copy>Copy link</button></div></div>`;
    document.body.append(box);
    box.querySelector("input").select();
    box.addEventListener("click", ev => {
      if (ev.target === box || ev.target.closest("[data-x]")) box.remove();
      if (ev.target.closest("[data-copy]")) { navigator.clipboard.writeText(link).then(() => { note("Copied."); box.remove(); }, () => note("Select the link and copy it.")); }
    });
  });

  // Opened with C in the Hangout's 3D dungeon (a frame): Esc closes it there, like every other window
  if (parent !== window) addEventListener("keydown", e => {
    const a = document.activeElement;
    if (e.key !== "Escape" || e.defaultPrevented || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    try { parent.postMessage({ type: "ace-sheet-close" }, location.origin); } catch { /* not ours */ }
  });

  AceSheet.data().catch(() => {});
  if (slug && AceLive.name()) join(); else showPick();
})();
