// Australian Citizenship Test: practice questions written from the booklet "Our Common Bond" (questions.js), one
// player, no server. Modes: test (like the real one: 20 questions, 5 of them on Australian values, 45 minutes; pass
// with every values question right and 75% overall), full (every question, instant feedback), part (one booklet
// part), misses (questions you got wrong before), study (the whole list with the booklet line for each answer).
// localStorage: ace-aussie.run (test in progress), .rec (right/wrong per question), .history.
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
  const fx = (s) => { try { window.AceFX && AceFX.sound(s); } catch (e) { /* no sound */ } };
  try { window.AceFX && AceFX.soundButton(); } catch (e) { /* fine */ }

  const PARTS = {
    1: "Australia and its people",
    2: "Australia's democratic beliefs, rights and liberties",
    3: "Government and the law in Australia",
    4: "Australian values",
  };
  const TEST = { count: 20, values: 5, pass: 15, minutes: 45 };
  const MODES = {
    test: { name: "Citizenship test", blurb: "20 questions like the real one, 5 of them on Australian values. 45 minutes. Pass with all 5 values questions right and 15 of 20 (75%).", exam: true },
    full: { name: "Every question", blurb: `All ${QS.length} questions with the answer after each one. Pass with 75%.`, pct: 0.75 },
    part: { name: "One part", blurb: "Practise one part of the booklet at a time.", pct: 0.75 },
    misses: { name: "Practise misses", blurb: "Only the questions you've got wrong before, until you get them right." },
  };

  let run = load("run", null);
  if (run && (!MODES[run.mode] || !Array.isArray(run.list) || run.list.some((id) => !BY[id]))) run = null;
  let rec = load("rec", {}); // id -> [right, wrong, lastOk]
  let timer = null;
  const saveRun = () => save("run", run);
  const missList = () => QS.filter((q) => rec[q.id] && !rec[q.id][2]).map((q) => q.id);
  const finished = () => !run || run.done || run.i >= run.list.length;
  const isValues = (id) => BY[id].p === 4;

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
  function record(id, ok) {
    const x = rec[id] || [0, 0, false];
    if (ok) x[0]++; else x[1]++;
    x[2] = ok; rec[id] = x; save("rec", rec);
  }

  function newRun(mode, part) {
    let list;
    if (mode === "test") {
      const vals = shuffle(QS.filter((q) => q.p === 4)).slice(0, TEST.values);
      const rest = shuffle(QS.filter((q) => q.p !== 4)).slice(0, TEST.count - TEST.values);
      list = shuffle(vals.concat(rest)).map((q) => q.id);
    } else if (mode === "part") list = shuffle(QS.filter((q) => q.p === part)).map((q) => q.id);
    else if (mode === "misses") list = shuffle(missList());
    else list = shuffle(QS).map((q) => q.id);
    if (!list.length) return home();
    const order = {};
    list.forEach((id) => { order[id] = shuffle([BY[id].a].concat(BY[id].x)); });
    run = { mode, part: part || 0, list, i: 0, ans: {}, order, used: 0, at: Date.now() };
    saveRun(); ask();
  }

  // ---------- home ----------
  function home() {
    stopClock();
    const misses = missList().length;
    const seen = Object.keys(rec).filter((id) => BY[id]).length;
    const hist = load("history", []).slice(-6).reverse();
    const resume = run && !finished() ? run : null;
    const runName = (r) => MODES[r.mode].name + (r.mode === "part" ? ` (Part ${r.part})` : "");
    app.innerHTML = `
      ${resume ? `<div class="resume ace-panel"><div><b>${esc(runName(resume))} in progress</b><span class="muted">Question ${resume.i + 1} of ${resume.list.length}${resume.mode === "test" ? ` · ${clockText(resume)} left` : ` · ${tally().r} right, ${tally().w} wrong`}</span></div>
        <div class="row"><button class="btn primary" data-act="resume">Carry on</button><button class="btn" data-act="drop">Throw it away</button></div></div>` : ""}
      <div class="modes">
        <button class="mode big" data-mode="test"><b>${MODES.test.name}</b><span>${esc(MODES.test.blurb)}</span></button>
        <button class="mode" data-mode="full"><b>${MODES.full.name}</b><span>${esc(MODES.full.blurb)}</span></button>
        <button class="mode" data-mode="misses" ${misses ? "" : "disabled"}><b>${MODES.misses.name}</b><span>${misses ? `${misses} question${misses === 1 ? "" : "s"} to get right. ${esc(MODES.misses.blurb)}` : "Nothing yet: questions you miss land here."}</span></button>
        <div class="mode parts"><b>One part</b><span>Practise one part of the booklet at a time.</span>
          <div class="partbtns">${Object.entries(PARTS).map(([n, t]) => `<button class="btn" data-part="${n}" title="${esc(t)}">Part ${n} <small>${QS.filter((q) => q.p === +n).length}</small></button>`).join("")}</div></div>
        <button class="mode" data-act="study"><b>Study list</b><span>Every question, its answer and the line in the booklet it comes from. Search, filter by part.</span></button>
      </div>
      ${seen ? `<p class="muted small">You've answered ${seen} of the ${QS.length} at least once. ${QS.filter((q) => rec[q.id] && rec[q.id][2]).length} were right last time.</p>` : ""}
      ${hist.length ? `<div class="hist"><h3>Past tests</h3>${hist.map((h) => `<div class="${h.pass ? "pass" : "fail"}"><b>${h.pass ? "Pass" : "Fail"}</b> ${esc(h.name || h.mode)} · ${h.r} right of ${h.asked}${h.v != null ? ` · values ${h.v}/${h.vn}` : ""} <span class="muted">${new Date(h.at).toLocaleDateString("en-AU")}</span></div>`).join("")}</div>` : ""}`;
    const start = (mode, part) => { if (resume && !confirmDrop()) return; newRun(mode, part); };
    app.querySelectorAll("[data-mode]").forEach((b) => { b.onclick = () => start(b.dataset.mode); });
    app.querySelectorAll("[data-part]").forEach((b) => { b.onclick = () => start("part", +b.dataset.part); });
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    if (a("resume")) a("resume").onclick = ask;
    if (a("drop")) a("drop").onclick = () => { run = null; saveRun(); home(); };
    a("study").onclick = () => study();
  }
  // Starting a new test over an unfinished one: ask on the page, not in a dialog.
  let dropArmed = false;
  function confirmDrop() {
    if (dropArmed) { dropArmed = false; return true; }
    dropArmed = true;
    const r = app.querySelector(".resume");
    if (r) { r.classList.add("warn"); r.querySelector(".muted").textContent = "Starting something new throws this away. Press it again to start anyway."; }
    return false;
  }

  // ---------- clock (test mode only; counts only while the page is open) ----------
  const left = (r) => Math.max(0, TEST.minutes * 60000 - (r.used || 0));
  const clockText = (r) => { const s = Math.ceil(left(r) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function startClock() {
    stopClock();
    let last = Date.now();
    timer = setInterval(() => {
      const now = Date.now();
      if (!document.hidden) run.used = (run.used || 0) + (now - last);
      last = now; saveRun();
      const el = app.querySelector(".clock");
      if (el) { el.textContent = clockText(run); el.classList.toggle("low", left(run) < 5 * 60000); }
      if (left(run) <= 0) { run.done = true; run.timeout = true; saveRun(); results(); }
    }, 1000);
  }
  function stopClock() { if (timer) clearInterval(timer); timer = null; }

  // ---------- question ----------
  let cur = null;
  function ask() {
    dropArmed = false;
    if (finished()) return results();
    const exam = !!MODES[run.mode].exam;
    const id = run.list[run.i], q = BY[id];
    const opts = run.order[id];
    const chosen = run.ans[id];
    const shown = !exam && id in run.ans; // practice: answered questions show their verdict
    cur = { id, q, exam };
    const t = tally(), total = run.list.length;
    app.innerHTML = `
      <div class="qhead">
        <span>Question <b>${run.i + 1}</b> of ${total}</span>
        <span class="score">${exam
          ? `<i class="muted">${Object.keys(run.ans).length} answered</i><i class="clock" title="Time left">${clockText(run)}</i>`
          : `<i class="r">${t.r} right</i><i class="w">${t.w} wrong</i>`}</span>
      </div>
      <div class="bar"><i style="width:${(run.i / total) * 100}%"></i></div>
      ${exam ? `<div class="dots">${run.list.map((x, i) => `<button class="dot${i === run.i ? " now" : ""}${x in run.ans ? " done" : ""}" data-go="${i}" title="Question ${i + 1}">${i + 1}</button>`).join("")}</div>` : ""}
      <div class="card ace-panel">
        <div class="where muted">Part ${q.p} · ${esc(PARTS[q.p])}${q.p === 4 ? ' · <span class="val">Values question</span>' : ""}</div>
        <h2 class="q">${esc(q.q)}</h2>
        <div class="choices">${opts.map((o, i) => {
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
          <button class="btn primary" data-act="next">${run.i === total - 1 ? "Finish test" : "Next"}<kbd>Enter</kbd></button>` : ""}
      </div>`;
    app.querySelectorAll(".choice").forEach((b) => { b.onclick = () => choose(+b.dataset.i); });
    app.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => { run.i = +b.dataset.go; saveRun(); ask(); }; });
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    a("quit").onclick = home;
    if (exam) {
      a("back").onclick = () => { run.i = Math.max(0, run.i - 1); saveRun(); ask(); };
      a("next").onclick = examNext;
      if (!timer) startClock();
    }
    if (shown) showVerdict();
  }

  function choose(i) {
    const { id, q, exam } = cur;
    const pick = run.order[id][i];
    if (exam) {
      run.ans[id] = pick; saveRun();
      app.querySelectorAll(".choice").forEach((b, j) => b.classList.toggle("picked", j === i));
      const d = app.querySelector(`.dot[data-go="${run.i}"]`); if (d) d.classList.add("done");
      fx("tick");
      return;
    }
    if (id in run.ans) return;
    run.ans[id] = pick; saveRun();
    const ok = pick === q.a;
    record(id, ok);
    fx(ok ? "ding" : "buzz");
    ask();
  }
  function showVerdict() {
    const { id, q } = cur;
    const ok = run.ans[id] === q.a;
    const v = app.querySelector(".verdict");
    v.className = "verdict " + (ok ? "ok" : "no");
    v.innerHTML = `<p class="big">${ok ? "Right" : "Not quite"}</p>
      ${ok ? "" : `<p>The answer is <b>${esc(q.a)}</b>.</p>`}
      <p class="ref">From the booklet: “${esc(q.ref)}”</p>
      <div class="row"><button class="btn primary" data-act="next">${run.i === run.list.length - 1 ? "See results" : "Next"}<kbd>Enter</kbd></button></div>`;
    v.querySelector('[data-act="next"]').onclick = next;
    v.querySelector('[data-act="next"]').focus({ preventScroll: true });
  }
  function next() { run.i++; saveRun(); ask(); }
  function examNext() {
    if (run.i < run.list.length - 1) { run.i++; saveRun(); return ask(); }
    const missing = run.list.filter((id) => !(id in run.ans)).length;
    const btn = app.querySelector('[data-act="next"]');
    if (missing && !btn.dataset.armed) {
      btn.dataset.armed = "1";
      btn.textContent = `${missing} unanswered: finish anyway?`;
      const first = run.list.findIndex((id) => !(id in run.ans));
      const d = app.querySelector(`.dot[data-go="${first}"]`); if (d) d.classList.add("flash");
      return;
    }
    run.done = true; saveRun(); results();
  }

  // ---------- results ----------
  function results() {
    stopClock();
    const M = MODES[run.mode], t = tally(), asked = run.list.length;
    let pass, why = "", vn = 0;
    if (M.exam) {
      vn = run.list.filter(isValues).length;
      const pct = t.r / asked;
      pass = t.vr === vn && pct >= 0.75;
      if (!pass) why = t.vr < vn ? `You need all ${vn} values questions right and got ${t.vr}.` : `You need 75% (${TEST.pass} of ${asked}) and got ${t.r}.`;
      if (run.timeout) why = "Time ran out. " + why;
      if (!run.logged) run.list.forEach((id) => { if (id in run.ans) record(id, run.ans[id] === BY[id].a); });
    } else if (M.pct) pass = t.r / asked >= M.pct;
    else pass = t.w === 0;
    if (!run.logged) {
      run.logged = true;
      const h = load("history", []);
      h.push({ mode: run.mode, name: M.name + (run.mode === "part" ? ` (Part ${run.part})` : ""), r: t.r, asked, pass, at: Date.now(), ...(M.exam ? { v: t.vr, vn } : {}) });
      save("history", h.slice(-40)); saveRun();
      if (pass) { fx("win"); try { AceFX.confetti(); } catch (e) { /* fine */ } } else fx("lose");
    }
    const wrong = run.list.filter((id) => run.ans[id] !== BY[id].a);
    app.innerHTML = `
      <div class="result ace-panel ${pass ? "pass" : "fail"}">
        <h2>${pass ? "Pass" : "Not this time"}</h2>
        <p class="big"><b>${t.r}</b> right of ${asked} (${Math.round((t.r / asked) * 100)}%)${M.exam ? ` · values <b>${t.vr}</b> of ${vn}` : ""}</p>
        ${why ? `<p class="muted">${esc(why)}</p>` : M.exam ? `<p class="muted">All the values questions right and over 75%: you'd pass the real thing.</p>` : ""}
        <div class="row">
          <button class="btn primary" data-act="again">${M.exam ? "Take another test" : "Go again"}</button>
          ${missList().length ? `<button class="btn" data-act="misses">Practise misses (${missList().length})</button>` : ""}
          <button class="btn" data-act="home">Back</button>
        </div>
      </div>
      ${wrong.length ? `<div class="misses"><h3>To go over</h3>${wrong.map((id) => { const q = BY[id]; return `<div class="miss ace-panel">
        <div class="where muted">Part ${q.p}${q.p === 4 ? ' · <span class="val">Values</span>' : ""}</div>
        <p><b>${esc(q.q)}</b></p>
        <p class="you">${id in run.ans ? `You said: ${esc(run.ans[id])}` : "Not answered"}</p>
        <p>Answer: <b>${esc(q.a)}</b></p>
        <p class="ref">From the booklet: “${esc(q.ref)}”</p></div>`; }).join("")}</div>` : ""}`;
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    a("again").onclick = () => newRun(run.mode, run.part);
    if (a("misses")) a("misses").onclick = () => newRun("misses");
    a("home").onclick = () => { run = null; saveRun(); home(); };
  }

  // ---------- study list ----------
  function study(part) {
    stopClock();
    let show = part || 0, hide = false;
    app.innerHTML = `
      <div class="studybar">
        <button class="btn" data-act="home">Back</button>
        <input type="search" placeholder="Search questions and answers" aria-label="Search">
        <select aria-label="Part"><option value="0">All parts</option>${Object.entries(PARTS).map(([n, t]) => `<option value="${n}">Part ${n}: ${esc(t)}</option>`).join("")}</select>
        <label class="small"><input type="checkbox" data-act="hide"> Hide answers</label>
      </div>
      <div class="studylist"></div>`;
    const list = app.querySelector(".studylist"), search = app.querySelector("input[type=search]"), sel = app.querySelector("select");
    sel.value = String(show);
    function draw() {
      const term = search.value.trim().toLowerCase();
      let html = "";
      for (const n of Object.keys(PARTS)) {
        if (show && +n !== show) continue;
        const qs = QS.filter((q) => q.p === +n && (!term || (q.q + " " + q.a).toLowerCase().includes(term)));
        if (!qs.length) continue;
        html += `<h3>Part ${n}: ${esc(PARTS[n])}</h3>` + qs.map((q) => {
          const r = rec[q.id];
          return `<details class="sq"${r && !r[2] ? " data-miss" : ""}${hide ? "" : " open"}><summary>${esc(q.q)}${r ? `<span class="rec ${r[2] ? "r" : "w"}">${r[0]}✓ ${r[1]}✗</span>` : ""}</summary>
            <p class="ans">${esc(q.a)}</p><p class="ref">“${esc(q.ref)}”</p></details>`;
        }).join("");
      }
      list.innerHTML = html || `<p class="muted">Nothing matches.</p>`;
    }
    search.oninput = draw;
    sel.onchange = () => { show = +sel.value; draw(); };
    app.querySelector('[data-act="hide"]').onchange = (e) => { hide = e.target.checked; draw(); };
    app.querySelector('[data-act="home"]').onclick = home;
    draw();
  }

  // ---------- keys ----------
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (!run || finished() || !cur || !app.querySelector(".choices")) return;
    if (/^[1-4]$/.test(e.key)) {
      const b = app.querySelectorAll(".choice")[+e.key - 1];
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    } else if (e.key === "Enter" && !(e.target && e.target.tagName === "BUTTON")) {
      const b = app.querySelector('[data-act="next"]');
      if (b) { e.preventDefault(); b.click(); }
    } else if (cur.exam && e.key === "ArrowLeft") { const b = app.querySelector('[data-act="back"]'); if (b && !b.disabled) b.click(); }
    else if (cur.exam && e.key === "ArrowRight") { const b = app.querySelector('[data-act="next"]'); if (b && run.i < run.list.length - 1) b.click(); }
  });

  if (!QS.length) { app.innerHTML = `<p class="muted">Couldn't load the questions. Refresh to try again.</p>`; return; }
  home();
})();
