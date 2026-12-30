// Ink Brawl, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/inkbrawl.py) runs the game: prompts, who writes for whom, the bracket, votes and
// points. This page draws whatever it's sent, on every update:
//
//   lobby   the spoken how-to-play and the Hall of Champions (past champions, kept by the server)
//   draw    the drawing pad (pen, eraser, fill, line, box, circle, undo/redo, keyboard shortcuts, name box, Send).
//           The pad is made once and kept between redraws, so other players' moves never wipe your drawing.
//           Your strokes are also kept in sessionStorage, so a reload brings them back, and a moment before the
//           clock runs out whatever you have is sent by itself.
//   name    the fighter(s) you were handed, each with a box for its finishing move
//   pick    (Move pick on) your fighter's two candidate moves: tap the one it fights with
//   vote    the duel: the two fighters draw themselves in stroke by stroke, the question, vote buttons
//           (watchers get Cheer buttons)
//   result  the winner, its finishing move called out big, a K.O. stamp on the loser, the votes, who scored what
//   grudge  knocked-out artists write a weakness for the fighter that beat them; everyone else sees the bracket
//   over    the champion (and whether it made the Hall), every fighter in a gallery with the moves their
//           artists turned down, a "Save poster" button on each card, the bracket and the scores
//
// Drawings come as AcePad strokes (party/relay/pad.js draws them). The announcer is voice/voice.js: it plays
// recorded lines from voice/ when they exist and stays quiet when they don't.
(() => {
  "use strict";
  const h = AceKit.h;

  // ---- Drawing pad ----------------------------------------------------------------------------------------------
  const COLOURS = ["#1b1b24", "#ffffff", "#8b8d98", "#e5484d", "#f76b15", "#ffc53d", "#46a758", "#12a594",
                   "#0090ff", "#8e4ec6", "#d6409f", "#a18072", "#f4d9b8", "#6b3e26"];
  const SIZES = [5, 12, 24, 44];
  const MIN_STEP = 3;               // skip pen points closer than this (paper units): smaller drawings, same look
  const pad = { key: null, strokes: [], redo: [], tool: "pen", filled: false, colour: "#1b1b24", size: 12,
                sentAt: -1, changedAt: 0, el: null };
  // Shape tools: drag from one corner to the other. Box and circle can be outlines or solid ("Solid" toggle).
  const SHAPE_TOOLS = { line: "line", rect: "rect", ellipse: "ellipse" };
  const shapeOf = tool => (tool === "line" ? "line" : (pad.filled ? "f" : "") + tool);

  // The pad's DOM is built once and handed back on every render (like ui.field), so drawing survives redraws.
  function padView(key, onSend) {
    if (!pad.el) buildPad();
    if (pad.key !== key) {                         // a new drawing (first sheet, or the second fighter)
      pad.key = key;
      pad.strokes = loadDraft(key);
      pad.redo = [];
      pad.sentAt = -1;
      pad.changedAt = pad.strokes.length ? Date.now() : 0;
      pad.name.value = sessionStorage.getItem(key + ":name") || "";
      pad.draw.set(pad.strokes);
    }
    pad.onSend = onSend;
    return pad.el;
  }

  function buildPad() {
    const canvas = h("canvas", { class: "ib-canvas", width: AcePad.W, height: AcePad.H, "aria-label": "Drawing paper" });
    pad.draw = AcePad.make(canvas);
    const tools = h("div", { class: "ib-tools" });
    const swatches = h("div", { class: "ib-swatches" }, COLOURS.map(c =>
      h("button", { type: "button", class: "ib-sw", style: `--c:${c}`, "data-c": c, "aria-label": "Colour " + c,
        onclick: () => { pad.colour = c; if (pad.tool === "eraser") pad.tool = "pen"; paint(); } })));
    const sizes = h("div", { class: "ib-sizes" }, SIZES.map(w =>
      h("button", { type: "button", class: "ib-sz", "data-w": w, "aria-label": "Size " + w,
        onclick: () => { pad.size = w; paint(); } }, h("i", { style: `--w:${Math.max(5, w * 0.6)}px` }))));
    const tool = (id, label, key) => h("button", { type: "button", class: "btn ib-tool", "data-t": id, title: `${label} (${key})`,
      onclick: () => { pad.tool = id; paint(); } }, label);
    const act = (label, fn, title) => h("button", { type: "button", class: "btn ib-tool", title, onclick: fn }, label);
    pad.solidBtn = h("button", { type: "button", class: "btn ib-tool", title: "Solid boxes and circles (S)",
      onclick: () => { pad.filled = !pad.filled; paint(); } }, "Solid");
    tools.append(swatches, sizes,
      h("div", { class: "ib-row" }, tool("pen", "Pen", "P"), tool("eraser", "Eraser", "E"), tool("fill", "Fill", "F")),
      h("div", { class: "ib-row" }, tool("line", "Line", "L"), tool("rect", "Box", "B"), tool("ellipse", "Circle", "C")),
      h("div", { class: "ib-row ib-row4" }, pad.solidBtn,
        act("Undo", undo, "Undo (Ctrl+Z)"), act("Redo", redo, "Redo (Ctrl+Y)"),
        act("Clear", () => {
          if (!pad.strokes.length) return;
          pad.redo = pad.strokes.slice().reverse();      // so Redo can bring a cleared drawing back, stroke by stroke
          pad.strokes = []; changed(); pad.draw.set(pad.strokes);
        }, "Clear the paper (Redo brings it back)")));
    pad.name = h("input", { class: "ib-name", maxlength: 32, placeholder: "Your fighter's name", autocomplete: "off",
      oninput: () => { sessionStorage.setItem(pad.key + ":name", pad.name.value); pad.changedAt = Date.now(); } });
    pad.sendBtn = h("button", { type: "submit", class: "btn primary big" }, "Send to the ring");
    pad.sentNote = h("p", { class: "ib-sent", hidden: true });
    const form = h("form", { class: "ib-namebar", onsubmit: e => { e.preventDefault(); sendDrawing(false); } }, pad.name, pad.sendBtn);
    pad.el = h("div", { class: "ib-pad" }, h("div", { class: "ib-paper" }, canvas), tools, form, pad.sentNote);
    paint();

    // Pen input. Points are in paper units (1000 x 750) whatever size the canvas shows at.
    let live = null;
    const at = e => {
      const r = canvas.getBoundingClientRect();
      return [Math.round(Math.max(0, Math.min(1000, (e.clientX - r.left) * AcePad.W / r.width))),
              Math.round(Math.max(0, Math.min(750, (e.clientY - r.top) * AcePad.H / r.height)))];
    };
    // A shape being dragged out: the paper as it was before the drag, so each move can put it back and draw
    // the shape again on top (cheaper than redrawing every stroke, which matters once there are paint fills).
    let shapeDrag = null;
    canvas.addEventListener("pointerdown", e => {
      e.preventDefault();
      const [x, y] = at(e);
      if (pad.tool === "fill") {
        const st = { c: pad.colour, fill: true, p: [x, y] };
        pad.strokes.push(st);
        pad.redo = [];
        pad.draw.add(st);
        changed();
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      if (SHAPE_TOOLS[pad.tool]) {
        const ctx = pad.draw.ctx;
        shapeDrag = { snap: ctx.getImageData(0, 0, AcePad.W, AcePad.H),
                      st: { c: pad.colour, w: pad.size, sh: shapeOf(pad.tool), p: [x, y, x, y] } };
        return;
      }
      live = { c: pad.tool === "eraser" ? "#ffffff" : pad.colour, w: pad.tool === "eraser" ? Math.max(pad.size, 24) : pad.size, p: [x, y] };
      pad.strokes.push(live);
      pad.redo = [];
      pad.draw.add(live);
    });
    canvas.addEventListener("pointermove", e => {
      if (shapeDrag) {
        const [x, y] = at(e);
        shapeDrag.st.p[2] = x; shapeDrag.st.p[3] = y;
        pad.draw.ctx.putImageData(shapeDrag.snap, 0, 0);
        pad.draw.shape(shapeDrag.st);
        return;
      }
      if (!live) return;
      const [x, y] = at(e), p = live.p;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < MIN_STEP) return;
      const from = p.length;
      p.push(x, y);
      pad.draw.extend(live, from);
    });
    const lift = () => {
      if (shapeDrag) {
        const st = shapeDrag.st;
        shapeDrag = null;
        // A tap with a shape tool (no drag) would be an invisible shape: drop it.
        if (Math.abs(st.p[2] - st.p[0]) + Math.abs(st.p[3] - st.p[1]) < 4) { pad.draw.set(pad.strokes); return; }
        pad.strokes.push(st);
        pad.redo = [];
        changed();
        return;
      }
      if (live) { live = null; changed(); }
    };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
  }

  function undo() {
    if (!pad.strokes.length) return;
    pad.redo.push(pad.strokes.pop());
    changed(); pad.draw.set(pad.strokes);
  }
  function redo() {
    if (!pad.redo.length) return;
    pad.strokes.push(pad.redo.pop());
    changed(); pad.draw.set(pad.strokes);
  }

  // Keyboard shortcuts while the pad is on screen (never while typing a name or a move).
  const KEYS = { p: "pen", e: "eraser", f: "fill", l: "line", b: "rect", c: "ellipse" };
  addEventListener("keydown", e => {
    if (!pad.el || !document.body.contains(pad.el)) return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (KEYS[k]) { pad.tool = KEYS[k]; paint(); }
    else if (k === "s") { pad.filled = !pad.filled; paint(); }
    else if (k === "[" || k === "]") {               // brush size down / up
      const i = SIZES.indexOf(pad.size) + (k === "]" ? 1 : -1);
      pad.size = SIZES[Math.max(0, Math.min(SIZES.length - 1, i))]; paint();
    }
  });

  // Which tool / colour / size is on.
  function paint() {
    pad.el.querySelectorAll(".ib-sw").forEach(b => b.classList.toggle("on", b.dataset.c === pad.colour && pad.tool !== "eraser"));
    pad.el.querySelectorAll(".ib-sz").forEach(b => b.classList.toggle("on", +b.dataset.w === pad.size));
    pad.el.querySelectorAll(".ib-tool[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === pad.tool));
    pad.solidBtn.classList.toggle("on", pad.filled);
  }
  function changed() {
    pad.changedAt = Date.now();
    try { sessionStorage.setItem(pad.key, JSON.stringify(pad.strokes)); } catch { /* full: the server copy still counts */ }
  }
  function loadDraft(key) {
    try { return JSON.parse(sessionStorage.getItem(key) || "[]"); } catch { return []; }
  }
  // auto = the clock is about to run out: send what's there, with a stand-in name if it has none.
  function sendDrawing(auto) {
    if (!pad.onSend || !pad.strokes.length) return;
    const name = pad.name.value.trim() || (auto ? "The Unnamed" : "");
    if (!name) { pad.name.focus(); pad.name.placeholder = "Name it first!"; return; }
    pad.sentAt = Date.now();
    pad.onSend({ name, strokes: pad.strokes });
  }

  // ---- Small views ------------------------------------------------------------------------------------------------
  const picture = (strokes, w = 520) => (strokes ? h("img", { class: "ib-pic", src: AcePad.picture(strokes, w), alt: "A fighter drawing" })
    : h("div", { class: "ib-pic ib-pic-missing" }, "?"));

  // A fighter entering the ring: its drawing replays stroke by stroke the first time a duel shows it, the way
  // it was drawn. The canvas is kept per duel + fighter, so later redraws (votes coming in) don't restart it.
  const entrances = new Map();
  function entrance(key, strokes) {
    let c = entrances.get(key);
    if (!c) {
      if (entrances.size > 12) entrances.clear();          // only the current duel matters
      c = h("canvas", { class: "ib-pic", width: AcePad.W, height: AcePad.H, "aria-label": "A fighter drawing" });
      const p = AcePad.make(c);
      // Reduced motion: no replay, just the finished drawing.
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) p.set(strokes);
      else p.replay(strokes, 2400);
      entrances.set(key, c);
    }
    return c;
  }

  // Who drew a fighter, as the card says it.
  function artistOf(ui, f) {
    if (f.defender) return `${f.artist}, a past champion`;
    return f.house ? "the house" : ui.name(f.by);
  }

  // A fighter card: drawing, name, artist, finishing move, weakness.
  //   opts: tag (corner badge), cls, small, hideBy, prompt, record, live (duel key: replay the drawing),
  //         alt ([move, writer] the artist turned down: end screen), poster (show the Save poster button)
  function card(ui, s, fid, opts = {}) {
    const f = ui.pub.fighters[fid];
    if (!f) return null;
    const art = (s.art || {})[fid];
    const tag = opts.tag || (f.defender ? "DEFENDING CHAMP" : null);
    return h("article", { class: ["ib-card", opts.cls, f.defender && "defender", f.out && opts.showOut && "out"].filter(Boolean).join(" ") },
      tag ? h("span", { class: "ib-tag" + (opts.tag ? "" : " champ") }, tag) : null,
      opts.live && art ? entrance(opts.live + ":" + fid, art) : picture(art, opts.small ? 300 : 520),
      h("h3", {}, f.name),
      opts.hideBy ? null : h("p", { class: "ib-by" }, "Drawn by ", h("b", {}, artistOf(ui, f)),
        opts.prompt && f.prompt ? h("span", {}, ` for "${f.prompt}"`) : null,
        f.defender && f.defended ? h("span", {}, ` · defended the belt ${f.defended} time${f.defended === 1 ? "" : "s"}`) : null),
      f.move ? h("p", { class: "ib-move" }, h("small", {}, "Finishing move"), h("b", {}, f.move),
        opts.hideBy ? null : h("span", {}, f.move_by == null ? (f.defender ? "the move it won with" : "by the house") : "by " + ui.name(f.move_by))) : null,
      opts.alt && opts.alt[0] ? h("p", { class: "ib-alt" }, h("small", {}, "Turned down"), h("b", {}, opts.alt[0]),
        h("span", {}, opts.alt[1] == null ? "by the house" : "by " + ui.name(opts.alt[1]))) : null,
      f.weak ? h("p", { class: "ib-weak" }, h("small", {}, "Weakness"), h("b", {}, f.weak),
        h("span", {}, "grudge from " + ui.name(f.weak_by))) : null,
      opts.record ? h("p", { class: "ib-record" }, `${f.wins} win${f.wins === 1 ? "" : "s"} · ${f.votes} vote${f.votes === 1 ? "" : "s"}`) : null,
      opts.poster && art ? h("button", { type: "button", class: "btn ib-poster-btn",
        onclick: () => savePoster(f, art, artistOf(ui, f), opts.posterTitle) }, "Save poster") : null);
  }

  // ---- Fight posters: one fighter as a PNG to keep or share (drawing, name, move, record) -----------------------
  function savePoster(f, strokes, artist, title) {
    const W = 1080, H = 1350, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = "#16161d"; g.fillRect(0, 0, W, H);
    // red band at the top, like a fight-night bill
    g.fillStyle = "#e5484d"; g.fillRect(0, 0, W, 120);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 56px Rajdhani, 'Arial Narrow', sans-serif";
    g.fillText(title || "INK BRAWL", W / 2, 62);
    // the drawing on its paper
    const img = new Image();
    img.onload = () => {
      const pw = 960, ph = 720, px = 60, py = 170;
      g.fillStyle = "#f7f4ee"; g.fillRect(px, py, pw, ph);
      g.drawImage(img, px, py, pw, ph);
      g.fillStyle = "#fff"; g.font = "700 92px Rajdhani, 'Arial Narrow', sans-serif";
      fitText(g, f.name.toUpperCase(), W / 2, 975, W - 100, 92);
      g.fillStyle = "#9a9aa6"; g.font = "500 34px system-ui, sans-serif";
      fitText(g, "Drawn by " + artist + (f.prompt ? ` for "${f.prompt}"` : ""), W / 2, 1045, W - 100, 34);
      if (f.move) {
        g.fillStyle = "#9a9aa6"; g.font = "600 28px system-ui, sans-serif";
        g.fillText("FINISHING MOVE", W / 2, 1120);
        g.fillStyle = "#ffc53d"; g.font = "700 64px Rajdhani, 'Arial Narrow', sans-serif";
        fitText(g, f.move, W / 2, 1180, W - 100, 64);
      }
      g.fillStyle = "#e9e9ee"; g.font = "600 34px system-ui, sans-serif";
      g.fillText(`${f.wins} win${f.wins === 1 ? "" : "s"} · ${f.votes} vote${f.votes === 1 ? "" : "s"}`, W / 2, 1270);
      const a = document.createElement("a");
      a.download = "Ink Brawl - " + f.name.replace(/[\\/:*?"<>|]+/g, "") + ".png";
      a.href = c.toDataURL("image/png");
      a.click();
    };
    img.src = AcePad.picture(strokes, 960);
  }
  // Text shrunk until it fits `max` pixels wide.
  function fitText(g, text, x, y, max, size) {
    const font = g.font;
    while (g.measureText(text).width > max && size > 18) {
      size -= 4;
      g.font = font.replace(/\d+px/, size + "px");
    }
    g.fillText(text, x, y);
  }

  // ---- The Hall of Champions (lobby): the newest few with their drawings, the rest by name ---------------------
  function hallView(hall) {
    if (!hall || !hall.length) {
      return h("section", { class: "ib-hall empty" }, h("span", { class: "ace-eyebrow" }, "Hall of Champions"),
        h("p", { class: "muted" }, "No champions yet. The first fighter to take the belt goes up here, and comes back to defend it."));
    }
    const top = hall.filter(c => c.art), rest = hall.filter(c => !c.art);
    return h("section", { class: "ib-hall" },
      h("span", { class: "ace-eyebrow" }, "Hall of Champions"),
      h("div", { class: "ib-hall-row" }, top.map((c, i) => h("article", { class: "ib-card" + (i === 0 ? " gold" : "") },
        i === 0 ? h("span", { class: "ib-tag champ" }, "REIGNING") : null,
        picture(c.art, 300),
        h("h3", {}, c.name),
        h("p", { class: "ib-by" }, "Drawn by ", h("b", {}, c.artist || "someone"), c.when ? h("span", {}, " · " + c.when) : null),
        c.move ? h("p", { class: "ib-move" }, h("small", {}, "Finishing move"), h("b", {}, c.move)) : null,
        c.defended ? h("p", { class: "ib-record" }, `Defended the belt ${c.defended} time${c.defended === 1 ? "" : "s"}`) : null))),
      rest.length ? h("p", { class: "ib-hall-rest muted" }, "Earlier champions: " +
        rest.map(c => `${c.name} (${c.artist || "someone"}${c.when ? ", " + c.when : ""})`).join(" · ")) : null);
  }

  // Text boxes for moves and weaknesses that keep what you're typing across redraws (one per fighter).
  const boxes = new Map();
  function box(key, opts) {
    let b = boxes.get(key);
    if (!b) {
      const input = h("input", { maxlength: opts.max, placeholder: opts.placeholder, autocomplete: "off" });
      const btn = h("button", { type: "submit", class: "btn primary" }, "Send");
      const form = h("form", { class: "kit-field" }, input, btn);
      b = { form, input, btn };
      form.addEventListener("submit", e => {
        e.preventDefault();
        const v = input.value.trim();
        if (v) b.send(v);
      });
      boxes.set(key, b);
    }
    b.send = opts.send;
    b.btn.textContent = opts.done ? "Change" : "Send";
    return b.form;
  }

  // The bracket: one column per round, each duel with the winner in bold.
  function bracket(ui) {
    const F = ui.pub.fighters, rounds = ui.pub.bracket || [];
    if (!rounds.length) return null;
    const label = r => (rounds[r].length === 1 && rounds[r][0].b != null ? "Final" : `Round ${r + 1}`);
    const nm = fid => (F[fid] ? F[fid].name : "?");
    const match = d => h("div", { class: "ib-match" + (d.win ? " done" : "") },
      d.b == null ? [h("b", {}, nm(d.a)), h("small", {}, "bye")] : [
        h("span", { class: d.win === d.a ? "w" : d.win ? "l" : "" }, nm(d.a), d.votes ? h("small", {}, String(d.votes[0])) : null),
        h("span", { class: d.win === d.b ? "w" : d.win ? "l" : "" }, nm(d.b), d.votes ? h("small", {}, String(d.votes[1])) : null)]);
    return h("section", { class: "ib-bracket", "aria-label": "Bracket" },
      rounds.map((rnd, r) => h("div", { class: "ib-col" }, h("span", { class: "ace-eyebrow" }, label(r)), rnd.map(match))),
      ui.pub.champion ? h("div", { class: "ib-col" }, h("span", { class: "ace-eyebrow" }, "Champion"),
        h("div", { class: "ib-match done" }, h("b", { class: "w" }, nm(ui.pub.champion)))) : null);
  }

  // ---- Announcer: which line fits what just happened ---------------------------------------------------------
  let lastMoment = "", hurried = "", heardLobby = false, touched = false;
  addEventListener("pointerdown", () => { touched = true; }, { once: true });

  function announce(s, ui) {
    const p = ui.pub;
    if (!s.started) {
      if (touched && !heardLobby) { heardLobby = true; InkVoice.say("lobby"); }
      return;
    }
    const d = p.duel;
    const moment = s.over ? "over" : `${s.phase}:${p.sheet}:${d ? d.r + "." + d.i : ""}:${(p.bracket || []).length}`;
    if (moment !== lastMoment) {
      lastMoment = moment;
      hurried = "";
      const say = InkVoice.say;
      if (s.over) InkVoice.queue([pick(p.hall_entry === "defended" ? "defended" : p.hall_entry === "new" ? "hall_new" : "champion"), pick("end")].filter(Boolean));
      else if (s.phase === "draw") say(p.sheet > 1 ? "draw_again" : "draw_start");
      else if (s.phase === "name") say("name_start");
      else if (s.phase === "pick") say((ui.me.pick_for || []).length ? "pick_start" : "pick_wait");
      else if (s.phase === "vote") {
        const left = (p.bracket[d.r] || []).filter(x => x.b != null).length;
        const weak = [d.a, d.b].some(f => p.fighters[f] && p.fighters[f].weak);
        const champDuel = [d.a, d.b].some(f => p.fighters[f] && p.fighters[f].defender);
        if (d.final && champDuel) say("title_final");
        else if (d.final) say("final");
        else if (champDuel) say("defender");
        else if (d.number === 1) say("bracket");
        else if (weak) say("duel_grudge");
        else if (left === 2 && (p.bracket[d.r] || []).length === 2) say("semi");
        else say("duel");
      } else if (s.phase === "result" && p.result) {
        const r = p.result, [a, b] = r.votes, hi = Math.max(a, b), lo = Math.min(a, b);
        if (r.grudge) say("grudge_paid");
        else if (r.shrugged) say("shrugged");
        else if (r.how === "coin") say("tie_coin");
        else if (r.how === "cheers") say("tie_cheers");
        else if (lo === 0 && hi >= 2) say("landslide");
        else if (hi - lo === 1) say("close");
        else say("win");
      } else if (s.phase === "grudge") say((ui.me.weak_for || []).length ? "grudge_start" : "grudge_wait");
    }
    // "Ten seconds!" once per phase.
    const left = s.remaining;
    const at = s.phase === "vote" || s.phase === "pick" ? 5.5 : 10.5;
    if (left != null && left <= at && left > at - 3 && hurried !== moment && ["draw", "name", "pick", "vote"].includes(s.phase) && ui.myTurn) {
      hurried = moment;
      InkVoice.say(s.phase + "_hurry");
    }
  }
  const pick = g => { const ids = InkVoice.group(g); return ids[Math.floor(Math.random() * ids.length)]; };

  // The spoken how-to-play, with captions (works without recordings too: the captions alone walk through it).
  let caption = null;
  function howTo() {
    if (!caption) caption = h("p", { class: "ib-caption", "aria-live": "polite" });
    const btn = h("button", { type: "button", class: "btn", onclick: () => {
      InkVoice.queue(InkVoice.group("howto"), text => { caption.textContent = text; caption.hidden = !text; });
    } }, "Hear how to play");
    return h("div", { class: "ib-howto" }, btn, caption);
  }

  // ---- Auto-send a moment before the drawing clock runs out -----------------------------------------------------
  let lastState = null, lastAt = 0;
  setInterval(() => {
    const s = lastState;
    if (!s || !s.started || s.over || s.phase !== "draw" || s.mySeat == null || s.remaining == null) return;
    const left = s.remaining - (Date.now() - lastAt) / 1000;
    if (left < 1.6 && pad.strokes.length && pad.changedAt > pad.sentAt) sendDrawing(true);
  }, 250);

  // ================================================================================================================
  AceKit.start({
    game: "inkbrawl",
    render(s, ui) {
      lastState = s;
      lastAt = Date.now();
      const p = ui.pub;
      try { announce(s, ui); } catch { /* the voice is extra; never let it stop the game drawing */ }

      if (!s.started) {
        return h("div", { class: "kit-board ib-board" },
          h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above. Everyone draws on their own phone or PC."),
          howTo(),
          hallView(s.hall));
      }

      // ---- Game over ----
      if (s.over) {
        const order = Object.keys(p.fighters).sort((a, b) => p.fighters[b].wins - p.fighters[a].wins || p.fighters[b].votes - p.fighters[a].votes);
        const alts = s.alts || {};
        const champ = p.champion && p.fighters[p.champion];
        const hallNote = p.hall_entry === "new" ? "Into the Hall of Champions! It comes back to defend the belt next game."
          : p.hall_entry === "defended" ? `The defending champion holds the belt (${(champ.defended || 0) + 1} defence${champ.defended ? "s" : ""}).`
          : champ && champ.house ? "A house scribble took the belt. It doesn't go in the Hall." : null;
        return h("div", { class: "kit-board ib-board" },
          champ ? h("div", { class: "ib-champ" }, h("span", { class: "ace-eyebrow" }, "Champion of the night"),
            card(ui, s, p.champion, { cls: "gold", record: true, prompt: true, alt: alts[p.champion], poster: true, posterTitle: "CHAMPION" }),
            hallNote ? h("p", { class: "ib-note gold" }, hallNote) : null) : null,
          ui.scores(),
          bracket(ui),
          h("h2", { class: "ib-h" }, "Every fighter"),
          h("div", { class: "ib-gallery" }, order.filter(f => f !== p.champion).map(f =>
            card(ui, s, f, { small: true, record: true, prompt: true, alt: alts[f], poster: true }))));
      }

      const head = (eyebrow, title) => h("header", { class: "ib-head" },
        h("span", { class: "ace-eyebrow" }, eyebrow), h("h2", {}, title), ui.clock());

      // ---- 1. Draw ----
      if (s.phase === "draw") {
        const sheet = `Fighter ${p.sheet} of ${p.per}`;
        if (ui.watching) return h("div", { class: "kit-board ib-board" }, head(sheet, "The fighters are being drawn..."), ui.waiting(), ui.scores());
        const sent = s.myAnswer === true;
        const el = padView(`inkbrawl:${p.game}:${p.sheet}:${ui.seat}`,
          data => ui.send("fighter", data));
        pad.sendBtn.textContent = sent ? "Send changes" : "Send to the ring";
        pad.sentNote.hidden = !sent;
        pad.sentNote.textContent = "Sent! You can keep drawing and send again until the clock runs out.";
        return h("div", { class: "kit-board ib-board" },
          head(sheet, "Draw " + (ui.me.prompt || "a fighter")), el, ui.waiting());
      }

      // ---- 2. Name the finishing move / 4. grudges (same shape: fighters you write for) ----
      if (s.phase === "name" || s.phase === "grudge") {
        const naming = s.phase === "name";
        const mine = (naming ? ui.me.name_for : ui.me.weak_for) || [];
        const drafts = s.drafts || {};
        const title = naming ? "Write each fighter's finishing move" : "Write a weakness for the fighter that beat yours";
        if (!mine.length) {
          return h("div", { class: "kit-board ib-board" },
            head(naming ? "Finishing moves" : "Grudges", naming ? "Moves are being written..." : "The knocked-out are writing grudges..."),
            ui.waiting(), bracket(ui), ui.scores());
        }
        return h("div", { class: "kit-board ib-board" }, head(naming ? "Finishing moves" : "Grudges", title),
          h("div", { class: "ib-writes" }, mine.map(fid => h("div", { class: "ib-write" },
            card(ui, s, fid, { small: true, hideBy: naming, prompt: false }),
            box(s.phase + fid, {
              max: naming ? 40 : 48, done: !!drafts[fid],
              placeholder: naming ? "e.g. The Spin Cycle Slam" : "e.g. Terrified of ducks",
              send: v => ui.send(naming ? "move" : "weakness", { fid, value: v }),
            }),
            drafts[fid] ? h("p", { class: "ib-sent" }, "Sent: " + drafts[fid]) : null))),
          ui.waiting());
      }

      // ---- 2b. Pick your fighter's move (Move pick on) ----
      if (s.phase === "pick") {
        const mine = ui.me.pick_for || [];
        if (!mine.length) {
          return h("div", { class: "kit-board ib-board" },
            head("Move pick", "The artists are picking their fighters' moves..."), ui.waiting(), ui.scores());
        }
        const chosen = ui.me.chosen || {};
        return h("div", { class: "kit-board ib-board" },
          head("Move pick", mine.length > 1 ? "Pick the finishing move each of your fighters fights with" : "Pick the finishing move your fighter fights with"),
          h("p", { class: "muted ib-sub" }, "Two people wrote one each. Only the one you pick scores (you'll find out who wrote what at the end)."),
          h("div", { class: "ib-writes" }, mine.map(fid => h("div", { class: "ib-write" },
            card(ui, s, fid, { small: true, hideBy: true }),
            h("div", { class: "ib-picks" }, (ui.me.picks[fid] || []).map((text, i) =>
              h("button", { type: "button", class: "btn big ib-pickbtn" + (chosen[fid] === i ? " primary" : ""),
                onclick: () => ui.send("pick", { fid, i }) }, text)))))),
          ui.waiting());
      }

      // ---- 3. Vote / result ----
      if ((s.phase === "vote" || s.phase === "result") && p.duel) {
        const d = p.duel, r = p.result;
        const sittingOut = s.myAnswer === "-";
        const sideCard = side => {
          const fid = d[side];
          const won = r && r.win === fid, lost = r && r.lose === fid;
          const chose = s.myAnswer === side || s.myCheer === side;
          return h("div", { class: ["ib-side", won && "won", lost && "lost", chose && "chose"].filter(Boolean).join(" ") },
            card(ui, s, fid, { tag: won ? "WINNER" : lost ? "K.O." : null, live: `${p.game}:${d.r}.${d.i}` }),
            lost ? h("div", { class: "ib-ko", "aria-hidden": "true" }, "K.O.") : null,
            s.phase === "vote" && !ui.watching && !sittingOut
              ? h("button", { type: "button", class: "btn big " + (s.myAnswer === side ? "primary" : ""), onclick: () => ui.send("vote", { side }) },
                s.myAnswer === side ? "Your vote" : "Vote " + p.fighters[fid].name) : null,
            s.phase === "vote" && ui.watching
              ? h("button", { type: "button", class: "btn " + (s.myCheer === side ? "primary" : ""), onclick: () => ui.send("cheer", { side }) },
                s.myCheer === side ? "Cheering!" : "Cheer") : null,
            r ? h("p", { class: "ib-votes" }, h("b", {}, String(r.votes[side === "a" ? 0 : 1])),
              " vote" + (r.votes[side === "a" ? 0 : 1] === 1 ? "" : "s"),
              r.voters[side].length ? h("small", {}, AceKit.list(r.voters[side].map(ui.name))) : null) : null);
        };
        const mineGains = r && r.gains.find(g => g[0] === ui.seat);
        const grudgeMatch = [d.a, d.b].some(f => p.fighters[f] && p.fighters[f].weak);
        const champDuel = [d.a, d.b].some(f => p.fighters[f] && p.fighters[f].defender);
        const winner = r && p.fighters[r.win];
        return h("div", { class: "kit-board ib-board" },
          h("header", { class: "ib-head ib-duelhead" },
            h("span", { class: "ace-eyebrow" }, (d.final ? "The grand final" : `Duel ${d.number}`) +
              (champDuel ? " · Title fight" : grudgeMatch ? " · Grudge match" : "")),
            h("h2", {}, d.topic), s.phase === "vote" ? ui.clock() : null),
          // The winner's finishing move, called out big (it's what the move writer wrote it for).
          winner && winner.move ? h("p", { class: "ib-finisher" }, h("small", {}, winner.name + " finishes it with"), h("b", {}, winner.move)) : null,
          h("div", { class: "ib-ring" }, sideCard("a"), h("div", { class: "ib-vs" }, "VS"), sideCard("b")),
          s.phase === "vote" && sittingOut ? h("p", { class: "ib-note" }, "One of these is yours. Sit back and look confident.") : null,
          s.phase === "vote" && ui.watching ? h("p", { class: "ib-note muted" }, `Watching. Cheers break a tied vote. ${s.cheers || 0} cheering.`) : null,
          r && r.how !== "votes" ? h("p", { class: "ib-note" }, r.how === "coin" ? "A perfect tie. The coin decided it." : `Tied on votes. The crowd's cheers (${r.cheers[0]} to ${r.cheers[1]}) decided it.`) : null,
          r && r.grudge ? h("p", { class: "ib-note gold" }, `Grudge settled: "${r.grudge}" came back to bite.`) : null,
          r && r.shrugged ? h("p", { class: "ib-note" }, `${winner ? winner.name : "The winner"} shrugged off "${r.shrugged}".`) : null,
          mineGains ? h("p", { class: "ib-note good" }, `+${mineGains[1]} to you: ` + mineGains[2].map(g => g[1]).join(", ")) : null,
          s.phase === "vote" ? ui.waiting() : null,
          bracket(ui),
          ui.scores());
      }

      return h("div", { class: "kit-board ib-board" }, bracket(ui), ui.scores());
    },
  });
})();
