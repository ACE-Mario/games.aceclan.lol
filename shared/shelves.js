// The game finder over the shelves of game cards (home page and the Discord picker):
// - category tabs: "All", then one tab per shelf (Party, Game shows...). Picking one shows just that shelf.
// - a search box (name, blurb, tags) and a "How many of you?" filter read from each card's player tag.
// - "Played lately": the last games you opened from here, as small chips above the shelves.
// The tab and player choices are remembered on this device. Cards keep their full blurb as a tooltip, since the
// cards show two lines. Press / to search, Esc to clear.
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
      info.set(a, {
        text: [a.querySelector("h3")?.textContent, a.title, ...tags].join(" ").toLowerCase(),
        range: this.players(tags[0]),
      });
    });
    if (!cards.length) return;
    const store = {
      get(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } },
      set(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked storage */ } },
    };
    const kind = s => [...s.classList].find(c => c.startsWith("shelf-")) || "";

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
      make(kind(s), this.SHORT[kind(s)] || full, full);
    });

    const tools = document.createElement("div");
    tools.className = "finder-tools";
    tools.innerHTML = `<label class="finder-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>
      <input type="search" placeholder="Find a game" aria-label="Find a game by name or kind" autocomplete="off" spellcheck="false" enterkeyhint="search">
      <kbd aria-hidden="true">/</kbd></label>
      <label class="finder-size"><span class="sr">How many of you?</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14c2.4 0 4 1.4 4.5 4"/></svg>
      <select aria-label="How many of you?">${this.GROUPS.map(g => `<option value="${g.id}">${g.label}</option>`).join("")}</select></label>`;
    const input = tools.querySelector("input");
    const size = tools.querySelector("select");
    finder.append(tools, nav);   // search first in the page order: on phones it scrolls away and the tabs stay stuck
    if (!shelves.length || shelves.length < 2) nav.hidden = true;

    const empty = document.createElement("div");
    empty.className = "finder-empty";
    empty.hidden = true;
    empty.innerHTML = `<b>No games match that.</b><span></span><button type="button" class="btn ghost">Show every game</button>`;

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
      const filtering = words.length > 0 || size.value !== "any";
      const shown = new Map(shelves.map(s => [s, 0]));
      cards.forEach(a => {
        const c = info.get(a);
        const okText = words.every(w => c.text.includes(w));
        const okSize = !c.range || (c.range[0] <= want[1] && c.range[1] >= want[0]);
        a.hidden = !(okText && okSize);
        const s = a.closest(".shelf");
        if (!a.hidden && shown.has(s)) shown.set(s, shown.get(s) + 1);
      });
      // Typing searches every shelf, whatever tab is picked.
      const active = words.length ? "all" : tab;
      let total = 0;
      shelves.forEach(s => {
        const n = shown.get(s);
        s.hidden = !n || (active !== "all" && kind(s) !== active);
        s.dataset.shown = n;
        if (!s.hidden) total += n;
      });
      nav.querySelectorAll("button").forEach(b => {
        const id = b.dataset.shelf;
        const n = id === "all" ? [...shown.values()].reduce((x, y) => x + y, 0) : shown.get(shelves.find(s => kind(s) === id)) || 0;
        b.querySelector("small").textContent = n;
        b.setAttribute("aria-pressed", String(id === active));
        b.classList.toggle("none", !n);
      });
      box.classList.toggle("filtering", filtering);
      recent.hidden = filtering || active !== "all" || !recent.dataset.has;
      empty.hidden = total > 0;
      if (!total) empty.querySelector("span").textContent = words.length
        ? `Nothing called "${input.value.trim()}"${size.value !== "any" ? " for that many people" : ""}. Try a shorter word, like "draw", "quiz" or "cards".`
        : "Nothing here fits that many people.";
    };
    const pick = (id, scroll) => {
      if (id !== "all" && !shelves.some(s => kind(s) === id)) id = "all";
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
    empty.querySelector("button").addEventListener("click", () => { input.value = ""; size.value = "any"; store.set("ace-size", "any"); tab = "all"; store.set("ace-shelf", "all"); apply(); });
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
      if (s.hidden || input.value || size.value !== "any") { size.value = "any"; pick(kind(s), false); }
      return t;
    };
    document.addEventListener("click", e => {
      const a = e.target.closest?.('a[href^="#"]');
      if (a) open(a.hash);
    });

    box.before(finder);
    box.prepend(recent);
    box.append(empty);
    drawRecent();
    size.value = this.GROUPS.some(g => g.id === store.get("ace-size", "any")) ? store.get("ace-size", "any") : "any";
    pick(store.get("ace-shelf", "all"), false);
    open(location.hash)?.scrollIntoView();   // opened as games.aceclan.lol/#h-party
  },
};
