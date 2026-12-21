// US Citizenship Test: the 128 questions of the 2025 civics test (questions.js), one player, no server.
// Modes: full (all 128, pass 77), interview (20 random, stops at 12 right / 9 wrong), senior (65/20: 10 starred,
// pass 6), misses (questions you got wrong before), study (the whole list). Answers are typed (checked loosely
// against the official answers, always overridable) or picked from four choices.
// localStorage: ace-civics.run (test in progress), .rec (right/wrong per question), .opts, .history.
(() => {
  "use strict";
  const QS = window.CIVICS || [];
  const BY = {}; QS.forEach((q) => { BY[q.n] = q; });
  const app = document.getElementById("app");
  const K = "ace-civics.";
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(K + k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(K + k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const fx = (s) => { try { window.AceFX && AceFX.sound(s); } catch (e) { /* no sound */ } };
  if (window.CIVICS_UPDATED) document.getElementById("updated").textContent = window.CIVICS_UPDATED;
  try { window.AceFX && AceFX.soundButton(); } catch (e) { /* fine */ }

  const MODES = {
    full: { name: "Full test", blurb: "All 128 questions. Pass with 77 right (60%).", count: 128, pass: 77 },
    interview: { name: "Interview", blurb: "20 random questions, like the real interview. Ends at 12 right or 9 wrong.", count: 20, pass: 12, failAt: 9 },
    senior: { name: "65/20", blurb: "10 of the 20 starred questions. Pass with 6.", count: 10, pass: 6, failAt: 5, starred: true },
    misses: { name: "Practise misses", blurb: "Only the questions you've got wrong before, until you get them right." },
  };

  const STATES = {
    "Alabama": "Montgomery", "Alaska": "Juneau", "Arizona": "Phoenix", "Arkansas": "Little Rock", "California": "Sacramento",
    "Colorado": "Denver", "Connecticut": "Hartford", "Delaware": "Dover", "Florida": "Tallahassee", "Georgia": "Atlanta",
    "Hawaii": "Honolulu", "Idaho": "Boise", "Illinois": "Springfield", "Indiana": "Indianapolis", "Iowa": "Des Moines",
    "Kansas": "Topeka", "Kentucky": "Frankfort", "Louisiana": "Baton Rouge", "Maine": "Augusta", "Maryland": "Annapolis",
    "Massachusetts": "Boston", "Michigan": "Lansing", "Minnesota": "Saint Paul", "Mississippi": "Jackson", "Missouri": "Jefferson City",
    "Montana": "Helena", "Nebraska": "Lincoln", "Nevada": "Carson City", "New Hampshire": "Concord", "New Jersey": "Trenton",
    "New Mexico": "Santa Fe", "New York": "Albany", "North Carolina": "Raleigh", "North Dakota": "Bismarck", "Ohio": "Columbus",
    "Oklahoma": "Oklahoma City", "Oregon": "Salem", "Pennsylvania": "Harrisburg", "Rhode Island": "Providence", "South Carolina": "Columbia",
    "South Dakota": "Pierre", "Tennessee": "Nashville", "Texas": "Austin", "Utah": "Salt Lake City", "Vermont": "Montpelier",
    "Virginia": "Richmond", "Washington": "Olympia", "West Virginia": "Charleston", "Wisconsin": "Madison", "Wyoming": "Cheyenne",
    "District of Columbia": "", "American Samoa": "Pago Pago", "Guam": "Hagåtña", "Northern Mariana Islands": "Saipan",
    "Puerto Rico": "San Juan", "U.S. Virgin Islands": "Charlotte Amalie",
  };
  const LOOKUP = {
    23: ["Find your senators", "https://www.senate.gov/senators/senators-contact.htm"],
    29: ["Find your representative", "https://www.house.gov/representatives/find-your-representative"],
    61: ["Find your governor", "https://www.usa.gov/state-governor"],
  };
  const NAMES = ["Joe Biden", "Kamala Harris", "Barack Obama", "Mike Pence", "Nancy Pelosi", "Kevin McCarthy", "Hakeem Jeffries",
    "Chuck Schumer", "John Thune", "Mitch McConnell", "Clarence Thomas", "Sonia Sotomayor", "Samuel Alito", "Marco Rubio"];

  // ---------- answer checking ----------
  const STOP = new Set("a an the of to in is it its and for by be that their they them from on at are was were with as or this these those says he she his her we our you your i my me so very do does did has have had will would can just about there".split(" "));
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
  const SYN = { britain: "british", england: "british", usa: "united states", america: "united states", us: "united states",
    first: "1st", second: "2nd", third: "3rd", fourth: "4th", tenth: "10th", fourteenth: "14th", fifteenth: "15th", sixteenth: "16th",
    nineteenth: "19th", twentysecond: "22nd", "twenty-second": "22nd", "twenty second": "22nd", ussr: "soviet union", dc: "d c",
    natives: "native", indians: "indian", slaves: "slave", amendments: "amendment", freed: "free", freedoms: "freedom", rights: "right",
    laws: "law", bills: "bill", colonies: "colony", states: "state", citizens: "citizen", representatives: "representative" };
  function norm(s) {
    s = String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ").replace(/u\.s\.a?\.?/g, "united states ").replace(/d\.c\./g, "dc ").replace(/['’]s\b/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
    // number words to digits: "twenty seven" -> 27, "four hundred thirty five" -> 435
    const out = []; let n = null;
    for (const w of s.split(" ")) {
      if (w in NUM) { const v = NUM[w]; n = v === 100 ? (n || 1) * 100 : (n || 0) + v; continue; }
      if (n != null) { out.push(String(n)); n = null; }
      if (w) out.push(w);
    }
    if (n != null) out.push(String(n));
    return out.map((w) => SYN[w] || w).join(" ").split(" ").filter(Boolean);
  }
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function same(a, b) {
    if (a === b) return true;
    if (/\d/.test(a) || /\d/.test(b)) return false;
    if (a.length >= 6 && b.length >= 6 && a.slice(0, 6) === b.slice(0, 6)) return true;
    const d = lev(a, b);
    return (a.length >= 4 && b.length >= 4 && d <= 1) || (a.length >= 8 && b.length >= 8 && d <= 2);
  }
  // Ways one official answer can be said: "(Thomas) Jefferson" -> "Thomas Jefferson", "Jefferson"; "Nine (9)" -> "9".
  function variants(a) {
    const out = new Set();
    const noBr = a.replace(/\[[^\]]*\]/g, "");
    out.add(noBr.replace(/[()]/g, ""));
    out.add(noBr.replace(/\([^)]*\)/g, ""));
    (noBr.match(/\(([^)]*)\)/g) || []).forEach((p) => { if (/\d/.test(p)) out.add(p.slice(1, -1)); });
    [...out].forEach((v) => { if (v.includes("/")) v.split("/").forEach((x) => out.add(x)); });
    return [...out].map((v) => norm(v).filter((w) => !STOP.has(w))).filter((k) => k.length);
  }
  function hits(keys, toks) {
    let got = 0;
    for (const k of keys) if (toks.some((t) => same(t, k))) got++;
    return got;
  }
  function matchOne(ans, toks) {
    for (const keys of variants(ans)) {
      const got = hits(keys, toks);
      if (keys.length <= 2 ? got === keys.length : keys.length === 3 ? got >= 2 : got >= 2 && got / keys.length >= 0.4) return true;
    }
    return false;
  }
  // Which official answers the typed text gives, and whether that is enough.
  function check(q, text) {
    const toks = norm(text).filter((w) => !STOP.has(w));
    if (q.vary === "capital") {
      const st = opts.state, cap = STATES[st];
      if (!st) return { self: true };
      if (st === "District of Columbia") return { ok: toks.some((t) => same(t, "not")) || /no capital|not a state/i.test(text), found: [] };
      return { ok: matchOne(cap, toks), found: [], expect: cap };
    }
    if (q.vary) return { self: true };
    if (!toks.length) return { ok: false, found: [] };
    const found = q.a.filter((a) => matchOne(a, toks));
    return { ok: found.length >= (q.need || 1), found };
  }

  // ---------- choices ----------
  const plain = (a) => a.replace(/\s*\[[^\]]*\]/g, "").replace(/[()]/g, "").replace(/\s+/g, " ").trim();
  function others(q) {
    const own = new Set(q.a.map((a) => norm(plain(a)).join(" ")));
    const ok = (a) => !own.has(norm(plain(a)).join(" "));
    let pool = QS.filter((x) => x.n !== q.n && x.sub === q.sub && !x.vary && !x.now).flatMap((x) => x.a).filter(ok);
    if (pool.length < 8) pool = pool.concat(QS.filter((x) => x.n !== q.n && x.sec === q.sec && !x.vary && !x.now).flatMap((x) => x.a).filter(ok));
    return [...new Set(pool.map(plain))];
  }
  function makeChoices(q) {
    if (q.vary === "capital") {
      const cap = STATES[opts.state];
      if (!cap) return null;
      const wrong = shuffle(Object.values(STATES).filter((c) => c && c !== cap)).slice(0, 3);
      return shuffle([{ t: cap, ok: true }, ...wrong.map((t) => ({ t, ok: false }))]);
    }
    if (q.vary) return null;
    if (q.now) {
      const right = plain(q.a[0]);
      return shuffle([{ t: right, ok: true }, ...shuffle(NAMES.filter((x) => x !== right)).slice(0, 3).map((t) => ({ t, ok: false }))]);
    }
    const need = q.need || 1;
    const pool = shuffle(others(q));
    const rights = () => shuffle(q.a.map(plain)).slice(0, need);
    const list = [{ t: rights().join(", "), ok: true }];
    for (let i = 0; i < 3 && pool.length; i++) {
      const r = rights(); r[Math.floor(Math.random() * need)] = pool.pop();
      list.push({ t: (need > 1 ? shuffle(r) : r).join(", "), ok: false });
    }
    return shuffle(list);
  }

  // ---------- state ----------
  const opts = Object.assign({ style: "type", order: "shuffle", speak: false, state: "" }, load("opts", {}));
  const rec = load("rec", {}); // n -> [right, wrong, lastRight]
  let run = load("run", null);   // { mode, list, i, marks: {n: 1|0}, answers: {n: text}, started }
  let cur = null;                // { q, checked, res, choices, picked }
  const saveOpts = () => save("opts", opts);
  const saveRun = () => save("run", run);

  function record(n, ok) {
    const r = rec[n] || [0, 0, 0];
    r[ok ? 0 : 1]++; r[2] = ok ? 1 : 0; rec[n] = r; save("rec", rec);
  }
  const missList = () => QS.filter((q) => rec[q.n] && rec[q.n][2] === 0).map((q) => q.n);

  function newRun(mode) {
    const M = MODES[mode];
    let list;
    if (mode === "misses") list = shuffle(missList());
    else if (M.starred) list = shuffle(QS.filter((q) => q.star).map((q) => q.n)).slice(0, M.count);
    else if (mode === "full" && opts.order === "order") list = QS.map((q) => q.n);
    else list = shuffle(QS.map((q) => q.n)).slice(0, M.count);
    run = { mode, list, i: 0, marks: {}, answers: {}, started: Date.now() };
    saveRun(); ask();
  }
  const tally = () => { let r = 0, w = 0; Object.values(run.marks).forEach((m) => { if (m) r++; else w++; }); return { r, w }; };
  function finished() {
    const M = MODES[run.mode], t = tally();
    if (run.i >= run.list.length) return true;
    if (M.failAt && (t.r >= M.pass || t.w >= M.failAt)) return true;
    return false;
  }

  // ---------- screens ----------
  function home() {
    cur = null;
    const misses = missList().length;
    const seen = Object.keys(rec).length;
    const hist = load("history", []).slice(-6).reverse();
    const resume = run && !finished() ? run : null;
    app.innerHTML = `
      ${resume ? `<div class="resume ace-panel"><div><b>${esc(MODES[resume.mode].name)} in progress</b><span class="muted">Question ${resume.i + 1} of ${resume.list.length} · ${tally().r} right, ${tally().w} wrong</span></div>
        <div class="row"><button class="btn primary" data-act="resume">Carry on</button><button class="btn" data-act="drop">Throw it away</button></div></div>` : ""}
      <div class="modes">
        ${Object.entries(MODES).map(([k, M]) => `<button class="mode${k === "full" ? " big" : ""}" data-mode="${k}" ${k === "misses" && !misses ? "disabled" : ""}>
          <b>${esc(M.name)}</b><span>${esc(k === "misses" ? (misses ? `${misses} question${misses === 1 ? "" : "s"} to get right. ${M.blurb}` : "Nothing yet: questions you miss land here.") : M.blurb)}</span></button>`).join("")}
        <button class="mode" data-act="study"><b>Study list</b><span>All 128 questions and their answers. Search, starred only, your record on each.</span></button>
      </div>
      <div class="settings ace-panel">
        <label>Answer by <span class="seg" data-opt="style"><button data-v="type">Typing</button><button data-v="choice">Choices</button></span></label>
        <label>Full test order <span class="seg" data-opt="order"><button data-v="shuffle">Shuffled</button><button data-v="order">In order</button></span></label>
        <label>Read questions out loud <span class="seg" data-opt="speak"><button data-v="false">Off</button><button data-v="true">On</button></span></label>
        <label>Your state <select id="state"><option value="">Pick one (for the capital question)</option>${Object.keys(STATES).map((s) => `<option${s === opts.state ? " selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
      </div>
      ${seen ? `<p class="muted small">You've answered ${seen} of the 128 at least once. ${QS.filter((q) => rec[q.n] && rec[q.n][2]).length} were right last time.</p>` : ""}
      ${hist.length ? `<div class="hist"><h3>Past tests</h3>${hist.map((h) => `<div class="${h.pass ? "pass" : "fail"}"><b>${h.pass ? "Pass" : "Fail"}</b> ${esc(MODES[h.mode] ? MODES[h.mode].name : h.mode)} · ${h.r} right of ${h.asked} <span class="muted">${new Date(h.at).toLocaleDateString()}</span></div>`).join("")}</div>` : ""}`;
    app.querySelectorAll(".seg").forEach((seg) => {
      const k = seg.dataset.opt;
      seg.querySelectorAll("button").forEach((b) => {
        b.classList.toggle("on", String(opts[k]) === b.dataset.v);
        b.onclick = () => { opts[k] = b.dataset.v === "true" ? true : b.dataset.v === "false" ? false : b.dataset.v; saveOpts(); home(); };
      });
    });
    app.querySelector("#state").onchange = (e) => { opts.state = e.target.value; saveOpts(); };
    app.querySelectorAll("[data-mode]").forEach((b) => { b.onclick = () => {
      if (resume && !confirmDrop()) return;
      newRun(b.dataset.mode);
    }; });
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    if (a("resume")) a("resume").onclick = ask;
    if (a("drop")) a("drop").onclick = () => { run = null; saveRun(); home(); };
    a("study").onclick = study;
  }
  // Starting a new test over an unfinished one: the button already says what happens, so just ask on the page.
  let dropArmed = false;
  function confirmDrop() {
    if (dropArmed) { dropArmed = false; return true; }
    dropArmed = true;
    const r = app.querySelector(".resume");
    if (r) { r.classList.add("warn"); r.querySelector(".muted").textContent = "Starting a new test throws this one away. Press it again to start anyway."; }
    return false;
  }

  function ask() {
    dropArmed = false;
    if (finished()) return results();
    const q = BY[run.list[run.i]];
    cur = { q, checked: false, res: null, choices: opts.style === "choice" ? makeChoices(q) : null };
    const M = MODES[run.mode], t = tally();
    const total = run.list.length;
    app.innerHTML = `
      <div class="qhead">
        <span>Question <b>${run.i + 1}</b> of ${total}</span>
        <span class="score"><i class="r">${t.r} right</i><i class="w">${t.w} wrong</i>${M.pass ? `<i class="muted">pass ${M.pass}</i>` : ""}</span>
      </div>
      <div class="bar"><i style="width:${(run.i / total) * 100}%"></i>${M.pass ? `<em style="left:${Math.min(100, (M.pass / total) * 100)}%" title="Pass mark"></em>` : ""}</div>
      <div class="card ace-panel">
        <div class="where muted">#${q.n} · ${esc(q.sec)} · ${esc(q.sub)}${q.star ? ' · <span class="star" title="65/20 question">★</span>' : ""}</div>
        <h2 class="q">${esc(q.q)} <button class="icon" data-act="say" title="Read it out loud" aria-label="Read it out loud">🔊</button></h2>
        ${q.need > 1 ? `<p class="need">Give ${q.need} answers.</p>` : ""}
        <div class="answer"></div>
        <div class="verdict" hidden></div>
      </div>
      <div class="row foot"><button class="btn" data-act="quit">Save and leave</button></div>`;
    drawAnswer();
    app.querySelector('[data-act="say"]').onclick = () => say(q.q);
    app.querySelector('[data-act="quit"]').onclick = home;
    if (opts.speak) say(q.q);
  }

  function drawAnswer() {
    const { q, choices } = cur;
    const box = app.querySelector(".answer");
    if (choices) {
      box.innerHTML = `<div class="choices">${choices.map((c, i) => `<button class="choice" data-i="${i}"><kbd>${i + 1}</kbd>${esc(c.t)}</button>`).join("")}</div>`;
      box.querySelectorAll(".choice").forEach((b) => { b.onclick = () => choose(+b.dataset.i); });
      return;
    }
    const rec2 = window.SpeechRecognition || window.webkitSpeechRecognition;
    box.innerHTML = `
      ${q.vary && q.vary !== "capital" ? `<p class="muted small">This one depends on where you live, so you mark it yourself.${LOOKUP[q.n] ? ` <a href="${LOOKUP[q.n][1]}" target="_blank" rel="noopener">${LOOKUP[q.n][0]}</a>` : ""}</p>` : ""}
      ${q.vary === "capital" && !opts.state ? `<p class="muted small">Pick your state on the start screen and this gets checked for you. For now, mark it yourself.</p>` : ""}
      <div class="type">
        <textarea id="ans" rows="${q.need > 1 ? 3 : 2}" placeholder="${q.need > 1 ? "Your answers, separated by commas" : "Your answer"}" autocomplete="off" spellcheck="true"></textarea>
        ${rec2 ? `<button class="icon mic" data-act="mic" title="Say your answer" aria-label="Say your answer">🎤</button>` : ""}
      </div>
      <div class="row"><button class="btn primary" data-act="check">Check</button><button class="btn" data-act="idk">I don't know</button></div>`;
    const ta = box.querySelector("#ans");
    ta.focus();
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } });
    box.querySelector('[data-act="check"]').onclick = submit;
    box.querySelector('[data-act="idk"]').onclick = () => { ta.value = ""; submit(true); };
    if (rec2) box.querySelector('[data-act="mic"]').onclick = (e) => listen(rec2, ta, e.currentTarget);
  }

  function submit(gaveUp) {
    if (cur.checked) return next();
    const text = gaveUp === true ? "" : app.querySelector("#ans").value.trim();
    if (!text && gaveUp !== true && !cur.q.vary) { app.querySelector("#ans").focus(); return; }
    const res = gaveUp === true ? { ok: false, found: [] } : check(cur.q, text);
    run.answers[cur.q.n] = text;
    showVerdict(res, text);
  }
  function choose(i) {
    if (cur.checked) return;
    const c = cur.choices[i];
    app.querySelectorAll(".choice").forEach((b, j) => {
      b.disabled = true;
      if (cur.choices[j].ok) b.classList.add("right");
      else if (j === i) b.classList.add("wrong");
    });
    run.answers[cur.q.n] = c.t;
    showVerdict({ ok: c.ok, found: c.ok ? cur.q.a.filter((a) => c.t.includes(plain(a))) : [], picked: true }, c.t);
  }

  function officialList(q, found) {
    if (q.vary === "capital" && STATES[opts.state]) return `<ul class="official"><li class="hit">${esc(STATES[opts.state])} <span class="muted">(${esc(opts.state)})</span></li></ul><p class="muted small">${esc(q.note)}</p>`;
    if (q.vary) return `<p><b>Answers will vary.</b></p><p class="muted small">${esc(q.note)}</p>`;
    return `<ul class="official">${q.a.map((a) => `<li class="${found.includes(a) ? "hit" : ""}">${esc(a)}</li>`).join("")}</ul>`
      + (q.now ? `<p class="muted small">Name of whoever is in office on the day of your interview (checked ${esc(window.CIVICS_UPDATED || "")}).</p>` : "")
      + (q.note ? `<p class="muted small">${esc(q.note)}</p>` : "");
  }

  function showVerdict(res, text) {
    cur.checked = true; cur.res = res;
    const q = cur.q, v = app.querySelector(".verdict");
    v.hidden = false;
    const ta = app.querySelector("#ans"); if (ta) ta.readOnly = true;
    app.querySelectorAll('[data-act="check"],[data-act="idk"],[data-act="mic"]').forEach((b) => b.remove());
    if (res.self) {
      v.className = "verdict self";
      v.innerHTML = `<p><b>Mark yourself.</b> ${text ? "Was that right?" : "Could you answer it?"}</p>${officialList(q, [])}
        <div class="row"><button class="btn good" data-mark="1">I was right <kbd>R</kbd></button><button class="btn bad" data-mark="0">I was wrong <kbd>W</kbd></button></div>`;
      v.querySelectorAll("[data-mark]").forEach((b) => { b.onclick = () => { mark(b.dataset.mark === "1"); next(); }; });
      v.querySelector("[data-mark]").focus();
      return;
    }
    mark(res.ok);
    const need = q.need || 1;
    const why = res.ok ? "" : res.found && res.found.length && need > 1 ? `You got ${res.found.length} of the ${need} it asks for.` : "";
    v.className = "verdict " + (res.ok ? "ok" : "no");
    v.innerHTML = `<p class="big">${res.ok ? "Right" : text ? "Not quite" : "The answer"}</p>${why ? `<p>${why}</p>` : ""}
      <p class="muted small">${q.a.length > 1 ? (need > 1 ? `Any ${need} of these count:` : "Any of these count:") : "The answer:"}</p>
      ${officialList(q, res.found || [])}
      <div class="row">
        <button class="btn primary" data-act="next">Next <kbd>Enter</kbd></button>
        ${res.picked ? "" : res.ok ? `<button class="btn" data-act="flip">Actually, I was wrong <kbd>W</kbd></button>` : text ? `<button class="btn" data-act="flip">I said that, count it <kbd>R</kbd></button>` : ""}
      </div>`;
    v.querySelector('[data-act="next"]').onclick = next;
    v.querySelector('[data-act="next"]').focus();
    const flip = v.querySelector('[data-act="flip"]');
    if (flip) flip.onclick = () => { unmark(); mark(!res.ok); next(); };
  }

  let lastMark = null;
  function mark(ok) {
    run.marks[cur.q.n] = ok ? 1 : 0;
    lastMark = { n: cur.q.n, ok };
    record(cur.q.n, ok);
    fx(ok ? "ding" : "buzz");
    if (run.mode === "misses" && !ok) run.list.push(cur.q.n); // misses come back round until right
    saveRun();
    const t = tally(), s = app.querySelector(".score");
    if (s) { s.querySelector(".r").textContent = `${t.r} right`; s.querySelector(".w").textContent = `${t.w} wrong`; }
  }
  function unmark() { // undo the last mark before flipping it (keeps the per-question record honest)
    if (!lastMark) return;
    const r = rec[lastMark.n];
    if (r) { r[lastMark.ok ? 0 : 1] = Math.max(0, r[lastMark.ok ? 0 : 1] - 1); save("rec", rec); }
    if (run.mode === "misses" && !lastMark.ok) { const k = run.list.lastIndexOf(lastMark.n); if (k > run.i) run.list.splice(k, 1); }
    delete run.marks[lastMark.n];
  }
  function next() {
    if (!cur || !cur.checked || cur.res.self && run.marks[cur.q.n] == null) return;
    run.i++; saveRun(); ask();
  }

  function results() {
    const M = MODES[run.mode], t = tally();
    const asked = Object.keys(run.marks).length;
    const pass = M.pass ? t.r >= M.pass : t.w === 0;
    const wrong = Object.entries(run.marks).filter(([, m]) => !m).map(([n]) => BY[n]);
    if (!run.done) {
      run.done = true; saveRun();
      if (M.pass) { const h = load("history", []); h.push({ mode: run.mode, r: t.r, asked, pass, at: Date.now() }); save("history", h.slice(-30)); }
      if (pass) { fx("win"); try { AceFX.confetti(); } catch (e) { /* fine */ } } else fx("lose");
    }
    app.innerHTML = `
      <div class="result ace-panel ${pass ? "pass" : "fail"}">
        <span class="ace-eyebrow">${esc(M.name)}</span>
        <h2>${run.mode === "misses" ? "All caught up" : pass ? "You passed" : "Not this time"}</h2>
        <p class="big">${t.r} right${M.pass ? ` of ${asked}` : ""}${M.pass ? ` · pass mark ${M.pass}` : ""}</p>
        ${M.failAt && asked < run.list.length ? `<p class="muted">The officer stops as soon as you have ${M.pass} right or ${M.failAt} wrong, so it ended after ${asked}.</p>` : ""}
        ${run.mode === "full" ? `<p class="muted">${Math.round((t.r / Math.max(1, asked)) * 100)}% right. The real test needs 60%.</p>` : ""}
        <div class="row"><button class="btn primary" data-act="again">Again</button>${wrong.length ? `<button class="btn" data-act="misses">Practise the ${wrong.length} I missed</button>` : ""}<button class="btn" data-act="home">Start screen</button></div>
      </div>
      ${wrong.length ? `<div class="misses"><h3>What you missed</h3>${wrong.map((q) => `<div class="miss ace-panel"><b>#${q.n} ${esc(q.q)}</b>
        ${run.answers[q.n] ? `<p class="you">You said: ${esc(run.answers[q.n])}</p>` : ""}${officialList(q, [])}</div>`).join("")}</div>` : ""}`;
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    a("again").onclick = () => newRun(run.mode);
    a("home").onclick = () => { run = null; saveRun(); home(); };
    if (a("misses")) a("misses").onclick = () => {
      run = { mode: "misses", list: shuffle(wrong.map((q) => q.n)), i: 0, marks: {}, answers: {}, started: Date.now() };
      saveRun(); ask();
    };
  }

  function study() {
    cur = null;
    app.innerHTML = `
      <div class="studybar">
        <input id="find" type="search" placeholder="Search questions and answers" autocomplete="off">
        <label><input type="checkbox" id="onlystar"> ★ only</label>
        <label><input type="checkbox" id="onlymiss"> My misses</label>
        <label><input type="checkbox" id="hide"> Hide answers</label>
        <button class="btn" data-act="home">Back</button>
      </div>
      <div id="list" class="studylist"></div>`;
    const list = app.querySelector("#list");
    const draw = () => {
      const f = norm(app.querySelector("#find").value).join(" ");
      const star = app.querySelector("#onlystar").checked, miss = app.querySelector("#onlymiss").checked;
      list.classList.toggle("hide", app.querySelector("#hide").checked);
      let sub = "";
      list.innerHTML = QS.filter((q) => (!star || q.star) && (!miss || (rec[q.n] && rec[q.n][2] === 0))
        && (!f || norm(q.q + " " + q.a.join(" ")).join(" ").includes(f))).map((q) => {
        const r = rec[q.n];
        const head = q.sub !== sub ? `<h3>${esc(q.sec)} · ${esc(q.sub)}</h3>` : "";
        sub = q.sub;
        return `${head}<details class="sq"${r && r[2] === 0 ? ' data-miss="1"' : ""}><summary><span class="n">${q.n}</span> ${esc(q.q)}${q.star ? ' <span class="star">★</span>' : ""}
          ${r ? `<span class="rec"><i class="r">${r[0]}</i>/<i class="w">${r[1]}</i></span>` : ""}</summary>${officialList(q, [])}</details>`;
      }).join("") || `<p class="muted">Nothing matches.</p>`;
      if (!app.querySelector("#hide").checked) list.querySelectorAll("details").forEach((d) => { d.open = true; });
    };
    app.querySelectorAll("#find,#onlystar,#onlymiss,#hide").forEach((el) => el.addEventListener("input", draw));
    app.querySelector('[data-act="home"]').onclick = home;
    draw();
  }

  // ---------- voice ----------
  function say(text) {
    try {
      if (!window.speechSynthesis) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US"; u.rate = 0.95;
      const v = speechSynthesis.getVoices().find((x) => x.lang === "en-US");
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { /* no speech */ }
  }
  function listen(Rec, ta, btn) {
    try {
      const r = new Rec();
      r.lang = "en-US"; r.interimResults = true;
      btn.classList.add("on");
      r.onresult = (e) => { ta.value = Array.from(e.results).map((x) => x[0].transcript).join(" "); };
      r.onend = () => btn.classList.remove("on");
      r.onerror = () => btn.classList.remove("on");
      r.start();
    } catch (e) { btn.classList.remove("on"); }
  }

  document.addEventListener("keydown", (e) => {
    if (!cur || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return; // the box handles its own Enter
    if (cur.choices && !cur.checked && /^[1-4]$/.test(e.key) && cur.choices[+e.key - 1]) { choose(+e.key - 1); return; }
    if (!cur.checked) return;
    const k = e.key.toLowerCase();
    if (cur.res.self && (k === "r" || k === "w")) { mark(k === "r"); next(); return; }
    if (!cur.res.self && !cur.res.picked && ((k === "w" && cur.res.ok) || (k === "r" && !cur.res.ok && run.answers[cur.q.n]))) {
      unmark(); mark(!cur.res.ok); next(); return;
    }
    if (e.key === "Enter" && e.target.tagName !== "BUTTON") { e.preventDefault(); next(); }
  });

  window.AceCivics = { check: (n, text) => check(BY[n], text), variants, norm }; // for tests
  if (run && run.done) run = null;
  home();
})();
