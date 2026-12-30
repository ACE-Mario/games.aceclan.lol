// ACE factory planner page (map.aceclan.lol/recipe, also games.aceclan.lol/satisfactory/recipe/).
//
// Left side: the wish list (what to make, how much, what "best" means, free inputs, mining limits).
// Right side: the answer as a flow chart (graph.js), a buildings list, recipe research and the person's own
// alternate list. Every change re-plans straight away with planner.js (which uses the solver in lp.js).
//
// Saved in this browser (localStorage):
//   ace-recipe-current   the plan on screen          ace-recipe-plans   saved plans (by name)
//   ace-recipe-settings  { alts: "all"|"mine", mine: [alternate ids I have], banned: [recipe ids never to use] }
// A shared link carries the plan in the address: #plan=<base64 JSON>.
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  // where this script lives, so data.json loads from the same folder on games.aceclan.lol and via map.aceclan.lol
  const BASE = (document.currentScript && document.currentScript.src.replace(/[^/]*$/, "")) || "./";
  const ON_MAP = location.hostname === "map.aceclan.lol";
  const LIVE_API = ON_MAP ? "/api/satisfactory" : "https://map.aceclan.lol/api/satisfactory";
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (v) => (v == null || !isFinite(v) ? "–" : v >= 1000 ? Math.round(v).toLocaleString() : v >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };   // false = the browser refused (full / private mode)
  function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2600); }

  let D = null, P = null, G = null;                 // game data, planner, flow chart
  let plan = null, result = null;                   // the wish list on screen and its answer
  // swaps: false = keep the Converter's ore swaps (limestone -> iron ore and so on) out of plans unless asked for
  let settings = Object.assign({ alts: "all", mine: [], banned: [], swaps: false, blankZero: true, mineMk: "2", minePur: "normal" }, get("ace-recipe-settings", {}));
  const nameOf = (it) => (D.items[it] ? D.items[it][0] : it);
  const fluid = (it) => !!(D.items[it] && D.items[it][1]);
  const unit = (it) => (it === "Power" ? " MW" : fluid(it) ? " m³" : "");
  // "Power" is the made-up item power plants make: 1 a minute = 1 MW, so it's shown as MW, never "a minute"
  const perMin = (it) => (it === "Power" ? "MW" : "/min");
  const rateTxt = (it, v) => (it === "Power" ? `${fmt(v)} MW` : `${fmt(v)}${unit(it)}/min`);
  const amountOf = (it, v) => (it === "Power" ? `${fmt(v)} MW of power` : `${fmt(v)}${unit(it)} ${esc(nameOf(it))}`);
  let byName = {};                                  // "Iron Plate" -> "IronPlate" (lower case keys)

  const blank = () => ({ name: "New plan", targets: [{ item: "ModularFrameHeavy", rate: 10 }], mode: "rate", goal: "resources",
    have: [], limits: {}, water: false, selfPower: false, force: {}, pos: {}, sloops: 0 });

  // ---------------- what the planner may use ----------------
  function offSet() {
    const off = new Set(settings.banned);
    if (!settings.swaps) for (const id of oreSwaps()) off.add(id);
    if (settings.alts === "mine") { const mine = new Set(settings.mine); for (const id in D.recipes) if (D.recipes[id].alt && !mine.has(id)) off.add(id); }
    return off;
  }
  // Converter recipes that turn one raw resource into another (late game, and they make "best" plans look odd)
  const oreSwaps = () => Object.keys(D.recipes).filter((id) => D.recipes[id].b === "Converter" && D.resources[D.recipes[id].p[0][0]] != null);
  // resource limits as the planner sees them. With "blank = none" (the default), once any amount is typed every resource
  // left blank counts as 0; while nothing is typed yet the whole map is used, so a fresh plan still works
  const typedLimits = () => Object.keys(plan.limits).some((k) => plan.limits[k] > 0);
  function limitsFor() {
    if (!settings.blankZero || !typedLimits()) return plan.limits;
    const out = Object.assign({}, plan.limits);
    for (const k in D.resources) if (k !== "Water" && out[k] == null) out[k] = 0;
    return out;
  }
  const planOpts = (extra) => Object.assign({ targets: plan.targets, mode: plan.mode, goal: plan.goal, have: plan.have, limits: limitsFor(),
    water: plan.water, selfPower: plan.selfPower, force: plan.force, off: offSet(), sloops: plan.sloops || 0,
    mining: settings.mineMk === "off" ? null : { mk: +settings.mineMk || 2, purity: settings.minePur || "normal" } }, extra || {});

  // ---------------- solve + draw ----------------
  function solve() {
    put("ace-recipe-current", plan);
    result = P.plan(planOpts());
    drawSummary();
    const tab = document.querySelector("#tabs [data-tab].on").dataset.tab;
    if (tab === "flow") drawFlow(); else if (tab === "build") drawBuild(); else if (tab === "research") drawResearch(); else drawRecipes();
  }
  let solveT = 0;
  const soon = () => { clearTimeout(solveT); solveT = setTimeout(solve, 120); };

  // why a plan can't be made: try again without each mining limit, then without any, then with every recipe
  function whyNot() {
    const base = planOpts(), lim = base.limits || {};
    const ok = (o) => P.plan(Object.assign({}, base, o)).status === "optimal";
    const short = Object.keys(D.resources).filter((k) => { const l = Object.assign({}, lim); delete l[k]; return lim[k] != null && ok({ limits: Object.assign(l, { [k]: D.resources[k] }) }); });
    if (short.length && short.length <= 4) return `Not enough ${short.map((k) => `<b>${esc(nameOf(k))}</b>`).join(" or ")}: raise its limit in "What I can mine".`;
    const all = {}; for (const k in D.resources) all[k] = D.resources[k];
    if (ok({ limits: all })) return `The mining limits are too low; raise them in "What I can mine".`;
    if (ok({ limits: all, off: new Set() })) return `Something needed has no allowed recipe: check the alternates in My recipes (and "Only ones I've unlocked").`;
    return "It can't be made in machines with these inputs (some parts only come from the world or other buildings).";
  }
  function drawSummary() {
    const r = result, el = $("sum");
    if (!r || r.status === "empty") { el.innerHTML = `<span class="muted">Add something to make.</span>`; return; }
    if (r.status !== "optimal") {
      el.innerHTML = `<span class="bad">Can't be made with these settings.</span> <span class="muted">${r.status === "infeasible" ? whyNot() : "The solver gave up; try fewer limits."}</span>`;
      return;
    }
    const raw = Object.entries(r.raw).sort((a, b) => b[1] - a[1]);
    const parts = [];
    if (plan.mode === "max") parts.push(`<span class="kpi gold">${Object.entries(r.out).map(([k, v]) => amountOf(k, v)).join(" + ")} a minute at most</span>`);
    parts.push(`<span class="kpi" title="What the machines in this plan use${r.digPower ? `, ${fmt(r.digPower)} MW of it mining` : ""}"><b>${fmt(r.power)}</b> MW${r.made ? " used" : ""}</span>`, `<span class="kpi"><b>${fmt(r.buildings)}</b> machines</span>`);
    if (r.made) parts.push(`<span class="kpi good" title="What the power plants in this plan make"><b>${fmt(r.made)}</b> MW made</span>`);
    // where the Somersloops went (the Buildings tab and the chart say which machines)
    if (plan.sloops > 0) parts.push(`<span class="kpi sl" title="${r.sloops ? `Somersloops placed in ${r.recipes.filter((q) => q.sloops).map((q) => D.recipes[q.id].n).join(", ")}` : "None of these machines gain from a Somersloop for this goal"}">${AceIcons.sloop()}<b>${r.sloops}</b> of ${plan.sloops} Somersloops</span>`);
    parts.push(...raw.map(([k, v]) => `<span class="chip2 res">${AceIcons.item(k)}${esc(nameOf(k))} <b>${fmt(v)}${unit(k)}</b>/min</span>`));
    const spare = Object.entries(r.spare).filter(([, v]) => v >= 0.005);   // hide rounding dust
    if (spare.length) parts.push(`<span class="sumbreak"></span><span class="chip2 spare" title="Made but not used">Leftover: ${spare.map(([k, v]) => `${esc(nameOf(k))} ${fmt(v)}${unit(k)}`).join(", ")}</span>`);
    // waste (and anything else the AWESOME Sink refuses) can't just be sunk: say so, it has to be stored or used
    const stuck = spare.filter(([k]) => D.items[k] && !D.items[k][1] && !D.items[k][2]);
    if (stuck.length) parts.push(`<span class="chip2 bad" title="The AWESOME Sink won't take these">Can't be sunk, store or use it: ${stuck.map(([k]) => esc(nameOf(k))).join(", ")}</span>`);
    el.innerHTML = parts.join("");
  }

  // the flow chart is a read-only copy of the factory board (same tiles), rebuilt when the plan changes
  let MP = null;
  function drawFlow() {
    if ($("v-flow").hidden || $("bestview").hidden) return;                 // drawn when its tab opens (it needs its real size to fit)
    const empty = $("gempty");
    // tapping a tile on the chart opens its options (other ways to make it, never use, mining limit)
    if (!MP) MP = AceModeler.create($("gboard"), D, { preview: true, toast,
      onPick: (key) => { const g = key && result && result.status === "optimal" ? AceGraph.model(result, D).nodes.find((x) => x.key === key) : null; showPop(g && g.kind !== "have" ? g : null); } });
    if (!result || result.status !== "optimal") { MP.loadPlan({ raw: {}, fed: {}, recipes: [], out: {}, spare: {} }, ""); empty.hidden = false;
      empty.textContent = result && result.status === "empty" ? "Add an item on the left to see its factory." : "No factory for these settings."; drawFlow.lastKey = null; return; }
    empty.hidden = true;
    // always rebuild from the new plan (amounts change even when the recipes don't); only refit when the shape changed
    MP.loadPlan(result, "", drawFlow.lastKey === keyOf());
    drawFlow.lastKey = keyOf();
  }
  // refit only when the plan's shape changes (not when a box is dragged)
  const keyOf = () => result && result.status === "optimal" ? result.recipes.map((r) => r.id).join(",") + "|" + Object.keys(result.raw).join(",") : "";

  // ---------------- the box someone clicked on the flow chart ----------------
  let picked = null;
  function showPop(n) {
    picked = n;
    const pop = $("pop");
    if (!n) { pop.hidden = true; return; }
    pop.hidden = false;
    let h = `<button class="x" data-act="close" aria-label="Close">×</button><h4>${esc(n.title)}${n.alt ? ' <span class="tag alt">ALT</span>' : ""}</h4><div class="muted">${esc(n.sub)}</div>`;
    if (n.kind === "recipe") {
      const rec = D.recipes[n.id];
      h += `<div class="muted">${n.power ? fmt(n.power) + " MW" : "No power"}</div>`;
      // "other ways": rank the recipes for this box's main product, each costed for the amount this plan needs
      const main = rec.p[0][0], need = n.outs[0].rate;
      const list = P.research(main, planOpts({ rate: need, off: new Set(settings.banned.filter((x) => x !== n.id)) }));
      h += `<div class="lbl2">Other ways to make ${esc(nameOf(main))} (${rateTxt(main, need)})</div><div class="alts">`;
      for (const x of list.slice(0, 8)) {
        const p = x.plan, ok = p.status === "optimal", here = x.id === n.id;
        const locked = settings.alts === "mine" && D.recipes[x.id].alt && !settings.mine.includes(x.id);
        h += `<div class="altrow${here ? " here" : ""}"><div><b>${esc(x.recipe.n)}</b>${x.recipe.alt ? ' <span class="tag alt">ALT</span>' : ""}${locked ? ' <span class="tag">not unlocked</span>' : ""}
          <div class="muted">${ok ? `${fmt(p.score)} pts · ${fmt(p.power)} MW · ${fmt(p.buildings)} machines` : "can't be made with your settings"}</div></div>
          ${here ? '<span class="muted">in use</span>' : ok ? `<button class="btn sm" data-act="use" data-id="${esc(x.id)}" data-item="${esc(main)}">Use</button>` : ""}</div>`;
      }
      h += `</div><div class="row btns">`;
      if (plan.force[main]) h += `<button class="btn sm" data-act="unforce" data-item="${esc(main)}">Let the planner pick</button>`;
      h += `<button class="btn sm ghost danger" data-act="ban" data-id="${esc(n.id)}">Never use this recipe</button></div>
        <p class="note">"pts" = raw resources used, with rare ones counting more (iron ore = 1 a piece, uranium about 44).</p>`;
    } else if (n.kind === "res") {
      const it = n.key.slice(2);
      h += `<label class="lbl">Most I can mine a minute <input type="number" min="0" step="any" data-act="limit" data-item="${esc(it)}" value="${plan.limits[it] != null ? plan.limits[it] : ""}" placeholder="whole map"></label>`;
    } else if (n.kind === "out") {
      h += `<p class="note">Change the amount in the list on the left.</p>`;
    } else if (n.kind === "spare") {
      // only fluids with a Packager recipe can be packaged and sunk; the rest (water, nitrogen gas...) need using up
      const it = n.key.slice(2), pack = fluid(it) && Object.values(D.recipes).some((r) => r.b === "Packager" && r.i.some(([x]) => x === it) && r.p.some(([x]) => !fluid(x)));
      const sinkable = !fluid(it) && D.items[it] && D.items[it][2] > 0;
      h += `<p class="note">Made as a byproduct and not used anywhere. ${sinkable ? "Sink it, or feed it into another line." : pack ? "Package it and sink it, or feed it into another line." : "The sink won't take it, so feed it into another line (or store it)."}</p>`;
    }
    pop.innerHTML = h;
  }
  $("pop").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "close") showPop(null);
    else if (act === "use") { plan.force[b.dataset.item] = b.dataset.id; settings.banned = settings.banned.filter((x) => x !== b.dataset.id); saveSettings();
      if (settings.alts === "mine" && D.recipes[b.dataset.id].alt && !settings.mine.includes(b.dataset.id)) { settings.mine.push(b.dataset.id); saveSettings(); toast("Added to your alternates"); }
      solve(); }
    else if (act === "unforce") { delete plan.force[b.dataset.item]; solve(); }
    else if (act === "ban") { settings.banned.push(b.dataset.id); for (const k in plan.force) if (plan.force[k] === b.dataset.id) delete plan.force[k]; saveSettings(); showPop(null); solve(); toast("Won't use that recipe (undo in My recipes)"); }
  });
  $("pop").addEventListener("change", (ev) => {
    const t = ev.target; if (t.dataset.act !== "limit") return;
    if (t.value === "") delete plan.limits[t.dataset.item]; else plan.limits[t.dataset.item] = Math.max(0, +t.value);
    drawLimits(); solve();
  });

  // ---------------- Buildings tab ----------------
  function drawBuild() {
    const v = $("v-build");
    if (!result || result.status !== "optimal") { v.innerHTML = `<div class="empty">No factory for these settings.</div>`; return; }
    const groups = {};
    for (const r of result.recipes) { const b = D.recipes[r.id].b; (groups[b] = groups[b] || []).push(r); }
    const cost = {};
    let h = `<div class="tablewrap"><table class="tbl"><thead><tr><th>Recipe</th><th>Machines</th><th class="n">Power</th><th>In (a minute)</th><th>Out (a minute)</th></tr></thead><tbody>`;
    for (const b of Object.keys(groups).sort()) {
      const list = groups[b], whole = list.reduce((s, r) => s + Math.ceil(r.machines - 1e-6), 0);
      const bd = D.buildings[b] || [b, 0, []];
      for (const [it, n] of bd[2] || []) cost[it] = (cost[it] || 0) + n * whole;
      // power plants make power instead of using it, so their group says what they make
      const makes = list.reduce((s, r) => s + r.machines * (D.recipes[r.id].gen || 0), 0);
      h += `<tr class="grp"><td colspan="5">${AceIcons.building(b)}${esc(bd[0])} <span class="muted">· ${whole} to build · ${makes ? `makes ${fmt(makes)} MW` : fmt(list.reduce((s, r) => s + r.power, 0)) + " MW"}</span></td></tr>`;
      for (const r of list) {
        // a Somersloop row: every machine holds a full set, so it makes twice the output from the same inputs
        const rec = D.recipes[r.id], f = (60 / rec.t) * r.machines, boost = r.sloops ? 2 : 1;
        const io = (l, k) => l.map(([it, n]) => `<span class="iorow">${AceIcons.item(it)}${it === "Power" ? fmt(n * f * k) + " MW" : fmt(n * f * k) + unit(it) + " " + esc(nameOf(it))}</span>`).join("");
        const slTxt = r.sloops ? `<div class="slrow">${AceIcons.sloop()} ${r.sloops} Somersloop${r.sloops > 1 ? "s" : ""} in each (${Math.ceil(r.machines - 1e-6) * r.sloops} in all)</div>` : "";
        h += `<tr${r.sloops ? ' class="slooped"' : ""}><td><span class="iorow">${AceIcons.item(rec.p[0][0])}<span>${esc(rec.n)}${rec.alt ? ' <span class="tag alt">ALT</span>' : ""}</span></span></td><td>${esc(AceGraph.machinesText(r.machines, bd[0]))}<div class="muted">${fmt(r.machines)} at 100%</div>${slTxt}</td>
          <td class="n">${rec.gen ? `<span class="good">+${fmt(r.machines * rec.gen)} MW</span>` : fmt(r.power) + " MW"}${rec.peak ? `<div class="muted" title="This machine's power swings; the grid must cover the peak">up to ${fmt(Math.ceil(r.machines - 1e-6) * rec.peak)} MW</div>` : ""}</td><td>${io(rec.i, 1)}</td><td>${io(rec.p, boost)}</td></tr>`;
      }
    }
    // the miners and extractors that dig up the raw resources (their MW is in the plan's power)
    const dig = Object.entries(result.mining || {});
    if (dig.length) {
      h += `<tr class="grp"><td colspan="5">${AceIcons.building("Miner")}Mining <span class="muted">· ${dig.reduce((s, [, d]) => s + Math.ceil(d.count - 1e-6), 0)} to build · ${fmt(result.digPower)} MW</span></td></tr>`;
      for (const [k, d] of dig) h += `<tr><td><span class="iorow">${AceIcons.item(k)}<span>${esc(nameOf(k))}</span></span></td><td>${esc(AceGraph.machinesText(d.count, d.name))}<div class="muted">${fmt(d.count)} at 100%</div></td>
        <td class="n">${fmt(d.power)} MW</td><td></td><td><span class="iorow">${AceIcons.item(k)}${fmt(result.raw[k])}${unit(k)} ${esc(nameOf(k))}</span></td></tr>`;
    }
    h += `</tbody></table></div>`;
    const shop = Object.entries(cost).sort((a, b) => b[1] - a[1]);
    if (shop.length) h += `<h3 class="h3">To build the machines</h3><div class="chips">${shop.map(([k, v]) => `<span class="chip2">${AceIcons.item(k)}${fmt(v)} ${esc(nameOf(k))}</span>`).join("")}</div>
      <p class="note">Machines only. Belts, pipes, foundations and power poles are on top.</p>`;
    v.innerHTML = h;
  }

  // ---------------- Research tab: every recipe for an item, side by side ----------------
  let rItem = null, worth = null;
  function itemsWithRecipes() { return Object.keys(D.items).filter((k) => P.made[k] || D.resources[k] != null).sort((a, b) => nameOf(a).localeCompare(nameOf(b))); }
  function drawResearchList() {
    const q = $("rq").value.trim().toLowerCase();
    const list = itemsWithRecipes().filter((k) => !q || nameOf(k).toLowerCase().includes(q));
    $("ritems").innerHTML = list.map((k) => `<button class="ritem${k === rItem ? " on" : ""}" data-item="${esc(k)}">${AceIcons.item(k)}${esc(nameOf(k))}<span class="muted">${(P.made[k] || []).length}</span></button>`).join("") || `<div class="muted pad">Nothing found.</div>`;
  }
  function drawResearch() {
    drawResearchList();
    const el = $("rmain");
    let h = `<section class="card wide"><h3>Alternates worth hunting for this plan</h3>
      <p class="note">Tries each alternate you don't have (or don't allow) one at a time and shows how much it would save on this plan. Handy when picking hard drive rewards.</p>`;
    if (settings.alts !== "mine" && !settings.banned.length) h += `<p class="note">You're planning with every alternate, so there's nothing to compare. Switch to <b>Only ones I've unlocked</b> on the left (and tick yours in My recipes).</p>`;
    else h += `<button class="btn sm" id="worthGo">Check now</button> <span id="worthProg" class="muted"></span><div id="worthOut">${worth ? worthHtml(worth) : ""}</div>`;
    h += `</section>`;
    if (!rItem) h += `<div class="empty">Pick an item on the left to compare every recipe that makes it.</div>`;
    else h += researchHtml(rItem);
    el.innerHTML = h;
  }
  function worthHtml(list) {
    if (!list.length) return `<p class="note">None of them would make this plan better.</p>`;
    const key = plan.mode === "max" ? "more output" : plan.goal === "power" ? "less power" : plan.goal === "machines" ? "fewer machines" : "fewer resources";
    return `<div class="worth">${list.slice(0, 12).map((x) => `<div class="wrow"><b>${esc(D.recipes[x.id].n)}</b> <span class="muted">${esc(nameOf(D.recipes[x.id].p[0][0]))}</span>
      <span class="bar"><i style="width:${Math.min(100, x.saving * 100).toFixed(1)}%"></i></span><b>${(x.saving * 100).toFixed(1)}%</b> <span class="muted">${key}</span>
      <button class="btn sm ghost" data-act="have" data-id="${esc(x.id)}">I have it</button></div>`).join("")}</div>`;
  }
  function researchHtml(item) {
    const rate = item === "Power" ? 1000 : 60;          // power is compared for 1,000 MW, everything else for 60 a minute
    const list = P.research(item, planOpts({ rate, force: {}, off: new Set(settings.banned) }));
    const mine = new Set(settings.mine);
    const used = Object.keys(D.recipes).filter((id) => D.recipes[id].i.some(([it]) => it === item));
    let h = `<section class="card wide"><div class="rhead"><h3 class="iorow">${AceIcons.item(item)}${esc(nameOf(item))}</h3><button class="btn sm" data-act="plan" data-item="${esc(item)}" data-rate="${rate}">Plan ${rateTxt(item, rate)} of it</button></div>`;
    if (D.resources[item] != null) h += `<p class="note">A raw resource: mined from nodes${list.length ? ", or converted from other resources" : ""}.</p>`;
    if (!list.length) h += `<p class="note">No machine recipe makes it.</p>`;
    else {
      h += `<p class="note">Each recipe is tried as the only way to make ${rateTxt(item, rate)}, with the best choice for everything under it (every alternate allowed). Green = best at that.</p>
        <div class="tablewrap"><table class="tbl"><thead><tr><th>Recipe</th><th>One machine a minute</th><th class="n">Raw pts</th><th>Raw resources for ${rateTxt(item, rate)}</th><th class="n">Power</th><th class="n">Machines</th><th></th></tr></thead><tbody>`;
      for (const x of list) {
        const r = x.recipe, f = 60 / r.t, p = x.plan, ok = p.status === "optimal";
        const io = r.i.map(([it, n]) => `${fmt(n * f)} ${esc(nameOf(it))}`).join(" + ") + " → " + r.p.map(([it, n]) => `${fmt(n * f)} ${esc(nameOf(it))}`).join(" + ");
        const rawTxt = ok ? Object.entries(p.raw).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${fmt(v)} ${esc(nameOf(k))}`).join(", ") : "";
        const have = !r.alt || mine.has(x.id);
        h += `<tr><td><b class="iorow">${AceIcons.building(r.b)}${esc(r.n)}</b>${r.alt ? ' <span class="tag alt">ALT</span>' : ""}<div class="muted">${esc((D.buildings[r.b] || [r.b])[0])}</div></td><td class="io">${io}</td>
          ${ok ? `<td class="n${x.best.score ? " best" : ""}">${fmt(p.score)}</td><td class="raw">${rawTxt}</td><td class="n${x.best.power ? " best" : ""}">${fmt(p.power)} MW</td><td class="n${x.best.buildings ? " best" : ""}">${p.buildings}</td>`
               : `<td colspan="4" class="muted">Can't be made (needs something with no allowed recipe)</td>`}
          <td>${r.alt ? `<label class="chk sm"><input type="checkbox" data-act="mine" data-id="${esc(x.id)}"${have ? " checked" : ""}> I have it</label>` : ""}</td></tr>`;
      }
      h += `</tbody></table></div>`;
    }
    if (used.length) h += `<h3 class="h3">Used in ${used.length} recipe${used.length > 1 ? "s" : ""}</h3><div class="chips">${used.map((id) => `<button class="chip2 link" data-act="goitem" data-item="${esc(D.recipes[id].p[0][0])}">${esc(D.recipes[id].n)}${D.recipes[id].alt ? " (alt)" : ""}</button>`).join("")}</div>`;
    return h + `</section>`;
  }
  $("rq").addEventListener("input", drawResearchList);
  $("ritems").addEventListener("click", (ev) => { const b = ev.target.closest("[data-item]"); if (!b) return; rItem = b.dataset.item; drawResearch(); });
  $("rmain").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act], #worthGo"); if (!b) return;
    if (b.id === "worthGo") {
      b.disabled = true;
      P.alternatesWorth(planOpts(), (list) => { worth = list; b.disabled = false; $("worthProg").textContent = ""; $("worthOut").innerHTML = worthHtml(list); },
        (i, n) => { const pr = $("worthProg"); if (pr) pr.textContent = `${i} of ${n}…`; });
      return;
    }
    const act = b.dataset.act;
    if (act === "plan") { plan.targets = [{ item: b.dataset.item, rate: +b.dataset.rate || 60 }]; plan.force = {}; plan.pos = {}; plan.mode = "rate"; drawSide(); switchTab("flow"); solve(); }
    else if (act === "goitem") { rItem = b.dataset.item; $("rq").value = ""; drawResearch(); $("rmain").scrollTop = 0; }
    else if (act === "have") { if (!settings.mine.includes(b.dataset.id)) settings.mine.push(b.dataset.id); saveSettings(); worth = worth && worth.filter((x) => x.id !== b.dataset.id); solve(); }
  });
  $("rmain").addEventListener("change", (ev) => {
    const t = ev.target; if (t.dataset.act !== "mine") return;
    setMine(t.dataset.id, t.checked); solve();
  });

  // ---------------- My recipes tab: which alternates I have, and recipes never to use ----------------
  let recQ = "";
  function drawRecipes() {
    const v = $("v-recipes");
    const mine = new Set(settings.mine), banned = new Set(settings.banned);
    const alts = Object.keys(D.recipes).filter((id) => D.recipes[id].alt);
    const groups = {};
    for (const id in D.recipes) { const it = D.recipes[id].p[0][0]; (groups[it] = groups[it] || []).push(id); }
    const q = recQ.toLowerCase();
    let h = `<div class="rtop"><input id="recq" class="q" type="search" placeholder="Search recipes or items" value="${esc(recQ)}" aria-label="Search recipes">
      <span class="muted">${mine.size} of ${alts.length} alternates ticked</span>
      <button class="btn sm gold" data-act="readsave" title="Ticks exactly the alternates your save has unlocked. The file is read on this computer and never uploaded.">Read my save file</button>
      <button class="btn sm" data-act="allmine">Tick all</button><button class="btn sm ghost" data-act="nomine">Untick all</button>
      ${banned.size ? `<button class="btn sm ghost" data-act="unban">Allow every recipe again (${banned.size})</button>` : ""}</div>
      ${saveNote ? `<p class="note good">${saveNote}${undoMine ? ` <button class="linkbtn" data-act="undomine">Put my old ticks back</button>` : ""}</p>` : ""}
      <p class="note">Tick the alternates you've unlocked (or <b>Read my save file</b> to tick them for you), then pick <b>Only ones I've unlocked</b> on the left. Saves are in <code>%LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames</code>. "Never" keeps a recipe out of every plan (handy for converter or nuclear recipes you don't want).</p><div class="rgroups">`;
    for (const it of Object.keys(groups).sort((a, b) => nameOf(a).localeCompare(nameOf(b)))) {
      const ids = groups[it].filter((id) => !q || D.recipes[id].n.toLowerCase().includes(q) || nameOf(it).toLowerCase().includes(q));
      if (!ids.length) continue;
      h += `<div class="rg"><div class="rgt iorow">${AceIcons.item(it)}${esc(nameOf(it))}</div>${ids.map((id) => {
        const r = D.recipes[id];
        return `<div class="rr${banned.has(id) ? " banned" : ""}"><span>${esc(r.n)}${r.alt ? ' <span class="tag alt">ALT</span>' : ""} <span class="muted">${esc((D.buildings[r.b] || [r.b])[0])}</span></span>
          ${r.alt ? `<label class="chk sm"><input type="checkbox" data-act="mine" data-id="${esc(id)}"${mine.has(id) ? " checked" : ""}> Have</label>` : "<span></span>"}
          <label class="chk sm"><input type="checkbox" data-act="ban" data-id="${esc(id)}"${banned.has(id) ? " checked" : ""}> Never</label></div>`;
      }).join("")}</div>`;
    }
    v.innerHTML = h + `</div>`;
    const qi = $("recq");
    qi.addEventListener("input", () => { recQ = qi.value; const pos = qi.selectionStart; drawRecipes(); const n = $("recq"); n.focus(); n.setSelectionRange(pos, pos); });
  }
  $("v-recipes").addEventListener("change", (ev) => {
    const t = ev.target, id = t.dataset.id;
    if (t.dataset.act === "mine") setMine(id, t.checked);
    else if (t.dataset.act === "ban") { settings.banned = settings.banned.filter((x) => x !== id); if (t.checked) settings.banned.push(id); saveSettings(); }
    else return;
    worth = null; solve();
  });
  $("v-recipes").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-act]"); if (!b) return;
    if (b.dataset.act === "allmine") settings.mine = Object.keys(D.recipes).filter((id) => D.recipes[id].alt);
    else if (b.dataset.act === "nomine") settings.mine = [];
    else if (b.dataset.act === "unban") settings.banned = [];
    else if (b.dataset.act === "readsave") { saveFile.click(); return; }
    else if (b.dataset.act === "undomine") { settings.mine = undoMine; undoMine = null; saveNote = "Your old ticks are back."; }
    saveSettings(); worth = null; solve();
  });

  // ---------------- read the unlocked alternates out of a save file (savealts.js; nothing is uploaded) ----------------
  let saveNote = "", undoMine = null;
  const saveFile = Object.assign(document.createElement("input"), { type: "file", accept: ".sav", hidden: true });
  document.body.appendChild(saveFile);
  saveFile.onchange = async () => {
    const f = saveFile.files[0]; saveFile.value = ""; if (!f) return;
    toast("Reading " + f.name + "…");
    try {
      const res = await AceSaveAlts.read(f, D, (done, total) => toast(`Reading ${f.name}… ${Math.round(done / total * 100)}%`));
      undoMine = settings.mine.slice();
      settings.mine = res.ids; settings.alts = "mine";   // plan with exactly what the save has
      saveNote = `${f.name}: ${res.ids.length} of ${Object.values(D.recipes).filter((r) => r.alt).length} alternates unlocked. They're ticked below, and plans now use only those.`;
      saveSettings(); worth = null; drawSide(); solve();
      toast(`Ticked the ${res.ids.length} alternates your save has unlocked`);
    } catch (e) { toast(e.message || "Couldn't read that save file"); }
  };
  // the side panel's "Only ones I've unlocked" also offers the save file
  $("readSave").onclick = () => saveFile.click();
  function setMine(id, on) { settings.mine = settings.mine.filter((x) => x !== id); if (on) settings.mine.push(id); saveSettings(); }
  function saveSettings() { put("ace-recipe-settings", settings); }

  // ---------------- left side ----------------
  // one wanted item (or free input): icon + name button that opens the item picker, amount, remove
  function itemRow(list, i, kind) {
    const t = list[i];
    return `<div class="irow" data-kind="${kind}" data-i="${i}">
      <button class="ipick" data-pick title="${esc(nameOf(t.item))} (click to change)">${AceIcons.item(t.item)}<span>${esc(nameOf(t.item))}</span><i>▾</i></button>
      <input class="irate" type="number" min="0" step="any" value="${t.rate}" aria-label="Per minute"><span class="per">${plan.mode === "max" && kind === "t" ? "share" : perMin(t.item)}</span>
      <button class="x" data-del aria-label="Remove">×</button>
      ${kind === "t" ? `<button class="waysbtn${t.open ? " on" : ""}" data-ways>${plan.force[t.item] ? "Using " + esc(D.recipes[plan.force[t.item]].n) : "Ways to make it"} <i>${t.open ? "▴" : "▾"}</i></button>
      ${t.open ? waysHtml(t) : ""}` : ""}</div>`;
  }
  // "Ways to make it": every recipe for the item side by side, costed against the cheapest (1.00x), so the person can
  // pin one; plus the raw resources the item would use, each one switchable off (a limit of 0)
  function waysHtml(t) {
    const force = Object.assign({}, plan.force); delete force[t.item];
    const goal = plan.goal, key = goal === "power" ? "power" : goal === "machines" ? "buildings" : "score";
    const what = goal === "power" ? "power" : goal === "machines" ? "machines" : "raw resources";
    const o = planOpts({ rate: t.rate || 60, force, targets: [{ item: t.item, rate: t.rate || 60 }] });
    const list = P.research(t.item, o);
    const ok = list.filter((x) => x.plan.status === "optimal");
    const best = ok.length ? Math.min(...ok.map((x) => x.plan[key])) : 0;
    // resources switched off, and (for recipes that can't run) which of them they would need
    const lim = limitsFor(), offRes = Object.keys(lim).filter((k) => lim[k] === 0);
    let why = {};
    if (offRes.length && list.length > ok.length) {
      const free = Object.assign({}, lim); offRes.forEach((k) => delete free[k]);
      for (const x of P.research(t.item, Object.assign({}, o, { limits: free }))) if (x.plan.status === "optimal") why[x.id] = offRes.filter((k) => x.plan.raw[k] > 1e-6);
    }
    const resLine = (raw) => Object.entries(raw).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `<span class="wr">${AceIcons.item(k)}${fmt(v)}${unit(k)} ${esc(nameOf(k))}</span>`).join("");
    let h = `<div class="ways">`;
    if (!list.length) return h + `<p class="note">${esc(nameOf(t.item))} is a raw resource, so there's nothing to choose.</p></div>`;
    h += `<div class="wh">Pick a recipe <span class="muted">for ${rateTxt(t.item, t.rate || 60)}, compared on ${what}</span></div>
      <button class="way${!plan.force[t.item] ? " on" : ""}" data-pin=""><span class="rad"></span><span class="wn"><b>Best mix</b><span class="wbadge auto">automatic</span>
        <small>The planner picks, and may mix several recipes</small></span></button>`;
    for (const x of list) {
      const r = x.recipe, okp = x.plan.status === "optimal";
      const extra = okp && best > 0 ? x.plan[key] / best - 1 : 0;
      const bestWord = goal === "power" ? "least power" : goal === "machines" ? "fewest machines" : "cheapest";
      const badge = !okp ? `<span class="wbadge no">can't use</span>` : extra < 1e-9 ? `<span class="wbadge best">${bestWord}</span>`
        : extra < 0.005 ? `<span class="wbadge best soft" title="Within half a percent of the best">about the same</span>`
        : `<span class="wbadge more">+${Math.round(extra * 100)}% ${goal === "power" ? "power" : goal === "machines" ? "machines" : "resources"}</span>`;
      let sub;
      if (okp) sub = `<small>${fmt(x.plan.power)} MW · ${fmt(x.plan.buildings)} machines</small><span class="wraw">${resLine(x.plan.raw)}</span>`;
      else if (x.locked) sub = `<small>An alternate you haven't unlocked (or turned off in My recipes)</small>`;
      else if (why[x.id] && why[x.id].length) sub = `<small class="whyoff">Needs ${why[x.id].map((k) => esc(nameOf(k))).join(" and ")}, which you turned off below</small>`;
      else sub = `<small>Can't be made with your current settings</small>`;
      h += `<button class="way${plan.force[t.item] === x.id ? " on" : ""}${okp ? "" : " no"}" data-pin="${esc(x.id)}"${okp ? "" : " disabled"}><span class="rad"></span>
        <span class="wn">${AceIcons.building(r.b)}<b>${esc(r.n)}</b>${r.alt ? ' <span class="tag alt">ALT</span>' : ""}${badge}${sub}</span></button>`;
    }
    // every raw resource these recipes could use, plus ones already off: click to turn on/off
    const res = new Set(offRes);
    for (const x of ok) for (const k in x.plan.raw) res.add(k);
    for (const id in why) why[id].forEach((k) => res.add(k));
    if (res.size) h += `<div class="wh">Resources <span class="muted">click one to stop using it</span></div><div class="wress">${[...res].sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((k) => {
      const off = lim[k] === 0;
      return `<button class="wres${off ? " off" : ""}" data-res-off="${esc(k)}" title="${off ? "Turned off: click to use it again" : "Click to plan without " + esc(nameOf(k))}">${AceIcons.item(k)}${esc(nameOf(k))}<em>${off ? "OFF" : "✓"}</em></button>`; }).join("")}</div>`;
    return h + `</div>`;
  }
  function drawSide() {
    $("pname").value = plan.name;
    $("targets").innerHTML = plan.targets.map((_, i) => itemRow(plan.targets, i, "t")).join("") || `<p class="note">Nothing yet. Add what you want the factory to make.</p>`;
    $("haves").innerHTML = plan.have.map((_, i) => itemRow(plan.have, i, "h")).join("") || `<p class="note">Ingots or parts another line already makes. The plan uses these first.</p>`;
    document.querySelectorAll("#mode button").forEach((b) => b.classList.toggle("on", b.dataset.v === plan.mode));
    document.querySelectorAll("#altmode button").forEach((b) => b.classList.toggle("on", b.dataset.v === settings.alts));
    $("modeNote").textContent = plan.mode === "max" ? "Makes as much as your resource limits allow. The numbers are the mix (2 and 1 = twice as many of the first)." : "";
    const g = $("goal");
    if (!g.options.length) g.innerHTML = Object.keys(D.resources).sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((k) => `<option value="res:${esc(k)}">Use the least ${esc(nameOf(k))}</option>`).join("");
    const isRes = plan.goal.startsWith("res:");
    document.querySelectorAll("#goals button").forEach((b) => b.classList.toggle("on", isRes ? b.dataset.g === "res" : b.dataset.g === plan.goal));
    g.hidden = !isRes; if (isRes) g.value = plan.goal;
    $("swaps").checked = !!settings.swaps;
    $("sloops").value = plan.sloops > 0 ? plan.sloops : "";
    $("water").checked = !!plan.water;
    $("selfPower").checked = !!plan.selfPower;
    // which fuel to burn: every power plant recipe, or let the planner pick (same as pinning a recipe for "Power")
    const pf = $("powerFrom"), gens = Object.keys(D.recipes).filter((id) => D.recipes[id].gen);
    pf.innerHTML = `<option value="">Power from: best mix</option>` + gens.map((id) => `<option value="${esc(id)}">Power from: ${esc(D.recipes[id].n.replace(/ Power$/, ""))} (${esc(D.buildings[D.recipes[id].b][0])})</option>`).join("");
    pf.value = plan.force.Power || ""; pf.hidden = !plan.selfPower;
    drawLimits();
    drawSaved();
  }
  function drawLimits() {
    $("limits").innerHTML = Object.keys(D.resources).filter((k) => k !== "Water").sort((a, b) => nameOf(a).localeCompare(nameOf(b))).map((k) =>
      `<label class="lrow">${AceIcons.item(k)}<span>${esc(nameOf(k))}</span><input type="number" min="0" step="any" data-res="${esc(k)}" value="${plan.limits[k] != null ? plan.limits[k] : ""}" placeholder="${settings.blankZero && typedLimits() ? "0" : fmt(D.resources[k])}"></label>`).join("");
    $("limNote").textContent = settings.blankZero
      ? (typedLimits() ? "Type how much of each you can mine a minute. Blank = none of it." : "Type how much of each you can mine a minute. Blank = none of it (until you type one, the whole map is used).")
      : "The most you can mine a minute. Blank = the whole map.";
    $("blankZero").checked = !!settings.blankZero;
    $("mineMk").value = settings.mineMk; $("minePur").value = settings.minePur; $("minePur").hidden = settings.mineMk === "off";
  }
  // the item picker: search + icon list, opened from a row's item button
  let pickFor = null;
  function openPicker(btn) {
    const { t, row } = readRow(btn); pickFor = t;
    const forTarget = row.dataset.kind === "t";
    const keys = (forTarget ? itemsWithRecipes() : Object.keys(D.items)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
    const pop = $("ipop");
    pop.innerHTML = `<input class="ipq" placeholder="Search items" aria-label="Search items"><div class="ipl"></div>`;
    const q = pop.querySelector(".ipq"), list = pop.querySelector(".ipl");
    // exact name first, then names starting with what was typed, then the rest (alphabetical inside each)
    const rank = (k, s) => { const n = nameOf(k).toLowerCase(); return n === s ? 0 : n.startsWith(s) ? 1 : 2; };
    const show = () => { const s = q.value.trim().toLowerCase();
      list.innerHTML = keys.filter((k) => !s || nameOf(k).toLowerCase().includes(s)).sort((a, b) => (s ? rank(a, s) - rank(b, s) : 0)).slice(0, 150)
        .map((k) => `<button data-k="${esc(k)}"${k === t.item ? ' class="on"' : ""}>${AceIcons.item(k)}<span>${esc(nameOf(k))}</span></button>`).join("") || '<p class="note">No item matches.</p>'; };
    show(); q.oninput = show;
    q.onkeydown = (ev) => { if (ev.key === "Enter") { const f = list.querySelector("button"); if (f) f.click(); } if (ev.key === "Escape") closePicker(); };
    const side = $("side").getBoundingClientRect(), r = btn.getBoundingClientRect();
    pop.hidden = false;
    pop.style.top = Math.min(r.bottom - side.top + $("side").scrollTop + 4, $("side").scrollHeight - pop.offsetHeight - 8) + "px";
    setTimeout(() => q.focus(), 0);
  }
  function closePicker() { $("ipop").hidden = true; pickFor = null; }
  $("ipop").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-k]"); if (!b || !pickFor) return;
    pickFor.item = b.dataset.k; plan.pos = {}; if ("open" in pickFor || plan.targets.includes(pickFor)) pickFor.open = true;
    closePicker(); drawSide(); solve();
  });
  document.addEventListener("pointerdown", (ev) => { if (!$("ipop").hidden && !ev.target.closest("#ipop, [data-pick]")) closePicker(); });
  function drawSaved() {
    const plans = get("ace-recipe-plans", []);
    $("saved").innerHTML = `<option value="">Saved (${plans.length})</option>` + plans.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join("");
  }
  function readRow(input) {
    const row = input.closest(".irow"), list = row.dataset.kind === "t" ? plan.targets : plan.have, t = list[+row.dataset.i];
    return { row, list, t };
  }
  ["targets", "haves"].forEach((id) => {
    $(id).addEventListener("change", (ev) => {
      const { t } = readRow(ev.target);
      if (!ev.target.classList.contains("irate")) return;
      t.rate = Math.max(0, +ev.target.value || 0);
      if (t.open) drawSide();
      solve();
    });
    $(id).addEventListener("click", (ev) => {
      const pick = ev.target.closest("[data-pick]"); if (pick) { openPicker(pick); return; }
      const ways = ev.target.closest("[data-ways]"); if (ways) { const { t } = readRow(ways); t.open = !t.open; drawSide(); return; }
      const pin = ev.target.closest("[data-pin]"); if (pin) { const { t } = readRow(pin);
        if (pin.dataset.pin) plan.force[t.item] = pin.dataset.pin; else delete plan.force[t.item]; worth = null; drawSide(); solve(); return; }
      const ro = ev.target.closest("[data-res-off]"); if (ro) { const k = ro.dataset.resOff;
        if (limitsFor()[k] === 0) { delete plan.limits[k]; if (limitsFor()[k] === 0) plan.limits[k] = D.resources[k]; }   // blank = none: turning on gives it the whole map
        else plan.limits[k] = 0;
        worth = null; drawSide(); solve(); return; }
      if (!ev.target.closest("[data-del]")) return;
      const { row, list } = readRow(ev.target);
      list.splice(+row.dataset.i, 1); drawSide(); solve();
    });
  });
  $("addTarget").onclick = () => { plan.targets.push({ item: "IronPlate", rate: 60 }); drawSide(); solve(); const all = document.querySelectorAll("#targets [data-pick]"); openPicker(all[all.length - 1]); };
  $("addHave").onclick = () => { plan.have.push({ item: "IronIngot", rate: 60 }); drawSide(); solve(); const all = document.querySelectorAll("#haves [data-pick]"); openPicker(all[all.length - 1]); };
  $("mode").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; plan.mode = b.dataset.v; drawSide(); solve(); };
  $("altmode").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return; settings.alts = b.dataset.v; saveSettings(); drawSide(); worth = null; solve();
    if (settings.alts === "mine" && !settings.mine.length) toast("Tick the alternates you have in My recipes"); };
  $("goal").onchange = () => { plan.goal = $("goal").value; worth = null; solve(); };
  $("goals").onclick = (ev) => { const b = ev.target.closest("button"); if (!b) return;
    plan.goal = b.dataset.g === "res" ? (plan.goal.startsWith("res:") ? plan.goal : "res:OreIron") : b.dataset.g; worth = null; drawSide(); solve(); };
  $("swaps").onchange = () => { settings.swaps = $("swaps").checked; saveSettings(); worth = null; solve(); };
  $("sloops").onchange = () => { plan.sloops = Math.max(0, Math.min(999, Math.floor(+$("sloops").value || 0))); worth = null; solve(); };
  // which miners and nodes the plan's mining power assumes (a setting for every plan, like the alternates)
  $("mineMk").onchange = $("minePur").onchange = () => { settings.mineMk = $("mineMk").value; settings.minePur = $("minePur").value;
    $("minePur").hidden = settings.mineMk === "off"; saveSettings(); worth = null; solve(); };
  $("blankZero").onchange = () => { settings.blankZero = $("blankZero").checked; saveSettings(); drawLimits(); worth = null; solve(); };
  $("selfPower").onchange = () => { plan.selfPower = $("selfPower").checked; $("powerFrom").hidden = !plan.selfPower; worth = null; solve(); };
  $("powerFrom").onchange = () => { if ($("powerFrom").value) plan.force.Power = $("powerFrom").value; else delete plan.force.Power; worth = null; solve(); };
  $("water").onchange = () => { plan.water = $("water").checked; solve(); };
  $("limits").addEventListener("change", (ev) => { const k = ev.target.dataset.res; if (!k) return; if (ev.target.value === "") delete plan.limits[k]; else plan.limits[k] = Math.max(0, +ev.target.value);
    const any = typedLimits(); if (any !== drawLimits.any) { drawLimits.any = any; const f = document.activeElement && document.activeElement.dataset.res; drawLimits(); if (f) { const el = document.querySelector(`#limits [data-res="${f}"]`); if (el) el.focus(); } }
    soon(); });
  $("pname").oninput = () => { plan.name = $("pname").value || "Plan"; put("ace-recipe-current", plan); };

  // saved plans: kept in this browser by name; "Copy link" puts the plan in the address for sharing
  // is the plan on screen kept somewhere (saved under its name, unchanged)? then "New" can't lose anything
  const isSaved = () => { const sv = get("ace-recipe-plans", []).find((p) => p.name === plan.name); return !!sv && JSON.stringify(sv) === JSON.stringify(plan); };
  $("pnew").onclick = () => {
    if (plan.targets.length && !isSaved() && !confirm(`Start a new plan? "${plan.name}" isn't saved, so its changes will be lost.`)) return;
    plan = blank(); plan.targets = []; drawSide(); solve();
  };
  $("psave").onclick = () => {
    const plans = get("ace-recipe-plans", []), i = plans.findIndex((p) => p.name === plan.name);
    if (i >= 0 && JSON.stringify(plans[i]) !== JSON.stringify(plan) && !confirm(`Replace the saved plan "${plan.name}" with this one?`)) return;
    if (i >= 0) plans[i] = plan; else plans.push(plan);
    if (put("ace-recipe-plans", JSON.parse(JSON.stringify(plans)))) { drawSaved(); toast(`Saved "${plan.name}"`); }
    else toast("Couldn't save: this browser's storage is full or turned off");
  };
  $("pdel").onclick = () => {
    const plans = get("ace-recipe-plans", []), i = plans.findIndex((p) => p.name === plan.name);
    if (i < 0) { toast("This plan isn't saved"); return; }
    if (!confirm(`Delete the saved plan "${plan.name}"? This can't be undone.`)) return;
    plans.splice(i, 1); put("ace-recipe-plans", plans); drawSaved(); toast(`Deleted "${plan.name}"`);
  };
  $("saved").onchange = () => {
    const plans = get("ace-recipe-plans", []), p = plans[+$("saved").value];
    if (p) { plan = clean(Object.assign(blank(), JSON.parse(JSON.stringify(p)))); drawSide(); solve(); }
  };
  $("pshare").onclick = () => {
    const s = btoa(unescape(encodeURIComponent(JSON.stringify(plan)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const url = location.href.split("#")[0] + "#plan=" + s;
    history.replaceState(null, "", url);
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast("Link copied"), () => toast("Link is in the address bar"));
  };
  // whatever was stored or pasted, make it a plan the page can draw (bad bits are dropped, not crashed on)
  function clean(p) {
    const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 ? v : null);
    const rows = (a) => (Array.isArray(a) ? a.filter((t) => t && typeof t.item === "string" && D.items[t.item] && num(t.rate) != null).map((t) => ({ item: t.item, rate: t.rate })) : []);
    const obj = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
    p.name = typeof p.name === "string" ? p.name.slice(0, 60) : "New plan";
    p.targets = rows(p.targets); p.have = rows(p.have);
    p.limits = Object.fromEntries(Object.entries(obj(p.limits)).filter(([k, v]) => D.resources[k] != null && num(v) != null));
    p.force = Object.fromEntries(Object.entries(obj(p.force)).filter(([k, v]) => D.items[k] && D.recipes[v]));
    p.pos = obj(p.pos);
    if (!["rate", "max"].includes(p.mode)) p.mode = "rate";
    if (typeof p.goal !== "string") p.goal = "resources";
    p.sloops = num(p.sloops) != null ? Math.min(999, Math.floor(p.sloops)) : 0;
    return p;
  }
  function fromHash() {
    const m = location.hash.match(/plan=([A-Za-z0-9_-]+)/);
    if (!m) return null;
    try { return JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, "+").replace(/_/g, "/"))))); } catch (e) { return null; }
  }

  // "Use my factory's spare": what the machines on our server make beyond what they use, right now
  $("fromLive").onclick = async () => {
    const b = $("fromLive"); b.disabled = true;
    try {
      const r = await fetch(LIVE_API, { cache: "no-store" }).then((x) => x.json());
      const net = {};
      const add = (name, v) => { const k = byName[String(name || "").toLowerCase()]; if (k) net[k] = (net[k] || 0) + v; };
      for (const m of (r.factory && r.factory.buildings) || []) {
        if (m.producing === false) continue;
        (m.outputs || []).forEach((o) => add(o.item, +o.perMin || 0));
        (m.inputs || []).forEach((o) => add(o.item, -(+o.perMin || 0)));
      }
      for (const e of (r.extractors && r.extractors.extractors) || []) if (e.producing !== false) add(e.resource, +e.perMin || 0);
      const spare = Object.entries(net).filter(([, v]) => v > 0.5).sort((a, b) => b[1] - a[1]);
      if (!spare.length) { toast("Nothing spare on the server right now"); return; }
      plan.have = spare.map(([item, v]) => ({ item, rate: Math.round(v * 100) / 100 }));
      drawSide(); solve(); toast(`Added ${spare.length} spare item${spare.length > 1 ? "s" : ""} from the server`);
    } catch (e) { toast("Couldn't reach the server"); }
    finally { b.disabled = false; }
  };

  // ---------------- tabs ----------------
  function switchTab(t) {
    document.querySelectorAll("#tabs button[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
    ["flow", "build", "research", "recipes"].forEach((k) => ($("v-" + k).hidden = k !== t));
    if (t === "flow") { drawFlow(); } else if (t === "build") drawBuild(); else if (t === "research") drawResearch(); else drawRecipes();
  }
  $("tabs").onclick = (ev) => { const b = ev.target.closest("button[data-tab]"); if (b) switchTab(b.dataset.tab); };
  $("gfit").onclick = () => G.fit();   // the whole chart, however small
  $("gtidy").onclick = () => { plan.pos = {}; G.tidy(); put("ace-recipe-current", plan); };
  $("gin").onclick = () => G.zoomBy(1.25);
  $("gout").onclick = () => G.zoomBy(0.8);
  window.addEventListener("resize", () => { if (MP && !$("v-flow").hidden) MP.fit(); });

  // on map.aceclan.lol the links stay on the server's own pages (/ and /blueprints)
  if (ON_MAP) {
    document.querySelectorAll("[data-map]").forEach((a) => (a.href = "/"));
    document.querySelectorAll("[data-bp]").forEach((a) => (a.href = "/blueprints"));
  }

  // ---------------- page modes: the board (default) or best recipes ----------------
  let M = null;
  function setMode(m) {
    document.querySelectorAll("#modes button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
    $("boardview").hidden = m !== "board"; $("bestview").hidden = m !== "best";
    try { localStorage.setItem("ace-recipe-mode", m); } catch (e) {}
    if (m === "best") { if (plan) solve(); } else if (M) M.redraw();   // plan is null until data.json has loaded
    window.scrollTo(0, 0);   // on phones the page scrolls; the new mode starts at its top (the board, not the summary)
  }
  $("modes").onclick = (ev) => { const b = ev.target.closest("button"); if (b) setMode(b.dataset.mode); };
  $("toBoard").onclick = () => {
    if (!result || result.status !== "optimal") { toast("Nothing to put on the board yet"); return; }
    const name = M.loadPlan(result, plan.name && plan.name !== "New plan" ? plan.name : plan.targets.map((t) => nameOf(t.item)).join(" + "));
    setMode("board"); M.fit(); toast(`Opened as board "${name}"`);
  };

  // ---------------- start ----------------
  fetch(BASE + "data.json").then((r) => r.json()).then(async (data) => {
    D = data;
    await AceIcons.init(BASE, D);     // real icons on the owner's PC copy (else the wiki's, else our own drawings)
    P = AcePlan.create(D);
    for (const k in D.items) byName[D.items[k][0].toLowerCase()] = k;
    $("itemlist").innerHTML = itemsWithRecipes().map((k) => `<option value="${esc(nameOf(k))}">`).join("");
    M = AceModeler.create($("board"), D, { summary: $("summary"), toast });
    G = AceGraph.create($("graph"), {
      onPick: (n) => showPop(n && n.kind !== "have" ? n : null),
      onMoved: (pos) => { plan.pos = pos; put("ace-recipe-current", plan); },
    });
    const shared = fromHash();
    plan = clean(Object.assign(blank(), shared || get("ace-recipe-current", null) || {}));
    // a shared plan becomes this browser's current plan; drop it from the address so a reload keeps your edits
    if (shared) { put("ace-recipe-current", plan); history.replaceState(null, "", location.pathname + location.search + (location.hash.match(/tab=\w+/) ? "#" + location.hash.match(/tab=\w+/)[0] : "")); }
    drawSide();
    const tab = (location.hash.match(/tab=(\w+)/) || [])[1];
    if (tab && $("v-" + tab)) switchTab(tab);
    let mode = "board"; try { mode = localStorage.getItem("ace-recipe-mode") || "board"; } catch (e) {}
    if (shared || tab) mode = "best";
    setMode(mode);
  }).catch((e) => { console.error(e); $("sum").innerHTML = `<span class="bad">Couldn't load the recipe list.</span>`; });
})();
