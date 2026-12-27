// Ink Brawl, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/inkbrawl.py) runs the game: prompts, who writes for whom, the bracket, votes and
// points. This page draws whatever it's sent, on every update:
//
//   draw    the drawing pad (tools, name box, Send). The pad is made once and kept between redraws, so other
//           players' moves never wipe your drawing. Your strokes are also kept in sessionStorage, so a reload
//           brings them back, and a moment before the clock runs out whatever you have is sent by itself.
//   name    the fighter(s) you were handed, each with a box for its finishing move
//   vote    the duel: two fighter cards, the question, vote buttons (watchers get Cheer buttons)
//   result  the winner, the votes, who scored what
//   grudge  knocked-out artists write a weakness for the fighter that beat them; everyone else sees the bracket
//   over    the champion, every fighter in a gallery, the bracket and the scores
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
  const pad = { key: null, strokes: [], tool: "pen", colour: "#1b1b24", size: 12, sentAt: -1, changedAt: 0, el: null };

  // The pad's DOM is built once and handed back on every render (like ui.field), so drawing survives redraws.
  function padView(key, onSend) {
    if (!pad.el) buildPad();
    if (pad.key !== key) {                         // a new drawing (first sheet, or the second fighter)
      pad.key = key;
      pad.strokes = loadDraft(key);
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
    const tool = (id, label) => h("button", { type: "button", class: "btn ib-tool", "data-t": id,
      onclick: () => { pad.tool = id; paint(); } }, label);
    const act = (label, fn) => h("button", { type: "button", class: "btn ib-tool", onclick: fn }, label);
    tools.append(swatches, sizes, h("div", { class: "ib-row" },
      tool("pen", "Pen"), tool("eraser", "Eraser"), tool("fill", "Fill"),
      act("Undo", () => { pad.strokes.pop(); changed(); pad.draw.set(pad.strokes); }),
      act("Clear", () => { pad.strokes = []; changed(); pad.draw.set(pad.strokes); })));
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
    canvas.addEventListener("pointerdown", e => {
      if (pad.locked) return;
      e.preventDefault();
      const [x, y] = at(e);
      if (pad.tool === "fill") {
        const st = { c: pad.colour, fill: true, p: [x, y] };
        pad.strokes.push(st);
        pad.draw.add(st);
        changed();
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      live = { c: pad.tool === "eraser" ? "#ffffff" : pad.colour, w: pad.tool === "eraser" ? Math.max(pad.size, 24) : pad.size, p: [x, y] };
      pad.strokes.push(live);
      pad.draw.add(live);
    });
    canvas.addEventListener("pointermove", e => {
      if (!live) return;
      const [x, y] = at(e), p = live.p;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < MIN_STEP) return;
      const from = p.length;
      p.push(x, y);
      pad.draw.extend(live, from);
    });
    const lift = () => { if (live) { live = null; changed(); } };
    canvas.addEventListener("pointerup", lift);
    canvas.addEventListener("pointercancel", lift);
  }

  // Which tool / colour / size is on.
  function paint() {
    pad.el.querySelectorAll(".ib-sw").forEach(b => b.classList.toggle("on", b.dataset.c === pad.colour && pad.tool !== "eraser"));
    pad.el.querySelectorAll(".ib-sz").forEach(b => b.classList.toggle("on", +b.dataset.w === pad.size));
    pad.el.querySelectorAll(".ib-tool[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === pad.tool));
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

  // A fighter card: drawing, name, artist, finishing move, weakness.
  function card(ui, s, fid, opts = {}) {
    const f = ui.pub.fighters[fid];
    if (!f) return null;
    const art = (s.art || {})[fid];
    return h("article", { class: ["ib-card", opts.cls, f.out && opts.showOut && "out"].filter(Boolean).join(" ") },
      opts.tag ? h("span", { class: "ib-tag" }, opts.tag) : null,
      picture(art, opts.small ? 300 : 520),
      h("h3", {}, f.name),
      opts.hideBy ? null : h("p", { class: "ib-by" }, "Drawn by ", h("b", {}, f.house ? "the house" : ui.name(f.by)),
        opts.prompt ? h("span", {}, ` for "${f.prompt}"`) : null),
      f.move ? h("p", { class: "ib-move" }, h("small", {}, "Finishing move"), h("b", {}, f.move),
        opts.hideBy ? null : h("span", {}, f.move_by == null ? "by the house" : "by " + ui.name(f.move_by))) : null,
      f.weak ? h("p", { class: "ib-weak" }, h("small", {}, "Weakness"), h("b", {}, f.weak),
        h("span", {}, "grudge from " + ui.name(f.weak_by))) : null,
      opts.record ? h("p", { class: "ib-record" }, `${f.wins} win${f.wins === 1 ? "" : "s"} · ${f.votes} vote${f.votes === 1 ? "" : "s"}`) : null);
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
      if (s.over) InkVoice.queue([pick("champion"), pick("end")]);
      else if (s.phase === "draw") say(p.sheet > 1 ? "draw_again" : "draw_start");
      else if (s.phase === "name") say("name_start");
      else if (s.phase === "vote") {
        const left = (p.bracket[d.r] || []).filter(x => x.b != null).length;
        const weak = [d.a, d.b].some(f => p.fighters[f] && p.fighters[f].weak);
        if (d.final) say("final");
        else if (d.number === 1) say("bracket");
        else if (weak) say("duel_grudge");
        else if (left === 2 && (p.bracket[d.r] || []).length === 2) say("semi");
        else say("duel");
      } else if (s.phase === "result" && p.result) {
        const r = p.result, [a, b] = r.votes, hi = Math.max(a, b), lo = Math.min(a, b);
        if (r.grudge) say("grudge_paid");
        else if (r.how === "coin") say("tie_coin");
        else if (r.how === "cheers") say("tie_cheers");
        else if (lo === 0 && hi >= 2) say("landslide");
        else if (hi - lo === 1) say("close");
        else say("win");
      } else if (s.phase === "grudge") say((ui.me.weak_for || []).length ? "grudge_start" : "grudge_wait");
    }
    // "Ten seconds!" once per phase.
    const left = s.remaining;
    const at = s.phase === "vote" ? 5.5 : 10.5;
    if (left != null && left <= at && left > at - 3 && hurried !== moment && ["draw", "name", "vote"].includes(s.phase) && ui.myTurn) {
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
          howTo());
      }

      // ---- Game over ----
      if (s.over) {
        const order = Object.keys(p.fighters).sort((a, b) => p.fighters[b].wins - p.fighters[a].wins || p.fighters[b].votes - p.fighters[a].votes);
        return h("div", { class: "kit-board ib-board" },
          p.champion ? h("div", { class: "ib-champ" }, h("span", { class: "ace-eyebrow" }, "Champion of the night"),
            card(ui, s, p.champion, { cls: "gold", record: true, prompt: true })) : null,
          ui.scores(),
          bracket(ui),
          h("h2", { class: "ib-h" }, "Every fighter"),
          h("div", { class: "ib-gallery" }, order.filter(f => f !== p.champion).map(f => card(ui, s, f, { small: true, record: true, prompt: true }))));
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

      // ---- 3. Vote / result ----
      if ((s.phase === "vote" || s.phase === "result") && p.duel) {
        const d = p.duel, r = p.result;
        const sittingOut = s.myAnswer === "-";
        const sideCard = side => {
          const fid = d[side];
          const won = r && r.win === fid, lost = r && r.lose === fid;
          const chose = s.myAnswer === side || s.myCheer === side;
          return h("div", { class: ["ib-side", won && "won", lost && "lost", chose && "chose"].filter(Boolean).join(" ") },
            card(ui, s, fid, { tag: won ? "WINNER" : lost ? "K.O." : null }),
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
        return h("div", { class: "kit-board ib-board" },
          h("header", { class: "ib-head ib-duelhead" },
            h("span", { class: "ace-eyebrow" }, d.final ? "The grand final" : `Duel ${d.number}`),
            h("h2", {}, d.topic), s.phase === "vote" ? ui.clock() : null),
          h("div", { class: "ib-ring" }, sideCard("a"), h("div", { class: "ib-vs" }, "VS"), sideCard("b")),
          s.phase === "vote" && sittingOut ? h("p", { class: "ib-note" }, "One of these is yours. Sit back and look confident.") : null,
          s.phase === "vote" && ui.watching ? h("p", { class: "ib-note muted" }, `Watching. Cheers break a tied vote. ${s.cheers || 0} cheering.`) : null,
          r && r.how !== "votes" ? h("p", { class: "ib-note" }, r.how === "coin" ? "A perfect tie. The coin decided it." : `Tied on votes. The crowd's cheers (${r.cheers[0]} to ${r.cheers[1]}) decided it.`) : null,
          r && r.grudge ? h("p", { class: "ib-note gold" }, `Grudge settled: "${r.grudge}" came back to bite.`) : null,
          mineGains ? h("p", { class: "ib-note good" }, `+${mineGains[1]} to you: ` + mineGains[2].map(g => g[1]).join(", ")) : null,
          s.phase === "vote" ? ui.waiting() : null,
          bracket(ui),
          ui.scores());
      }

      return h("div", { class: "kit-board ib-board" }, bracket(ui), ui.scores());
    },
  });
})();
