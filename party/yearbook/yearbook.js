// Yearbook, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/yearbook.py) picks the prompts, runs the clock, counts votes and settles bets; this page
// only draws the state it sends. render() runs on every update and returns what to show.
//
// Three screens:
//   vote     the prompt, then three picks: who fits, who the room will pick, how many chips. Sent together.
//   reveal   every vote (who voted for whom), the top pick, and how each bet went.
//   over     the yearbook: a page per player with the titles the room gave them, the awards, Save as image.
(() => {
  "use strict";
  const { h, list } = AceKit;

  // What I've tapped this round but not sent yet. The page is rebuilt on every server update (someone else
  // locking in, the clock), so the picks live out here, not in the DOM. A new round starts them fresh.
  let pick = { round: 0, vote: null, bet: null, stake: 1 };


  // ---- Host voice --------------------------------------------------------------------------------------------
  // The host's lines are written in voice/lines.json ([{id, text, context}]) so they can be recorded, Dub Off
  // style. A line plays only if its recording voice/<id>.ogg exists; with no recordings the game is simply
  // silent. Lines with the same name and a number on the end (prompt_1, prompt_2 ...) are variants: one is
  // picked from the round number, so everyone in the room hears the same one. The sound button mutes it.
  const Voice = (() => {
    let groups = null;                              // {"prompt": ["prompt_1", ...], "howto": [...], ...}
    const have = new Map();                         // id -> Promise<bool>: does the recording exist?
    const queue = [];
    let playing = null;
    fetch("voice/lines.json", { cache: "no-cache" }).then(r => (r.ok ? r.json() : [])).catch(() => []).then(lines => {
      groups = {};
      for (const l of lines) {
        const g = l.id.replace(/_\d+$/, "");
        (groups[g] = groups[g] || []).push(l.id);
      }
    });
    const exists = id => {
      if (!have.has(id)) {
        have.set(id, fetch(`voice/${encodeURIComponent(id)}.ogg`, { method: "HEAD", cache: "force-cache" })
          .then(r => r.ok).catch(() => false));
      }
      return have.get(id);
    };
    function next() {
      if (playing || !queue.length) return;
      const id = queue.shift();
      exists(id).then(ok => {
        if (!ok || (window.AceFX && AceFX.muted)) { next(); return; }
        playing = new Audio(`voice/${encodeURIComponent(id)}.ogg`);
        const done = () => { playing = null; next(); };
        playing.onended = done;
        playing.onerror = done;
        playing.play().catch(done);                 // a browser that blocks autoplay just skips the line
      });
    }
    // say("prompt", 3): one variant of a group (or an exact id). seed picks the variant.
    function say(name, seed = 0) {
      const ids = groups && groups[name];
      const id = ids && ids.length ? ids[Math.abs(seed) % ids.length] : name;
      queue.push(id);
      next();
    }
    function stop() { queue.length = 0; if (playing) { playing.pause(); playing = null; } }
    return { say, stop, get ready() { return !!groups; }, group: name => (groups && groups[name]) || [] };
  })();

  // Which lines to say when the game moves on. Called on every render; only acts when the round or phase
  // changes, and never on the first render (a reload mid-game shouldn't replay the last line).
  let heard = null, hurryTimer = null;
  function host(s, ui) {
    const key = s.over ? "over" : s.started ? `${s.round}:${s.phase}` : "lobby";
    if (heard === null) { heard = key; return; }
    if (key === heard) return;
    const was = heard;
    heard = key;
    clearTimeout(hurryTimer);
    if (!s.started) return;
    const r = ui.pub.reveal;
    if (s.over) {
      Voice.say("end", s.round);
      for (const a of ui.pub.awards || []) Voice.say("award_" + a.title.toLowerCase().replace(/\s+/g, "_"));
      Voice.say("outro");
      return;
    }
    if (s.phase === "vote") {
      if (s.round === 1 && was === "lobby") { Voice.say("start", Date.now()); Voice.say("first_prompt"); }
      else if (ui.pub.last_call) Voice.say("lastcall", s.round);
      else Voice.say("prompt", s.round * 7);
      // "Ten seconds!" only for a player who hasn't locked in yet.
      if (!ui.watching && s.remaining > 12) {
        const round = s.round;
        hurryTimer = setTimeout(() => {
          if (heard === `${round}:vote` && !lastState.myAnswer) Voice.say("hurry", round);
        }, (s.remaining - 10) * 1000);
      }
      return;
    }
    if (s.phase === "reveal" && r) {
      const cast = r.votes.reduce((a, b) => a + b, 0);
      const best = r.top.length ? r.votes[r.top[0]] : 0;
      const second = Math.max(0, ...r.votes.filter((v, i) => !r.top.includes(i)));
      if (!r.missing.length && cast > 1) Voice.say("allin", s.round);
      if (!cast) Voice.say("reveal_novotes");
      else if (r.top.length > 1) Voice.say("reveal_tie", s.round);
      else if (best === cast && cast > 2) Voice.say("reveal_landslide", s.round);
      else if (best - second === 1) Voice.say("reveal_close", s.round);
      else Voice.say("reveal_normal", s.round);
      // ui.pub.reveal.voters[i] lists who voted for i: did anyone vote for themselves?
      if (r.voters.some((vs, i) => vs.includes(i))) Voice.say("reveal_self");
      const hits = r.bets.filter(b => b.hit).length;
      if (r.bets.length > 1) {
        if (!hits) Voice.say("bets_nobody", s.round);
        else if (hits === r.bets.length) Voice.say("bets_everyone", s.round);
        else if (r.bets.some(b => b.alone)) Voice.say("bets_alone", s.round);
      }
    }
  }
  let lastState = {};

  // "Hear how to play": every howto line in order (the button sits on the board before the game starts).
  function howToButton() {
    return h("button", { type: "button", class: "btn yb-howto", onclick: () => {
      Voice.stop();
      const ids = Voice.group("howto").sort((a, b) => +a.split("_").pop() - +b.split("_").pop());
      ids.forEach(id => Voice.say(id));
    } }, "🔊 Hear how to play");
  }

  const chips = n => `${n} chip${n === 1 ? "" : "s"}`;
  const signed = n => (n > 0 ? "+" + n : String(n));

  AceKit.start({
    game: "yearbook",
    render(s, ui) {
      const { pub } = ui;
      lastState = s;
      host(s, ui);
      if (!s.started) {
        return h("div", { class: "kit-board yb-board" },
          h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above."), howToButton());
      }
      if (s.over) return yearbook(s, ui);
      if (s.phase === "vote") return voteScreen(s, ui);
      return revealScreen(s, ui, pub.reveal);
    },
  });

  // The prompt card at the top of the vote and reveal screens.
  function promptCard(s, ui, extra) {
    const { pub } = ui;
    return h("header", { class: "yb-prompt" + (pub.last_call ? " last" : "") },
      h("span", { class: "ace-eyebrow" }, pub.last_call ? `Last call · bets count double` : `Prompt ${s.round} of ${pub.rounds}`),
      h("p", { class: "yb-lead" }, "Who's most likely to..."),
      h("h2", {}, pub.prompt + "?"),
      extra || null);
  }

  // A grid of everyone at the table. onPick(i) runs on a tap; `on` is the seat that's picked now.
  // The picked look is changed right here (not by a redraw), because nothing is sent to the server yet.
  function people(s, ui, on, onPick) {
    const grid = h("div", { class: "yb-people" });
    s.seats.forEach((_, i) => {
      const b = h("button", { type: "button", class: "yb-person" + (i === on ? " on" : ""), onclick: () => {
        for (const x of grid.children) x.classList.remove("on");
        b.classList.add("on");
        onPick(i);
      } },
      window.AceFX ? AceFX.avatar(ui.name(i), i) : null,
      h("span", {}, ui.name(i), i === ui.seat ? h("small", {}, " (you)") : null));
      grid.appendChild(b);
    });
    return grid;
  }

  // ---- Vote and bet ------------------------------------------------------------------------------------------
  function voteScreen(s, ui) {
    const head = promptCard(s, ui, ui.clock());
    if (ui.watching) {
      return h("div", { class: "kit-board yb-board" }, head,
        h("p", { class: "muted" }, "Watching. Everyone's picks show at the reveal."), ui.waiting(), ui.scores());
    }
    // A new round: start fresh, or pick up what I already sent (after a reload, say).
    if (pick.round !== s.round) {
      const sent = s.myAnswer || {};
      pick = { round: s.round, vote: sent.vote ?? null, bet: sent.bet ?? null, stake: sent.stake || 1 };
    }
    const sent = s.myAnswer;
    const double = ui.pub.last_call ? 2 : 1;

    const lock = h("button", { type: "button", class: "btn primary big yb-lock", onclick: () => {
      ui.send("pick", { vote: pick.vote, bet: pick.bet, stake: pick.stake });
    } });
    // The Lock in button says what's still missing, so nobody wonders why it won't press.
    const refresh = () => {
      const ready = pick.vote != null && pick.bet != null;
      lock.disabled = !ready;
      const same = sent && sent.vote === pick.vote && sent.bet === pick.bet && sent.stake === pick.stake;
      lock.textContent = !ready ? (pick.vote == null ? "Pick who fits first" : "Now pick who the room will choose")
        : same ? "Locked in ✓" : sent ? "Change my picks" : "Lock it in";
      lock.classList.toggle("done", !!same);
    };

    const stakeRow = h("div", { class: "yb-stakes" });
    [1, 2, 3].forEach(n => {
      const b = h("button", { type: "button", class: "yb-stake" + (pick.stake === n ? " on" : ""), onclick: () => {
        pick.stake = n;
        for (const x of stakeRow.children) x.classList.toggle("on", x === b);
        refresh();
      } },
      h("b", {}, chips(n)),
      h("small", {}, `+${100 * n * double} / ${-50 * n * double}`));
      stakeRow.appendChild(b);
    });

    const view = h("div", { class: "kit-board yb-board" }, head,
      h("section", { class: "yb-step" },
        h("h3", {}, h("span", { class: "yb-num" }, "1"), "Who fits best?", h("small", {}, "Your honest vote. Yourself is fine.")),
        people(s, ui, pick.vote, i => { pick.vote = i; refresh(); })),
      h("section", { class: "yb-step" },
        h("h3", {}, h("span", { class: "yb-num" }, "2"), "Who will the room pick most?", h("small", {}, "Your bet. Ties count.")),
        people(s, ui, pick.bet, i => { pick.bet = i; refresh(); })),
      h("section", { class: "yb-step" },
        h("h3", {}, h("span", { class: "yb-num" }, "3"), "How sure are you?", h("small", {}, "Win / lose if your bet is wrong.")),
        stakeRow),
      lock,
      sent ? h("p", { class: "yb-sent" }, `In: you voted ${ui.name(sent.vote)}, and bet ${chips(sent.stake)} on ${ui.name(sent.bet)}. You can change it until the clock runs out.`) : null,
      ui.waiting(),
      ui.scores());
    refresh();
    return view;
  }

  // ---- The reveal --------------------------------------------------------------------------------------------
  function revealScreen(s, ui, r) {
    if (!r) return h("div", { class: "kit-board yb-board" }, promptCard(s, ui), ui.scores());
    const most = Math.max(1, ...r.votes);
    const order = s.seats.map((_, i) => i).filter(i => r.votes[i] > 0).sort((a, b) => r.votes[b] - r.votes[a] || a - b);
    const winner = r.top.length
      ? h("div", { class: "yb-winner" },
        h("small", {}, r.top.length > 1 ? "A tie! The room picked" : "The room picked"),
        h("b", {}, list(r.top.map(ui.name))),
        h("span", {}, `${r.votes[r.top[0]]} of ${r.votes.reduce((a, b) => a + b, 0)} votes`))
      : h("div", { class: "yb-winner" }, h("b", {}, "Nobody voted"));

    // One bar per player who got a vote, with the voters' avatars on it (votes are public at the reveal).
    const bars = h("ol", { class: "yb-bars" }, order.map(i =>
      h("li", { class: (r.top.includes(i) ? "top " : "") + (i === ui.seat ? "you" : "") },
        h("span", { class: "who" }, ui.name(i)),
        h("span", { class: "bar" }, h("i", { style: { width: (r.votes[i] / most) * 100 + "%" } }),
          h("span", { class: "voters" }, r.voters[i].map(v => window.AceFX ? AceFX.avatar(ui.name(v), v, "sm") : null))),
        h("b", {}, r.votes[i]))));

    // How everyone's bet went, best first.
    const bets = h("ul", { class: "yb-bets" }, [...r.bets].sort((a, b) => b.gain - a.gain).map(b =>
      h("li", { class: (b.hit ? "hit " : "miss ") + (b.seat === ui.seat ? "you" : "") },
        h("span", {}, h("b", {}, ui.name(b.seat)), ` bet ${chips(b.stake)} on ${ui.name(b.bet)}`,
          b.alone ? h("em", {}, " · called it alone!") : null),
        h("b", { class: "gain" }, signed(b.gain)))));

    return h("div", { class: "kit-board yb-board" },
      promptCard(s, ui, ui.clock()),
      winner, bars,
      h("h3", { class: "yb-sub" }, r.double > 1 ? "The bets (doubled)" : "The bets"),
      r.bets.length ? bets : h("p", { class: "muted" }, "Nobody bet this round."),
      r.missing.length ? h("p", { class: "muted" }, `Ran out of time: ${list(r.missing.map(ui.name))}.`) : null,
      ui.scores());
  }

  // ---- The yearbook (end screen) -----------------------------------------------------------------------------
  // Everyone's page: the prompts the room gave them (most votes first), and any awards.
  function pages(s, ui) {
    const { book = [], awards = [] } = ui.pub;
    return s.seats.map((_, i) => ({
      seat: i,
      name: ui.name(i),
      titles: book.filter(b => b.top.includes(i)).sort((a, b) => b.votes[i] - a.votes[i])
        .map(b => ({ text: b.prompt, votes: b.votes[i], tie: b.top.length > 1 })),
      awards: awards.filter(a => a.seats.includes(i)),
      score: s.scores[i],
    })).sort((a, b) => b.score - a.score || a.seat - b.seat);
  }

  function yearbook(s, ui) {
    const all = pages(s, ui);
    const save = h("button", { type: "button", class: "btn", title: "One picture of the whole yearbook, to post in Discord",
      onclick: () => saveImage(all, save) }, "Save as image");
    return h("div", { class: "kit-board yb-board" },
      h("header", { class: "yb-cover" },
        h("span", { class: "ace-eyebrow" }, "Class of tonight"),
        h("h2", {}, "The Yearbook"),
        h("p", { class: "muted" }, s.result || ""),
        save),
      h("div", { class: "yb-pages" }, all.map(p =>
        h("article", { class: "yb-page" + (p.seat === ui.seat ? " you" : "") },
          h("header", {}, window.AceFX ? AceFX.avatar(p.name, p.seat) : null,
            h("span", { class: "who" }, h("b", {}, p.name), h("small", {}, `${p.score} pts`))),
          p.awards.length ? h("div", { class: "yb-awards" }, p.awards.map(a =>
            h("span", { class: "ace-chip gold", title: a.why }, a.title))) : null,
          p.titles.length
            ? h("ul", { class: "yb-titles" }, p.titles.map(t =>
              h("li", {}, h("small", {}, "Most likely to"), " " + t.text,
                h("span", { class: "muted" }, ` · ${t.votes} vote${t.votes === 1 ? "" : "s"}${t.tie ? ", shared" : ""}`))))
            : h("p", { class: "muted yb-none" }, "A mystery. The room never picked them, which is suspicious in itself.")))),
      awardsList(ui),
      ui.scores());
  }

  // The awards with their reasons, under the pages.
  function awardsList(ui) {
    const awards = ui.pub.awards || [];
    if (!awards.length) return null;
    return h("section", { class: "yb-awardlist" },
      h("h3", { class: "yb-sub" }, "Awards"),
      h("ul", {}, awards.map(a => h("li", {}, h("b", {}, a.title), ` ${list(a.seats.map(ui.name))}: ${a.why}`))));
  }

  // ---- Save as image -----------------------------------------------------------------------------------------
  // Draws the yearbook pages onto a canvas (two columns) and downloads it as a PNG.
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

  function saveImage(all, btn) {
    btn.disabled = true;
    try {
      const css = getComputedStyle(document.body);
      const display = (css.getPropertyValue("--display") || "").trim() || "sans-serif";
      const body = (css.getPropertyValue("--body") || "").trim() || "sans-serif";
      const W = 1000, pad = 36, gap = 20, colW = (W - pad * 2 - gap) / 2, inner = colW - 36;
      const c = document.createElement("canvas"), g = c.getContext("2d");
      c.width = W;
      // Lay each page out first (to know its height), then place them in two columns.
      const plan = all.map(p => {
        g.font = `500 19px ${body}`;
        const lines = p.titles.length ? p.titles.flatMap(t => wrap(g, "• Most likely to " + t.text, inner).map((l, k) => ({ l, first: k === 0 })))
          : wrap(g, "A mystery. The room never picked them.", inner).map(l => ({ l, first: true }));
        const awards = p.awards.map(a => a.title).join(" · ");
        return { p, lines, awards, h: 70 + (awards ? 30 : 0) + lines.length * 26 + 20 };
      });
      const cols = [150, 150];
      const spots = plan.map(x => {
        const k = cols[0] <= cols[1] ? 0 : 1;
        const at = { x: pad + k * (colW + gap), y: cols[k] };
        cols[k] += x.h + gap;
        return at;
      });
      c.height = Math.max(...cols) + 30;
      g.fillStyle = "#121217"; g.fillRect(0, 0, W, c.height);
      g.textBaseline = "top";
      g.fillStyle = "#ffffff"; g.font = `700 46px ${display}`;
      g.fillText("THE YEARBOOK", pad, 40);
      g.fillStyle = "#9a97a6"; g.font = `600 22px ${body}`;
      g.fillText("Class of tonight · who the room said was most likely to...", pad, 96);
      plan.forEach((x, k) => {
        const { x: px, y: py } = spots[k];
        g.fillStyle = "#f3ecdc"; g.beginPath(); g.roundRect(px, py, colW, x.h, 14); g.fill();
        g.fillStyle = (window.AceFX && AceFX.color) ? AceFX.color(x.p.seat) : "#8b7bff";
        g.beginPath(); g.arc(px + 36, py + 36, 18, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#17131f"; g.font = `700 26px ${display}`;
        g.fillText(x.p.name, px + 64, py + 18);
        g.fillStyle = "#5a5348"; g.font = `600 17px ${body}`;
        const pts = `${x.p.score} pts`;
        g.fillText(pts, px + colW - 18 - g.measureText(pts).width, py + 24);
        let y = py + 70;
        if (x.awards) { g.fillStyle = "#9a6b12"; g.font = `700 18px ${display}`; g.fillText(x.awards.toUpperCase(), px + 18, y); y += 30; }
        g.fillStyle = "#211c14"; g.font = `500 19px ${body}`;
        x.lines.forEach((t, i) => g.fillText(t.first ? t.l : "   " + t.l, px + 18, y + i * 26));
      });
      const a = document.createElement("a");
      a.href = c.toDataURL("image/png");
      a.download = "Yearbook.png";
      document.body.appendChild(a); a.click(); a.remove();
      btn.textContent = "Saved ✓";
    } catch (e) {
      btn.textContent = "Couldn't save";
    }
    btn.disabled = false;
  }
})();
