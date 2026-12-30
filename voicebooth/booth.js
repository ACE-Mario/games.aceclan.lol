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
// Two ways to make a line (the switch at the top, remembered on the PC):
//   * AI voice (the default since Dec 27, "use ai for all of the voices"): no mic. Each line is made from its text
//     with ElevenLabs text to speech. "What the voice says" is the line with [tags] for the delivery ([shouts],
//     [laughs]...), saved in the game's voice/say.json, so the caption players read stays clean. G makes the line
//     (again), Make all does every line left in the game after showing what it costs. Older versions are kept
//     and can be put back (V). L listens through the finished lines one after another, to review a game quickly.
//   * My mic: the 4 steps above, with the Clammy voice changer.
// Lines whose text was rewritten by the game after they were made are marked "changed" (orange) and count as
// still to do.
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
  let listening = false;                    // "Listen through" is playing finished lines one after another
  let confirmAll = null;                    // { count, credits, until } after the first press of Make all
  const waves = new Map();                  // "game/line@made" -> peaks of the finished line, for the waveform
  const mode = () => (data && data.settings && data.settings.mode) || "ai";

  const game = () => data && data.games.find(g => g.id === gameId);
  const set = () => { const g = game(); return g && (g.sets.find(s => s.name === setName) || g.sets[0]); };
  const line = () => { const s = set(); return s && s.lines[Math.min(index, s.lines.length - 1)]; };
  const key = (g, l) => `${g}/${l}`;
  // Finished = there's a file for it and its text hasn't changed since it was made.
  const made = l => l.state === "live" || l.state === "waiting";
  const done = l => made(l) && !l.stale;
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
    const n = data.unpublished || 0, files = data.unpublished_files || 0;
    $("publishBtn").hidden = !files;
    $("publishBtn").textContent = n ? `Publish ${n} line${n === 1 ? "" : "s"}` : "Publish changes";
    // Lines being made right now, across every game, with a way to stop the rest.
    $("busy").hidden = !data.busy;
    $("busyText").textContent = `Making ${data.busy} line${data.busy === 1 ? "" : "s"}…`;
    document.querySelectorAll("#modeSwitch button").forEach(b => b.classList.toggle("on", b.dataset.mode === mode()));
    $("micBtn").hidden = mode() !== "mic";
    $("voiceBtn").hidden = mode() !== "ai";
    $("publishBtn").title = "Commit the finished lines and push them, so games.aceclan.lol plays them too";
    let all = 0, fin = 0;
    data.games.forEach(g => { const k = count(g); all += k.n; fin += k.d; });
    const o = $("overall");
    o.replaceChildren(el("b", "", `${fin} / ${all} lines`), el("small", "", `across ${data.games.length} games`), bar(fin, all));
    if (!data.ready.key || !data.ready.ffmpeg) {
      o.append(el("p", "error", !data.ready.key ? "No ElevenLabs key on the PC (G:\\Discord\\keys.env), so lines can't be made yet."
        : "ffmpeg wasn't found on the PC, so lines can't be saved as .ogg yet."));
    } else if (mode() === "ai" && !data.ready.voice) {
      const p = el("p", "error", "No AI voice picked yet. ");
      const b = el("button", "linkish", "Open Voice settings");
      b.type = "button";
      b.addEventListener("click", openVoice);
      p.append(b);
      o.append(p);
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
      const changed = g.sets.reduce((n, s) => n + s.lines.filter(l => l.stale).length, 0);
      b.append(el("b", "", g.name), el("small", "", `${g.cat ? g.cat.replace(/-/g, " ") + " · " : ""}${k.d}/${k.n}` +
        `${busy ? " · making…" : ""}${changed ? ` · ${changed} changed` : ""}${err ? " · needs a look" : ""}`), bar(k.d, k.n));
      b.addEventListener("click", () => { pick(g.id); });
      li.append(b);
      list.append(li);
    }
    if (!shown) list.append(el("li", "muted small", filter === "todo" ? "Every game is recorded. Nice work." : "No game matches."));
  }

  function pick(id, set, i) {
    stopAll();
    confirmAll = null;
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
      const d = el("button", "pip " + (l.state || (local ? "take" : "")) + (l.stale ? " stale" : "") + (i === index ? " on" : ""));
      d.type = "button";
      d.title = `${i + 1}. ${l.text.slice(0, 80)}${l.stale ? " (changed since it was made)" : ""}`;
      d.textContent = i + 1;
      d.addEventListener("click", () => { stopAll(); index = i; drawBooth(); });
      return d;
    }));
    const l = line();
    const t = takes.get(key(g.id, l.id));
    $("lineNo").textContent = `${s.label} · line ${index + 1} of ${s.lines.length}`;
    const ai = mode() === "ai";
    const st = {
      "": t ? ["take", "Take ready: listen, then Keep or record again"] : ["", ai ? "Not made yet" : "Not recorded yet"],
      queued: ["working", "Waiting its turn…"],
      working: ["working", ai ? "Making it with the AI voice…" : "Making the Clammy version…"],
      waiting: ["waiting", "Ready on the PC · Publish puts it on the site"],
      live: ["live", "Made and on the site"],
      error: ["error", "Failed: " + (l.error || "try again")],
    }[l.state || ""] || ["", ""];
    if (l.stale && made(l)) st.splice(0, 2, "stale", "The line's text changed since this was made: make it again");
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
    if (l.made) row("Made", `${l.made.how === "ai" ? "AI voice" + (l.made.model ? " (" + l.made.model + ")" : "") : "my mic + Clammy"}, ${l.made.at}`);
    row("Line id", l.id);
    $("warn").hidden = !l.warn;
    $("warn").textContent = l.warn || "";
    drawWave(g.id, l, t);
    // AI voice: what the voice says (direction with [tags]), its cost, and the Make buttons.
    $("aiBox").hidden = !ai;
    $("micRow").hidden = ai;
    $("micControls").hidden = ai;
    $("aiControls").hidden = !ai;
    $("keys").textContent = ai
      ? "G make the line (again) · Space play it · L listen through · V older versions · ← → move · Esc stop"
      : "Space record / stop · P play your take · Enter keep · C play the Clammy line · ← → move · M mic";
    const sayBox = $("say");
    if (document.activeElement !== sayBox || sayBox.dataset.line !== key(g.id, l.id)) {
      sayBox.value = l.say || l.text;
      sayBox.dataset.line = key(g.id, l.id);
    }
    $("sayReset").hidden = !l.say;
    const credits = Math.round((sayBox.value.length || l.chars || 0) * (data.credits_per_char || 1));
    $("cost").textContent = `about ${credits.toLocaleString()} credit${credits === 1 ? "" : "s"} to make`;
    const left = g.sets.flatMap(x => x.lines).filter(x => !done(x) && x.state !== "queued" && x.state !== "working");
    $("makeAllBtn").hidden = !ai || !left.length;
    $("makeAllBtn").classList.toggle("confirm", !!(confirmAll && confirmAll.game === g.id && confirmAll.until > Date.now()));
    $("makeAllBtn").textContent = confirmAll && confirmAll.game === g.id && confirmAll.until > Date.now()
      ? `Make ${confirmAll.count} line${confirmAll.count === 1 ? "" : "s"} for about ${confirmAll.credits.toLocaleString()} credits? Press again`
      : `✨ Make all ${left.length} left`;
    $("versionsBtn").hidden = !l.versions;
    $("versionsBtn").textContent = `Older versions (${l.versions || 0})`;
    // Buttons
    const busy = l.state === "queued" || l.state === "working";
    $("makeBtn").disabled = busy || !data.ready.voice;
    $("makeLabel").textContent = made(l) || l.state === "error" ? "Make again" : "Make it";
    $("aiPlayBtn").disabled = !made(l);
    $("listenBtn").textContent = listening ? "■ Stop listening" : "▶ Listen through";
    $("listenBtn").disabled = !listening && !s.lines.some(made);
    $("playBtn").disabled = !t || !!rec;
    $("keepBtn").disabled = !t || !!rec || busy;
    $("clammyBtn").disabled = !made(l) || !!rec;
    $("oldTakeBtn").hidden = !l.raw;
    $("redoBtn").hidden = !l.raw || busy || !!rec;
    $("prevBtn").disabled = index === 0 && g.sets.indexOf(s) === 0;
    $("recLabel").textContent = rec ? "Stop" : t || done(l) ? "Record again" : "Record";
    $("recBtn").classList.toggle("on", !!rec);
    $("autoNextRow").hidden = ai;
    $("hint").textContent = ai ? (l.stale && made(l) ? "G makes it again from the new text." :
      made(l) ? "Space plays it. Not quite right? Change the direction or style and press G (the old one is kept)." :
      "Press G to make this line. Tags at the start of a sentence work best; one at the very end is left out.") :
      rec ? "Recording… read the line, then press Space." :
      t ? `Your take: ${clock(t.seconds)}. P to listen, Enter to keep it, Space to try again.` :
      made(l) ? "C plays the Clammy version. Record again any time to replace it." :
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
    if (playing && playing.src && playing.src.startsWith("blob:")) URL.revokeObjectURL(playing.src);
    playing = null;
    listening = false;
    $("playhead").style.width = "0";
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
  // Plays the finished line ("clammy"), the kept mic take ("raw") or an older version (v). Resolves when it has
  // finished playing (or was stopped), so Listen through can go on to the next line.
  async function playServer(kind, v, keepListening) {
    const l = line();
    const was = listening;
    stopAll();
    if (keepListening) listening = was;
    try {
      const r = v ? await call("versions", { game: gameId, line: l.id, v }) : await call("audio", { game: gameId, line: l.id, kind });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Couldn't load it.");
      const a = new Audio(URL.createObjectURL(await r.blob()));
      playing = a;
      const ended = new Promise(res => { a.addEventListener("ended", res, { once: true }); a.addEventListener("pause", res, { once: true }); });
      await a.play();
      // Playhead over the waveform while the finished line plays.
      if (kind === "clammy" && !v) {
        const step = () => {
          if (playing !== a) return;
          $("playhead").style.width = (a.duration ? 100 * a.currentTime / a.duration : 0) + "%";
          if (!a.paused) requestAnimationFrame(step);
        };
        step();
      }
      await ended;
      if (playing === a) { URL.revokeObjectURL(a.src); playing = null; $("playhead").style.width = "0"; }
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); listening = false; }
  }

  // ---- AI voice -------------------------------------------------------------------------------------------------
  async function make() {
    const g = game(), l = line();
    if (!g || !l || mode() !== "ai" || l.state === "queued" || l.state === "working") return;
    if (!data.ready.voice) { openVoice(); return; }
    stopAll();
    await saveSay();                                       // the newest direction, in case the box still has focus
    try {
      await callJson("make", { game: g.id, line: l.id });
      l.state = "queued";
      drawBooth();
      load(true);
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }

  // Make all: the first press asks the server what it would cost (nothing is spent), the second within 8 s does it.
  async function makeAll() {
    const g = game();
    if (!g) return;
    try {
      if (!(confirmAll && confirmAll.game === g.id && confirmAll.until > Date.now())) {
        const d = await callJson("make", { game: g.id, all: true, dry: true });
        if (!d.count) { toast("Every line of this game is made."); return; }
        confirmAll = { game: g.id, count: d.count, credits: d.credits, until: Date.now() + 8000 };
        setTimeout(() => { if (confirmAll && confirmAll.until <= Date.now()) { confirmAll = null; drawBooth(); } }, 8100);
        drawBooth();
        return;
      }
      confirmAll = null;
      const d = await callJson("make", { game: g.id, all: true });
      toast(`${d.count} line${d.count === 1 ? "" : "s"} on the way (about ${d.credits.toLocaleString()} credits). Stop at the top any time.`);
      load(true);
    } catch (e) { confirmAll = null; drawBooth(); if (e.message !== "signed out") toast(e.message, true); }
  }

  async function stopMaking() {
    try {
      const d = await callJson("stop");
      toast(d.dropped ? `Stopped ${d.dropped} line${d.dropped === 1 ? "" : "s"}. The one being made now still finishes.` : "Nothing was waiting.");
      load(true);
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }

  // What the voice says: saved to the game's voice/say.json when the box loses focus (or before Make).
  async function saveSay() {
    const box = $("say"), [gid, lid] = (box.dataset.line || "").split("/");
    const g = data && data.games.find(x => x.id === gid);
    const l = g && g.sets.flatMap(x => x.lines).find(x => x.id === lid);
    if (!l) return;
    const v = box.value.replace(/\s+/g, " ").trim();
    const now = v && v !== l.text.trim() ? v : "";
    if (now === (l.say || "")) return;
    try {
      await callJson("say", { game: gid, line: lid, say: now });
      l.say = now || undefined;
      if (made(l)) l.stale = true;                         // the server agrees on the next list
      drawBooth();
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }

  // Puts an [tag] at the cursor in the direction box. A cursor at the very end (where a click usually leaves it)
  // puts it at the start instead: a closing tag is dropped before the text is sent (v3 clips the last word).
  function insertTag(tag) {
    const box = $("say");
    let a = box.selectionStart ?? box.value.length, b = box.selectionEnd ?? a;
    if (a === b && a >= box.value.trimEnd().length && tag !== "…") a = b = 0;
    const before = box.value.slice(0, a), after = box.value.slice(b);
    const ins = (before && !/\s$/.test(before) ? " " : "") + tag + (after && !/^\s/.test(after) ? " " : "");
    box.value = before + ins + after;
    box.focus();
    box.selectionStart = box.selectionEnd = a + ins.length;
    drawCost();
  }
  function drawCost() {
    const n = Math.round($("say").value.length * ((data && data.credits_per_char) || 1));
    $("cost").textContent = `about ${n.toLocaleString()} credit${n === 1 ? "" : "s"} to make`;
  }

  // Listen through: plays the finished lines of this set from the current one on, moving the card along.
  async function listenThrough() {
    if (listening) { stopAll(); drawBooth(); return; }
    listening = true;
    drawBooth();
    while (listening) {
      const l = line();
      if (l && made(l)) await playServer("clammy", null, true);
      if (!listening) break;
      const s = set();
      const next = s.lines.findIndex((x, i) => i > index && made(x));
      if (next < 0) { listening = false; toast("That's the last finished line of this set."); break; }
      index = next;
      drawBooth();
      await new Promise(r => setTimeout(r, 350));          // a breath between lines
    }
    drawBooth();
  }

  // Older versions of this line: play any, or put one back (the current one is kept as a version, so it's undoable).
  async function openVersions() {
    const l = line();
    if (!l || !l.versions) return;
    try {
      const d = await callJson("versions", { game: gameId, line: l.id });
      const list = $("versionList");
      list.replaceChildren(...d.versions.map(v => {
        const li = el("li");
        const play = el("button", "btn ghost sm", "▶ Play");
        play.type = "button";
        play.addEventListener("click", () => playServer("", v.v));
        const use = el("button", "btn sm", "↺ Use this one");
        use.type = "button";
        use.addEventListener("click", async () => {
          try {
            await callJson("versions", { game: gameId, line: l.id, v: v.v, restore: true });
            $("versionsDlg").close();
            toast("Put back. The one it replaced is in the list now.");
            waves.clear();
            await load(true);
          } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
        });
        li.append(el("span", "", `${v.at}${v.how ? " · " + (v.how === "ai" ? "AI voice" : "mic") : ""}`), play, use);
        return li;
      }));
      $("versionsDlg").showModal();
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }

  // ---- Waveform -------------------------------------------------------------------------------------------------
  // Shows the shape of the take (mic) or of the finished line, so a clipped ending or a long silence is easy to see.
  function peaks(pcm, n) {
    const out = new Float32Array(n), per = Math.max(1, Math.floor(pcm.length / n));
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let j = i * per, end = Math.min(pcm.length, j + per); j < end; j++) m = Math.max(m, Math.abs(pcm[j]));
      out[i] = m;
    }
    return out;
  }
  function paintWave(p) {
    const c = $("wave"), w = c.clientWidth || 600, h = c.clientHeight || 56, dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr;
    const x = c.getContext("2d");
    x.scale(dpr, dpr);
    x.clearRect(0, 0, w, h);
    if (!p) return;
    x.fillStyle = getComputedStyle(c).color;
    const bw = w / p.length;
    for (let i = 0; i < p.length; i++) {
      const v = Math.max(1, p[i] * (h - 4));
      x.fillRect(i * bw, (h - v) / 2, Math.max(1, bw - 1), v);
    }
  }
  async function drawWave(gid, l, take) {
    const box = $("waveBox");
    if (take) { box.hidden = false; box.dataset.kind = "take"; paintWave(peaks(take.full, 160)); return; }
    if (!made(l)) { box.hidden = true; return; }
    box.hidden = false;
    box.dataset.kind = "line";
    const k = `${key(gid, l.id)}@${(l.made && l.made.at) || ""}`;
    if (waves.has(k)) { paintWave(waves.get(k)); return; }
    paintWave(null);
    try {
      const r = await call("audio", { game: gid, line: l.id, kind: "clammy" });
      if (!r.ok) return;
      const buf = await E.audio().decodeAudioData(await r.arrayBuffer());
      waves.set(k, peaks(buf.getChannelData(0), 160));
      if (line() && line().id === l.id && gameId === gid) paintWave(waves.get(k));
    } catch { /* the browser couldn't decode it: no waveform, the line still plays */ }
  }

  // ---- Voice settings (AI) --------------------------------------------------------------------------------------
  function openVoice() {
    const st = data.settings;
    $("voiceId").value = "";
    $("voiceId").placeholder = st.voice_set ? `Set (ends in …${st.voice_end}). Paste a new one to change it` : "Paste the voice id from ElevenLabs";
    $("model").replaceChildren(...Object.entries(st.models).map(([id, name]) => { const o = el("option", "", name); o.value = id; return o; }));
    $("model").value = st.model;
    $("stability").replaceChildren(...Object.entries(st.stabilities).map(([v, name]) => { const o = el("option", "", name); o.value = v; return o; }));
    $("stability").value = String(st.stability);
    $("voiceDlg").showModal();
  }
  async function saveVoice() {
    const body = { model: $("model").value, stability: +$("stability").value };
    if ($("voiceId").value.trim()) body.voice_id = $("voiceId").value.trim();
    try {
      data.settings = { ...data.settings, ...(await callJson("settings", body)) };
      $("voiceDlg").close();
      toast("Saved. New lines use these settings; lines already made stay as they are.");
      load(true);
    } catch (e) { if (e.message !== "signed out") toast(e.message, true); }
  }
  async function setMode(m) {
    if (m === mode() || rec) return;
    stopAll();
    try {
      data.settings = { ...data.settings, ...(await callJson("settings", { mode: m })) };
      draw();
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
  $("makeBtn").addEventListener("click", make);
  $("aiPlayBtn").addEventListener("click", () => playServer("clammy"));
  $("makeAllBtn").addEventListener("click", makeAll);
  $("listenBtn").addEventListener("click", listenThrough);
  $("versionsBtn").addEventListener("click", openVersions);
  $("versionsClose").addEventListener("click", () => $("versionsDlg").close());
  $("stopBtn").addEventListener("click", stopMaking);
  $("voiceBtn").addEventListener("click", openVoice);
  $("voiceSave").addEventListener("click", saveVoice);
  $("voiceCancel").addEventListener("click", () => $("voiceDlg").close());
  document.querySelectorAll("#modeSwitch button").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll("#tags button").forEach(b => b.addEventListener("click", () => insertTag(b.dataset.tag || b.textContent)));
  $("say").addEventListener("blur", saveSay);
  $("say").addEventListener("input", drawCost);
  $("say").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("say").blur(); } });
  $("sayReset").addEventListener("click", () => { $("say").value = line().text; saveSay(); });
  $("search").addEventListener("input", drawGames);
  document.querySelectorAll(".filters .chip").forEach(b => b.addEventListener("click", () => {
    filter = b.dataset.filter;
    store.set("ace-booth-filter", filter);
    drawGames();
  }));
  $("autoNext").checked = store.get("ace-booth-autonext") !== "off";
  $("autoNext").addEventListener("change", e => store.set("ace-booth-autonext", e.target.checked ? "on" : "off"));

  document.addEventListener("keydown", e => {
    if ($("app").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if ([...document.querySelectorAll("dialog")].some(d => d.open)) return;
    if (e.target.closest("input, select, textarea")) return;
    const k = e.key;
    if (k === "Escape") { stopAll(); drawBooth(); return; }
    if (mode() === "ai") {
      if (k === " ") { e.preventDefault(); if (playing) { stopAll(); drawBooth(); } else if (line() && made(line())) playServer("clammy"); }
      else if (k === "g" || k === "G") make();
      else if (k === "l" || k === "L") listenThrough();
      else if (k === "v" || k === "V") openVersions();
      else if (k === "ArrowRight") step(1);
      else if (k === "ArrowLeft") step(-1);
      return;
    }
    if (k === " ") { e.preventDefault(); toggleRecord(); }
    else if (k === "p" || k === "P") playTake();
    else if (k === "Enter") { e.preventDefault(); keep(); }
    else if (k === "c" || k === "C") { if (line() && made(line())) playServer("clammy"); }
    else if (k === "ArrowRight") step(1);
    else if (k === "ArrowLeft") step(-1);
    else if (k === "m" || k === "M") openMic();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && data) load(true); });
  window.addEventListener("resize", () => { if (data && game() && line()) drawWave(gameId, line(), takes.get(key(gameId, line().id))); });

  load();
})();
