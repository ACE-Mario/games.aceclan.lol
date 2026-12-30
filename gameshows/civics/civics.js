// US Citizenship Test: the 128 questions of the 2025 civics test (questions.js), one player, no server.
// Modes: full (all 128, pass 77), interview (20 random, stops at 12 right / 9 wrong), senior (65/20: 10 starred,
// pass 6), smart (15 picked from your record), topic (one part of the list), misses (questions you got wrong before),
// study (the whole list), plus the English reading and writing tests (english.js). Answers are typed (checked loosely
// against the official answers, always overridable), picked from four choices, or flashcards you mark yourself.
// The start screen also shows your interview pass chance (a simulation from your record) and how well you know each topic.
// localStorage: ace-civics.run (test in progress), .rec (per question: [right, wrong, right last time, last seen ms]),
// .opts (settings + "mine": your own answers for the where-you-live questions), .history.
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
    smart: { name: "Smart practice", blurb: "15 questions picked for you: ones you missed, ones you haven't tried and ones you haven't seen for a while.", count: 15 },
    misses: { name: "Practise misses", blurb: "Only the questions you've got wrong before, until you get them right." },
    topic: { name: "Topic practice", hidden: true }, // started from a topic on the start screen
  };
  // The English part of the interview (english.js): read one of up to three sentences out loud, write one of up to three.
  const EN = {
    reading: { name: "Reading test", blurb: "Read a sentence out loud. Up to 3 sentences, pass with 1 right." },
    writing: { name: "Writing test", blurb: "Hear a sentence and type it. Up to 3 sentences, pass with 1 right." },
  };
  const modeName = (m, topic) => m === "topic" && topic ? SHORT[topic] || topic : (MODES[m] || EN[m] || { name: m }).name;
  // Shorter names for the parts of the official list.
  const SHORT = {
    "Principles of American Government": "Principles of government", "System of Government": "System of government",
    "Rights and Responsibilities": "Rights and responsibilities", "Colonial Period and Independence": "Colonial times and independence",
    "1800s": "The 1800s", "Recent American History and Other Important Historical Information": "Recent history",
    "Symbols": "Symbols", "Holidays": "Holidays",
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
    30: ["See who is Speaker", "https://www.house.gov/leadership"],
  };
  // Wrong choices for the "who is it now" questions: people who held (or sit next to) the same job, so the four
  // choices are a real test instead of one famous name and three random ones.
  const DISTRACT = {
    30: ["Nancy Pelosi", "Kevin McCarthy", "Paul Ryan", "John Boehner", "Steve Scalise"],
    38: ["Joe Biden", "Barack Obama", "George W. Bush", "Bill Clinton"],
    39: ["Kamala Harris", "Mike Pence", "Joe Biden", "Al Gore"],
    57: ["Clarence Thomas", "Samuel Alito", "Sonia Sotomayor", "Elena Kagan", "Brett Kavanaugh"],
  };

  // ---------- answer checking ----------
  const STOP = new Set("a an the of to in is it its and for by be that their they them from on at are was were with as or this these those says he she his her we our you your i my me so very do does did has have had will would can just about there branch".split(" ")); // "branch": "executive" is as good as "executive branch"
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
  const SYN = { britain: "british", england: "british", usa: "united states", america: "united states", us: "united states",
    first: "1st", second: "2nd", third: "3rd", fourth: "4th", tenth: "10th", fourteenth: "14th", fifteenth: "15th", sixteenth: "16th",
    nineteenth: "19th", twentysecond: "22nd", "twenty-second": "22nd", "twenty second": "22nd", ussr: "soviet union", dc: "d c",
    fdr: "franklin roosevelt", soviets: "soviet union", soviet: "soviet", natives: "native", indians: "indian", slaves: "slave", amendments: "amendment", freed: "free", freedoms: "freedom", rights: "right",
    laws: "law", bills: "bill", colonies: "colony", states: "state", citizens: "citizen", representatives: "representative" };
  // Ordinal words after a tens word: "twenty-second" -> 22nd (otherwise it reads as "20 2nd").
  const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9 };
  const suffix = (n) => (n % 100 >= 11 && n % 100 <= 13) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
  // Words that turn one answer into a different one: "vice president" is not "the President",
  // "Teddy Roosevelt" is not Franklin. If the typed text has one of these and the official answer doesn't, no match.
  const CONFLICT = ["vice", "teddy", "theodore", "former"];
  // Other ways people say an official answer (question number -> [official answer, other wording...]).
  // The officer accepts these; the matcher can't work them out from the official text alone.
  const ALT = {
    57: [["John (G.) Roberts (Jr.)", "Roberts", "Chief Justice Roberts"]],
    105: [["(Franklin) Roosevelt", "FDR", "Franklin Delano Roosevelt"]],
    125: [["A holiday to celebrate U.S. independence (from Britain)", "4th of July", "Fourth of July"]],
    126: [["Independence Day", "4th of July", "Fourth of July"]],
    108: [["Soviet Union", "the Soviets"]],
  };
  function norm(s) {
    s = String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ").replace(/u\.s\.a?\.?/g, "united states ").replace(/d\.c\./g, "dc ").replace(/['’]s\b/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
    // number words to digits: "twenty seven" -> 27, "four hundred thirty five" -> 435
    const out = []; let n = null;
    for (const w of s.split(" ")) {
      if (n != null && n >= 20 && n % 10 === 0 && w in ORD) { const v = n + ORD[w]; out.push(v + suffix(v)); n = null; continue; }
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
    const ansToks = norm(ans);
    if (CONFLICT.some((c) => toks.includes(c) && !ansToks.includes(c))) return false;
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
    if (ownAnswer(q)) { // your senators / representative / governor, or a "now" answer past its date
      const mine = mineList(q);
      if (!mine.length) return { self: true };
      if (!toks.length) return { ok: false, found: [] };
      const found = mine.filter((m) => matchOne(m, toks) || (surname(m) && matchOne(surname(m), toks)));
      return { ok: found.length > 0, found, mine: true };
    }
    if (q.vary) return { self: true };
    if (!toks.length) return { ok: false, found: [] };
    const alt = ALT[q.n] || [];
    const found = q.a.filter((a) => matchOne(a, toks) || alt.some((x) => x[0] === a && x.slice(1).some((w) => matchOne(w, toks))));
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
    if (q.vary || stale(q)) return null; // nothing to choose from: these get typed (and checked against your saved answer)
    if (q.now) {
      const right = plain(q.a[0]);
      return shuffle([{ t: right, ok: true }, ...shuffle((DISTRACT[q.n] || []).filter((x) => x !== right)).slice(0, 3).map((t) => ({ t, ok: false }))]);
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
  const opts = Object.assign({ style: "type", order: "shuffle", speak: false, listen: false, state: "", mine: {} }, load("opts", {}));
  const rec = load("rec", {}); // n -> [right, wrong, lastRight]
  let run = load("run", null);   // { mode, list, i, marks: {n: 1|0}, answers: {n: text}, started }
  let cur = null;                // { q, checked, res, choices, picked }
  const saveOpts = () => save("opts", opts);
  const saveRun = () => save("run", run);

  // ---------- answers that depend on you or on the date ----------
  // Today as YYYY-MM-DD on this device, compared with a question's `until` (the day its "now" answer goes out of date).
  const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const stale = (q) => !!(q.until && localDay() >= q.until);
  const fmtDay = (ymd) => new Date(ymd + "T12:00:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
  // Questions you save your own answer for on the start screen. 30 (Speaker) only shows once the saved name is out of date.
  const MINE = { 23: ["Your U.S. senators", "Either one counts. Separate the two names with a comma."], 29: ["Your U.S. representative", ""],
    61: ["Your governor", ""], 30: ["Speaker of the House now", "Changed when the new Congress met in January 2027."] };
  const mineList = (q) => String((opts.mine || {})[q.n] || "").split(/,|;|\band\b/).map((x) => x.trim()).filter(Boolean);
  const surname = (name) => { const w = name.split(/\s+/); return w.length > 1 && w[w.length - 1].length >= 3 ? w[w.length - 1] : ""; };
  const ownAnswer = (q) => (q.vary && q.vary !== "capital") || stale(q);
  // True when there's nothing to check against, so the player marks the answer themselves.
  const selfMarked = (q) => (ownAnswer(q) && !mineList(q).length) || (q.vary === "capital" && !STATES[opts.state] && opts.state !== "District of Columbia");

  function record(n, ok) {
    const r = rec[n] || [0, 0, 0];
    r[ok ? 0 : 1]++; r[2] = ok ? 1 : 0; r[3] = Date.now(); rec[n] = r; save("rec", rec);
  }
  const missList = () => QS.filter((q) => rec[q.n] && rec[q.n][2] === 0).map((q) => q.n);

  // Smart practice: missed last time first, then never tried, then shaky ones and ones not seen for a week or more.
  // A little randomness so two runs in a row aren't the same.
  function smartList(count) {
    const now = Date.now(), week = 7 * 864e5;
    return QS.map((q) => {
      const r = rec[q.n];
      let score;
      if (!r) score = 2;
      else if (r[2] === 0) score = 3;
      else score = r[1] / (r[0] + r[1]) + Math.min(2, (now - (r[3] || 0)) / week);
      return { n: q.n, s: score + Math.random() * 0.5 };
    }).sort((a, b) => b.s - a.s).slice(0, count).map((x) => x.n);
  }
  function newRun(mode, topic) {
    const M = MODES[mode];
    let list;
    if (mode === "misses") list = shuffle(missList());
    else if (mode === "smart") list = shuffle(smartList(M.count));
    else if (mode === "topic") list = shuffle(QS.filter((q) => q.sub === topic).map((q) => q.n));
    else if (M.starred) list = shuffle(QS.filter((q) => q.star).map((q) => q.n)).slice(0, M.count);
    else if (mode === "full" && opts.order === "order") list = QS.map((q) => q.n);
    else list = shuffle(QS.map((q) => q.n)).slice(0, M.count);
    run = { mode, topic: topic || null, list, i: 0, marks: {}, answers: {}, started: Date.now() };
    saveRun(); ask();
  }

  // ---------- how ready you are ----------
  // Chance you'd get one question right in the interview, from your record. Wrong last time counts low, right last
  // time counts high, never tried is a coin flip.
  function knowChance(n) {
    const r = rec[n];
    if (!r) return 0.5;
    const p = (r[0] + 1) / (r[0] + r[1] + 2);
    return r[2] ? Math.max(p, 0.8) : Math.min(p, 0.35);
  }
  // Runs 3000 pretend interviews (20 random questions, stop at 12 right or 9 wrong, like the officer) with those
  // chances and returns how many you'd pass, in percent.
  function passChance() {
    const ps = QS.map((q) => knowChance(q.n)), idx = ps.map((_, i) => i), N = 3000;
    let wins = 0;
    for (let k = 0; k < N; k++) {
      let r = 0, w = 0;
      for (let i = 0; i < 20 && r < 12 && w < 9; i++) {
        const j = i + Math.floor(Math.random() * (idx.length - i)); [idx[i], idx[j]] = [idx[j], idx[i]];
        if (Math.random() < ps[idx[i]]) r++; else w++;
      }
      if (r >= 12) wins++;
    }
    return Math.round((wins / N) * 100);
  }
  // The start screen panel: pass chance, what it's based on, and every topic with how much of it you know.
  function readyPanel() {
    const seen = QS.filter((q) => rec[q.n]).length;
    const known = QS.filter((q) => rec[q.n] && rec[q.n][2]).length;
    const subs = [];
    QS.forEach((q) => { if (!subs.includes(q.sub)) subs.push(q.sub); });
    let chance = "";
    if (seen >= 10) {
      const c = passChance();
      chance = `<div class="chance ${c >= 80 ? "good" : c >= 50 ? "mid" : "low"}"><b>${c}%</b><span>chance you'd pass the interview today</span></div>
        <div class="meter"><i style="width:${c}%"></i></div>
        <p class="muted small">From your answers: ${known} right last time, ${seen - known} wrong last time, ${128 - seen} not tried yet (counted as a coin flip). Over 80% is a good place to be.</p>`;
    } else chance = `<p class="muted small">Answer ${10 - seen} more question${10 - seen === 1 ? "" : "s"} and this shows your chance of passing the interview today.</p>`;
    return `<div class="ready ace-panel"><h3>How ready you are</h3>${chance}
      <div class="topics">${subs.map((sub) => {
        const qs = QS.filter((q) => q.sub === sub), k = qs.filter((q) => rec[q.n] && rec[q.n][2]).length;
        return `<button class="topic" data-topic="${esc(sub)}" title="Practise all ${qs.length} questions in this topic"><span>${esc(SHORT[sub] || sub)}</span>
          <em class="tbar"><i style="width:${(k / qs.length) * 100}%"></i></em><small>${k}/${qs.length}</small></button>`;
      }).join("")}</div><p class="muted small">Tap a topic to practise just those questions.</p></div>`;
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
    const hist = load("history", []).slice(-6).reverse();
    const resume = run && !finished() ? run : null;
    app.innerHTML = `
      ${resume ? `<div class="resume ace-panel"><div><b>${esc(modeName(resume.mode, resume.topic))} in progress</b><span class="muted">Question ${resume.i + 1} of ${resume.list.length} · ${tally().r} right, ${tally().w} wrong</span></div>
        <div class="row"><button class="btn primary" data-act="resume">Carry on</button><button class="btn" data-act="drop">Throw it away</button></div></div>` : ""}
      <div class="modes">
        ${Object.entries(MODES).filter(([, M]) => !M.hidden).map(([k, M]) => `<button class="mode${k === "full" ? " big" : ""}" data-mode="${k}" ${k === "misses" && !misses ? "disabled" : ""}>
          <b>${esc(M.name)}</b><span>${esc(k === "misses" ? (misses ? `${misses} question${misses === 1 ? "" : "s"} to get right. ${M.blurb}` : "Nothing yet: questions you miss land here.") : M.blurb)}</span></button>`).join("")}
        <button class="mode" data-act="study"><b>Study list</b><span>All 128 questions and their answers. Search, starred only, your record on each.</span></button>
      </div>
      ${readyPanel()}
      <div class="english ace-panel">
        <h3>English test</h3>
        <p class="muted small">The interview also checks your English: you read one sentence out loud and write one down. You get up to three tries at each.</p>
        <div class="modes">${Object.entries(EN).map(([k, M]) => `<button class="mode" data-en="${k}"><b>${esc(M.name)}</b><span>${esc(M.blurb)}</span></button>`).join("")}</div>
        <details class="words"><summary>Words on the English test</summary>${wordLists()}</details>
      </div>
      <div class="settings ace-panel">
        <label>Answer by <span class="seg" data-opt="style"><button data-v="type">Typing</button><button data-v="choice">Choices</button><button data-v="flash">Flashcards</button></span></label>
        <label>Full test order <span class="seg" data-opt="order"><button data-v="shuffle">Shuffled</button><button data-v="order">In order</button></span></label>
        <label>Read questions out loud <span class="seg" data-opt="speak"><button data-v="false">Off</button><button data-v="true">On</button></span></label>
        <label><span>Listen only <small class="muted">(like the real interview: the question is spoken and shows after you answer)</small></span> <span class="seg" data-opt="listen"><button data-v="false">Off</button><button data-v="true">On</button></span></label>
      </div>
      <details class="mine ace-panel"${QS.some((q) => ownAnswer(q) && MINE[q.n] && !mineList(q).length) && Object.keys(rec).length ? " open" : ""}>
        <summary><b>Your answers</b> <span class="muted small">for the questions that depend on where you live</span></summary>
        <label>Your state <select id="state"><option value="">Pick one (checks the capital question)</option>${Object.keys(STATES).map((s) => `<option${s === opts.state ? " selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        ${Object.entries(MINE).filter(([n]) => ownAnswer(BY[n])).map(([n, [label, hint]]) => `<label><span>${esc(label)}${hint ? ` <small class="muted">${esc(hint)}</small>` : ""}</span>
          <span class="mrow"><input data-mine="${n}" value="${esc((opts.mine || {})[n] || "")}" placeholder="Name${n === "23" ? "s" : ""}" autocomplete="off">${LOOKUP[n] ? `<a href="${LOOKUP[n][1]}" target="_blank" rel="noopener">${esc(LOOKUP[n][0])}</a>` : ""}</span></label>`).join("")}
        <p class="muted small">Saved on this device only. Fill these in and those questions get checked for you; leave them blank to mark them yourself.</p>
      </details>
      ${hist.length ? `<div class="hist"><h3>Past tests</h3>${hist.map((h) => `<div class="${h.pass ? "pass" : "fail"}"><b>${h.pass ? "Pass" : "Fail"}</b> ${esc(modeName(h.mode))} · ${h.r} right of ${h.asked} <span class="muted">${new Date(h.at).toLocaleDateString()}</span></div>`).join("")}</div>` : ""}`;
    app.querySelectorAll(".seg").forEach((seg) => {
      const k = seg.dataset.opt;
      seg.querySelectorAll("button").forEach((b) => {
        b.classList.toggle("on", String(opts[k]) === b.dataset.v);
        b.onclick = () => { opts[k] = b.dataset.v === "true" ? true : b.dataset.v === "false" ? false : b.dataset.v; saveOpts(); home(); };
      });
    });
    app.querySelector("#state").onchange = (e) => { opts.state = e.target.value; saveOpts(); };
    app.querySelectorAll("[data-mine]").forEach((inp) => { inp.onchange = () => { opts.mine = Object.assign({}, opts.mine, { [inp.dataset.mine]: inp.value.trim() }); saveOpts(); }; });
    app.querySelectorAll("[data-topic]").forEach((b) => { b.onclick = () => { if (resume && !confirmDrop()) return; newRun("topic", b.dataset.topic); }; });
    app.querySelectorAll("[data-en]").forEach((b) => { b.onclick = () => enStart(b.dataset.en); });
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
        <h2 class="q${opts.listen ? " veil" : ""}"><span class="qt">${esc(q.q)}</span> <button class="icon" data-act="say" title="Read it out loud" aria-label="Read it out loud">🔊</button></h2>
        ${opts.listen ? `<p class="muted small listen-hint">Listen and answer. The question shows after you answer. 🔊 plays it again.</p>` : ""}
        ${q.need > 1 ? `<p class="need">Give ${q.need} answers.</p>` : ""}
        <div class="answer"></div>
        <div class="verdict" hidden></div>
      </div>
      <div class="row foot"><button class="btn" data-act="quit">Save and leave</button></div>`;
    drawAnswer();
    app.querySelector('[data-act="say"]').onclick = () => say(q.q);
    app.querySelector('[data-act="quit"]').onclick = home;
    if (opts.speak || opts.listen) say(q.q);
  }

  function drawAnswer() {
    const { q, choices } = cur;
    const box = app.querySelector(".answer");
    if (opts.style === "flash") { // flashcards: think of the answer, flip, say if you knew it
      box.innerHTML = `<div class="row"><button class="btn primary" data-act="reveal">Show the answer <kbd>Space</kbd></button></div>`;
      const b = box.querySelector('[data-act="reveal"]');
      b.focus();
      b.onclick = () => { run.answers[q.n] = ""; showVerdict({ self: true, flash: true }, ""); };
      return;
    }
    if (choices) {
      box.innerHTML = `<div class="choices">${choices.map((c, i) => `<button class="choice" data-i="${i}"><kbd>${i + 1}</kbd>${esc(c.t)}</button>`).join("")}</div>`;
      box.querySelectorAll(".choice").forEach((b) => { b.onclick = () => choose(+b.dataset.i); });
      return;
    }
    const rec2 = window.SpeechRecognition || window.webkitSpeechRecognition;
    box.innerHTML = `
      ${ownAnswer(q) ? `<p class="muted small">${mineList(q).length ? "Checked against the answer you saved under Your answers on the start screen."
        : `${q.now ? "This answer has changed since the list here was checked" : "This one depends on where you live"}, so you mark it yourself. Save your answer under Your answers on the start screen to have it checked.`}${LOOKUP[q.n] ? ` <a href="${LOOKUP[q.n][1]}" target="_blank" rel="noopener">${LOOKUP[q.n][0]}</a>` : ""}</p>` : ""}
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
    if (!text && gaveUp !== true && !selfMarked(cur.q)) { app.querySelector("#ans").focus(); return; }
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
    if (ownAnswer(q)) {
      const mine = mineList(q);
      const was = stale(q) ? `<p class="muted small">Until ${esc(fmtDay(q.until))} the answer was ${q.a.map(esc).join(" / ")}. ${esc(q.untilNote || "")}</p>` : "";
      const note = q.note ? `<p class="muted small">${esc(q.note)}</p>` : "";
      const look = LOOKUP[q.n] ? ` <a href="${LOOKUP[q.n][1]}" target="_blank" rel="noopener">${LOOKUP[q.n][0]}</a>` : "";
      if (mine.length) return `<ul class="official">${mine.map((m) => `<li class="${found.includes(m) ? "hit" : ""}">${esc(m)} <span class="muted">(your saved answer)</span></li>`).join("")}</ul>${was}${note}`;
      return `<p><b>${stale(q) ? "Check the new name." : "Answers will vary."}</b>${look}</p>${was}${note}`;
    }
    if (q.vary) return `<p><b>Answers will vary.</b></p><p class="muted small">${esc(q.note)}</p>`;
    return `<ul class="official">${q.a.map((a) => `<li class="${found.includes(a) ? "hit" : ""}">${esc(a)}</li>`).join("")}</ul>`
      + (q.now ? `<p class="muted small">Name of whoever is in office on the day of your interview (checked ${esc(window.CIVICS_UPDATED || "")}).</p>` : "")
      + (q.until ? `<p class="muted small">Heads up: ${esc(q.untilNote || "this changes soon")}</p>` : "")
      + (q.note ? `<p class="muted small">${esc(q.note)}</p>` : "");
  }

  function showVerdict(res, text) {
    cur.checked = true; cur.res = res;
    const q = cur.q, v = app.querySelector(".verdict");
    v.hidden = false;
    const ta = app.querySelector("#ans"); if (ta) ta.readOnly = true;
    app.querySelectorAll('[data-act="check"],[data-act="idk"],[data-act="mic"],[data-act="reveal"],.listen-hint').forEach((b) => b.remove());
    const qh = app.querySelector(".q"); if (qh) qh.classList.remove("veil"); // listen only: now show the question
    if (res.self) {
      v.className = "verdict self";
      v.innerHTML = `<p><b>${res.flash ? "Did you know it?" : "Mark yourself."}</b> ${res.flash ? "" : text ? "Was that right?" : "Could you answer it?"}</p>${officialList(q, [])}
        <div class="row"><button class="btn good" data-mark="1">${res.flash ? "I knew it" : "I was right"} <kbd>R</kbd></button><button class="btn bad" data-mark="0">${res.flash ? "I didn't" : "I was wrong"} <kbd>W</kbd></button></div>`;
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
      <div class="result ace-panel ${!M.pass && run.mode !== "misses" && !pass ? "" : pass ? "pass" : "fail"}">
        <span class="ace-eyebrow">${esc(modeName(run.mode, run.topic))}</span>
        <h2>${run.mode === "misses" ? "All caught up" : !M.pass ? (pass ? "All right" : `${t.r} of ${asked} right`) : pass ? "You passed" : "Not this time"}</h2>
        ${M.pass ? `<p class="big">${t.r} right of ${asked} · pass mark ${M.pass}</p>` : ""}
        ${M.failAt && asked < run.list.length ? `<p class="muted">The officer stops as soon as you have ${M.pass} right or ${M.failAt} wrong, so it ended after ${asked}.</p>` : ""}
        ${run.mode === "full" ? `<p class="muted">${Math.round((t.r / Math.max(1, asked)) * 100)}% right. The real test needs 60%.</p>` : ""}
        ${QS.filter((q) => rec[q.n]).length >= 10 ? `<p class="muted">Your chance of passing the interview now: about <b>${passChance()}%</b></p>` : ""}
        <div class="row"><button class="btn primary" data-act="again">Again</button>${wrong.length ? `<button class="btn" data-act="misses">Practise the ${wrong.length} I missed</button>` : ""}<button class="btn" data-act="home">Start screen</button></div>
      </div>
      ${wrong.length ? `<div class="misses"><h3>What you missed</h3>${wrong.map((q) => `<div class="miss ace-panel"><b>#${q.n} ${esc(q.q)}</b>
        ${run.answers[q.n] ? `<p class="you">You said: ${esc(run.answers[q.n])}</p>` : ""}${officialList(q, [])}</div>`).join("")}</div>` : ""}`;
    const a = (n) => app.querySelector(`[data-act="${n}"]`);
    a("again").onclick = () => newRun(run.mode, run.topic);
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

  // ---------- English test (reading + writing) ----------
  const ENG = window.CIVICS_ENGLISH || { reading: [], writing: [], words: { reading: {}, writing: {} } };
  // Small words the officer doesn't fail you for missing; leaving out or changing any other word fails the sentence.
  const SMALL = new Set("a an the of to in on for and here we during is was be are".split(" "));
  // How a typed (writing) or heard (reading) sentence compares with the one asked: every big word has to be there
  // (close spellings are fine, like the officer allows), at most one small word may be missing, capitals and
  // punctuation don't matter. Returns the words that were missing so the player sees why.
  function sentenceCheck(target, text) {
    // "one hundred (100)" in the sentence means either way of writing it counts, so drop the bracketed number.
    const want = norm(target.replace(/\s*\(\d+\)/g, "")), got = norm(text), used = new Array(got.length).fill(false);
    const missing = [];
    let smallMissing = 0;
    for (const w of want) {
      const k = got.findIndex((g, i) => !used[i] && same(g, w));
      if (k >= 0) { used[k] = true; continue; }
      if (SMALL.has(w) && !smallMissing) { smallMissing++; continue; }
      missing.push(w);
    }
    const extra = got.filter((g, i) => !used[i] && !SMALL.has(g)).length;
    return { ok: !missing.length && extra <= 1, missing, extra };
  }
  function wordLists() {
    return ["reading", "writing"].map((k) => `<div class="wl"><h4>${k === "reading" ? "Reading" : "Writing"} vocabulary</h4>${Object.entries(ENG.words[k])
      .map(([g, w]) => `<p><b>${esc(g)}:</b> ${esc(w)}</p>`).join("")}</div>`).join("");
  }
  let en = null; // { kind, list, i, marks: [1|0], said: [text] } while an English test is on screen (not saved)
  function enStart(kind) {
    cur = null;
    en = { kind, list: shuffle(ENG[kind]).slice(0, 3), i: 0, marks: [], said: [] };
    enAsk();
  }
  function enAsk() {
    if (en.marks.includes(1) || en.i >= en.list.length) return enDone();
    const s = en.list[en.i], reading = en.kind === "reading";
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const canSay = !!window.speechSynthesis;
    app.innerHTML = `
      <div class="qhead"><span>${esc(EN[en.kind].name)} · sentence <b>${en.i + 1}</b> of 3</span><span class="muted">pass with 1 right</span></div>
      <div class="card ace-panel en-card">
        ${reading ? `<p class="muted small">Read this sentence out loud.</p><p class="sentence">${esc(s)}</p>
          ${Rec ? `<div class="row"><button class="btn primary" data-act="read">🎤 Read it out loud</button><span class="muted small heard"></span></div>`
            : `<p class="muted small">This browser can't listen, so read it out loud and mark it yourself.</p>`}`
        : `<p class="muted small">${canSay ? "Listen to the sentence, then type it." : "Remember this sentence, then type it."}</p>
          ${canSay ? `<div class="row"><button class="btn" data-act="play">🔊 Play it again</button></div>` : `<p class="sentence flash-show">${esc(s)}</p>`}
          <div class="type"><textarea id="ans" rows="2" placeholder="Type the sentence" autocomplete="off" spellcheck="false"></textarea></div>
          <div class="row"><button class="btn primary" data-act="check">Check <kbd>Enter</kbd></button></div>`}
        <div class="verdict" hidden></div>
        <div class="row self">${reading ? `<button class="btn good" data-mark="1">I read it right</button><button class="btn bad" data-mark="0">I couldn't</button>` : ""}</div>
      </div>
      <div class="row foot"><button class="btn" data-act="quit">Leave</button></div>`;
    const q = (sel) => app.querySelector(sel);
    q('[data-act="quit"]').onclick = () => { en = null; home(); };
    app.querySelectorAll("[data-mark]").forEach((b) => { b.onclick = () => enMark(b.dataset.mark === "1", ""); });
    if (reading && Rec) q('[data-act="read"]').onclick = (e) => {
      const btn = e.currentTarget, heard = q(".heard");
      listenOnce(Rec, btn, (text) => { heard.textContent = `Heard: "${text}"`; }, (text) => {
        const r = sentenceCheck(s, text);
        enVerdict(r, text);
      });
    };
    if (!reading) {
      const ta = q("#ans");
      if (canSay) { setTimeout(() => say(s, 0.85), 250); q('[data-act="play"]').onclick = () => { say(s, 0.85); ta.focus(); }; }
      else setTimeout(() => { const f = q(".flash-show"); if (f) f.textContent = "(hidden: type it from memory)"; }, 5000);
      ta.focus();
      const go = () => { if (!ta.value.trim()) return ta.focus(); ta.readOnly = true; enVerdict(sentenceCheck(s, ta.value), ta.value.trim()); };
      ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!ta.readOnly) go(); } });
      q('[data-act="check"]').onclick = go;
    }
  }
  // Show what the check made of the sentence, with a button to overrule it (speech recognition mishears, spelling
  // checks aren't perfect), then move on.
  function enVerdict(r, text) {
    const s = en.list[en.i], v = app.querySelector(".verdict");
    app.querySelectorAll('[data-act="check"],[data-act="read"],.row.self').forEach((b) => b.remove());
    v.hidden = false;
    v.className = "verdict " + (r.ok ? "ok" : "no");
    v.innerHTML = `<p class="big">${r.ok ? "Right" : "Not quite"}</p>
      <p>The sentence: <b>${esc(s)}</b></p>
      ${!r.ok && r.missing.length ? `<p class="muted small">Missing or different: ${r.missing.map(esc).join(", ")}</p>` : ""}
      ${!r.ok && !r.missing.length && r.extra ? `<p class="muted small">Some extra words were added.</p>` : ""}
      <div class="row"><button class="btn primary" data-act="next">Next <kbd>Enter</kbd></button>
        <button class="btn" data-act="flip">${r.ok ? "Actually, it was wrong" : en.kind === "reading" ? "It heard me wrong, count it" : "That's close enough, count it"}</button></div>`;
    fx(r.ok ? "ding" : "buzz");
    const nextBtn = v.querySelector('[data-act="next"]');
    nextBtn.focus();
    nextBtn.onclick = () => enMark(r.ok, text, true);
    v.querySelector('[data-act="flip"]').onclick = () => enMark(!r.ok, text, true);
  }
  function enMark(ok, text, quiet) {
    if (!quiet) fx(ok ? "ding" : "buzz");
    en.marks.push(ok ? 1 : 0); en.said.push(text);
    en.i++;
    enAsk();
  }
  function enDone() {
    const pass = en.marks.includes(1);
    const h = load("history", []);
    h.push({ mode: en.kind, r: en.marks.filter(Boolean).length, asked: en.marks.length, pass, at: Date.now() });
    save("history", h.slice(-30));
    if (pass) { fx("win"); try { AceFX.confetti(); } catch (e) { /* fine */ } } else fx("lose");
    app.innerHTML = `
      <div class="result ace-panel ${pass ? "pass" : "fail"}">
        <span class="ace-eyebrow">${esc(EN[en.kind].name)}</span>
        <h2>${pass ? "You passed" : "Not this time"}</h2>
        <p class="muted">${pass ? `Right on sentence ${en.marks.length} of 3.` : "None of the three were right. Have another go: new sentences each time."}</p>
        <div class="row"><button class="btn primary" data-act="again">Again</button><button class="btn" data-act="home">Start screen</button></div>
      </div>
      <div class="misses">${en.list.slice(0, en.marks.length).map((s, i) => `<div class="miss ace-panel"><b>${en.marks[i] ? "✓" : "✗"} ${esc(s)}</b>
        ${en.said[i] ? `<p class="you">${en.kind === "reading" ? "Heard" : "You wrote"}: ${esc(en.said[i])}</p>` : ""}</div>`).join("")}</div>`;
    const kind = en.kind;
    app.querySelector('[data-act="again"]').onclick = () => enStart(kind);
    app.querySelector('[data-act="home"]').onclick = () => { en = null; home(); };
  }
  // One listen for the reading test: shows words as they're heard, then hands over the final text.
  function listenOnce(Rec, btn, onPart, onDone) {
    try {
      const r = new Rec();
      r.lang = "en-US"; r.interimResults = true; r.maxAlternatives = 1;
      let text = "";
      btn.classList.add("on"); btn.disabled = true;
      r.onresult = (e) => { text = Array.from(e.results).map((x) => x[0].transcript).join(" "); onPart(text); };
      r.onend = () => { btn.classList.remove("on"); btn.disabled = false; if (text) onDone(text); else onPart("Didn't catch that. Press it and read again."); };
      r.onerror = () => { btn.classList.remove("on"); btn.disabled = false; };
      r.start();
    } catch (e) { btn.classList.remove("on"); btn.disabled = false; }
  }

  // ---------- voice ----------
  function say(text, rate) {
    try {
      if (!window.speechSynthesis) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US"; u.rate = rate || 0.95;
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
    if (opts.style === "flash" && !cur.checked && (e.key === " " || e.key === "Enter")) { // flip the card
      e.preventDefault(); const b = app.querySelector('[data-act="reveal"]'); if (b) b.click(); return;
    }
    if (!cur.checked) return;
    const k = e.key.toLowerCase();
    if (cur.res.self && (k === "r" || k === "w")) { mark(k === "r"); next(); return; }
    if (!cur.res.self && !cur.res.picked && ((k === "w" && cur.res.ok) || (k === "r" && !cur.res.ok && run.answers[cur.q.n]))) {
      unmark(); mark(!cur.res.ok); next(); return;
    }
    if (e.key === "Enter" && e.target.tagName !== "BUTTON") { e.preventDefault(); next(); }
  });

  try { window.speechSynthesis && speechSynthesis.getVoices(); } catch (e) { /* loads the voice list early so the first question gets the US voice */ }
  window.AceCivics = { check: (n, text) => check(BY[n], text), variants, norm, sentenceCheck, passChance }; // for tests
  if (run && run.done) run = null;
  home();
})();
