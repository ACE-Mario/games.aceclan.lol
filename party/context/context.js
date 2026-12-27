// ACE Out of Context, online. The server (server/games/context.py) hands out the prompts, passes each answer
// to another player without its prompt, runs the clock, and keeps who twisted what secret until the results.
// This page shows whatever the current phase needs: your prompt, the quote you've been handed, the pairings
// one by one, the vote, then the results with the question each person was really asked.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MAX_ANSWER = 90, MAX_TWIST = 110;
  const TIMED = ["answer", "twist", "show", "vote"];
  let api = null, send = null, state = null, deadline = 0, timer = 0, lastSecond = null;
  let built = "", prevKey = "", clockMax = 1, clockKey = "", shown = {}, pileFrame = "question";

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);
  const avatar = (s, id, name, extra) => AceFX.avatar(name, Math.max(0, seatOf(s, id)), extra || "sm").outerHTML;
  const photo = pic => `<img class="oc-photo" src="pictures/${encodeURIComponent(pic.file)}" alt="${esc(pic.alt)}" draggable="false">`;
  const frameOf = (s, key) => (s.frames || {})[key] || { name: "", lead: "", ask: "", eg: "" };

  // ---- Clock: seconds in the corner and a bar that empties -------------------------------------
  function tickClock() {
    const s = state, clock = $("ocClock"), bar = $("ocBar");
    const timed = s && s.started && !s.over && TIMED.includes(s.phase);
    clock.classList.toggle("off", !timed);
    bar.parentNode.classList.toggle("off", !timed);
    if (!timed) return;
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const key = `${s.phase}/${s.round}/${s.si ?? ""}`;
    if (key !== clockKey) { clockKey = key; clockMax = Math.max(left, 1); }
    clockMax = Math.max(clockMax, left);
    clock.firstElementChild.textContent = sec;
    bar.style.width = (100 * Math.min(1, left / clockMax)) + "%";
    const low = left < 10 && left > 0 && s.phase !== "show";
    clock.classList.toggle("low", low);
    bar.classList.toggle("low", low);
    if (low && sec !== lastSecond && (s.phase === "answer" || s.phase === "twist") && mineLeft(s)) AceFX.sound("tick");
    lastSecond = sec;
  }
  const mineLeft = s => !!(s.mine && !s.mine.text);

  // ---- One pairing: the made-up context on top, the innocent quote under it ----------------------
  // opts: tag ("button" for the vote), full (results), pop (animate in)
  function pairCard(s, p, opts = {}) {
    const tag = opts.tag || "div";
    const cls = ["oc-pair", "f-" + p.frame];
    if (opts.pop) cls.push("pop");
    if (p.mine && !opts.full) cls.push("mine");
    if (p.myVote) cls.push("voted");
    if (opts.full && p.top) cls.push("top");
    let extra = "";
    if (opts.full) {
      const n = p.voters.length;
      extra = `<div class="oc-credit">
          <span class="oc-by">${avatar(s, p.twister, p.twisterName)}<span>Twisted by <b>${esc(p.twisterName)}</b>${p.tsafe ? ' <em>picked for them</em>' : ""}</span></span>
          <span class="oc-pts${p.tpts ? "" : " zero"}">+${p.tpts}</span>
        </div>
        <div class="oc-votes" title="${esc(p.voters.join(", "))}">${n ? `<b>${n}</b> vote${n === 1 ? "" : "s"} <span>${esc(p.voters.join(", "))}</span>` : "No votes"}</div>
        ${opts.pile ? "" : `<p class="oc-truth"><small>What ${esc(p.victimName)} was really ${p.pic ? "doing" : "asked"}</small>${esc(p.prompt)}${p.vpts ? ` <b>+${p.vpts} for taking it well</b>` : ""}${p.pic && p.pic.by ? `<a class="oc-photoby" href="pictures/credits.html" target="_blank" rel="noopener">Photo: ${esc(p.pic.by)}, CC BY 2.0</a>` : ""}</p>`}`;
    }
    const ribbon = opts.full && p.top ? "Most damage" : p.myVote && !opts.full ? "Your vote" : p.mine && !opts.full && opts.tag === "button" ? "Your twist" : "";
    return `<${tag} class="${cls.join(" ")}"${tag === "button" ? ` type="button" data-i="${p.i}"${opts.can && !p.mine ? "" : " disabled"}` : ""} style="--d:${(opts.delay || 0)}ms">
        ${ribbon ? `<span class="oc-ribbon">${ribbon}</span>` : ""}
        ${p.pic ? `<span class="oc-shot">${photo(p.pic)}</span>
        <span class="oc-ctx"><small>${esc(p.victimName)} posted this with the caption</small><span>${esc(p.twist)}</span></span>
        <span class="oc-quote"><span class="oc-said">${avatar(s, p.victim, p.victimName)}<b>${esc(p.victimName)}</b></span></span>`
        : `<span class="oc-ctx"><small>${esc(p.lead)}</small><span>${esc(p.twist)}</span></span>
        <span class="oc-quote"><q>${esc(p.answer)}</q><span class="oc-said">${avatar(s, p.victim, p.victimName)}<b>${esc(p.victimName)}</b></span></span>`}
        ${extra}
      </${tag}>`;
  }

  // ---- Lobby and round cards ----------------------------------------------------------------------
  function lobby(s) {
    if (built === "lobby") return;
    built = "lobby";
    const demo = { frame: "occasion", lead: "Said out loud", twist: "at Nan's 80th, right as the cake came out", answer: "Honestly? Bit dry. Wouldn't go back.", victim: "", victimName: "You, apparently", i: 0 };
    $("ocBody").innerHTML = `<div class="oc-title">
        <p class="oc-kicker">ACE Clan presents</p>
        <h2>Out of <b>Context</b></h2>
        <p class="oc-tagline">Say something innocent. Watch a friend ruin it.</p>
      </div>
      <div class="oc-how">
        <ol>
          <li><b>Answer</b> an innocent prompt. Keep it nice.</li>
          <li><b>Twist</b> someone else's answer. You only see what they said, never what they were asked. Invent the context that makes it sound terrible.</li>
          <li><b>Vote</b> for the most ridiculous one. The twister scores, and so does the good sport who got twisted.</li>
        </ol>
        ${pairCard(s, demo)}
      </div>`;
    // The spoken How to play (recorded in the Voice Booth): a Listen button on top of the steps once howto-1 exists.
    AceRoom.listen("context", $("ocBody").querySelector(".oc-how"));
  }

  function between(s) {
    const key = `b/${s.round}/${s.phase}`;
    if (built === key) return;
    built = key;
    const first = frameOf(s, (s.order || [])[0]);
    $("ocBody").innerHTML = `<div class="oc-title">
        <p class="oc-kicker">Starting in a moment</p>
        <h2>Out of <b>Context</b></h2>
        <p class="oc-tagline">${s.rounds} round${s.rounds > 1 ? "s" : ""}${s.picture ? " (the last one with photos)" : ""}, then the Pile On. First up: ${esc(first.name)}.</p>
        <p class="oc-note">Answer honestly and innocently. You won't see what happens to it until it's too late.</p>
      </div>`;
  }

  // ---- Writing: your prompt (answer) or the quote you've been handed (twist) -------------------------
  // Built once per phase so typing isn't wiped by other people's updates; later updates only touch the notes.
  function writers(s) {
    return `<div class="oc-writers">${s.board.filter(r => r.playing).map(r =>
      AceFX.avatar(r.name, Math.max(0, seatOf(s, r.id)), r.todo ? "busy" : "done").outerHTML).join("")}</div>`;
  }

  function writing(s) {
    const body = $("ocBody"), twist = s.phase === "twist", m = s.mine;
    const key = `w/${s.round}/${s.phase}/${m ? 1 : 0}`;
    if (built !== key) {
      built = key;
      pileFrame = (m && m.frame) || "question";
      if (!m) {
        const q = s.pileQuote;
        body.innerHTML = `<div class="oc-wait">
            ${q && q.me ? `<p class="oc-kicker">The Pile On</p><p class="oc-big">Everyone is twisting your words.</p>
              <div class="oc-handed"><q>${esc(q.quote)}</q><span>You said this. Good luck.</span></div>`
              : `<p class="oc-big">${twist ? "Everyone's twisting…" : "Everyone's answering…"}</p>`}
            <div id="ocWriters"></div><p class="oc-note" id="ocWaitNote"></p>
          </div>`;
      } else if (!twist && m.choices) {
        body.innerHTML = `<div class="oc-write oc-pickwrap">
            <p class="oc-kicker">Round ${s.round} · The Picture</p>
            <p class="oc-prompt">${esc(m.prompt)}</p>
            <div class="oc-picks">${m.choices.map((c, i) => `<button type="button" class="oc-pickbtn" data-i="${i}">${photo(c)}</button>`).join("")}</div>
            <div class="oc-foot"><span class="oc-sent"></span>
              <button class="link-btn oc-pick" type="button" title="A random one. You score nothing if it gets twisted.">Pick for me</button></div>
            <div id="ocWriters"></div>
          </div>`;
        body.querySelectorAll(".oc-pickbtn").forEach(b => b.addEventListener("click", () => { send("answer", { pick: +b.dataset.i }); AceFX.sound("chip"); }));
        body.querySelector(".oc-pick").addEventListener("click", () => send("pick_for_me", {}));
      } else if (!twist) {
        body.innerHTML = `<form class="oc-write" autocomplete="off">
            <p class="oc-kicker">Round ${s.round} · Answer honestly</p>
            <p class="oc-prompt">${esc(m.prompt)}</p>
            <div class="oc-row">
              <label class="sr" for="ocText">Your answer</label>
              <input id="ocText" maxlength="${MAX_ANSWER}" placeholder="Your nice, innocent answer…" enterkeyhint="send">
              <button class="btn primary" type="submit">Send</button>
            </div>
            <div class="oc-foot"><span class="oc-sent"></span><span class="oc-count"></span>
              <button class="link-btn oc-pick" type="button" title="A stock answer. You score nothing if it gets twisted.">Pick for me</button></div>
            <div id="ocWriters"></div>
          </form>`;
      } else {
        const picker = s.pile ? `<div class="oc-frames" role="group" aria-label="Kind of context">${(s.order || []).map(k =>
          `<button type="button" data-f="${k}">${esc(frameOf(s, k).name)}</button>`).join("")}</div>` : "";
        body.innerHTML = `<form class="oc-write" autocomplete="off">
            <p class="oc-kicker">${s.pile ? "The Pile On · everyone twists the same quote" : `Round ${s.round} · ${esc(frameOf(s, m.frame).name)}`}</p>
            ${m.pic ? `<div class="oc-handed pic">${photo(m.pic)}<span><b>${esc(m.by)}</b> posted this. You don't know why.</span></div>`
              : `<div class="oc-handed"><q>${esc(m.quote)}</q><span><b>${esc(m.by)}</b> said this. You don't know why.</span></div>`}
            ${picker}
            <p class="oc-ask" id="ocAsk"></p>
            <div class="oc-row">
              <label class="sr" for="ocText">The context</label>
              <span class="oc-lead" id="ocLead"></span>
              <input id="ocText" maxlength="${MAX_TWIST}" enterkeyhint="send">
              <button class="btn primary" type="submit">Send</button>
            </div>
            <div class="oc-foot"><span class="oc-sent"></span><span class="oc-count"></span>
              <button class="link-btn oc-pick" type="button" title="A stock twist for half points">Pick for me</button></div>
            <div id="ocWriters"></div>
          </form>`;
      }
      const form = body.querySelector("form");
      if (form) {
        const input = $("ocText"), max = twist ? MAX_TWIST : MAX_ANSWER;
        input.value = m.text && !m.safe ? m.text : "";
        const count = () => { form.querySelector(".oc-count").textContent = `${input.value.length}/${max}`; };
        input.addEventListener("input", count);
        count();
        const setFrame = k => {
          pileFrame = k;
          const f = frameOf(s, k);
          $("ocAsk").textContent = f.ask;
          $("ocLead").textContent = f.lead + "…";
          input.placeholder = f.eg;
          form.querySelectorAll(".oc-frames button").forEach(b => b.classList.toggle("on", b.dataset.f === k));
        };
        if (twist) {
          setFrame(pileFrame);
          form.querySelectorAll(".oc-frames button").forEach(b => b.addEventListener("click", () => { setFrame(b.dataset.f); input.focus(); }));
        }
        form.addEventListener("submit", e => {
          e.preventDefault();
          const text = input.value.trim();
          if (!text) { input.focus(); return; }
          send(twist ? "twist" : "answer", twist ? { text, frame: pileFrame } : { text });
          AceFX.sound("chip");
          input.blur();
        });
        form.querySelector(".oc-pick").addEventListener("click", () => send("pick_for_me", twist ? { frame: pileFrame } : {}));
        if (!matchMedia("(pointer: coarse)").matches) input.focus();
      }
    }
    const sent = body.querySelector(".oc-sent");
    if (sent && m && m.choices) {
      body.querySelectorAll(".oc-pickbtn").forEach((b, i) => b.classList.toggle("on", m.pick === i));
      sent.textContent = m.text ? "Picked. You can still change it until time's up." : "";
    } else if (sent && m) {
      sent.innerHTML = m.text ? `Sent: <b>${esc(m.text)}</b>${m.safe ? ` <em>${twist ? "picked for you, half points" : "picked for you"}</em>` : ""}` : "";
      const form = body.querySelector("form");
      if (form) form.classList.toggle("done", !!m.text);
    }
    const w = $("ocWriters");
    if (w) w.innerHTML = writers(s);
    const note = $("ocWaitNote");
    if (note) note.textContent = s.writing ? `${s.writing} still writing.` : "";
  }

  // ---- The pairings, one at a time ---------------------------------------------------------------
  function show(s) {
    const key = `s/${s.round}/${s.si}`;
    if (built === key) return;
    built = key;
    const p = s.pairs[s.pairs.length - 1];
    $("ocBody").innerHTML = `<div class="oc-show">
        <p class="oc-kicker">${s.pile ? "The Pile On" : esc(frameOf(s, s.frame).name)} · ${s.si + 1} of ${s.of}</p>
        ${p ? pairCard(s, p, { pop: true }) : ""}
        <p class="oc-note">${p && p.mine ? "That's your handiwork." : p && p.victim === s.you ? "You did say that. Just not like this." : "Remember your favourite. Voting is next."}</p>
      </div>`;
    AceFX.sound("flip");
  }

  // ---- Vote ----------------------------------------------------------------------------------------
  // Other people's votes only change the count line: the buttons stay put so a tap always lands.
  function vote(s) {
    const body = $("ocBody");
    const my = s.pairs.findIndex(p => p.myVote);
    const key = `v/${s.round}/${my}/${s.spectating ? 1 : 0}`;
    if (built !== key) {
      built = key;
      const fresh = prevKey !== `v/${s.round}`;
      prevKey = `v/${s.round}`;
      body.innerHTML = `<div class="oc-voting">
          <p class="oc-kicker">Which one is the most ridiculous?</p>
          <div class="oc-grid n${s.pairs.length}">${s.pairs.map((p, k) => pairCard(s, p, { tag: "button", can: !s.spectating, pop: fresh, delay: k * 70 })).join("")}</div>
          <p class="oc-note" id="ocVoteNote"></p>
        </div>`;
      body.querySelectorAll("button.oc-pair").forEach(b => b.addEventListener("click", () => { send("vote", { choice: +b.dataset.i }); AceFX.sound("chip"); }));
    }
    $("ocVoteNote").textContent = (my >= 0 ? "Vote in. You can change it until time's up. " : s.spectating ? "" : "Tap your favourite (not your own). ")
      + `${s.voted} of ${s.voters} voted.`;
  }

  // ---- Results ---------------------------------------------------------------------------------------
  function results(s) {
    const key = `r/${s.round}/${s.over ? 1 : 0}`;
    if (built === key) return;
    built = key;
    const rows = s.pairs.slice().sort((a, b) => b.voters.length - a.voters.length);
    let top = "";
    if (s.over) {
      const win = s.board.filter(r => (s.winners || []).includes(r.id));
      const b = s.best;
      top = `<div class="oc-final">
          <p class="oc-kicker">Final scores</p>
          <h2>${esc(win.map(r => r.name).join(" & ") || "Nobody")} <b>${win.length > 1 ? "win" : "wins"}</b></h2>
          ${b ? `<p class="oc-kicker">Out of context of the night</p>${pairCard(s, { frame: b.frame, lead: frameOf(s, b.frame).lead, twist: b.twist, answer: b.answer, pic: b.pic, victim: "", victimName: b.victim, i: 0 })}
            <p class="oc-note">Twisted by ${esc(b.twister)} · ${b.votes} of ${b.total} votes · really asked: ${esc(b.prompt)}</p>` : ""}
        </div>`;
    }
    $("ocBody").innerHTML = `${top}<div class="oc-voting">
        <p class="oc-kicker">${s.pile ? "The Pile On" : `Round ${s.round}`} · who did what</p>
        <div class="oc-grid n${rows.length} full">${rows.map((p, k) => pairCard(s, p, { full: true, pile: s.pile, pop: true, delay: k * 90 })).join("")}</div>
        ${s.pile && rows[0] ? `<p class="oc-truth solo"><small>What ${esc(rows[0].victimName)} was really asked</small>${esc(rows[0].prompt)}${rows[0].vpts ? ` <b>+${rows[0].vpts} for taking it well</b>` : ""}</p>` : ""}
        ${s.over ? "" : `<p class="oc-note">${s.pile ? "" : s.round >= s.rounds ? "Next: the Pile On. One quote, everybody twists it." : `Next: round ${s.round + 1}${s.picture && s.round + 1 === s.rounds ? ", the picture round" : ""}, worth ${s.round + 1}x.`}</p>`}
      </div>`;
    if (s.over && (s.reel || []).length) {
      $("ocBody").insertAdjacentHTML("beforeend", reelHtml(s));
      const save = $("ocReelSave");
      if (save) save.addEventListener("click", () => saveReel(s, save));
    }
    AceFX.sound("chime");
    if (rows[0] && rows[0].top && rows[0].twister === s.you) AceFX.confetti(70);
  }

  // ---- The night's highlights: each round's most-voted pairing, and a picture of them to post -------------
  const reelLabel = (s, h) => h.pile ? "The Pile On" : `Round ${h.round} · ${frameOf(s, h.frame).name}`;
  function reelHtml(s) {
    return `<div class="oc-reel">
        <div class="oc-reel-head"><p class="oc-kicker">Highlights of the night</p>
          <button id="ocReelSave" class="btn" type="button" title="One picture of every round's winner, to post in Discord">Save as image</button></div>
        <ol class="oc-reel-list">${s.reel.map(h => `<li>
          <p class="oc-reel-tag">${esc(reelLabel(s, h))}</p>
          ${pairCard(s, { frame: h.frame, lead: frameOf(s, h.frame).lead, twist: h.twist, answer: h.answer, pic: h.pic, victim: "", victimName: h.victim, i: 0 })}
          <p class="oc-note">Twisted by <b>${esc(h.twister)}</b> · ${h.votes} of ${h.total} vote${h.total === 1 ? "" : "s"}${h.joint ? " (joint top)" : ""} ·
            really ${h.pic ? "doing" : "asked"}: ${esc(h.prompt)}${h.pic && h.pic.by ? ` · <a class="oc-photoby inline" href="pictures/credits.html" target="_blank" rel="noopener">Photo: ${esc(h.pic.by)}, CC BY 2.0</a>` : ""}</p></li>`).join("")}</ol>
      </div>`;
  }
  // Wrap text to a width; returns the lines.
  function wrap(g, text, width) {
    const out = [];
    let line = "";
    for (const word of String(text).split(/\s+/)) {
      const t = line ? line + " " + word : word;
      if (g.measureText(t).width > width && line) { out.push(line); line = word; } else line = t;
    }
    if (line) out.push(line);
    return out;
  }
  const loadImg = src => new Promise(ok => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
  async function saveReel(s, btn) {
    btn.disabled = true;
    try {
      const css = getComputedStyle(document.body);
      const v = (k, d) => (css.getPropertyValue(k) || "").trim() || d;
      const col = { question: v("--q", "#9b8cff"), occasion: v("--o", "#f0a35e"), note: v("--n", "#7fd1b9"), picture: v("--q", "#9b8cff") };
      const display = v("--display", "sans-serif"), body = v("--body", "sans-serif");
      const W = 900, pad = 36, cw = W - pad * 2;
      const c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = W;
      const pics = await Promise.all(s.reel.map(h => h.pic && h.pic.file ? loadImg("pictures/" + encodeURIComponent(h.pic.file)) : null));
      // Lay out first (to know the height), then draw.
      const plan = s.reel.map((h, k) => {
        g.font = `700 30px ${display}`;
        const twist = wrap(g, h.twist, cw - 40);
        g.font = `600 30px ${body}`;
        const quote = h.pic ? [] : wrap(g, `\u201C${h.answer}\u201D`, cw - 40);
        g.font = `400 21px ${body}`;
        const credit = h.pic && h.pic.by ? ` · Photo: ${h.pic.by}, CC BY 2.0` : "";
        const foot = wrap(g, `Twisted by ${h.twister} · ${h.votes} of ${h.total} votes · really ${h.pic ? "doing" : "asked"}: ${h.prompt}${credit}`, cw);
        const picH = pics[k] ? Math.round((cw - 40) * pics[k].height / pics[k].width) : 0;
        const head = 40 + 22 + twist.length * 36 + 14;
        const card = head + (picH ? picH + 20 : 0) + (quote.length ? quote.length * 38 + 66 : 4);
        return { h, twist, quote, foot, picH, head, card, total: 34 + card + 14 + foot.length * 27 + 30 };
      });
      c.height = 150 + plan.reduce((n, x) => n + x.total, 0) + 40;
      g.fillStyle = "#121217"; g.fillRect(0, 0, W, c.height);
      g.fillStyle = "#ffffff"; g.font = `700 44px ${display}`; g.textBaseline = "top";
      g.fillText("OUT OF CONTEXT", pad, 40);
      g.fillStyle = "#9a97a6"; g.font = `600 22px ${body}`;
      g.fillText("ACE Clan · highlights of the night", pad, 96);
      let y = 150;
      plan.forEach((x, k) => {
        const h = x.h;
        g.fillStyle = "#c9c6d4"; g.font = `700 18px ${display}`;
        g.fillText(reelLabel(s, h).toUpperCase(), pad, y);
        y += 34;
        const r = 14;
        g.fillStyle = "#f3ecdc"; g.beginPath(); g.roundRect(pad, y, cw, x.card, r); g.fill();
        g.fillStyle = col[h.frame] || col.question; g.beginPath(); g.roundRect(pad, y, cw, x.head, [r, r, 0, 0]); g.fill();
        g.fillStyle = "#17131f"; g.font = `700 17px ${display}`;
        g.fillText((h.pic ? `${h.victim} posted this with the caption` : frameOf(s, h.frame).lead).toUpperCase(), pad + 20, y + 20);
        g.font = `700 30px ${display}`;
        x.twist.forEach((t, i) => g.fillText(t, pad + 20, y + 50 + i * 36));
        let yy = y + x.head + 16;
        if (x.picH) { g.drawImage(pics[k], pad + 20, yy, cw - 40, x.picH); yy += x.picH + 20; }
        g.fillStyle = "#211c14"; g.font = `600 30px ${body}`;
        x.quote.forEach((t, i) => g.fillText(t, pad + 20, yy + i * 38));
        yy += x.quote.length * 38 + 10;
        g.fillStyle = "#5a5348"; g.font = `700 22px ${display}`;
        g.fillText(h.pic ? "" : `${h.victim}`, pad + 20, yy);
        y += x.card + 14;
        g.fillStyle = "#9a97a6"; g.font = `400 21px ${body}`;
        x.foot.forEach((t, i) => g.fillText(t, pad, y + i * 27));
        y += x.foot.length * 27 + 30;
      });
      const a = document.createElement("a");
      a.href = c.toDataURL("image/png");
      a.download = "ACE Out of Context - highlights.png";
      document.body.appendChild(a); a.click(); a.remove();
      btn.textContent = "Saved ✓";
    } catch (e) {
      btn.textContent = "Couldn't save";
    }
    btn.disabled = false;
  }

  // ---- Scores ------------------------------------------------------------------------------------------
  function board(s) {
    const box = $("ocBoard");
    const before = AceFX.snap(box);
    const rows = s.started ? s.board : s.players.filter(p => p.role === "player").map(p => ({ id: p.id, name: p.name, score: 0, online: p.online }));
    const writing = s.phase === "answer" || s.phase === "twist";
    box.innerHTML = rows.length ? "" : '<li class="muted">Nobody has a seat yet.</li>';
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      li.dataset.key = r.id;
      li.className = (r.id === s.you ? "me " : "") + (r.online === false ? "away " : "") + ((s.winners || []).includes(r.id) ? "winner " : "")
        + (writing && r.playing ? (r.todo ? "busy" : "done") : "");
      li.innerHTML = `${s.started ? `<span class="oc-rank">${i + 1}</span>` : ""}${avatar(s, r.id, r.name, "")}
        <span class="oc-name">${esc(r.name)}</span><span class="oc-score"></span>${r.gained ? `<span class="oc-gain">+${r.gained}</span>` : ""}`;
      const pts = li.querySelector(".oc-score"), was = shown[r.id] ?? r.score;
      if (was !== r.score) AceFX.countUp(pts, was, r.score); else pts.textContent = r.score;
      shown[r.id] = r.score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shown = {};
  }

  // ---- Page ----------------------------------------------------------------------------------------------
  function render(s) {
    const was = state && state.phase;
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    const ph = s.phase, seated = api.me.role === "player";
    const fname = s.pile ? "The Pile On" : frameOf(s, s.frame).name;

    $("ocRound").textContent = !s.started ? "Lobby" : s.over ? "Final scores" : ph === "ready" ? `${s.players.filter(p => p.role === "player").length} players`
      : s.pile ? "The Pile On" : `Round ${s.round} of ${s.rounds} · ${fname}`;

    if (!s.started) lobby(s);
    else if (ph === "answer" || ph === "twist") writing(s);
    else if (ph === "show") show(s);
    else if (ph === "vote") vote(s);
    else if ((ph === "results" || ph === "done") && s.pairs && s.pairs.length) results(s);
    else between(s);
    if (was !== ph && (ph === "answer" || ph === "twist")) AceFX.sound("ding");
    board(s);

    if (!s.started) {
      api.status("Lobby", "Say something innocent. Watch a friend ruin it. 3 to 10 players.");
      api.hint(seated && s.isHost ? "" : seated ? "You've got a seat. Waiting for the leader to start." : "Take a seat in the Players panel to play, or just watch and vote.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another game." : "Waiting for the leader to start another game.");
    } else if (ph === "answer") {
      api.status(`Round ${s.round}: ${s.frame === "picture" ? "pick a photo" : "answer"}`, "Keep it innocent", "go");
      api.hint(!s.mine ? (seated ? "You're dealt in from the next round." : "You're watching. You can still vote.")
        : s.mine.text ? "Sent. You can still change it until time's up." : s.mine.choices ? "Pick a photo before time runs out." : "Answer your prompt before time runs out.", s.mine && !s.mine.text ? "go" : "");
    } else if (ph === "twist") {
      api.status(s.pile ? "The Pile On" : `Round ${s.round}: twist`, s.pile ? "One quote, everybody twists it" : fname, "go");
      api.hint(!s.mine ? (s.pileQuote && s.pileQuote.me ? "It's your quote. Nothing you can do now." : seated ? "You're dealt in from the next round." : "You're watching. You can still vote.")
        : s.mine.text ? "Sent. You can still change it until time's up." : "Write the context that makes it sound terrible.", s.mine && !s.mine.text ? "go" : "");
    } else if (ph === "show") {
      api.status("Here's what they said", `${s.si + 1} of ${s.of}`);
      api.hint("");
    } else if (ph === "vote") {
      api.status("Vote", "Which one is the most ridiculous?", "go");
      api.hint(s.pairs.some(p => p.myVote) ? "Vote in." : "Tap your favourite.", "go");
    } else {
      api.status(ph === "ready" ? "Get ready" : "Results", "");
      api.hint("");
    }
    tickClock();
  }

  AceRoom.start({
    game: "context",
    title: "ACE Out of Context",
    blurb: "Answer an innocent question. Then you're handed someone else's answer, with no idea what they were asked, and you invent the context that makes it sound terrible. Everyone votes for the most ridiculous one.",
    players: "3 to 10 players; anyone watching can vote too.",
    canSkip: true,
    options: [
      { key: "rounds", label: "Length", choices: [["2", "2 rounds + the Pile On"], ["3", "3 rounds + the Pile On"], ["1", "1 round + the Pile On"]] },
      { key: "time", label: "Writing time", choices: [["75", "75 seconds to write"], ["50", "50 seconds"], ["100", "100 seconds"], ["130", "130 seconds"]] },
      { key: "picture", label: "Picture round", choices: [["on", "Picture round before the Pile On"], ["off", "No picture round"]] },
    ],
    myTurn: s => !!(s.mine && !s.mine.text) || (s.phase === "vote" && !s.spectating && !(s.pairs || []).some(p => p.myVote)),
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const id = s.seats[i] && s.seats[i].id, r = (s.board || []).find(x => x.id === id);
      return r ? `${r.score} pts` : "";
    },
    rules: `<ol>
      <li><b>Answer.</b> Everyone gets a different innocent prompt and writes a short, honest answer.</li>
      <li><b>Twist.</b> Your answer goes to another player. They see only what you said, never what you were asked, and write the context that makes it sound as bad or as daft as possible.</li>
      <li>The kind of context changes each round: <b>The Question</b> (what were they really asked?), <b>The Occasion</b> (where did they say this out loud?) and <b>The Note</b> (where was this note left?).</li>
      <li><b>The Picture</b> (if it's switched on) is one more round: you pick one of four stock photos for an innocent reason, and the next player, who only sees the photo, writes the caption you "posted" it with.</li>
      <li><b>Vote.</b> Every pairing is shown, then everyone votes for the most ridiculous one (not the one you twisted). People watching can vote too.</li>
      <li><b>Scoring.</b> The twister gets 100 a vote, and 100 more for the most votes outright. Whoever's words were twisted gets 50 a vote for being a good sport. Each round is worth more than the last: double in round 2, triple in round 3, and so on.</li>
      <li>Stuck? <b>Pick for me</b> fills in a stock line: a stock twist scores half, and a stock answer earns nothing when it's twisted.</li>
      <li><b>The Pile On.</b> The quote that got off lightest comes back. Everyone else twists that same quote, any of the three ways. 300 a vote, 300 more for the most votes, and the quote's owner gets 100 for every vote cast.</li>
    </ol>
    <p class="muted small">Prompts live in <code>party/context/prompts.txt</code>; <code>{player}</code> in a prompt becomes someone's name. <a href="pictures/credits.html" target="_blank" rel="noopener">Photo credits</a>.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      render(s);
    },
  });
})();
