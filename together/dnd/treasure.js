// ACE Tabletop: treasure and shops. Random loot by party level (coins, gems, art, SRD magic items) that the DM
// hands out or puts in a chest, a party purse, and shops the DM opens for players to buy and sell in.
// The tables and the SRD item data live on the server (server/games/treasure.py); this is the page side.
// Uses window.aceTT from dnd.js.
(() => {
  "use strict";
  const T = window.aceTT;
  if (!T) return;
  const $ = id => document.getElementById(id);
  const esc = T.esc;
  const COINS = ["pp", "gp", "ep", "sp", "cp"];
  const KINDS = { general: "General store", smith: "Blacksmith and armourer", alchemist: "Alchemist", magic: "Magic shop", stable: "Stable and wagons" };
  const SIZES = { hamlet: "Hamlet", village: "Village", town: "Town", city: "City", metropolis: "Metropolis" };
  const RAR_C = { common: "#c9c9c9", uncommon: "#5ed16a", rare: "#5aa8ff", "very rare": "#c17cff", legendary: "#ffa54a" };
  const SRC_ICON = { gem: "💎", art: "🏺", magic: "✨", gear: "🎒", coins: "💰", shop: "🎒" };

  function money(cp) {
    cp = Math.round(cp || 0);
    const gp = Math.floor(cp / 100), sp = Math.floor((cp % 100) / 10), c = cp % 10;
    return [[gp, "gp"], [sp, "sp"], [c, "cp"]].filter(x => x[0]).map(x => `${x[0].toLocaleString()} ${x[1]}`).join(" ") || "free";
  }
  /** "2 gp 5 sp", "15", "0.5 gp", "30sp" -> copper (a bare number is gp). null if it makes no sense. */
  function parseMoney(t) {
    t = String(t || "").toLowerCase().replace(/,/g, "").trim();
    if (/^\d+(\.\d+)?$/.test(t)) return Math.round(+t * 100);
    let cp = 0, any = false;
    t.replace(/(\d+(?:\.\d+)?)\s*(pp|gp|ep|sp|cp)/g, (_, n, k) => { any = true; cp += +n * { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 }[k]; return ""; });
    return any ? Math.round(cp) : null;
  }
  const coinText = c => COINS.filter(k => (c || {})[k] > 0).map(k => `${Number(c[k]).toLocaleString()} ${k}`).join(" ") || "no coins";
  const coinsCp = c => (c ? (c.pp || 0) * 1000 + (c.gp || 0) * 100 + (c.ep || 0) * 50 + (c.sp || 0) * 10 + (c.cp || 0) : 0);
  const S = () => T.state;
  const rar = r => r ? `<span class="tr-rar" style="color:${RAR_C[r] || "inherit"}">${esc(r)}</span>` : "";

  // ---- The modal everything opens in ---------------------------------------------------------
  let view = null;           // what the box shows: {k: "loot"|"shops"|"shop", ...}
  const box = () => $("shopBox");
  function show(v) { view = v; draw(); box().hidden = false; }
  function close() { view = null; box().hidden = true; box().innerHTML = ""; }
  function draw() {
    if (!view) return;
    const b = box(), keep = b.querySelector(".tr-scroll") ? b.querySelector(".tr-scroll").scrollTop : 0;
    const html = view.k === "loot" ? lootHtml() : view.k === "shops" ? shopsHtml() : shopHtml();
    if (html == null) return close();
    b.innerHTML = `<div class="win wide tr-win">${html}</div>`;
    const sc = b.querySelector(".tr-scroll");
    if (sc) sc.scrollTop = keep;
  }

  // ---- Loot -----------------------------------------------------------------------------------
  function openLoot(opt = {}) {
    const lvl = (S().enc && S().enc.lvl) || 1;
    show({ k: "loot", chest: opt.chest || null, level: opt.level || lvl, kind: opt.kind || "hoard", loot: null });
    roll();
  }
  async function roll() {
    const v = view;
    const res = await T.ask("loot_roll", { level: v.level, kind: v.kind });
    if (!res || view !== v) return;
    v.loot = res.loot;
    draw();
  }
  function lootHtml() {
    const v = view, L = v.loot;
    const total = L ? coinsCp(L.coins) + L.things.reduce((n, t) => n + t.value * (t.qty || 1), 0) : 0;
    return `<div class="row between"><h2 style="margin:0">${v.chest ? "Fill the chest with treasure" : "Roll treasure"}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="row tr-bar">
        <label class="field small">Party level <select data-set="level">${Array.from({ length: 20 }, (_, i) => `<option${i + 1 === +v.level ? " selected" : ""}>${i + 1}</option>`).join("")}</select></label>
        <label class="field small">What is it <select data-set="kind"><option value="hoard"${v.kind === "hoard" ? " selected" : ""}>A hoard (a chest, a lair, a boss)</option><option value="pocket"${v.kind === "pocket" ? " selected" : ""}>A pocket (one monster's purse)</option></select></label>
        <button type="button" class="btn small-btn" data-roll>🎲 Roll again</button>
      </div>
      <div class="tr-scroll">${!L ? `<p class="muted">Rolling…</p>` : `
        <div class="tr-coins">${COINS.map(k => `<label>${k}<input type="number" min="0" data-coin="${k}" value="${(L.coins || {})[k] || 0}"></label>`).join("")}</div>
        <ul class="tr-list">${L.things.map((t, i) => `<li><span class="ico">${SRC_ICON[t.src] || "🎒"}</span>
          <span class="info"><b>${t.qty > 1 ? `${t.qty} × ` : ""}${esc(t.name)}</b><span class="muted small">${rar(t.rar)}${t.att ? " · attunement" : ""}${t.rar ? " · " : ""}${money(t.value)}${t.qty > 1 ? " each" : ""}</span></span>
          <button type="button" class="btn small-btn" data-info="${i}" title="What it does">?</button><button type="button" class="btn danger small-btn" data-drop="${i}" aria-label="Leave out ${esc(t.name)}">✕</button></li>`).join("")
          || `<li class="muted">No items, just coins.</li>`}</ul>
        <p class="muted small">Worth about ${money(total)} in all. Change the coins or take things out before you hand it over. Items are from the SRD 5.1.</p>`}
      </div>
      <div class="row tr-foot">${v.chest
        ? `<button type="button" class="btn primary" data-put="chest"${L ? "" : " disabled"}>Put it in the chest</button><span class="muted small">Whoever opens it gets it all, coins go in the party purse.</span>`
        : `<button type="button" class="btn" data-put="keep"${L ? "" : " disabled"}>Add to Items (give later)</button><button type="button" class="btn primary" data-put="give"${L ? "" : " disabled"}>Give it to the party now</button>`}</div>`;
  }
  async function lootClick(e) {
    const v = view, L = v.loot;
    if (e.target.closest("[data-roll]")) return roll();
    const d = e.target.closest("[data-drop]");
    if (d && L) { L.things.splice(+d.dataset.drop, 1); return draw(); }
    const inf = e.target.closest("[data-info]");
    if (inf && L) { const t = L.things[+inf.dataset.info]; return info(t.name, t.text); }
    const put = e.target.closest("[data-put]");
    if (put && L) {
      const how = put.dataset.put;
      if (how === "chest") T.action("loot_add", { loot: L, chest: v.chest, name: "Chest" });
      else T.action("loot_add", { loot: L, give: how === "give", name: "Treasure" });
      T.note(how === "chest" ? "Treasure is in the chest. Players get it when they open it." : how === "give" ? "The party got the treasure." : "Added to Items. Give things out when they find them.");
      close();
    }
  }
  function info(name, text) {
    T.askFields(name, [{ label: "", value: text || "No rules text for this one.", multi: true, rows: 14, max: 6000 }], "OK");
  }

  // ---- Shops (DM's list) ----------------------------------------------------------------------
  const shops = () => S().shops || [];
  const openShops = () => show({ k: "shops" });
  function shopsHtml() {
    const list = shops();
    return `<div class="row between"><h2 style="margin:0">Shops</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="tr-scroll">
        <ul class="tr-list">${list.map(sh => `<li><span class="ico">${sh.open ? "🟢" : "⚪"}</span>
          <button type="button" class="info tr-link" data-shop="${sh.id}"><b>${esc(sh.name)}</b><span class="muted small">${esc(KINDS[sh.kind] || sh.kind)} · ${esc(SIZES[sh.size] || sh.size)} · ${esc(sh.keeper)} · ${sh.stock.length} things${sh.open ? " · open to players" : ""}</span></button>
          <button type="button" class="btn small-btn${sh.open ? "" : " primary"}" data-open="${sh.id}">${sh.open ? "Close" : "Open for players"}</button></li>`).join("")
          || `<li class="muted">No shops yet. Make one below: stock and prices come from the SRD and suit the size of the place.</li>`}</ul>
        <form class="tr-new" data-new autocomplete="off"><h3>New shop</h3>
          <div class="row tr-bar"><label class="field small">Kind <select name="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></label>
          <label class="field small">Where <select name="size">${Object.entries(SIZES).map(([k, l]) => `<option value="${k}"${k === "town" ? " selected" : ""}>${l}</option>`).join("")}</select></label>
          <label class="field small">Name (blank = make one up)<input name="name" maxlength="40"></label>
          <label class="field small">Shopkeeper (blank = make one up)<input name="keeper" maxlength="40"></label>
          <button class="btn primary small-btn" type="submit">Make it</button></div>
          <p class="muted small">Bigger places stock more, and the magic shop and alchemist carry rarer things in a city than in a hamlet. You can change any price.</p>
        </form></div>`;
  }
  async function shopsClick(e) {
    const o = e.target.closest("[data-open]");
    if (o) { const sh = shops().find(x => x.id === o.dataset.open); if (sh) T.action("shop_edit", { id: sh.id, set: { open: !sh.open } }); return; }
    const s = e.target.closest("[data-shop]");
    if (s) show({ k: "shop", id: s.dataset.shop, from: "shops" });
  }
  async function newShop(form) {
    const f = form.elements;
    const before = new Set(shops().map(x => x.id));
    const res = await T.ask("shop_new", { kind: f.kind.value, size: f.size.value, name: f.name.value.trim(), keeper: f.keeper.value.trim() });
    if (res) {
      const wait = Date.now(), tick = setInterval(() => {   // open it once the state has it
        const sh = shops().find(x => !before.has(x.id));
        if (sh) { clearInterval(tick); if (view && view.k === "shops") show({ k: "shop", id: sh.id, from: "shops" }); }
        else if (Date.now() - wait > 8000) clearInterval(tick);
      }, 120);
    }
  }

  // ---- One shop: buying, selling, and the DM's prices -------------------------------------------
  function openShop(id) {
    const list = shops().filter(x => T.isDm() || x.open);
    const sh = list.find(x => x.id === id) || list[0];
    if (sh) show({ k: "shop", id: sh.id });
    else if (T.isDm()) openShops();
  }
  const sellPrice = it => (it.src === "gem" || it.src === "art" ? it.value : Math.floor(it.value / 2));
  function shopHtml() {
    const dm = T.isDm(), sh = shops().find(x => x.id === view.id);
    if (!sh) return dm && view.from ? (view = { k: "shops" }, shopsHtml()) : null;
    const others = shops().filter(x => x.id !== sh.id && (dm || x.open));
    const purse = S().purse || {};
    const sellable = (S().items || []).filter(it => it.given && it.kind === "item" && it.value && !it.coins);
    const q = (view.q || "").toLowerCase();
    const stock = sh.stock.filter(l => !q || l.n.toLowerCase().includes(q));
    return `<div class="row between"><h2 style="margin:0">${esc(sh.name)}</h2><button type="button" class="x" data-close aria-label="Close">✕</button></div>
      <div class="row tr-bar"><span class="muted">${esc(KINDS[sh.kind] || sh.kind)} in a ${esc((SIZES[sh.size] || sh.size).toLowerCase())}, kept by <b>${esc(sh.keeper)}</b>.</span>
        ${others.length ? `<label class="field small">Other shops <select data-go><option value="">…</option>${others.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></label>` : ""}</div>
      ${sh.note ? `<p class="tr-note">${esc(sh.note)}</p>` : ""}
      ${dm ? `<div class="row tr-bar">${view.from ? `<button type="button" class="btn small-btn" data-back>← All shops</button>` : ""}
        <button type="button" class="btn small-btn${sh.open ? "" : " primary"}" data-toggle>${sh.open ? "Close it to players" : "Open it for players"}</button>
        <button type="button" class="btn small-btn" data-rename>Rename / note</button><button type="button" class="btn small-btn" data-restock>New stock and prices</button>
        <button type="button" class="btn small-btn" data-addline>Add something</button><button type="button" class="btn danger small-btn" data-delshop>Delete shop</button></div>` : ""}
      <div class="row tr-bar"><span class="tr-purse-line">💰 Party purse: <b>${esc(coinText(purse))}</b></span><input type="search" data-q placeholder="Search the shelves…" value="${esc(view.q || "")}"></div>
      <div class="tr-scroll">
        <table class="tr-table"><thead><tr><th>Item</th><th>Price</th><th>${dm ? "In stock (-1 = plenty)" : "In stock"}</th><th></th></tr></thead><tbody>
        ${stock.map(l => `<tr data-line="${l.id}"><td><button type="button" class="tr-link" data-what>${l.src === "magic" ? "✨ " : ""}${esc(l.n)}</button> ${rar(l.rar)}</td>
          <td>${dm ? `<input data-price value="${esc(money(l.cp))}" title="Price, like 15 gp or 2 gp 5 sp">` : esc(money(l.cp))}</td>
          <td>${dm ? `<input type="number" min="-1" data-qty value="${l.qty}">` : l.qty < 0 ? "plenty" : l.qty || "sold out"}</td>
          <td class="tr-act">${l.qty !== 0 ? `<button type="button" class="btn primary small-btn" data-buy ${coinsCp(purse) < l.cp ? `title="The party can't afford it"` : ""}>Buy</button>` : ""}${dm ? `<button type="button" class="btn danger small-btn" data-delline aria-label="Take ${esc(l.n)} off the shelves">✕</button>` : ""}</td></tr>`).join("")
          || `<tr><td colspan="4" class="muted">${q ? "Nothing like that here." : "The shelves are empty."}</td></tr>`}
        </tbody></table>
        <h3>Sell to ${esc(sh.keeper)}</h3>
        <ul class="tr-list">${sellable.map(it => `<li data-item="${it.id}"><span class="ico">${SRC_ICON[it.src] || "🎒"}</span><span class="info"><b>${it.qty > 1 ? `${it.qty} × ` : ""}${esc(it.name)}</b>
          <span class="muted small">${esc(money(sellPrice(it)))}${it.qty > 1 ? " each" : ""}${it.src === "gem" || it.src === "art" ? " (full value)" : " (half what it's worth)"}</span></span>
          <button type="button" class="btn small-btn" data-sell>Sell${it.qty > 1 ? " one" : ""}</button></li>`).join("") || `<li class="muted">The party has nothing worth selling.</li>`}</ul>
      </div>`;
  }
  async function shopClick(e) {
    const sh = shops().find(x => x.id === view.id);
    if (!sh) return;
    if (e.target.closest("[data-back]")) return show({ k: "shops" });
    if (e.target.closest("[data-toggle]")) return T.action("shop_edit", { id: sh.id, set: { open: !sh.open } });
    if (e.target.closest("[data-restock]")) { aceAsk.yes(`Give ${sh.name} all new stock and prices? Your price changes go.`, { ok: "Restock" }).then(y => { if (y) T.action("shop_restock", { id: sh.id }); }); return; }
    if (e.target.closest("[data-delshop]")) { aceAsk.yes(`Delete ${sh.name}?`, { ok: "Delete", danger: true }).then(y => { if (y) { T.action("shop_del", { id: sh.id }); show({ k: "shops" }); } }); return; }
    if (e.target.closest("[data-rename]")) {
      const r = await T.askFields(`Edit ${sh.name}`, [{ label: "Name", value: sh.name, max: 40 }, { label: "Shopkeeper", value: sh.keeper, max: 40 },
        { label: "A note players see at the top (a sale, a rumour, what the keeper is like)", value: sh.note || "", multi: true, rows: 3, max: 600 }]);
      if (r) T.action("shop_edit", { id: sh.id, set: { name: r[0], keeper: r[1], note: r[2] } });
      return;
    }
    if (e.target.closest("[data-addline]")) {
      const r = await T.askFields("Add something to the shelves", [{ label: "Name (an SRD item like \"Potion of Healing\" gets its price and rules; anything else, set the price)", value: "", max: 40 },
        { label: "Price, like 15 gp or 2 gp 5 sp (blank = the SRD price)", value: "" }, { label: "How many (-1 = plenty)", value: "1" }]);
      if (r && r[0].trim()) {
        const set = { n: r[0].trim(), qty: parseInt(r[2], 10) || 1 };
        if (r[1].trim() !== "" && parseMoney(r[1]) != null) set.cp = parseMoney(r[1]);
        T.action("shop_line", { id: sh.id, set });
      }
      return;
    }
    const row = e.target.closest("tr[data-line]"), ln = row && sh.stock.find(l => l.id === row.dataset.line);
    if (ln) {
      if (e.target.closest("[data-delline]")) return T.action("shop_line", { id: sh.id, line: ln.id, del: true });
      if (e.target.closest("[data-what]")) { const r = await T.ask("item_info", { n: ln.base || ln.n }); if (r) info(ln.n, r.text); return; }
      if (e.target.closest("[data-buy]")) {
        let n = 1;
        if (ln.qty !== 1 && ln.cp * 2 <= coinsCp(S().purse)) {
          const a = await T.askText(`How many ${ln.n}? (${money(ln.cp)} each)`, "1", { ok: "Buy" });
          if (a == null) return;
          n = Math.max(1, parseInt(a, 10) || 1);
        }
        return T.action("buy", { shop: sh.id, line: ln.id, n });
      }
    }
    const li = e.target.closest("li[data-item]");
    if (li && e.target.closest("[data-sell]")) {
      const it = (S().items || []).find(x => x.id === li.dataset.item);
      if (it) aceAsk.yes(`Sell ${it.name} to ${sh.keeper} for ${money(sellPrice(it))}?`, { ok: "Sell" }).then(y => { if (y) T.action("sell", { shop: sh.id, item: it.id, n: 1 }); });
    }
  }
  function shopChange(e) {
    const sh = shops().find(x => x.id === view.id), row = e.target.closest("tr[data-line]");
    if (e.target.matches("[data-go]") && e.target.value) return show({ ...view, id: e.target.value, q: "" });
    if (!sh || !row) return;
    if (e.target.matches("[data-price]")) {
      const cp = parseMoney(e.target.value);
      if (cp == null) { T.note("Type a price like 15 gp, 2 gp 5 sp or 30 sp."); return draw(); }
      T.action("shop_line", { id: sh.id, line: row.dataset.line, set: { cp } });
    }
    if (e.target.matches("[data-qty]")) T.action("shop_line", { id: sh.id, line: row.dataset.line, set: { qty: parseInt(e.target.value, 10) } });
  }

  // ---- Wiring ---------------------------------------------------------------------------------
  function initBox() {
    const b = box();
    b.addEventListener("click", e => {
      if (e.target === b || e.target.closest("[data-close]")) return close();
      if (!view) return;
      if (view.k === "loot") lootClick(e);
      else if (view.k === "shops") shopsClick(e);
      else shopClick(e);
    });
    b.addEventListener("change", e => {
      if (!view) return;
      if (view.k === "loot") {
        const set = e.target.dataset.set;
        if (set) { view[set] = set === "level" ? +e.target.value : e.target.value; view.loot = null; draw(); roll(); return; }
        if (e.target.dataset.coin && view.loot) { view.loot.coins[e.target.dataset.coin] = Math.max(0, parseInt(e.target.value, 10) || 0); draw(); }
        return;
      }
      if (view.k === "shop") shopChange(e);
    });
    b.addEventListener("input", e => {
      if (view && view.k === "shop" && e.target.matches("[data-q]")) {
        view.q = e.target.value;
        draw();
        const s = box().querySelector("[data-q]");
        s.focus(); s.setSelectionRange(s.value.length, s.value.length);
      }
    });
    b.addEventListener("submit", e => { e.preventDefault(); if (e.target.matches("[data-new]")) newShop(e.target); });
    b.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") close(); });   // typing here never moves the map
    $("shopBtn").addEventListener("click", () => (T.isDm() ? openShops() : openShop(view && view.id)));
    $("purseBox").addEventListener("click", async e => {
      if (!e.target.closest("[data-purse]")) return;
      const p = S().purse || {};
      const r = await T.askFields("The party purse", COINS.map(k => ({ label: k, value: String(p[k] || 0), number: true })));
      if (r) T.action("purse_set", { coins: Object.fromEntries(COINS.map((k, i) => [k, Math.max(0, parseInt(r[i], 10) || 0)])) });
    });
    $("treasureBox").addEventListener("click", e => {
      if (e.target.closest("[data-loot]")) openLoot();
      if (e.target.closest("[data-shops]")) openShops();
    });
  }
  function render() {
    const s = S();
    if (!s) return;
    const dm = T.isDm(), list = shops(), open = list.filter(x => x.open);
    const p = s.purse || {}, many = COINS.filter(k => p[k] > 0).length > 1;
    $("purseBox").innerHTML = `💰 Party purse: <b>${esc(coinText(p))}</b>${many ? `<span class="muted small">(${esc(money(coinsCp(p)))} in all)</span>` : ""}${dm ? ` <button type="button" class="btn small-btn" data-purse>Change</button>` : ""}`;
    $("treasureBox").innerHTML = `<h3>Treasure and shops</h3>
      <div class="row"><button type="button" class="btn primary small-btn" data-loot>🎲 Roll treasure…</button><button type="button" class="btn small-btn" data-shops>Shops${list.length ? ` (${list.length})` : ""}…</button></div>
      <p class="muted small">Random treasure for the party's level: coins, gems, art and SRD magic items. To fill a chest, right-click it on the map. Shops sell SRD gear at SRD prices; open one and players can buy with the purse.</p>`;
    const btn = $("shopBtn");
    btn.hidden = !(open.length || (dm && list.length));
    btn.querySelector(".lbl").textContent = open.length === 1 && !dm ? open[0].name : "Shop";
    if (view && !box().hidden && !box().querySelector("input:focus")) draw();
  }
  function itemExtra(it) {
    if (!it.value) return "";
    return `<p class="muted small">${it.rar ? `${esc(it.rar)}${it.att ? ", needs attunement" : ""}. ` : ""}Worth about ${esc(money(it.value))}${it.qty > 1 ? ` each (the party has ${it.qty})` : ""}.</p>`;
  }

  initBox();
  const icon = it => (it.kind === "item" && SRC_ICON[it.src]) || "";
  window.aceTreasure = { render, openLoot, openShops, openShop, money, itemExtra, icon };
})();
