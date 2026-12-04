// ACE Dub Off, online. The server (server/games/dub.py) runs the rounds and the clock, keeps everyone's takes and
// the votes. This page draws the scene (dub/engine.js), records your lines, scores them, uploads them, and plays
// everyone's dubs in sync for the premiere.
(() => {
  "use strict";
  const E = window.DubEngine;
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = AceLive.store;

  let api = null, state = null, screen = null, built = "", player = null, playing = "";
  let clockOff = 0;                         // server clock minus ours (ms)
  let scenes = {}, sceneList = [];
  const scenesReady = fetch("scenes.json?v=20261130a").then(r => r.json()).then(d => {
    sceneList = d.scenes || [];
    sceneList.forEach(s => { scenes[s.id] = s; });
  }).catch(() => {});

  // Your normal speaking voice (from the mic check): loudness and pitch the tones are judged against.
  let base = null;
  try { base = JSON.parse(store.get("ace-dub-voice") || "null"); } catch { base = null; }
  const voice = () => base || { db: -26, st: E.toSt(150) };

  const serverNow = () => Date.now() + clockOff;
  const takeUrl = file => `${AceLive.SERVER}/api/dub/asset/t/${state.room}/${file}`;
  const assetUrl = src => `${AceLive.SERVER}/api/dub/asset/${src}`;
  const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

  // ---- Audio files ------------------------------------------------------------------------------------------------
  const buffers = new Map();
  function buffer(url) {
    if (!buffers.has(url)) {
      buffers.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(b => E.audio().decodeAudioData(b)).catch(e => { buffers.delete(url); throw e; }));
    }
    return buffers.get(url);
  }
  // Server takes -> { lineIndex: { buffer, at } } (missing ones left out)
  async function loadTakes(takes) {
    const out = {};
    await Promise.all(Object.entries(takes || {}).map(async ([k, tk]) => {
      const local = myTakes.get(state.round + ":" + k);
      if (local && local.file === tk.file) { out[k] = local; return; }
      try { out[k] = { buffer: await buffer(takeUrl(tk.file)), at: tk.at }; } catch { /* lost: play without it */ }
    }));
    return out;
  }
  const myTakes = new Map();               // "round:line" (or "p:scene:line" in practice) -> { buffer, at, sync, tone, score, file }

  // ---- The scene on screen ------------------------------------------------------------------------------------------
  const video = () => $("clipVideo");
  function sceneOf(def, clip) {
    if (!def) return null;
    if (def.kind === "clip") return clip ? { ...clip, isClip: true } : null;
    return scenes[def.scene] || null;
  }
  async function show(def, clip) {
    const sc = sceneOf(def, clip);
    if (!sc) return null;
    if (sc.isClip) {
      const v = video(), url = assetUrl(sc.src);
      if (v.dataset.src !== url) {
        v.dataset.src = url;
        v.src = url;
        v.load();
      }
      if (v.readyState < 2) await new Promise(res => { const done = () => { v.removeEventListener("canplay", done); res(); }; v.addEventListener("canplay", done); setTimeout(done, 8000); });
      screen.setClip(sc, v);
    } else screen.setScene(sc);
    return sc;
  }
  function stopPlayer() {
    if (player) { try { player.stop(); } catch { /* done */ } }
    player = null; playing = "";
  }
  function still(def, clip, t, over) {
    const sc = sceneOf(def, clip);
    if (!sc) return;
    if (sc.isClip) { show(def, clip).then(() => { video().currentTime = t ?? def.from; setTimeout(() => { screen.over = over || null; screen.draw(t ?? def.from); }, 200); }); return; }
    screen.setScene(sc);
    screen.over = over || null;
    screen.draw(t ?? def.from ?? 0, {});
  }

  // Sound needs one click on the page before it can play (browsers' rule).
  function needSound() {
    const c = E.audio();
    const b = $("unmute");
    b.hidden = c.state === "running";
    if (!b.hidden) b.onclick = () => { c.resume().then(() => { b.hidden = true; }); };
  }

  // ---- The clock ------------------------------------------------------------------------------------------------------
  let clockMax = 1, clockKey = "", lastSec = null;
  function tickClock() {
    const s = state, clock = $("stClock");
    if (!clock.querySelector("svg")) clock.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="ring-bg" cx="22" cy="22" r="19"/><circle class="ring-fg" cx="22" cy="22" r="19"/></svg><span></span>';
    const timed = s && s.started && !s.over && ["record", "vote"].includes(s.phase);
    clock.classList.toggle("off", !timed);
    if (!timed) return;
    const left = Math.max(0, (s.until - serverNow()) / 1000), sec = Math.ceil(left);
    const key = s.phase + "/" + s.round;
    if (key !== clockKey) { clockKey = key; clockMax = Math.max(left, 1); }
    clockMax = Math.max(clockMax, left);
    clock.querySelector("span").textContent = sec > 99 ? fmt(sec) : String(sec);
    const c = 2 * Math.PI * 19, fg = clock.querySelector(".ring-fg");
    fg.style.strokeDasharray = c;
    fg.style.strokeDashoffset = String(c * (1 - Math.min(1, left / clockMax)));
    const low = left < 10 && left > 0;
    clock.classList.toggle("low", low);
    if (low && sec !== lastSec && !rec.busy) AceFX.sound("tick");
    lastSec = sec;
  }
  setInterval(() => { if (state) { tickClock(); showLoop(); } }, 200);

  // ---- Mic --------------------------------------------------------------------------------------------------------------
  function inDiscord() { return document.documentElement.classList.contains("in-discord"); }
  async function mic() {
    if (await E.Mic.open()) return true;
    micHelp(E.Mic.error);
    return false;
  }
  function micHelp(err) {
    const blocked = err === "NotAllowedError" || err === "SecurityError" || err === "nomedia";
    const none = err === "NotFoundError" || err === "OverconstrainedError";
    let html;
    if (none) {
      html = `<h2>No microphone found</h2><p>Plug in a mic or headset, then try again.</p>`;
    } else if (inDiscord()) {
      html = `<h2>Discord won't share your mic with games</h2>
        <p>Open ACE Dub Off in your browser instead. You keep your seat and your score, and you can stay in the Discord call to hear everyone.</p>
        <div class="row"><button id="handoffBtn" class="btn primary" type="button">Open in my browser</button></div>
        <p id="handoffNote" class="muted small"></p>`;
    } else {
      html = blocked ? `<h2>Your browser blocked the mic</h2>
        <p>Click the mic or lock icon next to the address, allow the microphone for this site, then try again.</p>`
        : `<h2>The mic didn't start</h2><p>Something else may be using it. Close other apps using the mic, then try again. (${esc(err || "")})</p>`;
    }
    modal(html + `<div class="row end"><button class="btn" type="button" data-close>OK</button></div>`);
    const b = $("handoffBtn");
    if (b) b.addEventListener("click", handoff);
  }
  function handoff() {
    if (!api || !state) {
      $("handoffNote").textContent = "Join a room first.";
      return;
    }
    api.socket.timeout(6000).emit("action", { type: "handoff" }, async (err, res) => {
      if (err || !res || !res.token) { $("handoffNote").textContent = (res && res.error) || "The server didn't answer. Try again."; return; }
      const url = `https://games.aceclan.lol/dub/?room=${state.room}&claim=${res.token}`;
      let sdk = null;
      try { sdk = (window.parent && window.parent.AceDiscord && window.parent.AceDiscord.sdk) || (window.AceDiscord && window.AceDiscord.sdk); } catch { sdk = null; }
      try {
        if (sdk) await sdk.commands.openExternalLink({ url });
        else window.open(url, "_blank", "noopener");
        $("handoffNote").innerHTML = "Opened. Carry on in the browser tab. If nothing opened, copy this link:<br><code>" + esc(url) + "</code>";
      } catch {
        $("handoffNote").innerHTML = "Copy this link into your browser:<br><code>" + esc(url) + "</code>";
      }
    });
  }

  // Coming from Discord with a claim link: once in the room, take over that seat, then reconnect as that player.
  const claim = new URLSearchParams(location.search).get("claim");
  let claimed = !claim;
  function doClaim() {
    if (claimed || !api) return;
    claimed = true;
    api.socket.timeout(6000).emit("action", { type: "claim", token: claim }, (err, res) => {
      if (err || !res || res.error) { api.error((res && res.error) || "Couldn't move your seat here."); return; }
      if (res.name) AceLive.setName(res.name);       // keep the name everyone knows you by
      history.replaceState(null, "", "?room=" + state.room);
      api.socket.disconnect().connect();
      AceStage.toast("You're in your seat. Your mic works here.");
    });
  }

  // Mic check: talk normally for 3 seconds; that's "your normal voice" for judging loud, quiet, high and low.
  async function micCheck(out) {
    if (!(await mic())) return;
    const c = E.audio();
    out.innerHTML = `<p class="mc-say">Say this out loud, normally:<br><b>"This is ACE Dub Off, and I am ready."</b></p><div class="meter"><i></i></div>`;
    const bar = out.querySelector(".meter i");
    const off = E.Mic.listen(l => { bar.style.width = Math.round(Math.max(0, Math.min(1, (l + 60) / 50)) * 100) + "%"; });
    const from = c.currentTime + 0.1;
    const pcm = await E.Mic.capture(from, from + 3.5);
    off();
    const feat = E.analyze(pcm);
    const mask = E.voiceMask(feat);
    const dbs = [], sts = [];
    for (let i = 0; i < feat.n; i++) if (mask[i]) { dbs.push(feat.db[i]); if (feat.pitch[i] > 0) sts.push(E.toSt(feat.pitch[i])); }
    if (dbs.length < 25 || sts.length < 10) {
      out.innerHTML = `<p class="bad">I couldn't hear much. Check the right mic is picked (and not muted), then try again.</p>`;
      return;
    }
    base = { db: E.median(dbs), st: E.median(sts) };
    store.set("ace-dub-voice", JSON.stringify(base));
    const hz = Math.round(440 * Math.pow(2, base.st / 12));
    out.innerHTML = `<p class="good">Mic works. Your voice sits around <b>${hz} Hz</b>. Shout, whisper, go high or low from there.</p>`;
    AceFX.sound("ding");
  }

  // ---- Modal -------------------------------------------------------------------------------------------------------------
  function modal(html) {
    const m = $("modal"), box = m.querySelector(".modal-box");
    box.innerHTML = html;
    m.hidden = false;
    box.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeModal));
    return box;
  }
  function closeModal() { $("modal").hidden = true; $("modal").querySelector(".modal-box").innerHTML = ""; }
  $("modal").addEventListener("click", e => { if (e.target === $("modal") && !$("modal").dataset.lock) closeModal(); });

  // ---- Recording a line -------------------------------------------------------------------------------------------------
  // ctxInfo: { def, clip, key: line -> takes key, upload: bool, round }
  const rec = { busy: false };
  async function recordLine(info, i) {
    if (rec.busy) return;
    const sc = sceneOf(info.def, info.clip);
    if (!sc || !(await mic())) return;
    if (!(await soundOn())) return;
    rec.busy = true;
    renderLines();
    try {
      await takeLine(info, i, sc);
    } catch (err) {
      stopPlayer();
      screen.over = null;
      api.error(err && err.message === "clock"
        ? "Your browser paused the sound, so the take stopped. Click Record again."
        : "That take didn't work. Click Record to try again.");
    } finally {
      rec.busy = false;
      renderLines();
    }
  }
  // The browser can keep sound switched off until the page is clicked; the mic clock stops with it.
  async function soundOn() {
    const c = E.audio();
    if (c.state !== "running") {
      try { await Promise.race([c.resume(), new Promise(r => setTimeout(r, 1500))]); } catch {}
    }
    if (c.state === "running") return true;
    api.error("Sound is switched off for this page. Click anywhere on the page, then press Record again.");
    return false;
  }
  async function takeLine(info, i, sc) {
    stopPlayer();
    await show(info.def, info.clip);
    const c = E.audio();
    const line = sc.lines[i];
    const sceneEnd = sc.isClip ? sc.dur : sc.dur;
    const pre = Math.max(0, line.t - 1.8), end = Math.min(sceneEnd, line.t + line.d + 1.0);
    // Count in: 3, 2, 1
    for (const n of ["3", "2", "1"]) {
      screen.over = { countdown: n, lane: { line: i, trail: [] } };
      screen.draw(pre, {});
      E.sfx("count");
      await new Promise(r => setTimeout(r, 550));
    }
    const others = {};
    for (const j of info.def.lines) {
      const tk = myTakes.get(info.key(j));
      if (j !== i && tk) others[j] = tk;
    }
    const start = c.currentTime + 0.08;
    const trail = [];
    const off = E.Mic.listen((lvl, hz, t0) => {
      if (lvl < -55) return;
      trail.push({ t: pre + (t0 - start), st: hz ? E.toSt(hz) - voice().st : null, lvl: Math.max(0, Math.min(1, (lvl + 50) / 40)) });
    });
    E.sfx("go", start - 0.05);
    let liveEnd = null;
    const ended = new Promise(r => { liveEnd = r; });
    player = E.play(screen, {
      def: { from: pre, to: end, lines: info.def.lines }, takes: others, mute: i, start, liveMouth: true,
      onFrame: t => { screen.over = { lane: { line: i, trail }, rec: t >= line.t - 0.4 && t <= line.t + line.d + 0.6 }; },
      onEnd: () => liveEnd(),
    });
    playing = "rec";
    let pcm;
    try {
      pcm = await E.Mic.capture(start, start + (end - pre));
      await Promise.race([ended, new Promise(r => setTimeout(r, 3000))]);
    } finally { off(); }
    player = null; playing = "";
    const feat = E.analyze(pcm);
    const sco = E.scoreLine(feat, pre, line, voice());
    const score = Math.round(0.55 * sco.sync + 0.45 * sco.tone);
    const take = { buffer: toBuffer(pcm), at: pre, sync: sco.sync, tone: sco.tone, score, said: sco.said };
    const key = info.key(i);
    const prev = myTakes.get(key);
    myTakes.set(key, take);
    result(take, prev);
    if (info.upload) {
      take.uploading = true;
      renderLines();
      const res = await upload(E.wav(pcm), { kind: "take", round: info.round, line: i, at: pre.toFixed(3), sync: sco.sync, tone: sco.tone });
      take.uploading = false;
      if (res && res.file) take.file = res.file;
      else { take.failed = true; api.error((res && res.error) || "Your take didn't upload. Record it again."); }
    }
    still(info.def, info.clip, line.t + line.d * 0.5, null);
  }
  function toBuffer(pcm) {
    const c = E.audio(), b = c.createBuffer(1, pcm.length, E.RATE);
    b.copyToChannel(pcm, 0);
    return b;
  }
  async function upload(blob, params, onProgress) {
    const q = new URLSearchParams({ room: state.room, player: AceLive.playerId(), ...params });
    const url = `${AceLive.SERVER}/api/dub/upload?${q}`;
    if (onProgress) {                       // a video: show how far the upload has got
      return new Promise(resolve => {
        const x = new XMLHttpRequest();
        x.open("POST", url);
        x.setRequestHeader("Content-Type", "text/plain");
        x.upload.onprogress = e => e.lengthComputable && onProgress(e.loaded / e.total);
        x.onload = () => { try { resolve(JSON.parse(x.responseText)); } catch { resolve({ error: "The server said no (" + x.status + ")." }); } };
        x.onerror = () => resolve({ error: "The upload failed. Check your connection." });
        x.send(blob);
      });
    }
    try {
      const r = await fetch(url, { method: "POST", body: blob, headers: { "Content-Type": "text/plain" } });
      return await r.json();
    } catch { return { error: "The upload failed. Check your connection." }; }
  }
  // The score pops up over the scene.
  function result(take, prev) {
    const ov = $("screenOver");
    const stars = take.score >= 85 ? 3 : take.score >= 65 ? 2 : take.score >= 40 ? 1 : 0;
    const word = !take.said ? "I didn't hear anything" : ["Keep going", "Nice", "Great", "Perfect dub!"][stars];
    ov.innerHTML = `<div class="score-pop s${stars}">
      <div class="stars">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</div>
      <div class="big">${take.score}</div><div class="word">${esc(word)}</div>
      <div class="parts"><span>Sync <b>${take.sync}</b></span><span>Tone <b>${take.tone}</b></span></div>
      ${prev ? `<div class="vs">${take.score >= prev.score ? "▲" : "▼"} last take ${prev.score}</div>` : ""}
    </div>`;
    AceFX.sound(stars >= 2 ? "ding" : "tick");
    if (stars === 3) AceFX.confetti();
    clearTimeout(result.t);
    result.t = setTimeout(() => { ov.innerHTML = ""; }, 2600);
  }

  // Plays your whole dub so far (or the scene with no voices).
  async function watch(info, takes, label) {
    stopPlayer();
    const sc = await show(info.def, info.clip);
    if (!sc) return;
    needSound();
    screen.over = label ? { label } : null;
    playing = "watch";
    player = E.play(screen, { def: info.def, takes, preview: !Object.keys(takes || {}).length, onEnd: () => { player = null; playing = ""; renderLines(); } });
  }

  // ---- The line list (recording, and practice) ----------------------------------------------------------------------------
  let recInfo = null;
  function linesPanel(info) {
    recInfo = info;
    const sc = sceneOf(info.def, info.clip);
    const dock = $("dock");
    dock.innerHTML = `
      <div class="rec-panel">
        <div class="rec-head">
          <div><h3>${esc(sc ? sc.title : "Scene")}</h3><p class="muted small" id="recSub"></p></div>
          <div class="rec-actions">
            <button id="watchBtn" class="btn" type="button">▶ Watch my dub</button>
            ${info.upload ? `<button id="doneBtn" class="btn primary" type="button">I'm done</button>` : `<button id="backBtn" class="btn" type="button">Back to the lobby</button>`}
          </div>
        </div>
        <ol id="lineList" class="line-list"></ol>
        <p class="muted small tip">Headphones help: the scene's sound won't get into your mic. Press <b>Record</b>, wait for 3-2-1, and say the line when it reaches the red playhead.</p>
      </div>`;
    $("watchBtn").addEventListener("click", () => {
      const takes = {};
      info.def.lines.forEach(j => { const tk = myTakes.get(info.key(j)); if (tk) takes[j] = tk; });
      watch(info, takes, "YOUR DUB");
    });
    if ($("doneBtn")) $("doneBtn").addEventListener("click", () => {
      const done = state.done.includes(state.you);
      api.send(done ? "undone" : "done");
    });
    if ($("backBtn")) $("backBtn").addEventListener("click", () => { stopPlayer(); built = ""; recInfo = null; render(state, api); });
    renderLines();
  }
  function renderLines() {
    const info = recInfo, list = $("lineList");
    if (!info || !list) return;
    const sc = sceneOf(info.def, info.clip);
    if (!sc) return;
    list.innerHTML = "";
    info.def.lines.forEach(i => {
      const ln = sc.lines[i];
      const ch = sc.isClip ? { name: "Line " + (i + 1), color: "#a78bfa" } : sc.cast.find(c => c.id === ln.who) || {};
      const tk = myTakes.get(info.key(i));
      const li = document.createElement("li");
      li.className = "line-row" + (tk ? " has" : "");
      li.style.setProperty("--who", ch.color || "#a78bfa");
      const toneLabel = !sc.isClip && ln.tone ? E.tone(ln.tone).label : "Match the original";
      li.innerHTML = `
        <span class="who"><i></i>${esc(ch.name)}</span>
        <span class="text">${esc(ln.text || "(no words written for this line)")}<small>${esc(toneLabel)} · ${ln.d.toFixed(1)}s</small></span>
        <span class="take">${tk ? `<b class="sc">${tk.score}</b><small>sync ${tk.sync} · tone ${tk.tone}${tk.uploading ? " · saving…" : tk.failed ? " · not saved" : ""}</small>` : `<small class="muted">not recorded</small>`}</span>
        <span class="btns">
          ${tk ? `<button class="btn icon" type="button" data-hear="${i}" title="Hear your take">▶</button>` : ""}
          ${sc.isClip ? `<button class="btn icon" type="button" data-orig="${i}" title="Hear the original">👂</button>` : ""}
          <button class="btn rec" type="button" data-rec="${i}" ${rec.busy ? "disabled" : ""}><i class="dot"></i>${tk ? "Retake" : "Record"}</button>
        </span>`;
      list.appendChild(li);
    });
    list.querySelectorAll("[data-rec]").forEach(b => b.addEventListener("click", () => recordLine(info, +b.dataset.rec)));
    list.querySelectorAll("[data-hear]").forEach(b => b.addEventListener("click", () => {
      const i = +b.dataset.hear, ln = sc.lines[i];
      const takes = { [i]: myTakes.get(info.key(i)) };
      watch({ ...info, def: { ...info.def, from: Math.max(0, ln.t - 0.8), to: Math.min(sc.dur, ln.t + ln.d + 0.8) } }, takes);
    }));
    list.querySelectorAll("[data-orig]").forEach(b => b.addEventListener("click", () => {
      const i = +b.dataset.orig, ln = sc.lines[i];
      watch({ ...info, def: { ...info.def, lines: [], from: Math.max(0, ln.t - 0.8), to: Math.min(sc.dur, ln.t + ln.d + 0.8) } }, {});
    }));
    const sub = $("recSub");
    if (sub) {
      const got = info.def.lines.filter(j => myTakes.has(info.key(j))).length;
      const avg = got ? Math.round(info.def.lines.reduce((s, j) => s + (myTakes.get(info.key(j)) || { score: 0 }).score, 0) / info.def.lines.length) : 0;
      sub.textContent = `${got} of ${info.def.lines.length} lines recorded · dub score ${avg}` + (info.upload ? ` · ${state.done.length} of ${state.cast.length} players done` : "");
    }
    const done = $("doneBtn");
    if (done && state) {
      const me = state.done.includes(state.you);
      done.textContent = me ? "Not done yet" : "I'm done";
      done.classList.toggle("primary", !me);
    }
  }

  // ---- Lobby ------------------------------------------------------------------------------------------------------------
  let attract = 0;
  function attractLoop() {
    if (playing && playing !== "attract") return;
    if (!sceneList.length) return;
    const sc = sceneList[attract++ % sceneList.length];
    screen.setScene(sc);
    screen.over = { label: sc.title.toUpperCase() };
    playing = "attract";
    player = E.play(screen, {
      def: { from: 0, to: sc.dur, lines: sc.lines.map((_, i) => i) }, preview: true, sfx: false,
      onEnd: () => { player = null; playing = ""; setTimeout(() => { if (built === "lobby" && !playing) attractLoop(); }, 400); },
    });
  }

  function lobby(s) {
    if (built !== "lobby") {
      built = "lobby";
      stopPlayer();
      $("screenOver").innerHTML = "";
      $("dock").innerHTML = `
        <div class="lobby-grid">
          <section class="card">
            <h3>Your mic</h3>
            <p class="muted small">Do this once: it learns your normal voice, so shouting, whispering, high and low can be scored fairly.</p>
            <button id="micBtn" class="btn primary" type="button">🎙 Mic check</button>
            <div id="micOut" class="mic-out">${base ? `<p class="good">Mic checked. You can do it again any time.</p>` : ""}</div>
          </section>
          <section class="card">
            <h3>Practice</h3>
            <p class="muted small">Try any scene on your own while you wait. Nothing is shared.</p>
            <label class="field">Scene <select id="pracScene"></select></label>
            <button id="pracBtn" class="btn" type="button">Practice this scene</button>
          </section>
          <section class="card clips">
            <h3>Clan clips</h3>
            <p class="muted small">Upload your own short video (a League clip, something you filmed). Mark the lines, and everyone can dub it. Up to 60 seconds and 40 MB.</p>
            <button id="clipBtn" class="btn" type="button">⬆ Upload a clip</button>
            <ul id="clipList" class="clip-list"></ul>
          </section>
        </div>`;
      $("micBtn").addEventListener("click", () => micCheck($("micOut")));
      $("pracBtn").addEventListener("click", () => practice($("pracScene").value));
      $("clipBtn").addEventListener("click", uploader);
      scenesReady.then(() => {
        const sel = $("pracScene");
        if (sel) sel.innerHTML = sceneList.map(x => `<option value="o:${esc(x.id)}">${esc(x.title)}</option>`).join("") + clipOptions(s);
        attractLoop();
      });
    }
    const sel = $("pracScene");
    if (sel && sceneList.length) {
      const keep = sel.value;
      sel.innerHTML = sceneList.map(x => `<option value="o:${esc(x.id)}">${esc(x.title)}</option>`).join("") + clipOptions(s);
      if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
    }
    const list = $("clipList");
    list.innerHTML = s.clips.length ? "" : `<li class="muted small">No clips yet.</li>`;
    s.clips.forEach(c => {
      const li = document.createElement("li");
      li.innerHTML = `<span><b>${esc(c.title)}</b><small>${esc(c.byName)} · ${c.lines} line${c.lines === 1 ? "" : "s"} · ${Math.round(c.dur)}s</small></span>
        ${c.mine || s.isHost ? `<button class="link-btn" type="button">Delete</button>` : ""}`;
      const del = li.querySelector("button");
      if (del) del.addEventListener("click", () => { if (confirm(`Delete the clip "${c.title}" for everyone?`)) api.send("clip_delete", { id: c.id }); });
      list.appendChild(li);
    });
  }
  const clipOptions = s => (s.clips || []).map(c => `<option value="c:${esc(c.id)}">Clip: ${esc(c.title)}</option>`).join("");

  async function practice(value) {
    const [kind, id] = String(value || "").split(":");
    let def, clip = null;
    if (kind === "c") {
      clip = await clipMeta(id);
      if (!clip) return api.error("Couldn't load that clip.");
      def = { kind: "clip", scene: id, lines: clip.lines.map((_, i) => i), from: 0, to: clip.dur };
    } else {
      const sc = scenes[id];
      if (!sc) return;
      def = { kind: "orig", scene: id, lines: sc.lines.map((_, i) => i), from: 0, to: sc.dur };
    }
    stopPlayer();
    built = "practice";
    still(def, clip, 0.6, { label: "PRACTICE" });
    linesPanel({ def, clip, key: i => `p:${id}:${i}`, upload: false });
  }
  // A clip's lines (with the original voice measurements) for practice: the server only lists clips in the lobby.
  const clipCache = {};
  async function clipMeta(id) {
    if (clipCache[id]) return clipCache[id];
    return new Promise(resolve => {
      api.socket.timeout(6000).emit("action", { type: "clip_get", id }, (err, res) => {
        if (err || !res || !res.clip) return resolve(null);
        clipCache[id] = res.clip;
        resolve(res.clip);
      });
    });
  }

  // ---- Uploading a clip ---------------------------------------------------------------------------------------------------
  function uploader() {
    const box = modal(`
      <h2>Upload a clip</h2>
      <p class="muted small">Your own video only: a League clip, something you filmed. Up to 60 seconds. ACE finds the talking; check the lines, type what's said, and save.</p>
      <label class="field">Video <input id="upFile" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"></label>
      <div id="upEdit" hidden>
        <label class="field">Title <input id="upTitle" maxlength="40" placeholder="e.g. Baron steal gone wrong"></label>
        <video id="upVideo" class="up-video" playsinline controls></video>
        <canvas id="upWave" class="up-wave" width="1000" height="110"></canvas>
        <p class="muted small">Drag a line's edges on the waveform to fit. Click the waveform to jump there.</p>
        <ol id="upLines" class="up-lines"></ol>
        <button id="upAdd" class="btn" type="button">+ Add a line at the video's position</button>
      </div>
      <p id="upNote" class="muted small"></p>
      <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button id="upSave" class="btn primary" type="button" disabled>Save clip</button></div>`);
    let file = null, pcm = null, dur = 0, lines = [], feat = null, sel = -1;
    const note = t => { box.querySelector("#upNote").textContent = t; };
    const v = box.querySelector("#upVideo"), wave = box.querySelector("#upWave");
    box.querySelector("#upFile").addEventListener("change", async e => {
      file = e.target.files[0];
      if (!file) return;
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (!["mp4", "webm", "mov", "m4v"].includes(ext)) return note("Pick an MP4, WebM or MOV video.");
      if (file.size > 40e6) return note("That video is over 40 MB. Trim it shorter first.");
      note("Loading the video…");
      v.src = URL.createObjectURL(file);
      await new Promise(r => { v.onloadedmetadata = r; v.onerror = r; });
      dur = v.duration || 0;
      if (!dur || !isFinite(dur)) return note("That video won't play in this browser. Try an MP4.");
      if (dur > 60.5) return note(`That video is ${Math.round(dur)} seconds. Trim it to 60 seconds or less.`);
      note("Finding the talking…");
      try {
        const c = E.audio();
        const audioBuf = await c.decodeAudioData(await file.arrayBuffer());
        const mono = new Float32Array(audioBuf.length);
        for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
          const d = audioBuf.getChannelData(ch);
          for (let i = 0; i < d.length; i++) mono[i] += d[i] / audioBuf.numberOfChannels;
        }
        pcm = E.resample(mono, audioBuf.sampleRate, E.RATE);
      } catch {
        return note("That video has no sound I can read. Dubbing needs the original voices.");
      }
      feat = E.analyze(E.resample(pcm, E.RATE, 11025), 11025);
      lines = E.findLines(pcm, E.RATE).filter(l => l.t + l.d <= dur + 0.05);
      if (!lines.length) lines = [{ t: Math.min(1, dur / 4), d: Math.min(2.5, dur / 2), text: "" }];
      box.querySelector("#upTitle").value = file.name.replace(/\.[^.]+$/, "").slice(0, 40);
      box.querySelector("#upEdit").hidden = false;
      box.querySelector("#upSave").disabled = false;
      note(`Found ${lines.length} line${lines.length === 1 ? "" : "s"}. Check them, type the words (so subtitles show), and remove any that aren't voices.`);
      draw(); list();
    });
    function draw() {
      const g = wave.getContext("2d"), Wd = wave.width, Hd = wave.height;
      g.clearRect(0, 0, Wd, Hd);
      g.fillStyle = "#13111e"; g.fillRect(0, 0, Wd, Hd);
      const x = t => t / dur * Wd;
      lines.forEach((l, i) => {
        g.fillStyle = i === sel ? "rgba(255,210,63,.35)" : "rgba(167,139,250,.28)";
        g.fillRect(x(l.t), 0, x(l.d), Hd);
        g.fillStyle = i === sel ? "#ffd23f" : "#a78bfa";
        g.fillRect(x(l.t) - 2, 0, 4, Hd); g.fillRect(x(l.t + l.d) - 2, 0, 4, Hd);
        g.font = "700 14px Rajdhani, sans-serif"; g.fillText(String(i + 1), x(l.t) + 6, 16);
      });
      if (feat) {
        g.fillStyle = "#5eb3f2";
        const peak = Math.max(...feat.db);
        for (let i = 0; i < feat.n; i++) {
          const h = Math.max(1, (feat.db[i] - (peak - 50)) / 50 * Hd * 0.9);
          g.fillRect(i / feat.n * Wd, (Hd - h) / 2, Math.max(1, Wd / feat.n), h);
        }
      }
      g.fillStyle = "#ff4655"; g.fillRect(x(v.currentTime || 0) - 1, 0, 2, Hd);
    }
    v.addEventListener("timeupdate", draw);
    // Drag line edges
    let drag = null;
    const tAt = e => { const r = wave.getBoundingClientRect(); return Math.max(0, Math.min(dur, (e.clientX - r.left) / r.width * dur)); };
    wave.addEventListener("pointerdown", e => {
      const t = tAt(e), near = 0.012 * dur + 0.05;
      lines.forEach((l, i) => {
        if (Math.abs(t - l.t) < near) drag = { i, edge: "a" };
        else if (Math.abs(t - (l.t + l.d)) < near) drag = { i, edge: "b" };
      });
      if (drag) { sel = drag.i; wave.setPointerCapture(e.pointerId); }
      else { v.currentTime = t; sel = lines.findIndex(l => t >= l.t && t <= l.t + l.d); }
      draw(); list();
    });
    wave.addEventListener("pointermove", e => {
      if (!drag) return;
      const l = lines[drag.i], t = tAt(e);
      if (drag.edge === "a") { const endT = l.t + l.d; l.t = Math.min(t, endT - 0.4); l.d = endT - l.t; }
      else l.d = Math.max(0.4, Math.min(10, t - l.t));
      draw();
    });
    wave.addEventListener("pointerup", () => { if (drag) { lines.sort((a, b) => a.t - b.t); drag = null; list(); draw(); } });
    function list() {
      const ol = box.querySelector("#upLines");
      ol.innerHTML = "";
      lines.forEach((l, i) => {
        const li = document.createElement("li");
        li.className = i === sel ? "sel" : "";
        li.innerHTML = `<span class="n">${i + 1}</span><span class="tm">${l.t.toFixed(1)}–${(l.t + l.d).toFixed(1)}s</span>
          <input maxlength="90" placeholder="What's said (shows as a subtitle)" value="${esc(l.text)}">
          <button class="btn icon" type="button" title="Play this line">▶</button><button class="btn icon" type="button" title="Remove">✕</button>`;
        li.querySelector("input").addEventListener("input", e => { l.text = e.target.value; });
        const [playB, delB] = li.querySelectorAll("button");
        playB.addEventListener("click", () => {
          sel = i; draw();
          v.currentTime = Math.max(0, l.t - 0.3); v.play();
          clearTimeout(playB.t); playB.t = setTimeout(() => v.pause(), (l.d + 0.6) * 1000);
        });
        delB.addEventListener("click", () => { lines.splice(i, 1); sel = -1; list(); draw(); });
        ol.appendChild(li);
      });
    }
    box.querySelector("#upAdd").addEventListener("click", () => {
      if (lines.length >= 12) return note("12 lines is the most a clip can have.");
      const t = Math.min(Math.max(0, v.currentTime || 0), Math.max(0, dur - 1));
      lines.push({ t: +t.toFixed(2), d: Math.min(2, dur - t), text: "" });
      lines.sort((a, b) => a.t - b.t);
      sel = lines.findIndex(l => Math.abs(l.t - t) < 0.01);
      list(); draw();
    });
    box.querySelector("#upSave").addEventListener("click", async () => {
      if (!file || !lines.length) return note("Mark at least one line.");
      const btn = box.querySelector("#upSave");
      btn.disabled = true;
      $("modal").dataset.lock = "1";
      const ext = (file.name.split(".").pop() || "mp4").toLowerCase();
      const up = await upload(file, { kind: "clip", ext: ext === "m4v" ? "mp4" : ext }, k => note(`Uploading… ${Math.round(k * 100)}%`));
      if (!up || !up.id) { delete $("modal").dataset.lock; btn.disabled = false; return note((up && up.error) || "The upload failed."); }
      note("Saving the lines…");
      const out = lines.map(l => ({ t: +l.t.toFixed(2), d: +l.d.toFixed(2), text: l.text.trim(), ref: E.reference(pcm, E.RATE, l.t, l.d) }));
      const ok = await api.send("clip_save", { id: up.id, title: box.querySelector("#upTitle").value.trim(), dur: +dur.toFixed(2), lines: out });
      delete $("modal").dataset.lock;
      if (ok) { closeModal(); AceStage.toast("Clip saved. Tick Clan clips in the game settings to play it."); }
      else { btn.disabled = false; note("Couldn't save the clip."); }
    });
  }

  // ---- Round phases -----------------------------------------------------------------------------------------------------
  function intro(s) {
    const key = "intro" + s.round + (s.inCast ? "c" : "w");
    if (built === key) return;
    built = key;
    stopPlayer();
    const sc = sceneOf(s.def, s.clip);
    still(s.def, s.clip, s.def.from + 0.3);
    const cast = sc && !sc.isClip ? sc.cast.map(c => `<span class="chip" style="--who:${esc(c.color)}"><i></i>${esc(c.name)}</span>`).join("") : "";
    $("screenOver").innerHTML = `<div class="title-card">
      <small>Round ${s.round} of ${s.rounds}${s.def.lines.length === 1 ? " · Quick fire" : ""}</small>
      <h2>${esc(s.def.title)}</h2>
      <p>${esc(sc ? sc.blurb || (sc.isClip ? "A clan clip, uploaded by " + (sc.byName || "someone") + "." : "") : "")}</p>
      <div class="chips">${cast}</div>
      <p class="hint">${s.inCast ? `You'll dub ${s.def.lines.length === 1 ? "one line" : "every line, every voice"}. Get your mic ready!` : "You're watching this round."}</p>
    </div>`;
    $("dock").innerHTML = `<div class="banner">${s.inCast ? "Recording starts in a moment…" : "You'll be in the next round. Watch and vote!"}</div>`;
    AceFX.sound("chime");
  }

  function record(s) {
    const key = "record" + s.round + (s.inCast ? "c" : "w") + s.you;
    if (built !== key) {
      built = key;
      $("screenOver").innerHTML = "";
      stopPlayer();
      if (s.inCast) {
        const info = { def: s.def, clip: s.clip, key: i => `${s.round}:${i}`, upload: true, round: s.round };
        // Takes already on the server (after a reload) come back into the list
        Object.entries(s.mine || {}).forEach(([i, tk]) => {
          const k = `${s.round}:${i}`;
          if (myTakes.has(k)) return;
          myTakes.set(k, { at: tk.at, sync: tk.sync, tone: tk.tone, score: tk.score, file: tk.file, buffer: null });
          buffer(takeUrl(tk.file)).then(b => { const m = myTakes.get(k); if (m && m.file === tk.file) m.buffer = b; }).catch(() => {});
        });
        still(s.def, s.clip, s.def.from + 0.3, null);
        linesPanel(info);
      } else {
        recInfo = null;
        still(s.def, s.clip, s.def.from + 0.3, { label: "WATCHING" });
        $("dock").innerHTML = `<div class="banner">The others are recording their dubs. You'll dub from the next round.
          <button id="prevBtn" class="btn" type="button">▶ Watch the scene</button></div>`;
        $("prevBtn").addEventListener("click", () => watch({ def: s.def, clip: s.clip }, {}, "PREVIEW"));
      }
    }
    renderLines();
  }

  // The premiere: dub k plays from show.start + k * each, on everyone's screen together.
  let showing = -1, showLoading = new Map();
  function premiere(s) {
    const key = "show" + s.round;
    if (built !== key) {
      built = key;
      showing = -1;
      stopPlayer();
      $("screenOver").innerHTML = `<div class="title-card dim"><small>Premiere</small><h2>${esc(s.def.title)}</h2><p>${s.entries.length} dub${s.entries.length === 1 ? "" : "s"}. Lights down…</p></div>`;
      showLoading = new Map(s.entries.map((e, k) => [k, loadTakes(e.takes)]));
      show(s.def, s.clip);
      needSound();
    }
    strip(s, false);
  }
  function showLoop() {
    const s = state;
    if (!s || s.phase !== "show" || !s.show || !String(built).startsWith("show")) return;
    const elapsed = (serverNow() - s.show.start) / 1000;
    const k = Math.floor(elapsed / s.show.each);
    if (k < 0 || k >= s.show.count || k === showing) return;
    const into = elapsed - k * s.show.each;
    if (into > (s.def.to - s.def.from) - 0.5) return;           // in the gap after it: wait for the next
    showing = k;
    const entry = s.entries[k];
    (showLoading.get(k) || Promise.resolve({})).then(async takes => {
      if (showing !== k || state.phase !== "show") return;
      await show(s.def, s.clip);
      stopPlayer();
      showing = k;
      $("screenOver").innerHTML = "";
      const c = E.audio();
      const startMs = s.show.start + k * s.show.each * 1000;
      const start = c.currentTime + (startMs - serverNow()) / 1000;
      screen.over = { label: `DUB ${k + 1} OF ${s.show.count}${entry.mine ? " · YOURS" : ""}` };
      playing = "show";
      player = E.play(screen, { def: s.def, takes, start, onEnd: () => { if (showing === k) { player = null; playing = ""; } } });
      strip(state, false);
    });
  }

  function vote(s) {
    const key = "vote" + s.round;
    if (built !== key) {
      built = key;
      stopPlayer();
      $("screenOver").innerHTML = `<div class="title-card dim"><small>Vote</small><h2>Which dub was best?</h2><p>Watch any again, then vote. You can't vote for your own.</p></div>`;
    }
    strip(s, true);
  }

  // The row of dub cards: which is on (premiere), watch again and vote (vote), names (results).
  function strip(s, voting) {
    const dock = $("dock");
    let row = dock.querySelector(".strip");
    if (!row || row.dataset.k !== built) {
      dock.innerHTML = `<div class="strip-wrap"><p class="muted small" id="stripNote"></p><ol class="strip"></ol></div>`;
      row = dock.querySelector(".strip");
      row.dataset.k = built;
    }
    const note = $("stripNote");
    if (note) note.textContent = s.phase === "show" ? "Now showing. Sit back." : s.phase === "vote" ? `${s.voted} of ${s.voters} voted` : "";
    const sig = [s.phase, showing, s.myVote, voting, (s.entries || []).length].join("/");
    if (row.dataset.sig === sig) return;            // nothing on the cards changed: leave them (a click may be on its way)
    row.dataset.sig = sig;
    row.innerHTML = "";
    (s.entries || []).forEach((e, k) => {
      const li = document.createElement("li");
      const on = s.phase === "show" && k === showing;
      li.className = "film" + (on ? " on" : "") + (e.mine ? " mine" : "") + (s.myVote === k ? " voted" : "");
      const avg = Object.values(e.takes || {});
      li.innerHTML = `<div class="num">${k + 1}</div><div class="cap">${e.name ? esc(e.name) : e.mine ? "Your dub" : "Dub " + (k + 1)}</div>
        <div class="meta">${avg.length} line${avg.length === 1 ? "" : "s"}</div>
        ${voting ? `<div class="acts"><button class="btn icon" type="button" data-watch="${k}" title="Watch again">▶</button>
          <button class="btn ${s.myVote === k ? "primary" : ""}" type="button" data-vote="${k}" ${e.mine ? "disabled" : ""}>${e.mine ? "Yours" : s.myVote === k ? "Voted ✓" : "Vote"}</button></div>` : ""}`;
      row.appendChild(li);
    });
    row.querySelectorAll("[data-watch]").forEach(b => b.addEventListener("click", async () => {
      const k = +b.dataset.watch, takes = await loadTakes(s.entries[k].takes);
      watch({ def: s.def, clip: s.clip }, takes, `DUB ${k + 1}`);
    }));
    row.querySelectorAll("[data-vote]").forEach(b => b.addEventListener("click", () => { api.send("vote", { entry: +b.dataset.vote }); AceFX.sound("tick"); }));
  }

  function results(s) {
    const key = "results" + s.round;
    if (built === key) return;
    built = key;
    stopPlayer();
    const rows = s.last || [];
    const top = rows[0];
    $("screenOver").innerHTML = "";
    if (top) {
      const k = s.entries.findIndex(e => e.id === top.id);
      if (k >= 0) loadTakes(s.entries[k].takes).then(takes => { if (built === key) watch({ def: s.def, clip: s.clip }, takes, `WINNER: ${top.name.toUpperCase()}`); });
    }
    $("dock").innerHTML = `<div class="results">
      <h3>Round ${s.round}: ${esc(s.def.title)}</h3>
      <table><thead><tr><th></th><th>Dubber</th><th>Sync</th><th>Tone</th><th>Votes</th><th>Points</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.id === s.you ? "me" : ""}"><td>${i + 1}</td><td>${esc(r.name)} ${r.fav ? '<span class="fav">👑 Crowd favourite</span>' : ""}</td>
        <td>${r.sync}</td><td>${r.tone}</td><td>${r.votes}</td><td><b>+${r.pts}</b></td></tr>`).join("")}
      </tbody></table></div>`;
    AceFX.sound("chime");
  }

  function over(s) {
    const key = "over" + (s.history || []).length + "/" + s.result;
    if (built === key) return;
    built = key;
    stopPlayer();
    const ranked = [...s.seats].map(x => ({ ...x, pts: (s.scores || {})[x.id] || 0 })).sort((a, b) => b.pts - a.pts);
    const champs = ranked.filter(p => p.pts === (ranked[0] || {}).pts && p.pts > 0).map(p => p.name);
    $("screenOver").innerHTML = `<div class="title-card wrap-card"><small>That's a wrap</small><h2>${champs.length ? esc(champs.join(" & ")) + (champs.length > 1 ? " win!" : " wins!") : "Game over"}</h2>
      <div class="podium">${ranked.slice(0, 3).map((p, i) => `<div class="pod p${i + 1}"><b>${esc(p.name)}</b><span>${p.pts}</span><i>${i + 1}</i></div>`).join("")}</div></div>`;
    const hist = s.history || [];
    $("dock").innerHTML = `<div class="history"><h3>Every dub from this game</h3>
      ${hist.map((h, r) => `<div class="hist-round"><h4>Round ${h.round}: ${esc(h.def.title)}</h4><ul>
        ${h.entries.map((e, k) => `<li><span>${esc(e.name)}${e.id === s.you ? " (you)" : ""}</span>
          <button class="btn icon" type="button" data-hw="${r}:${k}" title="Watch">▶</button>
          <button class="btn" type="button" data-hs="${r}:${k}">Save video</button></li>`).join("")}
      </ul></div>`).join("") || `<p class="muted">Nobody recorded anything.</p>`}
      <p class="muted small">Save video plays the dub once and records it to a file on your device.</p></div>`;
    const entry = v => { const [r, k] = v.split(":").map(Number); const h = hist[r]; return { h, e: h.entries[k] }; };
    const clipFor = h => h.def.kind === "clip" ? (s.clips_used || {})[h.def.scene] : null;
    $("dock").querySelectorAll("[data-hw]").forEach(b => b.addEventListener("click", async () => {
      const { h, e } = entry(b.dataset.hw);
      $("screenOver").innerHTML = "";
      watch({ def: h.def, clip: clipFor(h) }, await loadTakes(e.takes), e.name.toUpperCase());
    }));
    $("dock").querySelectorAll("[data-hs]").forEach(b => b.addEventListener("click", async () => {
      const { h, e } = entry(b.dataset.hs);
      b.disabled = true; b.textContent = "Recording…";
      try {
        stopPlayer();
        $("screenOver").innerHTML = "";
        const takes = await loadTakes(e.takes);
        await show(h.def, clipFor(h));
        screen.over = { label: `${e.name.toUpperCase()} · ACE DUB OFF` };
        const out = await E.recordVideo(screen, { def: h.def, takes, onPlayer: p => { player = p; playing = "save"; } });
        player = null; playing = "";
        const a = document.createElement("a");
        a.href = URL.createObjectURL(out.blob);
        a.download = `ACE Dub Off - ${h.def.title} - ${e.name}.${out.ext}`;
        document.body.appendChild(a); a.click(); a.remove();
        b.textContent = "Saved ✓";
      } catch (err) {
        b.textContent = "Couldn't save";
        api.error(String(err && err.message || err));
      }
      b.disabled = false;
    }));
  }

  // ---- Scores ----------------------------------------------------------------------------------------------------------------
  function desks(s) {
    const board = $("board");
    board.innerHTML = "";
    if (!s.started) { board.hidden = true; return; }
    board.hidden = false;
    const ranked = [...s.seats].map((x, i) => ({ ...x, seat: i, pts: (s.scores || {})[x.id] || 0 })).sort((a, b) => b.pts - a.pts);
    ranked.forEach((p, r) => {
      const li = document.createElement("li");
      const busy = s.phase === "record" && s.cast.includes(p.id) && !s.done.includes(p.id);
      const done = s.phase === "record" && s.done.includes(p.id);
      li.className = "desk" + (p.id === s.you ? " me" : "") + (p.online ? "" : " away") + (busy ? " busy" : "") + (done ? " done" : "") + (r === 0 && p.pts ? " lead" : "");
      li.appendChild(AceFX.avatar(p.name, p.seat, "md"));
      const lines = (s.taken || {})[p.id] || 0;
      li.insertAdjacentHTML("beforeend", `<div class="desk-front"><span class="desk-name">${esc(p.name)}</span><b class="desk-pts">${p.pts}</b>
        <small class="desk-sub">${s.phase === "record" && s.cast.includes(p.id) ? (done ? "done ✓" : `${lines}/${s.def.lines.length} lines`) : `#${r + 1}`}</small></div>`);
      board.appendChild(li);
    });
  }

  // ---- Render ------------------------------------------------------------------------------------------------------------------
  function render(s, a) {
    api = a; state = s;
    if (s.now) clockOff = s.now - Date.now();
    if (!screen) screen = new E.Screen($("screen"));
    doClaim();
    $("stRound").textContent = s.started && !s.over ? `Round ${s.round} of ${s.rounds}` : s.over ? "Final cut" : "Lobby";
    const inGame = s.started && !s.over;
    if (!inGame && !s.over) {
      a.status("ACE Dub Off", "Everyone dubs the same scene. Best dub wins.");
      a.hint(s.players.find(p => p.id === s.you)?.role === "player" ? "" : "Take a seat to play.");
      if (built !== "practice") lobby(s);
    } else if (s.over) {
      a.status("That's a wrap", s.result);
      a.hint("");
      over(s);
    } else {
      if (built === "practice") built = "";
      closeModalIfUpload();
      const ph = s.phase;
      a.status(
        { intro: "Next scene", record: "Recording", show: "Premiere", vote: "Vote", results: "Results" }[ph] || "",
        { intro: s.def.title, record: s.inCast ? "Dub every line, then press I'm done." : "The others are recording.",
          show: "Watch every dub.", vote: "Pick your favourite.", results: "Here's how everyone did." }[ph] || "");
      a.hint("");
      if (ph === "intro") intro(s);
      else if (ph === "record") record(s);
      else if (ph === "show") premiere(s);
      else if (ph === "vote") vote(s);
      else if (ph === "results") results(s);
    }
    desks(s);
    tickClock();
  }
  function closeModalIfUpload() {
    const box = $("modal").querySelector("#upFile");
    if (box && !$("modal").dataset.lock) closeModal();
  }

  window.__dubTest = { micHelp };               // for the automated tests

  AceRoom.start({
    game: "dub", title: "ACE Dub Off",
    blurb: "Everyone dubs the same scene into their mic. Then the whole room watches every version and votes. Scored on sync and delivery.",
    players: "1–12 players, a mic each (headphones help).",
    options: [
      { key: "pack", label: "Scenes", multi: true, choices: [["originals", "ACE originals"], ["clips", "Clan clips (uploaded by you)"]] },
      { key: "rounds", label: "Rounds", choices: [["3", "3 rounds"], ["2", "2 rounds"], ["4", "4 rounds"], ["5", "5 rounds"], ["1", "1 round"]] },
      { key: "length", label: "Length", choices: [["scene", "Whole scene (every line)"], ["line", "Quick fire (one line a round)"]] },
      { key: "time", label: "Recording time", choices: [["120", "2 minutes"], ["90", "90 seconds"], ["180", "3 minutes"], ["240", "4 minutes"]] },
    ],
    rules: `<ol>
      <li>Everyone gets the same scene. Record every line in your own voice: press <b>Record</b>, wait for 3-2-1, and speak when the line hits the red playhead.</li>
      <li>Each take is scored for <b>sync</b> (talking while the line is on) and <b>tone</b> (how it should be said: shout, whisper, a question that rises, low and evil… or, on a clan clip, how close you are to the original voice). Retake as often as the clock allows.</li>
      <li>The <b>premiere</b>: every dub plays for the whole room, one after another, without names.</li>
      <li><b>Vote</b> for your favourite (not your own). Points: your dub score (up to 1000), +400 a vote, +200 for the crowd favourite.</li>
      <li>Upload your own clips in the lobby (your League plays, anything you filmed) and tick <b>Clan clips</b> to dub them.</li>
    </ol>`,
    myTurn: s => s.phase === "record" && s.inCast && !s.done.includes(s.you),
    iWon: s => Array.isArray(s.winner) && s.winner.includes(s.you),
    seatTag: (seat, s) => s.started ? `${(s.scores || {})[s.seats[seat].id] || 0} pts` : "",
    render,
  });
})();
