// The live 3D factory view on map.aceclan.lol: walk around the factory in first person.
// WASD walk, Shift sprint, C slide, Space jump, hold Space in the air for the jetpack (infinite fuel),
// V free fly, click or E for what you're looking at, M back to the map.
import * as THREE from "../../shared/vendor/three-ace.min.js";
import { createFactoryView, worldFromSnapshot } from "./factory3d.js";

// jetpack fuels: how fast each one climbs, from the Satisfactory wiki's Jetpack page (vertical speed, m/s)
export const FUELS = [
  { id: "biofuel", name: "Solid Biofuel", climb: 5 },
  { id: "fuel", name: "Packaged Fuel", climb: 4.4 },
  { id: "liquidbio", name: "Packaged Liquid Biofuel", climb: 4.5 },
  { id: "turbo", name: "Packaged Turbofuel", climb: 14 },
  { id: "rocket", name: "Packaged Rocket Fuel", climb: 30 },
  { id: "ionized", name: "Packaged Ionized Fuel", climb: 22.9 },
];
// on-foot speeds from the same wiki page (m/s)
const WALK = 5, RUN = 9, SLIDE = 13.5, GRAVITY = 19.6, JUMP = 5.6, EYE = 1.7, RADIUS = 0.4, STEP = 0.6;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const nice = (c = "") => c.replace(/^Build_|_C$/g, "").replace(/_/g, " ").replace(/Mk ?(\d)/g, " Mk.$1").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " ").trim();
const num = (n, d = 1) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));

export function open3d({ host, assets, api, getLive, start, onClose, sample }) {
  host.innerHTML = `
    <div class="v3-stage" id="v3stage"></div>
    <div class="v3-cross" aria-hidden="true"></div>
    <div class="v3-top glass">
      <button class="v3-btn" id="v3map" title="Back to the map (M)">‹ Map</button>
      <label class="v3-sel">Jetpack fuel <select id="v3fuel">${FUELS.map((f) => `<option value="${f.id}">${esc(f.name)} · ${f.climb} m/s up</option>`).join("")}</select></label>
      <label class="v3-sel">Graphics <select id="v3gfx"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      <button class="v3-btn" id="v3bp" title="Try a blueprint here">Try a blueprint</button>
      <input type="file" id="v3file" accept=".json,application/json" hidden>
    </div>
    <div class="v3-note glass" id="v3note" hidden></div>
    <div class="v3-hud glass" id="v3hud"></div>
    <div class="v3-card glass" id="v3card" hidden></div>
    <div class="v3-help glass" id="v3help">
      <b>Click to look around</b>
      <span>WASD walk · Shift sprint · C slide · Space jump · hold Space in the air to fly · V free fly · E or click: what's that? · Esc lets go of the mouse · M map</span>
    </div>
    <div class="v3-touch" id="v3touch"><div class="v3-stick" id="v3stick"><i></i></div><button id="v3jump">Jump</button><button id="v3fly">Fly</button></div>`;
  const $ = (id) => host.querySelector("#" + id);
  const view = createFactoryView($("v3stage"), { assets });
  const cam = view.camera;
  const gfx0 = localStorage.getItem("ace-satisfactory-gfx") || (matchMedia("(pointer: coarse)").matches ? "low" : "medium");
  $("v3gfx").value = gfx0; view.setGfx(gfx0);
  $("v3gfx").onchange = (e) => { localStorage.setItem("ace-satisfactory-gfx", e.target.value); view.setGfx(e.target.value); };
  let fuel = FUELS.find((f) => f.id === localStorage.getItem("ace-satisfactory-fuel")) || FUELS[1];
  $("v3fuel").value = fuel.id;
  $("v3fuel").onchange = (e) => { fuel = FUELS.find((f) => f.id === e.target.value) || fuel; localStorage.setItem("ace-satisfactory-fuel", fuel.id); e.target.blur(); };

  // ---------------- data ----------------
  let worldV = null, closed = false;
  const worldUrl = api ? api.replace(/\/?$/, "/world") : null;
  async function loadWorld() {
    let w = null;
    if (sample) w = sample.world;
    else if (worldUrl) { try { const r = await fetch(worldUrl, { cache: "no-store" }); if (r.ok) { const j = await r.json(); if (j && (j.buildings || j.belts || j.colors)) w = j; } } catch (e) {} }
    if (!w) { const d = getLive(); if (d) w = worldFromSnapshot(d); }
    if (!w || closed) return;
    const v = (w.v ?? JSON.stringify([w.buildings?.length, w.belts?.length])) + (w.terrain ? ":t" : "");   // terrain can arrive later than the first build counter
    if (v === worldV) return;
    const first = worldV == null; worldV = v;
    view.setWorld(w); if (getLive()) view.setLive(getLive());
    const empty = !(w.buildings || []).length && !(w.belts || []).length && !(w.lifts || []).length && !(w.pipes || []).length && !(w.rails || []).length;
    $("v3note").hidden = !w.approx && !empty;
    $("v3note").textContent = empty ? "Nothing is built in the server's world yet. The view fills in by itself within a minute of the first build." : "Rough view: the server's mod doesn't send shapes, heights or turns yet (that comes with ACE Stats 1.3), so machines are placed by position only.";
    if (first) placeStart();
  }
  const onLive = (e) => { if (!closed && worldV != null) view.setLive(e.detail); };
  document.addEventListener("acesat", onLive);
  const worldTimer = setInterval(loadWorld, 60000);

  // ---------------- the player ----------------
  const pos = new THREE.Vector3(), vel = new THREE.Vector3();
  let yaw = 0, pitch = -0.15, onGround = false, sliding = 0, fly = false, flyHeld = false;
  function placeStart() {
    // start where the map was looking, or at the factory if the map was far away
    const its = view.items.filter((it) => it.kind !== "foundation");
    let x = start ? start.x / 100 : 0, z = start ? start.y / 100 : 0;
    if (its.length) {
      let best = its[0], bd = Infinity;
      its.forEach((it) => { const d = (it.p.x - x) ** 2 + (it.p.z - z) ** 2; if (d < bd) { bd = d; best = it; } });
      if (bd > 400 * 400) { x = best.p.x; z = best.p.z; }
      // stand a little back from the nearest machine, facing it
      const nb = its.reduce((a, it) => ((it.p.x - x) ** 2 + (it.p.z - z) ** 2 < (a.p.x - x) ** 2 + (a.p.z - z) ** 2 ? it : a), best);
      // try spots round it and keep one on the same floor as the machine with nothing built on it
      const free = (px, pz) => !its.some((it) => { const dx = px - it.p.x, dz = pz - it.p.z, lx = dx * it.c + dz * it.s, lz = -dx * it.s + dz * it.c; return Math.abs(lx) < it.w / 2 + 1 && Math.abs(lz) < it.l / 2 + 1; });
      const r0 = Math.max(nb.w, nb.l) / 2 + 6;
      let pick = null, pd = Infinity;
      for (const r of [r0, r0 + 6, r0 + 14]) for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.75 * Math.PI, px = nb.p.x + Math.sin(a) * r, pz = nb.p.z + Math.cos(a) * r;
        if (!free(px, pz)) continue;
        const d = Math.abs(view.groundAt(px, pz, nb.p.y + 0.5) - nb.p.y) + r * 0.02;
        if (d < pd) { pd = d; pick = [px, pz]; }
      }
      [x, z] = pick || [nb.p.x - 14, nb.p.z + 14];
      yaw = Math.atan2(-(nb.p.x - x), -(nb.p.z - z));
    }
    pos.set(x, view.groundAt(x, z) + 0.01, z); vel.set(0, 0, 0);
  }

  const keys = new Set();
  const down = (e) => {
    if (e.target.tagName === "SELECT" || e.target.tagName === "INPUT") return;
    keys.add(e.code);
    if (e.code === "KeyV") { fly = !fly; vel.set(0, 0, 0); hud(); }
    if (e.code === "KeyM") close();
    if (e.code === "KeyE") pickCentre();
    if (e.code === "KeyR" && placing) { placing.yaw = (placing.yaw + (e.shiftKey ? 15 : 90)) % 360; }
    if (e.code === "Escape" && placing) { view.setGhost(null); placing = null; }
    if (e.code === "Space" && onGround && !fly) { vel.y = JUMP; onGround = false; jumpAt = performance.now(); }
    if (e.code === "KeyC" && onGround && keys.has("ShiftLeft") && !sliding) sliding = 1.1;
    if (["Space", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
  };
  const up = (e) => keys.delete(e.code);
  addEventListener("keydown", down); addEventListener("keyup", up);
  let jumpAt = 0;

  // mouse look with pointer lock
  const canvas = view.renderer.domElement;
  let locked = false;
  canvas.addEventListener("click", (e) => {
    if (placing) { placing.pinned = !placing.pinned; return; }
    if (!locked && !coarse) { canvas.requestPointerLock?.(); return; }
    pickCentre();
  });
  const onLock = () => { locked = document.pointerLockElement === canvas; $("v3help").classList.toggle("dim", locked); };
  document.addEventListener("pointerlockchange", onLock);
  const onMove = (e) => { if (!locked) return; yaw -= e.movementX * 0.0022; pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * 0.0022)); };
  addEventListener("mousemove", onMove);

  // touch: left stick walks, drag elsewhere looks
  const coarse = matchMedia("(pointer: coarse)").matches;
  host.classList.toggle("touch", coarse);
  const stick = { id: null, x: 0, y: 0, cx: 0, cy: 0 }, look = { id: null, x: 0, y: 0 };
  $("v3stick").addEventListener("pointerdown", (e) => { stick.id = e.pointerId; const r = $("v3stick").getBoundingClientRect(); stick.cx = r.left + r.width / 2; stick.cy = r.top + r.height / 2; e.preventDefault(); });
  canvas.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; look.t = performance.now(); look.moved = 0; } });
  const onPM = (e) => {
    if (e.pointerId === stick.id) { stick.x = Math.max(-1, Math.min(1, (e.clientX - stick.cx) / 50)); stick.y = Math.max(-1, Math.min(1, (e.clientY - stick.cy) / 50)); $("v3stick").firstChild.style.transform = `translate(${stick.x * 30}px,${stick.y * 30}px)`; }
    if (e.pointerId === look.id) { const dx = e.clientX - look.x, dy = e.clientY - look.y; look.moved += Math.abs(dx) + Math.abs(dy); yaw -= dx * 0.005; pitch = Math.max(-1.55, Math.min(1.55, pitch - dy * 0.005)); look.x = e.clientX; look.y = e.clientY; }
  };
  const onPU = (e) => {
    if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; $("v3stick").firstChild.style.transform = ""; }
    if (e.pointerId === look.id) { look.id = null; if (look.moved < 8) pickScreen(e.clientX, e.clientY); }
  };
  addEventListener("pointermove", onPM); addEventListener("pointerup", onPU); addEventListener("pointercancel", onPU);
  $("v3jump").addEventListener("pointerdown", () => { if (onGround) { vel.y = JUMP; onGround = false; jumpAt = performance.now(); } flyHeld = true; });
  $("v3jump").addEventListener("pointerup", () => (flyHeld = false));
  $("v3fly").onclick = () => { fly = !fly; vel.set(0, 0, 0); hud(); };

  // walls: push the player out of any machine box they walk into
  function collide() {
    const feet = pos.y, head = pos.y + 1.8;
    const near = [...view.solidsNear(pos.x, pos.z)];
    for (const b of near) {
      if (b.p.y >= head || b.p.y + b.h <= feet + STEP) continue;
      const [lx, lz] = view.local(b, pos.x, pos.z), hx = b.w / 2 + RADIUS, hz = b.l / 2 + RADIUS;
      if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) continue;
      // out along the shallower side
      let nx = lx, nz = lz;
      if (hx - Math.abs(lx) < hz - Math.abs(lz)) nx = Math.sign(lx || 1) * hx; else nz = Math.sign(lz || 1) * hz;
      pos.x = b.p.x + nx * b.c - nz * b.s; pos.z = b.p.z + nx * b.s + nz * b.c;
    }
  }

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), wish = new THREE.Vector3();
  view.onFrame((dt) => {
    if (worldV == null) return;
    // fixed small steps, so a slow frame doesn't change how far you jump or fall
    for (let left = dt; left > 1e-4; left -= 1 / 60) step(Math.min(1 / 60, left));
    cam.position.set(pos.x, pos.y + (fly ? 0 : sliding > 0 ? EYE * 0.6 : EYE), pos.z);
    cam.rotation.set(pitch, yaw, 0);
    if (placing && !placing.pinned) moveGhostToCrosshair();
    hudTick();
  });
  function step(dt) {
    const k = (c) => keys.has(c);
    const fx = (k("KeyW") || k("ArrowUp") ? 1 : 0) - (k("KeyS") || k("ArrowDown") ? 1 : 0) - stick.y;
    const sx = (k("KeyD") || k("ArrowRight") ? 1 : 0) - (k("KeyA") || k("ArrowLeft") ? 1 : 0) + stick.x;
    const sprint = k("ShiftLeft") || k("ShiftRight");
    if (fly) {
      // free fly: no gravity, no walls
      fwd.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
      right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      const sp = sprint ? 60 : 18;
      wish.copy(fwd).multiplyScalar(fx).addScaledVector(right, sx);
      if (k("Space") || flyHeld) wish.y += 1; if (k("ControlLeft") || k("KeyC")) wish.y -= 1;
      if (wish.lengthSq() > 1) wish.normalize();
      pos.addScaledVector(wish, sp * dt);
    } else {
      fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(Math.cos(yaw), 0, -Math.sin(yaw));
      wish.copy(fwd).multiplyScalar(fx).addScaledVector(right, sx); if (wish.lengthSq() > 1) wish.normalize();
      const target = sliding > 0 ? SLIDE : sprint && fx > 0 ? RUN : WALK;
      if (sliding > 0) { sliding -= dt; if (sliding <= 0 || !onGround) sliding = onGround ? 0 : sliding; }
      const accel = onGround ? 14 : 3.5;
      const hv = new THREE.Vector3(vel.x, 0, vel.z);
      if (sliding > 0) { if (hv.lengthSq() < 1) hv.copy(fwd).multiplyScalar(SLIDE); hv.setLength(Math.max(RUN, SLIDE * (sliding / 1.1) + RUN * (1 - sliding / 1.1))); }
      else hv.lerp(wish.clone().multiplyScalar(target), Math.min(1, accel * dt));
      vel.x = hv.x; vel.z = hv.z;
      // jetpack: hold jump in the air; climbs toward the fuel's vertical speed and floats on release of S
      const jet = !onGround && (k("Space") || flyHeld) && performance.now() - jumpAt > 250;   // hold jump: hop, then the jetpack takes over
      if (jet) { vel.y += (fuel.climb - vel.y) * Math.min(1, 4 * dt); const air = sprint ? RUN * 1.3 : WALK * 1.6; const a = wish.clone().multiplyScalar(air); vel.x += (a.x - vel.x) * Math.min(1, 2 * dt); vel.z += (a.z - vel.z) * Math.min(1, 2 * dt); }
      else vel.y -= GRAVITY * dt;
      pos.addScaledVector(vel, dt);
      collide();
      const g = view.groundAt(pos.x, pos.z, pos.y + STEP);
      if (pos.y <= g + 0.001 && vel.y <= 0) { pos.y = g; vel.y = 0; onGround = true; }
      else if (onGround && pos.y - g < STEP && vel.y <= 0) { pos.y = g; vel.y = 0; }
      else onGround = false;
      if (pos.y < g - 3) pos.y = g;                                   // fell through something: stand back up
    }
  }

  // ---------------- what's that? ----------------
  const ndc = new THREE.Vector2();
  function pickCentre() { show(view.pickAt(ndc.set(0, 0))); }
  function pickScreen(x, y) { const r = canvas.getBoundingClientRect(); show(view.pickAt(ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1))); }
  function show(h) {
    const c = $("v3card");
    if (!h) { c.hidden = true; view.clearHighlight(); return; }
    let html = "";
    if (h.type === "building") {
      const it = h.it, x = h.live, b = it.b;
      const label = x?.name || nice(b.cls);
      html = `<b>${esc(label)}</b>`;
      if (x) {
        if (x.recipe !== undefined) html += `<div class="sub">${esc(x.recipe || "No recipe set")}</div>${x.producing ? '<span class="tag ok">working</span>' : '<span class="tag bad">idle</span>'} ${num((x.potential || 0) * 100, 0)}% clock`;
        if (x.productivity != null) html += ` · ${num(x.productivity * 100, 0)}% efficient`;
        if (x.outputs?.length) html += `<div>Makes ${x.outputs.map((o) => `${num(o.perMin)} ${esc(o.item)}/min`).join(", ")}</div>`;
        if (x.inputs?.length) html += `<div>Uses ${x.inputs.map((o) => `${num(o.perMin)} ${esc(o.item)}/min`).join(", ")}</div>`;
        if (x.powerMW != null) html += `<div>${num(x.powerMW)} of ${num(x.maxMW)} MW${x.fuel ? " · " + esc(x.fuel) : ""}</div>`;
        if (x.resource) html += `<div>${esc(x.resource)} · ${esc(x.purity || "?")} node · ${num(x.perMin)}/min</div>`;
        if (x.items) html += `<div>${x.used ?? "–"}/${x.slots ?? "–"} slots${x.items.length ? ": " + x.items.slice(0, 4).map((i) => `${num(i.count, 0)} ${esc(i.item)}`).join(", ") : ""}</div>`;
      }
      const machines = h.chain.filter((n) => n.w && n.kind !== "split");
      if (machines.length) {
        const by = new Map(); machines.forEach((n) => { const nm = view.items.includes(n) ? (n.b.name || nice(n.b.cls)) : "?"; by.set(nm, (by.get(nm) || 0) + 1); });
        html += `<div class="sub">Fed by ${[...by].map(([k, v]) => `${v} × ${esc(k)}`).join(", ")}. Its belts back to the source are lit up.</div>`;
      } else if (h.chain.length) html += `<div class="sub">Its input belts are lit up.</div>`;
      view.highlight(it, h.chain);
    } else if (h.type === "belt" || h.type === "lift") {
      const b = h.data;
      html = `<b>Conveyor ${h.type === "lift" ? "lift" : "belt"} Mk.${b.tier || "?"}</b><div class="sub">Up to ${num(h.rate, 0)} items/min</div>${b.item ? `<div>${b.perMin != null ? num(b.perMin) + " " : ""}${esc(b.item)}${b.perMin != null ? "/min" : ""}</div>` : ""}`;
      view.highlight(null, [h.entry, ...h.chain]);
    } else if (h.type === "pipe") { html = `<b>Pipeline${h.data.mk ? " Mk." + h.data.mk : ""}</b><div class="sub">${esc(h.data.fluid || "")}</div>`; view.clearHighlight(); }
    else if (h.type === "train") { const t = h.data; html = `<b>${esc(t.name || "Train")}</b><div class="sub">${num(Math.abs(t.speed || 0), 0)} km/h · ${esc(t.status || "")}</div>${(t.cargo || []).map((i) => `${num(i.count, 0)} ${esc(i.item)}`).join(", ") || "Empty"}`; view.clearHighlight(); }
    else if (h.type === "player") { html = `<b>${esc(h.data.name)}</b><div class="sub">Online now</div>`; view.clearHighlight(); }
    else if (h.type === "drone") { html = `<b>Drone</b><div class="sub">${esc(h.data.home || "?")} → ${esc(h.data.destination || "–")}</div>`; view.clearHighlight(); }
    else { html = `<b>${esc(h.type)}</b>`; view.clearHighlight(); }
    c.innerHTML = html + `<button class="v3-x" aria-label="Close">×</button>`; c.hidden = false;
    c.querySelector(".v3-x").onclick = () => { c.hidden = true; view.clearHighlight(); };
  }

  // ---------------- blueprint ghost ----------------
  let placing = null;
  function startGhost(bp) { view.setGhost(bp); placing = { yaw: 0, pinned: false }; hud(); }
  const ray = new THREE.Raycaster();
  function moveGhostToCrosshair() {
    // drop it where the crosshair meets the ground or a foundation, 30 m out at most
    ray.setFromCamera(ndc.set(0, 0), cam);
    const d = ray.ray.direction; let p = null;
    for (let s = 2; s < 60; s += 0.5) { const q = cam.position.clone().addScaledVector(d, s); const g = view.groundAt(q.x, q.z, q.y); if (q.y <= g) { p = new THREE.Vector3(q.x, g, q.z); break; } }
    if (!p) p = cam.position.clone().addScaledVector(new THREE.Vector3(d.x, 0, d.z).normalize(), 20).setY(view.groundAt(cam.position.x, cam.position.z));
    p.x = Math.round(p.x); p.z = Math.round(p.z);
    placing.clash = view.moveGhost(p, placing.yaw);
  }
  $("v3bp").onclick = () => $("v3file").click();
  $("v3file").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { startGhost(JSON.parse(await f.text())); } catch (err) { note("That file isn't a blueprint the 3D view can read."); } e.target.value = ""; };
  const q = new URLSearchParams(location.search);
  if (/^https:\/\//.test(q.get("ghost") || "")) fetch(q.get("ghost")).then((r) => r.json()).then(startGhost).catch(() => note("Couldn't load that blueprint."));
  // ?ghostbp=<name>#3d: a blueprint straight from the server's library (/api/blueprints), read with the blueprint site's parser
  if (q.get("ghostbp")) (async () => {
    const name = q.get("ghostbp"), base = (api || "").replace(/\/api\/satisfactory.*$/, "");
    const add = (src) => new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.body.appendChild(s); });
    const root = assets || "./";
    try {
      if (!window.AceSFP) await add(root + "../shared/vendor/satisfactory-file-parser.min.js");
      if (!window.AceBlueprint) await add(root + "blueprints/analyze.js");
      const get = async (ext) => { const r = await fetch(`${base}/api/blueprints/file?name=${encodeURIComponent(name)}&ext=${ext}`); if (!r.ok) throw new Error(ext); return r.arrayBuffer(); };
      const [sbp, cfg] = await Promise.all([get("sbp"), get("sbpcfg").catch(() => null)]);
      let game = null; try { game = await (await fetch(root + "blueprints/game.json")).json(); } catch (e) {}
      const B = window.AceBlueprint;
      startGhost(B.toGhost(B.analyze(window.AceSFP.parseBlueprint(name, sbp, cfg), game)));
    } catch (e) { note(`Couldn't load the blueprint "${name}" from the server.`); }
  })();
  function note(t) { $("v3note").hidden = false; $("v3note").textContent = t; }

  // ---------------- HUD ----------------
  let hudAt = 0;
  function hud() {
    const h = $("v3hud");
    const gy = view.groundAt(pos.x, pos.z, pos.y);
    h.innerHTML = `<span>${fly ? "Free fly" : onGround ? (sliding > 0 ? "Sliding" : "On foot") : "Jetpack · " + esc(fuel.name)}</span><span>${num(Math.hypot(vel.x, vel.z), 0)} m/s</span><span>${num(pos.y - gy, 0)} m up</span>`
      + (placing ? `<span class="${placing.clash ? "bad" : "ok"}">${placing.pinned ? "Blueprint pinned · click to move" : "Placing blueprint · R turn · click to pin · Esc remove"}${placing.clash ? ` · hits ${placing.clash} building${placing.clash > 1 ? "s" : ""}` : ""}</span>` : "");
  }
  function hudTick() { const now = performance.now(); if (now - hudAt > 150) { hudAt = now; hud(); } }

  // ---------------- close ----------------
  function close() {
    if (closed) return; closed = true;
    clearInterval(worldTimer);
    document.removeEventListener("acesat", onLive); document.removeEventListener("pointerlockchange", onLock);
    removeEventListener("keydown", down); removeEventListener("keyup", up); removeEventListener("mousemove", onMove);
    removeEventListener("pointermove", onPM); removeEventListener("pointerup", onPU); removeEventListener("pointercancel", onPU);
    if (document.pointerLockElement) document.exitPointerLock();
    view.dispose(); host.innerHTML = "";
    onClose && onClose({ x: pos.x * 100, y: pos.z * 100 });
  }
  $("v3map").onclick = close;

  loadWorld();
  return { view, close, startGhost, setFly(b) { fly = !!b; vel.set(0, 0, 0); }, show(h) { show(h); }, get pos() { return pos; }, setLook(y, p) { yaw = y; pitch = p; }, teleport(x, y, z) { pos.set(x, y, z); vel.set(0, 0, 0); } };
}
