// The game finder over the shelves of game cards (home page and the Discord picker):
// - category tabs: "All", then one tab per shelf (Party, Game shows...). Picking one shows just that shelf.
// - a search box (name, blurb, tags) and a "How many of you?" filter read from each card's player tag.
// - "Played lately": the last games you opened from here, as small chips above the shelves.
// - "kind" chips (Drawing, Voice, Quiz, Bluffing...) built from the cards' tags, plus "New" for games added lately.
// - "Pick for us": a random game from what's showing, in a small spotlight with Play / Another.
// - server off: AceShelves.serverDown(box, true) marks the cards that need the games server and adds a
//   "Works now" chip (cards with data-offline work without it). The home page calls it; the Discord picker never
//   needs to, since it's served by the games server itself.
// The tab and player choices are remembered on this device. Cards keep their full blurb as a tooltip, since the
// cards show two lines. Press / to search, Esc to clear.
// Card attributes it reads: first .tags span = player count; data-added="YYYY-MM-DD" = "New" for NEW_DAYS days;
// data-offline = plays without the games server.
window.AceShelves = {
  // Short tab labels, so tabs, search and the player filter fit one row on a laptop.
  SHORT: { "shelf-daily": "Daily", "shelf-party": "Party", "shelf-show": "Game shows", "shelf-table": "Cards & boards", "shelf-make": "Together" },
  // "2–16 players" -> [2, 16]. Unknown -> null (always shown).
  players(text) {
    const t = String(text || "").trim();
    let m;
    if (/^solo$/i.test(t)) return [1, 1];
    if (/^(any number|3d)$/i.test(t)) return [1, 99];
    if (/^dm \+ party$/i.test(t)) return [2, 12];
    if ((m = t.match(/^(\d+)\s*[–-]\s*(\d+)/))) return [+m[1], +m[2]];
    if ((m = t.match(/^(\d+)\+/))) return [+m[1], 99];
    if ((m = t.match(/^(\d+)\s/))) return [+m[1], +m[1]];
    return null;
  },
  GROUPS: [
    { id: "any", label: "Any size", range: [1, 99] },
    { id: "1", label: "Just me", range: [1, 1] },
    { id: "2", label: "2 of us", range: [2, 2] },
    { id: "3", label: "3–4", range: [3, 4] },
    { id: "5", label: "5–8", range: [5, 8] },
    { id: "9", label: "9 or more", range: [9, 99] },
  ],
  // A game added this many days ago or less gets a "New" badge and shows under the "New" chip.
  NEW_DAYS: 14,
  // Kind chips. Each matches the card's tags (all of them, not just the shown first one), so new cards join a
  // chip by using one of these words as a tag. A chip only shows when 2+ games in the current view have it.
  KINDS: [
    { id: "drawing", label: "Drawing", re: /draw/i },
    { id: "voice", label: "Voice & mic", re: /^(mic|voice|talking)$/i },
    { id: "words", label: "Words & writing", re: /^(words|writing|word puzzle)$/i },
    { id: "quiz", label: "Quiz", re: /^(quiz|trivia|buzzers|typed answers)$/i },
    { id: "bluff", label: "Bluffing", re: /^(bluffing|imposter|social deduction)$/i },
    { id: "coop", label: "Co-op", re: /^(co-op|together)$/i },
    { id: "teams", label: "Teams", re: /^teams$/i },
    { id: "bots", label: "Bots fill seats", re: /^bots$/i },
    { id: "3d", label: "3D", re: /^3d$/i },
  ],
  // Is a card "new"? data-added is the day its game went on the site.
  isNew(a, now) {
    const t = Date.parse(a.dataset.added || "");
    return Number.isFinite(t) && (now || Date.now()) - t >= -864e5 && (now || Date.now()) - t <= this.NEW_DAYS * 864e5;
  },
  // Server on/off for a finder already built on this box (see the comment at the top).
  serverDown(box, down) {
    if (box && box.aceFinder) box.aceFinder.serverDown(!!down);
  },
  tabs(box) {
    if (!box || box.dataset.finder) return;
    box.dataset.finder = "1";
    const shelves = [...box.querySelectorAll(":scope > .shelf")];
    const cards = [...box.querySelectorAll("a.game")];
    const idOf = a => a.dataset.game || (window.AcePaths ? AcePaths.id("/" + (a.getAttribute("href") || "")) : a.getAttribute("href"));
    const info = new Map();
    cards.forEach(a => {
      const p = a.querySelector(".body p");
      if (p && !a.title) a.title = p.textContent.trim();
      const tags = [...a.querySelectorAll(".tags span")].map(s => s.textContent.trim());
      const kinds = new Set(this.KINDS.filter(k => tags.some(t => k.re.test(t))).map(k => k.id));
      if (this.isNew(a)) {
        kinds.add("new");
        // The badge sits on the art, top left (the Play hint is top right).
        const art = a.querySelector(".art");
        if (art && !art.querySelector(".new-badge")) art.insertAdjacentHTML("beforeend", '<span class="new-badge">New</span>');
      }
      if (a.hasAttribute("data-offline")) kinds.add("offline");
      info.set(a, {
        text: [a.querySelector("h3")?.textContent, a.title, ...tags].join(" ").toLowerCase(),
        range: this.players(tags[0]),
        kinds,
      });
    });
    if (!cards.length) return;
    const store = {
      get(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } },
      set(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked storage */ } },
    };
    const kindOf = s => [...s.classList].find(c => c.startsWith("shelf-")) || "";

    const finder = document.createElement("div");
    finder.className = "finder";
    const nav = document.createElement("nav");
    nav.className = "shelf-tabs";
    nav.setAttribute("aria-label", "Game categories");
    const make = (id, label, full) => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.shelf = id;
      b.innerHTML = "<span></span><small></small>";
      b.firstChild.textContent = label;
      if (full && full !== label) b.title = full;
      nav.appendChild(b);
    };
    make("all", "All", "All games");
    shelves.forEach(s => {
      const full = s.querySelector(".shelf-head h2")?.textContent.trim() || "Games";
      make(kindOf(s), this.SHORT[kindOf(s)] || full, full);
    });

    const tools = document.createElement("div");
    tools.className = "finder-tools";
    tools.innerHTML = `<label class="finder-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>
      <input type="search" placeholder="Find a game" aria-label="Find a game by name or kind" autocomplete="off" spellcheck="false" enterkeyhint="search">
      <kbd aria-hidden="true">/</kbd></label>
      <label class="finder-size"><span class="sr">How many of you?</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14c2.4 0 4 1.4 4.5 4"/></svg>
      <select aria-label="How many of you?">${this.GROUPS.map(g => `<option value="${g.id}">${g.label}</option>`).join("")}</select></label>
      <button type="button" class="finder-pick" title="Pick for us: a random game from what's showing" aria-label="Pick for us: a random game from what's showing"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.3"/><circle cx="15.5" cy="15.5" r="1.3"/><circle cx="12" cy="12" r="1.3"/></svg></button>`;
    const input = tools.querySelector("input");
    const size = tools.querySelector("select");
    const pickBtn = tools.querySelector(".finder-pick");
    finder.append(tools, nav);   // search first in the page order: on phones it scrolls away and the tabs stay stuck
    if (!shelves.length || shelves.length < 2) nav.hidden = true;

    const empty = document.createElement("div");
    empty.className = "finder-empty";
    empty.hidden = true;
    empty.innerHTML = `<b>No games match that.</b><span></span><button type="button" class="btn ghost">Show every game</button>`;

    // Kind chips: one at a time, tap again to clear. Not remembered (like the search box).
    const KINDS = [{ id: "offline", label: "Server off: what works now" }, { id: "new", label: "New" }, ...this.KINDS];
    const kindsRow = document.createElement("div");
    kindsRow.className = "kinds";
    kindsRow.setAttribute("role", "group");
    kindsRow.setAttribute("aria-label", "What kind of game");
    KINDS.forEach(k => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.kind = k.id;
      b.className = "kind-chip" + (k.id === "offline" ? " offline" : k.id === "new" ? " new" : "");
      b.innerHTML = "<span></span><small></small>";
      b.firstChild.textContent = k.label;
      if (k.id === "offline") b.title = "The game server is off: these games still work without it";
      kindsRow.appendChild(b);
    });
    let kind = "";
    let down = false;

    // "Pick for us": a random game from what's showing (tab, search, size and kind all count), never the same twice
    // in a row. Play clicks the real card, so the Discord picker's own click handler runs.
    const spot = document.createElement("div");
    spot.className = "pick-spot";
    spot.hidden = true;
    spot.setAttribute("role", "dialog");
    spot.setAttribute("aria-modal", "true");
    spot.setAttribute("aria-label", "A game for you");
    spot.innerHTML = `<div class="pick-card"><button type="button" class="pick-x" aria-label="Close">×</button>
      <div class="pick-art"></div><div class="pick-body"><span class="ace-eyebrow">How about…</span><h3></h3><p></p><div class="pick-meta"></div>
      <div class="pick-btns"><button type="button" class="btn primary pick-go">Play</button><button type="button" class="btn ghost pick-again">Another</button></div></div></div>`;
    let picked = null, pickedFrom = null;
    const pool = () => cards.filter(a => !a.hidden && !a.closest(".shelf").hidden);
    const roll = () => {
      const list = pool();
      if (!list.length) return;
      const choices = list.length > 1 ? list.filter(a => a !== picked) : list;
      picked = choices[Math.floor(Math.random() * choices.length)];
      const art = picked.querySelector(".art svg, .art img");
      spot.querySelector(".pick-card").setAttribute("style", picked.getAttribute("style") || "");
      spot.querySelector(".pick-art").replaceChildren(...(art ? [art.cloneNode(true)] : []));
      spot.querySelector("h3").textContent = picked.querySelector("h3")?.textContent || "";
      spot.querySelector("p").textContent = picked.title || picked.querySelector(".body p")?.textContent || "";
      const tags = [...picked.querySelectorAll(".tags span")].map(t => t.textContent.trim()).slice(0, 3);
      const meta = spot.querySelector(".pick-meta");
      meta.replaceChildren(...tags.map(t => Object.assign(document.createElement("span"), { textContent: t })));
      if (down && !info.get(picked).kinds.has("offline")) meta.appendChild(Object.assign(document.createElement("span"), { className: "needs", textContent: "Needs the server" }));
      spot.querySelector(".pick-again").hidden = list.length < 2;
      // A little shuffle so it feels like a roll, not a jump (skipped for people who turn motion off).
      spot.classList.remove("rolled");
      void spot.offsetWidth;
      spot.classList.add("rolled");
    };
    const closeSpot = () => {
      if (spot.hidden) return;
      spot.hidden = true;
      document.removeEventListener("keydown", spotKeys, true);
      if (pickedFrom && pickedFrom.focus) pickedFrom.focus();
    };
    const spotKeys = e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSpot(); }
      if (e.key === "Tab") {          // keep focus inside the little dialog
        const f = [...spot.querySelectorAll("button:not([hidden])")];
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    };
    pickBtn.addEventListener("click", () => {
      if (!pool().length) return;
      pickedFrom = document.activeElement;
      spot.hidden = false;
      roll();
      document.addEventListener("keydown", spotKeys, true);
      spot.querySelector(".pick-go").focus();
    });
    spot.querySelector(".pick-again").addEventListener("click", roll);
    spot.querySelector(".pick-x").addEventListener("click", closeSpot);
    spot.addEventListener("click", e => { if (e.target === spot) closeSpot(); });
    spot.querySelector(".pick-go").addEventListener("click", () => {
      const a = picked;
      closeSpot();
      if (a) a.click();
    });

    // Played lately: chips that click the real card, so the Discord picker's own click handler still runs.
    const recentKey = "ace-recent";
    const recent = document.createElement("section");
    recent.className = "recent";
    recent.setAttribute("aria-label", "Played lately");
    const drawRecent = () => {
      let ids = [];
      try { ids = JSON.parse(store.get(recentKey, "[]")); } catch { ids = []; }
      const list = (Array.isArray(ids) ? ids : []).map(id => cards.find(a => idOf(a) === id)).filter(Boolean).slice(0, 6);
      recent.innerHTML = list.length ? `<h2>Played lately</h2><div class="recent-list"></div>` : "";
      list.forEach(a => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "recent-chip";
        b.setAttribute("style", a.getAttribute("style") || "");
        b.innerHTML = `<span class="mini-art"></span><b></b>`;
        const art = a.querySelector(".art svg, .art img");
        if (art) b.firstChild.appendChild(art.cloneNode(true));
        b.lastChild.textContent = a.querySelector("h3")?.textContent || "";
        b.addEventListener("click", () => a.click());
        recent.querySelector(".recent-list").appendChild(b);
      });
      recent.dataset.has = list.length ? "1" : "";
    };
    box.addEventListener("click", e => {
      const a = e.target.closest("a.game");
      if (!a || !info.has(a)) return;
      let ids = [];
      try { ids = JSON.parse(store.get(recentKey, "[]")); } catch { ids = []; }
      const id = idOf(a);
      ids = [id, ...(Array.isArray(ids) ? ids : []).filter(x => x !== id)].slice(0, 8);
      store.set(recentKey, JSON.stringify(ids));
    });

    let tab = "all";
    const apply = () => {
      const q = input.value.trim().toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      const want = (this.GROUPS.find(g => g.id === size.value) || this.GROUPS[0]).range;
      if (kind === "offline" && !down) kind = "";
      const filtering = words.length > 0 || size.value !== "any" || !!kind;
      const shown = new Map(shelves.map(s => [s, 0]));
      const kindCount = new Map();         // how many cards each kind chip would show (ignoring the kind itself)
      cards.forEach(a => {
        const c = info.get(a);
        const okText = words.every(w => c.text.includes(w));
        const okSize = !c.range || (c.range[0] <= want[1] && c.range[1] >= want[0]);
        const s0 = a.closest(".shelf");
        if (okText && okSize && (words.length || tab === "all" || kindOf(s0) === tab)) c.kinds.forEach(k => kindCount.set(k, (kindCount.get(k) || 0) + 1));
        a.hidden = !(okText && okSize && (!kind || c.kinds.has(kind)));
        const s = a.closest(".shelf");
        if (!a.hidden && shown.has(s)) shown.set(s, shown.get(s) + 1);
      });
      // Typing searches every shelf, whatever tab is picked.
      const active = words.length ? "all" : tab;
      let total = 0;
      shelves.forEach(s => {
        const n = shown.get(s);
        s.hidden = !n || (active !== "all" && kindOf(s) !== active);
        s.dataset.shown = n;
        if (!s.hidden) total += n;
      });
      nav.querySelectorAll("button").forEach(b => {
        const id = b.dataset.shelf;
        const n = id === "all" ? [...shown.values()].reduce((x, y) => x + y, 0) : shown.get(shelves.find(s => kindOf(s) === id)) || 0;
        b.querySelector("small").textContent = n;
        b.setAttribute("aria-pressed", String(id === active));
        b.classList.toggle("none", !n);
      });
      kindsRow.querySelectorAll("button").forEach(b => {
        const n = kindCount.get(b.dataset.kind) || 0;
        const on = b.dataset.kind === kind;
        b.querySelector("small").textContent = n;
        b.setAttribute("aria-pressed", String(on));
        // "Works now" only while the server is off; the rest when 2+ games in view have it (or it's the picked one).
        b.hidden = !on && (b.dataset.kind === "offline" ? !down || !n : n < 2);
      });
      kindsRow.hidden = ![...kindsRow.children].some(b => !b.hidden);
      pickBtn.disabled = !total;
      box.classList.toggle("filtering", filtering);
      recent.hidden = filtering || active !== "all" || !recent.dataset.has;
      empty.hidden = total > 0;
      if (!total) empty.querySelector("span").textContent = words.length
        ? `Nothing called "${input.value.trim()}"${size.value !== "any" ? " for that many people" : ""}. Try a shorter word, like "draw", "quiz" or "cards".`
        : kind ? "Nothing of that kind here. Try another tab or tap the chip again to clear it."
        : "Nothing here fits that many people.";
    };
    const pick = (id, scroll) => {
      if (id !== "all" && !shelves.some(s => kindOf(s) === id)) id = "all";
      tab = id;
      if (input.value) input.value = "";
      store.set("ace-shelf", id);
      apply();
      if (scroll && finder.getBoundingClientRect().top < 0) finder.scrollIntoView({ block: "start" });
    };
    nav.addEventListener("click", e => {
      const b = e.target.closest("button[data-shelf]");
      if (b) pick(b.dataset.shelf, true);
    });
    input.addEventListener("input", apply);
    input.addEventListener("keydown", e => {
      if (e.key === "Escape") { input.value = ""; apply(); input.blur(); }
      if (e.key === "Enter") { const first = cards.find(a => !a.hidden && !a.closest(".shelf").hidden); if (first) first.focus(); }
    });
    size.addEventListener("change", () => { store.set("ace-size", size.value); apply(); });
    kindsRow.addEventListener("click", e => {
      const b = e.target.closest("button[data-kind]");
      if (!b) return;
      kind = kind === b.dataset.kind ? "" : b.dataset.kind;
      apply();
    });
    empty.querySelector("button").addEventListener("click", () => { input.value = ""; size.value = "any"; kind = ""; store.set("ace-size", "any"); tab = "all"; store.set("ace-shelf", "all"); apply(); });
    document.addEventListener("keydown", e => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
      e.preventDefault();
      input.focus();
    });

    // A link to a shelf that's on another tab ("Pick a party game" while Daily is picked) switches tab first, so it lands.
    const open = hash => {
      let t = null;
      try { t = hash.length > 1 && document.getElementById(decodeURIComponent(hash.slice(1))); } catch { /* bad hash */ }
      const s = t && t.closest(".shelf");
      if (!s || !shelves.includes(s)) return null;
      if (s.hidden || input.value || size.value !== "any" || kind) { size.value = "any"; kind = ""; pick(kindOf(s), false); }
      return t;
    };
    document.addEventListener("click", e => {
      const a = e.target.closest?.('a[href^="#"]');
      if (a) open(a.hash);
    });

    // Server on/off (the home page's health check calls AceShelves.serverDown).
    box.aceFinder = {
      serverDown(d) {
        if (down === d) return;
        down = d;
        box.classList.toggle("server-down", d);
        cards.forEach(a => {
          const needs = d && !info.get(a).kinds.has("offline");
          a.classList.toggle("needs-server", needs);
          const art = a.querySelector(".art");
          let tag = art && art.querySelector(".needs-badge");
          if (needs && art && !tag) art.insertAdjacentHTML("beforeend", '<span class="needs-badge">Needs the server</span>');
          if (!needs && tag) tag.remove();
        });
        apply();
      },
      // "Pick for us" from outside (the home page's hero button).
      pick() { pickBtn.click(); },
      // "Works now" from outside (the home page's server pill).
      showOffline() { if (!down) return; input.value = ""; kind = "offline"; tab = "all"; apply(); finder.scrollIntoView({ block: "start", behavior: "smooth" }); },
    };

    box.before(finder);
    box.prepend(kindsRow);
    box.prepend(recent);
    box.append(empty);
    document.body.appendChild(spot);
    drawRecent();
    size.value = this.GROUPS.some(g => g.id === store.get("ace-size", "any")) ? store.get("ace-size", "any") : "any";
    pick(store.get("ace-shelf", "all"), false);
    open(location.hash)?.scrollIntoView();   // opened as games.aceclan.lol/#h-party
  },
};
