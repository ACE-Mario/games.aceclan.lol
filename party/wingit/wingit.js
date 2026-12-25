// ACE Winging It, online. The server (server/games/wingit.py) deals the titles and slides, runs the clock and
// keeps the next slide away from the presenter. This page draws whatever the current phase needs: the writing
// form, the title pick, the slide everyone sees (with the presenter's Next button, the assistant's three
// choices for what comes next, or the audience's reaction buttons), the scoring, and the results.
// Talking happens out loud: on the Discord call, or the page's own voice chat (the Voice button, built on
// ACE Senseless's WebRTC voice with everyone in one room).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MAX_TITLE = 80, MAX_LINE = 60;
  const TIMED = ["prep", "pick", "talk", "rate"];
  const REACT = { clap: ["👏", "Clap"], laugh: ["😂", "Ha!"], wow: ["😮", "Wow"], huh: ["🤨", "Huh?"] };
  const THEMES = ["paper", "night", "mint", "sun"];
  let api = null, send = null, socket = null, state = null, deadline = 0, timer = 0, lastSecond = null;
  let built = "", clockMax = 1, clockKey = "", shown = {}, lastSlide = "";

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);
  const avatar = (s, id, name, extra) => AceFX.avatar(name, Math.max(0, seatOf(s, id)), extra || "sm").outerHTML;
  const theme = s => THEMES[Math.max(0, s.ti || 0) % THEMES.length];

  // ---- Clock --------------------------------------------------------------------------------------------
  function tickClock() {
    const s = state, clock = $("wiClock"), bar = $("wiBar");
    const timed = s && s.started && !s.over && TIMED.includes(s.phase);
    clock.classList.toggle("off", !timed);
    bar.parentNode.classList.toggle("off", !timed);
    if (!timed) return;
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const key = `${s.phase}/${s.ti}`;
    if (key !== clockKey) { clockKey = key; clockMax = Math.max(left, 1); }
    clockMax = Math.max(clockMax, left);
    clock.firstElementChild.textContent = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : sec;
    bar.style.width = (100 * Math.min(1, left / clockMax)) + "%";
    const low = left < (s.phase === "talk" ? 15 : 8) && left > 0;
    clock.classList.toggle("low", low);
    bar.classList.toggle("low", low);
    const wrap = document.querySelector(".wi-wrapup");
    if (wrap) wrap.hidden = !(low && s.phase === "talk");
    if (low && sec !== lastSecond && s.phase === "talk" && s.talk && s.talk.role === "presenter") AceFX.sound("tick");
    lastSecond = sec;
  }

  // ---- A slide --------------------------------------------------------------------------------------------
  // size: "big" (the screen everyone watches) or "thumb" (the assistant's choices, the recap strip)
  function chart(c) {
    const max = Math.max(...c.bars.map(b => b[1]), 1);
    if (c.pie) {
      const total = c.bars.reduce((a, b) => a + b[1], 0) || 1;
      let at = 0;
      const stops = c.bars.map((b, i) => { const from = at; at += 360 * b[1] / total; return `var(--c${i}) ${from}deg ${at}deg`; }).join(",");
      return `<div class="wi-pie"><span class="wi-piedisc" style="background:conic-gradient(${stops})"></span>
          <ul>${c.bars.map((b, i) => `<li><i style="background:var(--c${i})"></i>${esc(b[0])} <b>${Math.round(100 * b[1] / total)}%</b></li>`).join("")}</ul></div>`;
    }
    return `<div class="wi-bars n${c.bars.length}">${c.bars.map((b, i) => `<span class="wi-barcol">
        <span class="wi-barval">${b[1]}</span><span class="wi-barfill" style="height:${Math.max(4, 100 * b[1] / max)}%;background:var(--c${i})"></span>
        <span class="wi-barlab">${esc(b[0])}</span></span>`).join("")}</div>`;
  }

  function slideHtml(s, sl, size, n) {
    if (!sl) return `<div class="wi-slide ${size} t-${theme(s)} blank"></div>`;
    const t = s.talk || {};
    let inner;
    if (sl.k === "title") {
      inner = `<p class="wi-kick">ACE Clan presents</p><h3 class="wi-stitle">${esc(sl.text)}</h3>
        <p class="wi-sby">${esc(t.presenterName || "")}</p>`;
    } else if (sl.k === "photo") {
      inner = `<img class="wi-photo" src="../context/pictures/${encodeURIComponent(sl.file)}" alt="${esc(sl.alt)}" draggable="false">
        ${size === "big" && sl.by ? `<a class="wi-credit" href="../context/pictures/credits.html" target="_blank" rel="noopener">Photo: ${esc(sl.by)}, CC BY 2.0</a>` : ""}`;
    } else if (sl.k === "line") {
      inner = `<p class="wi-line">${esc(sl.text)}</p>`;
    } else {
      inner = `<p class="wi-ctitle">${esc(sl.title)}</p>${chart(sl)}`;
    }
    const foot = size === "big" && sl.k !== "photo" ? `<span class="wi-sfoot"><b>ACE</b> · ${esc(t.presenterName || "")}${n ? ` · ${n}` : ""}</span>` : "";
    return `<div class="wi-slide ${size} k-${sl.k} t-${theme(s)}">${inner}${foot}</div>`;
  }

  // ---- Lobby ----------------------------------------------------------------------------------------------
  function lobby(s) {
    if (built === "lobby") return;
    built = "lobby";
    const fake = { ti: 1, talk: { presenterName: "You, somehow" } };
    $("wiBody").innerHTML = `<div class="wi-title">
        <p class="wi-kicker">ACE Clan presents</p>
        <h2>Winging <b>It</b></h2>
        <p class="wi-tagline">Give a talk you've never seen. A friend picks the slides.</p>
      </div>
      <div class="wi-how">
        <ol>
          <li><b>Present.</b> You get a talk title and a clock. Talk out loud, on the call, and press Next when you're ready for a slide.</li>
          <li><b>Assist.</b> When it's your turn to help, you pick every next slide from three surprises: a photo, a line of text or a chart. The presenter never sees it coming.</li>
          <li><b>Watch.</b> Everyone else taps reactions, then scores the talk and the slides out of five.</li>
        </ol>
        ${slideHtml(fake, { k: "chart", title: "How the talk is going", bars: [["Confidence", 90], ["Facts", 6], ["Slides that make sense", 14]] }, "big", 4)}
      </div>`;
  }

  function between(s) {
    const key = `b/${s.phase}/${s.ti}`;
    if (built === key) return;
    built = key;
    $("wiBody").innerHTML = `<div class="wi-title">
        <p class="wi-kicker">Get ready</p>
        <h2>Winging <b>It</b></h2>
        <p class="wi-tagline">${s.of ? `${s.of} talks` : "Everyone gives a talk"}, ${s.limit >= 120 ? s.limit / 60 + " minutes" : s.limit + " seconds"} each.</p>
        <p class="wi-note">Be on the call (or press Voice). The talking is the whole game.</p>
      </div>`;
  }

  // ---- Prep: two titles and two text slides ---------------------------------------------------------------
  function writers(s) {
    return `<div class="wi-writers">${s.board.filter(r => r.playing).map(r =>
      AceFX.avatar(r.name, Math.max(0, seatOf(s, r.id)), r.todo ? "busy" : "done").outerHTML).join("")}</div>`;
  }

  function prep(s) {
    const body = $("wiBody"), m = s.mine, P = s.prompts || {};
    const key = `p/${m ? 1 : 0}`;
    if (built !== key) {
      built = key;
      if (!m) {
        body.innerHTML = `<div class="wi-wait"><p class="wi-big">Everyone's writing…</p><div id="wiWriters"></div></div>`;
      } else {
        const field = (cls, i, max, ph) => `<input class="${cls}" data-i="${i}" maxlength="${max}" placeholder="${esc(ph)}">`;
        body.innerHTML = `<form class="wi-write" autocomplete="off">
            <p class="wi-kicker">Write for the others</p>
            <label class="wi-lab">${esc(P.title)}</label>
            ${Array.from({ length: s.perTitle }, (_, i) => field("wi-t", i, MAX_TITLE, i ? "Another talk title" : P.title_eg)).join("")}
            <label class="wi-lab">${esc(P.line)}</label>
            ${Array.from({ length: s.perLine }, (_, i) => field("wi-l", i, MAX_LINE, i ? "Another text slide" : P.line_eg)).join("")}
            <div class="wi-foot"><span class="wi-sent"></span>
              <button class="link-btn wi-pick" type="button" title="Stock titles and slides for anything left empty">Fill the rest for me</button>
              <button class="btn primary" type="submit">Send</button></div>
            <div id="wiWriters"></div>
          </form>`;
        const form = body.querySelector("form");
        form.querySelectorAll(".wi-t").forEach((x, i) => { x.value = m.safe ? "" : m.titles[i] || ""; });
        form.querySelectorAll(".wi-l").forEach((x, i) => { x.value = m.safe ? "" : m.lines[i] || ""; });
        form.addEventListener("submit", e => {
          e.preventDefault();
          const titles = [...form.querySelectorAll(".wi-t")].map(x => x.value.trim()).filter(Boolean);
          const lines = [...form.querySelectorAll(".wi-l")].map(x => x.value.trim()).filter(Boolean);
          if (!titles.length && !lines.length) { form.querySelector(".wi-t").focus(); return; }
          send("write", { titles, lines });
          AceFX.sound("chip");
        });
        form.querySelector(".wi-pick").addEventListener("click", () => {
          const titles = [...form.querySelectorAll(".wi-t")].map(x => x.value.trim()).filter(Boolean);
          const lines = [...form.querySelectorAll(".wi-l")].map(x => x.value.trim()).filter(Boolean);
          if (titles.length || lines.length) send("write", { titles, lines });
          setTimeout(() => send("pick_for_me", {}), titles.length || lines.length ? 150 : 0);
        });
        if (!matchMedia("(pointer: coarse)").matches) form.querySelector(".wi-t").focus();
      }
    }
    const sent = body.querySelector(".wi-sent");
    if (sent && m) {
      const n = m.titles.length + m.lines.length, all = s.perTitle + s.perLine;
      sent.innerHTML = m.safe ? "Done. We filled in the gaps." : n ? `Sent ${n} of ${all}.${n < all ? " Send the rest, or let us fill them." : " You can still change them."}` : "";
    }
    const w = $("wiWriters");
    if (w) w.innerHTML = writers(s);
  }

  // ---- Pick: the presenter chooses a title -------------------------------------------------------------
  function offerRow(s, t) {
    return `<div class="wi-offer" role="group" aria-label="Pick the next slide">${(t.offer || []).map((o, i) =>
      `<button type="button" class="wi-opt${t.queued === i ? " on" : ""}" data-i="${i}">${slideHtml(s, o, "thumb")}
        <span class="wi-optlab"><kbd>${i + 1}</kbd>${{ photo: "Photo", line: "Text", chart: "Chart" }[o.k] || ""}${t.queued === i ? " · up next" : ""}</span></button>`).join("")}</div>`;
  }
  function wireOffer(body) {
    body.querySelectorAll(".wi-opt").forEach(b => b.addEventListener("click", () => { send("queue", { i: +b.dataset.i }); AceFX.sound("chip"); }));
  }

  function pick(s) {
    const t = s.talk, body = $("wiBody");
    const key = `k/${s.ti}/${t.role}/${t.queued}/${t.title || ""}`;
    if (built === key) return;
    built = key;
    if (t.role === "presenter") {
      body.innerHTML = `<div class="wi-pickt">
          <p class="wi-kicker">You're presenting · pick your talk</p>
          <div class="wi-titles">${(t.choices || []).map((c, i) => `<button type="button" class="wi-tbtn" data-i="${i}">${esc(c)}</button>`).join("")}</div>
          <p class="wi-note"><b>${esc(t.assistantName)}</b> is picking your slides. You won't see any of them before they land.</p>
        </div>`;
      body.querySelectorAll(".wi-tbtn").forEach(b => b.addEventListener("click", () => { send("title", { i: +b.dataset.i }); AceFX.sound("chip"); }));
    } else if (t.role === "assistant") {
      body.innerHTML = `<div class="wi-assist">
          <p class="wi-kicker">You're the assistant</p>
          <p class="wi-big">${esc(t.presenterName)} is picking a talk. Line up their first slide.</p>
          ${offerRow(s, t)}
          <p class="wi-note">Every time they press Next, the slide you picked goes up. Pick nothing and it's random.</p>
        </div>`;
      wireOffer(body);
    } else {
      body.innerHTML = `<div class="wi-wait">
          <p class="wi-kicker">Talk ${s.ti + 1} of ${s.of}</p>
          <p class="wi-big">${avatar(s, t.presenter, t.presenterName, "")} ${esc(t.presenterName)} is picking a talk</p>
          <p class="wi-note">${esc(t.assistantName)} is on slides. Get ready to react.</p>
        </div>`;
    }
  }

  // ---- Talk -----------------------------------------------------------------------------------------------
  function talk(s) {
    const t = s.talk, body = $("wiBody");
    const key = `t/${s.ti}/${t.role}`;
    if (built !== key) {
      built = key;
      lastSlide = "";
      const under = t.role === "presenter"
        ? `<div class="wi-ctrl">
            <span class="wi-count"></span>
            <button class="btn primary wi-next" type="button">Next slide <kbd>Space</kbd></button>
            <button class="link-btn wi-finish" type="button">Wrap up</button>
          </div>`
        : t.role === "assistant" ? `<div class="wi-assistbox"><p class="wi-kicker">Up next · you pick <span class="wi-keys">keys 1 2 3</span></p><div id="wiOffer"></div></div>`
        : `<div class="wi-reacts" role="group" aria-label="React">${(s.reactions || []).map((k, i) =>
            `<button type="button" class="wi-react" data-k="${k}" title="${REACT[k][1]} (key ${i + 1})"><span aria-hidden="true">${REACT[k][0]}</span><small>${REACT[k][1]}</small><kbd>${i + 1}</kbd></button>`).join("")}</div>`;
      const tag = { presenter: "You're presenting", assistant: "You're on slides", audience: "In the audience" }[t.role] || "";
      body.innerHTML = `<div class="wi-talk as-${t.role}">
          <p class="wi-ttl"><em class="wi-you">${tag}</em><span>${esc(t.title || "")}</span><small>${avatar(s, t.presenter, t.presenterName)} ${esc(t.presenterName)} presenting · slides by ${esc(t.assistantName)}</small></p>
          <div class="wi-screen" id="wiScreen"><div id="wiSlide"></div><div class="wi-floats" id="wiFloats" aria-hidden="true"></div>
            <span class="wi-wrapup" hidden>Wrap it up!</span></div>
          ${under}
        </div>`;
      if (t.role === "presenter") {
        body.querySelector(".wi-next").addEventListener("click", () => send("next", {}));
        body.querySelector(".wi-finish").addEventListener("click", () => send("finish", {}));
      } else if (t.role === "audience") {
        body.querySelectorAll(".wi-react").forEach(b => b.addEventListener("click", () => {
          react(b.dataset.k);
          b.classList.remove("hit"); void b.offsetWidth; b.classList.add("hit");
        }));
      }
    }
    const sk = `${s.ti}/${t.n}`;
    if (sk !== lastSlide) {
      lastSlide = sk;
      $("wiSlide").innerHTML = slideHtml(s, t.slide, "big", t.n > 1 ? t.n : 0);
      $("wiSlide").firstElementChild.classList.add(t.n > 1 ? "next" : "pop");
      if (t.n > 1) AceFX.sound("flip");
    }
    if (t.role === "presenter") {
      body.querySelector(".wi-count").textContent = `Slide ${t.n} of up to ${s.maxSlides}`;
      body.querySelector(".wi-next").disabled = t.n >= s.maxSlides;
      body.querySelector(".wi-finish").disabled = t.n < s.minFinish;
    } else if (t.role === "assistant") {
      const box = $("wiOffer"), ok = `${s.ti}/${t.n}/${t.queued}`;
      if (box.dataset.k !== ok) { box.dataset.k = ok; box.innerHTML = offerRow(s, t); wireOffer(box); }
    }
  }

  function react(k) {
    if (!socket || !state || state.phase !== "talk") return;
    socket.emit("live", { t: "react", k });
    floatUp(k, state.you);
  }
  function floatUp(k, from) {
    const box = $("wiFloats");
    if (!box || !REACT[k]) return;
    const el = document.createElement("span");
    el.className = "wi-float" + (from === (state && state.you) ? " me" : "");
    el.textContent = REACT[k][0];
    el.style.left = (8 + Math.random() * 84) + "%";
    el.style.setProperty("--dx", (Math.random() * 40 - 20) + "px");
    box.appendChild(el);
    setTimeout(() => el.remove(), 2200);
    while (box.children.length > 40) box.firstChild.remove();
  }

  // Keys: the presenter's Space / Right / Page Down (a clicker) for the next slide; the assistant's 1 2 3 to line one
  // up; the audience's 1 to 4 for a reaction (held keys don't repeat, so nobody floods the screen).
  addEventListener("keydown", e => {
    const s = state;
    if (!s || s.phase !== "talk" || !s.talk || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (document.querySelector(".wi-replay")) return;
    const role = s.talk.role, n = +e.key;
    if (role === "presenter") {
      if (e.key === " " || e.key === "ArrowRight" || e.key === "PageDown" || e.key === "Enter") { e.preventDefault(); if (!e.repeat) send("next", {}); }
    } else if (role === "assistant" && n >= 1 && n <= (s.talk.offer || []).length) {
      e.preventDefault();
      if (!e.repeat && s.talk.queued !== n - 1) { send("queue", { i: n - 1 }); AceFX.sound("chip"); }
    } else if (role === "audience" && n >= 1 && n <= (s.reactions || []).length) {
      e.preventDefault();
      if (!e.repeat) {
        react(s.reactions[n - 1]);
        const b = document.querySelector(`.wi-react[data-k="${s.reactions[n - 1]}"]`);
        if (b) { b.classList.remove("hit"); void b.offsetWidth; b.classList.add("hit"); }
      }
    }
  });

  // ---- Rate -----------------------------------------------------------------------------------------------
  const stars = (n, max = 5) => Array.from({ length: max }, (_, i) => `<span class="${i < Math.round(n || 0) ? "on" : ""}">★</span>`).join("");
  function strip(s, deck) {
    return `<div class="wi-strip">${(deck || []).map((d, i) => `<span class="wi-stripcell">${slideHtml(s, d, "thumb")}${d && d.auto ? '<small>random</small>' : ""}<b>${i + 1}</b></span>`).join("")}</div>`;
  }

  function rate(s) {
    const t = s.talk, body = $("wiBody"), my = t.myRate || {};
    const key = `r/${s.ti}/${my.talk || 0}/${my.slides || 0}/${t.canRate ? 1 : 0}`;
    if (built !== key) {
      built = key;
      const row = (k, label, sub) => `<div class="wi-rate" data-k="${k}"><span class="wi-ratelab"><b>${label}</b><small>${sub}</small></span>
          <span class="wi-starbtns">${[1, 2, 3, 4, 5].map(v => `<button type="button" data-v="${v}" class="${v <= (my[k] || 0) ? "on" : ""}" aria-label="${v} of 5">★</button>`).join("")}</span></div>`;
      body.innerHTML = `<div class="wi-rating">
          <p class="wi-kicker">${esc(t.title || "")}</p>
          ${t.canRate ? `${row("talk", `${esc(t.presenterName)}'s talk`, "How convincing was it?")}
            ${row("slides", `${esc(t.assistantName)}'s slides`, "How well (or badly) did they pick?")}`
            : `<p class="wi-big">${t.role === "audience" ? "The audience is scoring this one." : "The audience is scoring you…"}</p>`}
          ${strip(s, t.deck)}
          <p class="wi-note" id="wiRateNote"></p>
        </div>`;
      body.querySelectorAll(".wi-rate").forEach(r => r.querySelectorAll("button").forEach(b =>
        b.addEventListener("click", () => { send("rate", { [r.dataset.k]: +b.dataset.v }); AceFX.sound("chip"); })));
    }
    $("wiRateNote").textContent = `${t.rated} of ${t.raters} scored.`;
  }

  // ---- Review + final --------------------------------------------------------------------------------------
  function review(s) {
    const t = s.talk, r = t.res || {};
    const key = `v/${s.ti}`;
    if (built === key) return;
    built = key;
    const reacts = t.reacts || {};
    $("wiBody").innerHTML = `<div class="wi-review">
        <p class="wi-kicker">${esc(t.title || "")}</p>
        <div class="wi-marks">
          <div class="wi-mark">${avatar(s, t.presenter, t.presenterName, "")}<b>${esc(t.presenterName)}</b><small>presented</small>
            <span class="wi-stars">${stars(r.talk)}</span><span class="wi-avg">${r.talk != null ? r.talk.toFixed(1) : "–"}</span>
            <span class="wi-pts">+${r.presenterPts || 0}</span></div>
          <div class="wi-mark">${avatar(s, t.assistant, t.assistantName, "")}<b>${esc(t.assistantName)}</b><small>picked the slides</small>
            <span class="wi-stars">${stars(r.slides)}</span><span class="wi-avg">${r.slides != null ? r.slides.toFixed(1) : "–"}</span>
            <span class="wi-pts">+${r.assistantPts || 0}</span></div>
        </div>
        <p class="wi-reactline">${Object.keys(REACT).map(k => `<span>${REACT[k][0]} <b>${reacts[k] || 0}</b></span>`).join("")}</p>
        ${strip(s, t.deck)}
        <p class="wi-note">${s.ti + 1 < s.of ? "Next talk coming up." : "That was the last talk."}</p>
      </div>`;
    AceFX.sound("chime");
    if ((r.talk || 0) >= 4.5 && t.presenter === s.you) AceFX.confetti(70);
  }

  function final(s) {
    if (built === "done") return;
    built = "done";
    const win = s.board.filter(r => (s.winners || []).includes(r.id));
    const talks = s.talks || [];
    const best = k => talks.filter(x => x[k] != null).sort((a, b) => b[k] - a[k])[0];
    const bt = best("talk"), bs = best("slides"), br = talks.slice().sort((a, b) => b.reacts.clap + b.reacts.laugh + b.reacts.wow + b.reacts.huh - (a.reacts.clap + a.reacts.laugh + a.reacts.wow + a.reacts.huh))[0];
    const sum = x => Object.values(x.reacts || {}).reduce((a, b) => a + b, 0);
    const award = (label, who, what) => `<div class="wi-award"><small>${label}</small><b>${esc(who)}</b><span>${what}</span></div>`;
    $("wiBody").innerHTML = `<div class="wi-final">
        <p class="wi-kicker">Final scores</p>
        <h2>${esc(win.length > 1 ? win.slice(0, -1).map(r => r.name).join(", ") + " & " + win[win.length - 1].name : (win[0] || {}).name || "Nobody")} <b>${win.length > 1 ? "win" : "wins"}</b></h2>
        <div class="wi-awards">
          ${bt ? award("Best talk", bt.presenterName, `${esc(bt.title)} · ${bt.talk.toFixed(1)}/5`) : ""}
          ${bs ? award("Best slides", bs.assistantName, `for ${esc(bs.presenterName)} · ${bs.slides.toFixed(1)}/5`) : ""}
          ${br && sum(br) ? award("Crowd favourite", br.presenterName, `${sum(br)} reactions`) : ""}
        </div>
        <ol class="wi-talks">${talks.map((x, i) => `<li><button type="button" class="wi-again" data-i="${i}" title="Watch the slides again">
          <b>${esc(x.title)}</b><span>${esc(x.presenterName)}, slides by ${esc(x.assistantName)} · ${(x.deck || []).length} slides</span>
          <span class="wi-stars sm">${stars(x.talk)}</span><span class="wi-play" aria-hidden="true">&#9654;</span></button></li>`).join("")}</ol>
        ${talks.length ? '<p class="wi-note">Tap a talk to watch its slides again.</p>' : ""}
      </div>`;
    $("wiBody").querySelectorAll(".wi-again").forEach(b => b.addEventListener("click", () => replay(s, talks[+b.dataset.i])));
    AceFX.sound("chime");
    if ((s.winners || []).includes(s.you)) AceFX.confetti(90);
  }

  // ---- Watch it again: a finished talk's slides, one at a time (end of the game) ----------------------------
  function replay(s, x) {
    const deck = x.deck || [];
    if (!deck.length) return;
    const fake = { ti: x.ti || 0, talk: { presenterName: x.presenterName } };
    let i = 0, play = null;
    const box = document.createElement("div");
    box.className = "wi-replay";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Watch the slides again");
    box.innerHTML = `<div class="wi-replaybox">
        <p class="wi-ttl"><span>${esc(x.title)}</span><small>${esc(x.presenterName)} presenting · slides by ${esc(x.assistantName)}</small></p>
        <div class="wi-screen"><div class="wi-rslide"></div></div>
        <div class="wi-ctrl"><button class="btn wi-rprev" type="button" aria-label="Back">&#8592;</button>
          <span class="wi-count"></span>
          <button class="btn wi-rplay" type="button">Play</button>
          <button class="btn wi-rnext" type="button" aria-label="Next">&#8594;</button>
          <button class="link-btn wi-rclose" type="button">Close</button></div>
      </div>`;
    const q = c => box.querySelector(c);
    const show = () => {
      q(".wi-rslide").innerHTML = slideHtml(fake, deck[i], "big", i ? i + 1 : 0);
      q(".wi-rslide").firstElementChild.classList.add("pop");
      q(".wi-count").textContent = `Slide ${i + 1} of ${deck.length}`;
      q(".wi-rprev").disabled = i === 0;
      q(".wi-rnext").disabled = i >= deck.length - 1;
    };
    const stop = () => { clearInterval(play); play = null; q(".wi-rplay").textContent = "Play"; };
    const go = d => { i = Math.max(0, Math.min(deck.length - 1, i + d)); show(); if (i >= deck.length - 1) stop(); };
    const close = () => { stop(); document.removeEventListener("keydown", keys, true); box.remove(); };
    const keys = e => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); go(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    };
    q(".wi-rprev").addEventListener("click", () => { stop(); go(-1); });
    q(".wi-rnext").addEventListener("click", () => { stop(); go(1); });
    q(".wi-rclose").addEventListener("click", close);
    q(".wi-rplay").addEventListener("click", () => {
      if (play) return stop();
      if (i >= deck.length - 1) i = -1, go(1);
      q(".wi-rplay").textContent = "Pause";
      play = setInterval(() => go(1), 3500);
    });
    box.addEventListener("click", e => { if (e.target === box) close(); });
    document.addEventListener("keydown", keys, true);
    document.body.appendChild(box);
    show();
    q(".wi-rplay").focus();
  }

  // ---- Scores ---------------------------------------------------------------------------------------------
  function board(s) {
    const box = $("wiBoard");
    const before = AceFX.snap(box);
    const rows = s.started ? s.board : s.players.filter(p => p.role === "player").map(p => ({ id: p.id, name: p.name, score: 0, online: p.online }));
    box.innerHTML = rows.length ? "" : '<li class="muted">Nobody has a seat yet.</li>';
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      li.dataset.key = r.id;
      li.className = (r.id === s.you ? "me " : "") + (r.online === false ? "away " : "") + ((s.winners || []).includes(r.id) ? "winner " : "")
        + (s.phase === "prep" && r.playing ? (r.todo ? "busy " : "done ") : "") + (r.role ? "r-" + r.role : "");
      li.innerHTML = `${s.started ? `<span class="wi-rank">${i + 1}</span>` : ""}${avatar(s, r.id, r.name, "")}
        <span class="wi-name">${esc(r.name)}</span>${r.role ? `<span class="wi-role">${r.role === "presenter" ? "On stage" : "Slides"}</span>` : ""}
        <span class="wi-score"></span>${r.gained ? `<span class="wi-gain">+${r.gained}</span>` : ""}`;
      const pts = li.querySelector(".wi-score"), was = shown[r.id] ?? r.score;
      if (was !== r.score) AceFX.countUp(pts, was, r.score); else pts.textContent = r.score;
      shown[r.id] = r.score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shown = {};
  }

  // ---- Page voice: everyone in one room, no distance (Senseless's WebRTC voice) ------------------------------
  let voice = null, voiceLoop = 0;
  const voiceBtn = $("wiVoice");
  function voiceUi(mode) {
    voiceBtn.textContent = { mic: "Mic on", muted: "Mic muted", listen: "Listening", nomic: "Listening", off: "Voice failed", wait: "Starting…" }[mode] || "Join voice";
    voiceBtn.classList.toggle("on", mode === "mic");
    voiceBtn.classList.toggle("muted", mode === "muted");
  }
  async function startVoice() {
    if (voice || !socket || !state) return;
    voiceUi("wait");
    try {
      const { Voice } = await import("../senseless/voice.js?v=20261224a");
      voice = new Voice({ myId: state.you, role: state.spectating ? "mute" : "speaker", roleOf: () => "", signal: (to, d) => socket.emit("live", { t: "rtc", to, d }) });
      voiceUi(await voice.start());
      syncVoice();
      // offers sent to us before we switched voice on were dropped: say hello so everyone already on calls again
      voice.hello((state.players || []).filter(p => p.id !== state.you && p.online !== false && !p.bot && !p.spectator).map(p => p.id));
      let last = performance.now();
      const loop = now => {
        if (!voice) return;
        voice.update({ x: 0, z: 0, yaw: 0 }, () => ({ x: 0, z: -1 }), Math.min(0.1, (now - last) / 1000));
        last = now;
        speaking();
        voiceLoop = requestAnimationFrame(loop);
      };
      voiceLoop = requestAnimationFrame(loop);
    } catch (e) {
      console.warn("Winging It voice:", e);
      voice = null;
      voiceUi("off");
    }
  }
  function syncVoice() {
    if (!voice || !state) return;
    voice.sync((state.players || []).filter(p => p.id !== state.you && p.online !== false && !p.bot && !p.spectator).map(p => p.id));
  }
  function speaking() {
    const t = state && state.talk, scr = $("wiScreen");
    if (!scr || !t) return;
    const lv = t.presenter === state.you ? voice.level : voice.levelOf(t.presenter);
    scr.style.setProperty("--talk", Math.min(1, lv * 1.5).toFixed(2));
  }
  voiceBtn.addEventListener("click", () => {
    if (!voice) startVoice();
    else if (voice.stream) { voice.setMuted(!voice.muted); voiceUi(voice.muted ? "muted" : "mic"); }
  });
  function onLive(m) {
    if (!m) return;
    if (m.t === "rtc" && voice) voice.onSignal(m.from, m.d);
    else if (m.t === "react") floatUp(m.k, m.from);
  }

  // ---- Page -----------------------------------------------------------------------------------------------
  function render(s) {
    const was = state && state.phase;
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    const ph = s.phase, seated = api.me.role === "player", t = s.talk;
    voiceBtn.hidden = !socket || s.spectating;
    syncVoice();

    $("wiRound").textContent = !s.started ? "Lobby" : s.over ? "Final scores" : ph === "ready" ? "Get ready"
      : ph === "prep" ? "Writing" : `Talk ${s.ti + 1} of ${s.of}`;
    document.body.classList.toggle("wi-live", ph === "talk");

    if (!s.started) lobby(s);
    else if (s.over) final(s);
    else if (ph === "prep") prep(s);
    else if (ph === "pick" && t) pick(s);
    else if (ph === "talk" && t) talk(s);
    else if (ph === "rate" && t) rate(s);
    else if (ph === "review" && t) review(s);
    else between(s);
    if (was !== ph && (ph === "prep" || ph === "talk" || ph === "rate")) AceFX.sound("ding");
    board(s);

    const role = t ? t.role : "";
    if (!s.started) {
      api.status("Lobby", "Give a talk you've never seen. 3 to 8 players.");
      api.hint(seated ? "You've got a seat. Waiting for the leader to start." : "Take a seat in the Players panel to play, or just watch.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another game." : "Waiting for the leader to start another game.");
    } else if (ph === "prep") {
      api.status("Writing", "Titles and slides for everyone else", "go");
      api.hint(!s.mine ? "Sit back. Your talk comes at the end." : s.mine.safe || s.mine.titles.length + s.mine.lines.length >= s.perTitle + s.perLine
        ? "Sent. You can still change it until time's up." : "Write two talk titles and two text slides.", s.mine ? "go" : "");
    } else if (ph === "pick") {
      api.status(role === "presenter" ? "Pick your talk" : role === "assistant" ? "Line up a slide" : "Next talk", t.presenterName, role === "audience" ? "" : "go");
      api.hint(role === "presenter" ? "Pick a title. You'll talk about it for " + s.limit + " seconds." : role === "assistant" ? "Pick their first slide." : "");
    } else if (ph === "talk") {
      api.status(role === "presenter" ? "You're on" : role === "assistant" ? "You're on slides" : "Talk", t.title || "", role === "audience" ? "" : "go");
      api.hint(role === "presenter" ? "Talk out loud. Space or Next for a slide. You haven't seen any of them." : role === "assistant" ? "Keep picking the next slide." : "Tap to react.", role === "audience" ? "" : "go");
    } else if (ph === "rate") {
      api.status("Score it", t.title || "", t.canRate ? "go" : "");
      api.hint(t.canRate ? "Score the talk and the slides out of five." : "");
    } else {
      api.status(ph === "ready" ? "Get ready" : "Results", "");
      api.hint("");
    }
    tickClock();
  }

  AceRoom.start({
    game: "wingit",
    title: "ACE Winging It",
    blurb: "Give a talk you've never seen, out loud, on a title someone else wrote. A friend picks every next slide from three surprises: a photo, a line of text or a very silly chart. Everyone else reacts and scores you.",
    players: "3 to 8 players; anyone watching can react and score too. Best on a voice call.",
    canSkip: true,
    options: [
      { key: "time", label: "Talk length", choices: [["90", "90 second talks"], ["60", "60 seconds"], ["120", "2 minutes"], ["150", "2 and a half minutes"]] },
      { key: "talks", label: "Talks", choices: [["1", "Everyone presents once"], ["2", "Everyone presents twice"]] },
      { key: "write", label: "Writing", choices: [["on", "Everyone writes titles and slides first"], ["off", "Stock titles and slides only"]] },
    ],
    myTurn: s => (s.phase === "prep" && !!s.mine && !s.mine.safe && s.mine.titles.length + s.mine.lines.length < s.perTitle + s.perLine)
      || (s.talk && ((s.phase === "pick" && s.talk.role === "presenter" && !s.talk.title) || (s.phase === "talk" && s.talk.role !== "audience")
      || (s.phase === "rate" && s.talk.canRate && !(s.talk.myRate.talk && s.talk.myRate.slides)))),
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const id = s.seats[i] && s.seats[i].id, r = (s.board || []).find(x => x.id === id);
      return r ? `${r.score} pts` : "";
    },
    rules: `<ol>
      <li><b>Write</b> (if it's on). Everyone writes two talk titles and two text slides. Other people will have to use them.</li>
      <li><b>Present.</b> On your turn you pick one of two titles, then talk about it, out loud, until the clock runs out. Press <b>Next slide</b> (or Space) whenever you want one. You never see a slide before it's up, so make it fit.</li>
      <li><b>Assist.</b> The next player round the table picks your slides. Every time you press Next, the one they picked from three surprises (a stock photo, a line of text, a chart) goes up. If they don't pick, it's random.</li>
      <li><b>Watch.</b> Everyone else taps reactions during the talk, then scores the talk and the slides out of five.</li>
      <li><b>Scoring.</b> The presenter gets 200 for every point of their average score, plus 5 for each reaction (up to 60). The assistant gets 120 for every point of the slides' average. If your title gets picked or your text slide gets shown, you get 50.</li>
      <li>You can wrap up early once you've shown three slides. A talk has up to 12 slides.</li>
      <li>Talk on your Discord call, or press <b>Voice</b> at the top to talk on this page (everyone hears everyone).</li>
    </ol>
    <p class="muted small">Stock titles, text slides and charts live in <code>party/wingit/slides.txt</code>. <a href="../context/pictures/credits.html" target="_blank" rel="noopener">Photo credits</a>.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      if (!socket && a.socket) { socket = a.socket; socket.on("live", onLive); }
      render(s);
    },
  });
})();
