// The game shows' Hall of Fame: top scores, most wins and recent winners for this show, kept on the games
// server (server/games/showbook.py). Every show page calls AceShowbook.update(s) from its render().
//
// - A "Hall of Fame" button joins the stage's top bar (next to Sound) whenever the show has records and no
//   game is running. It opens a card with the records.
// - Games with all-time feats (records.feats, Kaboom) get an "All-time feats" list on the card too.
// - When a show ends with a new personal best or a new all-time show record, a gold ribbon says so.
window.AceShowbook = (() => {
  "use strict";
  const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let btn = null, card = null, last = null, cheered = "", title = "", first = true;
  // Words a game can swap in (Kaboom says "game" and "Most words in a game", not "show" and "Top scores").
  let words = {};

  const fmt = (n, label) => {
    const v = typeof n === "number" ? n.toLocaleString("en-GB", { maximumFractionDigits: 1 }) : esc(n);
    return /£/.test(label || "") ? "£" + v : v;
  };
  const day = at => {
    const d = new Date(at * 1000), now = new Date();
    const days = Math.round((now - d) / 864e5);
    return days < 1 && now.getDate() === d.getDate() ? "today" : days <= 1 ? "yesterday"
      : days < 7 ? d.toLocaleDateString("en-GB", { weekday: "long" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  };

  function ensure() {
    if (btn && document.body.contains(btn)) return true;
    const tools = document.querySelector(".stage-tools");
    if (!tools) return false;
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "stage-btn sb-btn";
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 14.9V17h3v3H8v-3h3v-2.1A5 5 0 0 1 8.3 12H8a4 4 0 0 1-4-4V5h3V3Zm0 4H6v1a2 2 0 0 0 1 1.7V7Zm10 0v2.7A2 2 0 0 0 18 8V7h-1Z"/></svg><span class="sb-btn-label">Hall of Fame</span>';
    btn.hidden = true;
    btn.addEventListener("click", () => open(true));
    tools.appendChild(btn);
    card = document.createElement("div");
    card.className = "sb-shade";
    card.hidden = true;
    card.innerHTML = '<section class="sb-card" role="dialog" aria-modal="true" aria-label="Hall of Fame"></section>';
    card.addEventListener("click", e => { if (e.target === card || e.target.closest(".sb-close")) open(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !card.hidden) open(false); });
    document.body.appendChild(card);
    return true;
  }

  function open(on) {
    if (!card) return;
    if (on) draw();
    card.hidden = !on;
  }

  function draw() {
    const r = last;
    const box = card.querySelector(".sb-card");
    if (!r) { box.innerHTML = ""; return; }
    const label = r.label || "points";
    const top = (r.top || []).map((e, i) => `<li><b class="sb-rank">${i + 1}</b><span class="sb-name">${esc(e.name)}<small>${e.detail ? esc(e.detail) + " · " : ""}${day(e.at)}</small></span><span class="sb-score">${fmt(e.score, label)}</span></li>`).join("");
    const noun = words.noun || "show";
    const wins = (r.wins || []).map(w => `<li><span class="sb-name">${esc(w.name)}<small>${w.played} ${noun}${w.played === 1 ? "" : "s"} played</small></span><span class="sb-score">${w.wins} win${w.wins === 1 ? "" : "s"}</span></li>`).join("");
    const recent = (r.recent || []).map(w => `<li><span class="sb-name">${esc(w.names.join(" & "))}<small>${day(w.at)}</small></span><span class="sb-score">${fmt(w.score, label)}</span></li>`).join("");
    const jackpot = r.jackpot != null ? `<h3 class="sb-wide">The Jackpot</h3><p class="sb-jack">Now <b>${fmt(r.jackpot)}</b> points.${(r.jackpots || []).length ? " Won by " + r.jackpots.map(j => `${esc(j.name)} (${fmt(j.amount)}, ${day(j.at)})`).join(", ") + "." : " Nobody has won it yet."}</p>` : "";
    const laughs = (r.laughs || []).length ? `<h3 class="sb-wide">Hall of Laughs</h3><ol class="sb-laughs">${r.laughs.map(l => `<li><small>${esc(l.prompt)}</small><q>${esc(l.text)}</q><span>${esc(l.name)} · ${l.votes} of ${l.total} vote${l.total === 1 ? "" : "s"} · ${day(l.at)}</span></li>`).join("")}</ol>` : "";
    const tally = r.tally ? `<h3 class="sb-wide">The Hunters</h3><ol class="sb-list sb-tally">${Object.entries(r.tally).map(([k, v]) => `<li><span class="sb-name">The ${esc(k[0].toUpperCase() + k.slice(1))}<small>caught ${v.caught || 0} · beaten ${v.beaten || 0}</small></span><span class="sb-score">${Math.round(100 * (v.caught || 0) / Math.max(1, (v.caught || 0) + (v.beaten || 0)))}%</span></li>`).join("")}</ol>` : "";
    // All-time feats (Kaboom): one holder per feat, e.g. Longest word, Quickest throw.
    const feats = (r.feats || []).length ? `<h3 class="sb-wide">All-time feats</h3><ol class="sb-list sb-feats">${r.feats.map(f => `<li><span class="sb-name">${esc(f.title)}<small>${esc(f.name)}${f.detail ? " · " + esc(f.detail) : ""} · ${day(f.at)}</small></span><span class="sb-score">${esc(f.show || (fmt(f.score) + (f.unit ? " " + f.unit : "")))}</span></li>`).join("")}</ol>` : "";
    box.innerHTML = `
      <button class="sb-close" type="button" aria-label="Close">×</button>
      <p class="sb-kicker">${esc(title)}</p>
      <h2>Hall of Fame</h2>
      <p class="sb-sub">${r.shows} ${noun}${r.shows === 1 ? "" : "s"} played${words.sub != null ? (words.sub ? " · " + esc(words.sub) : "") : " · " + (r.low ? "lowest " + esc(label) + " wins" : "scores in " + esc(label))}</p>
      <div class="sb-cols">
        <div><h3>${esc(words.top || (r.low ? "Lowest scores" : "Top scores"))}</h3><ol class="sb-list">${top || "<li class='sb-none'>Nobody yet</li>"}</ol></div>
        <div><h3>Most wins</h3><ol class="sb-list">${wins || "<li class='sb-none'>Nobody yet</li>"}</ol>
             <h3>Last winners</h3><ol class="sb-list">${recent || "<li class='sb-none'>Nobody yet</li>"}</ol></div>
      </div>${feats}${tally}${jackpot}${laughs}`;
  }

  function ribbon(list, label) {
    const lines = list.map(x => {
      const rec = x.flags.includes("record");
      const sc = x.score != null ? `: <b>${fmt(x.score, label)}</b>` : "";
      return `<li class="${rec ? "rec" : ""}"><b>${esc(x.name)}</b> ${rec ? `set a new all-time ${words.noun || "show"} record` : "beat their personal best"}${sc}</li>`;
    }).join("");
    const el = document.createElement("div");
    el.className = "sb-ribbon";
    el.setAttribute("role", "status");
    el.innerHTML = `<span class="sb-ribbon-tag">${list.some(x => x.flags.includes("record")) ? "New show record" : "New personal best"}</span><ul>${lines}</ul>`;
    el.addEventListener("click", () => open(true));
    document.body.appendChild(el);
    setTimeout(() => el.classList.add("out"), 9000);
    setTimeout(() => el.remove(), 9800);
  }

  // words (optional): { noun: "game", top: "Most words in a game", sub: "" } for games that aren't shows.
  function update(s, showTitle, wordsFor) {
    if (!ensure()) return;
    if (wordsFor) words = wordsFor;
    title = showTitle || document.title.replace(/\s*[|·-].*$/, "");
    const inGame = s.started && !s.over;
    if (s.records !== undefined) last = s.records;
    btn.hidden = inGame || !last;
    if (inGame && card && !card.hidden) open(false);
    if (!card.hidden) draw();
    const key = s.over && s.newRecords && s.newRecords.length ? JSON.stringify(s.newRecords) + (s.result || "") : "";
    if (first) cheered = key;                 // opened (or reloaded) a show that had already ended: no ribbon
    else if (key && key !== cheered) {
      setTimeout(() => ribbon(s.newRecords, last && last.label), 2600);  // after the game's own banner
      cheered = key;
    }
    first = false;
  }

  return { update, open };
})();
