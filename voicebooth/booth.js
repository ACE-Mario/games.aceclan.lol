// ACE Voice Booth page (server side: server/voicebooth.py).
//
// The flow, one line at a time, like recording in Dub Off:
//   1. Pick a game on the left. Its lines come from <game>/voice/howto.json ("How to play") and voice/lines.json
//      (the game's own lines, written by whoever built the game). Each line shows its text and its context: which
//      game, the mood, and when the game plays it.
//   2. Record (Space), stop (Space), listen back (P), retake as often as you like.
//   3. Keep (Enter): the take goes to the games server on the PC, which turns it into the Clammy voice with
//      ElevenLabs (Jerry's settings) and saves it as <game>/voice/<id>.ogg. The page moves to the next line while
//      that happens; the line's dot turns green when the Clammy version is ready (C plays it).
//   4. Publish (top right) commits the finished lines to the site, so games.aceclan.lol plays them too.
//
// The mic is Dub Off's (party/dub/engine.js DubEngine.Mic: AudioWorklet tap, boost, headphones option), with the
// same saved settings (localStorage "ace-dub-mic"). Sign-in is the admin page's: an admin token in this tab's
// sessionStorage ("ace-admin-token"), or nothing at all when the page is opened on the PC (localhost:5050).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const E = window.DubEngine;
  const SERVER = AceLive.SERVER;
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
  };
  const ss = {
    get: k => { try { return sessionStorage.getItem(k) || ""; } catch { return ""; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* storage blocked */ } },
  };
  const token = () => ss.get("ace-admin-token");
  const LONGEST = 6 * 60;                 // seconds a single take may run (a whole "How to play" read in one go)
  const PIECE = 40;                        // seconds: longer takes are cut at quiet moments for the voice changer

  // Mic settings shared with Dub Off, and enough memory for long takes.
  try { Object.assign(E.Mic.settings, JSON.parse(store.get("ace-dub-mic") || "{}")); } catch { /* defaults */ }
  const saveMic = () => store.set("ace-dub-mic", JSON.stringify(E.Mic.settings));
  E.Mic.keep = LONGEST + 5;

  // ---- State --------------------------------------------------------------------------------------------------
  let data = null;                          // the server's catalogue: { games: [...], unpublished, credits, ready }
  let gameId = store.get("ace-booth-game") || "";
  let setName = "";
  let index = 0;
  let filter = store.get("ace-booth-filter") || "todo";
  const takes = new Map();                  // "game/line" -> { full, rate, seconds } this visit's newest take
  let rec = null;                           // { from } while recording
  let playing = null;                       // the AudioBufferSourceNode or <audio> playing now
  let pollTimer = 0;

  const game = () => data && data.games.find(g => g.id === gameId);
  const set = () => { const g = game(); return g && (g.sets.find(s => s.name === setName) || g.sets[0]); };
  const line = () => { const s = set(); return s && s.lines[Math.min(index, s.lines.length - 1)]; };
  const key = (g, l) => `${g}/${l}`;
  const done = l => l.state === "live" || l.state === "waiting";
  const count = g => { let n = 0, d = 0; g.sets.forEach(s => s.lines.forEach(l => { n++; if (done(l)) d++; })); return { n, d }; };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function toast(text, bad) {
    const t = $("toast");
    t.textContent = text;
    t.className = "toast" + (bad ? " bad" : "");
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, bad ? 8000 : 3200);
  }
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

  // ---- Talking to the games server ------------------------------------------------------------------------------
  async function call(path, body) {
    const r = await fetch(SERVER + "/api/voicebooth/" + path, {
      method: "POST", cache: "no-store", headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ ...(body || {}), token: token() }),
    });
    if (r.status === 401) { const d = await r.json().catch(() => ({})); gate(d.why); throw new Error("signed out"); }
    return r;
  }
  async function callJson(path, body) {
    const r = await call(path, body);
    const d = await r.json().catch(() => ({ error: `The games server answered ${r.status}.` }));
    if (!r.ok) throw new Error(d.error || `The games server answered ${r.status}.`);
    return d;
  }

  function gate(why) {
    $("app").hidden = true;
    $("gate").hidden = false;
    $("gateText").textContent =
      why === "offline" ? "The games server isn't answering. It runs on the PC: start it from Jerry's PC tab or ACE Status, then try again." :
      why === "not_setup" ? "Admin sign-in isn't set up on the games server: add ADMIN_DISCORD_IDS to server/discord.env on the PC." :
      "Only the ACE host can record lines. Sign in with Discord to carry on.";
    $("gateBtn").textContent = why === "offline" ? "Try again" : "Sign in with Discord";
    $("gateBtn").href = why === "offline" ? location.pathname : "/signin/?admin=1&back=%2Fvoicebooth%2F";
  }

  async function load(quiet) {
    try {
      data = await callJson("list");
    } catch (e) {
      if (e.message !== "signed out") {
        if (!data) gate("offline");
        else if (!quiet) toast(e.message, true);
      }
      return;
    }
    $("gate").hidden = true;
    $("app").hidden = false;
    if (!game()) gameId = (data.games.find(g => count(g).d < count(g).n) || data.games[0] || {}).id || "";
    draw();
    const busy = data.games.some(g => g.sets.some(s => s.lines.some(l => l.state === "queued" || l.state === "working")));
    clearTimeout(pollTimer);
    pollTimer = setTimeout(() => load(true), busy ? 2500 : 20000);
  }

  // ---- Drawing --------------------------------------------------------------------------------------------------
  function draw() {
    drawTop();
    drawGames();
    drawBooth();
  }

  function drawTop() {
    const c = data.credits;
    $("credits").hidden = c == null;
    if (c != null) {
      $("credits").textContent = `${c.toLocaleString()} ElevenLabs credits`;
      $("credits").className = "ace-chip" + (c < 20000 ? " red" : "");
      $("credits").title = "About 1,000 credits a minute of speech. The booth stops at 10,000 so Jerry keeps some.";
    }
    const n = data.unpublished || 0;
    $("publishBtn").hidden = !n;
    $("publishBtn").textContent = `Publish ${n} line${n === 1 ? "" : "s"}`;
    $("publishBtn").title = "Commit the finished lines and push them, so games.aceclan.lol plays them too";
    let all = 0, fin = 0;
    data.games.forEach(g => { const k = count(g); all += k.n; fin += k.d; });
    const o = $("overall");
    o.replaceChildren(el("b", "", `${fin} / ${all} lines`), el("small", "", `across ${data.games.length} games`), bar(fin, all));
    if (!data.ready.key || !data.ready.ffmpeg) {
      o.append(el("p", "error", !data.ready.key ? "No ElevenLabs key on the PC (G:\\Discord\\keys.env), so takes can't be made into Clammy yet."
        : "ffmpeg wasn't found on the PC, so takes can't be saved as .ogg yet."));
    }
  }

  function bar(a, b) {
    const w = el("div", "bar");
    const i = el("i");
    i.style.width = (b ? Math.round(100 * a / b) : 0) + "%";
    if (b && a >= b) w.classList.add("full");
    w.append(i);
    return w;
  }

  function drawGames() {
    const q = $("search").value.trim().toLowerCase();
    document.querySelectorAll(".filters .chip").forEach(b => b.classList.toggle("on", b.dataset.filter === filter));
    const list = $("gameList");
    list.replaceChildren();
    let shown = 0;
    for (const g of data.games) {
      const k = count(g);
      if (q && !(g.name + " " + g.id).toLowerCase().includes(q)) continue;
      if (filter === "todo" && k.d >= k.n && g.id !== gameId) continue;
      shown++;
      const li = el("li", "game" + (g.id === gameId ? " on" : "") + (k.d >= k.n ? " finished" : ""));
      const b = el("button");
      b.type = "button";
      const busy = g.sets.some(s => s.lines.some(l => l.state === "queued" || l.state === "working"));
      const err = g.sets.some(s => s.lines.some(l => l.state === "error")) || g.errors.length;
      b.append(el("b", "", g.name), el("small", "", `${g.cat ? g.cat.replace(/-/g, " ") + " · " : ""}${k.d}/${k.n}${busy ? " · making Clammy…" : ""}${err ? " · needs a look" : ""}`), bar(k.d, k.n));
      b.addEventListener("click", () => { pick(g.id); });
      li.append(b);
      list.append(li);
    }
    if (!shown) list.append(el("li", "muted small", filter === "todo" ? "Every game is recorded. Nice work." : "No game matches."));
  }

  function pick(id, set, i) {
    stopAll();
    gameId = id;
    store.set("ace-booth-game", id);
    const g = game();
    setName = set || (g && (g.sets.find(s => s.lines.some(l => !done(l))) || g.sets[0]) || {}).name || "";
    const s = g && (g.sets.find(x => x.name === setName) || g.sets[0]);
    index = i != null ? i : s ? Math.max(0, s.lines.findIndex(l => !done(l))) : 0;
    draw();
  }

  function drawBooth() {
    const g = game();
    $("empty").hidden = !!g;
    $("booth").hidden = !g;
    if (!g) {
      $("empty").textContent = data.games.length ? "Pick a game on the left." :
        "No game has a voice/ folder with lines yet. Games add <game folder>/voice/lines.json ([{ id, text, context }]) and they show up here.";
      return;
    }
    const s = set();
    setName = s ? s.name : "";
    $("gameCat").textContent = (g.cat ? g.cat.replace(/-/g, " ") : "games") + " · " + g.id;
    $("gameName").textContent = g.name;
    $("sets").replaceChildren(...g.sets.map(x => {
      const k = x.lines.filter(done).length;
      const b = el("button", "chip" + (x === s ? " on" : ""), `${x.label} ${k}/${x.lines.length}`);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.addEventListener("click", () => pick(g.id, x.name));
      return b;
    }));
    $("fileErrors").hidden = !g.errors.length;
    $("fileErrors").textContent = g.errors.join(" ");
    if (!s) return;
    index = Math.max(0, Math.min(index, s.lines.length - 1));
    $("strip").replaceChildren(...s.lines.map((l, i) => {
      const local = takes.has(key(g.id, l.id));
      const d = el("button", "pip " + (l.state || (local ? "take" : "")) + (i === index ? " on" : ""));
      d.type = "button";
      d.title = `${i + 1}. ${l.text.slice(0, 80)}`;
      d.textContent = i + 1;
      d.addEventListener("click", () => { stopAll(); index = i; drawBooth(); });
      return d;
    }));
    const l = line();
    const t = takes.get(key(g.id, l.id));
    $("lineNo").textContent = `${s.label} · line ${index + 1} of ${s.lines.length}`;
    const st = {
      "": t ? ["take", "Take ready: listen, then Keep or record again"] : ["", "Not recorded yet"],
      queued: ["working", "Waiting to be made into Clammy…"],
      working: ["working", "Making the Clammy version…"],
      waiting: ["waiting", "Clammy line ready on the PC · Publish puts it on the site"],
      live: ["live", "Recorded and on the site"],
      error: ["error", "Clammy failed: " + (l.error || "try again")],
    }[l.state || ""] || ["", ""];
    $("lineState").className = "state " + st[0];
    $("lineState").textContent = st[1];
    $("script").textContent = l.text;
    // Context: which game, the set, then whatever the game's file says (the mood, when it's played, extra fields).
    const ctx = $("context");
    ctx.replaceChildren();
    const row = (k, v) => { const p = el("p"); p.append(el("b", "", k + " "), document.createTextNode(v)); ctx.append(p); };
    row("Game", g.name + (s.name === "howto" ? " · the spoken How to play, read on the game's start screen" : ""));
    if (l.context) row("Context", l.context);
    Object.entries(l.extra || {}).forEach(([k, v]) => row(k[0].toUpperCase() + k.slice(1), String(v)));
    row("Line id", l.id);
    // Buttons
    const busy = l.state === "queued" || l.state === "working";
    $("playBtn").disabled = !t || !!rec;
    $("keepBtn").disabled = !t || !!rec || busy;
    $("clammyBtn").disabled = !done(l) || !!rec;
    $("oldTakeBtn").hidden = !l.raw;
    $("redoBtn").hidden = !l.raw || busy || !!rec;
    $("prevBtn").disabled = index === 0 && g.sets.indexOf(s) === 0;
    $("recLabel").textContent = rec ? "Stop" : t || done(l) ? "Record again" : "Record";
    $("recBtn").classList.toggle("on", !!rec);
    $("hint").textContent = rec ? "Recording… read the line, then press Space." :
      t ? `Your take: ${clock(t.seconds)}. P to listen, Enter to keep it, Space to try again.` :
      done(l) ? "C plays the Clammy version. Record again any time to replace it." :
      "Press Space and read the line out. Take your time: quiet bits at the start and end are trimmed.";
  }

  // ---- Recording ------------------------------------------------------------------------------------------------
  async function toggleRecord() {
    if (rec) return stopRecord();
    stopAll();
    const ok = await E.Mic.open();
    if (!ok) {
      toast(E.Mic.error === "NotAllowedError" ? "The browser blocked the mic. Allow it (the icon by the address) and try again."
        : "Couldn't open the mic. Check it's plugged in, or pick another in Mic settings.", true);
      return;
    }
    const c = E.audio();
    rec = { from: c.currentTime + 0.05, game: gameId, line: line().id };
    E.Mic.keep = LONGEST + 5;
    tick();
    drawBooth();
  }

  async function stopRecord() {
    const r = rec;
    rec = null;
    const to = E.audio().currentTime;
    drawBooth();
    try {
      const got = await E.Mic.take(r.from, Math.min(to, r.from + LONGEST));
      const cut = trim(got.full, got.rate);
      if (!cut) { toast("I didn't hear anything. Check the mic level (M) and try again.", true); drawBooth(); return; }
      takes.set(key(r.game, r.line), { full: cut, rate: got.rate, seconds: cut.length / got.rate });
    } catch {
      toast("The recording stopped (the browser paused sound). Press Space to try again.", true);
    }
    drawBooth();
    if (r.game === gameId && line() && r.line === line().id) playTake();
  }

  // Live meter and timer while recording (and while the mic dialog is open).
  function tick() {
    const lvl = E.Mic.stream ? Math.max(0, Math.min(1, (E.Mic.level + 60) / 60)) : 0;
    $("meterFill").style.width = Math.round(lvl * 100) + "%";
    $("meterFill").classList.toggle("clip", E.Mic.clipping);
    $("dlgMeter").style.width = Math.round(lvl * 100) + "%";
    $("dlgMeter").classList.toggle("clip", E.Mic.clipping);
    if (rec) {
      const s = E.audio().currentTime - rec.from;
      $("timer").textContent = clock(Math.max(0, s));
      if (s >= LONGEST) stopRecord();
    }
    if (rec || $("micDlg").open) requestAnimationFrame(tick);
    else { $("meterFill").style.width = "0%"; }
  }

  // Cuts the quiet off both ends (keeps a little breath either side). Null when there's no voice at all.
  function trim(pcm, rate) {
    const hop = Math.round(rate * 0.02), rms = [];
    for (let i = 0; i + hop <= pcm.length; i += hop) {
      let s = 0;
      for (let j = i; j < i + hop; j++) s += pcm[j] * pcm[j];
      rms.push(Math.sqrt(s / hop));
    }
    const top = Math.max(0, ...rms);
    if (top < 0.003) return null;                               // about -50 dB: nothing said
    const floor = Math.max(0.0025, top * 0.03);                 // 30 dB under the loudest moment
    let a = rms.findIndex(v => v > floor), b = rms.length - 1;
    while (b > a && rms[b] <= floor) b--;
    const from = Math.max(0, (a - 12) * hop), to = Math.min(pcm.length, (b + 18) * hop);   // 0.25 s before, 0.35 s after
    return to - from > rate * 0.2 ? pcm.slice(from, to) : null;
  }

  // Quiet moments to cut a long take at, so each piece sent to the voice changer is under ~45 seconds.
  function cuts(pcm, rate) {
    const out = [], hop = Math.round(rate * 0.05);
    let start = 0;
    while (pcm.length - start > rate * (PIECE + 8)) {
      let best = -1, bestV = Infinity;
      for (let i = start + rate * (PIECE - 15); i < start + rate * (PIECE + 5); i += hop) {
        let s = 0;
        for (let j = i; j < i + hop * 4 && j < pcm.length; j++) s += pcm[j] * pcm[j];   // a 0.2 s window
        if (s < bestV) { bestV = s; best = i + hop * 2; }
      }
      if (best < 0) break;
      out.push(best);
      start = best;
    }
    return out;
  }

  // ---- Playing back ---------------------------------------------------------------------------------------------
  function stopAll() {
    if (playing) { try { playing.stop ? playing.stop() : playing.pause(); } catch { /* finished */ } }
    playing = null;
  }
  function playTake() {
    const t = takes.get(key(gameId, line().id));
    if (!t) return;
    stopAll();
    const c = E.audio(), b = c.createBuffer(1, t.full.length, t.rate);
    b.copyToChannel(t.full, 0);
    const src = c.createBufferSource();
    src.buffer = b;
    src.connect(c.destination);
    src.start();
    playing = src;
  }
  async function playServer(kind) {
    const l = line();
    stopAll();
    try {
      const r = await call("audio", { game: gameId, line: l.id, kind });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Couldn't load it.");
      const a = new Audio(URL.createObjectURL(await r.blob()));
      a.addEventListener("ended", () => URL.revokeObjectURL(a.src), { once: true });
      playing = a;
      await a.play();
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }

  // ---- Keeping a take -------------------------------------------------------------------------------------------
  async function keep() {
    const g = game(), l = line(), t = takes.get(key(g.id, l.id));
    if (!t || rec) return;
    stopAll();
    $("keepBtn").disabled = true;
    const q = new URLSearchParams({ game: g.id, line: l.id, t: token(), cuts: cuts(t.full, t.rate).join(",") });
    try {
      const r = await fetch(`${SERVER}/api/voicebooth/take?${q}`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: E.wav(t.full, t.rate) });
      const d = await r.json().catch(() => ({ error: `The games server answered ${r.status}.` }));
      if (r.status === 401) return gate(d.why);
      if (!r.ok) throw new Error(d.error);
      takes.delete(key(g.id, l.id));
      l.state = "queued";
      l.raw = true;
      if ($("autoNext").checked) step(1); else drawBooth();
      load(true);
    } catch (e) {
      toast("That take didn't reach the PC: " + (e.message || "check the games server") + " Your take is still here, press Enter to try again.", true);
      drawBooth();
    }
  }

  async function redo() {
    try {
      await callJson("redo", { game: gameId, line: line().id });
      line().state = "queued";
      drawBooth();
      load(true);
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }

  async function publish() {
    $("publishBtn").disabled = true;
    $("publishBtn").textContent = "Publishing…";
    try {
      const d = await callJson("publish");
      toast(d.count ? `${d.count} line${d.count === 1 ? "" : "s"} pushed. The site has them in a minute or two.` : "Nothing new to publish.");
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
    $("publishBtn").disabled = false;
    load(true);
  }

  // Next / previous line, rolling over into the next set of the same game.
  function step(d) {
    const g = game(), s = set();
    if (!g || !s || rec) return;
    stopAll();
    let si = g.sets.indexOf(s), i = index + d;
    if (i >= s.lines.length && si < g.sets.length - 1) { si++; i = 0; }
    if (i < 0 && si > 0) { si--; i = g.sets[si].lines.length - 1; }
    setName = g.sets[si].name;
    index = Math.max(0, Math.min(i, g.sets[si].lines.length - 1));
    drawBooth();
  }

  // ---- Mic settings ---------------------------------------------------------------------------------------------
  async function openMic() {
    const st = E.Mic.settings;
    $("gain").value = st.gain || 1;
    $("gainVal").textContent = `${(+st.gain || 1).toFixed(2)}×`;
    $("phones").checked = !!st.phones;
    $("auto").checked = !!st.auto;
    $("micDlg").showModal();
    await E.Mic.open();
    const sel = $("micSel");
    const devs = await E.Mic.devices();
    sel.replaceChildren(el("option", "", "Windows default"));
    sel.firstChild.value = "";
    devs.forEach(d => { const o = el("option", "", d.label || "Microphone"); o.value = d.deviceId; sel.append(o); });
    sel.value = st.deviceId || "";
    $("micNote").textContent = E.Mic.stream ? `Using ${E.Mic.label || "your mic"}. Same settings as Dub Off. Talk and watch the bar: most of it, never the red end.`
      : "The mic isn't open: allow it when the browser asks.";
    tick();
  }

  // ---- Wiring ---------------------------------------------------------------------------------------------------
  $("recBtn").addEventListener("click", toggleRecord);
  $("playBtn").addEventListener("click", playTake);
  $("keepBtn").addEventListener("click", keep);
  $("clammyBtn").addEventListener("click", () => playServer("clammy"));
  $("oldTakeBtn").addEventListener("click", () => playServer("raw"));
  $("redoBtn").addEventListener("click", redo);
  $("prevBtn").addEventListener("click", () => step(-1));
  $("nextBtn").addEventListener("click", () => step(1));
  $("publishBtn").addEventListener("click", publish);
  $("micBtn").addEventListener("click", openMic);
  $("micClose").addEventListener("click", () => $("micDlg").close());
  $("micSel").addEventListener("change", async e => { await E.Mic.reopen({ deviceId: e.target.value }); saveMic(); openMic(); });
  $("gain").addEventListener("input", e => { E.Mic.setGain(e.target.value); $("gainVal").textContent = `${(+e.target.value).toFixed(2)}×`; saveMic(); });
  $("phones").addEventListener("change", async e => { await E.Mic.reopen({ phones: e.target.checked }); saveMic(); });
  $("auto").addEventListener("change", async e => { await E.Mic.reopen({ auto: e.target.checked }); saveMic(); });
  $("search").addEventListener("input", drawGames);
  document.querySelectorAll(".filters .chip").forEach(b => b.addEventListener("click", () => {
    filter = b.dataset.filter;
    store.set("ace-booth-filter", filter);
    drawGames();
  }));
  $("autoNext").checked = store.get("ace-booth-autonext") !== "off";
  $("autoNext").addEventListener("change", e => store.set("ace-booth-autonext", e.target.checked ? "on" : "off"));

  document.addEventListener("keydown", e => {
    if ($("app").hidden || $("micDlg").open || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest("input, select, textarea")) return;
    const k = e.key;
    if (k === " ") { e.preventDefault(); toggleRecord(); }
    else if (k === "p" || k === "P") playTake();
    else if (k === "Enter") { e.preventDefault(); keep(); }
    else if (k === "c" || k === "C") { if (line() && done(line())) playServer("clammy"); }
    else if (k === "ArrowRight") step(1);
    else if (k === "ArrowLeft") step(-1);
    else if (k === "m" || k === "M") openMic();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && data) load(true); });

  load();
})();
