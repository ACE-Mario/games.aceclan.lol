// Yearbook, the page. Made with the ACE Game Kit (shared/kit.js, GAMEKIT.md).
// The server (server/games/yearbook.py) picks the prompts, runs the clock, counts votes and settles bets; this page
// only draws the state it sends. render() runs on every update and returns what to show.
//
// Four screens:
//   write    (only with "Your own prompts" on) everyone writes 1 or 2 prompts before the first round.
//   vote     the prompt, then three picks: who fits, who the room will pick, how many chips. Sent together.
//            The leader also gets "Swap prompt" here (a few a game).
//   reveal   the votes drop in one at a time (a drum roll), then the top pick, your result and every bet.
//   over     the yearbook: a page per player with the titles the room gave them, their biggest fan, the awards,
//            and Save / Copy / Share as an image.
(() => {
  "use strict";
  const { h, list } = AceKit;

  // What I've tapped this round but not sent yet. The page is rebuilt on every server update (someone else
  // locking in, the clock), so the picks live out here, not in the DOM. A new round starts them fresh.
  let pick = { round: 0, vote: null, bet: null, stake: 1 };


  // ---- Host voice --------------------------------------------------------------------------------------------
  // The host's lines are written in voice/lines.json ([{id, text, context}]) and recorded in the Voice Booth
  // (games.aceclan.lol/voicebooth). shared/voicelines.js (AceVoice) plays voice/<id>.ogg, and says nothing when
  // a line hasn't been recorded yet, so with no recordings the game is simply silent. The spoken How to play is
  // voice/howto.json: room.js adds the Listen button to the How to play box by itself.
  // Lines with the same name and a number on the end (prompt_1, prompt_2 ...) are variants: one is picked from
  // the round number, so everyone in the room hears the same one. The sound button mutes it too.
  const Voice = (() => {
    let groups = null;                              // {"prompt": ["prompt_1", ...], "reveal_tie": [...], ...}
    let line = Promise.resolve();                   // lines are said one after another, never on top of each other
    const load = () => (window.AceVoice ? AceVoice.lines("yearbook") : Promise.resolve([])).then(lines => {
      groups = {};
      for (const l of lines) {
        const g = l.id.replace(/_\d+$/, "");
        (groups[g] = groups[g] || []).push(l.id);
      }
    });
    // say("prompt", 3): one variant of a group (or an exact id). seed picks the variant.
    function say(name, seed = 0) {
      line = line.then(async () => {
        if (!window.AceVoice || (window.AceFX && AceFX.muted)) return;
        if (!groups) await load();
        const ids = groups[name];
        const id = ids && ids.length ? ids[Math.abs(seed) % ids.length] : name;
        await AceVoice.play("yearbook", id, { interrupt: false });
      }).catch(() => {});                           // a missing or blocked line never stops the game
    }
    return { say };
  })();

  // Which lines to say when the game moves on. Called on every render; only acts when the round, phase or prompt
  // changes (a leader's Swap keeps the round and phase but changes the prompt), and never on the first render
  // (a reload mid-game shouldn't replay the last line).
  let heard = null, hurryTimer = null, revealTimer = null;
  function host(s, ui) {
    const key = s.over ? "over" : s.started ? `${s.round}:${s.phase}:${ui.pub.prompt || ""}` : "lobby";
    if (heard === null) { heard = key; return; }
    if (key === heard) return;
    const was = heard;
    heard = key;
    clearTimeout(hurryTimer);
    clearTimeout(revealTimer);
    if (!s.started) return;
    const r = ui.pub.reveal;
    if (s.over) {
      Voice.say("end", s.round);
      for (const a of ui.pub.awards || []) Voice.say("award_" + a.title.toLowerCase().replace(/\s+/g, "_"));
      Voice.say("outro");
      return;
    }
    if (s.phase === "write") {
      if (was === "lobby") Voice.say("start", Date.now());
      Voice.say("write", Date.now());
      return;
    }
    if (s.phase === "vote") {
      const sameRound = was.startsWith(`${s.round}:vote:`);          // same round, new prompt = the leader swapped
      if (sameRound) Voice.say("swap", s.round);
      else if (s.round === 1 && was === "lobby") { Voice.say("start", Date.now()); Voice.say("first_prompt"); }
      else if (s.round === 1 && was.startsWith("1:write")) Voice.say(ui.pub.written ? "written" : "first_prompt", Date.now());
      else if (ui.pub.last_call) Voice.say("lastcall", s.round);
      else if (ui.pub.own) Voice.say("own_prompt", s.round);
      else Voice.say("prompt", s.round * 7);
      // "Ten seconds!" only for a player who hasn't locked in yet.
      if (!ui.watching && s.remaining > 12) {
        const now = heard;
        hurryTimer = setTimeout(() => {
          if (heard === now && !lastState.myAnswer) Voice.say("hurry", s.round);
        }, (s.remaining - 10) * 1000);
      }
      return;
    }
    if (s.phase === "reveal" && r) {
      const cast = r.votes.reduce((a, b) => a + b, 0);
      if (!r.missing.length && cast > 1) Voice.say("allin", s.round);
      if (cast > 1) Voice.say("drumroll", s.round);
      // The result lines wait for the drum roll (the votes dropping in one by one), so the host doesn't give
      // the answer away before the screen does.
      const now = heard;
      revealTimer = setTimeout(() => { if (heard === now) revealLines(s, r, cast); }, dropTime(r) * 1000);
    }
  }

  // The host's lines once every vote is on screen: the result, then something about the bets.
  function revealLines(s, r, cast) {
    const best = r.top.length ? r.votes[r.top[0]] : 0;
    const second = Math.max(0, ...r.votes.filter((v, i) => !r.top.includes(i)));
    if (!cast) Voice.say("reveal_novotes");
    else if (r.split) Voice.say("reveal_split", s.round);
    else if (r.top.length > 1) Voice.say("reveal_tie", s.round);
    else if (best === cast && cast > 2) Voice.say("reveal_landslide", s.round);
    else if (best - second === 1) Voice.say("reveal_close", s.round);
    else Voice.say("reveal_normal", s.round);
    // r.voters[i] lists who voted for i: did anyone vote for themselves?
    if (r.voters.some((vs, i) => vs.includes(i))) Voice.say("reveal_self");
    if (r.split) return;                                   // no bets won or lost, nothing to say about them
    const hits = r.bets.filter(b => b.hit).length;
    if (r.bets.length > 1) {
      if (!hits) Voice.say("bets_nobody", s.round);
      else if (hits === r.bets.length) Voice.say("bets_everyone", s.round);
      else if (r.bets.some(b => b.alone)) Voice.say("bets_alone", s.round);
    }
  }
  let lastState = {};

  const chips = n => `${n} chip${n === 1 ? "" : "s"}`;
  const signed = n => (n > 0 ? "+" + n : String(n));

  AceKit.start({
    game: "yearbook",
    render(s, ui) {
      const { pub } = ui;
      lastState = s;
      host(s, ui);
      if (!s.started) {
        return h("p", { class: "muted" }, "Take a seat. The leader starts the game from the bar above.");
      }
      if (s.over) return yearbook(s, ui);
      if (s.phase === "write") return writeScreen(s, ui);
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
      pub.own ? h("span", { class: "ace-chip yb-own", title: "One of the prompts the players wrote. Nobody sees who wrote which." }, "✎ Written by someone in this room") : null,
      extra || null);
  }

  // A grid of everyone at the table. onPick(i) runs on a tap; `on` is the seat that's picked now.
  // The picked look is changed right here (not by a redraw), because nothing is sent to the server yet.
  function people(s, ui, on, onPick) {
    const grid = h("div", { class: "yb-people" });
    s.seats.forEach((_, i) => {
      const b = h("button", { type: "button", class: "yb-person" + (i === on ? " on" : ""), "aria-pressed": String(i === on), onclick: () => {
        for (const x of grid.children) { x.classList.remove("on"); x.setAttribute("aria-pressed", "false"); }
        b.classList.add("on");
        b.setAttribute("aria-pressed", "true");
        onPick(i);
      } },
      window.AceFX ? AceFX.avatar(ui.name(i), i) : null,
      h("span", {}, ui.name(i), i === ui.seat ? h("small", {}, " (you)") : null));
      grid.appendChild(b);
    });
    return grid;
  }

  // ---- Write your own prompts --------------------------------------------------------------------------------
  // Only when the leader turned on "Your own prompts". One or two boxes; the boxes are made once and kept here
  // (not rebuilt), so what you're typing survives other players' moves redrawing the page. kit.js puts the cursor
  // back in the box you were typing in.
  const writeBoxes = [];
  function writeBox(i) {
    if (!writeBoxes[i]) {
      writeBoxes[i] = h("input", { type: "text", class: "yb-write-box", maxlength: "90", autocomplete: "off",
        placeholder: ["eat cereal with a fork", "get famous for the wrong reason"][i] || "", "aria-label": `Prompt ${i + 1}` });
    }
    return writeBoxes[i];
  }

  function writeScreen(s, ui) {
    const each = ui.pub.write_each || 1;
    const head = h("header", { class: "yb-prompt" },
      h("span", { class: "ace-eyebrow" }, "Before the first prompt"),
      h("p", { class: "yb-lead" }, "Write your own"),
      h("h2", {}, each > 1 ? "Two prompts for tonight's yearbook" : "A prompt for tonight's yearbook"),
      h("p", { class: "muted yb-write-note" }, "They're mixed in with the pack, and nobody ever sees who wrote which. Keep it friendly: tease habits and silly what-ifs, not looks or anything that would sting."),
      ui.clock());
    if (ui.watching) {
      return h("div", { class: "kit-board yb-board" }, head, h("p", { class: "muted" }, "The players are writing prompts."), ui.waiting(), ui.scores());
    }
    const sent = Array.isArray(s.myAnswer) ? s.myAnswer : null;
    const boxes = [];
    for (let i = 0; i < each; i++) {
      const box = writeBox(i);
      if (sent && !box.value && sent[i] && document.activeElement !== box) box.value = sent[i];   // after a reload
      boxes.push(h("label", { class: "yb-write" }, h("span", {}, "Who's most likely to..."), box));
    }
    const send = () => ui.send("write", { prompts: writeBoxes.slice(0, each).map(b => b.value) });
    const form = h("form", { class: "yb-write-form", onsubmit: e => { e.preventDefault(); send(); } },
      ...boxes,
      h("div", { class: "yb-write-btns" },
        h("button", { type: "submit", class: "btn primary big" }, sent ? "Update my prompts" : "Put them in"),
        h("button", { type: "button", class: "btn", onclick: () => ui.send("write", { prompts: [] }) }, "I've got nothing")));
    return h("div", { class: "kit-board yb-board" }, head, form,
      sent ? h("p", { class: "yb-sent" }, sent.length ? `In: ${sent.length} prompt${sent.length === 1 ? "" : "s"}. You can change them until the clock runs out.` : "Fair enough. The pack's got you covered.") : null,
      ui.waiting(), ui.scores());
  }

  // The leader's "Swap prompt": throws a flat (or awkward) prompt away and draws a fresh one. Everyone's picks
  // start again, so it asks once with a second tap instead of a pop-up.
  // The first tap is remembered out here for a few seconds (the page is redrawn whenever someone locks in).
  let swapArmed = 0;
  function swapButton(s, ui) {
    const left = ui.pub.swaps_left || 0;
    if (!s.isHost || ui.watching || left <= 0) return null;
    const armed = Date.now() < swapArmed;
    const b = h("button", { type: "button", class: "btn yb-swap" + (armed ? " armed" : ""), title: "Draw a different prompt. Everyone picks again." },
      armed ? "Tap again to swap: everyone picks again" : `↻ Swap prompt (${left} left)`);
    b.onclick = () => {
      if (Date.now() >= swapArmed) {
        swapArmed = Date.now() + 4000;
        b.textContent = "Tap again to swap: everyone picks again";
        b.classList.add("armed");
        setTimeout(() => { if (b.isConnected && Date.now() >= swapArmed) { b.textContent = `↻ Swap prompt (${left} left)`; b.classList.remove("armed"); } }, 4100);
        return;
      }
      swapArmed = 0;
      ui.send("swap", {});
    };
    return b;
  }

  // ---- Vote and bet ------------------------------------------------------------------------------------------
  function voteScreen(s, ui) {
    const head = promptCard(s, ui, h("div", { class: "yb-prompt-foot" }, ui.clock(), swapButton(s, ui)));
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
      const b = h("button", { type: "button", class: "yb-stake" + (pick.stake === n ? " on" : ""), "aria-pressed": String(pick.stake === n), onclick: () => {
        pick.stake = n;
        for (const x of stakeRow.children) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }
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
  // The votes drop in one at a time (r.beat seconds apart, set by the server), like reading slips out of a box,
  // then the result, your result and the bets appear. The order is mixed from the round number (so every screen
  // drops them in the same order), with a vote for the top pick always last: the one that clinches it.
  // The page is redrawn on every server update, so the drop works from how far into the reveal we are (the
  // clock) rather than from when this screen was drawn: a redraw carries on where it was instead of starting over.
  function calm() { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }

  function dropOrder(r, round) {
    const slips = [];
    r.voters.forEach((vs, target) => vs.forEach(voter => slips.push({ voter, target })));
    let seed = round * 9301 + 49297;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = slips.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [slips[i], slips[j]] = [slips[j], slips[i]]; }
    const last = slips.findIndex(x => r.top.includes(x.target));
    if (last >= 0) slips.push(slips.splice(last, 1)[0]);
    return slips;
  }

  // Seconds from the start of the reveal until every vote is on screen (0 with reduced motion or one vote).
  function dropTime(r) {
    const cast = r.votes.reduce((a, b) => a + b, 0);
    if (calm() || cast < 2) return 0;
    return cast * (r.beat || .45) + .3;
  }

  function revealScreen(s, ui, r) {
    if (!r) return h("div", { class: "kit-board yb-board" }, promptCard(s, ui), ui.scores());
    const cast = r.votes.reduce((a, b) => a + b, 0);
    const most = Math.max(1, ...r.votes);
    const beat = r.beat || .45;
    const total = dropTime(r);
    const into = s.clock && s.remaining != null ? Math.max(0, s.clock - s.remaining) : total;   // seconds into the reveal
    const slips = dropOrder(r, s.round);

    // Everyone at the table in seat order, votes or not: sorting by votes (or leaving out people with none) would
    // give the result away before the drum roll is over. Once it's over, the rows settle into most votes first.
    const order = s.seats.map((_, i) => i);
    const rows = new Map();
    const bars = h("ol", { class: "yb-bars" }, order.map(i => {
      const fill = h("i", { style: { width: "0%" } });
      const voters = h("span", { class: "voters" });
      const count = h("b", {}, "0");
      const li = h("li", { class: (i === ui.seat ? "you" : "") },
        h("span", { class: "who" }, ui.name(i)), h("span", { class: "bar" }, fill, voters), count);
      rows.set(i, { li, fill, voters, count, n: 0 });
      return li;
    }));

    // Land one slip: its voter's avatar on the bar, the bar a notch longer.
    const land = (slip, fresh) => {
      const row = rows.get(slip.target);
      if (!row) return;
      row.n += 1;
      row.count.textContent = row.n;
      row.fill.style.width = (row.n / most) * 100 + "%";
      const face = window.AceFX ? AceFX.avatar(ui.name(slip.voter), slip.voter, "sm") : h("span", {}, "•");
      if (fresh) face.classList.add("yb-drop");
      row.voters.appendChild(face);
      if (fresh) {                                   // a little bump on the bar that just got a vote
        row.li.classList.add("bump");
        setTimeout(() => row.li.classList.remove("bump"), 300);
      }
    };

    // The result (winner, your result, bets) waits behind the drum roll.
    // The scores go in here too: they already include this round's bets.
    const after = h("div", { class: "yb-after" }, result(s, ui, r, cast), mine(ui, r), betsList(ui, r),
      r.missing.length ? h("p", { class: "muted" }, `Ran out of time: ${list(r.missing.map(ui.name))}.`) : null,
      ui.scores());
    const showAll = () => {
      for (const i of r.top) rows.get(i) && rows.get(i).li.classList.add("top");
      // Most votes first, people with none at the bottom and dimmed (CSS order, so nothing is rebuilt).
      for (const [i, row] of rows) {
        row.li.style.order = String(-(r.votes[i] * 100) + i);
        row.li.classList.toggle("none", !r.votes[i]);
      }
      after.classList.add("shown");
    };

    // Land what has already landed; time the rest.
    slips.forEach((slip, k) => {
      const at = (k + 1) * beat;
      if (!total || at <= into) land(slip, false);
      else setTimeout(() => { if (bars.isConnected) land(slip, true); }, (at - into) * 1000);
    });
    if (!total || into >= total) showAll();
    else setTimeout(() => { if (after.isConnected) showAll(); }, (total - into) * 1000);

    return h("div", { class: "kit-board yb-board" },
      promptCard(s, ui, ui.clock()),
      cast ? bars : null,
      after);
  }

  // The big result line: who the room picked, a tie, a split room, or nobody voting.
  function result(s, ui, r, cast) {
    if (r.split) {
      return h("div", { class: "yb-winner split" },
        h("small", {}, "Split room"),
        h("b", {}, "Nobody agrees"),
        h("span", {}, `${cast} votes, ${cast} different people. Every bet is handed back.`));
    }
    if (!r.top.length) return h("div", { class: "yb-winner" }, h("b", {}, "Nobody voted"));
    return h("div", { class: "yb-winner" },
      h("small", {}, r.top.length > 1 ? "A tie! The room picked" : "The room picked"),
      h("b", {}, list(r.top.map(ui.name))),
      h("span", {}, `${r.votes[r.top[0]]} of ${cast} votes`));
  }

  // My own result in one line, so nobody has to find themselves in the bets list.
  function mine(ui, r) {
    if (ui.seat == null) return null;
    const b = r.bets.find(x => x.seat === ui.seat);
    if (!b) return h("p", { class: "yb-mine miss" }, "You didn't lock in this round.");
    if (r.split) return h("p", { class: "yb-mine back" }, h("b", {}, "±0"), ` Your ${chips(b.stake)} came back.`);
    return h("p", { class: "yb-mine " + (b.hit ? "hit" : "miss") },
      h("b", {}, signed(b.gain)),
      b.hit ? (b.alone ? " You called it, and nobody else did!" : ` You called it: ${ui.name(b.bet)}.`)
        : ` You bet on ${ui.name(b.bet)}.`);
  }

  // How everyone's bet went, best first.
  function betsList(ui, r) {
    const head = h("h3", { class: "yb-sub" }, r.split ? "The bets (handed back)" : r.double > 1 ? "The bets (doubled)" : "The bets");
    if (!r.bets.length) return h("div", {}, head, h("p", { class: "muted" }, "Nobody bet this round."));
    return h("div", {}, head, h("ul", { class: "yb-bets" }, [...r.bets].sort((a, b) => b.gain - a.gain).map(b =>
      h("li", { class: (r.split ? "back " : b.hit ? "hit " : "miss ") + (b.seat === ui.seat ? "you" : "") },
        h("span", {}, h("b", {}, ui.name(b.seat)), ` bet ${chips(b.stake)} on ${ui.name(b.bet)}`,
          b.alone ? h("em", {}, " · called it alone!") : null),
        h("b", { class: "gain" }, r.split ? "±0" : signed(b.gain))))));
  }

  // ---- The yearbook (end screen) -----------------------------------------------------------------------------
  // Everyone's page: the prompts the room gave them (most votes first), their biggest fan, and any awards.
  function pages(s, ui) {
    const { book = [], awards = [], fans = [] } = ui.pub;
    return s.seats.map((_, i) => ({
      seat: i,
      name: ui.name(i),
      titles: book.filter(b => b.top.includes(i)).sort((a, b) => b.votes[i] - a.votes[i])
        .map(b => ({ text: b.prompt, votes: b.votes[i], tie: b.top.length > 1, own: !!b.own })),
      awards: awards.filter(a => a.seats.includes(i)),
      fan: fans.find(f => f.seat === i) || null,          // {fans: [seats], n}: who voted for them most
      score: s.scores[i],
    })).sort((a, b) => b.score - a.score || a.seat - b.seat);
  }

  function yearbook(s, ui) {
    const all = pages(s, ui);
    const save = h("button", { type: "button", class: "btn", title: "One picture of the whole yearbook, to post in Discord",
      onclick: () => saveImage(all, ui, save) }, "Save as image");
    // Copy (paste straight into Discord) where the browser can put a picture on the clipboard, and Share (the
    // phone's share sheet) where it can share files.
    const copy = window.ClipboardItem && navigator.clipboard && navigator.clipboard.write
      ? h("button", { type: "button", class: "btn", title: "Copy the picture, then paste it into Discord", onclick: () => copyImage(all, ui, copy) }, "Copy image")
      : null;
    const share = navigator.canShare && navigator.canShare({ files: [new File([""], "Yearbook.png", { type: "image/png" })] })
      ? h("button", { type: "button", class: "btn", onclick: () => shareImage(all, ui, share) }, "Share")
      : null;
    return h("div", { class: "kit-board yb-board" },
      h("header", { class: "yb-cover" },
        h("span", { class: "ace-eyebrow" }, "Class of tonight"),
        h("h2", {}, "The Yearbook"),
        h("p", { class: "muted" }, s.result || ""),
        h("div", { class: "yb-cover-btns" }, save, copy, share)),
      h("div", { class: "yb-pages" }, all.map(p =>
        h("article", { class: "yb-page" + (p.seat === ui.seat ? " you" : "") },
          h("header", {}, window.AceFX ? AceFX.avatar(p.name, p.seat) : null,
            h("span", { class: "who" }, h("b", {}, p.name), h("small", {}, `${p.score} pts`))),
          p.awards.length ? h("div", { class: "yb-awards" }, p.awards.map(a =>
            h("span", { class: "ace-chip gold", title: a.why }, a.title))) : null,
          p.titles.length
            ? h("ul", { class: "yb-titles" }, p.titles.map(t =>
              h("li", {}, h("small", {}, "Most likely to"), " " + t.text,
                h("span", { class: "muted" }, ` · ${t.votes} vote${t.votes === 1 ? "" : "s"}${t.tie ? ", shared" : ""}${t.own ? " · ✎" : ""}`))))
            : h("p", { class: "muted yb-none" }, "A mystery. The room never picked them, which is suspicious in itself."),
          p.fan ? h("p", { class: "yb-fan" }, h("small", {}, "Biggest fan"), ` ${list(p.fan.fans.map(ui.name))}`,
            h("span", { class: "muted" }, ` · voted for them ${p.fan.n} times`)) : null))),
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

  // The picture itself, as a canvas: a title, then each page as a paper card, packed into two columns.
  function drawImage(all, ui) {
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
      // Awards in capitals can be wider than the card with three or four of them: wrapped like the titles.
      g.font = `700 18px ${display}`;
      const awards = p.awards.length ? wrap(g, p.awards.map(a => a.title).join(" · ").toUpperCase(), inner) : [];
      const fan = p.fan ? `Biggest fan: ${p.fan.fans.map(ui.name).join(" & ")} (${p.fan.n} votes)` : "";
      return { p, lines, awards, fan, h: 70 + awards.length * 26 + (awards.length ? 4 : 0) + lines.length * 26 + (fan ? 30 : 0) + 20 };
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
      if (x.awards.length) {
        g.fillStyle = "#9a6b12"; g.font = `700 18px ${display}`;
        x.awards.forEach((l, i) => g.fillText(l, px + 18, y + i * 26));
        y += x.awards.length * 26 + 4;
      }
      g.fillStyle = "#211c14"; g.font = `500 19px ${body}`;
      x.lines.forEach((t, i) => g.fillText(t.first ? t.l : "   " + t.l, px + 18, y + i * 26));
      y += x.lines.length * 26;
      if (x.fan) { g.fillStyle = "#6b6255"; g.font = `italic 500 17px ${body}`; g.fillText(x.fan, px + 18, y + 6); }
    });
    return c;
  }

  const toBlob = c => new Promise((ok, bad) => c.toBlob(b => (b ? ok(b) : bad(new Error("no image"))), "image/png"));

  // Each button shows how it went for a moment, then goes back to its label.
  function flash(btn, text) {
    const label = btn.dataset.label || (btn.dataset.label = btn.textContent);
    btn.textContent = text;
    setTimeout(() => { if (btn.isConnected) btn.textContent = label; }, 2200);
  }

  function saveImage(all, ui, btn) {
    btn.disabled = true;
    try {
      const a = document.createElement("a");
      a.href = drawImage(all, ui).toDataURL("image/png");
      a.download = "Yearbook.png";
      document.body.appendChild(a); a.click(); a.remove();
      flash(btn, "Saved ✓");
    } catch (e) {
      flash(btn, "Couldn't save");
    }
    btn.disabled = false;
  }

  async function copyImage(all, ui, btn) {
    btn.disabled = true;
    try {
      // Safari wants the ClipboardItem made straight away with a promise of the picture, not after an await.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": toBlob(drawImage(all, ui)) })]);
      flash(btn, "Copied ✓ paste it in Discord");
    } catch (e) {
      flash(btn, "Couldn't copy");
    }
    btn.disabled = false;
  }

  async function shareImage(all, ui, btn) {
    btn.disabled = true;
    try {
      const file = new File([await toBlob(drawImage(all, ui))], "Yearbook.png", { type: "image/png" });
      await navigator.share({ files: [file], title: "The Yearbook" });
    } catch (e) {
      if (e && e.name !== "AbortError") flash(btn, "Couldn't share");     // closing the share sheet is fine
    }
    btn.disabled = false;
  }
})();
