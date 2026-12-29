// Back of the Napkin, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
//
// The server (server/games/napkin.py) runs the game; this page draws whatever it sends. render() runs on every
// update and rebuilds the view, so anything that must survive an update is made ONCE up here and re-used:
//   - the napkin drawing pad (its canvas keeps its picture when it's moved into the new view)
//   - the pitch form (name, slogan, selling points), so typing isn't lost when someone else hands in
//   - the big-screen canvas the pitched napkin is redrawn on (with the inventor's laser pointer dot over it)
//   - the funding screen's split (what you've put on each invention), kept per round until you hand it in
// Pen strokes go to the server as small "live" messages (like ACE Relay), never as moves: a move would send a fresh
// view to everyone for every line drawn. The drawing code itself is ACE Relay's pad (../relay/pad.js).
(() => {
  "use strict";

  // ---- Little helpers ---------------------------------------------------------------------------------------------
  const { h } = AceKit;
  // Amounts are in thousands: 1250 -> "$1.25M", 300 -> "$300k", 0 -> "$0".
  const money = k => (k >= 1000 ? "$" + (k / 1000).toFixed(2).replace(/\.?0+$/, "") + "M" : k ? `$${k}k` : "$0");
  const REACTS = [
    ["want", "Take my money"],
    ["ooh", "Ooh"],
    ["hmm", "Hmm..."],
    ["yikes", "Lawsuit waiting to happen"],
  ];
  const OFFERS = [0, 100, 200, 300, 500];        // quick offer buttons ($k); "All in" is added from your wallet
  const BUDGET = 1000, STEP = 50;                // matches napkin.py: $1M a round, offers in steps of $50k

  let api = null;                                // room.js's api (send, socket, seatName ...), from the first render
  const live = m => api && api.socket && api.socket.connected && api.socket.emit("live", m);
  function ask(type, extra = {}) {               // a move that answers with data and changes nothing ("mine")
    return new Promise(resolve => {
      if (!api || !api.socket) return resolve(null);
      api.socket.timeout(6000).emit("action", { type, ...extra }, (err, res) => resolve(err || !res || res.error ? null : res));
    });
  }

  // ==================================================================================================================
  // The napkin (drawing pad) + its toolbar. Made once.
  // ==================================================================================================================
  const COLOURS = ["#1d1d2b", "#e5484d", "#f76b15", "#f5a524", "#30a46c", "#3e63dd", "#8e4ec6", "#8d6e63"];
  const SIZES = [[5, "Fine"], [12, "Marker"], [28, "Chunky"]];
  const TOOLS = [["pen", "Pen"], ["eraser", "Eraser"], ["fill", "Fill"], ["line", "Line"], ["rect", "Box"], ["ellipse", "Circle"]];
  let tool = "pen", colour = COLOURS[0], size = 12;
  let strokes = [];                              // my napkin, mirrored here so undo can redraw it
  let canDraw = false;                           // only while it's the sketching phase and I have a seat

  const canvas = h("canvas", { class: "napkin-pad", width: 1000, height: 750, "aria-label": "Your napkin" });
  const pad = AcePad.make(canvas);
  const toolbar = h("div", { class: "napkin-tools" });

  function paintTools() {
    toolbar.replaceChildren(
      h("div", { class: "napkin-swatches" }, COLOURS.map(c => h("button", {
        type: "button", class: "swatch" + (c === colour && tool !== "eraser" ? " on" : ""), style: { background: c },
        "aria-label": "Colour " + c, onclick: () => { colour = c; if (tool === "eraser") tool = "pen"; paintTools(); },
      }))),
      h("div", { class: "napkin-row" },
        TOOLS.map(([t, label]) => h("button", { type: "button", class: "btn small" + (t === tool ? " on" : ""),
          onclick: () => { tool = t; paintTools(); } }, label)),
        SIZES.map(([w, label]) => h("button", { type: "button", class: "btn small" + (w === size ? " on" : ""),
          onclick: () => { size = w; paintTools(); } }, label)),
        h("button", { type: "button", class: "btn small", onclick: undo }, "Undo"),
        h("button", { type: "button", class: "btn small danger", onclick: clearAll }, "Clear")));
  }
  paintTools();

  function undo() {
    if (!canDraw || !strokes.length) return;
    strokes.pop();
    pad.set(strokes);
    live({ k: "undo" });
  }
  function clearAll() {
    if (!canDraw || !strokes.length) return;
    strokes = [];
    pad.set(strokes);
    live({ k: "clear" });
  }
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && canDraw && !e.target.closest("input, textarea")) {
      e.preventDefault();
      undo();
    }
  });

  // Pointer -> napkin coordinates (the canvas is always 1000 x 750 inside, whatever size it shows at).
  function point(e) {
    const r = canvas.getBoundingClientRect();
    return [Math.round(Math.max(0, Math.min(1000, (e.clientX - r.left) * 1000 / r.width))),
            Math.round(Math.max(0, Math.min(750, (e.clientY - r.top) * 750 / r.height)))];
  }
  // Points are sent in small batches while drawing (and the moment the pen lifts).
  let down = false, queue = [], flushTimer = 0, shapeFrom = null;
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    if (queue.length) { live({ k: "pts", p: queue }); queue = []; }
  }
  const penColour = () => (tool === "eraser" ? "#ffffff" : colour);
  const shapeOf = (x, y) => ({ c: colour, w: size, sh: tool, p: [shapeFrom[0], shapeFrom[1], x, y] });

  canvas.addEventListener("pointerdown", e => {
    if (!canDraw) return;
    e.preventDefault();
    const [x, y] = point(e);
    if (tool === "fill") {
      const st = { c: colour, fill: true, p: [x, y] };
      strokes.push(st);
      pad.add(st);
      live({ k: "fill", c: colour, x, y });
      return;
    }
    down = true;
    if (tool === "line" || tool === "rect" || tool === "ellipse") { shapeFrom = [x, y]; return; }
    const st = { c: penColour(), w: size, p: [x, y] };
    strokes.push(st);
    pad.add(st);
    live({ k: "start", c: st.c, w: size, x, y });
  });
  // Move/up are on the window, not the canvas: the canvas is moved into a fresh view on every update, which would
  // drop a pointer capture mid-line.
  window.addEventListener("pointermove", e => {
    if (!down || !canDraw) return;
    const [x, y] = point(e);
    if (shapeFrom) {                              // preview: redraw everything, then the shape so far
      pad.set(strokes);
      pad.shape(shapeOf(x, y));
      return;
    }
    const st = strokes[strokes.length - 1];
    const from = st.p.length;
    st.p.push(x, y);
    pad.extend(st, from);
    queue.push(x, y);
    if (queue.length >= 60) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, 120);
  });
  window.addEventListener("pointerup", e => {
    if (!down) return;
    down = false;
    if (shapeFrom) {
      const [x, y] = point(e);
      const st = shapeOf(x, y);
      shapeFrom = null;
      if (Math.abs(st.p[2] - st.p[0]) + Math.abs(st.p[3] - st.p[1]) < 6) { pad.set(strokes); return; }   // a stray tap
      strokes.push(st);
      pad.set(strokes);
      live({ k: "shape", c: st.c, w: st.w, sh: st.sh, p: st.p });
      return;
    }
    flush();
  });

  // ==================================================================================================================
  // The problem-writing form (start of each round): two everyday problems for OTHER players to fix. Made once, like
  // the pitch form, so typing survives updates. What's typed is also kept in this browser per room and round.
  // ==================================================================================================================
  const PROBLEM_MAX = 90;
  const problemBoxes = [
    h("input", { maxlength: PROBLEM_MAX, placeholder: "e.g. Your socks keep disappearing in the wash.", autocomplete: "off" }),
    h("input", { maxlength: PROBLEM_MAX, placeholder: "e.g. Seagulls keep stealing your chips.", autocomplete: "off" }),
  ];
  const writeBtn = h("button", { type: "submit", class: "btn primary big" }, "Hand them in");
  const writeForm = h("form", { class: "kit-field napkin-form napkin-write-form" },
    problemBoxes.map((b, i) => h("label", {}, `Problem ${i + 1}`, b)), writeBtn);
  writeForm.addEventListener("submit", e => {
    e.preventDefault();
    const empty = problemBoxes.find(b => !b.value.trim());
    if (empty) { empty.focus(); api && api.error("Write both problems first."); return; }
    api.send("write", { problems: problemBoxes.map(b => b.value) });
  });
  let writeKey = "";
  const writeStore = () => "napkin-write:" + (new URLSearchParams(location.search).get("room") || "") + ":" + writeKey;
  writeForm.addEventListener("input", () => {
    try { localStorage.setItem(writeStore(), JSON.stringify(problemBoxes.map(b => b.value))); } catch { /* private mode */ }
  });
  // A new writing phase: empty boxes, then whatever this browser kept (a reload) or what the server already has.
  function enterWrite(s) {
    let kept = null;
    try { kept = JSON.parse(localStorage.getItem(writeStore()) || "null"); } catch { /* nothing kept */ }
    const sent = Array.isArray(s.myAnswer) ? s.myAnswer : null;
    problemBoxes.forEach((b, i) => { b.value = (sent && sent[i]) || (Array.isArray(kept) && kept[i]) || ""; });
  }

  // ==================================================================================================================
  // The pitch form: name, slogan, three selling points. Made once so typing survives updates.
  // It's wrapped in .kit-field because kit.js puts the cursor back into a ".kit-field input" after each redraw.
  // ==================================================================================================================
  const nameBox = h("input", { maxlength: 40, placeholder: "Name it (e.g. The Sock Magnet)", autocomplete: "off" });
  const sloganBox = h("input", { maxlength: 90, placeholder: "Slogan (one catchy line)", autocomplete: "off" });
  const pointBoxes = [1, 2, 3].map(n => h("input", { maxlength: 80, placeholder: `Selling point ${n} (optional)`, autocomplete: "off" }));
  const handIn = h("button", { type: "submit", class: "btn primary big" }, "Hand it in");
  const form = h("form", { class: "kit-field napkin-form" },
    h("label", {}, "Invention name", nameBox), h("label", {}, "Slogan", sloganBox),
    h("div", { class: "napkin-points" }, h("span", {}, "Selling points (shown while you pitch)"), pointBoxes),
    handIn);
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (!nameBox.value.trim()) { nameBox.focus(); api && api.error("Give your invention a name first."); return; }
    api.send("submit", { name: nameBox.value, slogan: sloganBox.value, points: pointBoxes.map(b => b.value) });
  });

  // What's typed in the form is also kept in this browser (per room and round), so a reload before Hand in doesn't
  // lose it. The server only has the form once it's handed in.
  const formKey = () => "napkin-form:" + (new URLSearchParams(location.search).get("room") || "") + ":" + drawKey;
  form.addEventListener("input", () => {
    try { localStorage.setItem(formKey(), JSON.stringify([nameBox.value, sloganBox.value, ...pointBoxes.map(b => b.value)])); } catch { /* private mode */ }
  });
  function restoreForm() {
    try {
      const v = JSON.parse(localStorage.getItem(formKey()) || "null");
      if (Array.isArray(v)) [nameBox, sloganBox, ...pointBoxes].forEach((b, i) => { if (!b.value) b.value = v[i] || ""; });
    } catch { /* nothing saved */ }
  }

  // A new sketching phase (new round, or a reload part-way through): start clean, then ask for my saved draft.
  let drawKey = "";
  async function enterDraw(s) {
    strokes = [];
    pad.set(strokes);
    for (const b of [nameBox, sloganBox, ...pointBoxes]) b.value = "";
    restoreForm();
    const key = drawKey;
    const res = await ask("mine");
    if (!res || key !== drawKey) return;
    if (res.ink && res.ink.length && !strokes.length) {
      strokes = res.ink.map(st => ({ ...st, p: st.p.slice() }));
      pad.set(strokes);
    }
    if (res.pitch && !nameBox.value) {
      nameBox.value = res.pitch.name || "";
      sloganBox.value = res.pitch.slogan || "";
      (res.pitch.points || []).forEach((p, i) => { if (pointBoxes[i]) pointBoxes[i].value = p; });
    }
  }

  // ==================================================================================================================
  // The big screen: the napkin being pitched, redrawn stroke by stroke when its pitch starts.
  // ==================================================================================================================
  const stageCanvas = h("canvas", { class: "napkin-stage-pad", width: 1000, height: 750, "aria-label": "The napkin being pitched" });
  const stagePad = AcePad.make(stageCanvas);
  let stageKey = "";
  // The frame is made once too, with two things laid over the napkin: the inventor's laser pointer dot and the
  // reactions floating up from the bottom when investors tap them.
  const laserDot = h("div", { class: "napkin-laser", hidden: true });
  const floats = h("div", { class: "napkin-floats", "aria-hidden": "true" });
  const stageFrame = h("div", { class: "napkin-frame" }, stageCanvas, laserDot, floats);

  // Every napkin seen on the big screen this game, by "round:seat", so the funding screen can show them all as
  // thumbnails without the server sending every drawing again. A page that missed some (a reload) asks for them.
  const seen = new Map();
  const thumbs = new Map();                      // "round:seat" -> picture (data URL), made once per napkin
  function thumb(round, seat) {
    const key = round + ":" + seat;
    if (!thumbs.has(key) && seen.has(key)) thumbs.set(key, AcePad.picture(seen.get(key), 320));
    return thumbs.get(key) || null;
  }

  // ---- The laser pointer: the inventor moves over their napkin, everyone sees a red dot there ----------------
  let iPitch = false, laserSent = 0, laserOff = 0;
  stageCanvas.addEventListener("pointermove", e => {
    if (!iPitch) return;
    const now = Date.now();
    if (now - laserSent < 50) return;            // ~20 a second is smooth enough and light on the server
    laserSent = now;
    const r = stageCanvas.getBoundingClientRect();
    const x = Math.round(Math.max(0, Math.min(1000, (e.clientX - r.left) * 1000 / r.width)));
    const y = Math.round(Math.max(0, Math.min(750, (e.clientY - r.top) * 750 / r.height)));
    live({ k: "laser", x, y });
    showLaser([x, y]);                           // the server doesn't echo it back to the sender
  });
  stageCanvas.addEventListener("pointerleave", () => { if (iPitch) { live({ k: "laser", off: true }); showLaser(null); } });
  function showLaser(at) {
    clearTimeout(laserOff);
    if (!at) { laserDot.hidden = true; return; }
    laserDot.hidden = false;
    laserDot.style.left = (at[0] / 10) + "%";
    laserDot.style.top = (at[1] / 7.5) + "%";
    laserOff = setTimeout(() => { laserDot.hidden = true; }, 2500);   // goes away if the inventor stops moving
  }
  let listening = false;
  function listen() {                            // once the socket exists: laser messages from the inventor
    if (listening || !api || !api.socket) return;
    listening = true;
    api.socket.on("live", m => { if (m && "laser" in m) showLaser(m.laser); });
  }

  // ---- Floating reactions: when a count goes up, that many bubbles float up over the napkin ------------------
  let floatKey = "", floatSeen = null;
  function floatReacts(key, reacts) {
    if (key !== floatKey) { floatKey = key; floatSeen = { ...reacts }; return; }   // new pitch: start counting here
    for (const [k, label] of REACTS) {
      const more = Math.min(4, (reacts[k] || 0) - (floatSeen[k] || 0));
      for (let i = 0; i < more; i++) {
        const b = h("span", { class: "napkin-float r-" + k, style: { left: (10 + Math.random() * 75) + "%", animationDelay: (i * 0.15) + "s" } }, label);
        floats.append(b);
        setTimeout(() => b.remove(), 2600);
      }
    }
    floatSeen = { ...reacts };
  }

  // ==================================================================================================================
  // The host's voice cues (host.js). Each fires once when the game reaches that moment.
  // ==================================================================================================================
  let lastCue = "", warned = new Set(), lastReacts = null;
  function cues(s, ui) {
    const pub = ui.pub;
    const key = [s.round, s.phase, pub.stage ? pub.stage.seat : "", s.over ? "over" : ""].join("|");
    const left = s.remaining == null ? null : s.remaining;
    if (key !== lastCue) {
      const was = lastCue.split("|")[1];
      lastCue = key;
      warned = new Set();
      lastReacts = null;
      if (s.over) {
        NapkinHost.say(Array.isArray(s.winner) && s.winner.length > 1 ? "winner_tie" : "winner", { now: true });
        if ((pub.awards || []).length) NapkinHost.say("awards");
        NapkinHost.say("goodbye");
      } else if (s.phase === "write") {
        if (s.round === 1) { NapkinHost.say("welcome", { now: true }); NapkinHost.say("explain_short"); }
        else NapkinHost.say("round_next", { now: true });
        NapkinHost.say("write");
      } else if (s.phase === "pick") {
        NapkinHost.say("pick", { now: true });
      } else if (s.phase === "draw") NapkinHost.say("draw_start", { now: true });
      else if (s.phase === "pitch") {
        if (was === "draw" && s.answered && s.answered.length >= s.seats.length) NapkinHost.say("draws_in", { now: true });
        NapkinHost.say("pitch_intro", { now: was !== "draw" });
        if (pub.stage && s.seats[pub.stage.seat] && s.seats[pub.stage.seat].bot) NapkinHost.say("pitch_bot");
      } else if (s.phase === "fund") {
        NapkinHost.say("fund", { now: true });
      } else if (s.phase === "invest") {
        const lastPitch = pub.order && pub.pitched && pub.pitched.length === pub.order.length - 1;
        NapkinHost.say(lastPitch ? "invest_last" : "invest", { now: true });
      } else if (s.phase === "deals") {
        NapkinHost.say("deals", { now: true });
        const rows = pub.deals || [];
        const market = rows.filter(r => r.market);
        if (!market.length) NapkinHost.say("nobody");
        else NapkinHost.say(market.length > 1 ? "market_tie" : "market");
        if (market.length && rows.some(r => !r.raised) && Math.random() < .5) NapkinHost.say("flop");
      }
    }
    // Clock cues ("thirty seconds left" ...): each once per phase.
    const once = (name, cond) => { if (cond && !warned.has(name)) { warned.add(name); NapkinHost.say(name); } };
    if (left != null && s.clock) {
      if (s.phase === "write") once("write_10", left <= 10 && left > 3);
      if (s.phase === "draw") {
        once("draw_half", left < s.clock / 2 && left > 40);
        once("draw_30", left <= 30 && left > 12);
        once("draw_10", left <= 10 && left > 3);
      }
      if (s.phase === "pitch") once("pitch_wrap", left <= 10 && left > 3);
      if (s.phase === "invest") once("invest_5", left <= 5 && left > 1);
      if (s.phase === "fund") once("fund_10", left <= 10 && left > 3);
    }
    // The crowd: lots of one reaction since the last check, and now and then a nudge when a question comes in.
    if (s.phase === "pitch" && pub.reacts) {
      if (lastReacts) {
        const players = Math.max(2, s.seats.length - 1);
        if (pub.reacts.want - lastReacts.want >= players) once("crowd_love", true);
        if (pub.reacts.yikes - lastReacts.yikes >= players) once("crowd_yikes", true);
      }
      if (!lastReacts || pub.reacts.want - lastReacts.want >= Math.max(2, s.seats.length - 1)
          || pub.reacts.yikes - lastReacts.yikes >= Math.max(2, s.seats.length - 1)) lastReacts = { ...pub.reacts };
      const asked = (pub.asks || []).length;
      if (asked && asked !== (cues.asked || 0) && Math.random() < .35) once("question", true);
      cues.asked = asked;
    }
  }

  // ==================================================================================================================
  // Views, one per phase
  // ==================================================================================================================
  function scoreboard(s, ui) {
    const order = s.scores.map((v, i) => i).sort((a, b) => s.scores[b] - s.scores[a] || a - b);
    const winners = Array.isArray(s.winner) ? s.winner : s.winner != null ? [s.winner] : [];
    return h("ol", { class: "kit-scores" }, order.map(i => h("li", {
      class: ["kit-score", i === ui.seat && "you", s.over && winners.includes(i) && "won",
        s.everyone && s.answered.includes(i) && "done"].filter(Boolean).join(" "),
    }, window.AceFX ? AceFX.avatar(ui.name(i), i, "sm") : null,
    h("span", { class: "who" }, ui.name(i)),
    h("b", {}, money(s.scores[i])))));
  }

  function lobby(s, ui) {
    const script = h("ol", { class: "napkin-script" });
    NapkinHost.script("explain").then(lines => script.replaceChildren(...lines.map(t => h("li", {}, t))));
    return h("div", { class: "napkin-lobby" },
      h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above."),
      h("div", { class: "napkin-row" },
        h("button", { type: "button", class: "btn", onclick: () => NapkinHost.sequence("explain") }, "Hear how to play"),
        h("button", { type: "button", class: "btn", onclick: () => NapkinHost.stop() }, "Stop")),
      h("details", {}, h("summary", {}, "Read how to play"), script));
  }

  function writeView(s, ui) {
    if (ui.watching) return h("div", { class: "napkin-wait" }, h("h2", {}, "The inventors are writing problems"),
      h("p", { class: "muted" }, "Everyone writes two problems. They get handed out to the other players."), ui.clock(), ui.waiting());
    const handed = Array.isArray(s.myAnswer);
    writeBtn.textContent = handed ? "Hand in again (update them)" : "Hand them in";
    return h("div", { class: "napkin-write" },
      h("span", { class: "ace-eyebrow" }, `Round ${s.round} of ${ui.pub.rounds}`),
      h("h2", {}, "Write two problems that need fixing"),
      h("p", { class: "muted" }, "Everyday annoyances work best. Someone else will have to invent the fix, so make it fun to draw."),
      ui.clock(),
      writeForm,
      handed ? h("p", { class: "napkin-ok" }, "Handed in! You can change them until the clock runs out.") : null,
      ui.waiting());
  }

  function pickView(s, ui) {
    const me = ui.me;
    if (ui.watching || !me.deal || !me.deal.length) return h("div", { class: "napkin-wait" }, h("h2", {}, "The inventors are picking their problems"), ui.clock(), ui.waiting());
    return h("div", { class: "napkin-pick" },
      h("span", { class: "ace-eyebrow" }, `Round ${s.round} of ${ui.pub.rounds}`),
      h("h2", {}, "Pick a problem to fix"),
      ui.clock(),
      ui.choices(me.deal.map((p, i) => {
        const by = (me.from || [])[i];
        return { label: p, value: i, on: s.myAnswer === i, sub: by != null ? `Written by ${ui.name(by)}` : "Backup problem" };
      }), "pick"),
      s.myAnswer != null ? h("p", { class: "napkin-ok" }, "Good choice. You can still change your mind until the clock runs out.") : null,
      ui.waiting());
  }

  function drawView(s, ui) {
    if (ui.watching) return h("div", { class: "napkin-wait" }, h("h2", {}, "The inventors are sketching"),
      h("p", { class: "muted" }, "No peeking: each napkin is shown when its pitch starts."), ui.clock(), ui.waiting());
    handIn.textContent = s.handedIn ? "Hand in again (update it)" : "Hand it in";
    return h("div", { class: "napkin-draw" },
      h("div", { class: "napkin-brief" },
        h("span", { class: "ace-eyebrow" }, "Your problem"), h("h2", {}, ui.me.problem || ""), ui.clock()),
      h("div", { class: "napkin-desk" },
        h("div", { class: "napkin-paper" }, canvas, toolbar),
        h("div", { class: "napkin-side" }, form,
          s.handedIn ? h("p", { class: "napkin-ok" }, "Handed in! You can keep drawing and press Hand in again until time's up.") :
            h("p", { class: "muted small" }, "Your drawing counts even if you don't hand in. The name is what investors remember."),
          ui.waiting())));
  }

  // The napkin on the big screen, with its name, slogan, problem and selling points.
  function stage(s, ui, small) {
    const st = ui.pub.stage;
    const key = s.round + ":" + st.seat;
    if (key !== stageKey) {                          // a new pitch: draw it again stroke by stroke
      stageKey = key;
      stagePad.replay(st.strokes || [], 2600);
      seen.set(key, st.strokes || []);
      showLaser(null);
    }
    const mine = ui.seat === st.seat && s.phase === "pitch";
    // Selling points: the inventor clicks through them. They see every one (the ones not out yet faded) and a
    // button for the next; everyone else sees the ones that are out and how many are still to come.
    const all = mine && Array.isArray(s.myPoints) ? s.myPoints : st.points;
    const out = st.points.length, total = st.total != null ? st.total : out;
    let selling = null;
    if (all.length) {
      selling = h("div", { class: "napkin-selling-box" },
        h("ul", { class: "napkin-selling" }, all.map((p, i) => h("li", { class: i < out ? "out" : "later" }, p)),
          !mine && total > out ? h("li", { class: "to-come" }, `${total - out} more to come...`) : null),
        mine && out < all.length ? ui.button(`Show selling point ${out + 1}`, "reveal", {}, { class: "small" }) : null);
    } else if (total > out) selling = h("p", { class: "muted small" }, `${total} selling point${total > 1 ? "s" : ""} to come...`);
    return h("div", { class: "napkin-stage" + (small ? " small" : "") },
      stageFrame,
      h("div", { class: "napkin-card" },
        h("span", { class: "ace-eyebrow" }, `${ui.name(st.seat)}'s invention`),
        h("h2", {}, st.name),
        st.slogan ? h("p", { class: "napkin-slogan" }, "“" + st.slogan + "”") : null,
        h("p", { class: "napkin-problem" }, h("small", {}, st.by != null ? `The problem, from ${ui.name(st.by)}` : "The problem"), st.problem),
        selling,
        mine ? h("p", { class: "muted small" }, "Point at your napkin with the mouse: everyone sees a laser dot there.") : null));
  }

  function reactBar(s, ui) {
    const r = ui.pub.reacts || {};
    const mine = ui.seat === ui.pub.stage.seat;
    return h("div", { class: "napkin-reacts" }, REACTS.map(([k, label]) =>
      h("button", { type: "button", class: "napkin-react r-" + k, disabled: mine,
        onclick: () => { ui.send("react", { value: k }); if (window.AceFX) AceFX.sound("chip"); } },
      h("span", {}, label), h("b", {}, r[k] || 0))));
  }

  function pitchView(s, ui) {
    const st = ui.pub.stage;
    const mine = ui.seat === st.seat;
    const asks = ui.pub.asks || [];
    const spot = ui.pub.spot;
    floatReacts(s.round + ":" + st.seat, ui.pub.reacts || {});
    // A question: the inventor taps one to put it in the spotlight ("now answering") for everyone.
    const question = (a, i) => h("li", { class: i === spot ? "spot" : "" },
      mine ? h("button", { type: "button", class: "napkin-q", title: "Put this question in the spotlight",
        onclick: () => ui.send("spot", { value: i }) }, h("b", {}, a.seat == null ? "Watcher" : ui.name(a.seat)), " ", a.text)
        : [h("b", {}, a.seat == null ? "Watcher" : ui.name(a.seat)), " ", a.text],
      i === spot ? h("span", { class: "ace-chip gold" }, "Now answering") : null);
    return h("div", { class: "napkin-pitch" },
      h("div", { class: "napkin-banner" + (mine ? " mine" : "") },
        mine ? h("b", {}, "You're on! Sell it out loud.") : h("b", {}, `${ui.name(st.seat)} is pitching`),
        ui.clock(),
        mine ? ui.button("I'm done", "done", {}, { primary: true }) : null),
      stage(s, ui),
      reactBar(s, ui),
      h("div", { class: "napkin-asks" },
        h("span", { class: "ace-eyebrow" }, "Questions from the investors"),
        asks.length ? h("ol", {}, asks.map(question))
          : h("p", { class: "muted small" }, mine ? "Questions show up here. Answer them out loud." : "Ask the inventor something."),
        mine && asks.length ? h("p", { class: "muted small" }, "Tap a question to show everyone you're answering it.") : null,
        mine ? null : ui.field(`ask-${s.round}-${st.seat}`, { move: "ask", placeholder: "Is it dishwasher safe?", button: "Ask", max: 80, clear: true })));
  }

  function investView(s, ui) {
    const st = ui.pub.stage;
    const mine = ui.seat === st.seat;
    let offer = null;
    if (ui.watching) offer = h("p", { class: "muted" }, "The investors are making sealed offers.");
    else if (mine) offer = h("p", { class: "napkin-ok" }, "The investors are deciding. Smile. Look trustworthy.");
    else {
      const wallet = ui.me.wallet || 0;
      const picks = [...new Set([...OFFERS.filter(v => v <= wallet), wallet])];
      offer = h("div", { class: "napkin-offer" },
        h("p", {}, "Your sealed offer for ", h("b", {}, st.name), `. You have ${money(wallet)} left this round.`),
        ui.choices(picks.map(v => ({ label: v === wallet && v > 0 ? `All in (${money(v)})` : money(v),
          sub: v === 0 ? "Pass" : null, value: v, on: s.myAnswer === v })), "offer"),
        ui.field(`offer-${s.round}-${st.seat}`, { move: "offer", type: "number", placeholder: "Or type an amount in $k (steps of 50)", button: "Offer" }),
        s.myAnswer != null && s.myAnswer !== "pitching" ? h("p", { class: "napkin-ok" }, `Offer in: ${money(s.myAnswer)}. You can change it until the clock runs out.`) : null,
        h("p", { class: "muted small" }, "Money you haven't spent by the end of the round is lost."));
    }
    return h("div", { class: "napkin-pitch" },
      h("div", { class: "napkin-banner" }, h("b", {}, "Investors decide"), ui.clock()),
      stage(s, ui, true), reactBar(s, ui), offer, ui.waiting());
  }

  // ---- The funding screen: every invention of the round, split your $1M across them ------------------------
  // The +/- buttons change the split here in the page only (nothing is sent until Hand in), so they redraw just
  // this screen, in place: fundBox is made once and refilled by fillFund() with the last update's s and ui.
  let split = {}, splitKey = "", askedNapkins = "", fundS = null, fundUi = null;
  const fundBox = h("div", { class: "napkin-fund" });
  function fundView(s, ui) {
    fundS = s; fundUi = ui;
    fillFund();
    return fundBox;
  }
  function fillFund() {
    const s = fundS, ui = fundUi;
    const list = ui.pub.fund || [];
    const key = String(s.round);
    if (key !== splitKey) {                          // a new round: start from what the server has (a reload), or nothing
      splitKey = key;
      split = s.myAnswer && typeof s.myAnswer === "object" ? { ...s.myAnswer } : {};
    }
    // Missing drawings (this page reloaded, or joined late): ask the server for this round's once.
    if (list.some(f => !seen.has(f.round + ":" + f.seat)) && askedNapkins !== key && !ui.watching) {
      askedNapkins = key;
      ask("napkins").then(res => {
        if (!res || !res.napkins) return;
        for (const [seat, ink] of Object.entries(res.napkins)) seen.set(s.round + ":" + seat, ink);
        if (fundS && fundS.phase === "fund") fillFund();
      });
    }
    const spent = Object.values(split).reduce((a, b) => a + b, 0);
    const left = BUDGET - spent;
    const handed = s.myAnswer && typeof s.myAnswer === "object";
    const same = handed && JSON.stringify(Object.entries(s.myAnswer).filter(([, v]) => v).sort())
      === JSON.stringify(Object.entries(split).filter(([, v]) => v).sort());
    const change = (seat, by) => {
      const was = split[seat] || 0;
      const now = Math.max(0, Math.min(was + left, was + by));
      split = { ...split, [seat]: now - (now % STEP) };
      if (!split[seat]) delete split[seat];
      fillFund();
    };
    const cards = list.map(f => {
      const mine = f.seat === ui.seat;
      const amt = split[f.seat] || 0;
      const pic = thumb(f.round, f.seat);
      return h("li", { class: "napkin-fund-card" + (mine ? " mine" : "") + (amt ? " backed" : "") },
        pic ? h("img", { src: pic, alt: f.name }) : h("div", { class: "napkin-fund-blank" }, "Napkin"),
        h("div", { class: "napkin-fund-info" },
          h("b", {}, f.name), h("small", {}, `by ${ui.name(f.seat)}`),
          f.slogan ? h("i", {}, "“" + f.slogan + "”") : null),
        mine || ui.watching ? h("p", { class: "muted small" }, mine ? "Yours. You can't back it." : "")
          : h("div", { class: "napkin-fund-amt" },
            h("button", { type: "button", class: "btn small", disabled: !amt, onclick: () => change(f.seat, -100) }, "−100k"),
            h("strong", {}, money(amt)),
            h("button", { type: "button", class: "btn small", disabled: left < STEP, onclick: () => change(f.seat, 100) }, "+100k"),
            h("button", { type: "button", class: "btn small", disabled: left < STEP, onclick: () => change(f.seat, left) }, "Rest")));
    });
    fundBox.replaceChildren(
      h("div", { class: "napkin-banner" }, h("b", {}, "Fund the inventions"), ui.clock()),
      ui.watching ? h("p", { class: "muted" }, "The investors are splitting their money. Sealed until the deals.")
        : h("div", { class: "napkin-fund-top" },
          h("p", {}, "Split your ", h("b", {}, money(BUDGET)), " across the inventions you believe in. Back the one that raises the most and you get half your stake back as a bonus."),
          h("div", { class: "napkin-fund-left" + (left ? "" : " zero") }, h("small", {}, "Left to invest"), h("strong", {}, money(left)))),
      h("ol", { class: "napkin-fund-list" }, cards),
      ui.watching ? null : h("div", { class: "napkin-row" },
        h("button", { type: "button", class: "btn primary big", onclick: () => ui.send("fund", { split }) },
          handed ? (same ? "Handed in" : "Hand in again (update it)") : "Hand in my offers"),
        h("button", { type: "button", class: "btn", disabled: !spent, onclick: () => { split = {}; fillFund(); } }, "Start again"),
        handed && same ? h("span", { class: "napkin-ok" }, "Offers in. You can change them until the clock runs out.") : null,
        left && !handed ? h("span", { class: "muted small" }, "Money you don't invest this round is lost.") : null),
      ui.waiting());
  }

  // The list is built once per round and re-used on later updates, so the reveal isn't restarted (or spoiled) by
  // an update half-way through.
  let dealsKey = "", dealsList = null;
  function dealsView(s, ui) {
    const rows = ui.pub.deals || [];
    // The reveal: the smallest raise comes in first and the biggest last, each amount counting up as it lands.
    const fresh = dealsKey !== String(s.round);
    dealsKey = String(s.round);
    const n = rows.length;
    const list = !fresh && dealsList ? dealsList : dealsList = h("ol", { class: "napkin-deal-list" }, rows.map((r, i) => {
      const at = (n - 1 - i) * 1.1;                  // seconds until this row slides in
      const amount = h("strong", {}, money(r.raised));
      if (fresh && window.AceFX && !AceFX.still()) {
        amount.textContent = "$0";
        setTimeout(() => {
          AceFX.countUp(amount, 0, r.raised, money, 900);
          if (i === 0 && r.raised) { AceFX.sound("win"); if (r.market && (r.seat === ui.seat || r.backers.some(b => b.seat === ui.seat))) AceFX.confetti(90); }
        }, at * 1000 + 300);
      }
      return h("li", { class: (r.market ? "market" : "") + (r.seat === ui.seat ? " you" : ""), style: { animationDelay: (fresh ? at : 0) + "s" } },
        h("div", { class: "napkin-deal-head" },
          h("div", {}, h("b", {}, r.name), h("small", {}, `by ${ui.name(r.seat)} · ${r.problem}`)),
          amount,
          r.market ? h("span", { class: "ace-chip gold" }, "Goes to market") : null),
        r.backers.length ? h("p", { class: "napkin-backers" }, r.backers.map(b =>
          h("span", {}, `${ui.name(b.seat)} ${money(b.amount)}${r.market ? ` (+${money(Math.floor(b.amount / 2))} bonus)` : ""}`)))
          : h("p", { class: "muted small" }, "No takers."));
    }));
    // My round at a glance: what I raised and what my backing earned me.
    let mineLine = null;
    if (!ui.watching && ui.seat != null) {
      const own = rows.find(r => r.seat === ui.seat);
      const bonus = rows.filter(r => r.market).flatMap(r => r.backers).filter(b => b.seat === ui.seat)
        .reduce((a, b) => a + Math.floor(b.amount / 2), 0);
      mineLine = h("p", { class: "napkin-mine" }, `This round you raised ${money(own ? own.raised : 0)}`,
        bonus ? ` and earned ${money(bonus)} in bonuses from backing a hit.` : ".");
    }
    return h("div", { class: "napkin-deals" },
      h("span", { class: "ace-eyebrow" }, `Round ${s.round} deals`), ui.clock(), list, mineLine, scoreboard(s, ui));
  }

  // The end screen: every napkin of the night with what it raised.
  function overView(s, ui) {
    const napkins = ui.pub.napkins || [];
    const ink = (round, seat) => (napkins.find(n => n.round === round && n.seat === seat) || {}).strokes || [];
    const gallery = (ui.pub.gallery || []).slice().sort((a, b) => b.raised - a.raised);
    const awards = ui.pub.awards || [];
    return h("div", { class: "napkin-over" },
      h("h2", {}, "The expo"),
      scoreboard(s, ui),
      awards.length ? h("ul", { class: "napkin-awards" }, awards.map(a => h("li", { class: "aw-" + a.key },
        h("small", {}, a.title), h("b", {}, ui.name(a.seat)), h("span", {}, a.text)))) : null,
      h("div", { class: "napkin-gallery" }, gallery.map(g => h("figure", { class: g.market ? "market" : "" },
        h("img", { src: AcePad.picture(ink(g.round, g.seat), 360), alt: g.name }),
        h("figcaption", {}, h("b", {}, g.name), h("small", {}, `${ui.name(g.seat)} · ${money(g.raised)}`),
          g.slogan ? h("i", {}, "“" + g.slogan + "”") : null)))));
  }

  // ==================================================================================================================
  AceKit.start({
    game: "napkin",
    render(s, ui) {
      if (!api) api = ui.api;
      listen();
      canDraw = !!(s.started && !s.over && s.phase === "draw" && !ui.watching);
      iPitch = !!(s.started && !s.over && s.phase === "pitch" && ui.pub.stage && ui.seat === ui.pub.stage.seat);
      stageCanvas.classList.toggle("pointer", iPitch);
      if (!s.started) return lobby(s, ui);
      if (s.phase === "write") {
        const key = `${s.round}`;
        if (key !== writeKey) { writeKey = key; enterWrite(s); }
      }
      if (s.phase === "draw") {
        const key = `${s.round}`;
        if (key !== drawKey) { drawKey = key; enterDraw(s); }
      }
      cues(s, ui);
      if (s.over) return overView(s, ui);
      switch (s.phase) {
        case "write": return writeView(s, ui);
        case "pick": return pickView(s, ui);
        case "draw": return drawView(s, ui);
        case "pitch": return pitchView(s, ui);
        case "invest": return investView(s, ui);
        case "fund": return fundView(s, ui);
        case "deals": return dealsView(s, ui);
        default: return null;
      }
    },
  });
})();
