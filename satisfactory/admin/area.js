// Loser Inc admin page: "Take down a build". Draw a box on the map, see everything inside it, delete it all at once.
//
// A plug-in for admin.js: it adds itself to window.AceAdminPlugins and admin.js starts it after sign-in with ctx
// (api, toast, esc, num, ASSETS, API, players(), loadLog, onPlayers), so it uses the same key and server.
//
// Server routes (ACE Stats 1.7.1, AceStatsArea.cpp; all need the admin key like every /api/admin route).
// The box is in game cm, the same X/Y as the live map; zMin/zMax (cm) are optional.
//   POST /api/admin/area/preview {x1, y1, x2, y2, zMin?, zMax?, edges, skip:[class paths]}
//        -> {ok, total, cut, max, types:[{key, name, kind, count}], cannot:[{name, count}], refund:[{name, amount}],
//            points:[[x, y, typeIndex]], pointsCut, players:[names in the box]}
//   POST /api/admin/area/delete  {same box, skip, refundTo: player | "area" | "none", expect: total from the preview}
//        -> safety save first, then {ok, removed, save, refund, toInventory, toCrates, crates}
//           (refused if the box doesn't hold `expect` buildings any more: look again)
//   GET  /api/admin/area/history -> {ok, list:[{at, save, removed, refundTo, area, undone}]}   newest first
//   POST /api/admin/area/undo    {save} -> saves the world as it is now (nowSave), then loads `save` 2 s later
// An older mod answers these with 404 "Unknown admin route": the card then says it needs the server update.
(() => {
  "use strict";
  (window.AceAdminPlugins = window.AceAdminPlugins || []).push(start);

  let started = false;
  function start(ctx) {
    if (started) return;   // signing in again doesn't build a second map
    started = true;
    const { api, toast, esc, num } = ctx;
    const $ = (id) => document.getElementById(id);

    // ---------------- state ----------------
    let box = null;          // {x1, y1, x2, y2} game cm, or null
    let preview = null;      // the last preview answer
    let keep = new Set();    // class paths the person unticked (left standing)
    let asking = 0;          // preview request counter, so an old answer can't overwrite a newer one
    let supported = true;    // false once the server says it doesn't know the area routes

    // ---------------- the map ----------------
    // Same world bounds and art as the live map and the teleport map: game cm -> metres, north up (lat = -y).
    const LL = (p) => L.latLng(-p.y / 100, p.x / 100);
    const toGame = (ll) => ({ x: Math.round(ll.lng * 100), y: Math.round(-ll.lat * 100) });
    const WORLD = L.latLngBounds([[-3750, -3246.98832], [3750, 4253.01832]]);
    const map = L.map("amap", { crs: L.CRS.Simple, minZoom: -4, maxZoom: 3, zoomSnap: 0.25, attributionControl: false, maxBounds: WORLD.pad(0.2) });
    L.imageOverlay(ctx.ASSETS + "map.jpg", WORLD, { interactive: false }).addTo(map);
    map.fitBounds(WORLD);
    map.getContainer().aceMap = map;   // for tools/satisfactory/test_admin_area.js (it zooms to the test base)
    const canvas = L.canvas({ padding: 0.3 });
    const builds = L.layerGroup().addTo(map);   // every building on the server, faint, so you can see what you're boxing
    const hits = L.layerGroup().addTo(map);     // what the preview says is in the box, bright
    let rect = null;

    // Building footprints: the live map's cached copy of /api/satisfactory/world if this browser has one, else ask.
    // Same shape as app.js: x,y = middle (cm), w/l = size, yaw = turn.
    function corners(b) {
      const a = ((b.yaw || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), hw = (b.w || 100) / 2, hl = (b.l || 100) / 2;
      return [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(([dx, dy]) => LL({ x: b.x + dx * c - dy * s, y: b.y + dx * s + dy * c }));
    }
    function drawBuilds(world) {
      builds.clearLayers();
      (world?.buildings || []).filter((b) => b.x != null && b.w && b.l).forEach((b) =>
        L.polygon(corners(b), { renderer: canvas, color: "#c9c4b8", weight: 0.6, opacity: 0.5, fillColor: "#c9c4b8", fillOpacity: 0.18, interactive: false }).addTo(builds));
    }
    try { drawBuilds(JSON.parse(localStorage.getItem("ace-satisfactory-world") || "null")); } catch (e) {}
    const worldUrl = ctx.API + "/api/satisfactory/world";   // same server as the admin routes
    fetch(worldUrl, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((w) => { if (w?.buildings) drawBuilds(w); }).catch(() => {});

    // ---------------- drawing the box ----------------
    // "Draw a box" turns map dragging off; press, drag, let go. Pointer events, so it works with a mouse, pen or finger.
    let drawing = false, from = null;
    const el = map.getContainer();
    function setDrawing(on) {
      drawing = on;
      el.classList.toggle("drawing", on);
      $("adraw").textContent = on ? "Drag on the map…" : box ? "Draw again" : "Draw a box";
      if (on) map.dragging.disable(); else map.dragging.enable();
    }
    $("adraw").onclick = () => setDrawing(!drawing);
    el.addEventListener("pointerdown", (e) => {
      if (!drawing || e.button > 0) return;
      e.preventDefault(); e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      from = map.mouseEventToLatLng(e);
      if (rect) rect.remove();
      rect = L.rectangle(L.latLngBounds(from, from), { color: "#ff5a4f", weight: 2, fillOpacity: 0.08, dashArray: "6 4", interactive: false }).addTo(map);
    });
    el.addEventListener("pointermove", (e) => { if (drawing && from) rect.setBounds(L.latLngBounds(from, map.mouseEventToLatLng(e))); });
    el.addEventListener("pointerup", (e) => {
      if (!drawing || !from) return;
      const to = map.mouseEventToLatLng(e), a = toGame(from), b = toGame(to);
      from = null;
      setDrawing(false);
      // A click (no drag) or a box under 2 m isn't a box
      if (Math.abs(a.x - b.x) < 200 || Math.abs(a.y - b.y) < 200) { clearBox(); toast("Drag to make a box (press, move, let go).", true); return; }
      box = { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
      keep = new Set();
      $("adraw").textContent = "Draw again";
      $("aclear").disabled = false;
      ask();
    });
    function clearBox() {
      box = null; preview = null; keep = new Set();
      if (rect) rect.remove(); rect = null;
      hits.clearLayers();
      $("apreview").hidden = true; $("aclear").disabled = true; $("adraw").textContent = "Draw a box";
      hideConfirm();
    }
    $("aclear").onclick = clearBox;

    // Options change what's in the box, so they ask again.
    $("aedges").onchange = () => box && ask();
    $("aheight").onchange = () => { $("azmin").disabled = $("azmax").disabled = !$("aheight").checked; if (box) ask(); };
    $("azmin").onchange = $("azmax").onchange = () => box && ask();

    /** The request body for the current box and options. */
    function body() {
      const b = { ...box, edges: $("aedges").checked, skip: [...keep] };
      if ($("aheight").checked) {
        const lo = parseFloat($("azmin").value), hi = parseFloat($("azmax").value);
        if (!isNaN(lo)) b.zMin = Math.round(lo * 100);
        if (!isNaN(hi)) b.zMax = Math.round(hi * 100);
      }
      return b;
    }
    const tooOld = (j) => /unknown (admin )?route/i.test(j?.error || "");

    // ---------------- preview ----------------
    async function ask() {
      if (!box) return;
      hideConfirm();
      const mine = ++asking;
      $("apreview").hidden = false;
      $("asummary").innerHTML = `<span class="note">Looking at what's in the box…</span>`;
      $("adelete").disabled = true;
      let j;
      try { j = await api("/api/admin/area/preview", body()); }
      catch (e) { if (e.message !== "key") $("asummary").innerHTML = `<span class="bad">Couldn't reach the server: ${esc(e.message)}</span>`; return; }
      if (mine !== asking) return;   // a newer box or option change has asked since
      if (!j.ok) { $("asummary").innerHTML = `<span class="bad">${esc(tooOld(j) ? needsUpdate() : j.error || "The server said no")}</span>`; return; }
      preview = j;
      drawPreview();
    }
    function needsUpdate() {
      supported = false;
      $("areaver").textContent = "Needs the ACE Stats 1.7.1 server update";
      return "The server's mod is older than 1.7.1, so it can't take builds down yet. It will work after the next server update.";
    }

    const KINDS = [["machine", "Machines"], ["logistics", "Belts, pipes and rails"], ["power", "Power"], ["structure", "Foundations, walls and the rest"]];
    const COLOUR = { machine: "#ff5a4f", logistics: "#ffb347", power: "#ffe066", structure: "#ff8fa3" };

    function drawPreview() {
      const p = preview, area = Math.round(((box.x2 - box.x1) / 100) * ((box.y2 - box.y1) / 100));
      // On the map: each building in the box as a bright dot, coloured by kind.
      hits.clearLayers();
      (p.points || []).forEach(([x, y, t]) =>
        L.circleMarker(LL({ x, y }), { renderer: canvas, radius: 3, weight: 0, fillOpacity: 0.95, fillColor: COLOUR[p.types[t]?.kind] || "#ff5a4f", interactive: false }).addTo(hits));

      // Summary + warnings
      const warn = [];
      if (p.players?.length) warn.push(`${p.players.map(esc).join(", ")} ${p.players.length === 1 ? "is" : "are"} standing in the box and will drop if the floor goes.`);
      if (p.cut) warn.push(`That's more than ${num(p.max)} buildings, the most one delete takes. Only the first ${num(p.max)} would go: draw a smaller box.`);
      if (p.cannot?.length) warn.push(`The game won't let these be removed, so they stay: ${p.cannot.map((c) => `${num(c.count)} × ${esc(c.name)}`).join(", ")}.`);
      if (p.pointsCut) warn.push("There are lots of buildings, so the map shows some of them, not every one.");
      $("asummary").innerHTML = `<div class="abig"><b>${num(p.total)}</b> building${p.total === 1 ? "" : "s"} in the box
          <span class="note">${num((box.x2 - box.x1) / 100)} × ${num((box.y2 - box.y1) / 100)} m (${num(area)} m²)</span></div>`
        + warn.map((w) => `<div class="awarn">${w}</div>`).join("");

      // Types, grouped by kind, each with a tick box (untick = leave it standing). The server leaves skipped types out
      // of its answer, so unticked ones are carried over from the last list to stay visible (and re-tickable).
      const shown = new Map((p.types || []).map((t) => [t.key, t]));
      (drawPreview.last || []).forEach((t) => { if (keep.has(t.key) && !shown.has(t.key)) shown.set(t.key, { ...t, kept: true }); });
      drawPreview.last = [...shown.values()];
      const groups = KINDS.map(([k, label]) => {
        const rows = [...shown.values()].filter((t) => (t.kind || "structure") === k).sort((a, b) => b.count - a.count);
        if (!rows.length) return "";
        return `<div class="agroup"><div class="aglabel"><i style="background:${COLOUR[k]}"></i>${label}</div>`
          + rows.map((t) => `<label class="atype ${keep.has(t.key) ? "kept" : ""}"><input type="checkbox" data-key="${esc(t.key)}" ${keep.has(t.key) ? "" : "checked"}>
              <span>${esc(t.name)}</span><b>${keep.has(t.key) ? "kept" : num(t.count)}</b></label>`).join("") + `</div>`;
      }).join("");
      $("atypes").innerHTML = groups || `<div class="note">Nothing built in this box.</div>`;
      $("atypes").querySelectorAll("[data-key]").forEach((c) => (c.onchange = () => { if (c.checked) keep.delete(c.dataset.key); else keep.add(c.dataset.key); ask(); }));

      // Refund
      const refund = p.refund || [];
      $("arefund").innerHTML = refund.length
        ? refund.slice(0, 40).map((r) => `<div class="rline"><span>${esc(r.name)}</span><b>${num(r.amount)}</b></div>`).join("")
          + (refund.length > 40 ? `<div class="note">…and ${refund.length - 40} more kinds</div>` : "")
        : `<div class="note">Nothing.</div>`;
      fillRefundTo();
      $("adelete").disabled = !p.total || !supported;
      $("adelete").textContent = p.total ? `Delete ${num(p.total)} building${p.total === 1 ? "" : "s"}` : "Delete";
    }

    // Who gets the refund: an online pioneer, crates where the build was, or nobody.
    function fillRefundTo() {
      const sel = $("arefundto"), was = sel.value || localStorage.getItem("aceAreaRefundTo") || "area";
      const on = ctx.players().filter((p) => p.online);
      sel.innerHTML = `<option value="area">Crates where the build was</option>`
        + on.map((p) => `<option value="${esc(p.name)}">${esc(p.name)} (inventory, the rest in crates at their feet)</option>`).join("")
        + `<option value="none">Nobody, just delete it</option>`;
      sel.value = [...sel.options].some((o) => o.value === was) ? was : "area";
    }
    $("arefundto").onchange = () => localStorage.setItem("aceAreaRefundTo", $("arefundto").value);
    ctx.onPlayers.push(() => { if (preview) fillRefundTo(); });

    // ---------------- delete: two presses, and the server saves first ----------------
    function hideConfirm() { $("aconfirm").hidden = true; $("adelete").hidden = false; }
    $("adelete").onclick = () => {
      if (!preview?.total) return;
      const to = $("arefundto").value;
      $("aconfirmtext").textContent = `Delete ${num(preview.total)} building${preview.total === 1 ? "" : "s"}`
        + (to === "none" ? " with no refund?" : to === "area" ? ", refund in crates there?" : `, refund to ${to}?`) + " The server saves first.";
      $("adelete").hidden = true; $("aconfirm").hidden = false;
    };
    $("ano").onclick = hideConfirm;
    $("ayes").onclick = async () => {
      $("ayes").disabled = true; $("ano").disabled = true;
      $("aconfirmtext").textContent = "Saving the world, then taking it down…";
      let j;
      try { j = await api("/api/admin/area/delete", { ...body(), refundTo: $("arefundto").value, expect: preview.total }); }
      catch (e) { if (e.message !== "key") toast("Couldn't reach the server: " + e.message + ". Check the admin log before trying again.", true); }
      $("ayes").disabled = false; $("ano").disabled = false;
      hideConfirm();
      if (!j) return;
      if (!j.ok) { toast(tooOld(j) ? needsUpdate() : j.error || "The delete didn't work", true); if (/changed/i.test(j.error || "")) ask(); return; }
      const where = j.refundTo === "none" ? "" : j.refundTo === "area" ? ` Refund: ${num(j.toCrates)} items in ${num(j.crates)} crate${j.crates === 1 ? "" : "s"} where it was.`
        : ` Refund to ${j.refundTo}: ${num(j.toInventory)} in their inventory` + (j.toCrates ? `, ${num(j.toCrates)} in ${num(j.crates)} crate${j.crates === 1 ? "" : "s"} at their feet.` : ".");
      toast(`Took down ${num(j.removed)} buildings.${where} Undo is below if you need it.`);
      clearBox(); drawPreview.last = [];
      loadHistory(); ctx.loadLog();
      // The live map's /world copy is now out of date: drop it, and redraw ours once the server has caught up.
      try { localStorage.removeItem("ace-satisfactory-world"); } catch (e) {}
      setTimeout(() => fetch(worldUrl, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((w) => { if (w?.buildings) drawBuilds(w); }).catch(() => {}), 70000);
    };

    // ---------------- undo: load the save from just before a delete ----------------
    let undoAsk = null;   // save name whose "are you sure" is showing
    async function loadHistory() {
      let j;
      try { j = await api("/api/admin/area/history"); } catch (e) { return; }
      if (!j.ok) { $("ahistory").innerHTML = `<div class="note">${esc(tooOld(j) ? needsUpdate() : j.error || "")}</div>`; return; }
      const list = j.list || [];
      $("ahistory").innerHTML = list.length ? list.map((h, i) => {
        const when = new Date(h.at * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
        const btn = h.undone ? `<span class="note">Undone</span>`
          : undoAsk === h.save ? `<span class="aconfirm"><b>This rolls the WHOLE server back to ${esc(when)}: anything built, mined or crafted since is lost, and everyone online goes back to the loading screen.</b>
              <button class="danger" data-yes="${esc(h.save)}">Yes, go back</button><button class="ghost" data-no="1">Cancel</button></span>`
          : `<button class="ghost" data-undo="${esc(h.save)}">Undo${i ? "" : " last delete"}</button>`;
        return `<div class="hline"><span class="when">${esc(when)}</span><span>${num(h.removed)} buildings taken down</span>${btn}</div>`;
      }).join("") : `<div class="note">No deletes yet.</div>`;
      $("ahistory").querySelectorAll("[data-undo]").forEach((b) => (b.onclick = () => { undoAsk = b.dataset.undo; loadHistory(); }));
      $("ahistory").querySelectorAll("[data-no]").forEach((b) => (b.onclick = () => { undoAsk = null; loadHistory(); }));
      $("ahistory").querySelectorAll("[data-yes]").forEach((b) => (b.onclick = async () => {
        b.disabled = true; b.textContent = "Saving, then loading…";
        let r;
        try { r = await api("/api/admin/area/undo", { save: b.dataset.yes }); } catch (e) { if (e.message !== "key") toast("Couldn't reach the server: " + e.message, true); }
        undoAsk = null;
        if (r?.ok) toast(`Going back to ${r.save}. The world as it was is saved as ${r.nowSave}, in case you change your mind.`);
        else if (r) toast(r.error || "The undo didn't work", true);
        loadHistory(); ctx.loadLog();
      }));
    }
    loadHistory();
    setTimeout(() => map.invalidateSize(), 50);   // the card was hidden while signed out
  }
})();
