// Ace Agents: the "Clues so far" list and the end-of-game recap, shared by both modes
// (online.js gets clues from the server, local.js keeps its own in localStorage).
//
// A clue looks like { team: "red", word: "ocean", num: "2", picks: [{ word, role, by? }] }.
// "by" (who picked it) only exists online; one-screen games have no names, so those lines are skipped.
window.AgentsRecap = (() => {
  "use strict";
  const TEAMS = { red: "Red", purple: "Purple" };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---- Clues so far: newest first, each with the cards it turned up (coloured by what they were) ----
  function history(box, clues, hide) {
    if (!box) return;
    box.hidden = hide || !clues.length;
    const key = JSON.stringify(clues);
    if (box.dataset.key === key) return;            // only rebuild when something changed
    box.dataset.key = key;
    const ol = box.querySelector("ol");
    ol.innerHTML = "";
    clues.slice().reverse().forEach(c => {
      const li = el("li", c.team);
      li.appendChild(el("b", "", `${c.word.toUpperCase()} ${c.num}`));
      c.picks.forEach(p => li.appendChild(el("span", "pick " + p.role, p.word)));
      if (!c.picks.length) li.appendChild(el("span", "muted small", "no picks yet"));
      ol.appendChild(li);
    });
  }

  // ---- Numbers for one team: clues, cards found, guesses that went wrong, best clue ----
  function teamStats(clues, team) {
    const mine = clues.filter(c => c.team === team);
    let found = 0, wrong = 0, best = null;
    for (const c of mine) {
      const good = c.picks.filter(p => p.role === team).length;
      found += good;
      wrong += c.picks.length - good;
      if (good && (!best || good > best.good)) best = { clue: c, good };
    }
    return { clues: mine.length, found, wrong, best, per: mine.length ? found / mine.length : 0 };
  }

  // ---- People (online only): who found the most of their own team's cards, who hit the bomb ----
  function people(clues) {
    const right = {};
    let bomb = null;
    for (const c of clues) for (const p of c.picks) {
      if (!p.by) continue;
      if (p.role === c.team) right[p.by] = (right[p.by] || 0) + 1;
      if (p.role === "bomb") bomb = { by: p.by, team: c.team, word: p.word };
    }
    const top = Object.entries(right).sort((a, b) => b[1] - a[1])[0];
    return { sharp: top ? { name: top[0], n: top[1] } : null, bomb };
  }

  // ---- The recap card under the board when a game ends ----
  //   opts = { clues, winner, reason, series?: {red, purple}, actions?: [buttons to show at the bottom] }
  function render(box, opts) {
    if (!box) return;
    const key = JSON.stringify([opts.clues, opts.winner, opts.reason, opts.series]);
    if (box.dataset.key === key && !opts.actions) return;
    box.dataset.key = key;
    box.innerHTML = "";
    box.className = "recap box " + (opts.winner || "");
    const head = el("div", "recap-head");
    head.append(el("h2", "", `${TEAMS[opts.winner]} wins`), el("p", "muted small", opts.reason || ""));
    if (opts.series && (opts.series.red || opts.series.purple))
      head.appendChild(el("p", "recap-series", `Tonight: Red ${opts.series.red} · Purple ${opts.series.purple}`));
    box.appendChild(head);

    const cols = el("div", "recap-teams");
    for (const t of Object.keys(TEAMS)) {
      const st = teamStats(opts.clues, t);
      const col = el("div", "recap-team " + t);
      col.appendChild(el("h3", "", TEAMS[t] + (t === opts.winner ? " 🏆" : "")));
      const dl = el("dl");
      const row = (k, v) => { dl.append(el("dt", "", k), el("dd", "", v)); };
      row("Clues given", String(st.clues));
      row("Cards found", String(st.found));
      row("Cards a clue", st.clues ? st.per.toFixed(1) : "–");
      row("Wrong picks", String(st.wrong));
      col.appendChild(dl);
      if (st.best) {
        const b = el("p", "recap-best");
        b.append("Best clue: ", el("b", "", `${st.best.clue.word.toUpperCase()} ${st.best.clue.num}`),
          ` found ${st.best.good} (${st.best.clue.picks.filter(p => p.role === t).map(p => p.word).join(", ")})`);
        col.appendChild(b);
      }
      cols.appendChild(col);
    }
    box.appendChild(cols);

    const who = people(opts.clues);
    if (who.sharp || who.bomb) {
      const ul = el("ul", "recap-people");
      if (who.sharp) ul.appendChild(el("li", "", `🔎 Sharpest agent: ${who.sharp.name}, ${who.sharp.n} right pick${who.sharp.n === 1 ? "" : "s"}`));
      if (who.bomb) ul.appendChild(el("li", "", `💥 ${who.bomb.by} picked the bomb (${who.bomb.word.toUpperCase()})`));
      box.appendChild(ul);
    }
    if (!opts.clues.length) box.appendChild(el("p", "muted small", "No clues were given this game."));
    if (opts.actions && opts.actions.length) {
      const row = el("div", "row recap-actions");
      opts.actions.forEach(b => row.appendChild(b));
      box.appendChild(row);
    }
  }

  return { history, render, teamStats };
})();
