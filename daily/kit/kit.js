// The daily games' shared extras (ACEdle, Squads, Map Pin, ACE Mini, Sound Check):
//   - Stats: games played, wins, streaks, a spread of results and the last 4 weeks, kept in this browser.
//   - Past puzzles: play any earlier day as practice (?play=N). Practice runs never go on a leaderboard
//     and don't touch streaks.
//   - Today's dailies: a strip showing which of today's daily games you've done, with links to the rest.
//
//   const D = await AceDaily.day(() => AceDay.today());     // { day, today, practice }
//   AceDaily.record("squads", D.day, { won: true, score: 80, bucket: "1" });   // once a run ends
//   AceDaily.tools(el, { game, title, buckets, scoreLabel, history })          // Stats + Past puzzles buttons
//   AceDaily.banner(el)                                                         // the "practice" note, if practising
//   AceDaily.strip(el, "squads")                                                // today's dailies
//   AceDaily.countdown(el)                                                      // "5h 12m" to the next puzzle, kept ticking
//                                                                               (its <p> becomes "A new puzzle is out!" at midnight)
window.AceDaily = (() => {
  "use strict";
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: not saved */ } },
  };
  const FX = () => window.AceFX || { sound() {} };
  const params = new URLSearchParams(location.search);
  // Inside Discord (or any frame), pages must never move to another page, so no Past puzzles and no links out.
  const EMBEDDED = params.has("frame_id") || (() => { try { return window.top !== window; } catch { return true; } })();
  let state = { day: 0, today: 0, practice: false };

  // Today's puzzle number, or an earlier one picked with ?play=N (practice).
  async function day(getToday) {
    const today = await getToday();
    const want = Math.floor(+params.get("play"));
    const practice = !EMBEDDED && want >= 1 && want < today;
    state = { day: practice ? want : today, today, practice };
    return state;
  }

  // ---- History: { [day]: { won, score, bucket, practice } } per game ------------------------------
  const histKey = game => `daily-hist-${game}`;
  const history = game => store.get(histKey(game), {});
  function record(game, d, result) {
    const h = history(game);
    if (h[d] && !h[d].practice) return h[d];           // a real run is never replaced by a practice one
    h[d] = { ...result, practice: !!state.practice && d !== state.today };
    store.set(histKey(game), h);
    return h[d];
  }

  function stats(game, h = history(game)) {
    const days = Object.keys(h).map(Number).sort((a, b) => a - b);
    const live = days.filter(d => !h[d].practice);
    const won = live.filter(d => h[d].won).length;
    // A streak is wins on days next to each other; it's still going if the last win was today or yesterday.
    let best = 0, run = 0, prev = -9;
    for (const d of live) {
      run = h[d].won ? (d === prev + 1 ? run + 1 : 1) : 0;
      best = Math.max(best, run);
      prev = h[d].won ? d : -9;
    }
    const last = live.filter(d => h[d].won).pop();
    const current = last && last >= state.today - 1 ? run : 0;
    const scores = live.map(d => h[d].score).filter(n => typeof n === "number");
    return { played: live.length, won, current, best, practice: days.length - live.length,
             avg: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
             top: scores.length ? Math.max(...scores) : null };
  }

  // ---- Dialogs ------------------------------------------------------------------------------------
  function dialog(title, body) {
    const dlg = document.createElement("dialog");
    dlg.className = "dk-dialog";
    dlg.innerHTML = `<form method="dialog" class="dk-head"><h2>${esc(title)}</h2><button class="dk-x" aria-label="Close">✕</button></form><div class="dk-body">${body}</div>`;
    dlg.addEventListener("close", () => dlg.remove());
    dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });     // click outside
    document.body.append(dlg);
    dlg.showModal();
    FX().sound("flick");
    return dlg;
  }

  function showStats(o) {
    const h = o.history ? o.history() : history(o.game);
    const s = stats(o.game, h);
    const live = Object.keys(h).map(Number).filter(d => !h[d].practice);
    // Spread of results, e.g. mistakes in Squads or guesses in ACEdle.
    const counts = o.buckets.map(b => live.filter(d => String(h[d].bucket) === String(b.key)).length);
    const most = Math.max(1, ...counts);
    const todayBucket = h[state.today] && !h[state.today].practice ? String(h[state.today].bucket) : null;
    // The last 28 puzzles, oldest first.
    const cal = [];
    for (let d = Math.max(1, state.today - 27); d <= state.today; d++) {
      const r = h[d];
      const cls = !r ? "none" : r.practice ? "practice" : r.won ? "won" : "lost";
      const tip = `#${d}: ${!r ? "not played" : (r.practice ? "practice, " : "") + (r.label || (r.won ? "won" : "lost"))}`;
      cal.push(`<i class="${cls}${d === state.today ? " today" : ""}" title="${esc(tip)}" role="img" aria-label="${esc(tip)}"></i>`);
    }
    const tile = (n, label) => `<div><b>${n ?? "–"}</b><span>${label}</span></div>`;
    dialog(`${o.title} stats`, `
      <div class="dk-nums">
        ${tile(s.played, "played")}
        ${tile(s.played ? Math.round(100 * s.won / s.played) + "%" : "–", o.winLabel || "won")}
        ${tile(s.current, "streak")}
        ${tile(s.best, "best streak")}
        ${o.scoreLabel ? tile(s.avg, `average ${o.scoreLabel}`) : ""}
      </div>
      <h3>${esc(o.bucketTitle || "Results")}</h3>
      <div class="dk-bars">${o.buckets.map((b, i) => `<div class="dk-bar${String(b.key) === todayBucket ? " me" : ""}"><span>${esc(b.label)}</span>
        <i style="--w:${Math.max(6, 100 * counts[i] / most)}%">${counts[i]}</i></div>`).join("")}</div>
      <h3>Last four weeks</h3>
      <div class="dk-cal" role="group" aria-label="Last 28 puzzles">${cal.join("")}</div>
      <p class="dk-key muted small"><i class="won"></i>${esc(o.winWord || "won")} <i class="lost"></i>${esc(o.loseWord || "missed")} <i class="practice"></i>practice <i class="none"></i>not played</p>
      ${o.more ? o.more(h) : ""}
      ${s.practice ? `<p class="muted small">${s.practice} practice run${s.practice === 1 ? "" : "s"} (past puzzles) aren't counted above.</p>` : ""}
      <p class="muted small">Kept in this browser.${o.extra ? " " + esc(typeof o.extra === "function" ? o.extra() : o.extra) : ""}</p>`);
  }

  function showPast(o) {
    const h = o.history ? o.history() : history(o.game);
    const first = o.first || 1;
    const cells = [];
    for (let d = state.today; d >= first; d--) {
      const r = h[d];
      const cls = r ? (r.won ? "won" : "lost") + (r.practice ? " practice" : "") : "";
      const href = d === state.today ? "./" : `?play=${d}`;
      cells.push(`<a class="${cls}${d === state.day ? " here" : ""}" href="${href}" title="${d === state.today ? "Today's puzzle" : `Puzzle #${d}`}${r ? ": " + esc(r.label || (r.won ? "won" : "lost")) : ""}">${d === state.today ? "Today" : "#" + d}</a>`);
    }
    dialog("Past puzzles", `
      <p class="muted">Play any earlier day as practice. Practice runs don't go on the leaderboard or change your streak.</p>
      <div class="dk-past">${cells.join("")}</div>
      <p class="dk-key muted small"><i class="won"></i>${esc(o.winWord || "won")} <i class="lost"></i>${esc(o.loseWord || "missed")} <i class="practice"></i>practice</p>`);
  }

  // Stats and Past puzzles buttons, added to the game's title area.
  function tools(el, o) {
    if (!el) return;
    const box = document.createElement("div");
    box.className = "dk-tools";
    box.innerHTML = `<button type="button" class="dk-btn" data-a="stats" aria-label="Your stats">📊 <span>Stats</span></button>`
      + (o.past === false || EMBEDDED ? "" : `<button type="button" class="dk-btn" data-a="past" aria-label="Past puzzles">📅 <span>Past</span></button>`);
    box.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (b?.dataset.a === "stats") showStats(o);
      if (b?.dataset.a === "past") showPast(o);
    });
    el.append(box);
    window.AceHost?.toggle(box);                     // the Host on/off pill (shows once lines are recorded)
    return box;
  }

  function banner(el) {
    if (!state.practice || !el) return;
    const b = document.createElement("div");
    b.className = "dk-practice";
    b.innerHTML = `<span>📅 <b>Practice:</b> puzzle #${state.day}. It won't go on the leaderboard or count for streaks.</span><a class="btn" href="./">Today's puzzle</a>`;
    el.prepend(b);
  }

  // ---- Time to the next puzzle -------------------------------------------------------------------
  // Keeps an end screen's "Next puzzle in 5h 12m" ticking, and once midnight passes says a new one is out
  // (a page left open overnight used to keep showing yesterday's countdown).
  function countdown(el) {
    if (!el) return;
    clearInterval(el._dkTimer);
    // Midnight in Adelaide (fixed UTC+10:30, the same clock as the leaderboard and AceDay).
    const OFFSET = 10.5 * 3600e3, DAY_MS = 86400e3;
    const next = Math.floor((Date.now() + OFFSET) / DAY_MS + 1) * DAY_MS - OFFSET;
    const draw = () => {
      if (!el.isConnected) return clearInterval(el._dkTimer);      // the end screen was drawn again
      const ms = next - Date.now();
      if (ms > 0) { el.textContent = `${Math.floor(ms / 3600e3)}h ${Math.floor(ms / 60e3) % 60}m`; return; }
      clearInterval(el._dkTimer);
      (el.closest("p") || el).innerHTML = EMBEDDED ? "A new puzzle is out! Close this and open it again to play it."
        : `A new puzzle is out! <a href="./">Play it</a>`;
    };
    draw();
    el._dkTimer = setInterval(draw, 15e3);
  }

  // ---- Load errors and Copy result --------------------------------------------------------------
  // The game data didn't come: say so in the board's panel, with a button to try again.
  function failed(el, text) {
    if (!el) return;
    el.innerHTML = `<div class="dk-failed" role="alert"><span class="ic" aria-hidden="true">📡</span><p></p><button class="btn primary" type="button">Try again</button></div>`;
    el.querySelector("p").textContent = text;
    el.querySelector("button").onclick = () => location.reload();
  }
  // Copies a result for Discord. If the browser won't let us (some do inside frames), the text is shown to select.
  async function copy(text, note, done = "Copied. Paste it in Discord.") {
    try { await navigator.clipboard.writeText(text); if (note) note.textContent = done; FX().sound("flick"); }
    catch {
      if (!note) return;
      note.innerHTML = `Copy this:<pre></pre>`;
      note.querySelector("pre").textContent = text;
    }
  }

  // ---- Today's dailies ------------------------------------------------------------------------------
  const GAMES = [
    { id: "acedle", name: "ACEdle", icon: "♠️", status: d => { const s = store.get(`acedle-day-${d}`, null); return !s ? 0 : s.counted ? 2 : Object.keys(s.results || {}).length ? 1 : 0; } },
    { id: "squads", name: "Squads", icon: "🟪", status: d => { const s = store.get(`squads-day-${d}`, null); return !s ? 0 : s.solved?.length === 4 || s.mistakes >= 4 ? 2 : s.guesses?.length ? 1 : 0; } },
    { id: "mappin", name: "Map Pin", icon: "📍", status: d => { const n = ["valorant", "league"].map(k => store.get(`mappin-${k}-day-${d}`, { pins: [] }).pins.length); return n[0] >= 5 && n[1] >= 5 ? 2 : n[0] + n[1] ? 1 : 0; } },
    { id: "crossword", name: "ACE Mini", icon: "✏️", status: d => { const s = store.get(`mini-day-${d}`, null); return !s ? 0 : s.done ? 2 : s.letters?.flat().some(Boolean) ? 1 : 0; } },
    // Sound Check is endless, but Today's 10 is a daily: done once all ten are answered.
    { id: "voices", name: "Sound Check", icon: "🔊", status: d => { const s = store.get(`voices-daily-${d}`, null); return !s ? -1 : s.res?.length >= 10 ? 2 : s.res?.length || s.cur ? 1 : -1; } },
  ];
  // Games hidden from the home page (hidden.json) only show here when you're on a hidden one yourself.
  let hidden = null;
  async function strip(el, here) {
    if (!el || !state.today || EMBEDDED) return;
    const d = state.today;
    hidden ??= await fetch("../../hidden.json", { cache: "no-store" }).then(r => r.ok ? r.json() : {}).then(j => j.hidden || []).catch(() => []);
    const list = GAMES.filter(g => g.id !== here && (hidden.includes(here) || !hidden.includes(g.id)));
    if (!list.length) return;
    const label = s => s === 2 ? "done" : s === 1 ? "started" : s === 0 ? "to play" : "any time";
    el.className = "dk-strip";
    el.innerHTML = `<h3>Today's dailies</h3><div>${list.map(g => {
      const s = g.status(d);
      return `<a href="../${g.id}/" class="s${s}"><span class="ic">${g.icon}</span><b>${esc(g.name)}</b><small>${s === 2 ? "✓ " : ""}${label(s)}</small></a>`;
    }).join("")}</div>`;
  }

  return { EMBEDDED, day, record, history, stats, tools, banner, strip, countdown, showStats, showPast, failed, copy, dialog, get state() { return state; } };
})();
