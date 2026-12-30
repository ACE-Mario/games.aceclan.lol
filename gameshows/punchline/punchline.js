// ACE Punchline, online. The server (server/games/punchline.py) hands out prompts, runs the clock,
// keeps who wrote what secret until each reveal, and scores the votes. This page shows whatever the
// current phase needs: your prompts to answer, two answers to vote between, or the reveal.
(() => {
  "use strict";
  const num = v => Number(v || 0).toLocaleString("en-GB");
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MAX = 80, THREE_MAX = 40;
  const MEDAL = ["Gold", "Silver", "Bronze"];
  // The first letters of the words in an answer, with and without little filler words (same rule as the server).
  const FILLERS = new Set(["a", "an", "the", "of", "and", "to", "in", "on", "for", "with", "my", "your", "at", "by", "or", "is"]);
  function initials(text) {
    const words = String(text || "").match(/[A-Za-z0-9']+/g) || [];
    return [words.map(w => w[0].toUpperCase()).join(""),
      words.filter(w => !FILLERS.has(w.toLowerCase())).map(w => w[0].toUpperCase()).join("")];
  }
  const dotted = l => String(l || "").split("").join(". ") + (l ? "." : "");
  let send = null, api = null, state = null, deadline = 0, timer = 0, lastSecond = null;
  let built = "", prevPhase = null, prevKey = "", shownScores = {};

  // ---- Clock ---------------------------------------------------------------------------------
  // A lit dial that empties as the time runs out.
  let clockMax = 1, clockKey = "";
  function tickClock() {
    const s = state, clock = $("stClock");
    if (!clock.querySelector("svg")) {
      clock.innerHTML = '<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="ring-bg" cx="22" cy="22" r="19"/><circle class="ring-fg" cx="22" cy="22" r="19"/></svg><span></span>';
    }
    const timed = s && s.started && !s.over && ["write", "final_write", "vote", "final_vote"].includes(s.phase);
    clock.classList.toggle("off", !timed);
    if (!timed) { clock.classList.remove("low"); return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const key = s.phase + "/" + s.round + "/" + (s.match ? s.match.num : "");
    if (key !== clockKey) { clockKey = key; clockMax = Math.max(left, 1); }
    clockMax = Math.max(clockMax, left);
    const secs = clock.querySelector("span");
    if (secs.textContent !== String(sec)) secs.textContent = String(sec);
    const c = 2 * Math.PI * 19, fg = clock.querySelector(".ring-fg");
    fg.style.strokeDasharray = c;
    fg.style.strokeDashoffset = String(c * (1 - Math.min(1, left / clockMax)));
    const low = left < 10 && left > 0;
    clock.classList.toggle("low", low);
    if (low && sec !== lastSecond) { AceFX.sound("tick"); AceFX.pulse(clock, "beat"); }
    lastSecond = sec;
  }

  const seatOf = (s, id) => (s.seats || []).findIndex(x => x.id === id);
  const seatByName = (s, name) => (s.seats || []).findIndex(x => x.name === name);

  // ---- Lobby: players' own prompts --------------------------------------------------------------
  function lobby(s) {
    const body = $("stBody");
    if (built !== "lobby") {
      built = "lobby";
      body.innerHTML = `
        <div class="title-card">
          <p class="neon"><small>ACE Clan presents</small>Punchline</p>
          <p class="tagline">Write the funniest answer. Win the vote. Each prompt goes to two players, and everyone else votes for the one they like best without knowing who wrote it.</p>
        </div>
        <div class="lobby-grid">
          <section class="lobby-card">
            <h3>Room prompts</h3>
            <form id="addForm" class="add-row" autocomplete="off">
              <label class="sr" for="addText">Add your own prompt</label>
              <input id="addText" maxlength="160" placeholder="e.g. {player}'s worst ever purchase">
              <button class="btn" type="submit">Add</button>
            </form>
            <p class="muted small">Write <code>{player}</code> and it becomes someone's name in the game.</p>
            <ul id="customList" class="custom-list"></ul>
          </section>
          <section class="lobby-card own-pack">
            <h3>ACE Custom pack</h3>
            <p id="ownNote" class="muted small"></p>
            <form id="ownForm" class="own-add" autocomplete="off" hidden>
              <label class="sr" for="ownText">New prompts for the ACE Custom pack</label>
              <textarea id="ownText" rows="3" maxlength="20000" placeholder="Type prompts here, one per line. Paste a whole list if you like."></textarea>
              <button class="btn primary" type="submit">Add to pack</button>
            </form>
            <ul id="ownList" class="custom-list own-list"></ul>
          </section>
        </div>`;
      $("addForm").addEventListener("submit", e => {
        e.preventDefault();
        const text = $("addText").value.trim();
        if (!text) return;
        send("add_prompt", { text });
        $("addText").value = "";
      });
      $("ownForm").addEventListener("submit", e => {
        e.preventDefault();
        const text = $("ownText").value.trim();
        if (!text) return;
        send("pack_add", { text });
        $("ownText").value = "";
      });
      ownKey = null;
    }
    ownPack(s);
    const list = $("customList");
    list.innerHTML = "";
    const on = (s.options || {}).custom !== "off";
    if (!s.custom.length) list.innerHTML = `<li class="muted">No player prompts yet.${on ? "" : " (The leader has them switched off.)"}</li>`;
    s.custom.forEach(c => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="ct"></span><small class="muted"></small>`;
      li.querySelector(".ct").textContent = c.text;
      li.querySelector("small").textContent = "by " + c.by;
      if (c.mine || s.isHost) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "link-btn";
        b.textContent = "Remove";
        b.addEventListener("click", () => send("remove_prompt", { id: c.id }));
        li.appendChild(b);
      }
      list.appendChild(li);
    });
    if (s.custom.length && !on) list.insertAdjacentHTML("afterbegin", '<li class="muted">The leader has player prompts switched off for this game.</li>');
  }

  // The saved ACE Custom pack: the leader adds, edits and deletes prompts; it's kept for every game.
  // Redrawn only when the pack changes, so an edit being typed isn't wiped by other updates.
  let ownKey = null, editing = null;
  function ownPack(s) {
    const mine = Array.isArray(s.own);
    const ticked = String((s.options || {}).pack || "").split(",").includes("own");
    $("ownNote").textContent = mine
      ? `Your own prompts, saved for every game (${s.ownCount}). Tick "ACE Custom" in the Leader box to play with them.${ticked ? " It's ticked." : ""}`
      : `${s.ownCount} saved prompt${s.ownCount === 1 ? "" : "s"}${ticked ? ", in play this game" : ""}. The leader can add and edit them.`;
    $("ownForm").hidden = !mine;
    const key = mine ? JSON.stringify(s.own) + "|" + editing : "-";
    if (key === ownKey) return;
    ownKey = key;
    const list = $("ownList");
    list.innerHTML = "";
    if (!mine) return;
    if (!s.own.length) list.innerHTML = '<li class="muted">Nothing in the pack yet.</li>';
    s.own.slice().reverse().forEach(p => {
      const li = document.createElement("li");
      if (editing === p.id) {
        li.innerHTML = `<form class="own-edit" autocomplete="off"><input maxlength="200"><button class="btn primary" type="submit">Save</button><button class="link-btn" type="button">Cancel</button></form>`;
        const input = li.querySelector("input");
        input.value = p.text;
        li.querySelector("form").addEventListener("submit", e => {
          e.preventDefault();
          editing = null;
          send("pack_edit", { id: p.id, text: input.value });
        });
        li.querySelector(".link-btn").addEventListener("click", () => { editing = null; ownPack(state); });
        list.appendChild(li);
        setTimeout(() => input.focus(), 0);
        return;
      }
      li.innerHTML = `<span class="ct"></span><button class="link-btn" type="button">Edit</button><button class="link-btn del" type="button">Delete</button>`;
      li.querySelector(".ct").textContent = p.text;
      li.querySelector(".link-btn").addEventListener("click", () => { editing = p.id; ownPack(state); });
      li.querySelector(".del").addEventListener("click", () => send("pack_remove", { id: p.id }));
      list.appendChild(li);
    });
  }

  // ---- Writing ---------------------------------------------------------------------------------
  // Built once per round, so typing isn't wiped by other people's updates; later updates only
  // change each card's "sent" line.
  function writing(s) {
    const body = $("stBody");
    const key = `w/${s.round}/${s.phase}/${s.mine ? s.mine.length : 0}`;
    if (built !== key) {
      built = key;
      body.innerHTML = "";
      if (s.phase === "final_write") body.insertAdjacentHTML("beforeend", '<p class="kicker">Everyone gets the same prompt</p>');
      if (!s.mine || !s.mine.length) {
        body.insertAdjacentHTML("beforeend", `<div class="wait"><p class="big">Everyone's writing…</p><div class="writers" id="writers"></div><p class="muted" id="waitNote"></p></div>`);
      }
      const cards = document.createElement("div");
      cards.className = "cards";
      body.appendChild(cards);
      (s.mine || []).forEach((m, i) => cards.appendChild(promptCard(s, m, i, body)));
      if (s.mine && s.mine.length && !matchMedia("(pointer: coarse)").matches) body.querySelector("input").focus();
    }
    (s.mine || []).forEach((m, i) => {
      const card = body.querySelectorAll(".prompt-card")[i];
      if (!card) return;
      card.classList.toggle("done", !!m.answer);
      card.querySelector(".sent").innerHTML = m.answer
        ? `✔ Sent: <b></b>${m.safe ? ' <span class="tag">Picked for you, half points</span>' : ""}` : "";
      if (m.answer) card.querySelector(".sent b").textContent = m.answer.replace(/\n/g, " · ");
      // A swapped prompt (by you or the other writer) changes in place, so nothing you typed is lost.
      const p = card.querySelector(".prompt");
      if (p.textContent !== m.prompt) {
        p.textContent = m.prompt;
        card.classList.remove("swapped"); void card.offsetWidth; card.classList.add("swapped");
        AceFX.sound("flip");
      }
      const swap = card.querySelector(".swap");
      if (swap) swap.hidden = !m.canSwap;
    });
    const note = $("waitNote");
    if (note) note.textContent = s.writing ? `${s.writing} player${s.writing === 1 ? " is" : "s are"} still writing.` : "";
    const writers = $("writers");
    if (writers) {
      writers.innerHTML = "";
      s.board.filter(r => r.playing).forEach(r => {
        const a = AceFX.avatar(r.name, seatOf(s, r.id), r.todo ? "busy" : "done");
        a.title = r.name + (r.todo ? " is writing" : " is done");
        writers.appendChild(a);
      });
    }
  }

  // One prompt to answer. Classic and round prompts get one line; Three of a kind gets three short lines; Initials
  // shows the three letters and lights each one up as your words match it.
  function promptCard(s, m, i, body) {
    const card = document.createElement("form");
    const kind = m.kind || "classic";
    card.className = `prompt-card pop-in k-${kind}`;
    card.style.setProperty("--d", i * 90 + "ms");
    card.autocomplete = "off";
    const lines = kind === "three" ? [0, 1, 2] : [0];
    const max = kind === "three" ? THREE_MAX : MAX;
    card.innerHTML = `
      <span class="stamp" aria-hidden="true">Sent</span>
      <p class="prompt"></p>
      ${kind === "letters" ? `<p class="letters" aria-label="Every word starts with ${esc(dotted(m.letters))}">${m.letters.split("").map(c => `<b>${esc(c)}</b>`).join("")}</p>` : ""}
      <div class="write-rows">${lines.map(k => `
        <div class="write-row">
          <label class="sr" for="ans${i}_${k}">${kind === "three" ? `Answer ${k + 1} of 3` : "Your answer"}</label>
          ${kind === "three" ? `<span class="num" aria-hidden="true">${k + 1}</span>` : ""}
          <input id="ans${i}_${k}" maxlength="${max}" placeholder="${kind === "letters" ? esc(dotted(m.letters)) + "…" : kind === "three" ? `Answer ${k + 1}…` : "Your answer…"}" enterkeyhint="${k === lines.length - 1 ? "send" : "next"}">
          ${k === lines.length - 1 ? '<button class="send-btn" type="submit">Send</button>' : ""}
        </div>`).join("")}</div>
      <div class="card-foot">
        <span class="sent"></span>
        <span class="count muted small"></span>
        ${s.phase === "write" ? '<button class="link-btn swap" type="button" title="Swap this prompt for a new one (once a game, before anyone answers it)">New prompt</button>' : ""}
        <button class="link-btn pick" type="button" title="A stock answer for half points">Pick for me</button>
      </div>`;
    card.querySelector(".prompt").textContent = m.prompt;
    const inputs = [...card.querySelectorAll("input")];
    if (m.answer && !m.safe) {
      const parts = kind === "three" ? m.answer.split("\n") : [m.answer];
      inputs.forEach((inp, k) => { inp.value = parts[k] || ""; });
    }
    const count = () => {
      const len = inputs.reduce((n, inp) => n + inp.value.length, 0);
      card.querySelector(".count").textContent = kind === "three" ? `${inputs.filter(x => x.value.trim()).length}/3` : `${len}/${max}`;
      if (kind === "letters") {
        // Light each letter whose word is in place, so it's clear what still needs to change.
        const [full, short] = initials(inputs[0].value), got = full === m.letters ? full : short;
        card.querySelectorAll(".letters b").forEach((b, k) => b.classList.toggle("ok", got[k] === m.letters[k]));
        card.classList.toggle("fits", full === m.letters || short === m.letters);
      }
    };
    inputs.forEach(inp => inp.addEventListener("input", count));
    count();
    inputs.forEach((inp, k) => inp.addEventListener("keydown", e => {
      if (e.key === "Enter" && k < inputs.length - 1) { e.preventDefault(); inputs[k + 1].focus(); }
    }));
    card.addEventListener("submit", e => {
      e.preventDefault();
      const vals = inputs.map(x => x.value.trim());
      const gap = vals.findIndex(v => !v);
      if (gap >= 0) { inputs[gap].focus(); return; }
      if (kind === "letters" && !card.classList.contains("fits")) AceFX.pulse(card.querySelector(".letters"), "beat");
      // (the server checks the letters too and says what's wrong if they don't fit)
      send("answer", kind === "three" ? { prompt: i, parts: vals } : { prompt: i, text: vals[0] });
      AceFX.sound("chip");
      const next = [...body.querySelectorAll(".prompt-card")][i + 1];
      const ni = next && next.querySelector("input");
      if (ni && !ni.value) ni.focus();
      else inputs.forEach(x => x.blur());
    });
    card.querySelector(".pick").addEventListener("click", () => send("pick_for_me", { prompt: i }));
    const swap = card.querySelector(".swap");
    if (swap) {
      swap.hidden = !m.canSwap;
      swap.addEventListener("click", () => send("swap", { prompt: i }));
    }
    return card;
  }

  // ---- Voting and reveals ---------------------------------------------------------------------
  // One answer as a speech bubble. On the reveal it gains who wrote it, the points, a vote bar
  // and the voters' faces.
  function answerButton(a, i, opts) {
    const s = state;
    const b = document.createElement("button");
    b.type = "button";
    b.className = `ans a${i % 2}` + (opts.mine ? " mine" : "") + (opts.win ? " win" : "") + (opts.show ? " shown" : "")
      + (opts.pop ? " pop-in" : "") + (opts.show && opts.total && !opts.win && opts.anyWin ? " dim" : "");
    b.style.setProperty("--d", i * 120 + "ms");
    b.disabled = !opts.can;
    b.innerHTML = `<span class="text"></span>`;
    const t = b.querySelector(".text");
    if (a.text && a.text.includes("\n")) {            // Three of a kind: three short answers as a list
      t.classList.add("list");
      a.text.split("\n").forEach(line => { const li = document.createElement("span"); li.textContent = line; t.appendChild(li); });
    } else t.textContent = a.text || "(no answer)";
    const ribbon = opts.win ? (opts.rank || "Winner") : opts.medal != null ? `${MEDAL[opts.medal]} pick` : opts.mine ? "Your vote" : a.own && !opts.show ? "Yours" : "";
    if (ribbon) b.insertAdjacentHTML("afterbegin", `<span class="ribbon${opts.medal != null ? " m" + opts.medal : ""}">${esc(ribbon)}</span>`);
    if (opts.medal != null) b.classList.add("picked", "m" + opts.medal);
    if (opts.show) {
      const who = document.createElement("span");
      who.className = "by";
      who.appendChild(AceFX.avatar(a.name, seatOf(s, a.by)));
      who.insertAdjacentHTML("beforeend", "<b></b>");
      who.querySelector("b").textContent = a.name;
      if (a.safe) who.insertAdjacentHTML("beforeend", '<span class="tag">Picked for them</span>');
      b.appendChild(who);
      if (a.medals && a.medals.some(Boolean)) {        // Last Laugh: how many gold / silver / bronze picks it got
        const md = document.createElement("span");
        md.className = "medals";
        a.medals.forEach((n, k) => { if (n) md.insertAdjacentHTML("beforeend", `<i class="m${k}" title="${MEDAL[k]}">${n}</i>`); });
        b.appendChild(md);
      }
      b.insertAdjacentHTML("beforeend", `<span class="pts${a.pts ? "" : " zero"}">+${num(a.pts)}</span>`);
      // The bar shows the share of votes; in the Last Laugh (medals) it shows the share of the points instead.
      const pct = a.medals ? (opts.ptsTotal ? Math.round(100 * (a.pts || 0) / opts.ptsTotal) : 0)
        : opts.total ? Math.round(100 * a.voters.length / opts.total) : 0;
      b.insertAdjacentHTML("beforeend", `<span class="meter" aria-hidden="true"><i style="--w:${pct}%"></i></span>`);
      const v = document.createElement("span");
      v.className = "voters";
      if (a.voters.length) {
        v.insertAdjacentHTML("beforeend", `<span class="pct">${pct}%</span>`);
        a.voters.forEach((n, k) => {
          const av = AceFX.avatar(n, seatByName(s, n) >= 0 ? seatByName(s, n) : 8 + k);
          av.style.setProperty("--i", k);
          av.title = n;
          v.appendChild(av);
        });
        v.setAttribute("aria-label", `${a.voters.length} vote${a.voters.length === 1 ? "" : "s"}: ${a.voters.join(", ")}`);
      } else v.textContent = "No votes";
      b.appendChild(v);
    }
    const choice = opts.choice ?? i;
    if (opts.can) b.addEventListener("click", () => { send("vote", { choice }); AceFX.sound("chip"); });
    return b;
  }

  // While voting, other people's votes only move the vote dots: the buttons stay put, so a tap that
  // lands as an update arrives still counts.
  let voteSig = "";
  function sameVote(sig, voted, voters) {
    const dots = $("stBody").querySelector(".vote-note .vote-dots");
    if (sig !== voteSig || !dots) { voteSig = sig; return false; }
    dots.replaceWith(voteDots(voted, voters));
    return true;
  }

  function match(s) {
    const m = s.match, show = s.phase === "reveal";
    const key = `m/${s.round}/${m.num}/${s.phase}`;
    if (s.phase === "vote" && built === key && sameVote(`${key}/${m.myVote}/${s.over}`, m.voted, m.voters)) return;
    if (s.phase === "vote") voteSig = `${key}/${m.myVote}/${s.over}`;
    const fresh = key !== prevKey;
    const body = $("stBody");
    built = key;
    body.innerHTML = `<p class="prompt big-prompt"></p><div class="versus"></div><p class="vote-note"></p>`;
    body.querySelector(".prompt").textContent = m.prompt;
    const vs = body.querySelector(".versus");
    const top = show ? Math.max(...m.answers.map(a => a.voters.length)) : -1;
    const total = show ? m.answers.reduce((n, a) => n + a.voters.length, 0) : 0;
    const winner = show && top > 0 && m.answers.filter(x => x.voters.length === top).length === 1;
    m.answers.forEach((a, i) => {
      if (i === 1) vs.insertAdjacentHTML("beforeend", '<span class="vs" aria-hidden="true">VS</span>');
      vs.appendChild(answerButton(a, i, {
        can: s.phase === "vote" && !m.iWrote && !s.over, mine: m.myVote === i && !show, show, pop: fresh, total, anyWin: winner,
        win: winner && a.voters.length === top,
      }));
    });
    const sweep = show && m.answers.some(a => a.voters.length && a.voters.length === m.voted && m.voted > 1);
    if (show && (m.note === "jinx" || sweep)) {
      body.querySelector(".vote-note").insertAdjacentHTML("beforebegin",
        m.note === "jinx" ? '<p class="big-stamp jinx">Jinx!</p>' : '<p class="big-stamp sweep">Clean sweep!</p>');
    }
    let note = "";
    if (m.note === "jinx") note = "Jinx! You both wrote the same thing. No points.";
    else if (m.note === "walkover") note = "Only one answer came in, so it wins by walkover.";
    else if (s.phase === "vote") note = m.iWrote ? "You wrote one of these. Sit back and hope." : m.myVote != null ? "Vote in. You can change it until time's up." : "Tap the answer you like best.";
    else if (sweep) note = "Every vote went one way: +250 bonus.";
    else if (show && m.myVote != null) note = `You voted for ${m.answers[m.myVote] ? m.answers[m.myVote].name : "?"}.`;
    const noteEl = body.querySelector(".vote-note");
    noteEl.textContent = note.trim();
    if (s.phase === "vote") noteEl.appendChild(voteDots(m.voted, m.voters));
    if (fresh && show) AceFX.sound(m.note === "jinx" ? "buzz" : "chime");
    if (fresh && show && sweep) AceFX.confetti(90);
    if (fresh && !show) AceFX.sound("flip");
    prevKey = key;
  }

  function final(s) {
    const f = s.final, show = s.phase !== "final_vote";
    const key = `f/${s.phase}`;
    const picks = f.myVotes || (f.myVote != null ? [f.myVote] : []);
    const sig = `${key}/${picks.join(",")}/${s.over}`;
    if (s.phase === "final_vote" && built === key && sameVote(sig, f.voted, f.voters)) return;
    if (s.phase === "final_vote") voteSig = sig;
    const fresh = key !== prevKey;
    const body = $("stBody");
    built = key;
    body.innerHTML = `<p class="prompt big-prompt"></p><div class="final-grid"></div><p class="vote-note"></p>`;
    body.querySelector(".prompt").textContent = f.prompt;
    if (f.kind === "letters" && f.letters) body.querySelector(".prompt").insertAdjacentHTML("beforeend", ` <span class="letters inline">${f.letters.split("").map(c => `<b class="ok">${esc(c)}</b>`).join("")}</span>`);
    if (f.kind === "three" || f.kind === "letters") body.querySelector(".prompt").insertAdjacentHTML("afterbegin", `<small class="style-tag">${f.kind === "three" ? "Three of a kind" : "Initials"}</small>`);
    const grid = body.querySelector(".final-grid");
    let rows = f.answers.map((a, i) => ({ a, i }));
    if (show) rows = rows.sort((x, y) => (y.a.pts || 0) - (x.a.pts || 0) || y.a.voters.length - x.a.voters.length);
    const top = show && rows.length ? rows[0].a.voters.length : -1;
    const total = show ? rows.reduce((n, r) => n + r.a.voters.length, 0) : 0;
    const ptsTotal = show ? rows.reduce((n, r) => n + (r.a.pts || 0), 0) : 0;
    rows.forEach(({ a, i }, k) => {
      const medal = !show && picks.includes(i) ? picks.indexOf(i) : null;
      const b = answerButton(a, k, {
        choice: i, can: s.phase === "final_vote" && !a.own, mine: false, medal, show, pop: fresh, total, ptsTotal, anyWin: top > 0,
        win: show && top > 0 && rows[0].a.pts > 0 && a.pts === rows[0].a.pts, rank: "Last Laugh",
      });
      if (a.own && !show) b.classList.add("own");
      grid.appendChild(b);
    });
    const noteEl = body.querySelector(".vote-note");
    const med = f.medals || [300, 200, 100], n = f.myPicks || 0;
    noteEl.textContent = s.phase === "final_vote"
      ? (picks.length >= n && n ? "All your picks are in. Tap one again to take it back."
        : `Tap your ${n === 1 ? "favourite" : `top ${n} in order`}: ${MEDAL.slice(0, n).map((m, k) => `${m.toLowerCase()} ${med[k]}`).join(", ")}. ${picks.length ? `${n - picks.length} to go.` : ""}`)
      : `Gold picks were worth ${med[0]}, silver ${med[1]}, bronze ${med[2]}.`;
    if (s.phase === "final_vote") noteEl.appendChild(voteDots(f.voted, f.voters));
    if (fresh) AceFX.sound(show ? "chime" : "flip");
    prevKey = key;
  }

  function between(s) {
    const body = $("stBody");
    const key = `b/${s.phase}/${s.round}`;
    if (built === key) return;
    built = key;
    if (s.phase === "ready") {
      body.innerHTML = `<div class="title-card"><p class="kicker">Get ready</p><p class="neon">Punchline</p>
        <div class="burst"><span>${s.rounds} round${s.rounds > 1 ? "s" : ""}<b>+1</b>Last Laugh</span></div>
        <p class="tagline">Prompts are on their way. Keep it funny.</p></div>`;
      return;
    }
    const best = s.board.filter(r => r.gained).sort((a, b) => b.gained - a.gained)[0];
    const last = s.round >= s.rounds;
    body.innerHTML = `<div class="title-card"><p class="kicker">Round ${s.round} complete</p>
      <div class="burst"><span>${last ? "Next up<b>Last</b>Laugh" : `Round ${s.round + 1}<b>${s.round + 1}x</b>points`}</span></div>
      <p class="big best"></p></div>`;
    body.querySelector(".best").textContent = best ? `Best round: ${best.name} with +${num(best.gained)}` : "";
  }

  // ---- Scores ------------------------------------------------------------------------------------
  // The contestants' desks: avatar, name, a lamp (amber while writing, green when done, pink when
  // their answer is on screen) and the score on a lit display.
  function board(s) {
    const box = $("board");
    box.hidden = !!(s.over && s.board && s.board.length <= 3);   // the podium already shows everyone
    const before = AceFX.snap(box);
    box.innerHTML = "";
    const rows = s.started ? s.board : s.players.filter(p => p.role === "player").map(p => ({ id: p.id, name: p.name, score: 0, online: p.online }));
    if (!rows.length) box.innerHTML = '<li class="muted">Nobody has a seat yet.</li>';
    const writing = s.phase === "write" || s.phase === "final_write";
    const spot = s.phase === "reveal" && s.match ? s.match.answers.map(a => a.by) : [];
    const lead = s.started && rows.length && rows[0].score > 0 ? rows[0].score : null;
    rows.forEach((r, i) => {
      const li = document.createElement("li");
      li.className = "desk" + (r.id === s.you ? " me" : "") + (r.online === false ? " away" : "") +
        ((s.winners || []).includes(r.id) ? " winner" : "") + (writing && r.playing ? (r.todo ? " busy" : " done") : "") +
        (spot.includes(r.id) ? " spot" : "") + (lead != null && r.score === lead ? " lead" : "");
      li.dataset.key = r.id;
      li.innerHTML = `<span class="desk-rank"></span><span class="desk-gain"></span><div class="desk-top"></div>
        <div class="desk-front"><span class="desk-name"></span><span class="desk-pts"></span></div>`;
      const seat = seatOf(s, r.id);
      li.insertBefore(AceFX.avatar(r.name, seat >= 0 ? seat : i), li.querySelector(".desk-top"));
      li.querySelector(".desk-rank").textContent = s.started ? i + 1 : "";
      if (!s.started) li.querySelector(".desk-rank").remove();
      li.querySelector(".desk-name").textContent = r.name;
      li.title = r.name + (writing && r.todo ? " is writing" : "");
      li.querySelector(".desk-gain").textContent = r.gained ? `+${num(r.gained)}` : "";
      const pts = li.querySelector(".desk-pts");
      const was = shownScores[r.id] ?? r.score;
      if (was !== r.score) AceFX.countUp(pts, was, r.score, num);
      else pts.textContent = num(r.score);
      shownScores[r.id] = r.score;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
    if (!s.started) shownScores = {};
  }

  function voteDots(n, of) {
    const d = document.createElement("span");
    d.className = "vote-dots";
    d.setAttribute("aria-label", `${n} of ${of} voted`);
    d.title = `${n} of ${of} voted`;
    for (let k = 0; k < of; k++) d.insertAdjacentHTML("beforeend", `<i class="${k < n ? "on" : ""}"></i>`);
    return d;
  }

  function podium(s) {
    const box = $("podium");
    box.hidden = !s.over || !s.board;
    if (box.hidden) { nightLine(s); recap(s); return; }
    box.innerHTML = "";
    const top = s.board.slice(0, 3);
    [1, 0, 2].forEach(k => {
      const r = top[k];
      if (!r) return;
      const d = document.createElement("div");
      d.className = "step p" + (k + 1);
      d.appendChild(AceFX.avatar(r.name, seatOf(s, r.id), "lg"));
      const name = document.createElement("b");
      name.textContent = r.name;
      const pts = document.createElement("span");
      pts.textContent = `${num(r.score)} pts`;
      const block = document.createElement("div");
      block.className = "block";
      block.textContent = k + 1;
      d.append(name, pts, block);
      box.appendChild(d);
    });
    nightLine(s);
    recap(s);
  }

  // After the show: the awards and every matchup of the night, so the best lines can be read again (and screenshotted).
  let recapKey = "";
  function recap(s) {
    let box = $("recap");
    if (!box) {
      box = document.createElement("section");
      box.id = "recap";
      box.className = "recap";
      ($("nightLine") || $("podium")).after(box);
    }
    box.hidden = !(s.over && (s.history || []).length);
    if (box.hidden) { recapKey = ""; return; }
    const key = JSON.stringify([s.history.length, s.awards, s.round]);
    if (key === recapKey) return;
    recapKey = key;
    box.innerHTML = "";
    if ((s.awards || []).length) {
      const aw = document.createElement("div");
      aw.className = "awards";
      s.awards.forEach(a => {
        const d = document.createElement("div");
        d.className = "award";
        d.innerHTML = "<small></small><b></b><span></span>";
        d.querySelector("small").textContent = a.title;
        d.querySelector("b").textContent = a.name;
        d.querySelector("span").textContent = a.why;
        aw.appendChild(d);
      });
      box.appendChild(aw);
    }
    const det = document.createElement("details");
    det.className = "matchups";
    det.open = false;                                   // closed at first, so the podium still fits the screen
    det.innerHTML = `<summary>Every matchup (${s.history.length})</summary><ol></ol>`;
    const ol = det.querySelector("ol");
    s.history.forEach(h => {
      const li = document.createElement("li");
      li.className = h.final ? "final" : h.note || "";
      li.innerHTML = `<p class="mu-prompt"><small></small><span></span></p><div class="mu-answers"></div>`;
      li.querySelector("small").textContent = h.final ? "Last Laugh" : `Round ${h.round}` + (h.note === "jinx" ? " · Jinx" : h.note === "walkover" ? " · Walkover" : "");
      li.querySelector("span").textContent = h.prompt;
      const ans = li.querySelector(".mu-answers");
      (h.answers || []).forEach(a => {
        const row = document.createElement("div");
        row.className = "mu-ans" + (a.win ? " win" : "");
        row.innerHTML = `<q></q><span class="mu-by"></span>`;
        row.querySelector("q").textContent = a.text.replace(/\n/g, " · ");
        row.querySelector(".mu-by").textContent = `${a.name}${a.safe ? " (picked for them)" : ""} · ${a.votes} vote${a.votes === 1 ? "" : "s"} · +${num(a.pts)}`;
        ans.appendChild(row);
      });
      ol.appendChild(li);
    });
    box.appendChild(det);
  }

  // Under the podium: the Line of the Night (the answer that won its vote most convincingly).
  function nightLine(s) {
    let n = $("nightLine");
    if (!n) {
      n = document.createElement("div");
      n.id = "nightLine";
      n.className = "night-line";
      $("podium").after(n);
    }
    n.hidden = !(s.over && s.night);
    if (!n.hidden) {
      n.innerHTML = '<p class="kicker">Line of the night</p><small></small><q></q><span></span>';
      n.querySelector("small").textContent = s.night.prompt;
      n.querySelector("q").textContent = s.night.text.replace(/\n/g, " · ");
      n.querySelector("span").textContent = `${s.night.name} · ${s.night.votes} of ${s.night.total} vote${s.night.total === 1 ? "" : "s"}`;
    }
  }

  // ---- Page ----------------------------------------------------------------------------------------
  function render(s) {
    if (window.AceShowbook) AceShowbook.update(s);
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    const seated = api.me.role === "player";
    const ph = s.phase;

    $("stRound").textContent = !s.started ? "Lobby" : s.over ? "Final scores"
      : ph && ph.startsWith("final") ? "The Last Laugh"
      : ph === "vote" || ph === "reveal" ? `Round ${s.round} · Matchup ${s.match.num} of ${s.match.of}`
      : ph === "ready" ? `${s.rounds} round${s.rounds > 1 ? "s" : ""} + the Last Laugh` : `Round ${s.round} of ${s.rounds}`;

    if (!s.started) lobby(s);
    else if (ph === "write" || ph === "final_write") writing(s);
    else if (ph === "vote" || ph === "reveal") match(s);
    else if ((ph === "final_vote" || ph === "final_reveal" || ph === "done") && s.final) final(s);
    else between(s);
    if (prevPhase !== ph && (ph === "write" || ph === "final_write")) AceFX.sound("ding");

    board(s);
    podium(s);
    prevPhase = ph;

    const todo = (s.mine || []).filter(m => !m.answer).length;
    if (!s.started) {
      api.status("Lobby", "Write funny answers, vote for the best. 3 to 12 players.");
      api.hint(seated ? "You've got a seat. Add some prompts of your own while you wait." : "Take a seat in the Players panel to play, or just watch and vote.");
    } else if (s.over) {
      api.status("Final scores", s.result, "win");
      api.hint(s.isHost ? "Press Play again for another game. Player prompts are kept." : "Waiting for the leader to start another game.");
    } else if (ph === "write" || ph === "final_write") {
      const style = ph === "final_write" ? { three: "Three of a kind", letters: "Initials" }[s.kind] : "";
      api.status(ph === "final_write" ? "The Last Laugh" + (style ? `: ${style}` : "") : `Round ${s.round}: write`, `${s.limit} seconds`, "go");
      api.hint(!(s.mine || []).length ? (seated ? "You'll get prompts from the next round." : "You're watching. You can still vote.")
        : todo ? `Answer ${todo === 1 ? "your last prompt" : `your ${todo} prompts`} before time runs out.` : "All sent. You can still change an answer until time's up.", todo ? "go" : "");
    } else if (ph === "vote" || ph === "final_vote") {
      const iWrote = ph === "vote" && s.match.iWrote;
      api.status("Vote", ph === "final_vote" ? "Pick your favourites in order" : "Which answer is funnier?", "go");
      api.hint(iWrote ? "One of these is yours. No voting for yourself."
        : ph === "final_vote" ? "Gold, silver, bronze: tap your favourites in order." : "Tap the answer you like best.", iWrote ? "" : "go");
    } else {
      api.status(ph === "ready" ? "Get ready" : ph === "scores" ? "Scores" : "Results", "");
      api.hint("");
    }
    tickClock();
  }

  function start(packChoices) {
    // Big screens: zoom the show to fit the window with no scrolling. Phones scroll instead (zooming makes the text tiny).
    if (matchMedia("(min-width: 641px)").matches) document.body.classList.add("stage-fit");
    AceRoom.start({
      game: "punchline",
      title: "ACE Punchline",
      blurb: "Write the funniest answer to a prompt, then vote for your favourites. The crowd decides who's funny.",
      players: "3 to 12 players; anyone watching can vote too.",
      canSkip: true,
      options: [
        { key: "pack", label: "Prompts (tick as many as you like)", choices: packChoices, multi: true },
        { key: "rounds", label: "Length", choices: [["2", "2 rounds + Last Laugh"], ["1", "1 round + Last Laugh"], ["3", "3 rounds + Last Laugh"]] },
        { key: "time", label: "Writing time", choices: [["90", "90 seconds to write"], ["60", "60 seconds"], ["120", "120 seconds"], ["150", "150 seconds"]] },
        { key: "custom", label: "Player prompts", choices: [["on", "Use prompts players add"], ["off", "Only the built-in prompts"]] },
        { key: "final", label: "Last Laugh", choices: [["classic", "Last Laugh: one answer each"], ["three", "Last Laugh: Three of a kind"], ["letters", "Last Laugh: Initials"], ["mix", "Last Laugh: surprise me"]] },
      ],
      myTurn: s => (s.mine || []).some(m => !m.answer) || (s.phase === "vote" && s.match && !s.match.iWrote && s.match.myVote == null)
        || (s.phase === "final_vote" && s.final && (s.final.myVotes || []).length < (s.final.myPicks || 0)),
      iWon: s => (s.winners || []).includes(s.you),
      seatTag: (i, s) => {
        const id = s.seats[i] && s.seats[i].id, r = (s.board || []).find(x => x.id === id);
        return r ? `${num(r.score)} pts` : "";
      },
      rules: `<ol>
        <li>Each round, everyone gets two prompts and writes the funniest answer they can before time runs out.</li>
        <li>Every prompt went to two players. Their answers go head to head, and everyone else votes for the one they like best, without knowing who wrote which.</li>
        <li>Each matchup shares 1,000 points by votes, plus 250 for a clean sweep. Round 2 is worth double, round 3 triple.</li>
        <li>Stuck? <b>Pick for me</b> fills in a stock answer, but it only scores half. Hate a prompt? <b>New prompt</b> swaps it once a game, as long as nobody has answered it yet.</li>
        <li>Write the same thing as your opponent and it's a jinx: no points for either of you.</li>
        <li>The Last Laugh: one prompt for everybody. Everyone picks their top three in order: gold is 300, silver 200, bronze 100. Most points wins.</li>
        <li>The leader picks the Last Laugh style: one answer each, <b>Three of a kind</b> (three short answers to a list prompt) or <b>Initials</b> (a phrase whose words start with three letters, e.g. <i>G. P. T.</i>: <i>Goblins Pay Taxes</i>).</li>
      </ol>
      <p class="muted small">In the lobby anyone can add prompts for that room, and the leader can fill the <b>ACE Custom</b> pack, which is saved for every game; <code>{player}</code> in a prompt becomes someone's name. Built-in prompts live in <code>punchline/prompts.txt</code>.</p>`,
      render(s, a) {
        api = a;
        send = a.send;
        render(s);
      },
    });
  }

  // The prompt packs for the start screen come from the same file the server reads.
  fetch("prompts.txt", { cache: "no-store" }).then(r => r.ok ? r.text() : "").catch(() => "").then(text => {
    const packs = [];
    let cur = null;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const m = line.match(/^\[(\w+)\]\s*(.*)$/);
      if (m) { cur = { key: m[1], name: m[2] || m[1], n: 0 }; packs.push(cur); }
      else if (cur) cur.n++;
    }
    // Packs whose key starts with "_" feed the Last Laugh styles, so they aren't tickable.
    const choices = packs.filter(p => p.n && !p.key.startsWith("_")).map(p => [p.key, `${p.name} (${p.n})`]);
    choices.push(["own", "ACE Custom (your saved prompts)"]);
    start(choices.length ? choices : [["league", "League of Legends"], ["valorant", "VALORANT"], ["clan", "Clan life"], ["everyday", "Everyday stuff"]]);
  });
})();
