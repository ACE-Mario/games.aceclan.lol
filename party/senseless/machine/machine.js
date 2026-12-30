// ACE Senseless: the machine rounds (Dec 29 rebuild). One room, one machine (the Kettle), three players around it.
// Rules and secrets: server/games/senseless.py. This page draws what this player's role is sent, nothing more:
//   blind: the machine's shape only (fuses, keys, switches, the valve handle; no colours, symbols, lamp or gauge),
//          is the only one who can work it, hears everything.
//   deaf:  the whole machine in colour plus the mute's hand signals; no sound at all (this page makes none).
//   mute:  the repair manual, a hand signal pad (to the deaf) and a knock button (to the blind); hears the machine.
//   all:   practice: everything at once. Watchers (no role): the machine + the manual.
// Voice is a plain group call (../voice.js, everyone mode): the mute's mic never opens and the deaf hear nothing.
//
// mount({ root, api }) -> { update(state), unmount() }, used by ../senseless.js while a shift is on.
import { Voice } from "../voice.js?v=20261224a";
import { roleBadge, ROLES } from "../ui/icons.js?v=20261223m";
import { makeAudio } from "./audio.js?v=20261230b";

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Dec 30 (person): no yellow next to green, so pink replaced yellow everywhere.
const COL = { red: "#e0453a", blue: "#3b7be0", pink: "#f07ac0", white: "#eeece6", black: "#1d1d20", green: "#3fae5a" };
const GREY = "#6d7077";
// Colourblind help: every colour the deaf player sees also carries a letter, and fuses a pattern too, so red/green
// never have to be told apart by colour alone.
const LETTER = { red: "R", blue: "B", pink: "P", white: "W", black: "K", green: "G" };
const INK = { pink: "#3a0f28", white: "#2a2a2a" };            // dark letters on the light colours, white elsewhere
const PATTERN = { blue: "mxpStripe", pink: "mxpDots", green: "mxpDiag", white: "mxpCheck" };
const PATTERN_DEFS = `<defs>
  <pattern id="mxpStripe" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="3" fill="rgba(0,0,0,.35)"/></pattern>
  <pattern id="mxpDots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.8" fill="rgba(0,0,0,.35)"/></pattern>
  <pattern id="mxpDiag" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="8" fill="rgba(0,0,0,.3)"/></pattern>
  <pattern id="mxpCheck" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="rgba(0,0,0,.18)"/><rect x="5" y="5" width="5" height="5" fill="rgba(0,0,0,.18)"/></pattern></defs>`;
const tag = (col, x, y, size = 15) => col && LETTER[col] ? `<text class="mx-cb" x="${x}" y="${y}" style="fill:${INK[col] || "#fff"};font-size:${size}px">${LETTER[col]}</text>` : "";
const SHAPE_NAMES = ["circle", "triangle", "square", "star", "moon", "wave"];
const ROLE_LINE = {
  blind: ["You're the hands", "Only you can touch the machine. You see its shape, but no colours, symbols, lamps or screens. You hear everything. Listen to the deaf player, tell the mute what you hear."],
  deaf: ["You're the eyes", "You see the whole machine but can't touch it, and you hear nothing at all. Say what you see out loud, watch the mute's hand signals, and tell the blind player what to do."],
  mute: ["You're the manual", "You have the repair manual and you hear everything, but you can't see the machine or talk. Sign answers to the deaf player, knock numbers to the blind player."],
  all: ["Practice", "You see, hear and read everything. Try each module and learn the manual."],
};

/** A small SVG shape for a symbol (chime keys, the manual, hand signals). */
export function shapeSvg(sym, size = 28, fill = "currentColor", x = null, y = null) {
  const P = {
    circle: `<circle cx="12" cy="12" r="8"/>`,
    triangle: `<path d="M12 3.5 21 19.5H3z"/>`,
    square: `<rect x="4.5" y="4.5" width="15" height="15" rx="1.5"/>`,
    star: `<path d="m12 2.8 2.7 6 6.5.6-4.9 4.3 1.5 6.4L12 16.8l-5.8 3.3 1.5-6.4-4.9-4.3 6.5-.6z"/>`,
    moon: `<path d="M15.5 3.2a9 9 0 1 0 5.3 13.4A7.2 7.2 0 0 1 15.5 3.2z"/>`,
    wave: `<path d="M2.5 13c2.4-4 4.8-4 7.1 0s4.8 4 7.2 0 4.7-4 4.7 0" fill="none" stroke="${fill}" stroke-width="3.4" stroke-linecap="round"/>`,
  };
  const at = x == null ? "" : ` x="${x}" y="${y}"`;
  return `<svg${at} viewBox="0 0 24 24" width="${size}" height="${size}" fill="${fill}" aria-hidden="true">${P[sym] || ""}</svg>`;
}

/** What a hand signal looks like on the deaf player's screen. */
function gestureHtml(g) {
  const [k, v] = g.split(":");
  if (k === "num") return `<b class="mx-gnum">${esc(v)}</b><small>number</small>`;
  if (k === "col") return `<i class="mx-gcol" style="background:${COL[v] || GREY};color:${INK[v] || "#fff"}">${esc(LETTER[v] || "")}</i><small>${esc(v)}</small>`;
  if (k === "sym") return `${shapeSvg(v, 54)}<small>${esc(v)}</small>`;
  const ARROW = { up: "↑", down: "↓", left: "←", right: "→" };
  if (ARROW[k]) return `<b class="mx-gnum">${ARROW[k]}</b><small>${k}</small>`;
  const WORD = { yes: "YES", no: "NO", wait: "WAIT", again: "AGAIN", done: "DONE", first: "FIRST", last: "LAST", middle: "MIDDLE" };
  return `<b class="mx-gword">${WORD[k] || esc(k)}</b><small>sign</small>`;
}

export function mount({ root, api }) {
  const socket = api.socket;
  let st = api.state || {};
  let alive = true;
  let audio = null, voice = null, started = false;
  let lastEv = null;
  let recvAt = performance.now();
  let felt = null;                      // the fuse the blind player has a hand on (click again to pull)
  let manualTab = "fuses";
  const sigs = [];                      // hand signals shown on the deaf screen: {g, at}
  let shakeUntil = 0;

  const role = () => st.myRole || null;                  // blind / deaf / mute / all / null (watching)
  const hears = () => role() !== "deaf";
  const seesMachine = () => role() !== "mute";
  const hasHands = () => role() === "blind" || role() === "all";
  const reads = () => role() === "mute" || role() === "all" || role() === null;

  root.innerHTML = `<div class="mx">
    <header class="mx-top"><div class="mx-team"></div><div class="mx-round"></div><div class="mx-clock"></div></header>
    <div class="mx-body"><section class="mx-stage"></section><aside class="mx-side"></aside></div>
    <div class="mx-card" hidden></div>
    <div class="mx-flash"></div>
    <div class="mx-gate"></div>
  </div>`;
  const q = sel => root.querySelector(sel);
  const el = { box: q(".mx"), team: q(".mx-team"), round: q(".mx-round"), clock: q(".mx-clock"), stage: q(".mx-stage"),
    side: q(".mx-side"), card: q(".mx-card"), flash: q(".mx-flash"), gate: q(".mx-gate") };

  // ---- Start gate: audio and the mic need a click ----------------------------------------------------------------
  function showGate() {
    const r = role();
    const [head, line] = ROLE_LINE[r] || ["You're watching", "You see the machine and the manual, and hear the machine."];
    el.gate.innerHTML = `<div class="mx-gatebox" style="--rc:${(ROLES[r] || {}).color || "#8a8f98"}">
      ${r && ROLES[r] ? roleBadge(r, 84) : ""}<p class="sl-kicker">ACE Senseless · the Kettle</p><h2>${esc(head)}</h2><p>${esc(line)}</p>
      <button type="button" class="btn primary mx-go">${r ? "I'm ready" : "Watch"}</button>
      <small>${r === "mute" ? "Your mic stays off. " : r ? "Allow the microphone when asked. " : ""}${r === "deaf" ? "You'll hear nothing from here on." : "Headphones help."}</small></div>`;
    el.gate.querySelector(".mx-go").addEventListener("click", go);
  }
  async function go() {
    if (started) return;
    started = true;
    el.gate.hidden = true;
    if (hears()) { audio = makeAudio(); await audio.start(); }
    await startVoice();
    render();
  }
  async function startVoice() {
    if (!role()) return;
    const v = new Voice({ myId: st.you, role: role() === "all" ? "blind" : role(), everyone: true,
      roleOf: id => (st.roleOf || {})[id], signal: (to, d) => socket.emit("live", { t: "rtc", to, d }) });
    voice = v;
    try { await v.start(); } catch (e) { console.warn("Senseless voice", e); }
    if (voice !== v) { v.stop(); return; }
    v.hello(teamIds());
  }
  const teamIds = () => (st.seats || []).filter(x => x.id !== st.you && x.online).map(x => x.id);

  // ---- Live messages ------------------------------------------------------------------------------------------------
  function onLive(m) {
    if (!m || !alive) return;
    if (m.t === "rtc") { if (voice) voice.onSignal(m.from, m.d); return; }
    if (m.t === "sig") { sigs.unshift({ g: m.g, at: performance.now() }); sigs.length = Math.min(sigs.length, 6); drawSide(); return; }
    if (m.t === "knock") { if (audio) audio.play("knock", { pan: -0.3 }); knockMark(); return; }
    if (m.t === "nudge") {
      if (m.to === st.you) { shakeUntil = performance.now() + 450; if (audio) audio.play("nudge"); }
      const who = nameOf(m.from), whom = m.to === st.you ? "you" : nameOf(m.to);
      if (role() !== "blind") toast(`${who} nudged ${whom}`);
    }
  }
  socket.on("live", onLive);
  const nameOf = id => (st.names || {})[id] || ((st.seats || []).find(x => x.id === id) || {}).name || "Someone";
  function send(a, m, i) { api.send("act", { m, a, i }); }

  // ---- Top bar: the team, the round, the clock ---------------------------------------------------------------------
  function drawTeam() {
    const seats = st.seats || [];
    el.team.innerHTML = seats.map(x => {
      const r = (st.roleOf || {})[x.id];
      return `<button type="button" class="mx-mate${x.id === st.you ? " me" : ""}${x.online ? "" : " away"}" data-id="${esc(x.id)}" style="--rc:${(ROLES[r] || {}).color || "#8a8f98"}"
        title="${x.id === st.you ? "You" : "Nudge " + esc(nameOf(x.id))}">${ROLES[r] ? roleBadge(r, 34) : ""}<span><b>${esc(nameOf(x.id))}</b><small>${esc(ROLES[r] ? ROLES[r].name : r === "all" ? "Practice" : "")}</small></span><i class="mx-talk"></i></button>`;
    }).join("");
    el.team.querySelectorAll(".mx-mate:not(.me)").forEach(b => b.addEventListener("click", () => socket.emit("live", { t: "nudge", to: b.dataset.id })));
  }
  function drawRound() {
    const max = st.maxStrikes || 3, k = st.strikes || 0;
    const bulbs = Array.from({ length: max }, (_, i) => `<i class="${i < k ? "on" : ""}"></i>`).join("");
    el.round.innerHTML = `<b>Round ${st.round || 1}${st.rounds ? ` <span>of ${st.rounds}</span>` : ""}</b>
      <span class="mx-strikes" title="Mistakes: ${k} of ${max}">${bulbs}</span>
      <small>${st.solvedCount || 0} of ${st.moduleCount || 0} safe</small>`;
  }
  function timeLeft() {
    if (st.phase !== "play") return st.tLeft || 0;
    return Math.max(0, (st.tLeft || 0) - (performance.now() - recvAt) / 1000);
  }
  const clockText = t => { t = Math.ceil(t); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

  // ---- The machine ------------------------------------------------------------------------------------------------
  const blindView = () => role() === "blind" || (role() === "deaf" && st.dark);
  function moduleSvg(m, idx) {
    const blind = blindView();
    const solvedStamp = m.solved ? `<g class="mx-safe"><rect x="92" y="78" width="136" height="44" rx="6"/><text x="160" y="108">SAFE</text></g>` : "";
    const led = `<circle class="mx-led ${m.solved ? "ok" : ""}" cx="300" cy="16" r="6"/>`;
    let body = "";
    if (m.type === "fuses") {
      const n = m.n, gap = 230 / Math.max(1, n - 1);
      body += `<rect class="mx-rail" x="24" y="38" width="272" height="16" rx="4"/><rect class="mx-rail" x="24" y="160" width="272" height="16" rx="4"/>`;
      for (let i = 0; i < n; i++) {
        const x = 45 + i * gap, cut = (m.cut || []).includes(i);
        const c = blind ? GREY : COL[(m.cols || [])[i]] || GREY;
        const hand = felt && felt.m === m.id && felt.i === i;
        body += `<g class="mx-fuse${cut ? " cut" : ""}${hand ? " felt" : ""}" data-a="cut" data-i="${i}">
          <rect class="mx-hit" x="${x - 20}" y="30" width="40" height="154"/>
          <rect class="mx-cap" x="${x - 13}" y="46" width="26" height="18" rx="3"/><rect class="mx-cap" x="${x - 13}" y="150" width="26" height="18" rx="3"/>
          ${cut ? `<path class="mx-stub" d="M${x - 9} 64 l5 22 l6 -9 l4 14" /><path class="mx-stub" d="M${x - 8} 150 l6 -18 l5 8 l5 -12"/>`
                : `<rect class="mx-glass" x="${x - 11}" y="62" width="22" height="90" rx="9" style="fill:${c}"/>${!blind && PATTERN[(m.cols || [])[i]] ? `<rect x="${x - 11}" y="62" width="22" height="90" rx="9" fill="url(#${PATTERN[m.cols[i]]})"/>` : ""}<rect class="mx-shine" x="${x - 6}" y="68" width="4" height="76" rx="2"/>${blind ? "" : tag((m.cols || [])[i], x, 113)}`}
          <text class="mx-num" x="${x}" y="196">${i + 1}</text></g>`;
      }
    } else if (m.type === "valve") {
      const ang = (m.pos || 0) * 36;
      const lit = !blind && m.colour ? COL[m.colour] : "#2a2c31";
      body += `<g class="mx-gauge"><circle cx="82" cy="96" r="58" class="mx-bezel"/><circle cx="82" cy="96" r="49" class="mx-face${blind ? " blank" : ""}"/>
        <circle cx="82" cy="70" r="11" style="fill:${lit}" class="mx-lamp${blind ? "" : " on"}"/>${blind ? "" : tag(m.colour, 82, 75, 13)}
        <rect x="56" y="98" width="52" height="34" rx="5" class="mx-lcd"/><text x="82" y="125" class="mx-lcdt">${blind ? "" : esc(m.number ?? "")}</text></g>
        <g class="mx-wheel" style="transform:rotate(${ang}deg);transform-origin:226px 88px"><circle cx="226" cy="88" r="52" class="mx-rim"/>
          ${[0, 60, 120].map(a => `<rect x="222" y="40" width="8" height="96" rx="3" class="mx-spoke" transform="rotate(${a} 226 88)"/>`).join("")}
          <circle cx="226" cy="88" r="12" class="mx-hub"/><circle cx="226" cy="42" r="6" class="mx-knob"/></g>
        ${Array.from({ length: 10 }, (_, i) => { const a = (i * 36 - 90) * Math.PI / 180; return `<circle cx="${(226 + Math.cos(a) * 62).toFixed(1)}" cy="${(88 + Math.sin(a) * 62).toFixed(1)}" r="2.6" class="mx-tickmark${i === 0 ? " zero" : ""}"/>`; }).join("")}
        <g class="mx-btn" data-a="turn" data-i="-1"><rect x="160" y="160" width="56" height="34" rx="8"/><text x="188" y="183">◀</text></g>
        <g class="mx-btn" data-a="turn" data-i="1"><rect x="236" y="160" width="56" height="34" rx="8"/><text x="264" y="183">▶</text></g>
        <g class="mx-btn lock" data-a="lock"><rect x="30" y="160" width="104" height="34" rx="8"/><text x="82" y="183">LOCK</text></g>`;
    } else if (m.type === "chimes") {
      body += `<g class="mx-grille">${Array.from({ length: 5 }, (_, i) => `<rect x="120" y="${24 + i * 9}" width="80" height="4" rx="2"/>`).join("")}</g>`;
      for (let i = 0; i < 3; i++) body += `<circle class="mx-pin${i < (m.progress || 0) ? " on" : ""}" cx="${232 + i * 20}" cy="40" r="6"/>`;
      for (let i = 0; i < 4; i++) {
        const x = 22 + i * 72, sym = !blind && m.keys ? m.keys[i] : null;
        body += `<g class="mx-key" data-a="press" data-i="${i}" data-k="${i}"><rect x="${x}" y="84" width="62" height="92" rx="10"/>
          ${sym ? shapeSvg(sym, 40, "#f2efe9", x + 11, 110) : ""}</g>`;
      }
    } else if (m.type === "lamp") {
      body += `<circle cx="160" cy="58" r="40" class="mx-bulb" data-lamp="${idx}"/><circle cx="160" cy="58" r="46" class="mx-cage"/><text class="mx-cb mx-bulbtag" x="160" y="70" data-lamptag="${idx}"></text>`;
      (m.switches || []).forEach((up, i) => {
        const x = 50 + i * 70;
        body += `<g class="mx-switch${up ? " up" : ""}" data-a="flip" data-i="${i}"><rect class="mx-hit" x="${x - 26}" y="112" width="52" height="84"/>
          <rect x="${x - 18}" y="122" width="36" height="66" rx="8" class="mx-plate"/><rect x="${x - 6}" y="${up ? 124 : 152}" width="12" height="34" rx="5" class="mx-toggle"/>
          <text class="mx-num" x="${x}" y="206">${i + 1}</text></g>`;
      });
      body += `<g class="mx-btn send" data-a="send"><rect x="244" y="134" width="64" height="44" rx="10"/><text x="276" y="162">SEND</text></g>`;
    } else if (m.type === "rattle") {
      body += `<rect x="40" y="30" width="240" height="150" rx="14" class="mx-crate"/>
        ${Array.from({ length: 6 }, (_, i) => `<rect x="62" y="${48 + i * 10}" width="60" height="4" rx="2" class="mx-slot"/>`).join("")}
        <g class="mx-big" data-a="buzz"><circle cx="200" cy="104" r="50" class="mx-bigring"/><circle cx="200" cy="100" r="40" class="mx-bigtop${blind ? " blind" : ""}"/></g>
        <g class="mx-presses">${Array.from({ length: Math.min(9, m.presses || 0) }, (_, i) => `<circle cx="${64 + i * 12}" cy="150" r="4"/>`).join("")}</g>`;
    }
    else body += moreModuleSvg(m, blind);
    return `<svg viewBox="0 0 320 214" class="mx-svg">${blind ? "" : PATTERN_DEFS}${body}${led}${solvedStamp}</svg>`;
  }
  /** The Dec 30 modules: gauges, lever bank, plug board, steam whistle, code panel, telegraph. */
  function moreModuleSvg(m, blind) {
    let body = "";
    if (m.type === "gauges") {
      for (let i = 0; i < 3; i++) {
        const cx = 58 + i * 102, z = !blind && m.zones ? m.zones[i] : null, n = !blind && m.nums ? m.nums[i] : null;
        const vented = (m.vented || []).includes(i);
        // the zone is an arc across the top of the dial; the needle points into it
        const zc = z ? COL[z] : "#45484f";
        body += `<circle cx="${cx}" cy="82" r="42" class="mx-bezel"/><circle cx="${cx}" cy="82" r="35" class="mx-face${blind ? " blank" : ""}"/>
          <path d="M${cx - 27} 68 A 30 30 0 0 1 ${cx + 27} 68" fill="none" stroke="${zc}" stroke-width="9"/>${!blind && z === "blue" ? `<path d="M${cx - 27} 68 A 30 30 0 0 1 ${cx + 27} 68" fill="none" stroke="url(#mxpStripe)" stroke-width="9"/>` : ""}
          ${z ? `<line x1="${cx}" y1="82" x2="${cx + (z === "green" ? -16 : z === "red" ? 16 : 0)}" y2="${z === "blue" ? 52 : 56}" stroke="#222" stroke-width="3" stroke-linecap="round"/>` : ""}
          <circle cx="${cx}" cy="82" r="4" fill="#222"/>${z ? `<text class="mx-cb" x="${cx}" y="108" style="fill:#2b2214;font-size:14px">${LETTER[z]}</text>` : ""}
          ${n ? `<rect x="${cx - 13}" y="132" width="26" height="22" rx="4" class="mx-lcd"/><text x="${cx}" y="149" class="mx-lcdt" style="font-size:17px">${n}</text>` : ""}
          <g class="mx-btn${vented ? " done" : ""}" data-a="vent" data-i="${i}"><rect x="${cx - 32}" y="166" width="64" height="32" rx="8"/><text x="${cx}" y="188" style="font-size:13px">VENT</text></g>`;
      }
    } else if (m.type === "levers") {
      for (let i = 0; i < 4; i++) {
        const x = 52 + i * 72, down = (m.pulled || []).includes(i), n = !blind && m.nums ? m.nums[i] : null;
        body += `<g class="mx-lever${down ? " down" : ""}" data-a="pull" data-i="${i}"><rect class="mx-hit" x="${x - 30}" y="20" width="60" height="186"/>
          <rect x="${x - 14}" y="40" width="28" height="140" rx="10" class="mx-plate"/>
          <rect x="${x - 4}" y="${down ? 108 : 52}" width="8" height="62" rx="4" class="mx-arm"/><circle cx="${x}" cy="${down ? 170 : 50}" r="14" class="mx-ball"/>
          ${n ? `<rect x="${x - 15}" y="186" width="30" height="22" rx="4" class="mx-tagplate"/><text x="${x}" y="203" class="mx-tagnum">${n}</text>` : ""}</g>`;
      }
    } else if (m.type === "plugs") {
      const plugged = m.plugged || {};
      for (let j = 0; j < 3; j++) {
        const x = 60 + j * 100, sym = !blind && m.sockets ? m.sockets[j] : null;
        const full = Object.values(plugged).includes(j);
        const sel = felt && felt.m === m.id && felt.kind === "plug";
        body += `<g class="mx-socket${sel ? " ready" : ""}" data-a="plug" data-j="${j}"><circle cx="${x}" cy="56" r="30" class="mx-sockring"/><circle cx="${x}" cy="56" r="14" class="mx-hole${full ? " full" : ""}"/>
          ${sym ? shapeSvg(sym, 24, "#f2efe9", x - 12, 92) : ""}</g>`;
      }
      for (let i = 0; i < 3; i++) {
        const x = 60 + i * 100, col = !blind && m.cables ? m.cables[i] : null, at = plugged[i];
        const c = col ? COL[col] : GREY, hand = felt && felt.m === m.id && felt.i === i;
        if (at !== undefined) {
          const tx = 60 + at * 100;
          body += `<path d="M${x} 205 C ${x} 150, ${tx} 120, ${tx} 70" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round" class="mx-cable"/>`;
        } else {
          body += `<g class="mx-plug${hand ? " felt" : ""}" data-a="cable" data-i="${i}"><rect class="mx-hit" x="${x - 26}" y="124" width="52" height="88"/>
            <path d="M${x} 210 C ${x - 10} 190, ${x + 10} 170, ${x} 150" fill="none" stroke="${c}" stroke-width="9" stroke-linecap="round" class="mx-cable"/>
            <rect x="${x - 10}" y="130" width="20" height="24" rx="4" fill="${c}" class="mx-plughead"/>${col ? tag(col, x, 147, 12) : ""}</g>`;
        }
      }
    } else if (m.type === "whistle") {
      const ang = (m.pos || 0) * 40 - 140;
      body += `<rect x="40" y="26" width="46" height="120" rx="20" class="mx-brass"/><rect x="50" y="20" width="26" height="22" rx="4" class="mx-brass"/>
        ${Array.from({ length: 4 }, (_, i) => `<rect x="${44}" y="${60 + i * 18}" width="38" height="4" rx="2" fill="#7a5a22"/>`).join("")}
        <circle cx="200" cy="96" r="58" class="mx-bezel"/><circle cx="200" cy="96" r="48" class="mx-face blank"/>
        ${Array.from({ length: 8 }, (_, i) => { const a = (i * 40 - 140 - 90) * Math.PI / 180; return `<circle cx="${(200 + Math.cos(a) * 40).toFixed(1)}" cy="${(96 + Math.sin(a) * 40).toFixed(1)}" r="3" class="mx-tickmark${i === 0 ? " zero" : ""}"/>`; }).join("")}
        <g style="transform:rotate(${ang}deg);transform-origin:200px 96px" class="mx-wheel"><rect x="194" y="60" width="12" height="44" rx="5" class="mx-knob2"/><circle cx="200" cy="96" r="18" class="mx-hub"/></g>
        <g class="mx-btn" data-a="turn" data-i="-1"><rect x="120" y="164" width="56" height="34" rx="8"/><text x="148" y="187">◀</text></g>
        <g class="mx-btn" data-a="turn" data-i="1"><rect x="226" y="164" width="56" height="34" rx="8"/><text x="254" y="187">▶</text></g>
        <g class="mx-btn send" data-a="set"><rect x="30" y="164" width="72" height="34" rx="8"/><text x="66" y="187" style="font-size:15px">SET</text></g>`;
    } else if (m.type === "keypad") {
      if (!blind && m.serial) body += `<rect x="196" y="22" width="110" height="40" rx="6" class="mx-brassplate"/><text x="251" y="50" class="mx-serial">${m.serial.join("")}</text>`;
      else body += `<rect x="196" y="22" width="110" height="40" rx="6" class="mx-brassplate"/>`;
      for (let i = 0; i < 3; i++) body += `<circle class="mx-pin${i < (m.progress || 0) ? " on" : ""}" cx="${220 + i * 30}" cy="86" r="7"/>`;
      for (let i = 0; i < 9; i++) {
        const x = 26 + (i % 3) * 56, y = 18 + Math.floor(i / 3) * 62, d = !blind && m.keys ? m.keys[i] : "";
        body += `<g class="mx-pad9" data-a="press" data-i="${i}" data-k="${i}"><rect x="${x}" y="${y}" width="48" height="54" rx="8"/><text x="${x + 24}" y="${y + 36}">${d}</text></g>`;
      }
    } else if (m.type === "telegraph") {
      body += `<rect x="30" y="30" width="120" height="70" rx="10" class="mx-wood"/><rect x="60" y="52" width="70" height="12" rx="6" class="mx-brass"/><circle cx="128" cy="58" r="10" class="mx-ball"/>
        <rect x="170" y="34" width="120" height="58" rx="8" class="mx-grillebox"/>${Array.from({ length: 4 }, (_, i) => `<rect x="182" y="${44 + i * 11}" width="96" height="5" rx="2" fill="#0e0f12"/>`).join("")}`;
      for (let i = 0; i < 4; i++) {
        const x = 42 + i * 66;
        body += `<g class="mx-btn" data-a="press" data-i="${i}" data-k="${i}"><rect x="${x}" y="128" width="54" height="60" rx="10"/><text x="${x + 27}" y="166" style="font-size:22px">${i + 1}</text></g>`;
      }
    }
    return body;
  }
  let machineSig = "";
  function drawMachine() {
    const mods = st.modules || [];
    const sig = JSON.stringify([mods, blindView(), felt, role()]);
    if (sig === machineSig) return;
    machineSig = sig;
    const cls = mods.length >= 5 ? "five" : mods.length === 4 ? "four" : mods.length === 3 ? "three" : "few";
    const host = el.stage.querySelector(".mx-machinebox");
    if (!host) return;
    let box = host.querySelector(".mx-kettle");
    if (!box) {
      host.innerHTML = `<div class="mx-kettle"><div class="mx-pipe l"></div><div class="mx-pipe r"></div>
        <div class="mx-plateh"><span>THE KETTLE</span><b class="mx-nixie"></b></div><div class="mx-bays"></div></div>`;
      box = host.querySelector(".mx-kettle");
    }
    box.classList.toggle("blind", blindView());
    box.classList.toggle("hands", hasHands());
    const bays = box.querySelector(".mx-bays");
    bays.className = "mx-bays " + cls;
    bays.innerHTML = mods.map((m, i) => `<article class="mx-bay${m.solved ? " solved" : ""}" data-m="${esc(m.id)}" data-type="${m.type}">
      <header>${esc(m.name)}${mods.filter(x => x.type === m.type).length > 1 ? ` <span>${"ABCDE"[mods.filter(x => x.type === m.type).indexOf(m)]}</span>` : ""}</header>${moduleSvg(m, i)}</article>`).join("");
    if (hasHands()) bays.querySelectorAll("[data-a]").forEach(g => g.addEventListener("click", onControl));
  }
  function onControl(e) {
    if (st.phase !== "play") return;
    const g = e.currentTarget, bay = g.closest(".mx-bay");
    if (!bay || bay.classList.contains("solved")) return;
    const m = bay.dataset.m, a = g.dataset.a, i = +(g.dataset.i || 0);
    if (a === "cable") {                     // plug board: pick a cable up, then click the socket it goes in
      felt = { m, i, kind: "plug" };
      if (audio) audio.play("click", { pan: 0 });
      machineSig = ""; drawMachine(); return;
    }
    if (a === "plug") {
      if (!felt || felt.m !== m || felt.kind !== "plug") return;
      const j = +g.dataset.j, ci = felt.i;
      felt = null;
      api.send("act", { m, a: "plug", i: ci, j });
      return;
    }
    if (a === "cut") {                       // a hand on the fuse first; the second click pulls it
      if (!felt || felt.m !== m || felt.i !== i) { felt = { m, i }; if (audio) audio.play("click", { pan: 0 }); machineSig = ""; drawMachine(); return; }
      felt = null;
    }
    send(a, m, i);
  }

  // ---- The manual (mute, practice, watchers) -----------------------------------------------------------------------
  function manualHtml() {
    const M = st.manual;
    if (!M) return "";
    const tabs = Object.keys(M).map(k => `<button type="button" class="mx-tab${k === manualTab ? " on" : ""}" data-tab="${k}">${esc(M[k].title)}</button>`).join("");
    const P = M[manualTab];
    const pages = P.pages.map(pg => {
      let inner = "";
      if (pg.notes) {
        const y = { low: 34, mid: 22, high: 10 };
        inner += `<div class="mx-tunerow"><svg viewBox="0 0 90 44" class="mx-staff">${[10, 22, 34].map(v => `<line x1="0" x2="90" y1="${v}" y2="${v}"/>`).join("")}
          ${pg.notes.map((n, i) => `<circle cx="${16 + i * 28}" cy="${y[n]}" r="6"/>`).join("")}</svg>
          <button type="button" class="btn mx-listen" data-tune="${esc(pg.notes.join(","))}">Listen</button></div>`;
        inner += `<p class="mx-press">${pg.symbols.map(sy => `<span>${shapeSvg(sy, 26)}<small>${sy}</small></span>`).join("<i>then</i>")}</p>`;
      } else if (pg.kind === "plugs") {
        inner += `<table class="mx-table"><tr><th>Socket shape</th><th>Cable</th></tr>${pg.table.map(([sym, col]) =>
          `<tr><td>${shapeSvg(sym, 22)} <small>${esc(sym)}</small></td><td><i class="mx-swatch" style="background:${COL[col]};color:${INK[col] || "#fff"}">${LETTER[col]}</i> ${esc(col)}</td></tr>`).join("")}</table>`;
      } else if (pg.kind === "morse") {
        inner += `<table class="mx-table"><tr><th>Letter</th><th>Beeps</th><th>Press</th><th></th></tr>${pg.table.map(([l, mo, b]) =>
          `<tr><td><b>${esc(l)}</b></td><td>${[...mo].map(c => `<i class="mx-bz ${c === "-" ? "l" : "s"}"></i>`).join("")}</td><td><b>${b}</b></td><td><button type="button" class="btn mx-listen" data-morse="${esc(mo)}">Listen</button></td></tr>`).join("")}</table>`;
      } else if (pg.table) {
        inner += `<table class="mx-table"><tr><th>Buzzes</th><th>Press</th><th></th></tr>${pg.table.map(([txt, n, pat]) =>
          `<tr><td>${[...pat].map(c => `<i class="mx-bz ${c}"></i>`).join("")} <small>${esc(txt)}</small></td><td><b>${n}</b></td><td><button type="button" class="btn mx-listen" data-rattle="${pat}">Listen</button></td></tr>`).join("")}</table>`;
      } else {
        inner += `<ol class="mx-rules">${pg.rules.map(r => `<li>${esc(r)}</li>`).join("")}</ol>`;
      }
      return `<section class="mx-page"><h4>${esc(pg.head)}</h4>${inner}</section>`;
    }).join("");
    return `<div class="mx-manual"><nav class="mx-tabs">${tabs}</nav><div class="mx-book"><header><h3>${esc(P.title)}</h3><p>${esc(P.look)}</p></header>
      <div class="mx-pages">${pages}</div><p class="mx-tip">${esc(P.tip)}</p></div></div>`;
  }
  function wireManual(box) {
    box.querySelectorAll(".mx-tab").forEach(b => b.addEventListener("click", () => { manualTab = b.dataset.tab; drawStage(true); }));
    box.querySelectorAll("[data-tune]").forEach(b => b.addEventListener("click", () => audio && audio.tune(b.dataset.tune.split(","))));
    box.querySelectorAll("[data-rattle]").forEach(b => b.addEventListener("click", () => audio && audio.rattle(b.dataset.rattle)));
    box.querySelectorAll("[data-morse]").forEach(b => b.addEventListener("click", () => audio && audio.morse(b.dataset.morse)));
  }

  // ---- Side panel: the mute's signal pad, the deaf's signal feed --------------------------------------------------
  function drawSide() {
    const r = role();
    if (r === "mute") {
      if (el.side.querySelector(".mx-pad")) return;
      const btn = (g, inner, cls = "") => `<button type="button" class="mx-sig ${cls}" data-g="${g}">${inner}</button>`;
      el.side.innerHTML = `<div class="mx-pad"><h4>Sign to the deaf player</h4>
        <div class="mx-padrow nums">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => btn("num:" + n, n)).join("")}</div>
        <div class="mx-padrow">${btn("yes", "Yes", "w")}${btn("no", "No", "w")}${btn("wait", "Wait", "w")}${btn("again", "Again", "w")}${btn("done", "Done", "w")}</div>
        <div class="mx-padrow">${btn("first", "First", "w")}${btn("middle", "Middle", "w")}${btn("last", "Last", "w")}${btn("up", "↑")}${btn("down", "↓")}${btn("left", "←")}${btn("right", "→")}</div>
        <div class="mx-padrow">${SHAPE_NAMES.map(s => btn("sym:" + s, shapeSvg(s, 24))).join("")}</div>
        <div class="mx-padrow">${["red", "blue", "pink", "white", "black", "green"].map(c => btn("col:" + c, `<i style="background:${COL[c]};color:${INK[c] || "#fff"}">${LETTER[c]}</i>`, "c")).join("")}</div>
        <h4>Knock for the blind player</h4>
        <button type="button" class="btn primary mx-knock">Knock (Space)</button>
        <p class="mx-padtip">Keys 1-9 sign numbers, Y yes, N no. Knock a number: three knocks = 3.</p></div>`;
      el.side.querySelectorAll(".mx-sig").forEach(b => b.addEventListener("click", () => sign(b.dataset.g, b)));
      el.side.querySelector(".mx-knock").addEventListener("click", knock);
      return;
    }
    if (r === "deaf" || r === null) {
      const now = performance.now();
      const live = sigs.filter(x => now - x.at < 12000);
      el.side.innerHTML = `<div class="mx-feed"><h4>The mute is signing</h4>${live.length ? live.map((x, i) =>
        `<div class="mx-gcard${i === 0 ? " new" : ""}" style="opacity:${Math.max(0.25, 1 - (now - x.at) / 12000)}">${gestureHtml(x.g)}</div>`).join("")
        : `<p class="mx-empty">Watch here for hand signals: numbers, shapes, colours, yes and no.</p>`}</div>`;
      return;
    }
    if (r === "blind") {
      el.side.innerHTML = `<div class="mx-feel"><h4>Your hands</h4><ul>
        <li><b>Fuses:</b> click a fuse to put your hand on it, click it again to pull it.</li>
        <li><b>Valve:</b> ◀ ▶ turn it one click at a time. Count the clicks, then LOCK.</li>
        <li><b>Chime keys:</b> press them in the order you're told.</li>
        <li><b>Switches:</b> click to flip, then SEND.</li>
        <li><b>Rattle box:</b> press the big button the number of times you're told, then wait.</li>
        <li><b>Gauges:</b> VENT the one you're told. <b>Levers:</b> pull them in the order you're told.</li>
        <li><b>Plug board:</b> click a cable, then the socket it goes in.</li>
        <li><b>Steam whistle:</b> turn it until it sounds like the hum, then SET. You can do this one by ear.</li>
        <li><b>Code panel:</b> the keys are jumbled; press the ones you're told. <b>Telegraph:</b> press the button you're told.</li></ul>
        <p>Knocks come from the mute. Say out loud what you hear: tunes go up or down, buzzes are short or long.</p></div>`;
      return;
    }
    el.side.innerHTML = "";
  }
  let lastSign = 0;
  function sign(g, b) {
    if (performance.now() - lastSign < 150) return;
    lastSign = performance.now();
    socket.emit("live", { t: "sig", g });
    if (b) { b.classList.add("sent"); setTimeout(() => b.classList.remove("sent"), 300); }
  }
  function knock() {
    socket.emit("live", { t: "knock" });
    if (audio) audio.play("knock");
    knockMark();
  }
  function knockMark() {
    const k = document.createElement("div");
    k.className = "mx-knockmark";
    el.box.appendChild(k);
    setTimeout(() => k.remove(), 600);
  }
  function onKey(e) {
    if (!started || e.repeat || e.target.closest("input, textarea")) return;
    if (role() === "mute") {
      if (/^[1-9]$/.test(e.key)) sign("num:" + e.key);
      else if (e.key === "y" || e.key === "Y") sign("yes");
      else if (e.key === "n" || e.key === "N") sign("no");
      else if (e.code === "Space") { e.preventDefault(); knock(); }
    }
  }
  addEventListener("keydown", onKey);

  // ---- Stage: what fills the middle (the machine, the manual, or both side by side) -----------------------------------
  let stageMode = "";
  function drawStage(force) {
    const r = role();
    const mode = r === "mute" ? "manual" : (r === "all" || r === null) ? "both" : "machine";
    if (mode !== stageMode) {
      stageMode = mode;
      machineSig = "";
      el.box.dataset.mode = mode;
      el.stage.innerHTML = (mode !== "manual" ? `<div class="mx-machinebox"></div>` : "") +
        (mode !== "machine" ? `<div class="mx-manualbox">${mode === "manual" ? `<p class="mx-roomnote">You can't see the machine from the manual desk. Listen to it, and to the blind player.</p>` : ""}<div class="mx-mantext"></div></div>` : "");
      force = true;
    }
    if (mode !== "manual") drawMachine();
    const mt = el.stage.querySelector(".mx-mantext");
    if (mt && (force || !mt.innerHTML)) { mt.innerHTML = manualHtml(); wireManual(mt); }
  }

  // ---- Round cards: brief / clear / boom ----------------------------------------------------------------------------
  let cardKey = "";
  function drawCard() {
    const ph = st.phase;
    const key = [ph, st.round, st.attempt].join(":");
    if (!["brief", "clear", "boom"].includes(ph)) { el.card.hidden = true; cardKey = ""; return; }
    if (key === cardKey) return;
    cardKey = key;
    el.card.hidden = false;
    el.card.className = "mx-card " + ph;
    const n = st.moduleCount || 0;
    if (ph === "brief") {
      el.card.innerHTML = `<div><p class="sl-kicker">${st.booms && st.attempt > 1 ? "Again, new machine" : "Next machine"}</p><h2>Round ${st.round}${st.rounds ? ` of ${st.rounds}` : ""}</h2>
        <p>${n} modules · ${clockText(st.clock || 0)} on the clock · ${st.maxStrikes} mistake${st.maxStrikes === 1 ? "" : "s"} allowed</p>
        ${(st.round || 0) >= 3 ? `<p class="mx-warn">Watch out: the power cuts out sometimes${st.round >= 4 ? ", and steam drowns out the machine" : ""}.</p>` : ""}<b class="mx-count"></b></div>`;
      speak(`Round ${st.round}. ${n} modules.`);
    } else if (ph === "clear") {
      el.card.innerHTML = `<div><p class="sl-kicker">Round ${st.round}</p><h2>Defused!</h2><p>${st.rounds && st.round >= st.rounds ? "That's the shift done." : "Next round has one more module."}</p></div>`;
      speak("Defused!");
    } else {
      el.card.innerHTML = `<div><p class="sl-kicker">Round ${st.round}</p><h2>BOOM</h2><p>${esc(st.boomWhy || "")} Same round again with a new machine.</p></div>`;
      speak("Boom. " + (st.boomWhy || ""));
    }
  }
  /** the blind can't read the cards: say them (blind and practice only) */
  function speak(text) {
    if (role() !== "blind" || !started || !window.speechSynthesis) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.05; speechSynthesis.speak(u); } catch { /* no voices */ }
  }

  // ---- Events: one-shot sounds and flashes ----------------------------------------------------------------------------
  function events() {
    const evs = st.ev || [];
    const top = evs.length ? evs[evs.length - 1].n : 0;
    if (lastEv === null) { lastEv = top; return; }
    for (const e of evs) {
      if (e.n <= lastEv || !e.s) continue;
      const mi = (st.modules || []).findIndex(m => m.id === e.m);
      const pan = mi < 0 ? 0 : ((mi % 3) - 1) * 0.5;
      if (audio) {
        if (e.s === "key") audio.key(e.sym, pan);
        else if (e.s === "whistle") audio.whistle(e.pos, pan);
        else if (e.s === "steam") audio.hiss(7);
        else audio.play(e.s, { pan });
      }
      if (e.s === "strike") { flash("bad"); speak("Mistake"); }
      if (e.s === "boom") flash("boom");
      if (e.s === "solved") flash("good");
      if (e.s === "keylit" || e.s === "beep") litKey(e.m, e.i);
      if (e.s === "dark" && role() === "deaf") toast("The power's out!");
      if (e.s === "steam" && hears()) toast("Steam! You can't hear the machine for a moment.");
      if (e.s === "cut" && felt && felt.m === e.m) felt = null;
    }
    lastEv = Math.max(lastEv, top);
  }
  function flash(kind) {
    el.flash.className = "mx-flash " + kind + (role() === "blind" ? " blindfx" : "");
    void el.flash.offsetWidth;
    el.flash.classList.add("go");
    if (kind === "bad" || kind === "boom") shakeUntil = performance.now() + (kind === "boom" ? 900 : 350);
  }
  function litKey(m, i) {
    const k = el.stage.querySelector(`.mx-bay[data-m="${m}"] [data-k="${i}"]`);
    if (k) { k.classList.add("lit"); setTimeout(() => k.classList.remove("lit"), 350); }
  }
  function toast(text) {
    const t = document.createElement("div");
    t.className = "mx-toast";
    t.textContent = text;
    el.box.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  // ---- Machine sound clues: chime tunes and rattles take turns, for the people who can hear -----------------------
  let clueAt = 0, clueI = 0;
  function clues(now) {
    if (!audio || st.phase !== "play" || st.steam) return;
    if (now < clueAt) return;
    const list = (st.modules || st.sounds || []).filter(m => !m.solved && (m.notes || m.pattern || m.hum || m.morse));
    if (!list.length) { clueAt = now + 1000; return; }
    const m = list[clueI % list.length];
    clueI++;
    const mi = (st.modules || []).findIndex(x => x.id === m.id);
    const pan = mi < 0 ? 0 : ((mi % 3) - 1) * 0.5;
    const secs = m.notes ? audio.tune(m.notes, pan) : m.pattern ? audio.rattle(m.pattern, pan) : m.hum ? audio.hum(m.hum, pan) : audio.morse(m.morse, pan);
    const bay = el.stage.querySelector(`.mx-bay[data-m="${m.id}"]`);
    if (bay && role() === "blind") { bay.classList.add("sounding"); setTimeout(() => bay.classList.remove("sounding"), secs * 1000); }
    clueAt = now + (secs + (clueI % list.length === 0 ? 3.2 : 1.6)) * 1000;
  }

  // ---- Every frame: clock, ticking, lamp flashes, talking rings, shakes ------------------------------------------------
  let lastTickSec = -1, raf = 0, lastFrame = performance.now(), lastSync = 0;
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    const t = timeLeft();
    const urgent = st.phase === "play" && t < 30;
    const showDigits = role() !== "blind";
    el.clock.innerHTML = `<b class="${urgent ? "urgent" : ""}">${showDigits ? clockText(t) : "· · ·"}</b><small>${showDigits ? "on the clock" : "listen to the ticking"}</small>`;
    const nix = el.stage.querySelector(".mx-nixie");
    if (nix) nix.textContent = blindView() ? "" : clockText(t);
    if (st.phase === "play" && audio) {
      const sec = Math.ceil(t * (urgent ? 2 : 1));
      if (sec !== lastTickSec) { lastTickSec = sec; audio.play("tick", { urgent }); }
    }
    if (st.phase === "brief") { const c = el.card.querySelector(".mx-count"); if (c) c.textContent = Math.max(1, Math.ceil(5 - (st.tPhase || 0) - (now - recvAt) / 1000)); }
    clues(now);
    // lamp: three flashes then a pause, over and over (deaf / practice / watchers only: the blind get no seq)
    const cyc = 3 * 0.9 + 1.6, ph = (now / 1000) % cyc;
    el.stage.querySelectorAll(".mx-bulb").forEach(b => {
      const m = (st.modules || [])[+b.dataset.lamp];
      let c = null;
      if (m && m.seq && !m.solved && st.phase === "play") { const k = Math.floor(ph / 0.9); if (k < 3 && ph % 0.9 < 0.62) c = COL[m.seq[k]]; }
      b.style.fill = c || "";
      b.classList.toggle("on", !!c);
      const lt = b.parentNode.querySelector(`[data-lamptag="${b.dataset.lamp}"]`);
      if (lt) {
        const k = Math.floor(ph / 0.9), col = c && m ? m.seq[k] : null;
        lt.textContent = col ? LETTER[col] : "";
        lt.style.fill = INK[col] || "#fff";
      }
    });
    // talking rings
    if (voice) {
      el.team.querySelectorAll(".mx-mate").forEach(b => {
        const id = b.dataset.id;
        const lv = id === st.you ? voice.level : voice.levelOf(id);
        b.style.setProperty("--talk", Math.min(1, lv * 1.4).toFixed(2));
      });
      voice.update({ x: 0, z: 0, yaw: 0 }, () => ({ x: 0, z: 0 }), dt);
      if (now - lastSync > 1500) { lastSync = now; voice.sync(teamIds()); }
    }
    el.box.classList.toggle("shake", now < shakeUntil);
    if (role() === "deaf" && sigs.length && now - sigs[sigs.length - 1].at > 12000) { sigs.pop(); drawSide(); }
  }
  raf = requestAnimationFrame(frame);

  // ---- Updates ----------------------------------------------------------------------------------------------------
  function render() {
    el.box.dataset.role = role() || "watch";
    el.box.classList.toggle("dark", !!st.dark);
    el.box.classList.toggle("steam", !!st.steam);
    drawTeam();
    drawRound();
    drawStage();
    drawSide();
    drawCard();
    events();
  }
  function update(s) {
    const oldRole = role();
    st = s;
    recvAt = performance.now();
    if (started && oldRole !== role()) { if (voice) voice.stop(); voice = null; startVoice(); stageMode = ""; el.side.innerHTML = ""; }
    render();
  }
  showGate();
  update(st);

  // test hook (the browser test reads it)
  window.__senseless = { get st() { return st; }, get hasAudio() { return !!audio; }, send, sign, knock, get voice() { return voice; }, get started() { return started; } };

  return {
    update,
    unmount() {
      alive = false;
      cancelAnimationFrame(raf);
      socket.off("live", onLive);
      removeEventListener("keydown", onKey);
      if (voice) voice.stop();
      if (audio) audio.stop();
      try { speechSynthesis.cancel(); } catch { /* none */ }
      root.innerHTML = "";
    },
  };
}

/** The end-of-shift card in the lobby (senseless.js): rounds, time, explosions, who did what. */
export function resultsHtml(s) {
  const splits = s.splits || [];
  const won = s.phase === "won";
  const fmt = t => { t = Math.round(t || 0); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  const team = Object.entries(s.roleOf || {}).map(([id, r]) => ({ r, name: (s.names || {})[id] || ((s.players || []).find(p => p.id === id) || {}).name || "Player" }));
  const clean = splits.filter(x => !x.strikes).length;
  return `<section class="sl-results ${won ? "won" : ""}" aria-label="Results">
    <p class="sl-kicker">${won ? "Shift done" : "Shift over"}</p>
    <h2>${esc(s.result || (won ? "The Kettle held" : "Shift over"))}</h2>
    <div class="sl-stats">
      <div><b>${splits.length}${s.rounds ? `<span>/${s.rounds}</span>` : ""}</b><small>rounds defused</small></div>
      <div><b>${fmt(s.tTotal)}</b><small>defusing time</small></div>
      <div><b>${s.booms || 0}</b><small>explosions</small></div>
      <div><b>${clean}</b><small>rounds with no mistakes</small></div>
    </div>
    ${team.length ? `<div class="sl-res-team">${team.map(x => `<div style="--rc:${(ROLES[x.r] || {}).color || "#8a8f98"}">${ROLES[x.r] ? roleBadge(x.r, 34) : ""}<b>${esc(x.name)}</b><small>${esc(ROLES[x.r] ? ROLES[x.r].name : "Practice")}</small></div>`).join("")}</div>` : ""}
    ${splits.length ? `<ol class="sl-splits">${splits.map(x => `<li><span>Round ${x.round}</span><i style="--w:${Math.min(100, (x.took || 0) / 4).toFixed(1)}%"></i><b>${fmt(x.took)}</b>${x.strikes ? `<em>${x.strikes} mistake${x.strikes === 1 ? "" : "s"}</em>` : `<em class="pb">clean</em>`}</li>`).join("")}</ol>` : ""}
  </section>`;
}
