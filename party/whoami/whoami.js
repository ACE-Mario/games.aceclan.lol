// ACE Who Am I?, online. The server (server/games/whoami.py) deals the cards and never sends you your
// own. This page draws everyone round the table with their card stuck to their forehead, the asker's
// spotlight in the middle (question, live Yes/No/Maybe answers, what they've learned so far), and the
// dock: answer buttons for everyone else, question and guess boxes for the asker.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FX = window.AceFX;
  const LABEL = { yes: "Yes", no: "No", maybe: "Maybe" };
  let fixMode = false, lastTurnN = -1;   // the "Fix an answer" switch on the What-they-know board (answerers only)
  let api = null, st = null, timerEnd = 0, timerLimit = 0, frame = 0, dockKey = "", soundKey = "", lastTick = -1;

  const nameOf = id => (st.players || []).find(p => p.id === id)?.name || "Someone";

  // ---- Heads round the table ---------------------------------------------------------------
  function note(card, mine) {
    if (!card) return `<div class="wa-note blank"><b>No card</b></div>`;
    const c = card.color || "#a78bfa";
    if (!card.name) {
      return `<div class="wa-note back" style="--c:${esc(c)}"><b>?</b>${card.pack ? `<small>${esc(card.pack)}</small>` : ""}${mine ? "<em>Who am I?</em>" : ""}</div>`;
    }
    const longest = Math.max(...String(card.name).split(/\s+/).map(w => w.length));
    const fit = longest >= 11 ? " xlong" : longest >= 8 ? " long" : "";   // long words shrink instead of breaking mid-word
    return `<div class="wa-note${card.solved ? " solved" : ""}${fit}" style="--c:${esc(c)}"><small>${esc(card.pack || "")}</small><b>${esc(card.name)}</b></div>`;
  }

  function drawHeads(s) {
    const box = $("heads");
    box.className = "wa-heads n" + s.seats.length;
    box.innerHTML = s.seats.map((seat, i) => {
      const p = s.hands[i];
      const card = p.cards.find(c => c.current) || p.cards[p.cards.length - 1];
      const mine = i === s.mySeat;
      const asking = i === s.turn && !s.over;
      const ans = s.phase === "ask" && s.answers[seat.id];
      const waiting = s.phase === "ask" && s.waiting.includes(seat.id);
      const pips = s.each > 1 ? `<div class="wa-pips">${Array.from({ length: s.each }, (_, j) => {
        const c = p.cards[j];
        return `<i class="${c && c.solved ? "ok" : j < p.idx ? "miss" : j === p.idx && !p.done ? "now" : ""}"></i>`;
      }).join("")}</div>` : "";
      const tag = p.done ? (p.out === "solved" ? "Got it!" : p.out === "turns" ? "Out of turns" : p.out === "left" ? "Left" : "Gave up") : "";
      return `<div class="wa-head${asking ? " asking" : ""}${mine ? " me" : ""}${p.done ? " done" : ""}${seat.online ? "" : " away"}" style="--av:${FX.color(i)}">
        ${note(card, mine && !p.done)}
        <div class="wa-face">${esc((seat.name || "?").trim()[0] || "?").toUpperCase()}${ans ? `<span class="wa-said ${ans}">${LABEL[ans]}</span>` : waiting ? `<span class="wa-said wait">…</span>` : ""}</div>
        <div class="wa-name">${esc(seat.name)}${mine ? " <small>(you)</small>" : ""}</div>
        <div class="wa-stats"><b>${p.score}</b> pts · ${p.done || s.over ? p.qsTotal : p.qs} Q${p.wrong ? ` · ${p.wrong} wrong` : ""}</div>
        ${pips}${tag ? `<div class="wa-tag">${tag}</div>` : ""}
      </div>`;
    }).join("");
  }

  // ---- The spotlight in the middle -----------------------------------------------------------
  // ---- Suggested questions --------------------------------------------------------------------
  // Not one fixed list: what's suggested follows what you already know. Every question has a "when" test on
  // the answers so far (facts: question -> "yes"/"no"/"maybe"), so after "Am I a person?" Yes you get "Am I
  // real?", "Am I alive?"; after No you get "Am I an animal?", "Am I food?". If the leader shows packs, the
  // card's pack picks the openers too (a League card starts with "Am I a mage?"). Questions already asked
  // for this card are never suggested again.
  const key = q => String(q || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  const Y = (f, q) => f[key(q)] === "yes", N = (f, q) => f[key(q)] === "no", ASKED = (f, q) => key(q) in f;
  const PERSON = "Am I a person?", REAL = "Am I real?", ANIMAL = "Am I an animal?", FOOD = "Am I food or drink?",
    THING = "Am I an object?", PLACE = "Am I a place?", GAME = "Am I from a video game?", FILM = "Am I from a film or show?";
  const TREE = [
    // Openers: the big splits first
    { q: PERSON, when: () => true },
    { q: REAL, when: f => !N(f, PERSON) || Y(f, ANIMAL) },
    { q: ANIMAL, when: f => N(f, PERSON) },
    { q: FOOD, when: f => N(f, PERSON) && N(f, ANIMAL) },
    { q: THING, when: f => N(f, PERSON) && N(f, ANIMAL) && N(f, FOOD) },
    { q: PLACE, when: f => N(f, PERSON) && N(f, ANIMAL) && N(f, FOOD) && N(f, THING) },
    { q: "Am I a job?", when: f => N(f, PERSON) && N(f, ANIMAL) && N(f, FOOD) && N(f, THING) && N(f, PLACE) },
    // A person or a character
    { q: "Am I alive?", when: f => Y(f, PERSON) && Y(f, REAL) },
    { q: "Am I a man?", when: f => Y(f, PERSON) },
    { q: "Am I a woman?", when: f => Y(f, PERSON) && N(f, "Am I a man?") },
    { q: "Am I famous for sport?", when: f => Y(f, PERSON) && Y(f, REAL) },
    { q: "Am I famous for music?", when: f => Y(f, PERSON) && Y(f, REAL) && !Y(f, "Am I famous for sport?") },
    { q: "Am I an actor?", when: f => Y(f, PERSON) && Y(f, REAL) && N(f, "Am I famous for sport?") },
    { q: "Am I famous on the internet?", when: f => Y(f, PERSON) && Y(f, REAL) && N(f, "Am I famous for sport?") },
    { q: "Am I a politician or leader?", when: f => Y(f, PERSON) && Y(f, REAL) && N(f, "Am I famous for music?") },
    { q: "Am I American?", when: f => Y(f, PERSON) && Y(f, REAL) },
    { q: "Am I British?", when: f => Y(f, PERSON) && Y(f, REAL) && N(f, "Am I American?") },
    { q: "Am I Australian?", when: f => Y(f, PERSON) && Y(f, REAL) && N(f, "Am I American?") },
    { q: "Am I older than 50?", when: f => Y(f, PERSON) && Y(f, "Am I alive?") },
    { q: FILM, when: f => (Y(f, PERSON) || Y(f, ANIMAL)) && N(f, REAL) },
    { q: GAME, when: f => (Y(f, PERSON) || Y(f, ANIMAL)) && N(f, REAL) && !Y(f, FILM) },
    { q: "Am I from a book?", when: f => N(f, REAL) && N(f, FILM) && N(f, GAME) },
    { q: "Am I a cartoon?", when: f => Y(f, FILM) },
    { q: "Am I a superhero?", when: f => Y(f, FILM) && Y(f, PERSON) },
    { q: "Am I a villain?", when: f => N(f, REAL) && (Y(f, FILM) || Y(f, GAME)) },
    { q: "Am I human?", when: f => Y(f, PERSON) && N(f, REAL) },
    { q: "Am I from Disney?", when: f => Y(f, "Am I a cartoon?") },
    { q: "Am I from a Nintendo game?", when: f => Y(f, GAME) },
    { q: "Am I a League champion?", when: f => Y(f, GAME) && N(f, "Am I from a Nintendo game?") },
    { q: "Am I from Minecraft?", when: f => Y(f, GAME) && N(f, "Am I from a Nintendo game?") },
    { q: "Do I carry a weapon?", when: f => Y(f, GAME) || Y(f, "Am I a superhero?") },
    // Animals
    { q: "Am I a pet?", when: f => Y(f, ANIMAL) },
    { q: "Do I live in water?", when: f => Y(f, ANIMAL) },
    { q: "Can I fly?", when: f => Y(f, ANIMAL) && N(f, "Do I live in water?") },
    { q: "Am I bigger than a person?", when: f => Y(f, ANIMAL) },
    { q: "Do I have four legs?", when: f => Y(f, ANIMAL) && N(f, "Can I fly?") && N(f, "Do I live in water?") },
    { q: "Am I dangerous?", when: f => Y(f, ANIMAL) },
    { q: "Do I live in Australia?", when: f => Y(f, ANIMAL) && N(f, "Am I a pet?") },
    { q: "Am I a farm animal?", when: f => Y(f, ANIMAL) && N(f, "Am I a pet?") },
    // Food and drink
    { q: "Am I a drink?", when: f => Y(f, FOOD) },
    { q: "Am I sweet?", when: f => Y(f, FOOD) },
    { q: "Am I a fruit or vegetable?", when: f => Y(f, FOOD) && N(f, "Am I a drink?") },
    { q: "Am I eaten hot?", when: f => Y(f, FOOD) && N(f, "Am I a drink?") },
    { q: "Am I fast food?", when: f => Y(f, FOOD) && N(f, "Am I a fruit or vegetable?") },
    { q: "Do I have alcohol in me?", when: f => Y(f, "Am I a drink?") },
    { q: "Am I a breakfast food?", when: f => Y(f, FOOD) && N(f, "Am I a drink?") },
    // Objects
    { q: "Can you hold me in one hand?", when: f => Y(f, THING) },
    { q: "Do I use electricity?", when: f => Y(f, THING) },
    { q: "Am I found in a kitchen?", when: f => Y(f, THING) },
    { q: "Am I found in a bedroom?", when: f => Y(f, THING) && N(f, "Am I found in a kitchen?") },
    { q: "Am I used outside?", when: f => Y(f, THING) && N(f, "Am I found in a kitchen?") },
    { q: "Am I made of metal?", when: f => Y(f, THING) },
    { q: "Am I a toy or game?", when: f => Y(f, THING) },
    { q: "Am I a vehicle?", when: f => Y(f, THING) && N(f, "Can you hold me in one hand?") },
    // Places
    { q: "Am I a country?", when: f => Y(f, PLACE) },
    { q: "Am I a city?", when: f => Y(f, PLACE) && N(f, "Am I a country?") },
    { q: "Am I in Europe?", when: f => Y(f, PLACE) },
    { q: "Am I in Australia?", when: f => Y(f, PLACE) && N(f, "Am I in Europe?") },
    { q: "Was I built by people?", when: f => Y(f, PLACE) && N(f, "Am I a country?") },
    { q: "Am I a building?", when: f => Y(f, "Was I built by people?") },
    // Jobs
    { q: "Do I wear a uniform?", when: f => Y(f, "Am I a job?") },
    { q: "Do I work outside?", when: f => Y(f, "Am I a job?") },
    { q: "Do I need a university degree?", when: f => Y(f, "Am I a job?") },
  ];
  // Pack openers: when the card's pack is showing, these come first (the big splits above are mostly
  // answered by the pack already).
  const PACK_QS = {
    "League champions": ["Am I a mage?", "Am I a marksman?", "Am I a tank?", "Do I play mid?", "Do I play jungle?", "Am I human?", "Am I a yordle?", "Am I from Noxus?", "Am I from Demacia?", "Am I from Ionia?", "Do I use a sword?", "Am I a woman?"],
    "VALORANT agents": ["Am I a duelist?", "Am I a controller?", "Am I a sentinel?", "Am I an initiator?", "Am I a woman?", "Am I American?", "Can I heal?", "Do I use smokes?"],
    "Hypixel SkyBlock": ["Am I an NPC?", "Am I a boss?", "Am I a slayer boss?", "Am I from Dungeons?", "Am I an item?", "Am I a weapon?", "Am I armour?", "Am I a pet?", "Am I on the Hub?", "Am I expensive?"],
    "Minecraft": ["Am I a mob?", "Am I hostile?", "Am I a block?", "Am I an item?", "Am I in the Nether?", "Am I in the End?", "Can I be crafted?", "Am I a tool?"],
    "Video game characters": ["Am I from a Nintendo game?", "Am I human?", "Am I a hero?", "Am I a villain?", "Do I carry a weapon?", "Am I from a shooter?", "Am I older than 20 years?"],
    "Film, TV & book characters": ["Am I from a film?", "Am I from a TV show?", "Am I from a book?", "Am I a cartoon?", "Am I human?", "Am I a hero?", "Am I a villain?", "Am I from Disney?"],
    "Famous people": ["Am I alive?", "Am I a man?", "Am I famous for sport?", "Am I famous for music?", "Am I an actor?", "Am I American?", "Am I famous on the internet?", "Am I older than 50?"],
    "Animals": ["Am I a pet?", "Do I live in water?", "Can I fly?", "Am I bigger than a person?", "Do I have four legs?", "Am I dangerous?", "Do I live in Australia?"],
    "Food & drink": ["Am I a drink?", "Am I sweet?", "Am I a fruit or vegetable?", "Am I eaten hot?", "Am I fast food?", "Am I a breakfast food?"],
    "Everyday things": ["Can you hold me in one hand?", "Do I use electricity?", "Am I found in a kitchen?", "Am I made of metal?", "Am I used outside?", "Am I a toy or game?"],
    "Jobs": ["Do I wear a uniform?", "Do I work outside?", "Do I need a university degree?", "Do I work with my hands?", "Do I help people?", "Do I work at night?"],
    "Places & landmarks": ["Am I a country?", "Am I a city?", "Am I in Europe?", "Am I in Australia?", "Was I built by people?", "Am I a building?", "Am I near the sea?"],
    "Sports & games": ["Am I played with a ball?", "Am I a team sport?", "Am I in the Olympics?", "Am I played indoors?", "Am I a board or card game?", "Do I need a racket or bat?"],
  };
  function suggest(notes, pack) {
    const f = {};
    notes.forEach(n => { if (n.a !== "hint" && !n.guess) f[key(n.q)] = n.a; });
    const out = [];
    const add = q => { if (!ASKED(f, q) && !out.includes(q)) out.push(q); };
    (PACK_QS[pack] || []).forEach(add);
    if (!PACK_QS[pack]) TREE.forEach(t => { if (t.when(f)) add(t.q); });
    return out.slice(0, 10);
  }

  // ---- What you know: a board in three columns (Yes / No / Maybe + hints) ------------------------
  // `fixable` = the viewer may correct these answers (anyone but the card's owner). A fixed answer shows who
  // fixed it, so nothing changes in secret.
  function notesList(list, fixable) {
    if (!list.length) return `<p class="wa-empty">No questions yet.</p>`;
    const row = n => `<li class="${n.a}${n.guess ? " guess" : ""}${n.fixed ? " fixed" : ""}" data-n="${n.n || ""}">
        <span>${esc(n.q)}${n.fixed ? `<small class="wa-fixed">fixed by ${esc(n.fixed)}</small>` : ""}</span>
        ${fixable && !n.guess && n.a !== "hint" && n.n ? `<span class="wa-fix">${["yes", "no", "maybe"].filter(a => a !== n.a)
          .map(a => `<button type="button" class="${a}" data-fix="${a}" title="Fix: the answer should be ${LABEL[a]}">${LABEL[a]}</button>`).join("")}</span>` : ""}
        <b>${n.guess ? "Wrong" : n.a === "hint" ? "Hint" : LABEL[n.a]}</b></li>`;
    const col = (cls, title, items) => items.length ? `<div class="wa-col ${cls}"><h5>${title} <small>${items.length}</small></h5><ol class="wa-notes">${items.slice().reverse().map(row).join("")}</ol></div>` : "";
    const yes = list.filter(n => n.a === "yes" && !n.guess);
    const no = list.filter(n => n.a === "no" || n.guess);
    const rest = list.filter(n => n.a === "maybe" || n.a === "hint");
    return `<div class="wa-board${fixable ? " can-fix" : ""}">${col("yes", "Yes", yes)}${col("no", "No", no)}${col("maybe", "Maybe &amp; hints", rest)}</div>`;
  }

  function drawDesk(s) {
    const d = $("desk");
    if (!s.started) {
      if (document.activeElement && document.activeElement.id === "customText") return;
      const chosen = (s.options.packs || "").split(",").filter(Boolean);
      const chips = chosen.map(k => {
        const p = s.packInfo[k] || { name: k, color: "#a78bfa" };
        const size = k === "custom" ? s.customCount : k === "room" ? null : p.size;
        return `<span class="wa-chip" style="--c:${esc(p.color)}">${esc(p.name)}${size != null ? ` <small>${size}</small>` : ""}</span>`;
      }).join("");
      const custom = s.custom ? `<div class="wa-custom">
          <label for="customText"><b>Your own list</b> <small>(one name per line or split with commas; tick "Your own list" in Room → Leader to use it)</small></label>
          <textarea id="customText" rows="4" placeholder="e.g. Jerry the bot, Mario's cat, The ACE logo">${esc(s.custom.join("\n"))}</textarea>
          <button id="customSave" class="btn" type="button">Save list (${s.custom.length})</button>
        </div>` : "";
      d.innerHTML = `<div class="wa-lobby">
          <div class="wa-logo">${note({ name: null, pack: "Who am I?", color: "#f2b632" }, false)}<h2>Who Am I?</h2></div>
          <p>Everyone gets a card stuck to their head. You can see everyone's but your own. On your turn, ask yes or no questions on the call and work out who you are.</p>
          <div class="wa-chips"><span class="muted small">Packs:</span> ${chips}</div>
          ${custom}
        </div>`;
      const save = $("customSave");
      if (save) save.onclick = () => api.send("custom", { text: $("customText").value });
      return;
    }
    if (s.over) { d.innerHTML = drawEnd(s); return; }
    const t = s.turn, asker = s.seats[t], p = s.hands[t], mine = t === s.mySeat;
    const card = p.cards.find(c => c.current) || p.cards[p.cards.length - 1];
    let middle = "";
    if (s.phase === "result" && s.last) {
      const l = s.last;
      middle = `<div class="wa-stamp ${l.a}">${LABEL[l.a]}!</div>
        <p class="wa-q">${esc(l.q)}</p>
        <p class="wa-tally">${["yes", "no", "maybe"].map(a => `<span class="${a}">${LABEL[a]} ${l.tally[a]}${l.who[a].length ? ` <small>${esc(l.who[a].join(", "))}</small>` : ""}</span>`).join("")}</p>`;
    } else if (s.phase === "judge" && s.guess) {
      middle = `<p class="wa-guess">${esc(asker.name)} guessed <b>${esc(s.guess.text)}</b></p>
        <div class="wa-stamp no">Not quite…</div>
        <p class="muted">${mine ? "Wait a moment: if the others think it's close enough they can still count it." : `Close enough? ${s.counts}/${s.countNeed} say count it.`}</p>`;
    } else if (s.phase === "solved" && s.guess) {
      const g = s.guess;
      middle = g.gaveUp ? `<p class="wa-guess">${esc(asker.name)} gave up. They were</p><div class="wa-reveal">${note({ name: g.card, pack: card?.pack, color: card?.color }, false)}</div>`
        : `<p class="wa-guess">${mine ? "You got it! You're" : `${esc(asker.name)} got it!`}</p>
           <div class="wa-reveal">${note({ name: g.card, pack: card?.pack, color: card?.color }, false)}</div>
           <p class="wa-points">+${g.points} points</p>`;
    } else {
      const answered = Object.keys(s.answers).length;
      middle = `<p class="wa-q${s.question ? "" : " muted"}">${s.question ? esc(s.question) : mine ? "Ask a yes or no question on the call." : `Listen for ${esc(asker.name)}'s question…`}</p>
        <p class="wa-tally live">${["yes", "no", "maybe"].map(a => {
          const n = Object.values(s.answers).filter(v => v === a).length;
          return `<span class="${a}">${LABEL[a]} ${n}</span>`;
        }).join("")}<span class="wait">${s.waiting.length ? `Waiting for ${esc(s.waiting.map(nameOf).join(", "))}` : answered ? "" : ""}</span></p>`;
    }
    d.innerHTML = `<div class="wa-spot">
        <div class="wa-asker">
          ${note(card, mine && !s.over)}
          <div class="wa-who"><b>${esc(asker.name)}</b><span>${s.over ? "" : mine ? "Your turn to ask" : "is asking"}</span>
            ${s.over ? "" : `<span class="muted small">Question ${p.qs + (s.phase === "ask" ? 1 : 0)} for this card${s.rule !== "classic" ? ` · ${s.rule} a turn` : ""}</span>`}</div>
        </div>
        <div class="wa-mid">${middle}</div>
        ${s.over ? "" : `<div class="wa-learned"><h4>${mine ? "What you know" : `What ${esc(asker.name)} knows`}
          ${!mine && s.mySeat != null && p.notes.some(n => n.n && !n.guess && n.a !== "hint") ? `<button type="button" id="fixToggle" class="wa-fixbtn${fixMode ? " on" : ""}" title="Someone answered wrong? Change it here">${fixMode ? "Done fixing" : "Fix an answer"}</button>` : ""}</h4>
          ${notesList(p.notes, fixMode && !mine && s.mySeat != null)}</div>`}
      </div>
      <div class="wa-timer" ${s.remaining == null || s.over ? "hidden" : ""}><i id="timerBar"></i><span id="timerText"></span></div>`;
    if ($("fixToggle")) $("fixToggle").onclick = () => { fixMode = !fixMode; drawDesk(st); };
    d.querySelectorAll("[data-fix]").forEach(b => b.onclick = () => {
      const n = +b.closest("li").dataset.n;
      api.send("fix", { seat: t, n, a: b.dataset.fix });
      FX.sound("flick");
    });
  }

  // ---- End screen: "How everyone got there" -----------------------------------------------------
  // Final scores, a few awards worked out from every card's trail (sent by the server only once the game is
  // over), then each player's cards with the questions that got them there, Yes in green and No in red.
  const RESULT = { solved: "Got it", "gave up": "Gave up", turns: "Out of turns", left: "Left", unsolved: "Didn't finish" };
  function awards(s) {
    const all = [];
    s.hands.forEach((h, i) => (h.trail || []).forEach(c => all.push({ ...c, seat: i, who: s.seats[i].name })));
    const solved = all.filter(c => c.result === "solved");
    const out = [];
    const best = solved.slice().sort((a, b) => a.qs - b.qs || (a.order || 99) - (b.order || 99))[0];
    if (best) out.push(["Sharpest mind", best.qs ? `${best.who} got ${best.name} in ${best.qs} question${best.qs === 1 ? "" : "s"}` : `${best.who} got ${best.name} without asking a thing`]);
    const first = solved.find(c => c.order === 1);
    if (first && first !== best) out.push(["First to crack it", `${first.who} worked out ${first.name} before anyone`]);
    const long = solved.slice().sort((a, b) => b.qs - a.qs)[0];
    if (long && long !== best && long.qs >= 8) out.push(["The long road", `${long.who} needed ${long.qs} questions for ${long.name}`]);
    const per = s.hands.map((h, i) => ({ i, wrong: h.wrong, hints: h.hintsTotal }));
    const wild = per.slice().sort((a, b) => b.wrong - a.wrong)[0];
    if (wild && wild.wrong >= 2) out.push(["Wild guesser", `${s.seats[wild.i].name} made ${wild.wrong} wrong guesses`]);
    const shop = per.slice().sort((a, b) => b.hints - a.hints)[0];
    if (shop && shop.hints >= 2) out.push(["Hint shopper", `${s.seats[shop.i].name} bought ${shop.hints} hints`]);
    const lost = all.find(c => c.result !== "solved");
    if (lost) out.push(["Still wondering", `${lost.who} never found out they were ${lost.name}`]);
    return out.slice(0, 4);
  }
  function drawEnd(s) {
    const order = s.seats.map((x, i) => i).sort((a, b) => s.hands[b].score - s.hands[a].score || s.hands[a].qsTotal - s.hands[b].qsTotal);
    const trailOf = c => {
      const qs = c.notes || [];
      const shown = qs.slice(0, 10).map(n => `<span class="wa-crumb ${n.a}${n.guess ? " guess" : ""}" title="${esc(n.q)} ${n.guess ? "Wrong guess" : LABEL[n.a] || ""}">${esc(n.q)}</span>`).join("");
      return `<div class="wa-trail">${shown}${qs.length > 10 ? `<span class="wa-crumb more">+${qs.length - 10} more</span>` : ""}${qs.length ? "" : `<span class="muted small">No questions</span>`}</div>`;
    };
    const rows = order.map((i, place) => {
      const h = s.hands[i], trail = h.trail || [];
      return `<li class="wa-end-row${place === 0 ? " top" : ""}" style="--av:${FX.color(i)}">
          <div class="wa-end-who"><span class="wa-end-place">${place + 1}</span><b>${esc(s.seats[i].name)}</b><span class="wa-end-score">${h.score} pts</span></div>
          <div class="wa-end-cards">${trail.map(c => `<div class="wa-end-card ${c.result.replace(/\s/g, "-")}">
              ${note({ name: c.name, pack: c.pack, color: c.color, solved: c.result === "solved" }, false)}
              <div class="wa-end-meta"><b>${RESULT[c.result] || c.result}</b><span>${c.qs} question${c.qs === 1 ? "" : "s"}${c.wrong ? ` · ${c.wrong} wrong` : ""}${c.hints ? ` · ${c.hints} hint${c.hints === 1 ? "" : "s"}` : ""}${c.points ? ` · +${c.points}` : ""}</span></div>
              ${trailOf(c)}</div>`).join("")}</div>
        </li>`;
    }).join("");
    const aw = awards(s);
    return `<div class="wa-end">
        <h3>How everyone got there</h3>
        ${aw.length ? `<div class="wa-awards">${aw.map(([t, d]) => `<div class="wa-award"><b>${esc(t)}</b><span>${esc(d)}</span></div>`).join("")}</div>` : ""}
        <ol class="wa-end-list">${rows}</ol>
      </div>`;
  }

  // ---- The dock: answer buttons, or the asker's question and guess boxes ----------------------
  function drawDock(s) {
    const dock = $("dock");
    const mine = s.turn === s.mySeat, seated = s.mySeat != null;
    let key = "", html = "";
    if (!s.started || s.over) { key = "none"; }
    else if (!seated) { key = "watch"; html = `<p class="wa-hint">You're watching. You can see every card.</p>`; }
    else if (mine && s.phase === "ask") {
      const me = s.hands[s.mySeat], myCard = me.cards.find(c => c.current) || {};
      const ideas = suggest(me.notes, myCard.pack);
      key = "ask" + s.turnN + ":" + me.hintsLeft + ":" + me.notes.length + ":" + me.worth + ":" + ideas.join("|");
      html = `<form id="qForm" class="wa-row" autocomplete="off">
          <input id="qText" maxlength="120" placeholder="Type your question too (optional), e.g. Am I a person?">
          <button class="btn" type="submit">Show</button>
        </form>
        <div class="wa-quick" aria-label="Suggested questions"><span class="wa-quick-label">Try</span>${ideas.map(q => `<button type="button" class="chip">${esc(q)}</button>`).join("")}</div>
        <form id="gForm" class="wa-row" autocomplete="off">
          <input id="gText" maxlength="60" placeholder="Think you know? Type who you are">
          <button class="btn primary" type="submit">Guess</button>
        </form>
        <div class="wa-row small-row">
          <button id="nextQ" class="btn" type="button">Use the answers so far</button>
          <button id="hintBtn" class="btn" type="button" ${me.hintsLeft ? "" : "disabled"} title="Takes 3 points off this card">Hint (−3) · ${me.hintsLeft} left</button>
          <button id="giveUp" class="btn ghost" type="button">Give up</button>
          ${me.worth != null ? `<span class="wa-worth" title="What this card scores if you get it now: 10, plus 10 minus your questions, minus 2 a wrong guess and 3 a hint">Card worth <b>${me.worth}</b></span>` : ""}
        </div>`;
    } else if (!mine && s.phase === "ask") {
      const me = s.seats[s.mySeat].id, my = s.answers[me];
      key = "ans" + s.turnN + ":" + s.hands[s.turn].qs + ":" + (my || "");
      html = `<p class="wa-hint">Answer ${esc(s.seats[s.turn].name)}'s question <small>(Y / N / M keys)</small></p>
        <div class="wa-answers">${["yes", "no", "maybe"].map(a =>
          `<button class="wa-ans ${a}${my === a ? " on" : ""}" type="button" data-a="${a}">${LABEL[a]}</button>`).join("")}</div>`;
    } else if (!mine && s.phase === "judge") {
      key = "judge" + s.turnN + (s.iCounted ? "y" : "");
      html = `<p class="wa-hint">Was "${esc(s.guess?.text)}" close enough?</p>
        <div class="wa-answers"><button id="countIt" class="wa-ans yes${s.iCounted ? " on" : ""}" type="button" ${s.iCounted ? "disabled" : ""}>Count it</button></div>`;
    } else {
      key = "wait" + s.phase + s.turnN;
      html = `<p class="wa-hint">${s.phase === "result" ? "Next question coming up…" : mine && s.phase === "judge" ? "The others are checking your guess…" : ""}</p>`;
    }
    if (key === dockKey) return;
    dockKey = key;
    dock.innerHTML = html;
    dock.querySelectorAll(".wa-ans[data-a]").forEach(b => b.onclick = () => api.send("answer", { a: b.dataset.a }));
    if ($("countIt")) $("countIt").onclick = () => api.send("count");
    if ($("qForm")) {
      $("qForm").onsubmit = e => { e.preventDefault(); api.send("question", { text: $("qText").value }); $("qText").value = ""; };
      $("gForm").onsubmit = e => {
        e.preventDefault();
        const g = $("gText").value.trim();
        if (g) api.send("guess", { text: g });
      };
      $("nextQ").onclick = () => api.send("next");
      $("hintBtn").onclick = () => api.send("hint");
      dock.querySelectorAll(".wa-quick .chip").forEach(b => b.onclick = () => { api.send("question", { text: b.textContent }); FX.sound("flick"); });
      $("giveUp").onclick = () => { if (confirm("Give up and see your card? You get 0 points for it.")) api.send("giveup"); };
    }
  }

  addEventListener("keydown", e => {
    if (!st || !st.started || st.over || st.phase !== "ask" || st.mySeat == null || st.turn === st.mySeat) return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = { y: "yes", n: "no", m: "maybe" }[e.key.toLowerCase()];
    if (a) api.send("answer", { a });
  });

  // ---- Timer ----------------------------------------------------------------------------------
  function runTimer() {
    cancelAnimationFrame(frame);
    const bar = $("timerBar"), text = $("timerText");
    if (!bar || !timerEnd) return;
    const step = () => {
      const left = Math.max(0, (timerEnd - performance.now()) / 1000);
      bar.style.width = (100 * left / timerLimit) + "%";
      bar.className = left < 10 ? "low" : "";
      text.textContent = Math.ceil(left) + "s";
      const whole = Math.ceil(left);
      if (whole <= 5 && whole > 0 && whole !== lastTick && st.turn === st.mySeat) { lastTick = whole; FX.sound("tick"); }
      if (left > 0) frame = requestAnimationFrame(step);
    };
    step();
  }

  function sounds(s) {
    const key = s.started ? `${s.turnN}:${s.phase}` : "";
    if (key === soundKey) return;
    soundKey = key;
    if (s.phase === "result" && s.last) FX.sound(s.last.a === "yes" ? "chime" : s.last.a === "no" ? "buzz" : "flip");
    else if (s.phase === "solved") FX.sound(s.guess && !s.guess.gaveUp ? "win" : "flip");
    else if (s.phase === "judge") FX.sound("buzz");
  }

  function render(s, a) {
    api = a; st = s;
    if (!s.started) {
      api.status("Who Am I?", s.isHost ? "Press Start game when everyone's in" : "Waiting for the leader to start", "go");
      $("heads").innerHTML = "";
      $("dock").innerHTML = ""; dockKey = "";
      drawDesk(s);
      return;
    }
    const asker = s.seats[s.turn]?.name || "Someone", mine = s.turn === s.mySeat;
    if (s.turnN !== lastTurnN) { lastTurnN = s.turnN; fixMode = false; }   // the fix switch is per turn
    // The big status words follow the big moments too (the host's voice lines in voice/lines.json listen for
    // these words: "Got it", "Not quite", "Gave up").
    if (s.over) api.status("Game over", s.result, "win");
    else if (s.phase === "solved" && s.guess && !s.guess.gaveUp) api.status(mine ? "Got it! You're " + s.guess.card : `Got it! ${asker} is ${s.guess.card}`, `+${s.guess.points} points`, "win");
    else if (s.phase === "solved" && s.guess) api.status(mine ? "Gave up" : `${asker} gave up`, `They were ${s.guess.card}`, "");
    else if (s.phase === "judge") api.status("Not quite…", mine ? "The others can still count it if it was close" : `Was "${s.guess?.text}" close enough?`, "");
    else api.status(mine ? "Your turn" : `${asker}'s turn`, mine ? "Ask yes or no questions, then guess who you are" : `Answer ${asker}'s questions`, mine ? "go" : "");
    drawHeads(s);
    drawDesk(s);
    drawDock(s);
    sounds(s);
    if (s.remaining != null && !s.over) {
      timerLimit = s.limit || 60;
      timerEnd = performance.now() + s.remaining * 1000;
    } else timerEnd = 0;
    runTimer();
  }

  AceRoom.start({
    game: "whoami",
    title: "ACE Who Am I?",
    blurb: "A card stuck to your head that everyone else can see. Ask yes or no questions on the call, the others answer with buttons, and work out who you are before your friends do.",
    players: "2 to 12 players. Best on a Discord call.",
    canSkip: true,
    options: [
      { key: "packs", label: "Card packs", multi: true, choices: [["famous", "Famous people"], ["characters", "Film, TV & book characters"], ["gaming", "Video game characters"],
        ["league", "League champions"], ["animals", "Animals"], ["food", "Food & drink"], ["things", "Everyday things"], ["jobs", "Jobs"],
        ["places", "Places & landmarks"], ["sport", "Sports & games"], ["minecraft", "Minecraft"], ["skyblock", "Hypixel SkyBlock"],
        ["valorant", "VALORANT agents"], ["room", "ACE Clan (people in this room)"], ["custom", "Your own list"]] },
      { key: "rule", label: "Turns", choices: [["classic", "Keep asking until you hear No"], ["3", "3 questions a turn"], ["1", "1 question a turn"]] },
      { key: "time", label: "Turn timer", choices: [["90", "90 seconds a turn"], ["60", "60 seconds"], ["120", "2 minutes"], ["0", "No turn timer"]] },
      { key: "cards", label: "Cards", choices: [["1", "1 card each"], ["2", "2 cards each"], ["3", "3 cards each"]] },
      { key: "length", label: "Game length", choices: [["0", "Until everyone gets theirs"], ["10", "10 turns each at most"], ["6", "6 turns each at most"]] },
      { key: "hint", label: "Pack hint", choices: [["yes", "Tell you which pack your card is from"], ["no", "Keep the pack secret"]] },
      { key: "deal", label: "Deal", choices: [["mixed", "Any card from any ticked pack"], ["same", "Same pack for everyone each round"]] },
    ],
    myTurn: s => s.turn === s.mySeat && s.phase === "ask",
    seatTag: (i, s) => s.started && s.hands ? `${s.hands[i].score} pts` : "",
    rules: `<ol>
      <li>Everyone gets a secret card <b>stuck to their head</b>. You see everyone else's card, never your own.</li>
      <li>On your turn, ask <b>yes or no questions</b> out loud on the call ("Am I a person?", "Am I in a film?"). You can type them too so they show on screen.</li>
      <li>Everyone else answers with <b>Yes</b>, <b>No</b> or <b>Maybe</b>. The majority answer counts. With the classic rule you keep asking until you hear No.</li>
      <li>Think you know? <b>Type your guess</b> any time on your turn. Small typos are fine, and if the checker says no but it was close enough, the others can press <b>Count it</b>.</li>
      <li><b>Scoring:</b> a card is worth 10 points, plus 10 minus the questions you needed. A wrong guess (−2) or a hint (−3) makes that card worth less, never below 1, and the dock shows what it's worth right now. The first three cards solved get +5, +3 and +1. A wrong guess also ends your turn.</li>
      <li><b>Stuck?</b> Buy a hint: the shape of the name (words and letters), then the first letters (and the pack, if the leader keeps packs secret). The <b>Try</b> row suggests questions that follow from what you already know: tap one to put it on screen.</li>
      <li><b>Answered wrong?</b> Anyone answering can press <b>Fix an answer</b> on the "What they know" board and change it. Everyone sees who fixed what.</li>
      <li>The leader picks the packs (famous people, characters, gaming, League champions, animals, food, everyday things, jobs, places, sports and games, Minecraft, Hypixel SkyBlock, VALORANT agents, the people in the room, or your own list), the turn timer, cards each, game length, and the deal: <b>Same pack for everyone</b> keeps it fair, so nobody gets an easy famous person while someone else gets a mystery gadget.</li>
      <li>Play again deals cards you haven't had yet. At the end, <b>How everyone got there</b> shows every card and the questions behind it.</li>
    </ol>`,
    render,
  });
})();
