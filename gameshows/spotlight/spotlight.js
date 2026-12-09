// ACE Spotlight, online. The server (server/games/spotlight.py) runs the clock, picks the questions and checks
// the answers. This page draws the studio: the chair under the light, the clock, the question, the contestant's
// answer as they type it, and the scoreboard. Everyone else can play along quietly on their own screen.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ROUND = { spec: "Specialist subject", general: "General knowledge" };

  let api = null, state = null, send = null;
  let clockEnd = 0, phaseEnd = 0, ticker = 0, lastSecond = null;
  let seenAnswer = -1, prevPhase = null, prevQn = null, typingTimer = 0, sentTyping = "";
  let liveHooked = false;

  const fmt = sec => {
    sec = Math.max(0, Math.ceil(sec));
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  };
  const subjectName = (s, id) => ((s.subjects || []).find(x => x.id === id) || {}).name || "";

  // ---- Lobby: who's playing and the subject picker ---------------------------------------------
  let pickerBuilt = "";
  function buildPicker(s) {
    const key = (s.subjects || []).map(x => x.id).join(",") + "|" + JSON.stringify(s.subjectRecords || {});
    if (pickerBuilt === key) return;
    pickerBuilt = key;
    const groups = {};
    for (const sub of s.subjects || []) (groups[sub.group] = groups[sub.group] || []).push(sub);
    const box = $("subjectList");
    box.innerHTML = "";
    const order = ["Games", "Film & TV", "Sport", "Music", "Science & nature", "History", "Geography", "Arts", "Lifestyle"];
    const names = Object.keys(groups).sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
    const random = document.createElement("button");
    random.type = "button";
    random.className = "sp-subject sp-random";
    random.dataset.id = "";
    random.dataset.search = "surprise me random";
    random.innerHTML = "<b>Surprise me</b><small>A random subject when the show starts</small>";
    random.addEventListener("click", () => send("subject", { subject: "" }));
    for (const g of names) {
      const sec = document.createElement("section");
      sec.className = "sp-group";
      sec.innerHTML = `<h3>${esc(g)}</h3><div class="sp-group-list"></div>`;
      const list = sec.querySelector(".sp-group-list");
      groups[g].sort((a, b) => a.name.localeCompare(b.name)).forEach(sub => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "sp-subject";
        b.dataset.id = sub.id;
        b.dataset.search = (sub.name + " " + sub.blurb + " " + g).toLowerCase();
        b.title = sub.blurb;
        const rec = (s.subjectRecords || {})[sub.id];
        b.innerHTML = `<b>${esc(sub.name)}</b><small>${esc(sub.blurb)}</small><i>${sub.count} questions${rec ? ` · record ${rec.score} (${esc(rec.name)})` : ""}</i>`;
        b.addEventListener("click", () => send("subject", { subject: sub.id }));
        list.appendChild(b);
      });
      box.appendChild(sec);
    }
    box.prepend(random);
    if (!$("subjectSearch").dataset.on) { $("subjectSearch").dataset.on = "1"; $("subjectSearch").addEventListener("input", filterSubjects); }
    filterSubjects();
  }
  function filterSubjects() {
    const q = $("subjectSearch").value.trim().toLowerCase();
    document.querySelectorAll("#subjectList .sp-subject").forEach(b => { b.hidden = !!q && !b.dataset.search.includes(q); });
    document.querySelectorAll("#subjectList .sp-group").forEach(g => { g.hidden = !g.querySelector(".sp-subject:not([hidden])"); });
  }

  function lobby(s) {
    const show = !s.started || s.over;
    $("lobby").hidden = !show;
    if (!show) return;
    $("lobby").querySelector(".sp-title").hidden = !!s.over;
    const seated = s.players.filter(p => p.role === "player");
    const box = $("contestants");
    box.innerHTML = "";
    if (!seated.length) box.innerHTML = '<p class="muted">Nobody has a seat yet. Take one in the Room panel.</p>';
    seated.forEach((p, i) => {
      const d = document.createElement("div");
      d.className = "sp-contestant" + (p.id === s.you ? " me" : "");
      d.appendChild(AceFX.avatar(p.name, i));
      const pick = subjectName(s, (s.picks || {})[p.id]);
      d.insertAdjacentHTML("beforeend", `<div><b>${esc(p.name)}</b><span>${pick ? esc(pick) : "<em>Picking a subject…</em>"}</span></div>`);
      box.appendChild(d);
    });
    const me = s.players.find(p => p.id === s.you) || {};
    $("picker").hidden = me.role !== "player";
    if (me.role === "player") {
      buildPicker(s);
      document.querySelectorAll("#subjectList .sp-subject").forEach(b => b.classList.toggle("on", (b.dataset.id || null) === (s.myPick || null)));
    }
  }

  // ---- The show ---------------------------------------------------------------------------------
  function contestant(s) {
    return s.turn != null && s.board ? s.board[s.turn] : null;
  }

  function announce(s) {
    const box = $("announce");
    const c = contestant(s);
    let html = "";
    if (s.phase === "intro") {
      const order = s.order.map(i => s.board[i]);
      html = `<p class="sp-kicker">Round ${s.round === "spec" ? 1 : 2}</p>
        <h2>${ROUND[s.round]}</h2>
        <p class="muted">${s.round === "spec" ? `${fmt(s.clock)} each on the subject you chose.` : `${fmt(s.clock)} each. Lowest score goes first.`}</p>
        <ol class="sp-order">${order.map(r => `<li>${esc(r.name)}${s.round === "general" ? ` <small>${r.total} pts</small>` : ` <small>${esc(r.subject)}</small>`}</li>`).join("")}</ol>`;
    } else if (s.phase === "walk" && c) {
      const n = s.pos + 1;
      html = s.round === "spec"
        ? `<p class="sp-kicker">Contestant ${n} of ${s.order.length}</p><h2>${esc(c.name)}</h2>
           <p class="sp-subline">Specialist subject: <b>${esc(c.subject)}</b></p>
           <p class="muted">Your ${fmt(s.clock)} starts in <b class="sp-count" data-count></b></p>`
        : `<p class="sp-kicker">General knowledge</p><h2>${esc(c.name)}</h2>
           <p class="sp-subline">You have <b>${c.total}</b> point${c.total === 1 ? "" : "s"} and ${c.passes} pass${c.passes === 1 ? "" : "es"}.</p>
           <p class="muted">Your ${fmt(s.clock)} starts in <b class="sp-count" data-count></b></p>`;
    } else if (s.phase === "tally" && c) {
      const pts = s.round === "spec" ? c.spec : c.general;
      const mine = s.answers.filter(a => a.seat === s.turn && a.round === s.round);
      const passes = mine.filter(a => a.pass && !a.timeout).length;
      html = `<p class="sp-kicker">${esc(c.name)}</p>
        <h2 class="sp-tally"><b>${pts}</b> point${pts === 1 ? "" : "s"}</h2>
        <p class="muted">${passes} pass${passes === 1 ? "" : "es"}${s.round === "general" ? ` · ${c.total} in total` : ` on ${esc(c.subject)}`}</p>`;
    }
    box.hidden = !html;
    if (box.dataset.html !== html) {
      box.dataset.html = html;
      box.innerHTML = html;
      if (html) AceFX.pulse(box, "fresh");
    }
    $("cardBody").hidden = !!html;
  }

  function verdict(s) {
    const v = $("verdict");
    const last = s.last;
    const fresh = last && s.phase !== "tally" && (last.age || 0) < 4.5 && last.seat === s.turn;
    if (!fresh) { v.className = "sp-verdict"; v.innerHTML = ""; return; }
    if (last.pass) {
      v.className = "sp-verdict pass";
      v.innerHTML = `<i>Pass</i> <span>${esc(last.a)}</span>`;
    } else if (last.ok) {
      v.className = "sp-verdict right";
      v.innerHTML = `<i>✓</i> <span>${esc(last.given)}</span>${last.ruled ? " <small>allowed by the leader</small>" : ""}`;
    } else {
      v.className = "sp-verdict wrong";
      v.innerHTML = `<i>✗</i> <s>${esc(last.given)}</s> <span>${esc(last.a)}</span>`;
    }
  }

  // The answers from one turn (or the whole show), with the leader's overrule buttons.
  function answerList(s, list) {
    const ol = document.createElement("ol");
    ol.className = "sp-answers";
    list.forEach(a => {
      const li = document.createElement("li");
      li.className = a.pass ? "pass" : a.ok ? "right" : "wrong";
      const given = a.pass ? (a.timeout ? "Out of time" : "Pass") : a.given;
      li.innerHTML = `<span class="sp-q">${esc(a.q)}</span>
        <span class="sp-a"><i>${a.pass ? "–" : a.ok ? "✓" : "✗"}</i> <b>${esc(given)}</b>${a.ok && !a.pass && a.given.toLowerCase() === a.a.toLowerCase() ? "" : ` <em>${esc(a.a)}</em>`}${a.ruled != null ? ` <small>${a.ruled ? "allowed" : "taken back"} by the leader</small>` : ""}</span>`;
      if (s.isHost && !a.pass) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "link-btn sp-rule";
        b.textContent = a.ok ? "Take back" : "Allow it";
        b.title = a.ok ? "Mark this answer wrong" : "Count this answer as right";
        b.addEventListener("click", () => send("overrule", { n: a.n }));
        li.appendChild(b);
      }
      ol.appendChild(li);
    });
    return ol;
  }

  function review(s) {
    const box = $("review");
    const show = s.started && !s.over && s.turn != null && ["ask", "finish", "tally"].includes(s.phase);
    const mine = show ? s.answers.filter(a => a.seat === s.turn && a.round === s.round) : [];
    box.hidden = !mine.length;
    if (!mine.length) return;
    box.innerHTML = `<h3>${esc(contestant(s).name)}'s answers this round${s.isHost ? ' <small class="muted">You can overrule the checker.</small>' : ""}</h3>`;
    box.appendChild(answerList(s, [...mine].reverse()));
  }

  function forms(s) {
    const me = s.players.find(p => p.id === s.you) || {};
    const inChair = s.mySeat != null && s.mySeat === s.turn;
    const asking = s.phase === "ask" || s.phase === "finish";
    const af = $("answerForm"), al = $("alongForm");
    af.hidden = !(inChair && asking);
    al.hidden = inChair || !asking;
    const input = $("answerInput");
    if (!af.hidden && (prevQn !== s.qn || prevPhase !== s.phase)) {
      if (prevQn !== s.qn) input.value = "";
      if (document.activeElement !== input) input.focus({ preventScroll: true });
    }
    if (!al.hidden && prevQn !== s.qn) $("alongInput").value = "";
    const along = s.along;
    const a = $("alongScore");
    if (along && along.tried) {
      a.textContent = `${along.right} of ${along.tried}`;
      a.className = "sp-along-score" + (along.last && along.last.qn === s.qn ? (along.last.ok ? " right" : " wrong") : "");
    } else {
      a.textContent = me.role === "player" ? "Your turn comes later" : "";
      a.className = "sp-along-score";
    }
    $("alongInput").disabled = !!(along && along.qn === s.qn);
    $("alongInput").placeholder = along && along.qn === s.qn ? (along.last && along.last.ok ? "Right! Wait for the next one" : "Not this time. Wait for the next one")
      : "Play along quietly: type your answer";
  }

  function lineup(s) {
    const box = $("lineup");
    box.hidden = !s.started;
    if (!s.started) return;
    const before = AceFX.snap(box);
    box.innerHTML = "";
    const rows = s.over ? s.ranking.map(i => s.board[i]) : s.board;
    rows.forEach(r => {
      const li = document.createElement("li");
      const inChair = !s.over && r.seat === s.turn;
      const done = r.done[s.round];
      li.className = "sp-seat" + (inChair ? " chair" : "") + (done && !inChair ? " done" : "") + (r.id === s.you ? " me" : "") +
        (r.online ? "" : " away") + ((s.winners || []).includes(r.id) ? " winner" : "");
      li.dataset.key = r.id;
      li.appendChild(AceFX.avatar(r.name, r.seat));
      li.insertAdjacentHTML("beforeend", `<div class="sp-seat-who"><b>${esc(r.name)}</b><span>${esc(r.subject)}</span></div>
        <div class="sp-seat-pts"><b>${r.total}</b><span>${r.passes}P</span></div>`);
      li.title = `${r.name}: ${r.spec} on ${r.subject}, ${r.general} general knowledge, ${r.passes} passes`;
      box.appendChild(li);
    });
    AceFX.slide(box, before);
  }

  function finalBoard(s) {
    const box = $("final");
    box.hidden = !s.over || !s.board;
    if (box.hidden) return;
    const key = JSON.stringify([s.ranking, s.board.map(r => [r.total, r.passes]), s.answers.map(a => a.ok), s.isHost]);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const rows = s.ranking.map(i => s.board[i]);
    box.innerHTML = `<p class="sp-kicker">Final scores</p><h2>${esc(s.result)}</h2>
      <table class="sp-table"><thead><tr><th></th><th>Contestant</th><th>Specialist</th><th>General</th><th>Total</th><th>Passes</th></tr></thead>
      <tbody>${rows.map((r, k) => `<tr class="${(s.winners || []).includes(r.id) ? "win" : ""}"><td>${k + 1}</td>
        <td><b>${esc(r.name)}</b><small>${esc(r.subject)}</small></td><td>${r.spec}</td><td>${r.general}</td><td><b>${r.total}</b></td><td>${r.passes}</td></tr>`).join("")}</tbody></table>`;
    if ((s.alongAll || []).length) {
      const best = [...s.alongAll].sort((a, b) => b.right - a.right || a.tried - b.tried);
      box.insertAdjacentHTML("beforeend", `<p class="sp-along-all"><b>Playing along:</b> ${best.map(a => `${esc(a.name)} ${a.right}/${a.tried}`).join(" · ")}</p>`);
    }
    const det = document.createElement("details");
    det.className = "sp-all-answers";
    det.innerHTML = `<summary>Every answer${s.isHost ? " (you can still overrule)" : ""}</summary>`;
    rows.forEach(r => {
      const mine = s.answers.filter(a => a.seat === r.seat);
      if (!mine.length) return;
      det.insertAdjacentHTML("beforeend", `<h3>${esc(r.name)}</h3>`);
      det.appendChild(answerList(s, mine));
    });
    box.appendChild(det);
  }

  function set(s) {
    const c = contestant(s);
    $("plateName").textContent = c ? c.name : "";
    $("plateSubject").textContent = c ? (s.round === "spec" ? c.subject : "General knowledge") : "";
    $("scorePts").textContent = c ? c.total : 0;
    $("scorePass").textContent = c ? c.passes : 0;
    $("show").classList.toggle("lit", !!c && ["walk", "ask", "finish", "tally"].includes(s.phase));
    $("show").classList.toggle("asking", s.phase === "ask");
    $("show").classList.toggle("finishing", s.phase === "finish");
    // Answering on a phone: the keyboard takes half the screen, so the set folds into one slim row.
    document.body.classList.toggle("sp-mychair", s.mySeat != null && s.mySeat === s.turn && (s.phase === "ask" || s.phase === "finish"));
    $("roundTag").textContent = s.round ? `Round ${s.round === "spec" ? 1 : 2} · ${ROUND[s.round]}` : "";
    const n = c ? s.answers.filter(a => a.seat === s.turn && a.round === s.round).length + 1 : 0;
    $("qTag").textContent = (s.phase === "ask" || s.phase === "finish") ? `Question ${n}` : "";
    $("question").textContent = s.question || "";
    if (prevQn !== s.qn) { $("typing").textContent = ""; if (s.question) AceFX.pulse($("question"), "fresh"); }
    $("clockNote").textContent = s.phase === "finish" ? "I've started, so I'll finish" : "";
  }

  // ---- Clock ------------------------------------------------------------------------------------
  function tick() {
    const s = state;
    if (!s || !s.started || s.over) return;
    const ring = $("clockRing"), text = $("clockText"), clock = $("clock");
    const C = 2 * Math.PI * 52;
    ring.style.strokeDasharray = C;
    let left = s.clock, frac = 1;
    if (s.phase === "ask") { left = Math.max(0, (clockEnd - Date.now()) / 1000); frac = left / s.clock; }
    else if (s.phase === "finish" || s.phase === "tally") { left = 0; frac = 0; }
    ring.style.strokeDashoffset = String(C * (1 - Math.max(0, Math.min(1, frac))));
    const shown = fmt(left);
    if (text.textContent !== shown) text.textContent = shown;
    const low = s.phase === "ask" && left <= 10;
    clock.classList.toggle("low", low);
    if (low && left > 0) {
      const sec = Math.ceil(left);
      if (sec !== lastSecond && sec <= 5) AceFX.sound("tick");
      lastSecond = sec;
    }
    const cnt = document.querySelector("#announce [data-count]");
    if (cnt) cnt.textContent = Math.max(1, Math.ceil((phaseEnd - Date.now()) / 1000));
  }

  // ---- Sounds and moments -----------------------------------------------------------------------
  function moments(s) {
    if (!s.started) { seenAnswer = (s.answers || []).length - 1; return; }
    const last = s.last;
    if (last && last.n > seenAnswer && prevPhase !== null) {
      AceFX.sound(last.pass ? "flip" : last.ok ? "chime" : "buzz");
      if (!last.pass) AceFX.pulse($("verdict"), "pop");
    }
    if (last) seenAnswer = Math.max(seenAnswer, last.n);
    if (prevPhase !== s.phase) {
      if (s.phase === "ask") AceFX.sound("ding");
      if (s.phase === "finish") AceFX.sound("slide");
      if (s.phase === "intro") AceFX.sound("climb");
      if (s.phase === "walk") AceFX.sound("hop");
    }
  }

  function statusLine(s) {
    const c = contestant(s);
    const me = s.players.find(p => p.id === s.you) || {};
    if (!s.started) {
      api.status("ACE Spotlight", "Pick a specialist subject, then the leader starts the show.");
      api.hint(me.role === "player" ? (s.myPick ? `Your subject: ${subjectName(s, s.myPick)}.` : "Pick your specialist subject below.") : "Take a seat in the Room panel to be a contestant.");
      return;
    }
    if (s.over) {
      api.status("Show's over", s.result, "win");
      api.hint(s.isHost ? "Change subjects if you like, then press Play again." : "Pick a new subject for the next show if you like.");
      return;
    }
    const inChair = s.mySeat != null && s.mySeat === s.turn;
    if (s.phase === "intro") api.status(`Round ${s.round === "spec" ? 1 : 2}`, ROUND[s.round], "go");
    else if (c) api.status(c.name, s.round === "spec" ? c.subject : "General knowledge", inChair ? "go" : "");
    if (inChair && s.phase === "walk") api.hint("You're in the chair! Get ready to type.", "go");
    else if (inChair && s.phase === "ask") api.hint("Type and press Enter. Stuck? Pass (or type pass) to move on.", "go");
    else if (inChair && s.phase === "finish") api.hint("Time's up, but you started this one, so finish it.", "go");
    else if (s.phase === "ask" || s.phase === "finish") api.hint("Play along on your own screen. Nobody else sees your answers.");
    else api.hint("");
  }

  function render(s) {
    if (window.AceShowbook) AceShowbook.update(s);
    state = s;
    const now = Date.now();
    if (s.started && !s.over) {
      clockEnd = now + (s.clockLeft || 0) * 1000;
      phaseEnd = now + (s.remaining || 0) * 1000;
    }
    lobby(s);
    $("show").hidden = !s.started || s.over;
    if ($("show").hidden) document.body.classList.remove("sp-mychair");
    if (s.started && !s.over) {
      set(s);
      announce(s);
      verdict(s);
      forms(s);
      review(s);
    }
    lineup(s);
    finalBoard(s);
    moments(s);
    statusLine(s);
    clearInterval(ticker);
    ticker = setInterval(tick, 200);
    tick();
    prevPhase = s.phase;
    prevQn = s.qn;
  }

  // ---- Inputs -----------------------------------------------------------------------------------
  function hookInputs() {
    const input = $("answerInput");
    $("answerForm").addEventListener("submit", e => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !state) return;
      const isPass = /^pass$/i.test(text);
      send(isPass ? "pass" : "answer", { text, qn: state.qn });
      input.value = "";
      typed("");
    });
    $("passBtn").addEventListener("click", () => {
      if (!state) return;
      send("pass", { qn: state.qn });
      input.value = "";
      typed("");
      input.focus({ preventScroll: true });
    });
    input.addEventListener("input", () => typed(input.value));
    $("alongForm").addEventListener("submit", e => {
      e.preventDefault();
      const text = $("alongInput").value.trim();
      if (!text || !state) return;
      send("along", { text, qn: state.qn });
    });
  }

  // Everyone watches the contestant type (sent a few times a second, never the full room update).
  function typed(text) {
    if (!api || !api.socket) return;
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      if (text === sentTyping) return;
      sentTyping = text;
      api.socket.emit("live", { type: "typing", text });
    }, 90);
  }
  function hookLive(socket) {
    if (liveHooked || !socket) return;
    liveHooked = true;
    socket.on("live", d => {
      if (!d || d.type !== "typing" || !state || d.qn !== state.qn) return;
      $("typing").textContent = d.text;
      $("typing").classList.toggle("on", !!d.text);
    });
  }

  hookInputs();
  // On PCs and in the Discord window the whole show shrinks to fit with no scrolling. Not on phones, where the
  // keyboard would shrink it every time it opens.
  if (matchMedia("(min-width: 641px)").matches) document.body.classList.add("stage-fit");
  AceRoom.start({
    game: "spotlight",
    title: "ACE Spotlight",
    blurb: "One contestant in the chair under the light: your specialist subject, then general knowledge, against the clock.",
    players: "1 to 8 contestants; anyone else watches and plays along.",
    canSkip: true,
    options: [
      { key: "spec", label: "Specialist round", choices: [["90", "90 seconds"], ["60", "60 seconds"], ["120", "2 minutes"]] },
      { key: "general", label: "General knowledge round", choices: [["120", "2 minutes"], ["90", "90 seconds"], ["150", "2½ minutes"], ["0", "No general knowledge round"]] },
    ],
    myTurn: s => s.turn != null && s.turn === s.mySeat && s.phase === "walk",
    iWon: s => (s.winners || []).includes(s.you),
    seatTag: (i, s) => {
      const r = s.board && s.board[i];
      return r ? `${r.total} pts` : subjectName(s, (s.picks || {})[s.seats[i] && s.seats[i].id]);
    },
    rules: `<ol>
      <li>Take a seat and pick your <b>specialist subject</b> from the list (or Surprise me).</li>
      <li><b>Round 1:</b> one at a time, each contestant sits in the spotlight chair and answers as many questions on their subject as they can before the clock runs out. Type the answer and press Enter.</li>
      <li>Stuck? <b>Pass</b> (or type <i>pass</i>) and the answer is shown before the next question. Passes don't lose points, but they break ties.</li>
      <li>If the clock runs out while a question is on screen: <b>"I've started, so I'll finish."</b> You still get to answer it.</li>
      <li><b>Round 2:</b> general knowledge, lowest score first, so the leader goes last knowing what they need.</li>
      <li>Most points wins. Equal points: fewest passes wins.</li>
    </ol>
    <p class="muted small">Spelling doesn't need to be perfect. Everyone watches the contestant type live and can play along quietly on their own screen. The leader can overrule the answer checker (Allow it / Take back) any time.</p>`,
    render(s, roomApi) {
      api = roomApi;
      send = roomApi.send;
      hookLive(roomApi.socket);
      render(s);
    },
  });
})();
