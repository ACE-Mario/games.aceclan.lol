// Sound Check: guess the League champion from one of their sounds.
// Each round is a champion and one of their sounds: the pick voice line, the ban voice line or the champion
// select sound effect. Champions (names, pictures, classes) come from Riot's Data Dragon; the sounds from
// CommunityDragon, a public mirror of the League client's files.
//
// Three sets to play:
//   - Endless: random sounds for as long as you like, with a streak per way of answering.
//   - Today's 10: the same ten sounds for everyone today (picked from the day number), Type it only, with a
//     short clip that grows after each miss (3 points first guess, 2 second, 1 third). Progress is saved, so a
//     refresh doesn't reroll it, and the result copies as an emoji row for Discord.
//   - My misses: only champions you've missed before. Get one right twice and it leaves the list. Practice
//     only, so it never touches your streaks.
// Two ways to answer (Endless and My misses): type the champion (three guesses, hints after misses, nicknames
// like "mf" or "j4" work) or Choices (pick from four portraits, one go).
//
// Sounds are fetched ahead of time where the sound server allows it: the next round is ready before you
// press Next, a missing sound is swapped for another before you ever see it, and the panel draws the sound's
// real waveform. If the fetch isn't allowed, the plain <audio> player is used as before.
(async () => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX || { sound() {}, confetti() {}, soundButton() {} };
  const DD = "https://ddragon.leagueoflegends.com";
  const CD = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1";
  const TRIES = 3, RECENT = 40;                 // don't repeat any of the last 40 champions
  const DAILY_N = 10;                           // sounds in Today's 10
  const KINDS = {
    pick: { label: "Pick voice line", what: "what they say when you lock them in", path: "champion-choose-vo" },
    ban: { label: "Ban voice line", what: "what they say when they're banned", path: "champion-ban-vo" },
    sfx: { label: "Select sound", what: "the sound effect when you pick them", path: "champion-sfx-audios" },
  };
  const KIND_KEYS = Object.keys(KINDS);
  const MODES = { type: "Type it", choices: "Choices" };
  const SETS = { endless: "Endless", daily: "Today's 10", misses: "My misses" };
  // Short clip: how much of the sound each guess hears (share of its length), with a floor in seconds so a
  // short voice line is never cut to nothing. The last step is always the whole sound.
  const CLIP = [0.4, 0.7, 1], CLIP_MIN = 0.7;
  // Nicknames people type in chat, mapped to Data Dragon ids (ids, not names, so they survive renames).
  const NICKS = {
    mf: "MissFortune", tf: "TwistedFate", j4: "JarvanIV", jarvan: "JarvanIV", ww: "Warwick", asol: "AurelionSol",
    gp: "Gangplank", lb: "Leblanc", kog: "KogMaw", mundo: "DrMundo", dr: "DrMundo", nunu: "Nunu", xin: "XinZhao",
    yi: "MasterYi", my: "MasterYi", tk: "TahmKench", tahm: "TahmKench", cass: "Cassiopeia", kass: "Kassadin",
    voli: "Volibear", heimer: "Heimerdinger", donger: "Heimerdinger", morde: "Mordekaiser", naut: "Nautilus",
    renata: "Renata", ksante: "KSante", kaisa: "Kaisa", velkoz: "Velkoz", chogath: "Chogath", cho: "Chogath",
    reksai: "RekSai", khazix: "Khazix", kha: "Khazix", belveth: "Belveth", bel: "Belveth", fiddle: "Fiddlesticks",
    fid: "Fiddlesticks", blitz: "Blitzcrank", trynd: "Tryndamere", noc: "Nocturne", malph: "Malphite",
    ez: "Ezreal", cait: "Caitlyn", mord: "Mordekaiser", panth: "Pantheon", hec: "Hecarim", ori: "Orianna",
    sej: "Sejuani", shyv: "Shyvana", vlad: "Vladimir", wu: "MonkeyKing", wukong: "MonkeyKing", nid: "Nidalee",
    kat: "Katarina", liss: "Lissandra", rengo: "Rengar", sol: "AurelionSol", zil: "Zilean", ali: "Alistar",
    kayle: "Kayle", karth: "Karthus", lee: "LeeSin", leesin: "LeeSin", seraph: "Seraphine", yuumi: "Yuumi",
  };
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: fine */ } },
  };
  document.querySelector(".top")?.append(FX.soundButton?.() || "");

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

  // ---- Champions --------------------------------------------------------------------------------------
  let champs;
  try {
    const ver = (await (await fetch(`${DD}/api/versions.json`)).json())[0];
    const data = (await (await fetch(`${DD}/cdn/${ver}/data/en_US/champion.json`)).json()).data;
    champs = Object.values(data).sort((a, b) => a.id.localeCompare(b.id)).map(c => ({
      id: c.id, key: c.key, name: c.name, title: c.title, cls: c.tags[0] || "", img: `${DD}/cdn/${ver}/img/champion/${c.id}.png`,
    }));
  } catch {
    if (window.AceDaily) AceDaily.failed($("play"), "Couldn't load the champions. Check your connection and try again.");
    else $("play").innerHTML = `<p class="muted">Couldn't load the champions. Refresh to try again.</p>`;
    return;
  }
  const byId = Object.fromEntries(champs.map(c => [c.id, c]));
  const byName = Object.fromEntries(champs.map(c => [c.name, c]));
  const nickFor = Object.fromEntries(Object.entries(NICKS).filter(([, id]) => byId[id]).map(([n, id]) => [norm(n), id]));

  // ---- Settings and records kept in this browser ------------------------------------------------------
  let kinds = store.get("voices-kinds", KIND_KEYS).filter(k => KINDS[k]);
  if (!kinds.length) kinds = KIND_KEYS.slice();
  let mode = MODES[store.get("voices-mode", "type")] ? store.get("voices-mode", "type") : "type";
  let set = SETS[store.get("voices-set", "endless")] ? store.get("voices-set", "endless") : "endless";
  let clipOn = store.get("voices-clip", false);              // Short clip in Endless / My misses (Today's 10 always has it)
  let volume = Math.min(1, Math.max(0.05, +store.get("voices-vol", 0.8) || 0.8));
  const recent = store.get("voices-recent", []);
  // Score per way of answering: { streak, best, right, played }. Only Endless counts here.
  const scores = store.get("voices-scores", {});
  const sc = () => (scores[mode] ||= { streak: 0, best: 0, right: 0, played: 0 });
  // Your ears: per champion { seen, right, owe }. owe = how many more right answers until it leaves My misses.
  const ears = store.get("voices-ears", {});
  const owed = () => Object.keys(ears).filter(id => ears[id].owe > 0 && byId[id]);
  const session = [];                 // this visit's rounds, newest first, for the list under the game

  // Today's number, for Today's 10 and the Stats calendar (the same day as the daily games).
  let D = { day: 0 };
  if (window.AceDaily && window.AceDay) D = await AceDaily.day(() => AceDay.today()).catch(() => D);
  if (!D.day && window.AceDay) D = { day: await AceDay.today().catch(() => 0) };
  const dailyKey = () => `voices-daily-${D.day}`;
  // Today's 10 save: { at: walk position of the next sound, res: [{ id, kind, tries, right }], cur: { id, kind, at, guesses } }.
  const daily = () => store.get(dailyKey(), { at: 0, res: [] });
  if (set === "daily" && !D.day) set = "endless";

  // ---- Sounds: fetch ahead, check they exist, read their waveform -------------------------------------
  // loadSound(src) -> { url, peaks, duration } once fetched, { url: src, direct: true } if the fetch isn't
  // allowed (the <audio> player then loads it itself), or null if the sound doesn't exist (404).
  const cache = new Map();
  let decoder = null;
  function peaksOf(buf, n = 56) {
    const ch = buf.getChannelData(0), step = Math.max(1, Math.floor(ch.length / n)), out = [];
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let j = i * step, e = Math.min(ch.length, j + step); j < e; j += 4) m = Math.max(m, Math.abs(ch[j]));
      out.push(m);
    }
    const top = Math.max(...out, 1e-4);
    return out.map(v => v / top);
  }
  function loadSound(src) {
    if (cache.has(src)) return cache.get(src);
    const job = (async () => {
      let r;
      try { r = await fetch(src); } catch { return { url: src, direct: true }; }   // blocked or offline: let <audio> try
      if (!r.ok) return null;
      const bytes = await r.arrayBuffer();
      const url = URL.createObjectURL(new Blob([bytes], { type: r.headers.get("content-type") || "audio/ogg" }));
      let peaks = null, duration = 0;
      try {
        // An offline context decodes without needing a click first (browsers only lock live playback).
        decoder ||= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100);
        const buf = await decoder.decodeAudioData(bytes.slice(0));
        duration = buf.duration;
        peaks = peaksOf(buf);
      } catch { /* the <audio> player may still manage it; we just have no waveform */ }
      return { url, peaks, duration };
    })();
    cache.set(src, job);
    return job;
  }
  const srcOf = (champ, kind) => `${CD}/${KINDS[kind].path}/${champ.key}.ogg`;

  // Four portraits for Choices: three others, at least two of the same class so it isn't a giveaway.
  function choicesFor(champ) {
    const others = champs.filter(c => c.id !== champ.id);
    const pickFrom = list => list.splice(Math.floor(Math.random() * list.length), 1)[0];
    const sameLeft = others.filter(c => c.cls === champ.cls), allLeft = others.slice(), wrong = [];
    while (wrong.length < 3) {
      const c = wrong.length < 2 && sameLeft.length ? pickFrom(sameLeft) : pickFrom(allLeft);
      if (c && !wrong.includes(c)) wrong.push(c);
    }
    // A fair shuffle (sorting with a random compare puts the answer in some spots far more often than others).
    const list = [champ, ...wrong];
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    return list;
  }
  const makeRound = (champ, kind, sound, extra = {}) =>
    ({ champ, kind, src: srcOf(champ, kind), sound, guesses: [], choices: choicesFor(champ), set, ...extra });

  // A random round from a pool of champions, trying other kinds (then other champions) if a sound is missing.
  async function randomRound(poolIds) {
    for (let tries = 0; tries < 8; tries++) {
      // Endless skips champions you heard lately; My misses is meant to bring them back, so it doesn't.
      const fresh = set === "endless" ? poolIds.filter(id => !recent.includes(id)) : poolIds;
      const pool = fresh.length ? fresh : poolIds;
      const champ = byId[pool[Math.floor(Math.random() * pool.length)]];
      if (set === "endless") {
        recent.push(champ.id);
        while (recent.length > Math.min(RECENT, champs.length - 1)) recent.shift();
        store.set("voices-recent", recent);
      }
      const order = kinds.slice().sort(() => Math.random() - 0.5);   // tiny list, a rough shuffle is fine here
      for (const kind of order) {
        const sound = await loadSound(srcOf(champ, kind));
        if (sound) return makeRound(champ, kind, sound);
      }
    }
    const champ = byId[poolIds[0]];
    return makeRound(champ, kinds[0], null);              // every try missing: the panel offers Skip
  }

  // Today's 10: everyone walks the same shuffled list of champions with the same kind order, skipping any
  // sound that doesn't exist, so the ten are the same for everyone today.
  let walk = null;
  function dailyWalk() {
    if (walk) return walk;
    const ids = champs.map(c => c.id);                      // already sorted by id
    walk = AceDay.shuffle(ids, AceDay.rng(D.day, 4107));
    return walk;
  }
  function dailyKinds(i) {
    const r = AceDay.rng(D.day * 1000 + i, 4108)();
    const s = Math.floor(r * KIND_KEYS.length);
    return [...KIND_KEYS.slice(s), ...KIND_KEYS.slice(0, s)];
  }
  async function dailyRound() {
    const sv = daily();
    if (sv.cur && byId[sv.cur.id]) {                         // a sound already started: pick it back up
      const champ = byId[sv.cur.id];
      return makeRound(champ, sv.cur.kind, await loadSound(srcOf(champ, sv.cur.kind)), { at: sv.cur.at, guesses: sv.cur.guesses || [] });
    }
    const w = dailyWalk();
    for (let i = sv.at; i < w.length; i++) {
      const champ = byId[w[i]];
      for (const kind of dailyKinds(i)) {
        const sound = await loadSound(srcOf(champ, kind));
        if (!sound) continue;
        sv.cur = { id: champ.id, kind, at: i, guesses: [] };
        store.set(dailyKey(), sv);
        return makeRound(champ, kind, sound, { at: i });
      }
    }
    return null;
  }
  const dailyDone = () => daily().res.length >= DAILY_N;

  // The next round for the set you're on. Endless and My misses get it fetched while you play this one.
  let round = null, pending = null;
  async function nextRound() {
    if (set === "daily") return dailyRound();
    if (set === "misses") { const o = owed(); return o.length ? randomRound(o.length > 1 ? o.filter(id => id !== round?.champ.id) : o) : null; }
    return randomRound(champs.map(c => c.id));
  }
  function prefetch() { pending = set === "daily" ? null : nextRound(); }
  if (LOCAL) window.voicesRound = () => round;   // for testing on this PC

  // ---- Playing a sound ----------------------------------------------------------------------------------
  const audio = new Audio();
  audio.preload = "auto";
  audio.volume = volume;
  let stopTimer = 0, limitSec = 0, raf = 0;
  // How much of this round's sound you may hear now (0 = all of it).
  function clipLimit(rd) {
    if (!rd || rd.over || mode === "choices" && rd.set !== "daily") return 0;
    if (rd.set !== "daily" && !clipOn) return 0;
    const step = Math.min(rd.guesses.length, CLIP.length - 1);
    if (step === CLIP.length - 1) return 0;
    const len = rd.sound?.duration || 0;
    return len ? Math.min(len, Math.max(CLIP_MIN, len * CLIP[step])) : [1, 2][step];
  }
  function stopAudio() {
    audio.pause();
    clearTimeout(stopTimer);
    cancelAnimationFrame(raf);
    document.querySelectorAll(".play-btn.on").forEach(b => b.classList.remove("on"));
    document.querySelector(".eq")?.classList.remove("on");
    drawWave();
  }
  function play(rd, btn, limit = clipLimit(rd)) {
    const snd = rd?.sound;
    if (!snd) { if ($("audioErr")) $("audioErr").hidden = false; return; }
    if (!audio.paused && audio.dataset.key === snd.url) { stopAudio(); return; }   // pressing play again stops it
    window.AceHost?.stop();                       // the host never talks over the sound you're guessing
    stopAudio();
    if (audio.dataset.key !== snd.url) { audio.src = snd.url; audio.dataset.key = snd.url; }
    audio.currentTime = 0;
    limitSec = limit;
    btn?.classList.add("on");
    audio.play().catch(() => stopAudio());
  }
  audio.addEventListener("playing", () => {
    document.querySelector(".eq")?.classList.add("on");
    clearTimeout(stopTimer);
    if (limitSec) stopTimer = setTimeout(stopAudio, Math.max(0, limitSec - audio.currentTime) * 1000);
    const tick = () => { drawWave(audio.currentTime); if (!audio.paused) raf = requestAnimationFrame(tick); };
    tick();
  });
  audio.addEventListener("ended", stopAudio);
  audio.addEventListener("error", () => {
    if (round && audio.dataset.key === round.sound?.url && $("audioErr")) $("audioErr").hidden = false;
    stopAudio();
  });

  // The real waveform of this round's sound, if we could read it: the part you can hear now is bright, the
  // rest of the sound (still locked by Short clip) is dim, and a playhead moves while it plays.
  function drawWave(pos = -1) {
    const cv = $("wave"), rd = round;
    if (!cv || !rd?.sound?.peaks) return;
    const peaks = rd.sound.peaks, len = rd.sound.duration || 1, limit = clipLimit(rd) || len;
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const css = getComputedStyle(cv);
    const lit = css.getPropertyValue("--dg").trim() || "#c9a227", dim = css.getPropertyValue("--line-strong").trim() || "rgba(255,255,255,.18)";
    const bw = w / peaks.length;
    peaks.forEach((p, i) => {
      const t = (i + 0.5) / peaks.length * len, bh = Math.max(3, p * (h - 4));
      g.fillStyle = t <= limit ? lit : dim;
      g.globalAlpha = t <= limit ? (pos >= 0 && t <= pos ? 1 : 0.55) : 0.5;
      g.fillRect(i * bw + bw * 0.18, (h - bh) / 2, bw * 0.64, bh);
    });
    g.globalAlpha = 1;
    if (limit < len) {                                   // where the clip stops
      const x = limit / len * w;
      g.fillStyle = lit; g.fillRect(x - 1, 2, 2, h - 4);
    }
    if (pos >= 0) { g.fillStyle = "#fff"; g.globalAlpha = 0.8; g.fillRect(pos / len * w - 1, 0, 2, h); g.globalAlpha = 1; }
  }

  // ---- Top bar: set, way of answering, score -----------------------------------------------------------
  // You can't change set or way of answering halfway through an Endless sound (that used to dodge a miss).
  const locked = () => round && !round.over && round.guesses.length > 0 && round.set === "endless";
  function topBar() {
    const s = sc(), lock = locked() ? ` disabled title="Finish this sound first"` : "";
    const nMiss = owed().length, sv = D.day ? daily() : { res: [] };
    const setLabel = k => k === "misses" ? `${SETS[k]}${nMiss ? ` <small>${nMiss}</small>` : ""}`
      : k === "daily" ? `${SETS[k]}${sv.res.length >= DAILY_N ? " ✓" : sv.res.length ? ` <small>${sv.res.length}/${DAILY_N}</small>` : ""}` : SETS[k];
    const nums = set === "endless" ? `<span title="Right in a row"><b>${s.streak}</b>streak</span><span title="Best streak"><b>${s.best}</b>best</span>
        <span title="Right out of played"><b>${s.played ? Math.round(100 * s.right / s.played) : 0}%</b>${s.right}/${s.played}</span>`
      : set === "daily" ? `<span title="Points today (3 first guess, 2 second, 1 third)"><b>${dailyPts(sv.res)}</b>points</span><span title="Sounds done"><b>${sv.res.length}/${DAILY_N}</b>sounds</span>`
      : `<span title="Champions still on your misses list"><b>${nMiss}</b>to go</span>`;
    return `<div class="scorebar">
      <div class="modes sets" role="tablist" aria-label="What to play">${Object.keys(SETS).filter(k => k !== "daily" || D.day).map(k =>
        `<button type="button" role="tab" data-set="${k}" aria-selected="${k === set}" class="${k === set ? "on" : ""}"${lock}>${setLabel(k)}</button>`).join("")}</div>
      <div class="nums">${nums}</div>
    </div>
    ${set === "daily" ? "" : `<div class="modes answer-modes" role="tablist" aria-label="How you answer">${Object.entries(MODES).map(([k, v]) =>
        `<button type="button" role="tab" data-m="${k}" aria-selected="${k === mode}" class="${k === mode ? "on" : ""}"${lock}>${v}</button>`).join("")}</div>`}`;
  }
  function wireBar() {
    $("play").querySelectorAll(".modes [data-m]").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.m === mode || locked()) return;
      mode = b.dataset.m;
      store.set("voices-mode", mode);
      FX.sound("flick");
      // A fresh sound just switches how you answer; one already guessed at (only possible in My misses,
      // which is practice) moves on to a new sound so Choices never opens with a guess used up.
      if (round && !round.over && !round.guesses.length) show(); else { stopAudio(); start(); }
    }));
    $("play").querySelectorAll(".modes [data-set]").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.set === set || locked()) return;
      set = b.dataset.set;
      store.set("voices-set", set);
      FX.sound("flick");
      stopAudio();
      pending = null;
      start(true);
    }));
  }

  // Options under the game: which kinds of sound, Short clip, volume.
  function options() {
    const kindBoxes = set === "daily" ? "" : Object.entries(KINDS).map(([k, v]) =>
      `<label><input type="checkbox" value="${k}" ${kinds.includes(k) ? "checked" : ""}> ${v.label}s</label>`).join("");
    const clipBox = set === "daily" || mode === "choices" ? "" :
      `<label title="Hear only the start of the sound; you hear more after each miss"><input type="checkbox" id="clipBox" ${clipOn ? "checked" : ""}> Short clip</label>`;
    return `<div class="kinds" role="group" aria-label="Options">${kindBoxes}${clipBox}
      <label class="vol" title="Volume">🔈<input type="range" id="vol" min="5" max="100" step="5" value="${Math.round(volume * 100)}" aria-label="Volume"></label></div>`;
  }
  function wireOptions() {
    $("play").querySelectorAll(".kinds input[type=checkbox][value]").forEach(box => box.addEventListener("change", () => {
      const on = [...$("play").querySelectorAll(".kinds input[value]:checked")].map(b => b.value);
      if (!on.length) { box.checked = true; return; }             // keep at least one
      kinds = on;
      store.set("voices-kinds", kinds);
      prefetch();                                                  // the waiting next sound may be a kind you just turned off
    }));
    $("clipBox")?.addEventListener("change", e => { clipOn = e.target.checked; store.set("voices-clip", clipOn); drawWave(); });
    $("vol")?.addEventListener("input", e => { volume = +e.target.value / 100; audio.volume = volume; store.set("voices-vol", volume); });
  }

  // ---- A round ------------------------------------------------------------------------------------------
  function show() {
    const rd = round, g = rd.guesses, kind = KINDS[rd.kind];
    const typing = rd.set === "daily" || mode === "type";
    const hints = [g.length >= 1 ? `Class: <b>${esc(rd.champ.cls)}</b>` : "", g.length >= 2 ? `Starts with <b>${esc(rd.champ.name[0])}</b>` : ""].filter(Boolean);
    const limit = clipLimit(rd);
    const clipNote = limit ? `<small class="clip-note">You hear the first ${limit.toFixed(1)}s${g.length < TRIES - 1 ? ". A miss plays more" : ""}</small>` : "";
    const head = rd.set === "daily" ? `<div class="round-head"><span>Sound ${daily().res.length + 1} of ${DAILY_N}</span>${pips()}</div>`
      : rd.set === "misses" ? `<div class="round-head"><span>From your misses</span><small class="muted">practice, no streak</small></div>` : "";
    $("play").innerHTML = `
      ${topBar()}
      ${head}
      <div class="listen">
        <button class="play-btn" type="button" id="playBtn" aria-label="Play the sound">▶</button>
        <div class="what"><b>${kind.label}</b><span class="muted">${kind.what}</span>${clipNote}</div>
        ${rd.sound?.peaks ? `<canvas id="wave" class="wave" aria-hidden="true"></canvas>`
          : `<span class="eq" aria-hidden="true">${Array.from({ length: 14 }, (_, k) => `<i style="--k:${k}"></i>`).join("")}</span>`}
      </div>
      <p class="audio-err muted small" id="audioErr" ${rd.sound ? "hidden" : ""}>This sound didn't load. <button type="button" class="link" id="skipBad">Skip it</button> (it won't count).</p>
      ${!typing ? `
        <div class="choices">${rd.choices.map((c, i) => `<button type="button" class="choice" data-i="${i}"><img src="${esc(c.img)}" alt="" loading="lazy"><span>${esc(c.name)}</span><kbd>${i + 1}</kbd></button>`).join("")}</div>
        <div class="actions"><button class="btn" type="button" id="giveUp">Show me</button></div>` : `
        ${hints.length ? `<div class="hints">${hints.map(h => `<span>${h}</span>`).join("")}</div>` : ""}
        <div class="pick"><input type="text" id="guess" placeholder="Type a champion…" aria-label="Type a champion" autocomplete="off" spellcheck="false"><ul id="sugg" role="listbox" hidden></ul></div>
        <div class="tries">${Array.from({ length: TRIES }, (_, k) => {
          // A missed guess says whether it was at least the right class, like a warmer/colder hint.
          const c = g[k] && byName[g[k]], near = c && c.cls === rd.champ.cls;
          return `<span class="${g[k] ? "miss" : ""}${near ? " near" : ""}"${near ? ` title="Same class (${esc(c.cls)})"` : ""}>${g[k] ? `${esc(g[k])}${near ? " <i>class ✓</i>" : ""}` : `Guess ${k + 1}`}</span>`;
        }).join("")}</div>
        <div class="actions"><button class="btn" type="button" id="giveUp">${rd.set === "daily" ? "Skip (0 points)" : "Show me"}</button></div>`}
      ${options()}`;
    $("playBtn").onclick = () => play(rd, $("playBtn"));
    $("skipBad")?.addEventListener("click", skipBad);
    $("giveUp").onclick = () => reveal(false);
    wireBar();
    wireOptions();
    drawWave();
    if (!typing) $("play").querySelectorAll(".choice").forEach(b => b.addEventListener("click", () => pickChoice(+b.dataset.i)));
    else picker();
  }
  // Today's 10 progress dots.
  function pips() {
    const res = daily().res;
    return `<span class="pips">${Array.from({ length: DAILY_N }, (_, i) => `<i class="${res[i] ? (res[i].right ? "won" : "lost") : i === res.length ? "now" : ""}"></i>`).join("")}</span>`;
  }
  // A sound that wouldn't load: move on without scoring it.
  async function skipBad() {
    if (round.set === "daily") {
      const sv = daily();
      sv.at = (round.at ?? sv.at) + 1;
      delete sv.cur;
      store.set(dailyKey(), sv);
    }
    pending = null;
    await advance();
  }

  function pickChoice(i) {
    if (round.over || round.guesses.length) return;             // one pick per round (a quick second key press is ignored)
    const c = round.choices[i];
    round.guesses.push(c.name);
    const right = c.id === round.champ.id;
    $("play").querySelectorAll(".choice").forEach((b, k) => {
      b.disabled = true;
      b.classList.toggle("right", round.choices[k].id === round.champ.id);
      b.classList.toggle("wrong", k === i && !right);
    });
    setTimeout(() => reveal(right), 650);
  }

  // Search box with suggestions. Matches the start of a name first, then nicknames, then anywhere in a name.
  function picker() {
    const input = $("guess"), ul = $("sugg"), used = new Set(round.guesses);
    let shown = [], on = 0;
    const draw = () => {
      ul.hidden = !shown.length;
      ul.innerHTML = shown.map((c, k) => `<li role="option" data-k="${k}" class="${k === on ? "on" : ""}"><img src="${esc(c.img)}" alt="" loading="lazy">${esc(c.name)}</li>`).join("");
    };
    input.addEventListener("input", () => {
      const q = norm(input.value);
      const free = champs.filter(c => !used.has(c.name));
      const nick = q && nickFor[q] && free.find(c => c.id === nickFor[q]);
      const starts = free.filter(c => norm(c.name).startsWith(q) && c !== nick);
      const inside = free.filter(c => !norm(c.name).startsWith(q) && norm(c.name).includes(q) && c !== nick);
      shown = q ? [...starts.slice(0, 1), ...(nick ? [nick] : []), ...starts.slice(1), ...inside].slice(0, 7) : [];
      // An exact name (or nickname) typed in full goes to the top so Enter takes it.
      const exact = shown.findIndex(c => norm(c.name) === q);
      if (exact > 0) shown.unshift(...shown.splice(exact, 1));
      else if (nick && !starts.some(c => norm(c.name) === q)) shown.unshift(...shown.splice(shown.indexOf(nick), 1));
      on = 0;
      draw();
    });
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") { on = Math.min(on + 1, shown.length - 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { on = Math.max(on - 1, 0); draw(); e.preventDefault(); }
      else if (e.key === "Enter" && shown[on]) { guess(shown[on]); e.preventDefault(); }
      else if (e.key === "Escape") { shown = []; draw(); }
    });
    ul.addEventListener("mousedown", e => { const li = e.target.closest("li"); if (li) { e.preventDefault(); guess(shown[+li.dataset.k]); } });
    input.focus({ preventScroll: true });
  }

  function guess(c) {
    if (round.over) return;
    round.guesses.push(c.name);
    const right = c.id === round.champ.id;
    if (round.set === "daily") { const sv = daily(); if (sv.cur) { sv.cur.guesses = round.guesses.slice(); store.set(dailyKey(), sv); } }
    if (right || round.guesses.length >= TRIES) return reveal(right);
    FX.sound("buzz");
    // With Short clip (always on in Today's 10), a miss unlocks more of the sound and plays it straight away.
    const clipping = round.set === "daily" || clipOn;
    window.AceHost?.say(clipping && Math.random() < 0.5 ? "clip-longer" : "wrong");
    show();
    if (clipping) setTimeout(() => play(round, $("playBtn")), 350);
  }

  // ---- Keeping score ------------------------------------------------------------------------------------
  const ptsFor = r => r.right ? Math.max(1, 4 - r.tries) : 0;      // 3 / 2 / 1 / 0
  const dailyPts = res => res.reduce((n, r) => n + ptsFor(r), 0);
  function score(rd, right) {
    // Your ears: a miss puts the champion on My misses (two rights to clear it); a right pays one back.
    const e = ears[rd.champ.id] ||= { seen: 0, right: 0, owe: 0 };
    e.seen++;
    if (right) { e.right++; e.owe = Math.max(0, e.owe - 1); } else e.owe = 2;
    store.set("voices-ears", ears);
    if (rd.set === "misses") return;                         // practice: no streaks, no day count
    if (rd.set === "endless") {
      const s = sc();
      s.played++;
      if (right) { s.right++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
      store.set("voices-scores", scores);
    }
    if (rd.set === "daily") {
      const sv = daily();
      sv.res.push({ id: rd.champ.id, kind: rd.kind, tries: rd.guesses.length, right });
      sv.at = (rd.at ?? sv.at) + 1;
      delete sv.cur;
      store.set(dailyKey(), sv);
    }
    // The Stats calendar counts every Endless and Today's 10 sound you answered today.
    if (D.day && window.AceDaily) {
      const all = AceDaily.history("voices");
      const h = all[D.day] || { right: 0, played: 0 };
      const t = { right: h.right + (right ? 1 : 0), played: h.played + 1 };
      const pct = t.right / t.played;
      all[D.day] = { ...h, ...t, won: t.right > 0, score: t.right, label: `${t.right} of ${t.played} right`, practice: false,
                     bucket: pct >= 0.8 ? "80" : pct >= 0.6 ? "60" : pct >= 0.4 ? "40" : pct >= 0.2 ? "20" : "0" };
      if (rd.set === "daily" && dailyDone()) all[D.day].daily = dailyPts(daily().res);
      store.set("daily-hist-voices", all);
    }
  }

  function reveal(right) {
    const rd = round;
    if (rd.over) return;
    rd.over = true;
    stopAudio();
    const before = sc().streak;                    // for "there goes the streak"
    const wasOwed = ears[rd.champ.id]?.owe > 0;
    score(rd, right);
    const s = sc();
    session.unshift({ champ: rd.champ, kind: rd.kind, sound: rd.sound, right, tries: rd.guesses.length });
    FX.sound(right ? "chime" : "lose");
    if (rd.set === "endless" && right && s.streak && s.streak % 10 === 0) FX.confetti?.(90);
    const firstTry = right && rd.guesses.length === 1;
    const cleared = rd.set === "misses" && right && wasOwed && !ears[rd.champ.id].owe;
    const finishedDaily = rd.set === "daily" && dailyDone();
    if (!finishedDaily) window.AceHost?.say(
      rd.set === "endless" && right ? (s.streak % 10 === 0 ? "streak-10" : s.streak === 5 ? "streak-5" : firstTry ? "first-try" : "right")
      : rd.set === "endless" && before >= 3 ? "streak-lost"
      : cleared ? "misses-cleared" : right ? (firstTry ? "first-try" : "right") : "lose");
    const line = right
      ? (firstTry ? (mode === "choices" && rd.set !== "daily" ? "Right!" : "First try!") : "Got it!")
        + (rd.set === "endless" && s.streak > 1 ? ` <b class="streak">${s.streak} in a row 🔥</b>` : "")
        + (rd.set === "daily" ? ` <b class="streak">+${ptsFor({ right, tries: rd.guesses.length })}</b>` : "")
        + (cleared ? ` <span class="muted">Off your misses list.</span>` : "")
      : `It was ${esc(rd.champ.name)}.${rd.set === "endless" && s.best ? ` Best streak: ${s.best}.` : ""}${rd.set !== "daily" ? ` <span class="muted">Added to My misses.</span>` : ""}`;
    const nextLabel = rd.set === "daily" ? (finishedDaily ? "See today's result →" : "Next sound →")
      : rd.set === "misses" && !owed().length ? "All cleared →" : "Next sound →";
    $("play").innerHTML = `
      ${topBar()}
      ${rd.set === "daily" ? `<div class="round-head"><span>Sound ${daily().res.length} of ${DAILY_N}</span>${pips()}</div>` : ""}
      <div class="answer ${right ? "won" : "lost"}">
        <img src="${esc(rd.champ.img)}" alt="">
        <div><b>${esc(rd.champ.name)}</b><span class="muted">${esc(rd.champ.title)}</span><span>${line}</span></div>
        <button class="play-btn small" type="button" id="again" aria-label="Hear it again">▶</button>
      </div>
      <div class="actions"><button class="btn primary" type="button" id="next">${nextLabel}</button></div>
      ${options()}`;
    $("again").onclick = () => play(rd, $("again"), 0);
    // The verdict is stamped on the answer card, with an ink ring behind the portrait.
    const card = $("play").querySelector(".answer");
    window.AceScene?.stamp(card, right ? (firstTry ? "First try" : "Got it") : "Missed", right ? (firstTry ? "gold" : "good") : "bad");
    { const ir = card.querySelector("img").getBoundingClientRect(); window.AceScene?.ripple(card, ir.left + ir.width / 2, ir.top + ir.height / 2); }
    $("next").onclick = next;
    wireBar();
    wireOptions();
    history();
    $("next").focus({ preventScroll: true });
  }

  // Next sound: the one fetched while you played this one, if it's ready (and still for this set).
  async function advance(autoplay = true) {
    stopAudio();
    const want = set;
    const job = pending && want !== "daily" ? pending : nextRound();
    pending = null;
    if (!job) return start();
    $("next")?.setAttribute("disabled", "");
    const rd = await job;
    if (set !== want) return;                                  // switched set while it loaded
    if (!rd) return start();
    round = rd;
    show();
    prefetch();
    if (autoplay) play(round, $("playBtn"));
  }
  function next() {
    if (set === "daily" && dailyDone()) return dailyEnd(true);
    if (set === "misses" && !owed().length) return start();
    advance();
  }

  // ---- Starting a set -------------------------------------------------------------------------------
  async function start(fromTab = false) {
    round = null;
    if (set === "daily" && dailyDone()) return dailyEnd(false);
    if (set === "misses" && !owed().length) {
      $("play").innerHTML = `${topBar()}<div class="empty"><span class="ic" aria-hidden="true">🎧</span>
        <p><b>No misses to practise.</b> Every champion you miss in Endless or Today's 10 lands here, and leaves once you get it right twice.</p>
        <button class="btn primary" type="button" id="toEndless">Play Endless</button></div>`;
      wireBar();
      $("toEndless").onclick = () => { set = "endless"; store.set("voices-set", set); start(true); };
      if (fromTab) window.AceHost?.say("misses-empty");
      return;
    }
    $("play").innerHTML = `${topBar()}<p class="muted loading">Getting a sound ready…</p>`;
    wireBar();
    if (fromTab && set === "daily" && !daily().res.length) window.AceHost?.say("daily-start");
    if (fromTab && set === "misses") window.AceHost?.say("misses-start");
    const want = set;
    const rd = await nextRound();
    if (set !== want) return;
    if (!rd) { $("play").innerHTML = `${topBar()}<p class="muted">Couldn't find a sound to play. Try again in a moment.</p>`; wireBar(); return; }
    round = rd;
    show();
    prefetch();
  }

  // Today's 10 result: points, a row per sound (hear any again), Copy result, time to the next one.
  function dailyEnd(justFinished) {
    const sv = daily(), pts = dailyPts(sv.res), right = sv.res.filter(r => r.right).length;
    const box = r => r.right ? ["🟩", "🟨", "🟧"][r.tries - 1] : "🟥";
    const share = `Sound Check #${D.day} 🔊 ${pts}/${DAILY_N * 3}\n${sv.res.map(box).join("")}\nhttps://games.aceclan.lol/daily/voices/`;
    $("play").innerHTML = `
      ${topBar()}
      <div class="end">
        <h2>${pts}<small> / ${DAILY_N * 3}</small></h2>
        <p class="muted">${right} of ${DAILY_N} right today. 🟩 first guess, 🟨 second, 🟧 third, 🟥 missed.</p>
        <div class="share-row">${sv.res.map(box).join("")}</div>
        <ul class="results">${sv.res.map((r, i) => {
          const c = byId[r.id] || { name: r.id, img: "", title: "" };
          return `<li class="${r.right ? "won" : "lost"}"><img src="${esc(c.img)}" alt=""><span class="who"><b>${esc(c.name)}</b><small class="muted">${KINDS[r.kind]?.label || ""}</small></span>
            <span class="pts">${r.right ? `+${ptsFor(r)}` : "0"}</span><button type="button" class="play-btn small" data-i="${i}" aria-label="Hear ${esc(c.name)} again">▶</button></li>`;
        }).join("")}</ul>
        <div class="row"><button class="btn primary" type="button" id="share">Copy result</button><button class="btn" type="button" id="toEndless">Keep going in Endless</button></div>
        <p class="muted small" id="shareNote"></p>
        <p class="muted small">Next Today's 10 in <span id="nextIn"></span></p>
      </div>`;
    wireBar();
    $("share").onclick = () => window.AceDaily ? AceDaily.copy(share, $("shareNote")) : navigator.clipboard?.writeText(share);
    $("toEndless").onclick = () => { set = "endless"; store.set("voices-set", set); start(true); };
    $("play").querySelectorAll(".results [data-i]").forEach(b => b.addEventListener("click", async () => {
      const r = sv.res[+b.dataset.i], c = byId[r.id];
      if (!c) return;
      const tmp = { sound: await loadSound(srcOf(c, r.kind)), over: true };
      play(tmp, b, 0);
    }));
    window.AceDaily?.countdown($("nextIn"));
    if (justFinished) {
      FX.confetti?.(pts >= 24 ? 120 : 50);
      window.AceHost?.say(pts === DAILY_N * 3 ? "daily-perfect" : pts >= 20 ? "daily-good" : "daily-done");
    }
  }

  // This visit's sounds, so you can hear any of them again.
  function history() {
    const box = $("history");
    if (!box) return;
    box.hidden = !session.length;
    box.innerHTML = `<h3>This session <small class="muted">${session.filter(x => x.right).length} of ${session.length} right</small></h3>
      <ul>${session.slice(0, 12).map((x, i) => `<li class="${x.right ? "won" : "lost"}"><img src="${esc(x.champ.img)}" alt=""><span><b>${esc(x.champ.name)}</b><small>${KINDS[x.kind].label}</small></span>
        <em>${x.right ? "✓" : "✗"}</em><button type="button" class="play-btn small" data-i="${i}" aria-label="Hear ${esc(x.champ.name)} again">▶</button></li>`).join("")}</ul>`;
    box.querySelectorAll("[data-i]").forEach(b => b.addEventListener("click", () => play({ sound: session[+b.dataset.i].sound, over: true }, b, 0)));
  }

  // Keys: Enter / N for the next sound, Space or P to play, 1-4 for Choices.
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, dialog")) return;
    if (!round) return;
    const choosing = mode === "choices" && round.set !== "daily";
    if (/^[1-4]$/.test(e.key) && choosing && !round.over) { e.preventDefault(); pickChoice(+e.key - 1); }
    else if ((e.key === "n" || e.key === "N" || e.key === "Enter") && round.over && !e.target.closest("button")) { e.preventDefault(); next(); }
    else if (e.key === "p" || e.key === "P" || (e.key === " " && !e.target.closest("button"))) {
      e.preventDefault();
      if ($("playBtn")) play(round, $("playBtn")); else if ($("again")) play(round, $("again"), 0);
    }
  });
  window.addEventListener("resize", () => drawWave());

  if (window.AceDaily) AceDaily.tools(document.querySelector(".top h1"), {
    game: "voices", title: "Sound Check", past: false, scoreLabel: "right a day", bucketTitle: "Days by how many you got right",
    winWord: "played", loseWord: "none right", winLabel: "days with one right",
    buckets: [{ key: "80", label: "80% or more" }, { key: "60", label: "60 to 79%" }, { key: "40", label: "40 to 59%" }, { key: "20", label: "20 to 39%" }, { key: "0", label: "under 20%" }],
    extra: () => {
      // Your ears: the champions you know best and worst (at least two hearings each).
      const known = Object.entries(ears).filter(([id, e]) => byId[id] && e.seen >= 2);
      const rate = ([, e]) => e.right / e.seen;
      const best = known.slice().sort((a, b) => rate(b) - rate(a) || b[1].seen - a[1].seen).slice(0, 3).map(([id]) => byId[id].name);
      const worst = known.slice().sort((a, b) => rate(a) - rate(b) || b[1].seen - a[1].seen).filter(x => rate(x) < 1).slice(0, 3).map(([id]) => byId[id].name);
      const today = D.day && daily().res.length >= DAILY_N ? ` Today's 10: ${dailyPts(daily().res)} of ${DAILY_N * 3}.` : "";
      return `Best Endless streaks: ${Object.entries(MODES).map(([k, v]) => `${v} ${scores[k]?.best || 0}`).join(", ")}.${today}`
        + (best.length ? ` You know ${best.join(", ")} best` : "") + (worst.length ? `; ${worst.join(", ")} trip you up.` : best.length ? "." : "")
        + " The calendar's streak is days in a row with at least one right.";
    },
  });

  start();
})();
