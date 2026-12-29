// ACE Winging It, online. The server (server/games/wingit.py) deals the titles and slides and keeps the next
// slide away from the presenter. This page draws whatever the current phase needs: filling in the title blanks,
// the title pick, the slide everyone sees (with the presenter's Next button, the assistant's two choices for
// what comes next, or the audience's thumbs and the crowd meter), the comments, the review, the awards and
// the results. Every talk is 8 slides: intro, text, photo, text, photo, text, photo, closing (12 with the "Long
// talks" option, and a plot twist slide halfway with the "Plot twist" option). No clock on talks.
// Free play (room option "mode") has no points or awards and no set length: the presenter presses Wrap up
// when they're ready and the closing slide comes next.
// Talking happens out loud: on the Discord call, or the page's own voice chat (the Voice button, built on
// ACE Senseless's WebRTC voice with everyone in one room).
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TIMED = ["prep", "pick", "comment", "awards"];
  const KIND = { title: "Intro", line: "Text", photo: "Photo", chart: "Chart", close: "Closing", quote: "Quote", twist: "Plot twist" };
  // the standard 8-slide talk; the server sends this game's own plan as deckPlan (long talks, plot twist)
  const PLAN = ["title", "line", "photo", "line", "photo", "line", "photo", "close"];
  const planOf = s => (s && Array.isArray(s.deckPlan) && s.deckPlan.length ? s.deckPlan : PLAN);
  const THEMES = ["paper", "night", "mint", "sun"];
  let api = null, send = null, socket = null, state = null, deadline = 0, timer = 0, lastSecond = null;
  let built = "", clockMax = 1, clockKey = "", shown = {}, lastSlide = "", talkStart = 0;

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);
  const avatar = (s, id, name, extra) => AceFX.avatar(name, Math.max(0, seatOf(s, id)), extra || "sm").outerHTML;
  const theme = s => THEMES[Math.max(0, s.ti || 0) % THEMES.length];

  // ---- Clock --------------------------------------------------------------------------------------------
  function tickClock() {
    const s = state, clock = $("wiClock"), bar = $("wiBar");
    const timed = s && s.started && !s.over && TIMED.includes(s.phase);
    const talking = s && s.started && !s.over && s.phase === "talk";
    clock.classList.toggle("off", !timed && !talking);
    clock.classList.toggle("up", talking);
    bar.parentNode.classList.toggle("off", !timed);
    if (talking) {                    // no time limit: the clock just counts how long the talk has run
      const sec = Math.max(0, Math.floor((Date.now() - talkStart) / 1000));
      clock.firstElementChild.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
      clock.classList.remove("low");
      return;
    }
    if (!timed) return;
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const key = `${s.phase}/${s.ti}`;
    if (key !== clockKey) { clockKey = key; clockMax = Math.max(left, 1); }
    clockMax = Math.max(clockMax, left);
    clock.firstElementChild.textContent = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}` : sec;
    bar.style.width = (100 * Math.min(1, left / clockMax)) + "%";
    const low = left < 8 && left > 0;
    clock.classList.toggle("low", low);
    bar.classList.toggle("low", low);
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
    } else if (sl.k === "close") {
      inner = `<p class="wi-kick">In closing</p><p class="wi-line wi-closing">${esc(sl.text)}</p>`;
    } else if (sl.k === "quote") {
      // a famous (made-up) quote: big quote marks, the line, then who said it
      inner = `<p class="wi-quote"><span class="wi-qmark" aria-hidden="true">\u201C</span>${esc(sl.text)}</p>
        <p class="wi-qwho">\u2014 ${esc(sl.who)}</p>`;
    } else if (sl.k === "twist") {
      // the plot twist: the talk is suddenly about something else, and the presenter has to make it fit
      inner = `<p class="wi-kick wi-twistkick">Plot twist</p><p class="wi-line wi-twist">${esc(sl.text)}</p>`;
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
        <p class="wi-tagline">Give a talk you've never seen. A friend behind the scenes picks the slides.</p>
      </div>
      <div class="wi-how">
        <ol>
          <li><b>Fill in the blanks.</b> Everyone finishes three talk titles. Someone else will have to give the talk.</li>
          <li><b>Present.</b> Pick a title and talk, out loud. Read every text slide as it comes up, and make the photos fit. 8 slides (or 12 for long talks), no clock.</li>
          <li><b>Assist.</b> When it's your turn behind the scenes, you pick each next slide from two. The presenter never sees it coming.</li>
          <li><b>Listen.</b> Everyone else taps thumbs up or down all talk long, then writes a comment. At the end, everyone hands out an award.</li>
        </ol>
        ${slideHtml(fake, { k: "chart", title: "How the talk is going", bars: [["Confidence", 90], ["Facts", 6], ["Slides that make sense", 14]] }, "big", 4)}
      </div>`;
    // The spoken How to play (recorded in the Voice Booth): a Listen button on top of the steps once howto-1 exists.
    AceRoom.listen("wingit", $("wiBody").querySelector(".wi-how"));
  }

  function between(s) {
    const key = `b/${s.phase}/${s.ti}`;
    if (built === key) return;
    built = key;
    $("wiBody").innerHTML = `<div class="wi-title">
        <p class="wi-kicker">Get ready</p>
        <h2>Winging <b>It</b></h2>
        <p class="wi-tagline">Every talk: an intro, three text slides and three photos taking turns, then a closing.</p>
        <p class="wi-note">Be on the call (or press Voice). The talking is the whole game.</p>
      </div>`;
  }

  // ---- Prep: fill in the blanks of three titles -----------------------------------------------------------
  function writers(s) {
    return `<div class="wi-writers">${s.board.filter(r => r.playing).map(r =>
      AceFX.avatar(r.name, Math.max(0, seatOf(s, r.id)), r.todo ? "busy" : "done").outerHTML).join("")}</div>`;
  }

  function prep(s) {
    const body = $("wiBody"), m = s.mine;
    const key = `p/${m ? m.blanks.join("|") + "/" + (m.swaps || []).join("") : 0}`;
    if (built !== key) {
      built = key;
      if (!m) {
        body.innerHTML = `<div class="wi-wait"><p class="wi-big">Everyone's filling in titles…</p><div id="wiWriters"></div></div>`;
      } else {
        // one row per title template; the small arrow swaps a template you can't think of anything for
        // (once each, s.swaps)
        const swapsLeft = i => Math.max(0, (s.swaps || 0) - ((m.swaps || [])[i] || 0));
        const row = (b, i) => {
          const [a, z] = b.split("___");
          return `<div class="wi-blankrow"><label class="wi-blank"><span>${esc(a)}</span><input class="wi-f" data-i="${i}" maxlength="${s.maxFill}" placeholder="fill in the blank" aria-label="${esc(b.replace("___", "blank"))}"><span>${esc(z)}</span></label>
            <button type="button" class="wi-swap" data-i="${i}" title="${swapsLeft(i) ? "Swap this title for a different one" : "Already swapped"}" aria-label="Swap title ${i + 1}" ${swapsLeft(i) ? "" : "disabled"}>&#8635;</button></div>`;
        };
        body.innerHTML = `<form class="wi-write" autocomplete="off">
            <p class="wi-kicker">Fill in the blanks</p>
            <p class="wi-lab">Finish these talk titles. Someone else will have to give the talk, with no notes.</p>
            ${m.blanks.map(row).join("")}
            <div class="wi-foot"><span class="wi-sent"></span>
              <button class="link-btn wi-pick" type="button" title="We fill any blank you leave empty">Fill the rest for me</button>
              <button class="btn primary" type="submit">Send</button></div>
            <div id="wiWriters"></div>
          </form>`;
        const form = body.querySelector("form");
        const fills = () => [...form.querySelectorAll(".wi-f")].map(x => x.value.trim());
        form.querySelectorAll(".wi-f").forEach((x, i) => { x.value = m.fills[i] || ""; });
        form.addEventListener("submit", e => {
          e.preventDefault();
          const f = fills();
          if (!f.some(Boolean)) { form.querySelector(".wi-f").focus(); return; }
          send("fill", { fills: f });
          AceFX.sound("chip");
        });
        form.querySelectorAll(".wi-swap").forEach(b => b.addEventListener("click", () => {
          // keep what's typed in the other rows: send it first, then ask for the swap (the form redraws)
          const f = fills();
          f[+b.dataset.i] = "";
          if (f.some(Boolean)) send("fill", { fills: f });
          send("swap", { i: +b.dataset.i });
          AceFX.sound("flip");
        }));
        form.querySelector(".wi-pick").addEventListener("click", () => {
          const f = fills();
          if (f.some(Boolean)) send("fill", { fills: f });
          setTimeout(() => send("fill_for_me", {}), f.some(Boolean) ? 150 : 0);
        });
        if (!matchMedia("(pointer: coarse)").matches) form.querySelector(".wi-f").focus();
      }
    }
    const sent = body.querySelector(".wi-sent");
    if (sent && m) {
      const n = m.fills.filter(Boolean).length;
      if (m.safe) body.querySelectorAll(".wi-f").forEach((x, i) => { if (!x.value && m.fills[i]) x.value = m.fills[i]; });
      sent.textContent = m.safe ? "Done. We filled in the gaps." : n ? `Sent ${n} of ${s.blanks}.${n < s.blanks ? " Send the rest, or let us fill them." : " You can still change them."}` : "";
    }
    const w = $("wiWriters");
    if (w) w.innerHTML = writers(s);
  }

  // ---- Pick: the presenter chooses a title -------------------------------------------------------------
  function offerRow(s, t) {
    return `<div class="wi-offer n${(t.offer || []).length}" role="group" aria-label="Pick the next slide">${(t.offer || []).map((o, i) =>
      `<button type="button" class="wi-opt${t.queued === i ? " on" : ""}" data-i="${i}">${slideHtml(s, o, "thumb")}
        <span class="wi-optlab"><kbd>${i + 1}</kbd>${KIND[o.k] || ""}${t.queued === i ? " · up next" : ""}</span></button>`).join("")}</div>`;
  }
  function wireOffer(body) {
    body.querySelectorAll(".wi-opt").forEach(b => b.addEventListener("click", () => { send("queue", { i: +b.dataset.i }); AceFX.sound("chip"); }));
  }
  // the slides of a talk (8, or 12 for long talks) as a row of dots: done, now, to come
  function plan(n) {
    const kinds = planOf(state);
    return `<ol class="wi-plan" aria-label="Slide ${n} of ${kinds.length}">${kinds.map((k, i) =>
      `<li class="${i < n - 1 ? "done" : i === n - 1 ? "now" : ""}">${KIND[k]}</li>`).join("")}</ol>`;
  }

  function pick(s) {
    const t = s.talk, body = $("wiBody");
    const key = `k/${s.ti}/${t.role}/${t.queued}/${t.title || ""}`;
    if (built === key) return;
    built = key;
    if (t.role === "presenter") {
      body.innerHTML = `<div class="wi-pickt">
          <p class="wi-kicker">You're presenting · pick your talk</p>
          <div class="wi-titles n${(t.choices || []).length}">${(t.choices || []).map((c, i) => `<button type="button" class="wi-tbtn" data-i="${i}">${esc(c)}</button>`).join("")}</div>
          <p class="wi-note"><b>${esc(t.assistantName)}</b> is behind the scenes picking your slides. You won't see any of them before they land.</p>
        </div>`;
      body.querySelectorAll(".wi-tbtn").forEach(b => b.addEventListener("click", () => { send("title", { i: +b.dataset.i }); AceFX.sound("chip"); }));
    } else if (t.role === "assistant") {
      body.innerHTML = `<div class="wi-assist">
          <p class="wi-kicker">You're behind the scenes</p>
          <p class="wi-big">${esc(t.presenterName)} is picking a talk. Line up their first text slide.</p>
          ${offerRow(s, t)}
          <p class="wi-note">Each time they press Next, the slide you picked goes up. Pick nothing and it's random.</p>
        </div>`;
      wireOffer(body);
    } else {
      body.innerHTML = `<div class="wi-wait">
          <p class="wi-kicker">Talk ${s.ti + 1} of ${s.of}</p>
          <p class="wi-big">${avatar(s, t.presenter, t.presenterName, "")} ${esc(t.presenterName)} is picking a talk</p>
          <p class="wi-note">${esc(t.assistantName)} is on slides. Sit back and get your thumbs ready.</p>
        </div>`;
    }
  }

  // ---- Talk -----------------------------------------------------------------------------------------------
  // The crowd meter: a pole everyone sees. 0-100, and past 100 (up to 150) while the whole audience keeps tapping.
  function setMeter(m) {
    const pole = $("wiPole");
    if (!pole || m == null) return;
    pole.style.setProperty("--m", Math.min(100, m) / 100);
    pole.style.setProperty("--x", Math.max(0, m - 100) / 50);
    pole.classList.toggle("stretch", m > 100);
    pole.setAttribute("aria-valuenow", Math.round(m));
  }

  function talk(s) {
    const t = s.talk, body = $("wiBody");
    const key = `t/${s.ti}/${t.role}/${t.canVote ? 1 : 0}`;
    if (built !== key) {
      built = key;
      lastSlide = "";
      const under = t.role === "presenter"
        ? `<div class="wi-ctrl">
            <span class="wi-count"></span>
            ${s.free ? '<button class="btn wi-wrap" type="button" title="Free play: the closing slide comes next">Wrap up <kbd>W</kbd></button>' : ""}
            <button class="btn primary wi-next" type="button">Next slide <kbd>Space</kbd></button>
          </div>`
        : t.role === "assistant" ? `<div class="wi-assistbox"><p class="wi-kicker wi-upnext"></p><div id="wiOffer"></div></div>`
        : t.canVote ? `<div class="wi-thumbs" role="group" aria-label="React">
            <button type="button" class="wi-thumb down" data-k="down" title="Thumbs down (key 1)"><span aria-hidden="true">👎</span><kbd>1</kbd></button>
            <button type="button" class="wi-thumb up" data-k="up" title="Thumbs up (key 2)"><span aria-hidden="true">👍</span><kbd>2</kbd></button>
          </div>` : "";
      const tag = { presenter: "You're presenting", assistant: "You're behind the scenes", audience: "In the audience" }[t.role] || "";
      body.innerHTML = `<div class="wi-talk as-${t.role}">
          <p class="wi-ttl"><em class="wi-you">${tag}</em><span>${esc(t.title || "")}</span><small>${avatar(s, t.presenter, t.presenterName)} ${esc(t.presenterName)} presenting · slides by ${esc(t.assistantName)}</small></p>
          <div class="wi-stagewrap">
            <div class="wi-screen" id="wiScreen"><div id="wiSlide"></div><div class="wi-floats" id="wiFloats" aria-hidden="true"></div></div>
            <div class="wi-pole" id="wiPole" role="meter" aria-label="Crowd meter" aria-valuemin="0" aria-valuemax="150"><i></i><b></b><span>Crowd</span></div>
          </div>
          <div id="wiPlan"></div>
          ${under}
        </div>`;
      if (t.role === "presenter") body.querySelector(".wi-next").addEventListener("click", () => send("next", {}));
      const wrapBtn = body.querySelector(".wi-wrap");
      if (wrapBtn) wrapBtn.addEventListener("click", () => { send("wrap", {}); AceFX.sound("chip"); });
      body.querySelectorAll(".wi-thumb").forEach(b => b.addEventListener("click", () => thumb(b.dataset.k)));
    }
    setMeter(t.meter);
    const sk = `${s.ti}/${t.n}`;
    if (sk !== lastSlide) {
      lastSlide = sk;
      $("wiSlide").innerHTML = slideHtml(s, t.slide, "big", t.n > 1 ? t.n : 0);
      $("wiSlide").firstElementChild.classList.add(t.n > 1 ? "next" : "pop");
      $("wiPlan").innerHTML = plan(t.n);
      if (t.n > 1) AceFX.sound("flip");
    }
    if (t.role === "presenter") {
      const last = !t.next;
      body.querySelector(".wi-count").textContent = last ? "Last slide. Wrap it up."
        : s.free ? `Slide ${t.n} · next: ${KIND[t.next] || ""}${t.wrap ? " (wrapping up)" : ""}`
        : `Slide ${t.n} of ${planOf(s).length} · next: ${KIND[t.next] || ""}`;
      body.querySelector(".wi-next").firstChild.textContent = last ? "End the talk " : "Next slide ";
      const wb = body.querySelector(".wi-wrap");
      if (wb) {
        // free play: Wrap up from slide 3 on, gone once the closing slide is on its way
        wb.hidden = t.wrap || last || t.next === "close";
        wb.disabled = t.n < (s.freeMinWrap || 3);
      }
    } else if (t.role === "assistant") {
      const box = $("wiOffer"), ok = `${s.ti}/${t.n}/${t.queued}`;
      body.querySelector(".wi-upnext").innerHTML = t.next ? `${t.wrap && t.next === "close" ? "They're wrapping up! " : ""}Up next: ${KIND[t.next]} · you pick <span class="wi-keys">keys 1 2</span>` : "That was the last slide";
      if (box.dataset.k !== ok) { box.dataset.k = ok; box.innerHTML = t.next ? offerRow(s, t) : '<p class="wi-note">Nothing left to pick. They end the talk when they\'re done.</p>'; wireOffer(box); }
    }
  }

  function thumb(k) {
    if (!socket || !state || state.phase !== "talk" || !state.talk || !state.talk.canVote) return;
    socket.emit("live", { t: "vote", k });
    floatUp(k, state.you);
    const b = document.querySelector(`.wi-thumb[data-k="${k}"]`);
    if (b) { b.classList.remove("hit"); void b.offsetWidth; b.classList.add("hit"); }
  }
  function floatUp(k, from) {
    const box = $("wiFloats");
    if (!box) return;
    const el = document.createElement("span");
    el.className = "wi-float " + k + (from === (state && state.you) ? " me" : "");
    el.textContent = k === "up" ? "👍" : "👎";
    el.style.left = (k === "up" ? 55 + Math.random() * 38 : 6 + Math.random() * 38) + "%";
    el.style.setProperty("--dx", (Math.random() * 40 - 20) + "px");
    box.appendChild(el);
    setTimeout(() => el.remove(), 2200);
    while (box.children.length > 40) box.firstChild.remove();
  }

  // Keys: the presenter's Space / Right / Page Down (a clicker) for the next slide; the assistant's 1 2 to line one
  // up; the audience's 1 (thumbs down) and 2 (thumbs up). Hold-to-repeat doesn't count: tap.
  addEventListener("keydown", e => {
    const s = state;
    if (!s || s.phase !== "talk" || !s.talk || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (document.querySelector(".wi-replay")) return;
    const role = s.talk.role, n = +e.key;
    if (role === "presenter") {
      if (e.key === " " || e.key === "ArrowRight" || e.key === "PageDown" || e.key === "Enter") { e.preventDefault(); if (!e.repeat) send("next", {}); }
      else if (s.free && (e.key === "w" || e.key === "W") && !e.repeat) { e.preventDefault(); send("wrap", {}); }
    } else if (role === "assistant" && n >= 1 && n <= (s.talk.offer || []).length) {
      e.preventDefault();
      if (!e.repeat && s.talk.queued !== n - 1) { send("queue", { i: n - 1 }); AceFX.sound("chip"); }
    } else if (s.talk.canVote && (n === 1 || n === 2 || e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      if (!e.repeat) thumb(n === 2 || e.key === "ArrowUp" ? "up" : "down");
    }
  });

  // ---- The meter graph of a talk (review, final) ----------------------------------------------------------
  function graph(g, marks) {
    g = g && g.length ? g : [50];
    const W = 600, H = 120, top = Math.max(100, ...g), n = Math.max(1, g.length - 1);
    const x = i => (W * i / n).toFixed(1), y = v => (H - H * v / top).toFixed(1);
    const pts = g.map((v, i) => `${x(i)},${y(v)}`).join(" ");
    return `<svg class="wi-graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Crowd meter over the talk">
        <line x1="0" x2="${W}" y1="${y(50)}" y2="${y(50)}" class="mid"/>
        ${(marks || []).slice(1).map(m => `<line x1="${x(Math.min(m, n))}" x2="${x(Math.min(m, n))}" y1="0" y2="${H}" class="mark"/>`).join("")}
        <polygon points="0,${H} ${pts} ${W},${H}" class="area"/><polyline points="${pts}" class="line"/></svg>`;
  }
  // The talk's slides in a row. With r (the talk's result): the crowd meter's average while each slide was up,
  // and badges on the crowd's favourite and least favourite slide.
  function strip(s, deck, r) {
    const per = (r && r.slides) || [];
    return `<div class="wi-strip">${(deck || []).map((d, i) => {
      const v = per[i], tag = r && r.best === i ? "best" : r && r.worst === i ? "worst" : "";
      return `<span class="wi-stripcell${tag ? " " + tag : ""}">${slideHtml(s, d, "thumb")}${d && d.auto ? '<small>random</small>' : ""}<b>${i + 1}</b>
        ${v != null ? `<em class="wi-slidem" title="Crowd meter while this slide was up">${Math.round(v)}</em>` : ""}
        ${tag ? `<i class="wi-slidetag">${tag === "best" ? "Crowd favourite" : "Tough crowd"}</i>` : ""}</span>`;
    }).join("")}</div>`;
  }
  // "Their pick" line under the strip: which slide the crowd liked most, and whether the assistant chose it
  function bestLine(s, t, r) {
    if (!r || r.best == null || !(t.deck || [])[r.best]) return "";
    const d = t.deck[r.best];
    return `<p class="wi-bestline">Crowd favourite: slide ${r.best + 1} (${KIND[d.k] || ""}), meter ${Math.round(r.slides[r.best])}${r.best > 0 ? (d.auto ? " · a random pick" : ` · picked by ${esc(t.assistantName)}`) : ""}</p>`;
  }
  const comments = list => (list || []).length ? `<ul class="wi-comments">${list.map(c => `<li><q>${esc(c.text)}</q><small>${esc(c.name)}</small></li>`).join("")}</ul>` : "";

  // ---- Comment: the audience writes a line about the talk ---------------------------------------------------
  function comment(s) {
    const t = s.talk, body = $("wiBody");
    const key = `c/${s.ti}/${t.canComment ? 1 : 0}/${t.myComment != null ? 1 : 0}`;
    if (built !== key) {
      built = key;
      if (t.canComment && t.myComment == null) {
        body.innerHTML = `<form class="wi-write wi-commentform" autocomplete="off">
            <p class="wi-kicker">${esc(t.title || "")}</p>
            <label class="wi-lab" for="wiComment">Leave a comment for ${esc(t.presenterName)}.</label>
            <input id="wiComment" maxlength="90" placeholder="e.g. I learned nothing and loved every second">
            ${(t.suggest || []).length ? `<div class="wi-chips" role="group" aria-label="Quick comments">${t.suggest.map(c =>
              `<button type="button" class="wi-chipc">${esc(c)}</button>`).join("")}</div>` : ""}
            <div class="wi-foot"><span class="wi-sent" id="wiCNote"></span>
              <button class="link-btn wi-skipc" type="button">No comment</button>
              <button class="btn primary" type="submit">Send</button></div>
          </form>`;
        const form = body.querySelector("form");
        form.addEventListener("submit", e => {
          e.preventDefault();
          const v = $("wiComment").value.trim();
          if (!v) { $("wiComment").focus(); return; }
          send("comment", { text: v });
          AceFX.sound("chip");
        });
        form.querySelector(".wi-skipc").addEventListener("click", () => send("comment", { text: "" }));
        // a chip fills the box (so it can be tweaked before sending)
        form.querySelectorAll(".wi-chipc").forEach(b => b.addEventListener("click", () => { $("wiComment").value = b.textContent; $("wiComment").focus(); }));
        if (!matchMedia("(pointer: coarse)").matches) $("wiComment").focus();
      } else {
        body.innerHTML = `<div class="wi-wait">
            <p class="wi-kicker">${esc(t.title || "")}</p>
            <p class="wi-big">${t.canComment ? "Thanks. Waiting for the others…" : t.role === "audience" ? "The audience is writing comments." : "The audience is writing their comments about the talk…"}</p>
            <p class="wi-note" id="wiCNote"></p>
          </div>`;
      }
    }
    const note = $("wiCNote");
    if (note) note.textContent = `${t.commented} of ${t.commenters} done.`;
  }

  // ---- Review + final --------------------------------------------------------------------------------------
  function review(s) {
    const t = s.talk, r = t.res || {};
    const key = `v/${s.ti}`;
    if (built === key) return;
    built = key;
    // free play: the same review without points
    const pts = v => (s.free ? "" : `<span class="wi-pts">+${v || 0}</span>`);
    $("wiBody").innerHTML = `<div class="wi-review">
        <p class="wi-kicker">${esc(t.title || "")}</p>
        <p class="wi-byline">${r.byName ? `Title by ${esc(r.byName)}${r.writerPts ? ` · +${r.writerPts}` : ""}` : "A house title"}</p>
        <div class="wi-marks">
          <div class="wi-mark">${avatar(s, t.presenter, t.presenterName, "")}<b>${esc(t.presenterName)}</b><small>presented</small>
            <span class="wi-avg">${Math.round(r.meter || 0)}<small>/100</small></span>${pts(r.presenterPts)}</div>
          <div class="wi-mark">${avatar(s, t.assistant, t.assistantName, "")}<b>${esc(t.assistantName)}</b><small>behind the scenes${s.free ? "" : " (half)"}</small>
            <span class="wi-avg">${s.free ? "🎬" : "½"}</span>${pts(r.assistantPts)}</div>
        </div>
        <div class="wi-graphbox">${graph(t.graph, t.marks)}<p class="wi-reactline"><span>👍 <b>${r.ups || 0}</b></span><span>👎 <b>${r.downs || 0}</b></span>
          <span>Peak <b>${Math.round(r.peak || 0)}</b></span><span>${Math.floor((r.seconds || 0) / 60)}:${String((r.seconds || 0) % 60).padStart(2, "0")} long</span></p></div>
        ${comments(t.comments)}
        ${strip(s, t.deck, r)}
        ${bestLine(s, t, r)}
        <p class="wi-note">${s.ti + 1 < s.of ? "Next talk coming up." : s.free ? "That was the last talk." : "That was the last talk. Awards next."}</p>
      </div>`;
    AceFX.sound("chime");
    if ((r.meter || 0) >= 85 && t.presenter === s.you) AceFX.confetti(70);
  }

  // ---- Awards: name one and give it to the talk you loved most ----------------------------------------------
  function awards(s) {
    const body = $("wiBody"), a = s.myAward;
    const key = `a/${a ? 1 : 0}/${a && a.to}`;
    if (built !== key) {
      built = key;
      if (!a) {
        body.innerHTML = `<div class="wi-wait"><p class="wi-kicker">Awards</p><p class="wi-big">Everyone's handing out awards…</p><div id="wiWriters"></div></div>`;
      } else {
        body.innerHTML = `<form class="wi-write wi-awardform" autocomplete="off">
            <p class="wi-kicker">Awards</p>
            <label class="wi-lab" for="wiAward">Name an award…</label>
            <input id="wiAward" maxlength="40" placeholder="e.g. Most Committed to the Bit">
            <p class="wi-lab">…and give it to the talk you loved most.</p>
            <div class="wi-noms">${(s.nominees || []).map(n => `<button type="button" class="wi-nom${a.to === n.id ? " on" : ""}" data-id="${esc(n.id)}">
              ${avatar(s, n.id, n.name, "")}<b>${esc(n.name)}</b><small>${esc(n.title)}</small></button>`).join("")}</div>
            <div class="wi-foot"><span class="wi-sent" id="wiANote"></span>
              <button class="link-btn wi-aname" type="button">Name it for me</button>
              <button class="btn primary" type="submit">Give it</button></div>
            <div id="wiWriters"></div>
          </form>`;
        const form = body.querySelector("form");
        $("wiAward").value = a.name || "";
        form.querySelectorAll(".wi-nom").forEach(b => b.addEventListener("click", () => {
          send("award", { to: b.dataset.id, name: $("wiAward").value.trim() });
          AceFX.sound("chip");
        }));
        form.querySelector(".wi-aname").addEventListener("click", () => send("award_for_me", {}));
        form.addEventListener("submit", e => {
          e.preventDefault();
          const v = $("wiAward").value.trim();
          if (!v) { $("wiAward").focus(); return; }
          send("award", { name: v });
          AceFX.sound("chip");
        });
      }
    }
    if (a) {
      const inp = $("wiAward");
      if (inp && !inp.value && a.name) inp.value = a.name;
      const note = $("wiANote");
      if (note) note.textContent = a.name && a.to ? "Given. You can still change it." : !a.to ? "Pick who gets it." : "Give it a name.";
    }
    const w = $("wiWriters");
    if (w) w.innerHTML = writers(s);
  }

  function final(s) {
    if (built === "done") return;
    built = "done";
    const win = s.board.filter(r => (s.winners || []).includes(r.id));
    const talks = s.talks || [], given = s.given || [];
    const hl = s.highlights || [];
    $("wiBody").innerHTML = `<div class="wi-final">
        <p class="wi-kicker">${s.free ? "Free play" : "Final scores"}</p>
        ${s.free ? `<h2>That's a <b>wrap</b></h2>`
        : `<h2>${esc(win.length > 1 ? win.slice(0, -1).map(r => r.name).join(", ") + " & " + win[win.length - 1].name : (win[0] || {}).name || "Nobody")} <b>${win.length > 1 ? "win" : "wins"}</b></h2>`}

        ${given.length ? `<p class="wi-kicker">The awards</p><div class="wi-awards">${given.map((g, i) =>
          `<div class="wi-award" style="--i:${i}"><small>${esc(g.name)}</small><b>${esc(g.toName)}</b><span>from ${esc(g.fromName)} · +${g.pts}</span></div>`).join("")}</div>` : ""}
        ${hl.length ? `<p class="wi-kicker">Highlights</p><div class="wi-highs">${hl.map((h, i) =>
          `<div class="wi-high" style="--i:${i + given.length}">${avatar(s, h.who, h.name, "")}<small>${esc(h.label)}</small><b>${esc(h.name)}</b><span>${esc(h.detail)}</span></div>`).join("")}</div>` : ""}
        <ol class="wi-talks">${talks.map((x, i) => `<li><button type="button" class="wi-again" data-i="${i}" title="Watch the slides again">
          <b>${esc(x.title)}</b><span>${esc(x.presenterName)}, slides by ${esc(x.assistantName)}${x.byName ? `, title by ${esc(x.byName)}` : ""}${x.comments && x.comments[0] ? ` · “${esc(x.comments[0].text)}”` : ""}</span>
          <span class="wi-meterpill">${Math.round(x.meter || 0)}</span><span class="wi-play" aria-hidden="true">&#9654;</span></button></li>`).join("")}</ol>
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
        <div class="wi-rgraph">${graph(x.graph, x.marks)}<i class="wi-rhead"></i></div>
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
      const v = (x.slides || [])[i];
      q(".wi-count").textContent = `Slide ${i + 1} of ${deck.length}${v != null ? ` · crowd ${Math.round(v)}` : ""}${x.best === i ? " · crowd favourite" : ""}`;
      // the playhead: this slide's stretch of the crowd meter graph
      const g = (x.graph || []).length, mk = x.marks || [], n = Math.max(1, g - 1);
      const a = Math.min(n, mk[i] ?? 0), b = Math.min(n, mk[i + 1] ?? n);
      q(".wi-rhead").style.left = (100 * a / n) + "%";
      q(".wi-rhead").style.width = Math.max(0.8, 100 * (b - a) / n) + "%";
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
        + ((s.phase === "prep" || s.phase === "awards") && r.playing ? (r.todo ? "busy " : "done ") : "") + (r.role ? "r-" + r.role : "");
      li.innerHTML = `${s.started ? `<span class="wi-rank">${i + 1}</span>` : ""}${avatar(s, r.id, r.name, "")}
        <span class="wi-name">${esc(r.name)}</span>${r.role ? `<span class="wi-role">${r.role === "presenter" ? "On stage" : "Behind the scenes"}</span>` : ""}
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
    else if (m.t === "vote") {
      if (m.from !== (state && state.you)) floatUp(m.k, m.from);
      setMeter(m.meter);
    }
  }

  // ---- Page -----------------------------------------------------------------------------------------------
  function render(s) {
    const was = state && state.phase;
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    if (s.phase === "talk" && s.talk) talkStart = Date.now() - (s.talk.elapsed || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    const ph = s.phase, seated = api.me.role === "player", t = s.talk;
    voiceBtn.hidden = !socket || s.spectating;
    syncVoice();

    $("wiRound").textContent = !s.started ? "Lobby" : s.over ? "Final scores" : ph === "ready" ? "Get ready"
      : ph === "prep" ? "Titles" : ph === "awards" ? "Awards" : `Talk ${s.ti + 1} of ${s.of}`;
    document.body.classList.toggle("wi-live", ph === "talk");

    if (!s.started) lobby(s);
    else if (s.over) final(s);
    else if (ph === "prep") prep(s);
    else if (ph === "pick" && t) pick(s);
    else if (ph === "talk" && t) talk(s);
    else if (ph === "comment" && t) comment(s);
    else if (ph === "awards") awards(s);
    else if (ph === "review" && t) review(s);
    else between(s);
    if (was !== ph && (ph === "prep" || ph === "talk" || ph === "comment" || ph === "awards")) AceFX.sound("ding");
    board(s);

    const role = t ? t.role : "";
    if (!s.started) {
      api.status("Lobby", s.free ? "Free play: no points, talk as long as you like." : "Give a talk you've never seen. 3 to 8 players.");
      api.hint(seated ? "You've got a seat. Waiting for the leader to start." : "Take a seat in the Players panel to play, or just watch.");
    } else if (s.over) {
      api.status(s.free ? "That's a wrap" : "Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another game." : "Waiting for the leader to start another game.");
    } else if (ph === "prep") {
      api.status("Titles", "Fill in the blanks", "go");
      api.hint(!s.mine ? "Sit back. Your talk comes at the end." : s.mine.safe || s.mine.fills.every(Boolean)
        ? "Sent. You can still change it until time's up." : "Finish the three talk titles.", s.mine ? "go" : "");
    } else if (ph === "pick") {
      api.status(role === "presenter" ? "Pick your talk" : role === "assistant" ? "Line up a slide" : "Next talk", t.presenterName, role === "audience" ? "" : "go");
      api.hint(role === "presenter" ? (s.free ? "Pick a title. Free play: as many slides as you like, press Wrap up when you're ready to finish."
        : `Pick a title. ${planOf(s).length} slides, no clock: the talk ends when you finish the closing slide.`) : role === "assistant" ? "Pick their first text slide." : "");
    } else if (ph === "talk") {
      api.status(role === "presenter" ? "You're on" : role === "assistant" ? "Behind the scenes" : "Talk", t.title || "", role === "audience" ? "" : "go");
      api.hint(role === "presenter" ? "Talk out loud. Read the text slides, make the photos fit. Space or Next for the next slide." : role === "assistant" ? "Pick each next slide." : t.canVote ? "Listen, and tap thumbs up or down." : "", role === "audience" ? "" : "go");
    } else if (ph === "comment") {
      api.status("Comments", t.title || "", t.canComment && t.myComment == null ? "go" : "");
      api.hint(t.canComment && t.myComment == null ? "Write a short comment on the talk." : "");
    } else if (ph === "awards") {
      api.status("Awards", "Name one, give it to the talk you loved", s.myAward ? "go" : "");
      api.hint(s.myAward ? "Name an award and pick who gets it." : "");
    } else {
      api.status(ph === "ready" ? "Get ready" : "Results", "");
      api.hint("");
    }
    tickClock();
  }

  AceRoom.start({
    game: "wingit",
    title: "ACE Winging It",
    blurb: "Give a talk you've never seen, out loud, on a title someone else finished. A friend behind the scenes picks every next slide: text you have to read out, photos you have to explain. Everyone else listens and taps thumbs up or down.",
    players: "3 to 8 players; anyone watching can react and comment too. Best on a voice call.",
    canSkip: true,
    options: [
      { key: "talks", label: "Talks", choices: [["1", "Everyone presents once"], ["2", "Everyone presents twice"]] },
      { key: "length", label: "Talk length", choices: [["8", "8 slides a talk"], ["12", "Long talks: 12 slides"]] },
      { key: "twist", label: "Plot twist", choices: [["off", "No plot twist"], ["on", "Plot twist halfway through every talk"]] },
      { key: "mode", label: "Mode", choices: [["scored", "Scored: crowd meter, points and awards"], ["free", "Free play: no points, talk for as long as you like"]] },
    ],
    myTurn: s => (s.phase === "prep" && !!s.mine && !s.mine.safe && !s.mine.fills.every(Boolean))
      || (s.phase === "awards" && !!s.myAward && !(s.myAward.name && s.myAward.to))
      || (s.talk && ((s.phase === "pick" && s.talk.role === "presenter" && !s.talk.title) || (s.phase === "talk" && s.talk.role !== "audience")
      || (s.phase === "comment" && s.talk.canComment && s.talk.myComment == null))),
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const id = s.seats[i] && s.seats[i].id, r = (s.board || []).find(x => x.id === id);
      return r ? `${r.score} pts` : "";
    },
    rules: `<ol>
      <li><b>Fill in the blanks.</b> Everyone finishes three talk titles ("Why I Will Never Again ___"). They get shuffled out to the other players. Stuck on one? Press &#8635; to swap it for a different title (once each).</li>
      <li><b>Present.</b> On your turn you pick one of three titles and give the talk, out loud. Every talk has 8 slides in the same order: the intro, then text, photo, text, photo, text, photo, and a closing slide. Read each text slide out as it comes; when a photo comes up, say whatever it makes you think of. Press <b>Next slide</b> (or Space) when you're ready for the next one. There's no clock: the talk ends when you move on from the closing slide.</li>
      <li><b>Room options.</b> <i>Long talks</i> makes every talk 12 slides (two more text and photo pairs). <i>Plot twist</i> turns the text slide nearest the middle into a twist ("this was a cooking show the whole time"): the assistant picks it from two, and the presenter has to make the rest of the talk fit.</li>
      <li><b>Free play.</b> The <i>Mode</i> option turns off points and awards. Talks have no set length: text and photo slides take turns until the presenter presses <b>Wrap up</b> (or W), then the closing slide comes next. Good for a warm-up or a big group that just wants to talk.</li>
      <li><b>Behind the scenes.</b> Another player is your assistant: before each slide they pick it from two (two photos, two closings, or text: a line, or a second line, a chart or a famous quote). If they don't pick, it's random. You never see a slide before it's up.</li>
      <li><b>Listen.</b> Everyone else taps thumbs up or thumbs down all talk long. That moves the crowd meter, which keeps sinking back unless people keep tapping. If the whole audience is at the top and keeps going, the meter stretches past 100.</li>
      <li><b>Comments.</b> After each talk the audience writes a short comment for the presenter (or taps one of the suggestions and tweaks it). The review shows the crowd meter while each slide was up, and which slide the crowd liked most.</li>
      <li><b>Scoring.</b> The presenter gets 8 points for every point of the crowd meter's average over the talk (up to 800, more if it stretched). The assistant gets half of that. If someone picks your filled-in title, you get 50.</li>
      <li><b>Awards.</b> After the last talk everyone names an award and gives it to the talk they loved most. Each award is worth 250. The end screen also shows highlights from the night (crowd favourite, best behind the scenes, best title writer, biggest fan…) and every talk to watch again with its crowd meter.</li>
      <li>Talk on your Discord call, or press <b>Voice</b> at the top to talk on this page (everyone hears everyone).</li>
    </ol>
    <p class="muted small">Stock titles, blanks, slides, comments and awards live in <code>party/wingit/slides.txt</code>. <a href="../context/pictures/credits.html" target="_blank" rel="noopener">Photo credits</a>.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      if (!socket && a.socket) { socket = a.socket; socket.on("live", onLive); }
      render(s);
    },
  });
})();
