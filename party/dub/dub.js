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
  let scenes = {}, sceneList = [], scenesLoaded = false;
  const scenesReady = fetch("scenes.json?v=20261229a").then(r => r.json()).then(d => {
    sceneList = d.scenes || [];
    sceneList.forEach(s => { scenes[s.id] = s; });
  }).catch(() => {}).finally(() => { scenesLoaded = true; });

  // Your normal speaking voice (from the mic check): loudness and pitch the tones are judged against.
  // Mic settings for this browser: which mic, the boost for quiet mics, the browser's auto level, headphones.
  try { Object.assign(E.Mic.settings, JSON.parse(store.get("ace-dub-mic") || "{}")); } catch { /* defaults */ }
  const saveMic = () => store.set("ace-dub-mic", JSON.stringify(E.Mic.settings));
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
      if (local && local.file === tk.file && local.buffer) { out[k] = local; return; }   // (no buffer: still loading after a reload)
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
    const host = $("ytHost");
    host.closest(".screen-frame").classList.toggle("yt-mode", !!(sc.isClip && sc.yt));
    host.hidden = !(sc.isClip && sc.yt);
    if (ytGame && !(sc.isClip && sc.yt)) ytGame.pause();
    if (sc.isClip && sc.yt) {
      const y = ytv();
      try {
        await y.load(sc.yt.v, sc.yt.start, sc.yt.end);
      } catch (err) {
        ytProblem(err && err.message);
      }
      screen.setClip(sc, y);
    } else if (sc.isClip) {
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
  // YouTube clips play in YouTube's own player, over the top part of the screen.
  let ytGame = null, ytWarned = "";
  const ytv = () => ytGame || (ytGame = new E.YTClip($("ytHost")));
  function ytProblem(why) {
    const key = why + (state ? state.round : "");
    if (ytWarned === key) return;
    ytWarned = key;
    let html;
    if (why === "noembed") html = `<h2>This YouTube video won't play here</h2><p>Whoever posted it on YouTube doesn't let it play on other sites. Pick another video for this clip.</p>`;
    else if (why === "gone") html = `<h2>This YouTube video has gone</h2><p>It was taken down or made private.</p>`;
    else if (inDiscord()) html = `<h2>Discord won't play YouTube inside games</h2>
        <p>This clip is from YouTube. Open ACE Dub Off in your browser to see it. You keep your seat and your score, and you can stay in the Discord call.</p>
        <div class="row"><button id="handoffBtn" class="btn primary" type="button">Open in my browser</button></div>
        <p id="handoffNote" class="muted small"></p>`;
    else html = `<h2>YouTube didn't load</h2><p>Something on this computer (an ad blocker or a network filter) stopped YouTube's player. Allow youtube.com for this site and reload.</p>`;
    modal(html + `<div class="row end"><button class="btn" type="button" data-close>OK</button></div>`);
    const b = $("handoffBtn");
    if (b) b.addEventListener("click", handoff);
  }
  function stopPlayer() {
    if (player) { try { player.stop(); } catch { /* done */ } }
    player = null; playing = "";
  }
  function still(def, clip, t, over) {
    const sc = sceneOf(def, clip);
    if (!sc) return;
    if (sc.isClip) { show(def, clip).then(() => { (sc.yt ? ytv() : video()).currentTime = t ?? def.from; setTimeout(() => { screen.over = over || null; screen.draw(t ?? def.from); }, 200); }); return; }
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
    const timed = s && s.started && !s.over && ["write", "record", "vote"].includes(s.phase);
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
      const url = `https://games.aceclan.lol/party/dub/?room=${state.room}&claim=${res.token}`;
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
    if (!(await soundOn())) return;
    const c = E.audio();
    out.innerHTML = `<p class="mc-say">Say this out loud, normally:<br><b>"This is ACE Dub Off, and I am ready."</b></p><div class="meter"><i></i></div>`;
    const bar = out.querySelector(".meter i");
    const off = E.Mic.listen(l => { bar.style.width = Math.round(Math.max(0, Math.min(1, (l + 60) / 50)) * 100) + "%"; });
    const from = c.currentTime + 0.1;
    let pcm;
    try { pcm = await E.Mic.capture(from, from + 3.5); } catch {
      out.innerHTML = `<p class="bad">Your browser paused the sound, so the mic check stopped. Click Mic check again.</p>`;
      return;
    } finally { off(); }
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

  // The mic controls: pick the mic, boost it, see the level live, auto level. In the lobby and the record screen.
  function micPanel(el) {
    const st = E.Mic.settings;
    el.innerHTML = `
      <label class="field">Microphone <select class="mp-dev"><option value="">Default mic</option></select></label>
      <label class="field">Boost <span class="mp-row"><input class="mp-gain" type="range" min="1" max="6" step="0.25" value="${st.gain || 1}"><b class="mp-gv"></b></span></label>
      <div class="meter mp-meter"><i></i><span class="mp-mark" title="Aim for here when you talk normally"></span></div>
      <p class="mp-warn small muted">Talk normally: the bar should reach the white line.</p>
      <label class="mp-tick"><input class="mp-auto" type="checkbox" ${st.auto ? "checked" : ""}> Auto level (the browser evens out how loud you are)</label>
      <label class="mp-tick"><input class="mp-phones" type="checkbox" ${st.phones ? "checked" : ""}> I'm wearing headphones (a clearer voice: turns off the browser's call filters)</label>`;
    const q = c => el.querySelector(c);
    const gv = () => { q(".mp-gv").textContent = (+st.gain || 1).toFixed(2).replace(/\.?0+$/, "") + "×"; };
    gv();
    async function fill() {
      const list = await E.Mic.devices();
      const sel = q(".mp-dev");
      if (!sel) return;
      sel.innerHTML = `<option value="">Default mic</option>` + list.filter(d => d.deviceId && d.deviceId !== "default")
        .map((d, i) => `<option value="${esc(d.deviceId)}">${esc(d.label || "Microphone " + (i + 1))}</option>`).join("");
      sel.value = [...sel.options].some(o => o.value === st.deviceId) ? st.deviceId : "";
    }
    const changed = () => { saveMic(); if (base) q(".mp-warn").textContent = "Do the mic check again so scoring knows your new normal."; };
    const ensure = async () => { if (!E.Mic.stream) { await mic(); fill(); } };
    q(".mp-dev").addEventListener("focus", ensure, { once: true });
    q(".mp-dev").addEventListener("change", async e => {
      await E.Mic.reopen({ deviceId: e.target.value });
      if (!E.Mic.stream) await mic();
      changed();
    });
    q(".mp-gain").addEventListener("input", e => { E.Mic.setGain(e.target.value); gv(); });
    q(".mp-gain").addEventListener("change", () => { ensure(); changed(); });
    q(".mp-auto").addEventListener("change", async e => {
      await E.Mic.reopen({ auto: e.target.checked });
      if (!E.Mic.stream) await mic();
      changed();
    });
    q(".mp-phones").addEventListener("change", async e => {
      await E.Mic.reopen({ phones: e.target.checked });
      if (!E.Mic.stream) await mic();
      changed();
    });
    fill();
    let hold = -90;
    const t = setInterval(() => {
      if (!el.isConnected) { clearInterval(t); return; }
      const bar = q(".mp-meter i"), warn = q(".mp-warn");
      if (!E.Mic.stream) { bar.style.width = "0"; return; }
      const lvl = E.Mic.level;
      hold = Math.max(lvl, hold - 1.5);
      bar.style.width = Math.round(Math.max(0, Math.min(1, (lvl + 60) / 50)) * 100) + "%";
      if (E.Mic.clipping) { warn.textContent = "Too loud: it's clipping. Turn the boost down."; warn.className = "mp-warn small bad"; }
      else if (warn.classList.contains("bad")) { warn.textContent = "Talk normally: the bar should reach the white line."; warn.className = "mp-warn small muted"; }
    }, 80);
  }
  function micModal() {
    const box = modal(`<h2>Your mic</h2><p class="muted small">Quiet mic? Turn the boost up until your normal voice reaches the white line, without the bar hitting the end.</p>
      <div class="mic-set"></div><div class="row end"><button class="btn primary" type="button" data-close>Done</button></div>`);
    micPanel(box.querySelector(".mic-set"));
    mic();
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
  // Record one line (i a number) or several in one go (i an array of line indexes: "Whole scene in one take").
  async function recordLine(info, i) {
    if (rec.busy) return;
    const sc = sceneOf(info.def, info.clip);
    if (!sc || !(await mic())) return;
    if (!(await soundOn())) return;
    rec.busy = true;
    document.body.classList.add("on-air");      // lights the ON AIR sign on the studio set (shared/scene.css)
    renderLines();
    try {
      await takeLines(info, [].concat(i), sc);
    } catch (err) {
      stopPlayer();
      screen.over = null;
      api.error(err && err.message === "clock"
        ? "Your browser paused the sound, so the take stopped. Click Record again."
        : "That take didn't work. Click Record to try again.");
    } finally {
      rec.busy = false;
      document.body.classList.remove("on-air");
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
  // The part of a run-through that belongs to line i: from 1.8 s before it to 1 s after it, but never into the
  // neighbouring lines (so a whole-scene take cut into lines doesn't play anyone's words twice).
  function lineWindow(sc, idxs, k, pre, end) {
    const ln = sc.lines[idxs[k]], prev = sc.lines[idxs[k - 1]], next = sc.lines[idxs[k + 1]];
    let a = Math.max(pre, ln.t - 1.8), b = Math.min(end, ln.t + ln.d + 1.0);
    if (prev) a = Math.min(ln.t - 0.3, Math.max(a, prev.t + prev.d + 0.35));
    if (next) b = Math.max(ln.t + ln.d + 0.2, Math.min(b, next.t - 0.35));
    return [a, b];
  }
  // One recording: the count-in, the scene playing (old takes of the other lines included), your mic captured, then
  // cut into one take per recorded line, each scored, kept and uploaded.
  async function takeLines(info, idxs, sc) {
    stopPlayer();
    await show(info.def, info.clip);
    const c = E.audio();
    idxs = [...idxs].sort((x, y) => sc.lines[x].t - sc.lines[y].t);
    const first = sc.lines[idxs[0]], last = sc.lines[idxs[idxs.length - 1]];
    const pre = Math.max(0, first.t - 1.8), end = Math.min(sc.dur, last.t + last.d + 1.0);
    E.Mic.keep = Math.max(E.Mic.keep || 30, end - pre + 8);      // a long run-through must still be in the mic's memory
    // The line the lane follows at scene time t: the one being said, else the next one coming up.
    const laneAt = t => {
      for (const j of idxs) { const l = sc.lines[j]; if (t <= l.t + l.d + 0.4) return j; }
      return idxs[idxs.length - 1];
    };
    // Count in: 3, 2, 1
    for (const n of ["3", "2", "1"]) {
      screen.over = { countdown: n, lane: { line: idxs[0], trail: [] } };
      screen.draw(pre, {});
      E.sfx("count");
      await new Promise(r => setTimeout(r, 550));
    }
    const others = {};
    for (const j of info.def.lines) {
      const tk = myTakes.get(info.key(j));
      if (!idxs.includes(j) && tk) others[j] = tk;
    }
    const start = c.currentTime + 0.08;
    const trail = [];
    const off = E.Mic.listen((lvl, hz, t0) => {
      if (lvl < -55) return;
      trail.push({ t: pre + (t0 - start), st: hz ? E.toSt(hz) - voice().st : null, lvl: Math.max(0, Math.min(1, (lvl + 50) / 40)) });
      if (trail.length > 2000) trail.splice(0, 500);
    });
    E.sfx("go", start - 0.05);
    let liveEnd = null;
    const ended = new Promise(r => { liveEnd = r; });
    player = E.play(screen, {
      def: { from: pre, to: end, lines: info.def.lines }, takes: others, mute: idxs, start, liveMouth: true,
      onFrame: t => {
        const j = laneAt(t), l = sc.lines[j];
        screen.over = { lane: { line: j, trail }, rec: t >= l.t - 0.4 && t <= l.t + l.d + 0.6 };
      },
      onEnd: () => liveEnd(),
    });
    playing = "rec";
    const mine = player;
    let got;
    try {
      got = await E.Mic.take(start, start + (end - pre));
      await Promise.race([ended, new Promise(r => setTimeout(r, 3000))]);
    } finally { off(); }
    if (player === mine) { player = null; playing = ""; }      // (the premiere may have started meanwhile)
    const made = [];
    idxs.forEach((i, k) => {
      const [a, b] = idxs.length === 1 ? [pre, end] : lineWindow(sc, idxs, k, pre, end);
      const pcm = got.pcm.subarray(Math.round((a - pre) * E.RATE), Math.round((b - pre) * E.RATE));
      const full = got.full.slice(Math.round((a - pre) * got.rate), Math.round((b - pre) * got.rate));
      const sco = E.scoreLine(E.analyze(pcm), a, sc.lines[i], voice());
      const score = Math.round(0.55 * sco.sync + 0.45 * sco.tone);
      const take = { buffer: toBuffer(full, got.rate), full, rate: got.rate, at: a, sync: sco.sync, tone: sco.tone, score,
        said: sco.said, tips: sco.tips || [] };
      const key = info.key(i);
      made.push({ i, take, prev: myTakes.get(key) });
      myTakes.set(key, take);
    });
    if (made.length === 1) result(made[0].take, made[0].prev);
    else runResult(made, sc);
    if (info.upload) {
      made.forEach(m => { m.take.uploading = true; });
      renderLines();
      for (const { i, take } of made) {             // one at a time: the server keeps the newest take of each line
        const res = await upload(E.wav(take.full, take.rate), { kind: "take", round: info.round, line: i, at: take.at.toFixed(3), sync: take.sync, tone: take.tone });
        take.uploading = false;
        if (res && res.file) take.file = res.file;
        else { take.failed = true; api.error((res && res.error) || "Your take didn't upload. Record it again."); }
        renderLines();
      }
    }
    made.forEach(m => { delete m.take.full; });       // the buffer keeps the sound; the raw copy was only for the upload
    if (!info.upload || (state && state.phase === "record")) still(info.def, info.clip, last.t + last.d * 0.5, null);
  }
  function toBuffer(pcm, rate = E.RATE) {
    const c = E.audio(), b = c.createBuffer(1, Math.max(1, pcm.length), rate);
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
      ${take.tips && take.tips.length && stars < 3 ? `<div class="tip-line">💡 ${esc(take.tips[0])}</div>` : ""}
      ${prev ? `<div class="vs">${take.score >= prev.score ? "▲" : "▼"} last take ${prev.score}</div>` : ""}
    </div>`;
    AceFX.sound(stars >= 2 ? "ding" : "tick");
    if (stars === 3) AceFX.confetti();
    clearTimeout(result.t);
    result.t = setTimeout(() => { ov.innerHTML = ""; }, take.tips && take.tips.length && stars < 3 ? 3800 : 2600);
  }
  // After a whole-scene take: every line's score at once, with the weakest line's tip.
  function runResult(made, sc) {
    const ov = $("screenOver");
    const avg = Math.round(made.reduce((t, m) => t + m.take.score, 0) / made.length);
    const stars = avg >= 85 ? 3 : avg >= 65 ? 2 : avg >= 40 ? 1 : 0;
    const worst = made.reduce((w, m) => (m.take.score < w.take.score ? m : w), made[0]);
    ov.innerHTML = `<div class="score-pop run s${stars}">
      <div class="stars">${"★".repeat(stars)}${"☆".repeat(3 - stars)}</div>
      <div class="big">${avg}</div><div class="word">Whole scene in one take</div>
      <ol class="run-lines">${made.map(m => `<li><span>${esc(screen.lineText(m.i, sc.lines[m.i]) || "Line " + (m.i + 1))}</span><b>${m.take.score}</b>${m.prev ? `<small class="${m.take.score >= m.prev.score ? "up" : "down"}">${m.take.score >= m.prev.score ? "▲" : "▼"}${m.prev.score}</small>` : ""}</li>`).join("")}</ol>
      ${worst.take.tips && worst.take.tips.length && stars < 3 ? `<div class="tip-line">💡 Line ${made.indexOf(worst) + 1}: ${esc(worst.take.tips[0])}</div>` : ""}
    </div>`;
    AceFX.sound(stars >= 2 ? "ding" : "tick");
    if (stars === 3) AceFX.confetti();
    clearTimeout(result.t);
    result.t = setTimeout(() => { ov.innerHTML = ""; }, 5200);
  }

  // Plays your whole dub so far (or the scene with no voices).
  async function watch(info, takes, label, script) {
    stopPlayer();
    if (script !== undefined) screen.script = script || null;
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
            <button id="micSetBtn" class="btn" type="button" title="Mic settings">🎙 Mic</button>
            ${info.def.lines.length > 1 ? `<button id="runBtn" class="btn" type="button" title="Record every line in one go, the way actors do (key A)">⏺ Whole scene in one take</button>` : ""}
            <button id="watchBtn" class="btn" type="button">▶ Watch my dub</button>
            ${info.upload ? `<button id="doneBtn" class="btn primary" type="button">I'm done</button>` : `<button id="backBtn" class="btn" type="button">Back to the lobby</button>`}
          </div>
        </div>
        <ol id="lineList" class="line-list"></ol>
        <p class="muted small tip">Headphones help: the scene's sound won't get into your mic. Press <b>Record</b>, wait for 3-2-1, and say the line when it reaches the red playhead.
          <span class="keys">Keys: <kbd>R</kbd> next line · <kbd>1</kbd>-<kbd>9</kbd> that line${info.def.lines.length > 1 ? " · <kbd>A</kbd> whole scene" : ""} · <kbd>W</kbd> watch${info.upload ? " · <kbd>D</kbd> done" : ""}</span></p>
      </div>`;
    $("micSetBtn").addEventListener("click", micModal);
    if ($("runBtn")) $("runBtn").addEventListener("click", () => recordLine(info, info.def.lines));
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
      const toneLabel = (!sc.isClip || sc.yt) && ln.tone ? E.tone(ln.tone).label : sc.yt ? "Match the timing" : "Match the original";
      li.innerHTML = `
        <span class="who"><i></i>${esc(ch.name)}</span>
        <span class="text">${esc(screen.lineText(i, ln) || "(no words written for this line)")}<small>${esc(toneLabel)} · ${ln.d.toFixed(1)}s</small></span>
        <span class="take">${tk ? `<b class="sc">${tk.score}</b><small>sync ${tk.sync} · tone ${tk.tone}${tk.uploading ? " · saving…" : tk.failed ? " · not saved" : ""}</small>` : `<small class="muted">not recorded</small>`}
          ${tk && tk.tips && tk.tips.length && tk.score < 85 ? `<small class="row-tip">💡 ${esc(tk.tips[0])}</small>` : ""}</span>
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
    const ms = $("micSetBtn");
    if (ms) ms.disabled = rec.busy;
    const rb = $("runBtn");
    if (rb) rb.disabled = rec.busy;                // changing the mic mid-take would wipe the take
    const done = $("doneBtn");
    if (done && state) {
      const me = state.done.includes(state.you);
      done.textContent = me ? "Not done yet" : "I'm done";
      done.classList.toggle("primary", !me);
    }
  }

  // Keys on the recording screen (and practice): R records the next line you haven't done (or the first one again),
  // 1-9 that line, A the whole scene in one take, W watches your dub, D presses I'm done. Not while typing.
  document.addEventListener("keydown", e => {
    const info = recInfo;
    if (!info || !$("lineList") || rec.busy || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!$("modal").hidden) return;
    const k = e.key.toLowerCase(), lines = info.def.lines;
    let go = null;
    if (k === "r") go = lines.find(j => !myTakes.has(info.key(j))) ?? lines[0];
    else if (/^[1-9]$/.test(k) && +k <= lines.length) go = lines[+k - 1];
    else if (k === "a" && lines.length > 1) go = lines;
    else if (k === "w") { $("watchBtn").click(); e.preventDefault(); return; }
    else if (k === "d" && $("doneBtn")) { $("doneBtn").click(); e.preventDefault(); return; }
    if (go == null) return;
    e.preventDefault();
    recordLine(info, go);
  });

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
      if (screen) screen.script = null;
      $("screenOver").innerHTML = "";
      $("dock").innerHTML = `
        <div class="lobby-grid">
          <section class="card">
            <h3>Your mic</h3>
            <p class="muted small">Do this once: it learns your normal voice, so shouting, whispering, high and low can be scored fairly.</p>
            <button id="micBtn" class="btn primary" type="button">🎙 Mic check</button>
            <div id="micOut" class="mic-out">${base ? `<p class="good">Mic checked. You can do it again any time.</p>` : ""}</div>
            <details class="mic-more"><summary>Mic too quiet? Pick the mic and boost it</summary><div id="micSet" class="mic-set"></div></details>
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
      micPanel($("micSet"));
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
      li.innerHTML = `<span><b>${esc(c.title)}</b><small>${c.yt ? "YouTube · " : ""}${esc(c.byName)} · ${c.lines} line${c.lines === 1 ? "" : "s"} · ${Math.round(c.dur)}s</small></span>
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
      <p class="muted small">Paste a YouTube link, or pick a video file. Choose up to 60 seconds of it, mark the lines, type what's said, and save.</p>
      <div class="up-yt"><label class="field">YouTube link <span class="yt-row"><input id="upYT" placeholder="https://www.youtube.com/watch?v=…" autocomplete="off"><button id="upYTGo" class="btn primary" type="button">Load</button></span></label></div>
      <p class="up-or">or a video file</p>
      <label class="field">Video <input id="upFile" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v,.mkv"></label>
      <div id="upYTHost" class="up-ythost" hidden></div>
      <div id="upTrim" class="up-trim" hidden>
        <video id="upSrc" class="up-video" playsinline controls></video>
        <div class="trim-bar"><canvas id="trimBar" width="1000" height="44"></canvas></div>
        <div class="trim-row">
          <label class="field">Start <input id="trimStart" type="range" min="0" step="0.1" value="0"></label>
          <label class="field">Length <input id="trimLen" type="range" min="2" max="60" step="0.5" value="30"></label>
        </div>
        <p id="trimInfo" class="small"></p>
        <div class="row"><button id="trimPlay" class="btn" type="button">▶ Preview this part</button><button id="trimHere" class="btn" type="button">Start from the video's position</button><button id="trimCut" class="btn primary" type="button">✂ Cut this part</button></div>
      </div>
      <div id="upEdit" hidden>
        <label class="field">Title <input id="upTitle" maxlength="40" placeholder="e.g. Baron steal gone wrong"></label>
        <video id="upVideo" class="up-video" playsinline controls></video>
        <button id="upMark" class="btn mark-btn" type="button" hidden>● Mark a line</button>
        <canvas id="upWave" class="up-wave" width="1000" height="110"></canvas>
        <p id="upHint" class="muted small">Drag a line's edges on the waveform to fit. Click the waveform to jump there.</p>
        <ol id="upLines" class="up-lines"></ol>
        <button id="upAdd" class="btn" type="button">+ Add a line at the video's position</button>
      </div>
      <p id="upNote" class="muted small"></p>
      <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button id="upSave" class="btn primary" type="button" disabled>Save clip</button></div>`);
    let file = null, fileExt = "mp4", pcm = null, dur = 0, lines = [], feat = null, sel = -1;
    const note = t => { box.querySelector("#upNote").textContent = t; };
    let v = box.querySelector("#upVideo");
    const vFile = v, wave = box.querySelector("#upWave");
    const srcV = box.querySelector("#upSrc"), tS = box.querySelector("#trimStart"), tL = box.querySelector("#trimLen");
    let srcDur = 0, cutting = false, src = srcV, yt = null, ytInfo = null, mark = null;
    const ytHost = box.querySelector("#upYTHost");
    // ---- A YouTube link: plays in YouTube's player, nothing is downloaded ----
    async function loadYT() {
      if (cutting) return;
      const raw = box.querySelector("#upYT").value;
      const id = E.ytId(raw);
      if (!id) return note("That doesn't look like a YouTube link. Copy it from the address bar or the Share button.");
      let hint = 0;
      try { hint = E.ytTime(new URL(/^https?:/i.test(raw.trim()) ? raw.trim() : "https://" + raw.trim()).searchParams.get("t")); } catch { hint = 0; }
      box.querySelector("#upEdit").hidden = true;
      box.querySelector("#upSave").disabled = true;
      file = null;
      note("Loading YouTube…");
      ytHost.hidden = false;
      srcV.hidden = true;
      if (!yt) yt = new E.YTClip(ytHost);
      try {
        await yt.load(id, 0, 0, { controls: true });
      } catch (err) {
        const m = err && err.message;
        ytHost.hidden = true;
        return note(m === "noembed" ? "Whoever posted that video doesn't let it play on other sites. Try another upload of the same scene."
          : m === "gone" ? "That video is private or was taken down."
          : inDiscord() ? "Discord won't load YouTube inside games. Open ACE Dub Off in your browser to add YouTube clips."
          : "YouTube's player didn't load. An ad blocker might be stopping it.");
      }
      srcDur = yt.full;
      yt.end = srcDur;
      if (!srcDur) return note("YouTube didn't say how long that video is. Try again.");
      ytInfo = { v: id };
      src = yt;
      tS.max = Math.max(0, srcDur - 2).toFixed(1);
      tL.max = Math.min(60, srcDur).toFixed(1);
      tL.value = Math.min(20, srcDur);
      tS.value = Math.min(+tS.max, hint);
      yt.currentTime = +tS.value;
      box.querySelector("#trimCut").textContent = "✓ Use this part";
      box.querySelector("#upTrim").hidden = false;
      trimDraw();
      note(`That video is ${clock(srcDur)} long. Pick the part you want (up to 60 seconds), preview it, then press Use this part.`);
    }
    box.querySelector("#upYTGo").addEventListener("click", loadYT);
    box.querySelector("#upYT").addEventListener("keydown", e => { if (e.key === "Enter") loadYT(); });
    function useYT() {
      const [a, l] = part();
      yt.pause();
      yt.start = a; yt.end = a + l;
      ytInfo = { v: ytInfo.v, start: +a.toFixed(2), end: +(a + l).toFixed(2) };
      v = yt; dur = l; pcm = null; feat = null; sel = -1; lines = []; mark = null;
      yt.currentTime = 0;
      vFile.hidden = true;
      box.querySelector("#upTrim").hidden = true;
      box.querySelector("#upMark").hidden = false;
      box.querySelector("#upLines").classList.add("yt");
      box.querySelector("#upHint").textContent = "Play the video and press Mark a line when someone starts talking, and again when they stop. Type the words and pick how it's said: YouTube clips are scored on timing and delivery. Drag a line's edges on the bar to fine-tune.";
      box.querySelector("#upTitle").value = ((yt.p && yt.p.getVideoData && yt.p.getVideoData().title) || "").slice(0, 40);
      box.querySelector("#upEdit").hidden = false;
      box.querySelector("#upSave").disabled = false;
      note("");
      draw(); list();
    }
    box.querySelector("#upMark").addEventListener("click", () => {
      const b = box.querySelector("#upMark");
      if (!mark) {
        if (lines.length >= 12) return note("12 lines is the most a clip can have.");
        if (v.paused) v.play();
        mark = { t: Math.max(0, v.currentTime - 0.1) };
        b.classList.add("on"); b.textContent = "■ Press again when they stop";
        return;
      }
      const end = Math.min(dur, v.currentTime + 0.1);
      const l = { t: +mark.t.toFixed(2), d: +Math.max(0.4, Math.min(10, end - mark.t)).toFixed(2), text: "", tone: "normal" };
      mark = null;
      b.classList.remove("on"); b.textContent = "● Mark a line";
      lines.push(l); lines.sort((x, y) => x.t - y.t);
      sel = lines.indexOf(l);
      list(); draw();
      const inp = box.querySelectorAll("#upLines input")[sel];
      if (inp) inp.focus({ preventScroll: true });
    });
    const ytTick = setInterval(() => {
      if (!box.isConnected || !box.querySelector("#upTrim")) { clearInterval(ytTick); if (yt) yt.pause(); return; }
      if (!yt) return;
      if (!box.querySelector("#upTrim").hidden) trimDraw();
      else if (!box.querySelector("#upEdit").hidden) {
        if (!yt.paused && yt.currentTime > dur + 0.15) yt.pause();
        draw();
      }
    }, 120);
    box.querySelector("#upFile").addEventListener("change", async e => {
      const f = e.target.files[0];
      if (!f || cutting) return;
      const ext = (f.name.split(".").pop() || "").toLowerCase();
      if (!["mp4", "webm", "mov", "m4v", "mkv"].includes(ext)) return note("Pick an MP4, WebM, MOV or MKV video.");
      box.querySelector("#upEdit").hidden = true;
      box.querySelector("#upTrim").hidden = true;
      box.querySelector("#upSave").disabled = true;
      if (yt) yt.pause();
      ytHost.hidden = true; ytInfo = null; src = srcV; srcV.hidden = false; v = vFile; vFile.hidden = false;
      box.querySelector("#upMark").hidden = true;
      box.querySelector("#upLines").classList.remove("yt");
      box.querySelector("#trimCut").textContent = "✂ Cut this part";
      note("Loading the video…");
      srcV.src = URL.createObjectURL(f);
      await new Promise(r => { srcV.onloadedmetadata = r; srcV.onerror = r; });
      srcDur = srcV.duration || 0;
      if (!srcDur || !isFinite(srcDur)) return note("That video won't play in this browser. Try an MP4.");
      if (srcDur <= 60.5 && f.size <= 40e6 && ext !== "mkv") return useClip(f, ext === "m4v" ? "mp4" : ext, f.name);
      // Too long (or too big) to upload whole: choose a part and cut it here.
      tS.max = Math.max(0, srcDur - 2).toFixed(1);
      tL.max = Math.min(60, srcDur).toFixed(1);
      tL.value = Math.min(30, srcDur);
      tS.value = 0;
      box.querySelector("#upTrim").hidden = false;
      box.dataset.name = f.name;
      trimDraw();
      note(`That video is ${clock(srcDur)} long. Clips can be up to 60 seconds: pick the part you want, then press Cut.`);
    });
    const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
    const part = () => { const a = Math.min(+tS.value, srcDur - 1), l = Math.min(+tL.value, 60, srcDur - a); return [a, l]; };
    function trimDraw() {
      const c = box.querySelector("#trimBar"), g = c.getContext("2d"), W = c.width, H = c.height;
      const [a, l] = part(), x = t => t / srcDur * W;
      g.fillStyle = "#13111e"; g.fillRect(0, 0, W, H);
      g.fillStyle = "rgba(167,139,250,.35)"; g.fillRect(x(a), 0, Math.max(3, x(l)), H);
      g.fillStyle = "#a78bfa"; g.fillRect(x(a) - 2, 0, 4, H); g.fillRect(x(a + l) - 2, 0, 4, H);
      g.fillStyle = "#ff4655"; g.fillRect(x(src.currentTime || 0) - 1, 0, 2, H);
      box.querySelector("#trimInfo").textContent = `${ytInfo ? "Using" : "Cutting"} ${clock(a)} to ${clock(a + l)} (${l.toFixed(1)} seconds)`;
    }
    tS.addEventListener("input", () => { src.currentTime = +tS.value; trimDraw(); });
    tL.addEventListener("input", trimDraw);
    srcV.addEventListener("timeupdate", () => { if (!box.querySelector("#upTrim").hidden) trimDraw(); });
    box.querySelector("#trimBar").addEventListener("pointerdown", e => {
      const r = e.target.getBoundingClientRect();
      src.currentTime = Math.max(0, Math.min(srcDur, (e.clientX - r.left) / r.width * srcDur));
      trimDraw();
    });
    box.querySelector("#trimHere").addEventListener("click", () => { tS.value = Math.min(+tS.max, src.currentTime || 0); trimDraw(); });
    let previewT = 0;
    box.querySelector("#trimPlay").addEventListener("click", () => {
      const [a, l] = part();
      const p = src;
      p.currentTime = a; p.play();
      clearTimeout(previewT); previewT = setTimeout(() => p.pause(), l * 1000);
    });
    // The cut plays the chosen part once in real time and records the picture and sound.
    let srcNode = null;
    box.querySelector("#trimCut").addEventListener("click", async () => {
      if (cutting) return;
      if (ytInfo) { clearTimeout(previewT); return useYT(); }
      const [a, l] = part();
      const cap = srcV.captureStream ? srcV.captureStream() : srcV.mozCaptureStream ? srcV.mozCaptureStream() : null;
      if (!cap || !window.MediaRecorder) return note("This browser can't cut videos. Try Chrome or Edge, or trim it in another app first.");
      const types = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4;codecs=avc1,mp4a", "video/mp4"];
      const type = types.find(t => MediaRecorder.isTypeSupported(t));
      if (!type) return note("This browser can't cut videos. Try Chrome or Edge, or trim it in another app first.");
      cutting = true;
      clearTimeout(previewT);
      $("modal").dataset.lock = "1";
      const btns = box.querySelectorAll("#upTrim button, #upFile");
      btns.forEach(b => { b.disabled = true; });
      // Sound goes through Web Audio so the recording gets it at full volume.
      const c = E.audio();
      if (!srcNode) { srcNode = c.createMediaElementSource(srcV); srcNode.connect(c.destination); }
      const dest = c.createMediaStreamDestination();
      srcNode.connect(dest);
      const stream = new MediaStream([...cap.getVideoTracks(), ...dest.stream.getAudioTracks()]);
      srcV.pause();
      srcV.currentTime = a;
      await new Promise(r => { const done = () => { srcV.removeEventListener("seeked", done); r(); }; srcV.addEventListener("seeked", done); setTimeout(done, 3000); });
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 3_000_000, audioBitsPerSecond: 128_000 });
      const parts = [];
      rec.ondataavailable = ev => { if (ev.data && ev.data.size) parts.push(ev.data); };
      const stopped = new Promise(r => { rec.onstop = r; });
      rec.start(500);
      await srcV.play().catch(() => {});
      const deadline = performance.now() + (l + 15) * 1000;     // a video that stops playing can't hang the cut
      await new Promise(r => {
        const tick = () => {
          const k = (srcV.currentTime - a) / l;
          note(`Cutting… ${Math.min(100, Math.max(0, Math.round(k * 100)))}% (it plays through once)`);
          if (srcV.currentTime >= a + l || srcV.ended || performance.now() > deadline) return r();
          setTimeout(tick, 100);
        };
        tick();
      });
      srcV.pause();
      rec.stop();
      await stopped;
      srcNode.disconnect(dest);
      cutting = false;
      delete $("modal").dataset.lock;
      btns.forEach(b => { b.disabled = false; });
      const ext = type.startsWith("video/mp4") ? "mp4" : "webm";
      const blob = new Blob(parts, { type: type.split(";")[0] });
      if (blob.size > 40e6) return note("That part came out over 40 MB. Pick a shorter part.");
      const name = (box.dataset.name || "clip").replace(/\.[^.]+$/, "");
      box.querySelector("#upTrim").hidden = true;
      useClip(blob, ext, name, `${name} ${clock(a)}`);
    });
    async function useClip(blob, ext, name, title) {
      file = blob; fileExt = ext;
      note("Loading the video…");
      v.src = URL.createObjectURL(blob);
      await new Promise(r => { v.onloadedmetadata = r; v.onerror = r; });
      dur = v.duration || 0;
      if (dur === Infinity) {                // recorded WebM has no length written in; find it
        v.currentTime = 1e6;
        await new Promise(r => { v.ontimeupdate = () => { v.ontimeupdate = null; r(); }; setTimeout(r, 2000); });
        dur = v.duration; v.currentTime = 0;
      }
      if (!dur || !isFinite(dur)) return note("That video won't play in this browser. Try an MP4.");
      if (dur > 60.5) return note(`That video is ${Math.round(dur)} seconds. Clips can be up to 60.`);
      note("Finding the talking…");
      try {
        const c = E.audio();
        const audioBuf = await c.decodeAudioData(await blob.arrayBuffer());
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
      box.querySelector("#upTitle").value = (title || name.replace(/\.[^.]+$/, "")).slice(0, 40);
      box.querySelector("#upEdit").hidden = false;
      box.querySelector("#upSave").disabled = false;
      note(`Found ${lines.length} line${lines.length === 1 ? "" : "s"}. Check them, type the words (so subtitles show), and remove any that aren't voices.`);
      draw(); list();
    }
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
          ${ytInfo ? `<select title="How it's said">${Object.entries(E.TONES).map(([k, x]) => `<option value="${k}" ${k === (l.tone || "normal") ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>` : ""}
          <button class="btn icon" type="button" title="Play this line">▶</button><button class="btn icon" type="button" title="Remove">✕</button>`;
        li.querySelector("input").addEventListener("input", e => { l.text = e.target.value; });
        const toneSel = li.querySelector("select");
        if (toneSel) toneSel.addEventListener("change", e => { l.tone = e.target.value; });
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
      lines.push({ t: +t.toFixed(2), d: Math.min(2, dur - t), text: "", tone: "normal" });
      lines.sort((a, b) => a.t - b.t);
      sel = lines.findIndex(l => Math.abs(l.t - t) < 0.01);
      list(); draw();
    });
    box.querySelector("#upSave").addEventListener("click", async () => {
      if (ytInfo && ytInfo.end != null) {
        if (!lines.length) return note("Mark at least one line.");
        const btn = box.querySelector("#upSave");
        btn.disabled = true;
        note("Saving…");
        const ok = await api.send("clip_save_yt", { ...ytInfo, title: box.querySelector("#upTitle").value.trim(),
          lines: lines.map(l => ({ t: +l.t.toFixed(2), d: +l.d.toFixed(2), text: l.text.trim(), tone: l.tone || "normal" })) });
        if (ok) { closeModal(); AceStage.toast("Clip saved. Tick Clan clips in the game settings to play it."); }
        else { btn.disabled = false; note("Couldn't save the clip."); }
        return;
      }
      if (!file || !lines.length) return note("Mark at least one line.");
      const btn = box.querySelector("#upSave");
      btn.disabled = true;
      $("modal").dataset.lock = "1";
      const up = await upload(file, { kind: "clip", ext: fileExt }, k => note(`Uploading… ${Math.round(k * 100)}%`));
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
    screen.script = null;
    const sc = sceneOf(s.def, s.clip);
    still(s.def, s.clip, s.def.from + 0.3);
    const cast = sc && !sc.isClip ? sc.cast.map(c => `<span class="chip" style="--who:${esc(c.color)}"><i></i>${esc(c.name)}</span>`).join("") : "";
    $("screenOver").innerHTML = `<div class="title-card">
      <small>Round ${s.round} of ${s.rounds}${s.def.lines.length === 1 ? " · Quick fire" : ""}</small>
      <h2>${esc(s.def.title)}</h2>
      <p>${esc(sc ? sc.blurb || (sc.isClip ? "A clan clip, uploaded by " + (sc.byName || "someone") + "." : "") : "")}</p>
      <div class="chips">${cast}</div>
      <p class="hint">${s.inCast ? (s.gag ? `Gag dub: first you write your own words for ${s.def.lines.length === 1 ? "the line" : "every line"}, then you record them.` : `You'll dub ${s.def.lines.length === 1 ? "one line" : "every line, every voice"}. Get your mic ready!`) : "You're watching this round."}</p>
    </div>`;
    $("dock").innerHTML = `<div class="banner">${s.inCast ? "Recording starts in a moment…" : "You'll be in the next round. Watch and vote!"}</div>`;
    AceFX.sound("chime");
  }

  // Gag dub: write your own words for each line before recording. Saved as you type (no broadcast).
  let draft = {}, draftTimer = 0;
  function write(s) {
    const key = "write" + s.round + (s.inCast ? "c" : "w") + s.you;
    const sc = sceneOf(s.def, s.clip);
    if (built !== key) {
      built = key;
      stopPlayer();
      $("screenOver").innerHTML = "";
      draft = { ...(s.myScript || {}) };
      screen.script = s.inCast ? draft : null;
      still(s.def, s.clip, s.def.from + 0.3, s.inCast ? null : { label: "WATCHING" });
      if (!s.inCast || !sc) {
        $("dock").innerHTML = `<div class="banner">The others are writing their own lines. You'll dub from the next round.</div>`;
        return;
      }
      const rows = s.def.lines.map(i => {
        const ln = sc.lines[i];
        const ch = sc.isClip ? { name: "Line " + (i + 1), color: "#a78bfa" } : sc.cast.find(c => c.id === ln.who) || {};
        const lim = (s.limits || {})[i] || 60;
        const tone = (!sc.isClip || sc.yt) && ln.tone ? E.tone(ln.tone).label : "";
        return `<li class="write-row" style="--who:${esc(ch.color || "#a78bfa")}">
          <span class="who"><i></i>${esc(ch.name || "")}</span>
          <label class="write-field"><input data-line="${i}" maxlength="${lim}" placeholder="${esc(ln.text || "Your words")}" value="${esc(draft[i] || "")}" autocomplete="off" spellcheck="true">
            <small><span>${esc(ln.d.toFixed(1))} s${tone ? " · " + esc(tone) : ""}</span><span class="count" data-count="${i}"></span></small></label>
          <button class="btn icon" type="button" data-try="${i}" title="Play this line with your words">▶</button>
        </li>`;
      }).join("");
      $("dock").innerHTML = `<div class="rec-panel write-panel">
        <div class="rec-head">
          <div><h3>Write your lines</h3><p class="muted small" id="writeSub">Same timing, your words. Blank lines keep the original. Keep it short enough to say in time.</p></div>
          <div class="rec-actions">
            <button id="writeWatch" class="btn" type="button">▶ Play the scene with my words</button>
            <button id="writeDone" class="btn primary" type="button">Done writing</button>
          </div>
        </div>
        <ol class="line-list">${rows}</ol>
      </div>`;
      const save = () => {
        clearTimeout(draftTimer);
        draftTimer = setTimeout(() => api.send("script", { lines: draft }), 350);
      };
      const count = inp => {
        const c = $("dock").querySelector(`[data-count="${inp.dataset.line}"]`);
        if (c) c.textContent = `${inp.value.length}/${inp.maxLength}`;
      };
      $("dock").querySelectorAll("input[data-line]").forEach(inp => {
        count(inp);
        inp.addEventListener("input", () => { draft[inp.dataset.line] = inp.value.trim(); count(inp); save();
          const ln = sc.lines[+inp.dataset.line];
          if (!sc.isClip && !player) screen.draw(ln.t + Math.min(ln.d / 2, 1), {});
        });
        inp.addEventListener("focus", () => { const ln = sc.lines[+inp.dataset.line]; if (!sc.isClip && !player) screen.draw(ln.t + Math.min(ln.d / 2, 1), {}); });
        inp.addEventListener("keydown", e => {
          if (e.key !== "Enter") return;
          const all = [...$("dock").querySelectorAll("input[data-line]")], k = all.indexOf(inp);
          if (all[k + 1]) all[k + 1].focus(); else $("writeDone").focus();
        });
      });
      $("dock").querySelectorAll("[data-try]").forEach(b => b.addEventListener("click", () => {
        const ln = sc.lines[+b.dataset.try];
        watch({ def: { ...s.def, lines: [], from: Math.max(0, ln.t - 0.8), to: Math.min(sc.dur, ln.t + ln.d + 0.8) }, clip: s.clip }, {}, null, draft);
      }));
      $("writeWatch").addEventListener("click", () => watch({ def: s.def, clip: s.clip }, {}, "YOUR SCRIPT", draft));
      $("writeDone").addEventListener("click", () => {
        clearTimeout(draftTimer);
        api.send("script", { lines: draft });
        api.send(state.wrote.includes(state.you) ? "unwritten" : "written");
      });
    }
    const btn = $("writeDone");
    if (btn) {
      const me = (s.wrote || []).includes(s.you);
      btn.textContent = me ? "Keep writing" : "Done writing";
      btn.classList.toggle("primary", !me);
      const sub = $("writeSub");
      if (sub && me) sub.textContent = `Saved. ${s.wrote.length} of ${s.cast.length} done writing. Recording starts when everyone is.`;
    }
  }

  function record(s) {
    const key = "record" + s.round + (s.inCast ? "c" : "w") + s.you;
    if (built !== key) {
      built = key;
      $("screenOver").innerHTML = "";
      stopPlayer();
      screen.script = s.gag && s.inCast ? (s.myScript || {}) : null;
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
    if (s.gag && s.inCast) screen.script = s.myScript || {};   // words saved just as writing time ran out
    renderLines();
  }

  // The premiere: dub k plays from show.start + k * each, on everyone's screen together.
  let showing = -1, showLoading = new Map();
  function premiere(s) {
    const key = "show" + s.round;
    if (built !== key) {
      built = key;
      showing = -1;
      onScreen = -1;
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
      onScreen = k;
      screen.over = { label: `DUB ${k + 1} OF ${s.show.count}${entry.mine ? " · YOURS" : ""}` };
      screen.script = entry.script || null;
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
      onScreen = -1;
      $("screenOver").innerHTML = `<div class="title-card dim"><small>Vote</small><h2>Which dub was best?</h2><p>Watch any again (and react), then vote. You can't vote for your own.</p></div>`;
    }
    strip(s, true);
  }

  // The row of dub cards: which is on (premiere), watch again and vote (vote), names (results).
  function strip(s, voting) {
    const dock = $("dock");
    let row = dock.querySelector(".strip");
    if (!row || row.dataset.k !== built) {
      dock.innerHTML = `<div class="strip-wrap"><p class="muted small" id="stripNote"></p>
        <div class="react-bar" id="reactBar" role="group" aria-label="React to this dub">
          ${Object.entries(REACT_EMOJI).map(([k, em]) => `<button class="react-btn" type="button" data-react="${k}" title="${REACT_NAME[k]}">${em}<b data-rc="${k}"></b></button>`).join("")}
        </div><ol class="strip"></ol></div>`;
      row = dock.querySelector(".strip");
      row.dataset.k = built;
      dock.querySelectorAll("[data-react]").forEach(b => b.addEventListener("click", () => react(b.dataset.react)));
    }
    reactBar(s);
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
      onScreen = k;
      reactBar(state);
      watch({ def: s.def, clip: s.clip }, takes, `DUB ${k + 1}`, s.entries[k].script || null);
    }));
    row.querySelectorAll("[data-vote]").forEach(b => b.addEventListener("click", () => { api.send("vote", { entry: +b.dataset.vote }); AceFX.sound("tick"); }));
  }

  // ---- Reactions (premiere and re-watching) ------------------------------------------------------------------------
  // Tap an emoji while a dub plays: it floats up on everyone's screen, and the counts feed the end-of-game awards.
  const REACT_EMOJI = { laugh: "😂", fire: "🔥", clap: "👏", cringe: "😬" };
  const REACT_NAME = { laugh: "Funny (key 1)", fire: "Fire (key 2)", clap: "Applause (key 3)", cringe: "Cringe (key 4)" };
  let onScreen = -1, feedSeen = -1;
  function react(e) {
    const s = state;
    if (!s || !["show", "vote"].includes(s.phase) || onScreen < 0) return;
    floatReact(e, true);                                      // your own shows straight away; the feed skips it later
    api.socket.timeout(4000).emit("action", { type: "react", entry: onScreen, e }, () => {});
    mineSent.push(e);
  }
  const mineSent = [];
  function floatReact(e, mine) {
    const layer = $("reactLayer");
    if (!layer || layer.childElementCount > 40) return;
    const el = document.createElement("i");
    el.className = "react-fly" + (mine ? " mine" : "");
    el.textContent = REACT_EMOJI[e] || "";
    el.style.left = (8 + Math.random() * 84) + "%";
    el.style.setProperty("--drift", (Math.random() * 80 - 40).toFixed(0) + "px");
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }
  // The bar under the screen: which dub you're reacting to, and its counts so far.
  function reactBar(s) {
    const bar = $("reactBar");
    if (!bar) return;
    const live = onScreen >= 0 && (s.phase === "show" ? onScreen === showing : true);
    bar.classList.toggle("off", !live);
    bar.dataset.k = live ? onScreen : "";
    const counts = (s.reacts || {})[String(onScreen)] || {};
    bar.querySelectorAll("[data-rc]").forEach(b => { const n = counts[b.dataset.rc] || 0; b.textContent = n ? String(n) : ""; });
    bar.querySelectorAll("button").forEach(b => { b.disabled = !live; });
  }
  // New reactions from everyone: float the ones for the dub on screen now (yours already floated when you tapped).
  function reactFeed(s) {
    const feed = s.reactFeed || [];
    const top = feed.length ? feed[feed.length - 1].n : 0;
    if (feedSeen < 0 || top < feedSeen) { feedSeen = top; return; }    // first look (or a new round): don't replay old ones
    for (const r of feed) {
      if (r.n <= feedSeen) continue;
      if (r.k !== onScreen) continue;
      const k = mineSent.indexOf(r.e);
      if (k >= 0) { mineSent.splice(k, 1); continue; }
      floatReact(r.e, false);
    }
    feedSeen = top;
  }
  document.addEventListener("keydown", e => {
    if (!state || !["show", "vote"].includes(state.phase) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    const k = { 1: "laugh", 2: "fire", 3: "clap", 4: "cringe" }[e.key];
    if (k) { e.preventDefault(); react(k); }
  });

  const reactText = rx => Object.entries(rx || {}).filter(([, n]) => n).map(([k, n]) => `${REACT_EMOJI[k] || ""}${n}`).join(" ");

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
      const joint = rows.filter(r => r.pts === top.pts).length > 1;   // a tie on points: nobody is "the" winner
      const label = joint ? `JOINT TOP: ${top.name.toUpperCase()}` : `WINNER: ${top.name.toUpperCase()}`;
      if (k >= 0) loadTakes(s.entries[k].takes).then(takes => { if (built === key) watch({ def: s.def, clip: s.clip }, takes, label, s.entries[k].script || null); });
    }
    $("dock").innerHTML = `<div class="results">
      <h3>Round ${s.round}: ${esc(s.def.title)}</h3>
      <table><thead><tr><th></th><th>Dubber</th><th>Sync</th><th>Tone</th><th>Votes</th><th>Reactions</th><th>Points</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.id === s.you ? "me" : ""}"><td>${i + 1}</td><td>${esc(r.name)} ${r.fav ? '<span class="fav">👑 Crowd favourite</span>' : ""}</td>
        <td>${r.sync}</td><td>${r.tone}</td><td>${r.votes}</td><td class="rx">${reactText(r.reacts) || '<span class="muted">-</span>'}</td><td><b>+${r.pts}</b></td></tr>`).join("")}
      </tbody></table></div>`;
    AceFX.sound("chime");
  }

  function over(s) {
    const key = "over" + (s.history || []).length + "/" + s.result;
    if (built === key) return;
    built = key;
    stopPlayer();
    screen.over = null;                                       // the last round's WINNER label goes with it
    screen.script = null;
    const hist0 = (s.history || [])[0];
    if (hist0) still(hist0.def, hist0.def.kind === "clip" ? (s.clips_used || {})[hist0.def.scene] : null, hist0.def.from + 0.3, { label: "FINAL CUT" });
    const ranked = [...s.seats].map(x => ({ ...x, pts: (s.scores || {})[x.id] || 0 })).sort((a, b) => b.pts - a.pts);
    const champs = ranked.filter(p => p.pts === (ranked[0] || {}).pts && p.pts > 0).map(p => p.name);
    $("screenOver").innerHTML = `<div class="title-card wrap-card"><small>That's a wrap</small><h2>${champs.length ? esc(champs.join(" & ")) + (champs.length > 1 ? " win!" : " wins!") : "Game over"}</h2>
      <div class="podium">${ranked.slice(0, 3).map((p, i) => {
        const place = ranked.findIndex(q => q.pts === p.pts) + 1;      // ties share a place (and the step)
        return `<div class="pod p${place}" style="order:${[2, 1, 3][i]}"><b>${esc(p.name)}</b><span>${p.pts}</span><i>${place}</i></div>`;
      }).join("")}</div></div>`;
    const hist = s.history || [];
    const clipFor = h => h.def.kind === "clip" ? (s.clips_used || {})[h.def.scene] : null;
    const awards = s.awards || [];
    const awardIcon = { votes: "🎙", sync: "⏱", tone: "🎭", laugh: "😂", crowd: "🔥", retakes: "🔁" };
    $("dock").innerHTML = (awards.length ? `<div class="awards"><h3>Awards</h3><ul>${awards.map(a => `<li class="award${a.ids.includes(s.you) ? " me" : ""}">
        <i aria-hidden="true">${awardIcon[a.key] || "🏆"}</i><b>${esc(a.title)}</b><span>${esc(a.names.join(" & "))}</span><small>${esc(a.what)} · ${esc(a.value)}</small></li>`).join("")}</ul></div>` : "") +
      `<div class="history"><h3>Every dub from this game</h3>
      ${hist.map((h, r) => `<div class="hist-round"><h4>Round ${h.round}: ${esc(h.def.title)}</h4><ul>
        ${h.entries.map((e, k) => `<li><span>${esc(e.name)}${e.id === s.you ? " (you)" : ""}${reactText(e.reacts) ? ` <small class="rx">${reactText(e.reacts)}</small>` : ""}</span>
          <button class="btn icon" type="button" data-hw="${r}:${k}" title="Watch">▶</button>
          ${clipFor(h) && clipFor(h).yt ? "" : `<button class="btn" type="button" data-hs="${r}:${k}">Save video</button>`}</li>`).join("")}
      </ul></div>`).join("") || `<p class="muted">Nobody recorded anything.</p>`}
      <p class="muted small">Save video plays the dub once and records it to a file on your device. (Not for YouTube clips: those only play on YouTube.)</p></div>`;
    const entry = v => { const [r, k] = v.split(":").map(Number); const h = hist[r]; return { h, e: h.entries[k] }; };
    $("dock").querySelectorAll("[data-hw]").forEach(b => b.addEventListener("click", async () => {
      const { h, e } = entry(b.dataset.hw);
      $("screenOver").innerHTML = "";
      watch({ def: h.def, clip: clipFor(h) }, await loadTakes(e.takes), e.name.toUpperCase(), e.script || null);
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
        screen.script = e.script || null;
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
      const writing = s.phase === "write" && s.cast.includes(p.id);
      const wrote = writing && (s.wrote || []).includes(p.id);
      const busy = (s.phase === "record" && s.cast.includes(p.id) && !s.done.includes(p.id)) || (writing && !wrote);
      const done = (s.phase === "record" && s.done.includes(p.id)) || wrote;
      li.className = "desk" + (p.id === s.you ? " me" : "") + (p.online ? "" : " away") + (busy ? " busy" : "") + (done ? " done" : "") + (r === 0 && p.pts ? " lead" : "");
      li.appendChild(AceFX.avatar(p.name, p.seat, "md"));
      const lines = (s.taken || {})[p.id] || 0;
      li.insertAdjacentHTML("beforeend", `<div class="desk-front"><span class="desk-name">${esc(p.name)}</span><b class="desk-pts">${p.pts}</b>
        <small class="desk-sub">${writing ? (wrote ? "written ✓" : "writing…") : s.phase === "record" && s.cast.includes(p.id) ? (done ? "done ✓" : `${lines}/${s.def.lines.length} lines`) : `#${ranked.findIndex(q => q.pts === p.pts) + 1}`}</small></div>`);
      board.appendChild(li);
    });
  }

  // ---- Render ------------------------------------------------------------------------------------------------------------------
  function render(s, a) {
    api = a; state = s;
    if (s.now) clockOff = s.now - Date.now();
    if (!screen) screen = new E.Screen($("screen"));
    doClaim();
    if (!scenesLoaded && s.started && !s.over) {   // a round needs the scenes (a reload mid-game): draw it once they're here
      scenesReady.then(() => { if (state) render(state, api); });
      return;
    }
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
        { intro: "Next scene", write: "Writing", record: "Recording", show: "Premiere", vote: "Vote", results: "Results" }[ph] || "",
        { intro: s.def.title, write: s.inCast ? "Write your own words for each line." : "The others are writing.", record: s.inCast ? "Dub every line, then press I'm done." : "The others are recording.",
          show: "Watch every dub.", vote: "Pick your favourite.", results: "Here's how everyone did." }[ph] || "");
      a.hint("");
      if (ph === "intro") intro(s);
      else if (ph === "write") write(s);
      else if (ph === "record") record(s);
      else if (ph === "show") { premiere(s); reactFeed(s); }
      else if (ph === "vote") { vote(s); reactFeed(s); }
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
      { key: "script", label: "Script", choices: [["orig", "Say the lines as written"], ["write", "Gag dub: write your own lines first"]] },
    ],
    rules: `<ol>
      <li>Everyone gets the same scene. Record every line in your own voice: press <b>Record</b>, wait for 3-2-1, and speak when the line hits the red playhead.</li>
      <li>Each take is scored for <b>sync</b> (talking while the line is on) and <b>tone</b> (how it should be said: shout, whisper, a question that rises, low and evil… or, on a clan clip, how close you are to the original voice). Retake as often as the clock allows: after every take you get a tip on what cost you points (came in late, not loud enough, didn't rise at the end). <b>Whole scene in one take</b> records every line in one go and cuts it into lines for you.</li>
      <li>The <b>premiere</b>: every dub plays for the whole room, one after another, without names. Tap 😂 🔥 👏 😬 (or keys 1-4) to react: everyone sees them float up.</li>
      <li><b>Vote</b> for your favourite (not your own). Points: your dub score (up to 1000), +400 a vote, +200 for the crowd favourite. At the end: awards for the most votes, best sync, best delivery, biggest laughs, most reactions and most retakes.</li>
      <li><b>Gag dub</b> (Script setting): before recording, everyone writes their own words for every line (same timing, same characters). Each dub plays with its own subtitles, so the jokes count as much as the voices. Lines left blank keep the original words.</li>
      <li>Upload your own clips in the lobby (your League plays, anything you filmed) and tick <b>Clan clips</b> to dub them.</li>
    </ol>`,
    myTurn: s => s.phase === "record" && s.inCast && !s.done.includes(s.you),
    iWon: s => Array.isArray(s.winner) && s.winner.includes(s.you),
    seatTag: (seat, s) => s.started ? `${(s.scores || {})[s.seats[seat].id] || 0} pts` : "",
    render,
  });
})();
