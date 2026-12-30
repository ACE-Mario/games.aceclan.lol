// Australian Citizenship Test: practice questions written from the booklet "Our Common Bond" (questions.js), one
// player, no server, works offline.
//
// Modes (MODES below):
//   test    like the real one: 20 questions, 5 of them on Australian values, 45 minutes, go back and change answers,
//           flag questions, a review screen before you finish. Pass = every values question right + 75% overall.
//   smart   "Daily practice": 20 questions picked by spaced repetition (due reviews first, then new ones, never
//           fewer than 5 values questions). Instant feedback.
//   full    every question, instant feedback.
//   part    one booklet part, instant feedback.
//   misses  only questions you got wrong last time.
//   cards   flashcards: see the question, flip, say if you knew it. Weakest cards first.
//   study   the whole list with the booklet line for each answer (not a run, its own screen).
//
// Spaced repetition: every question has a box 0-5 (GAPS = days until it's due again). Right moves it up a box,
// wrong drops it to box 0 (due straight away). Box 3+ counts as "learnt". The home page's pass chance is a
// simulation of 4000 real-format tests using a rough chance of getting each question right from its box.
//
// localStorage (prefix ace-aussie.):
//   run      the run in progress {mode, part, list, i, ans, order, used, flag, review, done, ...}
//   rec      id -> [right, wrong, lastOk, box, due]  (older saves only have the first three; they still load)
//   history  last 40 finished runs (flashcards aren't logged)
//   opts     {read: read questions out loud, date: test day "yyyy-mm-dd"}
(() => {
  "use strict";
  const QS = window.AUSSIE || [];
  const BY = {}; QS.forEach((q) => { BY[q.id] = q; });
  const app = document.getElementById("app");
  const K = "ace-aussie.";
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(K + k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const fx = (s) => { try { window.AceFX && AceFX.sound(s); } catch (e) { /* no sound */ } };
  try { window.AceFX && AceFX.soundButton(); } catch (e) { /* fine */ }

  const DAY = 86400000;
  const PARTS = {
    1: "Australia and its people",
    2: "Australia's democratic beliefs, rights and liberties",
    3: "Government and the law in Australia",
    4: "Australian values",
  };
  const TEST = { count: 20, values: 5, pass: 15, minutes: 45 };
  const GAPS = [0, 1, 3, 7, 14, 30]; // days until a question in box N is due again
  const LEARNT = 3; // box at which a question counts as learnt
  const MODES = {
    test: { name: "Citizenship test", blurb: "20 questions like the real one, 5 of them on Australian values. 45 minutes. Pass with all 5 values questions right and 15 of 20 (75%).", exam: true },
    smart: { name: "Daily practice", blurb: "20 questions picked for you: the ones due for review first, then new ones. Always at least 5 values questions.", pct: 0.75 },
    full: { name: "Every question", blurb: `All ${QS.length} questions with the answer after each one. Pass with 75%.`, pct: 0.75 },
    part: { name: "One part", blurb: "Practise one part of the booklet at a time.", pct: 0.75 },
    misses: { name: "Practise misses", blurb: "Only the questions you got wrong last time, until you get them right." },
    cards: { name: "Flashcards", blurb: "See the question, think of the answer, flip. Your weakest cards come first.", cards: true },
  };

  let opts = Object.assign({ read: false, date: "" }, load("opts", {}));
  let rec = load("rec", {});
  let run = load("run", null);
  // Drop a saved run that no longer fits the questions (a question removed, or its answer reworded since).
  if (run && (!MODES[run.mode] || !Array.isArray(run.list) || !run.order
      || run.list.some((id) => !BY[id] || !Array.isArray(run.order[id]) || !run.order[id].includes(BY[id].a)))) run = null;
  let timer = null;
  const saveRun = () => save("run", run);
  const saveOpts = () => save("opts", opts);
  const finished = () => !run || run.done || run.i >= run.list.length;
  const isValues = (id) => BY[id].p === 4;

  // ---------- per-question record (spaced repetition) ----------
  // Older saves are [right, wrong, lastOk]: treat a right one as box 1, a wrong one as box 0, both due now.
  const boxOf = (id) => { const r = rec[id]; return !r ? -1 : r[3] != null ? r[3] : r[2] ? 1 : 0; };
  const dueOf = (id) => { const r = rec[id]; return !r ? 0 : r[4] || 0; };
  const isDue = (id) => !!rec[id] && dueOf(id) <= Date.now();
  const isMiss = (id) => !!rec[id] && !rec[id][2];
  const isLearnt = (id) => boxOf(id) >= LEARNT;
  const missList = () => QS.filter((q) => isMiss(q.id)).map((q) => q.id);
  function record(id, ok) {
    const x = rec[id] || [0, 0, false];
    const box = boxOf(id);
    if (ok) x[0]++; else x[1]++;
    x[2] = ok;
    x[3] = ok ? Math.min(GAPS.length - 1, Math.max(0, box) + 1) : 0;
    // Due at the start of the day it falls on, so "due tomorrow" means tomorrow morning, not 24 h to the minute.
    const d = new Date(Date.now() + GAPS[x[3]] * DAY); if (x[3]) d.setHours(0, 0, 0, 0);
    x[4] = ok ? d.getTime() : 0;
    rec[id] = x; save("rec", rec);
  }

  // How sure we are you'd get a question right, from its box. Unseen = a bit better than a pure guess (1 in 4),
  // since most people know some of it already. Rough numbers on purpose: the pass chance is a guide, not a promise.
  const P_RIGHT = { "-1": 0.45, 0: 0.35, 1: 0.65, 2: 0.8, 3: 0.9, 4: 0.95, 5: 0.97 };
  function passChance(n = 4000) {
    const vals = QS.filter((q) => q.p === 4), rest = QS.filter((q) => q.p !== 4);
    const pv = vals.map((q) => P_RIGHT[boxOf(q.id)]), pr = rest.map((q) => P_RIGHT[boxOf(q.id)]);
    // Pick k different indexes out of len without shuffling the whole array each time.
    const pickK = (len, k) => { const s = new Set(); while (s.size < k) s.add(Math.floor(Math.random() * len)); return s; };
    let pass = 0;
    for (let t = 0; t < n; t++) {
      let ok = true, right = 0;
      for (const i of pickK(pv.length, TEST.values)) { if (Math.random() < pv[i]) right++; else ok = false; }
      if (!ok) continue; // one values question wrong is a fail whatever the rest
      for (const i of pickK(pr.length, TEST.count - TEST.values)) if (Math.random() < pr[i]) right++;
      if (right >= TEST.pass) pass++;
    }
    return pass / n;
  }

  // ---------- picking questions ----------
  // Weakest first: due reviews (lowest box first), then never-seen, then the rest by how soon they're due.
  function weakestFirst(ids) {
    const now = Date.now();
    const rank = (id) => {
      const b = boxOf(id);
      if (b < 0) return 100 + Math.random(); // new
      if (dueOf(id) <= now) return b * 10 + Math.random(); // due: box 0 first
      return 1000 + (dueOf(id) - now) / DAY + Math.random(); // not due yet: soonest first
    };
    const r = {}; ids.forEach((id) => { r[id] = rank(id); });
    return ids.slice().sort((a, b) => r[a] - r[b]);
  }
  function smartList() {
    const ids = weakestFirst(QS.map((q) => q.id));
    const vals = ids.filter(isValues).slice(0, TEST.values); // values matter most on the day: always 5 of them
    const rest = ids.filter((id) => !vals.includes(id)).slice(0, TEST.count - vals.length);
    return shuffle(vals.concat(rest));
  }

  function newRun(mode, part) {
    stopSpeech();
    let list;
    if (mode === "test") {
      const vals = shuffle(QS.filter((q) => q.p === 4)).slice(0, TEST.values);
      const rest = shuffle(QS.filter((q) => q.p !== 4)).slice(0, TEST.count - TEST.values);
      list = shuffle(vals.concat(rest)).map((q) => q.id);
    } else if (mode === "smart") list = smartList();
    else if (mode === "cards") list = weakestFirst(QS.map((q) => q.id));
    else if (mode === "part") list = shuffle(QS.filter((q) => q.p === part)).map((q) => q.id);
    else if (mode === "misses") list = shuffle(missList());
    else list = shuffle(QS).map((q) => q.id);
    if (!list.length) return home();
    const order = {};
    list.forEach((id) => { order[id] = shuffle([BY[id].a].concat(BY[id].x)); });
    run = { mode, part: part || 0, list, i: 0, ans: {}, order, used: 0, flag: {}, at: Date.now() };
    saveRun(); ask();
  }
  const runName = (r) => MODES[r.mode].name + (r.mode === "part" ? ` (Part ${r.part})` : "");

  function tally() {
    let r = 0, w = 0, vr = 0, vw = 0;
    for (const id of run.list) {
      if (!(id in run.ans)) continue;
      const ok = run.ans[id] === BY[id].a;
      if (ok) r++; else w++;
      if (isValues(id)) { if (ok) vr++; else vw++; }
    }
    return { r, w, vr, vw };
  }

  // ---------- read aloud (browser speech, Australian voice if there is one) ----------
  let voice = null;
  function pickVoice() {
    try {
      const vs = speechSynthesis.getVoices();
      voice = vs.find((v) => v.lang === "en-AU") || vs.find((v) => /^en[-_]AU/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
    } catch (e) { voice = null; }
  }
  const canSpeak = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
  if (canSpeak) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function say(text) {
    if (!canSpeak) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = voice ? voice.lang : "en-AU"; u.rate = 0.95;
      if (voice) u.voice = voice;
      speechSynthesis.speak(u);
    } catch (e) { /* no speech */ }
  }
  function stopSpeech() { try { canSpeak && speechSynthesis.cancel(); } catch (e) { /* fine */ } }
  // Question, then each choice with its number, so you can answer by key while listening.
  const readQuestion = (q, opts4) => say(q.q + " " + (opts4 || []).map((o, i) => `${i + 1}. ${o}.`).join(" "));

  // ---------- home ----------
  function daysLeft() {
    if (!opts.date) return null;
    const t = new Date(opts.date + "T00:00:00"), today = new Date(); today.setHours(0, 0, 0, 0);
    return isNaN(t) ? null : Math.round((t - today) / DAY);
  }
  function readiness() {
    const seen = QS.filter((q) => rec[q.id]).length;
    const learnt = QS.filter((q) => isLearnt(q.id)).length;
    const due = QS.filter((q) => isDue(q.id)).length;
    const parts = Object.keys(PARTS).map((n) => {
      const qs = QS.filter((q) => q.p === +n);
      return { n, total: qs.length, learnt: qs.filter((q) => isLearnt(q.id)).length, seen: qs.filter((q) => rec[q.id]).length };
    });
    const chance = seen >= 20 ? passChance() : null;
    const dl = daysLeft();
    let plan = "";
    if (dl != null) {
      const todo = QS.length - learnt;
      if (dl < 0) plan = "That date has passed. Set your next one.";
      else if (dl === 0) plan = "It's test day. Skim your misses, then rest: good luck!";
      else plan = `${plural(dl, "day")} to go. ${todo ? `About ${Math.ceil(todo / dl)} questions a day gets everything learnt in time` : "Everything is learnt: keep it fresh with Daily practice"}.`;
    }
    return `<div class="ready ace-panel">
      <div class="ready-top">
        <div><b>How ready you are</b>
          <span class="muted small">${seen ? `${learnt} of ${QS.length} learnt (right ${LEARNT} times in a row, spaced out) · ${seen} seen${due ? ` · <b class="due">${due} due for review</b>` : ""}` : "Answer some questions and this fills in."}</span></div>
        ${chance != null ? `<div class="chance ${chance >= 0.8 ? "hi" : chance >= 0.5 ? "mid" : "lo"}" title="A guess from your answers so far: 4000 made-up tests in the real format, each question right as often as you get it right"><b>${Math.round(chance * 100)}%</b><span>pass chance</span></div>` : ""}
      </div>
      <div class="parts-bars">${parts.map((p) => `<div class="pbar${p.n === "4" ? " val" : ""}" title="${esc(PARTS[p.n])}: ${p.learnt} learnt, ${p.seen} seen of ${p.total}">
        <span>Part ${p.n}${p.n === "4" ? " · values" : ""}</span>
        <div class="bar"><i class="seen" style="width:${(p.seen / p.total) * 100}%"></i><i style="width:${(p.learnt / p.total) * 100}%"></i></div>
        <small>${p.learnt}/${p.total}</small></div>`).join("")}</div>
      <div class="row small testday">
        <label>Test day <input type="date" data-act="date" value="${esc(opts.date)}"></label>
        ${plan ? `<span class="muted">${esc(plan)}</span>` : `<span class="muted">Set it to get a daily target.</span>`}
      </div>
    </div>`;
  }
  function home() {
    stopClock(); stopSpeech(); cur = null;
    const misses = missList().length;
    const due = QS.filter((q) => isDue(q.id)).length;
    const hist = load("history", []).slice(-6).reverse();
    const resume = run && !finished() ? run : null;
    const rt = resume ? tally() : null;
    app.innerHTML = `
      ${resume ? `<div class="resume ace-panel"><div><b>${esc(runName(resume))} in progress</b><span class="muted">${resume.mode === "cards" ? `Card ${resume.i + 1} of ${resume.list.length}` : `Question ${resume.i + 1} of ${resume.list.length}`}${resume.mode === "test" ? ` · ${clockText(resume)} left` : resume.mode === "cards" ? "" : ` · ${rt.r} right, ${rt.w} wrong`}</span></div>
        <div class="row"><button class="btn primary" data-act="resume">Carry on</button><button class="btn" data-act="drop">Throw it away</button></div></div>` : ""}
      ${readiness()}
      <div class="modes">
        <button class="mode big" data-mode="test"><b>${MODES.test.name}</b><span>${esc(MODES.test.blurb)}</span></button>
        <button class="mode smart" data-mode="smart"><b>${MODES.smart.name}</b><span>${due ? `${plural(due, "question")} due for review. ` : ""}${esc(MODES.smart.blurb)}</span></button>
        <button class="mode" data-mode="cards"><b>${MODES.cards.name}</b><span>${esc(MODES.cards.blurb)}</span></button>
        <button class="mode" data-mode="full"><b>${MODES.full.name}</b><span>${esc(MODES.full.blurb)}</span></button>
        <button class="mode" data-mode="misses" ${misses ? "" : "disabled"}><b>${MODES.misses.name}</b><span>${misses ? `${plural(misses, "question")} to get right. ${esc(MODES.misses.blurb)}` : "Nothing yet: questions you miss land here."}</span></button>
        <div class="mode parts"><b>One part</b><span>Practise one part of the booklet at a time. Part 4 is the values part: you need every values question right on the day.</span>
          <div class="partbtns">${Object.entries(PARTS).map(([n, t]) => `<button class="btn${n === "4" ? " valbtn" : ""}" data-part="${n}" title="${esc(t)}">Part ${n}${n === "4" ? " · values" : ""} <small>${QS.filter((q) => q.p === +n).length}</small></button>`).join("")}</div></div>
        <button class="mode" data-act="study"><b>Study list</b><span>Every question, its answer and the line in the booklet it comes from. Search, filter by part or by what you've missed.</span></button>
      </div>
      ${canSpeak ? `<label class="small readopt"><input type="checkbox" data-act="read" ${opts.read ? "checked" : ""}> Read each question out loud (or press R on any question)</label>` : ""}
      ${hist.length ? `<div class="hist"><h3>Past runs</h3>${hist.map((h) => `<div class="${h.pass ? "pass" : "fail"}"><b>${h.pass ? "Pass" : "Fail"}</b> ${esc(h.name || h.mode)} · ${h.r} right of ${h.asked}${h.v != null ? ` · values ${h.v}/${h.vn}` : ""} <span class="muted">${new Date(h.at).toLocaleDateString("en-AU")}</span></div>`).join("")}</div>` : ""}`;
    const start = (mode, part) => { if (resume && !confirmDrop()) return; newRun(mode, part); };
    app.querySelectorAll("[data-mode]").forEach((b) => { b.onclick = () => start(b.dataset.mode); });
    app.querySelectorAll("[data-part]").forEach((b) => { b.onclick = () => start("part", +b.dataset.part); });
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    if (a("resume")) a("resume").onclick = ask;
    if (a("drop")) a("drop").onclick = () => { run = null; saveRun(); home(); };
    if (a("read")) a("read").onchange = (e) => { opts.read = e.target.checked; saveOpts(); if (!opts.read) stopSpeech(); };
    a("date").onchange = (e) => { opts.date = e.target.value; saveOpts(); home(); };
    a("study").onclick = () => study();
  }
  // Starting a new run over an unfinished one: ask on the page, not in a dialog.
  let dropArmed = false;
  function confirmDrop() {
    if (dropArmed) { dropArmed = false; return true; }
    dropArmed = true;
    const r = app.querySelector(".resume");
    if (r) { r.classList.add("warn"); r.querySelector(".muted").textContent = "Starting something new throws this away. Press it again to start anyway."; }
    return false;
  }

  // ---------- clock (test mode only; counts only while the page is open and showing) ----------
  const left = (r) => Math.max(0, TEST.minutes * 60000 - (r.used || 0));
  const clockText = (r) => { const s = Math.ceil(left(r) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function startClock() {
    stopClock();
    let last = Date.now();
    timer = setInterval(() => {
      const now = Date.now();
      if (!document.hidden) run.used = (run.used || 0) + (now - last);
      last = now; saveRun();
      app.querySelectorAll(".clock").forEach((el) => { el.textContent = clockText(run); el.classList.toggle("low", left(run) < 5 * 60000); });
      if (left(run) <= 0) { run.done = true; run.timeout = true; saveRun(); results(); }
    }, 1000);
  }
  function stopClock() { if (timer) clearInterval(timer); timer = null; }

  // ---------- question ----------
  let cur = null;
  const dotsHtml = () => `<div class="dots">${run.list.map((x, i) => `<button class="dot${i === run.i && !run.review ? " now" : ""}${x in run.ans ? " done" : ""}${run.flag[x] ? " flagged" : ""}" data-go="${i}" title="Question ${i + 1}${run.flag[x] ? " (flagged)" : ""}${x in run.ans ? "" : " (not answered)"}">${i + 1}</button>`).join("")}</div>`;
  function ask() {
    dropArmed = false;
    if (finished()) return results();
    if (MODES[run.mode].cards) return card();
    run.flag = run.flag || {};
    const exam = !!MODES[run.mode].exam;
    if (exam && run.review) return review();
    const id = run.list[run.i], q = BY[id];
    const opts4 = run.order[id];
    const chosen = run.ans[id];
    const shown = !exam && id in run.ans; // practice: answered questions show their verdict
    const isNew = cur && cur.id !== id;
    cur = { id, q, exam, opts4 };
    const t = tally(), total = run.list.length;
    app.innerHTML = `
      <div class="qhead">
        <span>Question <b>${run.i + 1}</b> of ${total}</span>
        <span class="score">${exam
          ? `<i class="muted">${Object.keys(run.ans).length} answered</i><i class="clock" title="Time left">${clockText(run)}</i>`
          : `<i class="r">${t.r} right</i><i class="w">${t.w} wrong</i>`}</span>
      </div>
      <div class="bar"><i style="width:${(run.i / total) * 100}%"></i></div>
      ${exam ? dotsHtml() : ""}
      <div class="card ace-panel">
        <div class="where muted"><span>Part ${q.p} · ${esc(PARTS[q.p])}${q.p === 4 ? ' · <span class="val">Values question</span>' : ""}</span>
          <span class="tools">${canSpeak ? `<button class="icon" data-act="say" title="Read it out (R)" aria-label="Read the question out loud">🔊</button>` : ""}${exam ? `<button class="icon flag${run.flag[id] ? " on" : ""}" data-act="flag" title="Flag to come back to (F)" aria-pressed="${!!run.flag[id]}">⚑</button>` : ""}</span></div>
        <h2 class="q">${esc(q.q)}</h2>
        <div class="choices">${opts4.map((o, i) => {
          let cls = "";
          if (shown) cls = o === q.a ? " right" : o === chosen ? " wrong" : "";
          else if (exam && o === chosen) cls = " picked";
          return `<button class="choice${cls}" data-i="${i}" ${shown ? "disabled" : ""}><kbd>${i + 1}</kbd><span>${esc(o)}</span></button>`;
        }).join("")}</div>
        <div class="verdict" ${shown ? "" : "hidden"}></div>
      </div>
      <div class="row foot">
        <button class="btn" data-act="quit">Save and leave</button>
        ${exam ? `<button class="btn" data-act="back" ${run.i ? "" : "disabled"}>Back</button>
          <button class="btn primary" data-act="next">${run.i === total - 1 ? "Review and finish" : "Next"}<kbd>Enter</kbd></button>` : ""}
      </div>`;
    app.querySelectorAll(".choice").forEach((b) => { b.onclick = () => choose(+b.dataset.i); });
    app.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => { run.i = +b.dataset.go; saveRun(); ask(); }; });
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    a("quit").onclick = home;
    if (a("say")) a("say").onclick = () => readQuestion(q, opts4);
    if (exam) {
      a("back").onclick = () => { run.i = Math.max(0, run.i - 1); saveRun(); ask(); };
      a("next").onclick = examNext;
      a("flag").onclick = toggleFlag;
      if (!timer) startClock();
    }
    if (shown) showVerdict();
    else if (opts.read && (isNew || isNew === null)) readQuestion(q, opts4);
  }
  function toggleFlag() {
    const id = cur.id;
    if (run.flag[id]) delete run.flag[id]; else run.flag[id] = true;
    saveRun();
    const b = app.querySelector('[data-act="flag"]'); if (b) { b.classList.toggle("on", !!run.flag[id]); b.setAttribute("aria-pressed", !!run.flag[id]); }
    const d = app.querySelector(`.dot[data-go="${run.i}"]`); if (d) d.classList.toggle("flagged", !!run.flag[id]);
  }

  function choose(i) {
    const { id, q, exam } = cur;
    const pick = run.order[id][i];
    if (exam) {
      run.ans[id] = pick; saveRun();
      app.querySelectorAll(".choice").forEach((b, j) => b.classList.toggle("picked", j === i));
      const d = app.querySelector(`.dot[data-go="${run.i}"]`); if (d) d.classList.add("done");
      const n = app.querySelector(".score .muted"); if (n) n.textContent = `${Object.keys(run.ans).length} answered`;
      // Put focus on Next so Enter moves on (focus stayed on the picked choice before, so Enter just re-picked it).
      const nx = app.querySelector('[data-act="next"]'); if (nx) nx.focus({ preventScroll: true });
      fx("tick");
      return;
    }
    if (id in run.ans) return;
    stopSpeech();
    run.ans[id] = pick; saveRun();
    const ok = pick === q.a;
    record(id, ok);
    fx(ok ? "ding" : "buzz");
    ask();
  }
  function showVerdict() {
    const { id, q } = cur;
    const ok = run.ans[id] === q.a;
    const b = boxOf(id);
    const v = app.querySelector(".verdict");
    v.className = "verdict " + (ok ? "ok" : "no");
    v.innerHTML = `<p class="big">${ok ? "Right" : "Not quite"}</p>
      ${ok ? "" : `<p>The answer is <b>${esc(q.a)}</b>.</p>`}
      <p class="ref">From the booklet: “${esc(q.ref)}”</p>
      <p class="muted small">${ok ? (b >= LEARNT ? "Learnt. " : "") + `Next review in ${plural(GAPS[b], "day")}.` : "You'll see this again in your next Daily practice."}</p>
      <div class="row"><button class="btn primary" data-act="next">${run.i === run.list.length - 1 ? "See results" : "Next"}<kbd>Enter</kbd></button></div>`;
    v.querySelector('[data-act="next"]').onclick = next;
    v.querySelector('[data-act="next"]').focus({ preventScroll: true });
  }
  function next() { run.i++; saveRun(); ask(); }
  function examNext() {
    if (run.i < run.list.length - 1) { run.i++; saveRun(); return ask(); }
    run.review = true; saveRun(); review();
  }

  // ---------- review screen (test mode, before finishing) ----------
  function review() {
    stopSpeech();
    const missing = run.list.filter((id) => !(id in run.ans));
    const flagged = run.list.filter((id) => run.flag[id]);
    const firstOf = (ids) => run.list.indexOf(ids[0]);
    app.innerHTML = `
      <div class="qhead"><span>Check before you finish</span><span class="score"><i class="clock" title="Time left">${clockText(run)}</i></span></div>
      <div class="card ace-panel reviewcard">
        <p class="big">${run.list.length - missing.length} of ${run.list.length} answered${flagged.length ? ` · ${flagged.length} flagged` : ""}</p>
        ${missing.length ? `<p class="w">${plural(missing.length, "question")} not answered yet. A blank one counts as wrong, so a guess is better.</p>` : `<p class="muted">Everything has an answer. You can still go back and change any of them.</p>`}
        ${dotsHtml()}
        <p class="muted small">Pick a number to go back to it. <span class="legend"><i class="dot done"></i> answered <i class="dot"></i> blank <i class="dot flagged"></i> flagged</span></p>
        <div class="row">
          ${missing.length ? `<button class="btn" data-act="blank">First blank one</button>` : ""}
          ${flagged.length ? `<button class="btn" data-act="flagged">First flagged one</button>` : ""}
          <button class="btn primary" data-act="finish">Finish test</button>
        </div>
      </div>`;
    const goTo = (i) => { run.review = false; run.i = i; saveRun(); ask(); };
    app.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => goTo(+b.dataset.go); });
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    if (a("blank")) a("blank").onclick = () => goTo(firstOf(missing));
    if (a("flagged")) a("flagged").onclick = () => goTo(firstOf(flagged));
    a("finish").onclick = () => {
      const b = a("finish");
      if (missing.length && !b.dataset.armed) { b.dataset.armed = "1"; b.textContent = `Finish with ${missing.length} blank?`; return; }
      run.done = true; run.review = false; saveRun(); results();
    };
    a("finish").focus({ preventScroll: true });
    if (!timer) startClock();
  }

  // ---------- flashcards ----------
  function card() {
    const id = run.list[run.i], q = BY[id];
    const flipped = !!run.flipped;
    const isNew = !cur || cur.id !== id;
    cur = { id, q, cards: true };
    const known = Object.values(run.ans).filter((v) => v === true).length;
    app.innerHTML = `
      <div class="qhead"><span>Card <b>${run.i + 1}</b> of ${run.list.length}</span>
        <span class="score"><i class="r">${known} knew</i><i class="w">${Object.keys(run.ans).length - known} didn't</i></span></div>
      <div class="bar"><i style="width:${(run.i / run.list.length) * 100}%"></i></div>
      <button class="flash ace-panel${flipped ? " flipped" : ""}" data-act="flip" aria-label="${flipped ? "Answer side" : "Question side: flip to see the answer"}">
        <span class="where muted">Part ${q.p} · ${esc(PARTS[q.p])}${q.p === 4 ? ' · <span class="val">Values</span>' : ""}${rec[id] ? ` · ${rec[id][0]}✓ ${rec[id][1]}✗` : " · new"}</span>
        <span class="q">${esc(q.q)}</span>
        ${flipped ? `<span class="ans">${esc(q.a)}</span><span class="ref">From the booklet: “${esc(q.ref)}”</span>` : `<span class="muted small">Say the answer in your head, then flip (Space)</span>`}
      </button>
      <div class="row foot">
        <button class="btn" data-act="quit">Save and leave</button>
        ${canSpeak ? `<button class="btn" data-act="say" title="Read it out (R)">🔊 Read</button>` : ""}
        ${flipped ? `<button class="btn bad" data-act="no">Didn't know<kbd>1</kbd></button><button class="btn good" data-act="yes">Knew it<kbd>2</kbd></button>`
          : `<button class="btn primary" data-act="flip2">Flip<kbd>Space</kbd></button>`}
      </div>`;
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    const flip = () => { run.flipped = !run.flipped; saveRun(); card(); if (run.flipped && opts.read) say(q.a); };
    a("flip").onclick = flip;
    if (a("flip2")) a("flip2").onclick = flip;
    a("quit").onclick = home;
    if (a("say")) a("say").onclick = () => say(flipped ? q.a : q.q);
    const mark = (ok) => {
      stopSpeech();
      run.ans[id] = ok; record(id, ok); run.flipped = false; run.i++; saveRun();
      fx(ok ? "ding" : "tick");
      ask();
    };
    if (a("yes")) a("yes").onclick = () => mark(true);
    if (a("no")) a("no").onclick = () => mark(false);
    if (opts.read && isNew && !flipped) say(q.q);
  }

  // ---------- results ----------
  function results() {
    stopClock(); stopSpeech(); cur = null;
    const M = MODES[run.mode];
    if (M.cards) return cardResults();
    const t = tally(), asked = run.list.length;
    let pass, why = "", vn = 0;
    if (M.exam) {
      vn = run.list.filter(isValues).length;
      pass = t.vr === vn && t.r / asked >= 0.75;
      if (!pass) why = t.vr < vn ? `You need all ${vn} values questions right and got ${t.vr}.` : `You need 75% (${TEST.pass} of ${asked}) and got ${t.r}.`;
      if (run.timeout) why = "Time ran out. " + why;
      // Blank answers count as wrong in the record too, so they turn up in Practise misses.
      if (!run.logged) run.list.forEach((id) => record(id, run.ans[id] === BY[id].a));
    } else if (M.pct) pass = t.r / asked >= M.pct;
    else pass = t.w === 0;
    if (!run.logged) {
      run.logged = true;
      const h = load("history", []);
      h.push({ mode: run.mode, name: runName(run), r: t.r, asked, pass, at: Date.now(), ...(M.exam ? { v: t.vr, vn } : {}) });
      save("history", h.slice(-40)); saveRun();
      if (pass) { fx("win"); try { AceFX.confetti(); } catch (e) { /* fine */ } } else fx("lose");
    }
    // Per-part breakdown: which part of the booklet to go back to.
    const byPart = Object.keys(PARTS).map((n) => {
      const ids = run.list.filter((id) => BY[id].p === +n);
      return { n, asked: ids.length, right: ids.filter((id) => run.ans[id] === BY[id].a).length };
    }).filter((p) => p.asked);
    const wrong = run.list.filter((id) => run.ans[id] !== BY[id].a);
    const item = (id) => { const q = BY[id], ok = run.ans[id] === q.a; return `<div class="miss ace-panel ${ok ? "ok" : "no"}">
        <div class="where muted">Part ${q.p}${q.p === 4 ? ' · <span class="val">Values</span>' : ""}${ok ? ' · <span class="r">right</span>' : ""}</div>
        <p><b>${esc(q.q)}</b></p>
        ${ok ? "" : `<p class="you">${id in run.ans ? `You said: ${esc(run.ans[id])}` : "Not answered"}</p>`}
        <p>Answer: <b>${esc(q.a)}</b></p>
        <p class="ref">From the booklet: “${esc(q.ref)}”</p></div>`; };
    app.innerHTML = `
      <div class="result ace-panel ${pass ? "pass" : "fail"}">
        <h2>${pass ? "Pass" : "Not this time"}</h2>
        <p class="big"><b>${t.r}</b> right of ${asked} (${Math.round((t.r / asked) * 100)}%)${M.exam ? ` · values <b>${t.vr}</b> of ${vn}` : ""}</p>
        ${why ? `<p class="muted">${esc(why)}</p>` : M.exam ? `<p class="muted">All the values questions right and over 75%: you'd pass the real thing.</p>` : ""}
        ${M.exam ? `<p class="muted small">Took ${Math.max(1, Math.round((run.used || 0) / 60000))} of ${TEST.minutes} minutes</p>` : ""}
        ${byPart.length > 1 ? `<div class="partsum">${byPart.map((p) => `<span class="${p.right === p.asked ? "r" : p.right / p.asked < 0.75 || (p.n === "4" && p.right < p.asked) ? "w" : ""}">Part ${p.n}${p.n === "4" ? " (values)" : ""}: ${p.right}/${p.asked}</span>`).join("")}</div>` : ""}
        <div class="row">
          <button class="btn primary" data-act="again">${M.exam ? "Take another test" : "Go again"}</button>
          ${missList().length ? `<button class="btn" data-act="misses">Practise misses (${missList().length})</button>` : ""}
          <button class="btn" data-act="home">Back</button>
        </div>
      </div>
      ${wrong.length ? `<div class="misses"><h3>To go over</h3>${wrong.map(item).join("")}</div>` : ""}
      ${wrong.length < asked && asked <= 40 ? `<details class="allq"><summary>See all ${asked} questions</summary><div class="misses">${run.list.map(item).join("")}</div></details>` : ""}`;
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    a("again").onclick = () => newRun(run.mode, run.part);
    if (a("misses")) a("misses").onclick = () => newRun("misses");
    a("home").onclick = () => { run = null; saveRun(); home(); };
  }
  function cardResults() {
    const known = Object.values(run.ans).filter((v) => v === true).length, seen = Object.keys(run.ans).length;
    run.done = true; saveRun();
    app.innerHTML = `<div class="result ace-panel ${known === seen ? "pass" : ""}">
        <h2>All cards done</h2>
        <p class="big">You knew <b>${known}</b> of ${seen}</p>
        <p class="muted">The ones you didn't know are first in line next time, and in Practise misses.</p>
        <div class="row"><button class="btn primary" data-act="again">Go again</button><button class="btn" data-act="home">Back</button></div></div>`;
    app.querySelector('[data-act="again"]').onclick = () => newRun("cards");
    app.querySelector('[data-act="home"]').onclick = () => { run = null; saveRun(); home(); };
  }

  // ---------- study list ----------
  const FILTERS = {
    all: ["All questions", () => true],
    miss: ["Wrong last time", isMiss],
    due: ["Due for review", isDue],
    new: ["Not answered yet", (id) => !rec[id]],
    learnt: ["Learnt", isLearnt],
  };
  function study(part) {
    stopClock(); stopSpeech(); cur = null;
    let show = part || 0, hide = false, filter = "all";
    app.innerHTML = `
      <div class="studybar">
        <button class="btn" data-act="home">Back</button>
        <input type="search" placeholder="Search questions and answers" aria-label="Search">
        <select aria-label="Part" data-act="part"><option value="0">All parts</option>${Object.entries(PARTS).map(([n, t]) => `<option value="${n}">Part ${n}: ${esc(t)}</option>`).join("")}</select>
        <select aria-label="Show" data-act="filter">${Object.entries(FILTERS).map(([k, f]) => `<option value="${k}">${f[0]}</option>`).join("")}</select>
        <label class="small"><input type="checkbox" data-act="hide"> Hide answers</label>
        <span class="muted small count"></span>
      </div>
      <div class="studylist"></div>`;
    const list = app.querySelector(".studylist"), search = app.querySelector("input[type=search]");
    const sel = app.querySelector('[data-act="part"]'), fsel = app.querySelector('[data-act="filter"]');
    sel.value = String(show);
    function draw() {
      const term = search.value.trim().toLowerCase();
      let html = "", n = 0;
      for (const p of Object.keys(PARTS)) {
        if (show && +p !== show) continue;
        const qs = QS.filter((q) => q.p === +p && FILTERS[filter][1](q.id) && (!term || (q.q + " " + q.a + " " + q.ref).toLowerCase().includes(term)));
        if (!qs.length) continue;
        n += qs.length;
        html += `<h3>Part ${p}: ${esc(PARTS[p])}</h3>` + qs.map((q) => {
          const r = rec[q.id];
          return `<details class="sq"${isMiss(q.id) ? " data-miss" : ""}${hide ? "" : " open"}><summary>${esc(q.q)}${r ? `<span class="rec ${r[2] ? "r" : "w"}">${r[0]}✓ ${r[1]}✗${isLearnt(q.id) ? " · learnt" : ""}</span>` : ""}</summary>
            <p class="ans">${esc(q.a)}</p><p class="ref">“${esc(q.ref)}”</p></details>`;
        }).join("");
      }
      list.innerHTML = html || `<p class="muted">Nothing matches.</p>`;
      app.querySelector(".count").textContent = plural(n, "question");
    }
    search.oninput = draw;
    sel.onchange = () => { show = +sel.value; draw(); };
    fsel.onchange = () => { filter = fsel.value; draw(); };
    app.querySelector('[data-act="hide"]').onchange = (e) => { hide = e.target.checked; draw(); };
    app.querySelector('[data-act="home"]').onclick = home;
    draw();
  }

  // ---------- keys ----------
  // Questions: 1-4 pick, Enter next, R read out, F flag (test), arrows back/forward (test).
  // Flashcards: Space or Enter flips, 1 didn't know, 2 knew it.
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (!run || finished() || !cur) return;
    const k = e.key.toLowerCase();
    if (cur.cards) {
      const b = (n) => app.querySelector(`[data-act="${n}"]`);
      if ((e.key === " " || e.key === "Enter") && b("flip2")) { e.preventDefault(); b("flip2").click(); }
      else if ((e.key === " " || e.key === "Enter") && !b("flip2") && e.target.tagName !== "BUTTON") { e.preventDefault(); b("flip").click(); }
      else if (e.key === "1" && b("no")) { e.preventDefault(); b("no").click(); }
      else if (e.key === "2" && b("yes")) { e.preventDefault(); b("yes").click(); }
      else if (k === "r" && b("say")) b("say").click();
      return;
    }
    if (!app.querySelector(".choices")) return; // review screen: plain buttons only
    if (/^[1-4]$/.test(e.key)) {
      const b = app.querySelectorAll(".choice")[+e.key - 1];
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    } else if (e.key === "Enter" && !(e.target && e.target.tagName === "BUTTON")) {
      const b = app.querySelector('[data-act="next"]');
      if (b) { e.preventDefault(); b.click(); }
    } else if (k === "r") { const b = app.querySelector('[data-act="say"]'); if (b) b.click(); }
    else if (cur.exam && k === "f") toggleFlag();
    else if (cur.exam && e.key === "ArrowLeft") { const b = app.querySelector('[data-act="back"]'); if (b && !b.disabled) b.click(); }
    else if (cur.exam && e.key === "ArrowRight") { const b = app.querySelector('[data-act="next"]'); if (b && run.i < run.list.length - 1) b.click(); }
  });

  // For the check script (tools: node gameshows/aussie/check.js) and browser tests.
  window.AceAussie = { passChance, smartList, boxOf, record, GAPS };

  if (!QS.length) { app.innerHTML = `<p class="muted">Couldn't load the questions. Refresh to try again.</p>`; return; }
  home();
})();
