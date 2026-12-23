// ACE Senseless screens: loading, the start gate (onboarding before your first level), level intro and outro,
// notes, and the end-of-run results. Pure DOM; game.js and senseless.js decide when to show them.
import { ROLES, roleBadge } from "./icons.js?v=20261223m";
import { GUIDE, commsMap, keys } from "./guide.js?v=20261223m";
import { settings } from "./settings.js?v=20261223m";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const fmt = secs => `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}`;

// ---- Level names (for "next up") and best times ------------------------------------------------------------------
let names = null;
export function levelNames() {
  if (!names) names = fetch(new URL("../levels/index.json", import.meta.url)).then(r => r.json())
    .then(ix => Promise.all(ix.levels.map(id => fetch(new URL(`../levels/${id}.json`, import.meta.url)).then(r => r.json()).then(L => [id, L.name]).catch(() => [id, id]))))
    .then(Object.fromEntries).catch(() => ({}));
  return names;
}
const BKEY = "ace-senseless-best";
export function bests() { try { return JSON.parse(localStorage.getItem(BKEY)) || {}; } catch { return {}; } }
/** Save a level time; returns the old best (or null). */
export function saveBest(id, secs) {
  const b = bests(), old = b[id] ?? null;
  if (old == null || secs < old) { b[id] = secs; try { localStorage.setItem(BKEY, JSON.stringify(b)); } catch { /* fine */ } }
  return old;
}

// ---- Loading ------------------------------------------------------------------------------------------------------
const TIPS = [
  "Claps carry further than voices. Agree what one clap and two claps mean.",
  "The deaf player can't hear anyone. Ask them yes or no questions and watch for signals.",
  "Only the blind and the mute hear tunes. Only the deaf and the mute see writing.",
  "Walls muffle voices. Glass stops them dead. Railings don't.",
  "Lost? Press R to go back to the last checkpoint.",
  "The mute can lead the blind by the hand: hold the tap key next to them.",
  "Crouching makes your footsteps quiet. Good for listening.",
];
export function loadingHtml(title = "The Quiet Works", sub = "Loading") {
  const tip = TIPS[Math.floor(Math.random() * TIPS.length)];
  return `<div class="sl-loading" role="status">
    <div class="sl-load-mid"><p class="sl-kicker">ACE Senseless</p><h2>${esc(title)}</h2>
      <div class="sl-load-bar"><i></i></div><p class="sl-load-sub">${esc(sub)}</p></div>
    <p class="sl-load-tip"><b>Tip</b> ${esc(tip)}</p></div>`;
}

// ---- Start gate: onboarding ---------------------------------------------------------------------------------------
const SEEN = "ace-senseless-seen";
const seen = role => { try { return (JSON.parse(localStorage.getItem(SEEN)) || []).includes(role); } catch { return false; } };
const markSeen = role => { try { const a = JSON.parse(localStorage.getItem(SEEN)) || []; if (!a.includes(role)) a.push(role); localStorage.setItem(SEEN, JSON.stringify(a)); } catch { /* fine */ } };

/** Show the gate in el. team = [{ name, role, me }], pad = controller connected?, onGo = called by the Start click.
 *  Returns { destroy }. The Start button always has class sl-go (the browser playtest clicks it). */
export function startGate(el, { role, team = [], levelName = "", onGo }) {
  const R = ROLES[role] || { name: "Watching", color: "#8a8f98" };
  const G = GUIDE[role];
  const steps = G ? ["you", "how", "team", "gear"] : ["you"];
  let i = seen(role) ? steps.length - 1 : 0;
  let micStop = null, ac = null;
  const startLabel = role === "mute" ? "Start (sound on)" : role === "deaf" ? "Start (mic on)" : role ? "Start (mic + sound)" : "Start watching";

  function body(step) {
    if (step === "you") return `<div class="sl-g-you">${roleBadge(role || "watch", 96)}
        <small>You are</small><h2>${esc(R.name)}</h2><p class="sl-g-line">${esc(G ? G.line : "You see and hear like the mute player.")}</p>
        ${G ? `<ul class="sl-cando">${G.can.map(c => `<li class="can">${esc(c)}</li>`).join("")}<li class="cant">${esc(G.cant)}</li></ul>` : ""}</div>`;
    if (step === "how") return `<h3>How you play</h3><div class="sl-hows">${G.how.map(([t, id, d]) => `<div class="sl-how"><b>${esc(t)}</b>${id ? keys(id) : ""}<p>${esc(d)}</p></div>`).join("")}</div>
        <p class="sl-g-move">${keys("forward")} ${keys("left")} ${keys("back")} ${keys("right")} move · mouse looks · ${keys("sneak")} crouch · ${keys("checkpoint")} back to checkpoint · <kbd>Esc</kbd> menu</p>`;
    if (step === "team") return `<h3>Your team</h3>
        <div class="sl-g-team">${team.map(p => `<div class="sl-g-mate${p.me ? " me" : ""}" style="--rc:${(ROLES[p.role] || {}).color || "#888"}">${roleBadge(p.role, 34)}<b>${esc(p.name)}</b><small>${esc((ROLES[p.role] || {}).name || "")}${p.me ? " · you" : ""}</small></div>`).join("")}</div>
        <div class="sl-g-comms">${commsMap(role)}<p>Arrows show who can get a message to whom. Nobody can do it alone: plan around the gaps.</p></div>`;
    return `<h3>Check your gear</h3><div class="sl-g-gear">
        ${role !== "deaf" ? `<div class="sl-gearrow"><div><b>Headphones</b><p>${role === "blind" ? "You play by ear. Left and right matter." : "You'll want to hear exactly where things are."}</p></div>
          <button type="button" class="btn sl-ear">Play test sound</button><div class="sl-lr"><span data-lr="l">Left</span><span data-lr="r">Right</span></div></div>` : ""}
        ${role !== "mute" ? `<div class="sl-gearrow"><div><b>Microphone</b><p>Proximity voice: people near you hear you. Leave Discord voice while you play.</p></div>
          <button type="button" class="btn sl-mict">Test mic</button><div class="sl-meter"><i></i></div></div>`
        : `<div class="sl-gearrow"><div><b>Microphone</b><p>Your mic stays off the whole game. That's the point.</p></div></div>`}
        <div class="sl-gearrow"><div><b>Controller</b><p class="sl-padline">Plug in or press a button on a controller to use it. Keyboard and mouse work too.</p></div></div>
      </div>`;
  }
  function draw() {
    const step = steps[i];
    const last = i === steps.length - 1;
    el.hidden = false;
    el.innerHTML = `<div class="sl-gate sl-gate-${step}" style="--rc:${R.color}" role="dialog" aria-label="Before you start">
      ${levelName ? `<p class="sl-g-level">${esc(levelName)}</p>` : ""}
      <div class="sl-g-body">${body(step)}</div>
      <footer>
        ${steps.length > 1 ? `<div class="sl-dots">${steps.map((_, k) => `<i class="${k === i ? "on" : k < i ? "done" : ""}"></i>`).join("")}</div>` : "<span></span>"}
        <div class="sl-g-btns">
          ${i > 0 ? `<button type="button" class="btn sl-back">Back</button>` : ""}
          ${last ? `<button type="button" class="btn primary sl-go">${esc(startLabel)}</button>`
            : `<button type="button" class="btn sl-go sl-skip">Skip to start</button><button type="button" class="btn primary sl-next">Next</button>`}
        </div>
      </footer></div>`;
    const q = s => el.querySelector(s);
    q(".sl-go").addEventListener("click", go);
    q(".sl-next")?.addEventListener("click", () => { i++; stopMic(); draw(); });
    q(".sl-back")?.addEventListener("click", () => { i--; stopMic(); draw(); });
    q(".sl-ear")?.addEventListener("click", earTest);
    q(".sl-mict")?.addEventListener("click", micTest);
    (q(".sl-next") || q(".sl-go")).focus({ preventScroll: true });
    padLine();
  }
  function padLine() {
    const l = el.querySelector(".sl-padline");
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (l && g) l.textContent = `Connected: ${g.id.replace(/\(.*\)/, "").trim() || "controller"}. Left stick moves, right stick looks, Menu opens the menu.`;
  }
  const onPad = () => padLine();
  addEventListener("gamepadconnected", onPad);

  function earTest() {
    try {
      ac = ac || new AudioContext();
      const t0 = ac.currentTime + 0.05;
      [[-1, "l", 0], [1, "r", 0.8]].forEach(([pan, lr, at]) => {
        const o = ac.createOscillator(), g = ac.createGain(), p = ac.createStereoPanner();
        o.type = "triangle"; o.frequency.value = lr === "l" ? 520 : 660; p.pan.value = pan;
        g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(0.25 * settings.volume, t0 + at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t0 + at + 0.5);
        o.connect(g).connect(p).connect(ac.destination); o.start(t0 + at); o.stop(t0 + at + 0.55);
        setTimeout(() => { const s = el.querySelector(`[data-lr=${lr}]`); if (s) { s.classList.add("on"); setTimeout(() => s.classList.remove("on"), 500); } }, (at + 0.05) * 1000);
      });
    } catch { /* no audio */ }
  }
  async function micTest() {
    const btn = el.querySelector(".sl-mict"), bar = el.querySelector(".sl-meter i");
    if (micStop) { stopMic(); btn.textContent = "Test mic"; return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      ac = ac || new AudioContext();
      const src = ac.createMediaStreamSource(stream), an = ac.createAnalyser();
      an.fftSize = 512; src.connect(an);
      const buf = new Uint8Array(an.fftSize);
      let raf = 0;
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        if (bar) bar.style.transform = `scaleX(${Math.min(1, peak / 70).toFixed(3)})`;
        raf = requestAnimationFrame(tick);
      };
      tick();
      btn.textContent = "Stop test";
      micStop = () => { cancelAnimationFrame(raf); stream.getTracks().forEach(t => t.stop()); src.disconnect(); if (bar) bar.style.transform = "scaleX(0)"; micStop = null; };
    } catch {
      btn.textContent = "No mic allowed";
      btn.disabled = true;
    }
  }
  function stopMic() { if (micStop) micStop(); }
  function go() {
    markSeen(role);
    destroy();
    onGo();
  }
  function destroy() {
    stopMic();
    removeEventListener("gamepadconnected", onPad);
    if (ac) { ac.close().catch(() => {}); ac = null; }
    el.hidden = true;
    el.innerHTML = "";
  }
  draw();
  return { destroy, redraw: draw };
}

// ---- Level intro / outro / notes ----------------------------------------------------------------------------------
/** Cinematic intro: letterbox bars, level number, name, the intro line. Fades out after ms or on dismiss(). */
export function levelIntro(el, { n, of, name, intro, role }) {
  const R = ROLES[role];
  el.innerHTML = `<div class="sl-intro" role="status">
    <div class="sl-bars"><i></i><i></i></div>
    <div class="sl-intro-mid">
      <p class="sl-kicker">Level ${n} of ${of}</p>
      <h2>${esc(name)}</h2>
      <div class="sl-intro-rule"></div>
      <p class="sl-intro-text">${esc(intro || "")}</p>
      ${R ? `<p class="sl-intro-role" style="--rc:${R.color}">${roleBadge(role, 22)} You're ${R.name.toLowerCase()}</p>` : ""}
    </div></div>`;
  el.hidden = false;
  const box = el.firstElementChild;
  const hud = el.closest(".sl-hud");
  requestAnimationFrame(() => { box.classList.add("show"); hud && hud.classList.add("cine"); });
  let t = null;
  const dismiss = () => {
    clearTimeout(t); hud && hud.classList.remove("cine");
    box.classList.remove("show"); box.classList.add("out");
    setTimeout(() => { if (el.firstElementChild === box) { el.hidden = true; el.innerHTML = ""; } }, 900);
  };
  t = setTimeout(dismiss, 7500);
  return { dismiss, get open() { return box.classList.contains("show"); } };
}

/** Level clear: time, best, falls this level, and a countdown to the next one. */
export function levelOutro(el, { name, levelId, secs, falls, next, wait = 6, blind }) {
  const old = saveBest(levelId, secs);
  const best = old == null ? "First clear" : secs < old ? `New best · was ${fmt(old)}` : `Best ${fmt(old)}`;
  el.innerHTML = `<div class="sl-outro" role="status">
    <p class="sl-kicker">Level clear</p>
    <h2>${esc(name)}</h2>
    <div class="sl-outro-stats">
      <div><b>${fmt(secs)}</b><small>${esc(best)}</small></div>
      <div><b>${falls}</b><small>${falls === 1 ? "fall or zap" : "falls and zaps"}</small></div>
    </div>
    <p class="sl-outro-next">${next ? `Next: <b>${esc(next)}</b> in <span class="sl-cd">${wait}</span>` : "That was the last door."}</p>
  </div>`;
  el.hidden = false;
  const box = el.firstElementChild;
  requestAnimationFrame(() => box.classList.add("show"));
  let left = wait;
  const cd = setInterval(() => { left--; const c = box.querySelector(".sl-cd"); if (c) c.textContent = Math.max(0, left); if (left <= 0) clearInterval(cd); }, 1000);
  const close = () => { clearInterval(cd); box.classList.remove("show"); setTimeout(() => { if (el.firstElementChild === box) { el.hidden = true; el.innerHTML = ""; } }, 500); };
  setTimeout(close, wait * 1000 - 200);
  return { close, best, isNew: old == null || secs < old, blind };
}

/** A note found in the level (a sign read out, a memo). Stays longer for long text; returns close(). */
export function noteCard(el, { text, from }) {
  const box = document.createElement("div");
  box.className = "sl-note";
  box.innerHTML = `<small>${esc(from || "Note")}</small><p>${esc(text)}</p>`;
  el.appendChild(box);
  while (el.children.length > 2) el.firstElementChild.remove();
  requestAnimationFrame(() => box.classList.add("show"));
  const close = () => { box.classList.remove("show"); setTimeout(() => box.remove(), 400); };
  setTimeout(close, Math.min(14000, 4000 + text.length * 65));
  return close;
}

// ---- Results (end of a run) ---------------------------------------------------------------------------------------
/** The end-of-run screen. s = room state; isLeader shows Play again. */
export function resultsHtml(s) {
  const splits = s.splits || [];
  const total = splits.reduce((a, x) => a + x.secs, 0);
  const won = s.phase === "won";
  const falls = s.falls || {};
  const fallsN = (falls.blind || 0) + (falls.deaf || 0) + (falls.mute || 0);
  const B = bests();
  const fullRun = won && splits.length === (s.levels || splits.length) && splits[0] && splits[0].level === "l0-wakeup";
  let bestNote = "";
  if (fullRun) {
    const old = B.run ?? null;
    if (old == null || total < old) { B.run = total; try { localStorage.setItem(BKEY, JSON.stringify(B)); } catch { /* fine */ } }
    bestNote = old == null ? "Your first full escape" : total < old ? `New best run · was ${fmt(old)}` : `Best run ${fmt(old)}`;
  }
  const max = Math.max(1, ...splits.map(x => x.secs));
  // who's who
  const byRole = {};
  for (const [id, r] of Object.entries(s.roleOf || {})) byRole[r] = (s.names || {})[id] || ((s.players || []).find(p => p.id === id) || {}).name || ROLES[r].name;
  const order = ["blind", "deaf", "mute"].filter(r => byRole[r]);
  const most = order.slice().sort((a, b) => (falls[b] || 0) - (falls[a] || 0))[0];
  const awards = [];
  if (most && (falls[most] || 0) > 0) awards.push(["Gravity's favourite", `${byRole[most]} (${ROLES[most].name.toLowerCase()})`, `${falls[most]} ${falls[most] === 1 ? "fall" : "falls"}`]);
  if (fallsN === 0 && splits.length) awards.push(["Feet of steel", "Whole team", "nobody fell"]);
  if ((s.claps || 0) > 0) awards.push(["Round of applause", "Whole team", `${s.claps} claps`]);
  const fastest = splits.slice().sort((a, b) => a.secs - b.secs)[0];
  if (fastest && splits.length > 1) awards.push(["Quickest door", fastest.name, fmt(fastest.secs)]);
  return `<section class="sl-results ${won ? "won" : ""}" aria-label="Results">
    <p class="sl-kicker">${won ? "You got out" : "Run over"}</p>
    <h2>${won ? "Escaped the Quiet Works" : esc(s.result || "Game over")}</h2>
    ${bestNote ? `<p class="sl-res-best">${esc(bestNote)}</p>` : ""}
    <div class="sl-stats">
      <div><b>${fmt(total)}</b><small>total time</small></div>
      <div><b>${splits.length}${s.levels ? `<span>/${s.levels}</span>` : ""}</b><small>levels cleared</small></div>
      <div><b>${fallsN}</b><small>falls and zaps</small></div>
      <div><b>${s.claps || 0}</b><small>claps</small></div>
    </div>
    ${order.length ? `<div class="sl-res-team">${order.map(r => `<div style="--rc:${ROLES[r].color}">${roleBadge(r, 34)}<b>${esc(byRole[r])}</b><small>${ROLES[r].name} · ${falls[r] || 0} ${(falls[r] || 0) === 1 ? "fall" : "falls"}</small></div>`).join("")}</div>` : ""}
    ${splits.length ? `<ol class="sl-splits">${splits.map(x => {
      const b = B[x.level];
      const tag = b == null ? "" : x.secs <= b ? `<em class="pb">best</em>` : `<em>best ${fmt(b)}</em>`;
      return `<li><span>${esc(x.name)}</span><i style="--w:${(x.secs / max * 100).toFixed(1)}%"></i><b>${fmt(x.secs)}</b>${tag}</li>`;
    }).join("")}</ol>` : ""}
    ${awards.length ? `<div class="sl-awards">${awards.map(a => `<div><small>${esc(a[0])}</small><b>${esc(a[1])}</b><span>${esc(a[2])}</span></div>`).join("")}</div>` : ""}
  </section>`;
}
