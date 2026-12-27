// Sound Check: an endless League sound quiz, just for fun (no leaderboard: ACEdle is the competitive one).
// Each round is a random champion and one of their sounds: the pick voice line, the ban voice line or
// the champion select sound effect. Champions (names, pictures, classes) come from Riot's Data Dragon;
// the sounds from CommunityDragon, a public mirror of the League client's files.
// Two ways to answer: type the champion (three guesses, hints after misses) or Choices (pick from four
// portraits, one go). Streaks and how many you got right are kept in this browser, per way of answering.
(async () => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX || { sound() {}, confetti() {}, soundButton() {} };
  const DD = "https://ddragon.leagueoflegends.com";
  const CD = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1";
  const TRIES = 3, RECENT = 40;                 // don't repeat any of the last 40 champions
  const KINDS = {
    pick: { label: "Pick voice line", what: "what they say when you lock them in", path: "champion-choose-vo" },
    ban: { label: "Ban voice line", what: "what they say when they're banned", path: "champion-ban-vo" },
    sfx: { label: "Select sound", what: "the sound effect when you pick them", path: "champion-sfx-audios" },
  };
  const MODES = { type: "Type it", choices: "Choices" };
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: fine */ } },
  };
  document.querySelector(".top")?.append(FX.soundButton?.() || "");

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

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

  // Settings remembered in this browser: which kinds of sound, how you answer, the champions heard lately.
  let kinds = store.get("voices-kinds", Object.keys(KINDS)).filter(k => KINDS[k]);
  if (!kinds.length) kinds = Object.keys(KINDS);
  let mode = MODES[store.get("voices-mode", "type")] ? store.get("voices-mode", "type") : "type";
  const recent = store.get("voices-recent", []);
  // Score per way of answering: { streak, best, right, played }.
  const scores = store.get("voices-scores", {});
  const sc = () => (scores[mode] ||= { streak: 0, best: 0, right: 0, played: 0 });
  const session = [];                 // this visit's rounds, newest first, for the list under the game

  // Today's number, for the Stats calendar (the same day as the daily games).
  let D = { day: 0 };
  if (window.AceDaily && window.AceDay) D = await AceDaily.day(() => AceDay.today()).catch(() => D);

  function newRound() {
    const pool = champs.filter(c => !recent.includes(c.id));
    const champ = pool[Math.floor(Math.random() * pool.length)];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    recent.push(champ.id);
    while (recent.length > Math.min(RECENT, champs.length - 1)) recent.shift();
    store.set("voices-recent", recent);
    // Choices: three others, at least one of the same class so it isn't a giveaway.
    const others = champs.filter(c => c.id !== champ.id);
    const same = others.filter(c => c.cls === champ.cls);
    const pickFrom = list => list.splice(Math.floor(Math.random() * list.length), 1)[0];
    const wrong = [];
    const sameLeft = same.slice(), allLeft = others.slice();
    while (wrong.length < 3) {
      const c = wrong.length < 2 && sameLeft.length ? pickFrom(sameLeft) : pickFrom(allLeft);
      if (c && !wrong.includes(c)) wrong.push(c);
    }
    // A fair shuffle (sorting with a random compare puts the answer in some spots far more often than others).
    const choices = [champ, ...wrong];
    for (let i = choices.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]]; }
    return { champ, kind, src: `${CD}/${KINDS[kind].path}/${champ.key}.ogg`, guesses: [], choices };
  }
  let round = newRound();
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.voicesRound = () => round;   // for testing on this PC

  const audio = new Audio();
  audio.preload = "auto";
  audio.volume = 0.8;
  function play(src, btn) {
    if (!audio.paused && audio.dataset.src === src) { audio.pause(); audio.currentTime = 0; playing(false); return; }
    window.AceHost?.stop();                       // the host never talks over the sound you're guessing
    audio.src = src;
    audio.dataset.src = src;
    playing(false);
    btn?.classList.add("on");
    document.querySelector(".eq")?.classList.add("on");
    audio.play().catch(() => playing(false));
  }
  const playing = on => {
    if (!on) document.querySelectorAll(".play-btn.on").forEach(b => b.classList.remove("on"));
    document.querySelector(".eq")?.classList.toggle("on", !!on);
  };
  audio.addEventListener("ended", () => playing(false));
  audio.addEventListener("playing", () => document.querySelector(".eq")?.classList.add("on"));

  // ---- Top bar: score, way of answering -------------------------------------------------------------
  function scoreBar() {
    const s = sc();
    return `<div class="scorebar">
      <div class="modes" role="tablist" aria-label="How you answer">${Object.entries(MODES).map(([k, v]) =>
        `<button type="button" role="tab" data-m="${k}" aria-selected="${k === mode}" class="${k === mode ? "on" : ""}">${v}</button>`).join("")}</div>
      <div class="nums"><span title="Right in a row"><b>${s.streak}</b>streak</span><span title="Best streak"><b>${s.best}</b>best</span>
        <span title="Right out of played"><b>${s.played ? Math.round(100 * s.right / s.played) : 0}%</b>${s.right}/${s.played}</span></div>
    </div>`;
  }
  function wireBar() {
    $("play").querySelectorAll(".modes button").forEach(b => b.addEventListener("click", () => {
      if (b.dataset.m === mode) return;
      mode = b.dataset.m;
      store.set("voices-mode", mode);
      FX.sound("flick");
      if (round.guesses.length || round.over) { audio.pause(); round = newRound(); }
      show();
    }));
  }

  function kindToggles() {
    return `<div class="kinds" role="group" aria-label="Sounds to play">${Object.entries(KINDS).map(([k, v]) =>
      `<label><input type="checkbox" value="${k}" ${kinds.includes(k) ? "checked" : ""}> ${v.label}s</label>`).join("")}</div>`;
  }
  function wireToggles() {
    $("play").querySelectorAll(".kinds input").forEach(box => box.addEventListener("change", () => {
      const on = [...$("play").querySelectorAll(".kinds input:checked")].map(b => b.value);
      if (!on.length) { box.checked = true; return; }             // keep at least one
      kinds = on;
      store.set("voices-kinds", kinds);
    }));
  }

  function show() {
    const rd = round, g = rd.guesses;
    const hints = [g.length >= 1 ? `Class: <b>${esc(rd.champ.cls)}</b>` : "", g.length >= 2 ? `Starts with <b>${esc(rd.champ.name[0])}</b>` : ""].filter(Boolean);
    $("play").innerHTML = `
      ${scoreBar()}
      <div class="listen">
        <button class="play-btn" type="button" id="playBtn" aria-label="Play the sound">▶</button>
        <div><b>${KINDS[rd.kind].label}</b><span class="muted">${KINDS[rd.kind].what}</span></div>
        <span class="eq" aria-hidden="true">${Array.from({ length: 14 }, (_, k) => `<i style="--k:${k}"></i>`).join("")}</span>
      </div>
      <p class="audio-err muted small" id="audioErr" hidden>This sound didn't load. <button type="button" class="link" id="skipBad">Skip it</button> (it won't count).</p>
      ${mode === "choices" ? `
        <div class="choices">${rd.choices.map((c, i) => `<button type="button" class="choice" data-i="${i}"><img src="${esc(c.img)}" alt="" loading="lazy"><span>${esc(c.name)}</span><kbd>${i + 1}</kbd></button>`).join("")}</div>
        <div class="actions"><button class="btn" type="button" id="giveUp">Show me</button></div>` : `
        ${hints.length ? `<div class="hints">${hints.map(h => `<span>${h}</span>`).join("")}</div>` : ""}
        <div class="pick"><input type="text" id="guess" placeholder="Type a champion…" aria-label="Type a champion" autocomplete="off" spellcheck="false"><ul id="sugg" role="listbox" hidden></ul></div>
        <div class="tries">${Array.from({ length: TRIES }, (_, k) => `<span class="${g[k] ? "miss" : ""}">${g[k] ? esc(g[k]) : `Guess ${k + 1}`}</span>`).join("")}</div>
        <div class="actions"><button class="btn" type="button" id="giveUp">Show me</button></div>`}
      ${kindToggles()}`;
    $("playBtn").onclick = () => play(rd.src, $("playBtn"));
    audio.onerror = () => { if (audio.dataset.src === rd.src && $("audioErr")) $("audioErr").hidden = false; playing(false); };
    $("skipBad")?.addEventListener("click", () => { round = newRound(); show(); play(round.src, $("playBtn")); });
    $("giveUp").onclick = () => reveal(false);
    wireBar();
    wireToggles();
    if (mode === "choices") {
      $("play").querySelectorAll(".choice").forEach(b => b.addEventListener("click", () => pickChoice(+b.dataset.i)));
    } else picker();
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

  // Search box with suggestions.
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
      shown = q ? [...free.filter(c => norm(c.name).startsWith(q)), ...free.filter(c => !norm(c.name).startsWith(q) && norm(c.name).includes(q))].slice(0, 7) : [];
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
    round.guesses.push(c.name);
    const right = c.name === round.champ.name;
    if (right || round.guesses.length >= TRIES) return reveal(right);
    FX.sound("buzz");
    window.AceHost?.say("wrong");
    show();
  }

  // Keep score: a right answer adds to the streak, a miss (or Show me) ends it.
  function score(right) {
    const s = sc();
    s.played++;
    if (right) { s.right++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
    store.set("voices-scores", scores);
    if (D.day && window.AceDaily) {
      const h = AceDaily.history("voices")[D.day] || { right: 0, played: 0 };
      const t = { right: h.right + (right ? 1 : 0), played: h.played + 1 };
      const pct = t.right / t.played;
      const all = AceDaily.history("voices");
      all[D.day] = { ...t, won: t.right > 0, score: t.right, label: `${t.right} of ${t.played} right`, practice: false,
                     bucket: pct >= 0.8 ? "80" : pct >= 0.6 ? "60" : pct >= 0.4 ? "40" : pct >= 0.2 ? "20" : "0" };
      store.set("daily-hist-voices", all);
    }
  }

  function reveal(right) {
    const rd = round;
    if (rd.over) return;
    rd.over = true;
    const before = sc().streak;                    // for "there goes the streak"
    score(right);
    const s = sc();
    session.unshift({ champ: rd.champ, kind: rd.kind, src: rd.src, right, tries: rd.guesses.length });
    FX.sound(right ? "chime" : "lose");
    if (right && s.streak && s.streak % 10 === 0) FX.confetti?.(90);
    const firstTry = right && rd.guesses.length === 1;
    window.AceHost?.say(right ? (s.streak % 10 === 0 ? "streak-10" : s.streak === 5 ? "streak-5" : firstTry ? "first-try" : "right")
                               : before >= 3 ? "streak-lost" : "lose");
    $("play").innerHTML = `
      ${scoreBar()}
      <div class="answer ${right ? "won" : "lost"}">
        <img src="${esc(rd.champ.img)}" alt="">
        <div><b>${esc(rd.champ.name)}</b><span class="muted">${esc(rd.champ.title)}</span>
          <span>${right ? (firstTry ? (mode === "choices" ? "Right!" : "First try!") : "Got it!") + (s.streak > 1 ? ` <b class="streak">${s.streak} in a row 🔥</b>` : "")
                         : `It was ${esc(rd.champ.name)}.${s.best ? ` Best streak: ${s.best}.` : ""}`}</span></div>
        <button class="play-btn small" type="button" id="again" aria-label="Hear it again">▶</button>
      </div>
      <div class="actions"><button class="btn primary" type="button" id="next">Next sound →</button></div>
      ${kindToggles()}`;
    $("again").onclick = () => play(rd.src, $("again"));
    // The verdict is stamped on the answer card, with an ink ring behind the portrait.
    const card = $("play").querySelector(".answer");
    window.AceScene?.stamp(card, right ? (firstTry ? "First try" : "Got it") : "Missed", right ? (firstTry ? "gold" : "good") : "bad");
    { const ir = card.querySelector("img").getBoundingClientRect(); window.AceScene?.ripple(card, ir.left + ir.width / 2, ir.top + ir.height / 2); }
    $("next").onclick = next;
    wireBar();
    wireToggles();
    history();
    $("next").focus({ preventScroll: true });
  }
  function next() { audio.pause(); round = newRound(); show(); play(round.src, $("playBtn")); }

  // This visit's sounds, so you can hear any of them again.
  function history() {
    const box = $("history");
    if (!box) return;
    box.hidden = !session.length;
    box.innerHTML = `<h3>This session <small class="muted">${session.filter(x => x.right).length} of ${session.length} right</small></h3>
      <ul>${session.slice(0, 12).map((x, i) => `<li class="${x.right ? "won" : "lost"}"><img src="${esc(x.champ.img)}" alt=""><span><b>${esc(x.champ.name)}</b><small>${KINDS[x.kind].label}</small></span>
        <em>${x.right ? "✓" : "✗"}</em><button type="button" class="play-btn small" data-i="${i}" aria-label="Hear ${esc(x.champ.name)} again">▶</button></li>`).join("")}</ul>`;
    box.querySelectorAll("[data-i]").forEach(b => b.addEventListener("click", () => play(session[+b.dataset.i].src, b)));
  }

  // Keys: Enter / N for the next sound, Space or P to play, 1-4 for Choices.
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, dialog")) return;
    if (/^[1-4]$/.test(e.key) && mode === "choices" && !round.over) { e.preventDefault(); pickChoice(+e.key - 1); }
    else if ((e.key === "n" || e.key === "N" || e.key === "Enter") && round.over && !e.target.closest("button")) { e.preventDefault(); next(); }
    else if (e.key === "p" || e.key === "P" || (e.key === " " && !e.target.closest("button"))) { e.preventDefault(); play(round.src, $("playBtn") || $("again")); }
  });

  if (window.AceDaily) AceDaily.tools(document.querySelector(".top h1"), {
    game: "voices", title: "Sound Check", past: false, scoreLabel: "right a day", bucketTitle: "Days by how many you got right",
    winWord: "played", loseWord: "none right", winLabel: "days with one right",
    buckets: [{ key: "80", label: "80% or more" }, { key: "60", label: "60 to 79%" }, { key: "40", label: "40 to 59%" }, { key: "20", label: "20 to 39%" }, { key: "0", label: "under 20%" }],
    extra: () => `Best streaks: ${Object.entries(MODES).map(([k, v]) => `${v} ${scores[k]?.best || 0}`).join(", ")}. A streak here is days in a row with at least one right.`,
  });

  show();
})();
