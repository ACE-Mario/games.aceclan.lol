// ACE Hunted, online. The server (server/games/hunted.py) runs the show: the clocks, the questions,
// the Hunter's answers and the board. This page is the studio: the board the contestant runs down
// with the Hunter behind them, the question screen with three lit answer panels, the clocks and the desks.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const LET = "ABC";
  const STEPS = 8;                         // rows 0-7, then home
  const NEED = { high: 6, mid: 5, low: 4 };
  const money = n => (n < 0 ? "-£" : "£") + Math.abs(Math.round(n || 0)).toLocaleString("en-GB");

  let api = null, latest = null;
  let screenKey = "", sideKind = "", lineSeen = 0, flashSeen = null, revealSounded = "", endSounded = "";
  let guess = {};                          // guess-along picks for people watching, by question id
  const clocks = [];                       // {el, end, limit, bar}
  let tickSecond = -1;

  // ---- Clocks: every [data-end] element counts down on its own -----------------------------------
  function clock(el, secs, opts = {}) {
    clocks.push({ el, end: performance.now() + secs * 1000, limit: opts.limit || secs, bar: opts.bar, paused: !!opts.paused,
      fixed: secs, fmt: opts.fmt || "s", ticks: !!opts.ticks });
  }
  function fmtClock(left, fmt) {
    if (fmt === "mm") {
      const t = Math.ceil(left);
      return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
    }
    return String(Math.ceil(left));
  }
  function loop() {
    const now = performance.now();
    for (let i = clocks.length - 1; i >= 0; i--) {
      const c = clocks[i];
      if (!c.el.isConnected) { clocks.splice(i, 1); continue; }
      const left = c.paused ? c.fixed : Math.max(0, (c.end - now) / 1000);
      if (c.bar) {
        c.el.style.setProperty("--left", Math.max(0, Math.min(1, left / c.limit)).toFixed(4));
        c.el.classList.toggle("low", left < 5);
      } else {
        const text = fmtClock(left, c.fmt);
        if (c.el.textContent !== text) c.el.textContent = text;
        c.el.classList.toggle("low", left <= 10 && !c.paused);
        if (c.ticks && !c.paused && left <= 10 && left > 0) {
          const sec = Math.ceil(left);
          if (sec !== tickSecond) { tickSecond = sec; AceFX.sound("tick"); }
        }
      }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // ---- Little helpers -----------------------------------------------------------------------------
  const esc = v => api ? api.esc(v) : String(v);
  const name = (s, seat) => (s.seats[seat] || {}).name || "Someone";
  const isHunter = s => s.hunter != null && s.mySeat === s.hunter;
  const onTeam = s => !!(s.final && s.final.team.includes(s.mySeat));
  const potNow = s => Object.values(s.res || {}).filter(r => r.out === "home").reduce((a, r) => a + r.prize, 0);
  function hunterFace(s, cls = "") {
    if (s.hunter != null) return `<span class="hx-hface player ${cls}">${AceFX.avatar(name(s, s.hunter), s.hunter).outerHTML}</span>`;
    return `<span class="hx-hface ai lvl-${esc(s.level || "wolf")} ${cls}"><svg viewBox="0 0 40 40" aria-hidden="true">
        <path d="M6 9 L14 15 L20 6 L26 15 L34 9 L31 26 Q20 37 9 26 Z" fill="currentColor"/>
        <path d="M12 21 L18 23 M28 21 L22 23" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg></span>`;
  }

  // ---- The board: 8 rows and home, with the Hunter and the runner on it ------------------------------
  function buildBoard(side) {
    side.innerHTML = `<div class="hx-board" id="board">
        <div class="hx-rows">${Array.from({ length: STEPS }, (_, i) => `<div class="hx-row" data-row="${i}"><span class="hx-amt"></span></div>`).join("")}
          <div class="hx-row home" data-row="${STEPS}"><span>HOME</span></div></div>
        <div class="hx-piece hunter" id="pHunter"><span>HUNTER</span></div>
        <div class="hx-piece runner" id="pRunner"><span class="hx-amt"></span></div>
      </div>`;
  }
  function placeBoard(s) {
    const side = $("side");
    if (sideKind !== "board") { buildBoard(side); sideKind = "board"; }
    const b = s.board;
    const rows = side.querySelectorAll(".hx-row");
    const ph = $("pHunter"), pr = $("pRunner");
    const rowTop = r => `calc(${r} * (100% / ${STEPS + 1}))`;
    let h = 0, c = null, prize = null;
    if (b) { h = b.h; c = b.c; prize = b.prize; }
    else if (!s.started) { c = 3; prize = null; }
    const offerRows = s.phase === "offer" || s.phase === "hunter_offer";
    rows.forEach((row, i) => {
      row.classList.toggle("caught", i <= h && !!b);
      row.classList.toggle("gap", c != null && i > h && i < c);
      row.classList.toggle("safe", c != null && i > c && i < STEPS);
      const amt = row.querySelector(".hx-amt");
      let text = "";
      if (offerRows && s.offers) {
        if (i === 2 && s.phase === "offer") text = money(s.offers.high);
        if (i === 2 && s.phase === "hunter_offer") text = "?";
        if (i === 3) text = money(s.offers.mid);
        if (i === 4) text = money(s.offers.low);
      }
      row.classList.toggle("offer", !!text);
      if (amt) amt.textContent = text;
    });
    ph.style.top = rowTop(h);
    ph.querySelector("span").textContent = (s.hunterName || "Hunter").toUpperCase();
    ph.hidden = false;
    pr.hidden = c == null || offerRows;
    if (c != null) {
      pr.style.top = rowTop(Math.min(c, STEPS));
      pr.querySelector(".hx-amt").textContent = prize != null ? money(prize) : "You";
      pr.classList.toggle("home", c >= STEPS);
      pr.classList.toggle("caught", !!b && h >= c);
    }
    const res = s.board && s.res && s.res[s.board.seat];
    side.querySelector(".hx-board").classList.toggle("is-caught", !!res && res.out === "caught" && s.phase === "h2h_end");
    side.querySelector(".hx-board").classList.toggle("is-home", !!res && res.out === "home" && s.phase === "h2h_end");
  }

  // ---- The Final Hunt tower: the team's target and the Hunter climbing towards it --------------------
  function placeTower(s) {
    const side = $("side");
    const f = s.final;
    if (sideKind !== "tower") {
      side.innerHTML = `<div class="hx-tower" id="tower">
          <div class="hx-tower-head"><small>Target</small><b id="tTarget"></b></div>
          <div class="hx-tower-track"><div class="hx-tower-fill" id="tFill"></div><div class="hx-tower-marks" id="tMarks"></div></div>
          <div class="hx-tower-foot"><small id="tWho"></small><b id="tHunter"></b></div>
        </div>`;
      sideKind = "tower";
    }
    const hunting = ["final_hunt", "pushback", "done"].includes(s.phase);
    const target = Math.max(1, f.steps);
    $("tTarget").textContent = f.steps;
    $("tHunter").textContent = hunting ? f.hsteps : f.steps;
    $("tWho").textContent = hunting ? s.hunterName : "Team";
    const marks = $("tMarks");
    const n = Math.max(target, 1);
    if (marks.childElementCount !== n) marks.innerHTML = Array.from({ length: n }, () => "<i></i>").join("");
    $("tFill").style.height = (100 * Math.min(1, (hunting ? f.hsteps : f.steps) / (hunting ? target : Math.max(target, 15)))) + "%";
    $("tower").classList.toggle("hunting", hunting);
    $("tower").classList.toggle("caught", f.result === "hunter");
    $("tower").classList.toggle("won", f.result === "team");
  }

  // ---- The question screen ---------------------------------------------------------------------------
  function answerButtons(q, opts) {
    return `<div class="hx-answers">${q.answers.map((a, i) => {
      let cls = "hx-ans";
      const tags = [];
      if (opts.mine === i) cls += " mine";
      if (opts.guess === i) cls += " guess";
      if (opts.struck === i) cls += " struck";
      if (opts.reveal) {
        if (opts.picks.c === i) tags.push(`<em class="tag c">${esc(opts.cName)}</em>`);
        if (opts.picks.h === i) tags.push(`<em class="tag h">${esc(opts.hName)}</em>`);
        if (i === q.right) cls += " right";
        else cls += " notright";
      }
      const dis = !opts.canClick || opts.struck === i ? " disabled" : "";
      return `<button type="button" class="${cls}" data-i="${i}"${dis}><b>${LET[i]}</b><span>${esc(a)}</span>${tags.join("")}</button>`;
    }).join("")}</div>`;
  }
  function passButton(show) {
    return show ? `<button type="button" class="hx-pass" id="passBtn">Pass</button>` : "";
  }
  function wirePass(box, qid) {
    const p = box.querySelector("#passBtn");
    if (!p) return;
    p.addEventListener("click", () => {
      api.send("pass", { qid });
      box.querySelectorAll(".hx-ans, #passBtn").forEach(x => { x.disabled = true; });
    });
  }
  function wireAnswers(box, fn) {
    box.querySelectorAll(".hx-ans").forEach(b => b.addEventListener("click", () => {
      if (b.disabled) return;
      fn(+b.dataset.i, b);
    }));
  }

  function flash(box, last) {
    if (!last || flashSeen === last.id) return;
    const first = flashSeen === null;
    flashSeen = last.id;
    if (first) return;
    const f = document.createElement("div");
    if (last.pass) {
      f.className = "hx-flash pass";
      f.innerHTML = `<b>Pass</b>`;
      box.appendChild(f);
      setTimeout(() => f.remove(), 800);
      AceFX.sound("flick");
      return;
    }
    f.className = "hx-flash " + (last.right ? "good" : "bad");
    f.innerHTML = last.right ? `<b>✓</b>` : `<b>✗</b><span>${last.answer ? esc(last.answer) : ""}</span>${last.penalty ? `<em>−${last.penalty} seconds</em>` : ""}`;
    box.appendChild(f);
    setTimeout(() => f.remove(), 1100);
    AceFX.sound(last.right ? "chime" : "buzz");
  }

  function setScreen(key, html, after) {
    const box = $("screen");
    if (key === screenKey) return false;
    screenKey = key;
    box.innerHTML = html;
    box.classList.remove("swap");
    void box.offsetWidth;
    box.classList.add("swap");
    if (after) after(box);
    return true;
  }

  function screenLobby(s) {
    const o = s.options || {};
    const me = api.me || {};
    const seated = me.role === "player";
    let hunterHtml;
    if (o.hunter === "player") {
      const vName = s.volunteer ? ((latest.players || []).find(p => p.id === s.volunteer) || {}).name : null;
      hunterHtml = `<div class="hx-lobby-hunter">${vName ? `<p><b>${esc(vName)}</b> will be the Hunter.</p>` : `<p>A player is the Hunter. Volunteer, or one is picked at random.</p>`}
          ${seated ? `<button type="button" class="btn ${s.volunteer === s.you ? "" : "primary"}" id="volBtn">${s.volunteer === s.you ? "I don't want to hunt" : "I'll be the Hunter"}</button>` : ""}</div>`;
    } else {
      const lvl = (s.levels || {})[o.level] || "The Wolf";
      const rec = (s.hunterRecord || {})[o.level || "wolf"];
      const recText = rec ? `<p class="hx-hunter-record">${esc(lvl)} has caught <b>${rec.caught || 0}</b> team${rec.caught === 1 ? "" : "s"} and been beaten <b>${rec.beaten || 0}</b> time${rec.beaten === 1 ? "" : "s"}.</p>` : "";
      hunterHtml = `<div class="hx-lobby-hunter ai"><p>Tonight's Hunter: <b>${esc(lvl)}</b>, played by the computer.</p>${recText}</div>`;
    }
    const key = "lobby|" + o.hunter + o.level + s.volunteer + seated + s.you + JSON.stringify(s.hunterRecord || {});
    setScreen(key, `<div class="hx-card hx-welcome">
        <p class="hx-kicker">Tonight on ACE Hunted</p>
        <h2>Outrun the Hunter</h2>
        <ol class="hx-steps">
          <li><b>Cash Builder</b><span>${esc(o.cash || 60)} seconds of quick questions. £1,000 a right answer.</span></li>
          <li><b>Head to head</b><span>Race down the board with the Hunter one step behind. Get home or get caught.</span></li>
          <li><b>Final Hunt</b><span>Everyone who got home plays together for the pot. Then the Hunter tries to catch the target.</span></li>
        </ol>
        ${hunterHtml}
      </div>`, box => {
      const v = box.querySelector("#volBtn");
      if (v) v.addEventListener("click", () => api.send("volunteer"));
    });
  }

  function screenCash(s) {
    const cb = s.cb;
    const mine = cb.seat === s.mySeat;
    const who = name(s, cb.seat);
    const q = cb.q;
    const ready = cb.go > 0.05;
    const key = "cash|" + s.cur + "|" + (q ? q.id : "") + "|" + (ready ? "ready" : "go");
    const built = setScreen(key, `<div class="hx-card hx-cash">
        <div class="hx-card-head">
          <span class="hx-kicker">Cash Builder · ${esc(who)}${mine ? " (you)" : ""}</span>
          <span class="hx-clock big" id="cbClock"></span>
        </div>
        <div class="hx-bank"><small>${cb.right} right</small><b id="cbBank">${money(cb.right * 1000)}</b></div>
        ${ready ? `<div class="hx-ready"><small>${mine ? "Get ready" : esc(who) + " is getting ready"}</small><b id="cbGo"></b></div>`
          : `<h2 class="hx-q">${esc(q.q)}</h2>${answerButtons(q, { canClick: true, guess: guess[q.id] })}
             ${passButton(mine)}
             <p class="hx-note">${mine ? `Not sure? Pass. A wrong answer takes ${s.penalty || 5} seconds off your clock.` : "Guess along. Only " + esc(who) + "'s answers count."}</p>`}
      </div>`, box => {
      if (mine && q) wirePass(box, q.id);
      wireAnswers(box, (i, b) => {
        if (mine) {
          api.send("answer", { qid: q.id, choice: i });
          box.querySelectorAll(".hx-ans, #passBtn").forEach(x => { x.disabled = true; });
          b.classList.add("mine");
        } else {
          guess[q.id] = i;
          box.querySelectorAll(".hx-ans").forEach(x => x.classList.toggle("guess", +x.dataset.i === i));
        }
      });
    });
    if (built) {
      const left = s.remaining != null ? s.remaining - cb.go : s.cbLimit;
      clock($("cbClock"), Math.max(0, left), { fmt: "mm", ticks: true, paused: ready, limit: s.cbLimit });
      if (ready) clock($("cbGo"), cb.go);
    }
    const bank = $("cbBank");
    if (bank) bank.textContent = money(cb.right * 1000);
    flash($("screen"), cb.last);
  }

  function screenCashEnd(s) {
    const cb = s.cb;
    const amount = s.cash[cb.seat] || 0;
    if (setScreen("cashend|" + s.cur, `<div class="hx-card hx-big">
        <p class="hx-kicker">${esc(name(s, cb.seat))} banks</p>
        <b class="hx-money" id="cashBig">£0</b>
        <p class="hx-note">${cb.right} right answer${cb.right === 1 ? "" : "s"} in ${s.cbLimit} seconds.</p>
      </div>`)) {
      AceFX.countUp($("cashBig"), 0, amount, money);
      AceFX.sound("win");
    }
  }

  function screenHunterOffer(s) {
    const me = isHunter(s);
    const who = name(s, s.contestant);
    const o = s.offers;
    setScreen("hoffer|" + s.cur + "|" + me, `<div class="hx-card hx-offer-card">
        <div class="hx-card-head"><span class="hx-kicker">The Hunter's offer</span><span class="hx-clock" id="hoClock"></span></div>
        ${me ? `<h2 class="hx-q">How much do you tempt ${esc(who)} with?</h2>
          <p class="hx-note">${esc(who)} banked ${money(o.mid)}. Bigger offers mean starting a step closer to you.</p>
          <div class="hx-offer-row">${o.choices.map(a => `<button type="button" class="hx-offer high pick" data-amount="${a}"><small>Offer</small><b>${money(a)}</b></button>`).join("")}</div>`
        : `<div class="hx-wait">${hunterFace(s, "lg")}<h2 class="hx-q">${esc(s.hunterName)} is writing an offer…</h2></div>`}
      </div>`, box => {
      box.querySelectorAll("[data-amount]").forEach(b => b.addEventListener("click", () => api.send("offer", { amount: +b.dataset.amount })));
      clock($("hoClock"), s.remaining || 0);
    });
  }

  function screenOffer(s) {
    const mine = s.contestant === s.mySeat;
    const who = name(s, s.contestant);
    const o = s.offers;
    const card = (which, label, amount, note) => `<button type="button" class="hx-offer ${which}" data-which="${which}"${mine ? "" : " disabled"}>
        <small>${label}</small><b>${money(amount)}</b><span>${note}</span></button>`;
    setScreen("offer|" + s.cur + "|" + mine, `<div class="hx-card hx-offer-card">
        <div class="hx-card-head"><span class="hx-kicker">${mine ? "Your choice" : esc(who) + " is choosing"}</span><span class="hx-clock" id="ofClock"></span></div>
        <h2 class="hx-q">${mine ? "Which offer will you take?" : "Which will " + esc(who) + " take?"}</h2>
        <div class="hx-offer-row">
          ${card("high", "Hunter's high offer", o.high, `2 steps ahead · ${NEED.high} right to get home`)}
          ${card("mid", "Cash Builder", o.mid, `3 steps ahead · ${NEED.mid} right to get home`)}
          ${card("low", "Hunter's low offer", o.low, `4 steps ahead · ${NEED.low} right to get home`)}
        </div>
      </div>`, box => {
      box.querySelectorAll("[data-which]").forEach(b => b.addEventListener("click", () => {
        api.send("offer", { which: b.dataset.which });
        box.querySelectorAll("[data-which]").forEach(x => { x.disabled = true; });
        b.classList.add("chosen");
      }));
      clock($("ofClock"), s.remaining || 0, { ticks: mine });
    });
  }

  function screenH2H(s) {
    const q = s.q;
    const b = s.board;
    const cName = name(s, b.seat), hName = s.hunterName;
    const meC = b.seat === s.mySeat, meH = isHunter(s);
    const p = s.picks || {};
    const reveal = s.phase === "h2h_reveal" || s.phase === "h2h_move";
    const mine = p.mine != null ? p.mine : null;
    const key = "h2h|" + q.id + "|" + (reveal ? "rev" : "ask|" + (mine != null));
    const canClick = !reveal && mine == null;
    const built = setScreen(key, `<div class="hx-card hx-h2h${reveal ? " reveal" : ""}">
        <div class="hx-card-head">
          <span class="hx-kicker">Head to head · ${esc(cName)} vs ${esc(hName)}</span>
          ${reveal ? "" : `<span class="hx-clock" id="hClock"></span>`}
        </div>
        ${reveal ? "" : `<div class="hx-bar" id="hBar"><i></i></div>`}
        <h2 class="hx-q">${esc(q.q)}</h2>
        ${answerButtons(q, { canClick, mine, guess: meC || meH ? null : guess[q.id], reveal, picks: p, cName, hName })}
        <div class="hx-lamps">
          <span class="hx-lamp c${p.c != null && p.c !== false ? " on" : ""}" id="lampC">${esc(cName)}</span>
          <span class="hx-lamp h${p.h != null && p.h !== false ? " on" : ""}" id="lampH">${esc(hName)}</span>
        </div>
        <p class="hx-note">${reveal ? "" : meC ? "Lock in your answer." : meH ? "You're hunting. Lock in your answer." : "Guess along on your own screen."}</p>
      </div>`, box => {
      wireAnswers(box, (i, btn) => {
        if (meC || meH) {
          api.send("answer", { qid: q.id, choice: i });
          box.querySelectorAll(".hx-ans").forEach(x => { x.disabled = true; });
          btn.classList.add("mine");
          AceFX.sound("flick");
        } else {
          guess[q.id] = i;
          box.querySelectorAll(".hx-ans").forEach(x => x.classList.toggle("guess", +x.dataset.i === i));
        }
      });
    });
    if (built && !reveal) {
      const left = s.remaining || 0;
      clock($("hClock"), Math.min(s.h2hLimit, left), { ticks: meC || meH });
      clock($("hBar"), Math.min(s.h2hLimit, left), { bar: true, limit: s.h2hLimit });
      AceFX.sound("flip");
    }
    if (!reveal) {
      const lc = $("lampC"), lh = $("lampH");
      if (lc) lc.classList.toggle("on", !!p.c);
      if (lh) lh.classList.toggle("on", !!p.h);
    }
    if (reveal && revealSounded !== q.id + s.phase && s.phase === "h2h_reveal") {
      revealSounded = q.id + s.phase;
      setTimeout(() => AceFX.sound("flick"), 50);
      setTimeout(() => AceFX.sound("flick"), 1450);
      setTimeout(() => AceFX.sound(p.c === q.right ? "chime" : "buzz"), 2850);
      const g = guess[q.id];
      if (!meC && !meH && g != null) setTimeout(() => api.status && AceStage.toast(g === q.right ? "Your guess was right!" : "Your guess was wrong.", g === q.right ? "good" : "bad"), 3000);
    }
    if (s.phase === "h2h_move" && b.last && endSounded !== "mv" + b.last.n) {
      endSounded = "mv" + b.last.n;
      if (b.last.c) AceFX.sound("hop");
      if (b.last.h) setTimeout(() => AceFX.sound("slide"), 250);
    }
  }

  function screenH2HEnd(s) {
    const b = s.board;
    const r = s.res[b.seat] || {};
    const home = r.out === "home";
    if (setScreen("h2hend|" + s.cur, `<div class="hx-card hx-big ${home ? "good" : "bad"}">
        <p class="hx-kicker">${esc(name(s, b.seat))}</p>
        <b class="hx-shout">${home ? "Home!" : "Caught!"}</b>
        <p class="hx-note">${home ? `${money(b.prize)} goes in the team pot.` : `${esc(s.hunterName)} takes the ${money(b.prize)}.`}</p>
      </div>`)) {
      AceFX.sound(home ? "win" : "lose");
      if (home && s.mySeat === b.seat) AceFX.confetti();
    }
  }

  function screenFinalIntro(s) {
    const f = s.final;
    setScreen("fintro", `<div class="hx-card hx-big">
        <p class="hx-kicker">The Final Hunt</p>
        <b class="hx-money">${money(f.pot)}</b>
        <p class="hx-note">${f.team.map(x => `<b>${esc(name(s, x))}</b>`).join(", ")} play together${f.head ? `, starting ${f.head} step${f.head === 1 ? "" : "s"} ahead` : ""}.
          ${s.finalLimit} seconds on the clock. Any of the team can answer: the first tap counts.</p>
        <p class="hx-count">Starting in <b id="fiGo"></b></p>
      </div>`, () => clock($("fiGo"), s.remaining || 0));
  }

  function screenFinal(s, hunting) {
    const f = s.final, q = s.q;
    const meTeam = onTeam(s), meH = isHunter(s);
    const canAnswer = hunting ? meH : meTeam;
    const key = (hunting ? "fhunt|" : "fteam|") + q.id;
    const built = setScreen(key, `<div class="hx-card hx-final${hunting ? " hunting" : ""}">
        <div class="hx-card-head">
          <span class="hx-kicker">${hunting ? esc(s.hunterName) + " is hunting" : "Final Hunt · the team"}</span>
          <span class="hx-clock big" id="fClock"></span>
        </div>
        <div class="hx-score">${hunting ? `<b id="fNum">${f.hsteps}</b><small>of ${f.steps} to catch the team</small>`
          : `<b id="fNum">${f.steps}</b><small>steps${f.head ? ` (${f.head} head start)` : ""}</small>`}</div>
        <h2 class="hx-q">${esc(q.q)}</h2>
        ${answerButtons(q, { canClick: canAnswer || (!hunting && !meH), guess: guess[q.id] })}
        ${passButton(canAnswer)}
        <p class="hx-note">${hunting ? (meH ? "Answer as fast as you can. Every miss lets the team push you back. Pass to skip it safely." : "When the Hunter misses, the clock stops and the team can push them back.")
          : meTeam ? `First answer from the team counts. Not sure? Pass. A wrong answer takes ${s.penalty || 5} seconds off the clock.` : "Guess along."}</p>
      </div>`, box => {
      if (canAnswer) wirePass(box, q.id);
      wireAnswers(box, (i, b) => {
        if (canAnswer) {
          api.send("answer", { qid: q.id, choice: i });
          box.querySelectorAll(".hx-ans, #passBtn").forEach(x => { x.disabled = true; });
          b.classList.add("mine");
        } else {
          guess[q.id] = i;
          box.querySelectorAll(".hx-ans").forEach(x => x.classList.toggle("guess", +x.dataset.i === i));
        }
      });
    });
    if (built) clock($("fClock"), f.clock, { fmt: "mm", ticks: true, limit: s.finalLimit, paused: !f.running });
    const num = $("fNum");
    if (num) num.textContent = hunting ? f.hsteps : f.steps;
    flash($("screen"), f.last && f.last.by !== "push" ? f.last : null);
  }

  function screenBreak(s) {
    const f = s.final;
    setScreen("fbreak", `<div class="hx-card hx-big">
        <p class="hx-kicker">The team's target</p>
        <b class="hx-shout">${f.steps}</b>
        <p class="hx-note">${esc(s.hunterName)} has ${s.finalLimit} seconds to get ${f.steps} right${f.steps ? "" : " (that's none)"}. If they miss, the clock stops and the team can push them back a step.</p>
        <p class="hx-count">The Hunter starts in <b id="fbGo"></b></p>
      </div>`, () => { clock($("fbGo"), s.remaining || 0); AceFX.sound("ding"); });
  }

  function screenPushback(s) {
    const f = s.final, q = s.q;
    const meTeam = onTeam(s);
    setScreen("push|" + q.id, `<div class="hx-card hx-final push">
        <div class="hx-card-head"><span class="hx-kicker">Push back!</span><span class="hx-clock" id="pbClock"></span></div>
        <div class="hx-score"><b>${f.hsteps}</b><small>of ${f.steps} · clock stopped at <span id="pbStop"></span></small></div>
        <h2 class="hx-q">${esc(q.q)}</h2>
        ${answerButtons(q, { canClick: meTeam, struck: s.pushWrong })}
        <p class="hx-note">${esc(s.hunterName)} got it wrong. ${meTeam ? "Get it right to push them back a step!" : "Over to the team."}</p>
      </div>`, box => {
      wireAnswers(box, (i, b) => {
        if (!meTeam) return;
        api.send("answer", { qid: q.id, choice: i });
        box.querySelectorAll(".hx-ans").forEach(x => { x.disabled = true; });
        b.classList.add("mine");
      });
      clock($("pbClock"), s.remaining || 0, { ticks: meTeam });
      $("pbStop").textContent = fmtClock(f.clock, "mm");
      AceFX.sound("buzz");
    });
  }

  function screenDone(s) {
    const f = s.final;
    if (!f) {
      setScreen("done-early", `<div class="hx-card hx-big"><p class="hx-kicker">That's the show</p><b class="hx-shout">Game over</b><p class="hx-note">${esc(s.result)}</p></div>`);
      return;
    }
    const team = f.result === "team";
    if (setScreen("done|" + f.result, `<div class="hx-card hx-big ${team ? "good" : "bad"}">
        <p class="hx-kicker">${team ? "The team beat the Hunter" : esc(s.hunterName) + " caught the team"}</p>
        <b class="hx-shout">${team ? money(f.pot) : "Caught!"}</b>
        <p class="hx-note">${esc(s.result)}</p>
        <p class="hx-note small">Team ${f.steps} · Hunter ${f.hsteps} · ${f.pushes} push back${f.pushes === 1 ? "" : "s"}</p>
      </div>`)) {
      if (endSounded !== "done") { endSounded = "done"; }
    }
  }

  // ---- The desks along the bottom --------------------------------------------------------------------
  function drawDesks(s) {
    const box = $("desks");
    const seats = s.started ? s.order.concat(s.hunter != null ? [s.hunter] : []) : s.seats.map((_, i) => i);
    const items = seats.map(i => {
      const r = (s.res || {})[i] || {};
      const isH = s.started && i === s.hunter;
      const now = s.started && !s.over && s.contestant === i && s.cur < s.order.length && !s.final;
      let status = "";
      if (isH) status = "Hunter";
      else if (r.out === "home") status = `Home · ${money(r.prize)}`;
      else if (r.out === "caught") status = "Caught";
      else if (r.took) status = `Playing for ${money(r.prize)}`;
      else if ((s.cash || {})[i] != null) status = `Banked ${money(s.cash[i])}`;
      else if (s.started) status = s.order.indexOf(i) > s.cur ? "Waiting" : "";
      const inFinal = s.final && s.final.team.includes(i);
      const cls = ["hx-desk", isH ? "hunter" : "", now ? "now" : "", r.out || "", inFinal ? "final" : "", i === s.mySeat ? "me" : ""].join(" ");
      return `<div class="${cls}" style="--av:${AceFX.color(i)}">${AceFX.avatar(name(s, i), i).outerHTML}
          <b>${esc(name(s, i))}${i === s.mySeat ? " (you)" : ""}</b><small>${esc(status)}</small></div>`;
    });
    if (s.started && s.hunter == null) {
      items.push(`<div class="hx-desk hunter ai">${hunterFace(s)}<b>${esc(s.hunterName)}</b><small>Hunter</small></div>`);
    }
    const html = items.join("");
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }

  // ---- The Hunter's trash talk -----------------------------------------------------------------------
  function drawLine(s) {
    if (!s.line || s.line.n === lineSeen) return;
    const first = lineSeen === 0 && !s.line.fresh;
    lineSeen = s.line.n;
    if (first && s.phase !== "cash") return;
    const old = document.querySelector(".hx-say");
    if (old) old.remove();
    const say = document.createElement("div");
    say.className = "hx-say";
    say.innerHTML = `${hunterFace(s)}<p><b>${esc(s.hunterName)}</b>${esc(s.line.text)}</p>`;
    $("studio").appendChild(say);
    setTimeout(() => say.classList.add("out"), 5200);
    setTimeout(() => say.remove(), 5800);
  }

  // ---- Main render -----------------------------------------------------------------------------------
  const PHASE_NAMES = {
    cash: "Cash Builder", cash_end: "Cash Builder", hunter_offer: "The offer", offer: "The offer",
    h2h: "Head to head", h2h_reveal: "Head to head", h2h_move: "Head to head", h2h_end: "Head to head",
    final_intro: "Final Hunt", final: "Final Hunt", final_break: "Final Hunt", final_hunt: "Final Hunt",
    pushback: "Final Hunt", done: "That's the show",
  };

  function render(s, a) {
    if (window.AceShowbook) AceShowbook.update(s);
    api = a;
    latest = s;
    const phase = s.started ? s.phase : "lobby";
    document.body.dataset.phase = phase;
    document.body.classList.toggle("hx-hunter-me", isHunter(s));

    $("phaseTag").textContent = s.started ? (s.over && !s.final ? "Game over" : PHASE_NAMES[phase] || "") +
      (s.started && s.order && !s.final && s.cur < s.order.length ? ` · Contestant ${s.cur + 1} of ${s.order.length}` : "") : "Lobby";
    const pot = s.final ? s.final.pot : potNow(s);
    $("potTag").innerHTML = s.started ? `<small>Pot</small><b>${money(pot)}</b>` : "";

    // Side: the board until the Final, then the tower.
    if (s.final && phase !== "final_intro") placeTower(s);
    else placeBoard(s);

    if (!s.started) screenLobby(s);
    else if (s.over) screenDone(s);
    else if (phase === "cash") screenCash(s);
    else if (phase === "cash_end") screenCashEnd(s);
    else if (phase === "hunter_offer") screenHunterOffer(s);
    else if (phase === "offer") screenOffer(s);
    else if (phase === "h2h" || phase === "h2h_reveal" || phase === "h2h_move") screenH2H(s);
    else if (phase === "h2h_end") screenH2HEnd(s);
    else if (phase === "final_intro") screenFinalIntro(s);
    else if (phase === "final") screenFinal(s, false);
    else if (phase === "final_break") screenBreak(s);
    else if (phase === "final_hunt") screenFinal(s, true);
    else if (phase === "pushback") screenPushback(s);

    drawDesks(s);
    if (s.started) drawLine(s);

    if (!s.started) {
      api.status("ACE Hunted", "Build your cash, outrun the Hunter, then beat them in the Final Hunt.");
    } else if (s.over) {
      api.status(s.final && s.final.result === "team" ? "The team wins!" : "The Hunter wins", s.result, "win");
    } else {
      const who = s.contestant != null && !s.final ? name(s, s.contestant) : "The team";
      api.status(PHASE_NAMES[phase] || "ACE Hunted", s.final ? (phase === "final_hunt" || phase === "pushback" ? `${s.hunterName} is chasing ${s.final.steps}` : `Playing for ${money(s.final.pot)}`) : `${who} is up`, myMove(s) ? "go" : "");
    }
    api.hint("");
  }

  function myMove(s) {
    if (!s.started || s.over) return false;
    const p = s.picks || {};
    switch (s.phase) {
      case "cash": return s.cb && s.cb.seat === s.mySeat;
      case "offer": return s.contestant === s.mySeat;
      case "hunter_offer": return isHunter(s);
      case "h2h": return (s.board.seat === s.mySeat || isHunter(s)) && p.mine == null;
      case "final": case "pushback": return onTeam(s);
      case "final_hunt": return isHunter(s);
      default: return false;
    }
  }

  AceRoom.start({
    game: "hunted",
    title: "ACE Hunted",
    blurb: "A quiz game show. Build your cash against the clock, race the Hunter down the board, then team up for the Final Hunt. The Hunter is the computer or one of you. 1 to 4 contestants.",
    players: "1 to 4 contestants, plus a player Hunter if you like. Bots welcome.",
    canSkip: true,
    options: [
      { key: "hunter", label: "Who hunts", choices: [["ai", "The computer is the Hunter"], ["player", "A player is the Hunter"]] },
      { key: "level", label: "Computer Hunter", choices: [["wolf", "The Wolf (tough)"], ["fox", "The Fox (friendlier)"], ["viper", "The Viper (ruthless)"]] },
      { key: "cash", label: "Cash Builder", choices: [["60", "60 seconds"], ["45", "45 seconds"], ["90", "90 seconds"]] },
      { key: "final", label: "Final Hunt", choices: [["120", "2 minutes"], ["90", "90 seconds"], ["150", "2 minutes 30"]] },
    ],
    myTurn: myMove,
    iWon: s => !!(s.final && (s.final.result === "team" ? s.final.team.includes(s.mySeat) : s.final.result === "hunter" && isHunter(s))),
    seatTag: (i, s) => {
      if (!s.started) return s.volunteer && s.seats[i] && s.seats[i].id === s.volunteer ? "wants to hunt" : "";
      if (i === s.hunter) return "Hunter";
      const r = (s.res || {})[i];
      return r && r.out ? (r.out === "home" ? "home" : "caught") : "";
    },
    rules: `<ol>
      <li><b>Cash Builder.</b> One contestant at a time answers quick-fire questions against the clock. Every right answer is £1,000. A wrong answer takes 5 seconds off the clock, so <b>pass</b> if you're not sure.</li>
      <li><b>The offer.</b> Play for your Cash Builder money from 3 steps ahead of the Hunter, take the Hunter's <b>high offer</b> and start a step closer, or the <b>low offer</b> and start a step further away.</li>
      <li><b>Head to head.</b> You and the Hunter answer the same question. A right answer moves you one step down the board. Reach <b>home</b> and the money goes in the team pot. If the Hunter lands on your step, you're <b>caught</b>.</li>
      <li><b>The Final Hunt.</b> Everyone who got home plays together, one step head start each. Every right answer in the time is a step (first tap from the team counts). Wrong answers cost 5 seconds, passing costs nothing. Then the Hunter gets the same time to catch the total. When the Hunter misses, the clock stops and the team can <b>push them back</b> a step by getting it right.</li>
      <li>If nobody gets home, everyone plays the Final for £10,000 with no head start.</li>
      <li>The Hunter is the computer (The Fox, The Wolf or The Viper) or a player. With a player Hunter, tap <b>I'll be the Hunter</b> in the lobby, or one is picked at random.</li>
    </ol>`,
    render,
  });
})();
