// The Lounge's "Start a game for everyone" window (the coffee table and the card table open it).
//
// The list of games comes from the games site's own home page (index.html), the same way the Discord hub builds its
// shelves (discord/hub.js), so every new game shows up here by itself with its real title, blurb and player count.
// If that page can't be read, a short built-in list is used instead.
//
// What the window shows, top to bottom:
//   - "On now": games that are already running (on the site, in Minecraft or in Roblox) with Watch / Join buttons,
//     so a group doesn't start a second game of something their friends are already playing.
//   - Category tabs (All, Party, Game shows, Cards & boards, Together) and a search box.
//   - One row per game: title, blurb, player count, and a "fits" chip that compares the game's player range with
//     how many people are in the Lounge right now ("Good for 5", "Needs 4+", "Max 8").

// Only games the games server can host as a room are offered (a game started here opens for everyone in the room).
// Daily puzzles, the Tabletop (needs a DM), the casino floor page and the citizenship tests are left out on purpose.
const LAUNCHABLE = new Set([
  "sketch", "relay", "town", "case", "bomb", "whoami", "dub", "agents", "kaboom", "context", "senseless", "court",
  "wingit", "forgery", "blendin", "straightface", "inkbrawl", "deadair", "yearbook", "micdrop", "readroom", "napkin",
  "summit", "spin", "bigboard", "hunted", "trivia", "punchline", "longshot", "spotlight",
  "poker", "canasta", "snakes", "crown", "dice", "cryptic", "landlord",
  "board", "bingo",
]);

// Shown if the home page can't be fetched (offline test pages, a broken deploy). [id, title, blurb, players]
const FALLBACK = [
  ["sketch", "Sketch & Guess", "Draw it, everyone guesses", "2–16 players"], ["town", "Town of ACE", "Find the werewolves", "4–16 players"],
  ["kaboom", "Kaboom", "Pass the bomb with a word", "2–10 players"], ["whoami", "Who Am I?", "Guess the name on your head", "2–12 players"],
  ["relay", "Relay", "Drawing telephone", "3–12 players"], ["trivia", "Clan Trivia", "Questions about the clan", ""],
  ["bigboard", "Big Board", "Jeopardy-style quiz", ""], ["poker", "Poker Night", "Texas hold'em, play money", "2–8 players"],
  ["crown", "Crown Quest", "The trivia board game", ""], ["dice", "ACE Dice", "Five dice, one scorecard", ""],
  ["cryptic", "Cryptic", "Co-op cryptic crosswords", ""],
];

// Friendly names for the home page's category folders (shared/paths.js).
const CAT_NAMES = { party: "Party", gameshows: "Game shows", "cards-and-boards": "Cards & boards", together: "Together" };

let catalogue = null;          // a promise of [{ id, title, blurb, players, min, max, cat }], loaded once per page

/** Read the games off the site's home page (cached for the rest of the visit). */
export function loadCatalogue() {
  if (catalogue) return catalogue;
  catalogue = fetch("/index.html", { cache: "no-store" }).then(r => (r.ok ? r.text() : Promise.reject(new Error(r.status))))
    .then(html => {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const out = [], seen = new Set();
      doc.querySelectorAll("a.game").forEach(a => {
        const id = gameId(a.getAttribute("href") || "");
        if (!id || seen.has(id) || !LAUNCHABLE.has(id)) return;
        seen.add(id);
        // The tags row holds the player count first ("2–16 players", "4+ players"); the rest are genre words.
        const tags = [...a.querySelectorAll(".tags span")].map(s => s.textContent.trim());
        const players = tags.find(t => /players?/i.test(t)) || "";
        out.push({ id, title: a.querySelector("h3")?.textContent.trim() || id, blurb: a.querySelector("p")?.textContent.trim() || "",
          players, ...range(players), cat: window.AcePaths?.cat(id) || "", tags: tags.filter(t => t !== players) });
      });
      if (!out.length) throw new Error("no games on the home page");
      return out;
    })
    .catch(() => FALLBACK.map(([id, title, blurb, players]) => ({ id, title, blurb, players, ...range(players), cat: window.AcePaths?.cat(id) || "", tags: [] })));
  return catalogue;
}

/** "party/sketch/" or "/party/sketch/index.html" -> "sketch" (the same rule as shared/paths.js). */
function gameId(href) {
  if (window.AcePaths) return AcePaths.id("/" + href.replace(/^\//, ""));
  const p = href.split("/").filter(Boolean);
  return (p.length > 1 ? p[1] : p[0] || "").toLowerCase();
}

/** "2–16 players" -> {min: 2, max: 16}; "4+ players" -> {min: 4, max: 99}; anything else -> no limits. */
function range(text) {
  const m = /(\d+)\s*[–-]\s*(\d+)/.exec(text);
  if (m) return { min: +m[1], max: +m[2] };
  const plus = /(\d+)\s*\+/.exec(text);
  if (plus) return { min: +plus[1], max: 99 };
  return { min: 1, max: 99 };
}

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** How a game's player range fits the group here: { ok, text }. */
function fit(g, n) {
  if (n < g.min) return { ok: false, text: `Needs ${g.min}+` };
  if (n > g.max) return { ok: false, text: `Max ${g.max}` };
  return { ok: true, text: `Good for ${n}` };
}

/**
 * Open the picker. opts: { title, cats (only these categories, e.g. ["cards-and-boards"]), note }.
 * Starting a game uses kit.launch (everyone in the room gets asked to join), Watch/Join use kit.watch / kit.sit.
 */
export async function openPicker(kit, opts = {}) {
  const engine = kit.engine;
  const panel = kit.panel({ title: opts.title || "Start a game for everyone", wide: true, html: `<p class="muted">Loading the games…</p>` });
  const all = (await loadCatalogue()).filter(g => !engine.isHidden?.(g.id) && (!opts.cats || opts.cats.includes(g.cat)));
  if (!panel.el.isConnected) return;                          // closed while the list was loading

  const here = 1 + kit.people().length;                       // you + everyone else in this room
  const cats = [...new Set(all.map(g => g.cat).filter(c => CAT_NAMES[c]))];
  let tab = "", query = "";

  // Games that are on right now, newest first as the server lists them.
  const live = all.flatMap(g => (engine.liveTables ? engine.liveTables(g.id) : []).map(t => ({ g, t })));

  panel.el.innerHTML =
    `<p class="muted" style="margin:0 0 10px">${esc(opts.note || "Everyone in the Lounge gets asked to join.")} ` +
    `<b>${here} ${here === 1 ? "person" : "people"}</b> here now.</p>` +
    (live.length ? `<h3 style="margin:6px 0 6px;font-size:17px">On now</h3><div data-live>` + live.map(({ g, t }) =>
      `<div style="display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.08)">` +
      `<span style="flex:1;min-width:0"><b>${esc(g.title)}</b><br><small class="muted">${esc(t.seats.join(", "))}` +
      `${t.status ? " · " + esc(t.status) : ""}${t.watchers ? ` · ${t.watchers} watching` : ""}</small></span>` +
      `<button type="button" class="btn ghost" data-watch="${esc(t.room)}" data-game="${esc(g.id)}">Watch</button>` +
      `<button type="button" class="btn primary" data-sit="${esc(t.room)}" data-game="${esc(g.id)}">${t.inGame ? "Join" : "Take a seat"}</button></div>`).join("") + `</div>` : "") +
    `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:12px 0 6px">` +
    (cats.length > 1 ? [["", "All"], ...cats.map(c => [c, CAT_NAMES[c]])].map(([c, n]) =>
      `<button type="button" class="btn ${c === "" ? "primary" : "ghost"}" data-tab="${esc(c)}" style="padding:5px 12px">${esc(n)}</button>`).join("") : "") +
    `<input type="search" data-q placeholder="Search games" aria-label="Search games" style="flex:1;min-width:140px;margin-left:auto;padding:7px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.15);background:rgba(0,0,0,.25);color:inherit"></div>` +
    `<div data-list></div>`;

  const list = panel.el.querySelector("[data-list]");
  const draw = () => {
    const q = query.trim().toLowerCase();
    const rows = all.filter(g => (!tab || g.cat === tab) &&
      (!q || (g.title + " " + g.blurb + " " + g.tags.join(" ")).toLowerCase().includes(q)));
    // Games that fit the group come first; inside each half the home page's own order is kept.
    rows.sort((a, b) => fit(b, here).ok - fit(a, here).ok);
    list.innerHTML = rows.length ? rows.map(g => {
      const f = fit(g, here);
      return `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.08);${f.ok ? "" : "opacity:.6"}">` +
        `<span style="flex:1;min-width:0"><b>${esc(g.title)}</b> <small class="muted">${esc(CAT_NAMES[g.cat] || "")}</small><br>` +
        `<small class="muted">${esc(g.blurb)}</small></span>` +
        `<span style="text-align:right;white-space:nowrap;font-size:13px"><span class="muted">${esc(g.players)}</span><br>` +
        `<b style="color:${f.ok ? "#9fd39a" : "#e9b77a"}">${esc(f.text)}</b></span>` +
        `<button type="button" class="btn primary" data-game="${esc(g.id)}" data-title="${esc(g.title)}">Start</button></div>`;
    }).join("") : `<p class="muted">No games match that.</p>`;
  };
  draw();

  panel.el.querySelector("[data-q]").addEventListener("input", e => { query = e.target.value; draw(); });
  panel.el.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.tab !== undefined) {
      tab = b.dataset.tab;
      panel.el.querySelectorAll("[data-tab]").forEach(x => { x.className = "btn " + (x === b ? "primary" : "ghost"); });
      draw();
      return;
    }
    if (b.dataset.watch) { panel.close(); kit.watch(b.dataset.game, b.dataset.watch); return; }
    if (b.dataset.sit) { panel.close(); engine.sit(b.dataset.game, b.dataset.sit); return; }
    if (b.dataset.title) { panel.close(); kit.launch(b.dataset.game, b.dataset.title); }
  });
}
