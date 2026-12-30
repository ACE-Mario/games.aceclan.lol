// ACE Case Files, online. A co-op detective game: the server (server/games/casefiles.py) deals each player
// their own evidence and keeps the answer. This page draws the desk: your evidence on the left, the shared
// cork board in the middle, the shared accusation on the right, a big viewer for reading a card, the case
// briefing, and the reveal with the full solution.
//
// Dec 29 deep pass:
//   * The cork board is a real board on wide screens: drag cards anywhere (everyone sees where), and tie red
//     string between two cards with a short tag ("same time!", "lies"). Phones keep the tidy grid, and the
//     card viewer lists a card's strings there.
//   * A Timeline view pulls every clock time out of the cards you can see (board + your own hand) and lines them
//     up in order: most cases are cracked by spotting who was where when.
//   * Find box: type a name, a time or a word and the matching cards light up in your hand and on the board.
//   * Hunches: besides the one shared accusation, each detective can mark their own hunch (coloured dots on the
//     notebook), so the quiet player's view is on screen and nobody has to fight over the shared pick.
//   * Leads & hints panel: sealed leads as before, plus the chief's hints (each names the cards behind one step
//     of the solution and where they are, never the answer, -5) and one theory check per case ("2 of 3 right", -10).
//   * Private notes (this browser only), and after the reveal a detective report: who held the key cards,
//     which key cards never made the board, and who suspected the culprit first.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const FX = window.AceFX;

  let S = null, api = null, liveHooked = false;
  let recvAt = 0, elapsedAt = 0, running = false;
  let viewing = null;                  // { id, list: "hand" | "board" | "file" }
  let briefSeen = "", revealClosed = "", showSolution = false;
  let boardSize = "normal";
  let lastBoard = -1, lastStep = -1, lastPhase = "", lastReady = 0;
  let leadArm = "", leadTimer = 0;
  let boardView = "cork";              // "cork" (the board) or "time" (the timeline)
  let find = "";                       // the Find box: lights up cards that mention this
  let tying = "";                      // first card of a red string being tied ("" = not tying)
  let noteEdit = null;                 // { a, b } string whose tag is being edited
  let tapMode = "team";                // the notebook: "team" sets the shared pick, "hunch" sets your own hunch
  let drag = null;                     // a card being dragged on the cork board
  let justDragged = 0;                 // time of the last drop, so the drop doesn't also open the card
  const localSpots = {};               // spots we've just dropped, shown before the server echoes them back
  const CARD_W = 168, CARD_H = 112;    // a card's size on the free cork board (style.css .cf-free .mini)

  const KINDS = {
    statement: "Witness statement", cctv: "Camera still", receipt: "Receipt", texts: "Messages", log: "Printout",
    report: "Report", note: "Handwritten note", email: "Email", photo: "Photo", doc: "Document",
  };
  const ICONS = {
    statement: '<path d="M4 5h16v11H9l-5 4z"/>',
    cctv: '<path d="M3 7l13-3 2 6-13 3z"/><path d="M7 12l1 4h-4M16 9l5 2"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    texts: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
    log: '<path d="M4 4h16v16H4z"/><path d="M4 9h16M4 14h16M10 4v16"/>',
    report: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
    note: '<path d="M5 4h14v16H5z"/><path d="M8 9c2-2 3 2 5 0s3 2 3 0M8 14c2-2 3 2 5 0"/>',
    email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="12" cy="12" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/>',
    doc: '<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  };
  const icon = type => `<svg class="ev-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[type] || ICONS.doc}</svg>`;
  const lines = text => String(text || "").split("\n").map(l => `<p>${esc(l)}</p>`).join("");
  const clock = secs => {
    secs = Math.max(0, Math.floor(secs));
    const h = Math.floor(secs / 3600), m = Math.floor(secs / 60) % 60, s = secs % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  };
  const seatOfName = name => { const t = (S && S.table || []).find(x => x.name === name); return t ? t.seat : 8; };
  const initials = name => name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
  const SUS = ["#e0b64a", "#7cc4ff", "#ff8a65", "#9ccc65", "#ba68c8", "#4dd0e1", "#f06292", "#a1887f"];

  // ---- Evidence cards ---------------------------------------------------------------------
  function snippet(c) {
    const t = c.type === "receipt" ? `${c.shop} · ${c.time || ""}` : c.text || (c.msgs && c.msgs[0] && c.msgs[0][2]) || (c.fields && c.fields[0] && c.fields[0].join(": "))
      || (c.rows && c.rows[0] && c.rows[0].join(" · ")) || (c.lines && c.lines[0] && c.lines[0][0]) || c.subject || "";
    const one = String(t).replace(/\s+/g, " ");
    return one.length > 92 ? one.slice(0, 90).replace(/\s\S*$/, "") + "…" : one;
  }

  function full(c) {
    const head = `<header class="ev-head">${icon(c.type)}<span>${esc(KINDS[c.type] || "Evidence")}</span><em>${esc(c.title)}</em></header>`;
    let body = "";
    switch (c.type) {
      case "statement":
        body = `<div class="ev-sheet"><div class="ev-form"><span>Name</span><b>${esc(c.who)}</b><span>Role</span><b>${esc(c.role || "")}</b></div>
          <blockquote>${lines(c.text)}</blockquote><div class="ev-sign">Signed, ${esc(c.who)}</div></div>`;
        break;
      case "cctv":
        body = `<div class="ev-screen"><span class="rec">● REC</span><span class="cam">${esc(c.cam)}</span>
          <div class="scene">${lines(c.text)}</div><span class="ts">${esc(c.time)}</span></div>`;
        break;
      case "receipt":
        body = `<div class="ev-paper"><b class="shop">${esc(c.shop)}</b><span class="when">${esc(c.time || "")}</span>
          <ul>${(c.lines || []).map(([a, b]) => `<li><span>${esc(a)}</span><b>${esc(b)}</b></li>`).join("")}</ul>
          ${c.total ? `<div class="total"><span>TOTAL</span><b>${esc(c.total)}</b></div>` : ""}
          ${c.foot ? `<p class="foot">${esc(c.foot)}</p>` : ""}</div>`;
        break;
      case "texts": {
        const first = c.msgs && c.msgs[0] ? c.msgs[0][0] : "";
        body = `<div class="ev-phone"><div class="bar">${esc(c.between)}</div><div class="msgs">${(c.msgs || []).map(([who, at, text]) =>
          `<div class="msg ${who === first ? "them" : "me"}"><small>${esc(who)} · ${esc(at)}</small><span>${esc(text)}</span></div>`).join("")}</div></div>`;
        break;
      }
      case "log":
        body = `<div class="ev-print"><table><thead><tr>${(c.cols || []).map(x => `<th>${esc(x)}</th>`).join("")}</tr></thead>
          <tbody>${(c.rows || []).map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>
          ${c.foot ? `<p class="foot">${esc(c.foot)}</p>` : ""}</div>`;
        break;
      case "report":
        body = `<div class="ev-official"><div class="by">${esc(c.by || "")}</div><dl>${(c.fields || []).map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join("")}</dl>
          ${c.foot ? `<p class="foot">${esc(c.foot)}</p>` : ""}<span class="stamp">Evidence</span></div>`;
        break;
      case "note":
        body = `<div class="ev-note">${lines(c.text)}${c.sign ? `<p class="sign">${esc(c.sign)}</p>` : ""}</div>`;
        break;
      case "email":
        body = `<div class="ev-mail"><div class="hdr"><span>From</span><b>${esc(c.from)}</b><span>To</span><b>${esc(c.to)}</b><span>Sent</span><b>${esc(c.time || "")}</b><span>Subject</span><b>${esc(c.subject)}</b></div>
          <div class="body">${lines(c.text)}</div></div>`;
        break;
      case "photo":
        body = `<div class="ev-polaroid"><div class="shot">${lines(c.text)}</div><p class="cap">${esc(c.caption)}</p></div>`;
        break;
      default:
        body = `<div class="ev-doc">${c.heading ? `<h4>${esc(c.heading)}</h4>` : ""}${lines(c.text)}</div>`;
    }
    return `<article class="ev ev-${esc(c.type)}">${head}${body}</article>`;
  }

  function mini(c, extra = {}) {
    const tags = [];
    if (extra.pinned) tags.push(`<span class="mini-tag on">On the board</span>`);
    if (c.on === "case") tags.push(`<span class="mini-tag">Case file</span>`);
    if (c.on === "lead") tags.push(`<span class="mini-tag lead">Lead</span>`);
    if (c.on === "pin" && c.by) tags.push(`<span class="mini-tag by" style="--pc:${FX.color(seatOfName(c.by))}">${esc(c.by)}</span>`);
    if (c.heldBy) tags.push(`<span class="mini-tag">${esc(c.heldBy)}'s</span>`);
    if (c.key) tags.push(`<span class="mini-tag key">Key</span>`);
    if (c.lead && !c.on) tags.push(`<span class="mini-tag lead">Lead</span>`);
    const pc = c.on === "pin" && c.by ? FX.color(seatOfName(c.by)) : c.on === "lead" ? "#e5484d" : "#e0b64a";
    const lit = find ? (matches(c) ? " hit" : " dim") : "";
    const tie = tying === c.id ? " tying" : "";
    return `<button type="button" class="mini mini-${esc(c.type)}${extra.pinned ? " is-pinned" : ""}${lit}${tie}" data-card="${esc(c.id)}" data-list="${extra.list}" style="--pc:${pc}${extra.style || ""}">
      <span class="mini-kind">${icon(c.type)}${esc(KINDS[c.type] || "Evidence")}</span>
      <b>${esc(c.title)}</b><span class="mini-snip">${esc(snippet(c))}</span>
      ${tags.length ? `<span class="mini-tags">${tags.join("")}</span>` : ""}</button>`;
  }

  // ---- The desk ---------------------------------------------------------------------------
  function drawBar() {
    const c = S.case;
    document.querySelector(".cf-no").textContent = `Case No. ${c.no}`;
    document.querySelector(".cf-title").textContent = c.title;
    const ul = $("people");
    ul.innerHTML = (S.table || []).map(t => {
      const p = S.players.find(x => x.id === (S.seats[t.seat] || {}).id) || {};
      return `<li class="${t.ready ? "ready" : ""}${p.online === false ? " away" : ""}" style="--pc:${FX.color(t.seat)}" title="${esc(t.name)}: ${t.cards} cards, ${t.pinned} pinned${t.ready ? ", ready to accuse" : ""}${p.online === false ? " (away)" : ""}">${esc((t.name[0] || "?").toUpperCase())}</li>`;
    }).join("");
  }

  function drawHand() {
    const box = $("hand");
    let list, html;
    if (S.phase === "done" && S.file) {
      document.querySelector("#hHand").textContent = "The whole file";
      document.querySelector(".cf-hand small").textContent = "Every card, who held it, and which were key.";
      list = S.file;
      html = list.map(c => mini(c, { list: "file" })).join("");
    } else if (S.mySeat == null) {
      document.querySelector("#hHand").textContent = "Watching";
      document.querySelector(".cf-hand small").textContent = "";
      html = `<p class="cf-empty">You're watching this case. The board and the accusation update live.${S.isHost ? "" : " The leader can give you an away player's seat."}</p>`;
    } else {
      document.querySelector("#hHand").textContent = "Your evidence";
      document.querySelector(".cf-hand small").textContent = "Only you can see these. Read them out, pin the ones that matter.";
      list = S.hand;
      html = list.map(c => mini(c, { list: "hand", pinned: c.pinned })).join("") || `<p class="cf-empty">No cards.</p>`;
    }
    if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }
    $("tabHand").textContent = S.mySeat != null && S.hand ? S.hand.length : "";
  }

  // Is the cork board drawn free-form (drag + strings)? Wide screens only: phones keep the grid.
  const freeBoard = () => boardView === "cork" && !matchMedia("(max-width: 860px)").matches;

  // Where each board card sits on the free board, in pixels. Shared spots are fractions of the free space
  // (so a card never hangs off the edge whatever the window size); cards nobody has moved fill a grid.
  function layout(W, H) {
    const cols = Math.max(1, Math.floor((W + 14) / (CARD_W + 14)));
    const free = { x: Math.max(0, W - CARD_W), y: Math.max(0, H - CARD_H) };
    const out = {};
    let slot = 0;
    for (const c of S.board) {
      const sp = localSpots[c.id] || (S.spots || {})[c.id];
      if (sp) out[c.id] = { x: sp[0] * free.x, y: sp[1] * free.y };
      else {
        const col = slot % cols, row = Math.floor(slot / cols);
        slot++;
        out[c.id] = { x: Math.min(free.x, col * (CARD_W + 14)), y: Math.min(free.y, row * (CARD_H + 22)) };
      }
    }
    return out;
  }

  function drawBoard() {
    const box = $("board");
    const cork = box.parentElement;
    const free = freeBoard();
    cork.classList.toggle("is-free", free);
    cork.classList.toggle("is-time", boardView === "time");
    box.className = boardView === "time" ? "cf-timeline" : free ? "cf-free" : "cf-board-grid";
    let html;
    if (boardView === "time") html = timelineHtml();
    else if (free) {
      const W = box.clientWidth || 600, H = box.clientHeight || 500;
      const at = layout(W, H);
      html = S.board.map((c, i) => mini(c, { list: "board", style: `;left:${Math.round(at[c.id].x)}px;top:${Math.round(at[c.id].y)}px` })
        .replace('class="mini', `data-i="${i % 7}" class="mini`)).join("") + stringsHtml(at);
    } else {
      html = S.board.map((c, i) => mini(c, { list: "board" }).replace('class="mini', `data-i="${i % 7}" class="mini`)).join("");
    }
    if (box.dataset.sig !== html && !drag) {
      box.dataset.sig = html;
      box.innerHTML = html;
    }
    $("tieBar").hidden = !tying;
    $("slots").innerHTML = S.open ? "" : `<b>${S.used}</b>/${S.limit} pinned`;
    $("slots").classList.toggle("full", S.used >= S.limit);
    $("tabBoard").textContent = S.board.length;
    if (lastBoard >= 0 && S.board.length > lastBoard) FX.sound("flip");
    lastBoard = S.board.length;
    document.querySelectorAll(".cf-view [data-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === boardView)));
    drawHelp();
  }

  // ---- Red string -------------------------------------------------------------------------
  // Strings run pin to pin (the pin sits at the top middle of each card) and sag a little, like real string.
  // The knot in the middle carries the tag; tapping it edits the tag or cuts the string.
  function stringsHtml(at) {
    const list = (S.strings || []).filter(x => at[x.a] && at[x.b]);
    if (!list.length && !noteEdit) return "";
    const pin = id => ({ x: at[id].x + CARD_W / 2, y: at[id].y + 2 });
    let paths = "", knots = "";
    for (const x of list) {
      const a = pin(x.a), b = pin(x.b);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 + Math.min(60, Math.hypot(b.x - a.x, b.y - a.y) * 0.12);
      const col = FX.color(seatOfName(x.by));
      paths += `<path d="M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${mx.toFixed(1)} ${(my + (my - (a.y + b.y) / 2)).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}"/>`;
      const editing = noteEdit && noteEdit.a === x.a && noteEdit.b === x.b;
      knots += `<button type="button" class="knot${x.note ? " has-note" : ""}${editing ? " editing" : ""}" data-knot="${esc(x.a)}|${esc(x.b)}" style="left:${mx.toFixed(0)}px;top:${my.toFixed(0)}px;--pc:${col}" title="${esc(x.by)} tied this${x.note ? `: ${esc(x.note)}` : ""}. Tap to change the tag or cut it.">${x.note ? esc(x.note) : ""}</button>`;
    }
    return `<svg class="strings" aria-hidden="true">${paths}</svg>${knots}`;
  }

  // The little box for a string's tag (and the Cut button). Lives outside the board's innerHTML so typing survives redraws.
  function openNote(a, b) {
    noteEdit = { a, b };
    const x = (S.strings || []).find(s => (s.a === a && s.b === b) || (s.a === b && s.b === a));
    if (!x) { closeNote(); return; }
    const box = $("noteBox");
    const title = id => (S.board.find(c => c.id === id) || {}).title || "?";
    box.innerHTML = `<label><span>String: ${esc(title(x.a))} ↔ ${esc(title(x.b))}</span>
      <input id="noteIn" maxlength="40" placeholder="Tag it, e.g. same time, lies, both 20:14" value="${esc(x.note || "")}"></label>
      <div class="row"><button type="button" class="btn primary" data-note="save">Save tag</button>
      <button type="button" class="btn danger" data-note="cut">Cut string</button>
      <button type="button" class="btn" data-note="close">Close</button></div>`;
    box.hidden = false;
    const inp = $("noteIn");
    inp.focus();
    inp.select();
    inp.addEventListener("keydown", ev => {
      if (ev.key === "Enter") { ev.preventDefault(); box.querySelector('[data-note="save"]').click(); }
      if (ev.key === "Escape") { ev.stopPropagation(); closeNote(); }
    });
    drawBoard();
  }
  function closeNote() { noteEdit = null; $("noteBox").hidden = true; if (S && S.case) drawBoard(); }
  $("noteBox").addEventListener("click", ev => {
    const b = ev.target.closest("[data-note]");
    if (!b || !noteEdit) return;
    const { a, b: bb } = noteEdit;
    if (b.dataset.note === "save") api.send("string_note", { a, b: bb, note: $("noteIn").value });
    else if (b.dataset.note === "cut") { api.send("string", { a, b: bb }); FX.sound("flick"); }
    closeNote();
  });

  // Start tying from this card: the next board card tapped gets the other end.
  function startTie(id) {
    tying = id;
    if (window.AceStage) AceStage.toast("Tap another card on the board to tie the string to", "neutral");
    if (matchMedia("(max-width: 860px)").matches) setTab("board");
    if (boardView !== "cork") boardView = "cork";
    drawBoard();
  }
  function finishTie(id) {
    const a = tying;
    tying = "";
    if (a && id && a !== id) {
      api.send("string", { a, b: id }).then(ok => {
        if (!ok) return;
        FX.sound("chip");
        if (freeBoard()) setTimeout(() => openNote(a, id), 250);     // straight into "what's the link?"
      });
    }
    drawBoard();
  }

  // ---- Dragging cards about the free board ---------------------------------------------------
  $("board").addEventListener("pointerdown", ev => {
    const el = ev.target.closest(".mini");
    if (!el || !freeBoard() || ev.button !== 0 || tying) return;
    if (S.phase !== "investigating" || S.mySeat == null) return;
    const box = $("board");
    drag = { el, id: el.dataset.card, sx: ev.clientX, sy: ev.clientY, ox: el.offsetLeft, oy: el.offsetTop, W: box.clientWidth, H: box.clientHeight, moved: false };
  });
  window.addEventListener("pointermove", ev => {
    if (!drag) return;
    const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;          // a tap, not a drag (yet)
    if (!drag.moved) { drag.moved = true; drag.el.classList.add("dragging"); try { drag.el.setPointerCapture(ev.pointerId); } catch (e) { /* fine */ } }
    const x = Math.min(Math.max(0, drag.ox + dx), Math.max(0, drag.W - CARD_W));
    const y = Math.min(Math.max(0, drag.oy + dy), Math.max(0, drag.H - CARD_H));
    drag.el.style.left = x + "px";
    drag.el.style.top = y + "px";
    drag.x = x; drag.y = y;
    // keep this card's strings attached while it moves: redraw just the string layer
    const fx = drag.W > CARD_W ? x / (drag.W - CARD_W) : 0, fy = drag.H > CARD_H ? y / (drag.H - CARD_H) : 0;
    localSpots[drag.id] = [fx, fy];
    const at = layout(drag.W, drag.H);
    const tmp = document.createElement("div");
    tmp.innerHTML = stringsHtml(at);
    $("board").querySelectorAll("svg.strings, .knot").forEach(n => n.remove());
    $("board").append(...tmp.childNodes);
  });
  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return;
    d.el.classList.remove("dragging");
    justDragged = Date.now();
    const [fx, fy] = localSpots[d.id];
    api.send("move", { card: d.id, x: fx, y: fy }).then(() => { setTimeout(() => { delete localSpots[d.id]; }, 1500); });
    $("board").dataset.sig = "";                                  // redraw with the new spot
    drawBoard();
  });
  window.addEventListener("resize", () => { if (S && S.case && freeBoard()) { $("board").dataset.sig = ""; drawBoard(); } });

  // ---- Timeline -----------------------------------------------------------------------------
  // Every clock time in the cards you can see, in order. Times are read from the text itself (20:14, 8:55,
  // 20:14:05) plus the card's own time stamp, and each entry keeps the line it came from.
  const TIME = /\b([01]?\d|2[0-3])[:.]([0-5]\d)(?::([0-5]\d))?\b/g;
  function pieces(c) {
    const out = [];
    const add = (text, stamp) => { if (text) out.push({ text: String(text), stamp }); };
    if (c.time) add(snippet(c) || c.title, c.time);       // the card's own stamp (camera, receipt, email)
    for (const line of String(c.text || "").split(/\n|(?<=[.!?])\s+/)) add(line);
    (c.fields || []).forEach(([a, b]) => add(`${a}: ${b}`));
    (c.rows || []).forEach(r => add(r.join(" · ")));
    (c.msgs || []).forEach(([who, at, text]) => add(`${who}: ${text}`, at));
    (c.lines || []).forEach(([a, b]) => add(`${a} ${b}`));
    add(c.caption); add(c.foot); add(c.subject);
    return out;
  }
  function timeline() {
    const seen = new Set(), rows = [];
    const visible = [...S.board.map(c => ({ c, list: "board" })), ...(S.mySeat != null ? S.hand.filter(c => !c.pinned).map(c => ({ c, list: "hand" })) : [])];
    for (const { c, list } of visible) {
      for (const p of pieces(c)) {
        const src = p.stamp ? `${p.stamp}` : p.text;
        for (const m of src.matchAll(TIME)) {
          const mins = +m[1] * 60 + +m[2] + (m[3] ? +m[3] / 60 : 0);
          const key = c.id + "|" + m[0] + "|" + p.text;
          if (seen.has(key)) continue;
          seen.add(key);
          let line = p.text.replace(/\s+/g, " ").trim();
          if (line.length > 140) line = line.slice(0, 138).replace(/\s\S*$/, "") + "…";
          rows.push({ mins, at: m[0].replace(".", ":"), line, card: c, list });
          if (p.stamp) break;
        }
      }
    }
    rows.sort((a, b) => a.mins - b.mins || a.card.title.localeCompare(b.card.title));
    return rows;
  }
  function timelineHtml() {
    const rows = timeline().filter(r => !find || matches(r.card) || r.line.toLowerCase().includes(find.toLowerCase()));
    if (!rows.length) return `<p class="cf-empty">${find ? "No times match the Find box." : "No clock times on the cards you can see yet. Pin more evidence, or read your own."}</p>`;
    return `<p class="tl-note">Every time on the board and in your own hand, in clock order. Check the day on the card when a case runs past midnight.</p>
      <ol>${rows.map(r => `<li class="${r.list === "hand" ? "mine" : ""}"><time>${esc(r.at)}</time>
        <button type="button" class="tl-card" data-card="${esc(r.card.id)}" data-list="${r.list}">${icon(r.card.type)}<b>${esc(r.card.title)}</b>${r.list === "hand" ? `<small>yours, not on the board</small>` : ""}</button>
        <p>${esc(r.line)}</p></li>`).join("")}</ol>`;
  }

  // ---- Find ---------------------------------------------------------------------------------
  // Matches the whole card (title + every field), so a name, a time, a plate or a device id all work.
  const textCache = new Map();
  function cardText(c) {
    if (!textCache.has(c)) textCache.set(c, JSON.stringify(c).toLowerCase());
    return textCache.get(c);
  }
  function matches(c) { return !!find && cardText(c).includes(find.toLowerCase()); }
  $("find").addEventListener("input", () => {
    find = $("find").value.trim();
    if (!S || !S.case) return;
    drawHand(); drawBoard();
  });

  // ---- Leads & hints panel ---------------------------------------------------------------------
  function drawHelp() {
    const opened = S.leads.filter(l => l.opened).length;
    const used = opened + (S.hints || []).length + (S.check ? 1 : 0);
    $("leadsBtn").textContent = used ? `Leads & hints · ${used}` : "Leads & hints";
    const can = S.phase === "investigating" && S.mySeat != null;
    const allPicked = ["who", "how", "why"].every(k => S.picks[k]);
    const name = (k, id) => { const list = k === "who" ? S.case.suspects : S.case[k]; const it = list.find(x => x.id === id) || {}; return k === "who" ? it.name : it.text; };
    const html = `<h4>Sealed leads</h4><p class="small">Extra evidence. Each one opened costs the team ${S.leadCost} points, and not every lead helps.</p>`
      + S.leads.map(l => `<div class="lead${l.opened ? " open" : ""}"><span class="env" aria-hidden="true"></span><b>${esc(l.title)}</b>
        ${l.opened ? `<small>Opened by ${esc(l.by)}</small>` : can ? `<button type="button" class="btn${leadArm === l.id ? " danger" : ""}" data-lead="${esc(l.id)}">${leadArm === l.id ? "Tap again to open" : `Open (−${S.leadCost})`}</button>` : `<small>Sealed</small>`}</div>`).join("")
      + `<h4>Ask the chief</h4><p class="small">Each hint names the evidence behind one step of the solution and where it is. Never the answer. −${S.hintCost} each.</p>`
      + (S.hints || []).map(h => `<div class="hint"><b>Step ${h.n}</b><span>Put these together: ${h.cards.map(c => `<em>${esc(c.title)}</em> <small>(${esc(c.where)})</small>`).join(" + ")}</span></div>`).join("")
      + (can && S.hintsLeft ? `<button type="button" class="btn${leadArm === "hint" ? " danger" : ""}" data-lead="hint">${leadArm === "hint" ? "Tap again to ask" : `Ask for a hint (−${S.hintCost})`}</button>` : S.hintsLeft ? "" : `<small class="muted">That's every step. You have all the pieces.</small>`)
      + `<h4>Check our theory</h4>`
      + (S.check ? `<div class="hint check"><b>${S.check.right} of 3 right</b><span>${esc(S.check.by)} checked: ${["who", "how", "why"].map(k => esc(name(k, S.check.picks[k]))).join(" · ")}</span></div>`
        : `<p class="small">Once per case: the chief says how many of your current picks are right, not which. −${S.checkCost}.</p>`
          + (can ? `<button type="button" class="btn${leadArm === "check" ? " danger" : ""}" data-lead="check"${allPicked ? "" : " disabled"}>${!allPicked ? "Pick who, how and why first" : leadArm === "check" ? "Tap again to check" : `Check (−${S.checkCost})`}</button>` : ""));
    const box = $("leads");
    if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }
  }

  function drawNotes() {
    const c = S.case;
    const can = S.phase === "investigating" && S.mySeat != null;
    // everyone's hunch for this part: { value id: [seat, ...] }
    const hunches = key => {
      const out = {};
      for (const [seat, h] of Object.entries(S.hunch || {})) if (h && h[key]) (out[h[key]] = out[h[key]] || []).push(+seat);
      return out;
    };
    const mine = key => ((S.hunch || {})[String(S.mySeat)] || {})[key];
    const part = (key, label, items, face) => {
      const pick = S.picks[key], out = S.crossed[key] || [];
      const by = S.pickBy[key];
      const hs = hunches(key);
      const dots = id => (hs[id] || []).map(seat => `<i style="--pc:${FX.color(seat)}" title="${esc(((S.table || [])[seat] || {}).name || "")}'s hunch">${esc((((S.table || [])[seat] || {}).name || "?")[0].toUpperCase())}</i>`).join("");
      return `<div class="nb-part nb-${key}"><h3>${label}${pick && by ? `<small>picked by ${esc(by)}</small>` : ""}</h3>
        <div class="nb-items">${items.map((it, i) => `<div class="nb-item${pick === it.id ? " on" : ""}${out.includes(it.id) ? " out" : ""}${mine(key) === it.id ? " mine" : ""}">
          <button type="button" class="nb-pick" data-part="${key}" data-v="${esc(it.id)}"${can ? "" : " disabled"} title="${esc(it.about || it.text || "")}">
            ${face ? `<span class="face" style="--c:${SUS[i % SUS.length]}">${esc(initials(it.name))}</span><span class="nm"><b>${esc(it.name)}</b><small>${esc(it.role)}</small></span>` : `<span class="tx">${esc(it.text)}</span>`}
          </button>${hs[it.id] ? `<span class="hunch-dots">${dots(it.id)}</span>` : ""}${can ? `<button type="button" class="nb-x" data-part="${key}" data-x="${esc(it.id)}" aria-label="Rule out">×</button>` : ""}</div>`).join("")}</div></div>`;
    };
    const modes = can ? `<div class="nb-mode" role="radiogroup" aria-label="What a tap does">
      <button type="button" role="radio" data-mode="team" aria-checked="${tapMode === "team"}" title="Tapping sets the one accusation everyone shares">Team pick</button>
      <button type="button" role="radio" data-mode="hunch" aria-checked="${tapMode === "hunch"}" title="Tapping marks what you think, as a dot in your colour">My hunch</button></div>` : "";
    const html = modes + part("who", "Who", c.suspects, true) + part("how", "How", c.how) + part("why", "Why", c.why);
    const box = $("notes");
    if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }

    // Lock in
    const all = ["who", "how", "why"].every(k => S.picks[k]);
    const me = S.mySeat != null && S.ready.includes(S.mySeat);
    const nameOf = (k, list) => (list.find(x => x.id === S.picks[k]) || {})[k === "who" ? "name" : "text"] || "?";
    const readyN = S.ready.length, total = S.table.length;
    if (readyN > lastReady) FX.sound("chip");
    lastReady = readyN;
    $("tabNotes").textContent = readyN ? `${readyN}/${total}` : "";
    let html2 = "";
    if (S.phase === "investigating") {
      html2 = `<div class="sum">${all ? `<b>${esc(nameOf("who", c.suspects))}</b><span>${esc(nameOf("how", c.how))}</span><span>${esc(nameOf("why", c.why))}</span>`
        : `<span class="muted">Pick one of each to accuse.</span>`}</div>
        <div class="dots">${S.table.map(t => `<i class="${t.ready ? "on" : ""}" style="--pc:${FX.color(t.seat)}" title="${esc(t.name)}${t.ready ? " is ready" : ""}">${esc((t.name[0] || "?").toUpperCase())}</i>`).join("")}<small>${readyN}/${total} ready</small></div>
        ${S.mySeat != null ? `<button type="button" id="readyBtn" class="btn ${me ? "" : "primary"} big"${all ? "" : " disabled"}>${me ? "Not ready yet" : total > 1 ? "Ready to accuse" : "Make the accusation"}</button>` : ""}
        ${S.isHost && readyN && readyN < total && all ? `<button type="button" id="forceBtn" class="link-btn">Accuse now without waiting</button>` : ""}`;
    } else {
      html2 = `<button type="button" id="resultsBtn" class="btn primary big">${S.phase === "done" ? "Results and solution" : "The reveal"}</button>`;
    }
    const acc = $("accuse");
    if (acc.dataset.sig !== html2) { acc.dataset.sig = html2; acc.innerHTML = html2; }
  }

  // ---- Viewer -----------------------------------------------------------------------------
  function listOf(name) { return name === "hand" ? S.hand : name === "file" ? (S.file || []) : S.board; }
  function openCard(id, list) { viewing = { id, list }; drawViewer(); FX.sound("flick"); }
  function drawViewer() {
    const box = $("viewer");
    if (!viewing || !S || !S.case) { box.hidden = true; return; }
    const list = listOf(viewing.list);
    const i = list.findIndex(c => c.id === viewing.id);
    const card = list[i];
    if (!card) { viewing = null; box.hidden = true; return; }
    box.hidden = false;
    const html = full(card);
    if ($("viewerCard").dataset.sig !== html) { $("viewerCard").dataset.sig = html; $("viewerCard").innerHTML = html; }
    const can = S.phase === "investigating" && S.mySeat != null;
    const btns = [];
    if (viewing.list === "hand" && can) {
      if (card.pinned) btns.push(`<button type="button" class="btn" data-do="unpin">Take off the board</button>`);
      else btns.push(`<button type="button" class="btn primary" data-do="pin"${S.used >= S.limit ? " disabled" : ""}>${S.used >= S.limit ? "The board is full" : "Pin to the board"}</button>`);
    }
    if (viewing.list === "board") {
      if (card.mine && can) btns.push(`<button type="button" class="btn" data-do="unpin">Take off the board</button>`);
      if (can && S.board.length > 1) btns.push(`<button type="button" class="btn" data-do="tie">Tie red string</button>`);
      btns.push(`<button type="button" class="btn primary" data-do="ping">Point everyone at this</button>`);
    }
    // this card's red strings, as chips that open the other card (handy on phones, where strings aren't drawn)
    const ties = viewing.list === "board" ? (S.strings || []).filter(x => x.a === card.id || x.b === card.id) : [];
    const tieHtml = ties.length ? `<div class="ties"><span>Tied to</span>${ties.map(x => {
      const other = S.board.find(c => c.id === (x.a === card.id ? x.b : x.a));
      return other ? `<button type="button" class="chip" data-do="goto" data-id="${esc(other.id)}">${esc(other.title)}${x.note ? `<small>${esc(x.note)}</small>` : ""}</button>` : "";
    }).join("")}</div>` : "";
    let where = "";
    if (viewing.list === "hand") where = card.pinned ? "Yours · on the board" : "Yours · only you can see it";
    else if (viewing.list === "board") where = card.on === "case" ? "Case file · everyone has it" : card.on === "lead" ? `Lead opened by ${card.by}` : `Pinned by ${card.by}`;
    else where = card.lead ? `Lead: ${card.lead}` : `${card.heldBy ? `Held by ${card.heldBy}` : "On the board from the start"}${card.key ? " · key evidence" : ""}`;
    $("viewerTies").innerHTML = tieHtml;
    $("viewerBar").innerHTML = `<button type="button" class="nav" data-do="prev" aria-label="Previous"${i > 0 ? "" : " disabled"}>‹</button>
      <span class="where">${esc(where)}<small>${i + 1} of ${list.length}</small></span>
      <div class="acts">${btns.join("")}<button type="button" class="btn" data-do="close">Close</button></div>
      <button type="button" class="nav" data-do="next" aria-label="Next"${i < list.length - 1 ? "" : " disabled"}>›</button>`;
  }
  $("viewer").addEventListener("click", ev => {
    if (ev.target === $("viewer")) { viewing = null; drawViewer(); return; }
    const b = ev.target.closest("[data-do]");
    if (!b || b.disabled || !viewing) return;
    const list = listOf(viewing.list);
    const i = list.findIndex(c => c.id === viewing.id);
    const what = b.dataset.do;
    if (what === "close") { viewing = null; drawViewer(); }
    else if (what === "prev" && i > 0) { viewing.id = list[i - 1].id; drawViewer(); }
    else if (what === "next" && i < list.length - 1) { viewing.id = list[i + 1].id; drawViewer(); }
    else if (what === "pin") api.send("pin", { card: viewing.id }).then(ok => { if (ok) { FX.sound("chip"); viewing = null; drawViewer(); } });
    else if (what === "unpin") api.send("unpin", { card: viewing.id });
    else if (what === "ping") { ping(viewing.id); viewing = null; drawViewer(); }
    else if (what === "tie") { const id = viewing.id; viewing = null; drawViewer(); startTie(id); }
    else if (what === "goto") { viewing.id = b.dataset.id; drawViewer(); }
  });
  document.addEventListener("keydown", ev => {
    if (!$("viewer").hidden) {
      if (ev.key === "Escape") { viewing = null; drawViewer(); ev.stopPropagation(); }
      else if (ev.key === "ArrowLeft") $("viewer").querySelector('[data-do="prev"]')?.click();
      else if (ev.key === "ArrowRight") $("viewer").querySelector('[data-do="next"]')?.click();
    } else if (ev.key === "Escape" && !$("brief").hidden) { closeBrief(); }
    else if (ev.key === "Escape" && tying) { tying = ""; drawBoard(); }
  });

  // ---- Pointing at a card -------------------------------------------------------------------
  function ping(id) {
    if (api && api.socket) api.socket.emit("live", { type: "ping", target: id });
    showPing({ target: id, name: "You", seat: S.mySeat ?? 8 });
  }
  function showPing(m) {
    const card = (S.board || []).find(c => c.id === m.target);
    if (!card) return;
    if (m.name !== "You") FX.sound("tick");
    if (window.AceStage) AceStage.toast(`${m.name} ${m.name === "You" ? "point" : "points"} at “${card.title}”`, "neutral");
    if (matchMedia("(max-width: 860px)").matches) setTab("board");
    document.querySelectorAll(`#board [data-card="${CSS.escape(m.target)}"]`).forEach(el => {
      el.style.setProperty("--ping", FX.color(m.seat));
      el.dataset.who = m.name;
      el.classList.remove("pinged");
      void el.offsetWidth;
      el.classList.add("pinged");
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      setTimeout(() => el.classList.remove("pinged"), 3400);
    });
  }

  // ---- Clicks on the desk -------------------------------------------------------------------
  document.addEventListener("click", ev => {
    const knot = ev.target.closest("[data-knot]");
    if (knot) { const [a, b] = knot.dataset.knot.split("|"); if (S.phase === "investigating" && S.mySeat != null) openNote(a, b); return; }
    if (ev.target.closest("#tieCancel")) { tying = ""; drawBoard(); return; }
    const view = ev.target.closest(".cf-view [data-view]");
    if (view) { boardView = view.dataset.view; tying = ""; $("board").dataset.sig = ""; drawBoard(); return; }
    const mode = ev.target.closest(".nb-mode [data-mode]");
    if (mode) { tapMode = mode.dataset.mode; drawNotes(); return; }
    const m = ev.target.closest(".mini[data-card], .tl-card[data-card]");
    if (m && !m.closest(".cf-reveal")) {
      if (Date.now() - justDragged < 300) return;               // that was the end of a drag
      if (tying && m.dataset.list === "board") { finishTie(m.dataset.card); return; }
      openCard(m.dataset.card, m.dataset.list);
      return;
    }
    const chip = ev.target.closest("[data-open]");
    if (chip) { openCard(chip.dataset.open, "file"); return; }
    const pick = ev.target.closest(".nb-pick");
    if (pick && !pick.disabled) {
      const item = pick.closest(".nb-item");
      const part = pick.dataset.part;
      if (tapMode === "hunch") api.send("hunch", { part, value: pick.dataset.v });
      else api.send("pick", { part, value: item.classList.contains("on") ? null : pick.dataset.v });
      FX.sound("flick");
      return;
    }
    const x = ev.target.closest(".nb-x");
    if (x) { api.send("cross", { part: x.dataset.part, value: x.dataset.x }); return; }
    if (ev.target.closest("#readyBtn")) { api.send("ready", { on: !S.ready.includes(S.mySeat) }); return; }
    if (ev.target.closest("#forceBtn")) { api.send("admin_accuse"); return; }
    if (ev.target.closest("#resultsBtn")) { revealClosed = ""; drawReveal(); return; }
    const lead = ev.target.closest("[data-lead]");
    if (lead) {
      if (leadArm !== lead.dataset.lead) {
        leadArm = lead.dataset.lead;
        clearTimeout(leadTimer);
        leadTimer = setTimeout(() => { leadArm = ""; if (S && S.case) drawHelp(); }, 3000);
        drawHelp();
      } else {
        leadArm = "";
        const what = lead.dataset.lead;
        const sent = what === "hint" ? api.send("hint") : what === "check" ? api.send("check") : api.send("lead", { lead: what });
        sent.then(ok => { if (ok) FX.sound("flip"); });
      }
      return;
    }
    if (ev.target.closest("#leadsBtn")) {
      const open = $("leads").hidden;
      $("leads").hidden = !open;
      $("leadsBtn").setAttribute("aria-expanded", String(open));
      return;
    }
    if (ev.target.closest("#briefBtn")) { openBrief(); return; }
    const tab = ev.target.closest(".cf-tabs [data-tab]");
    if (tab) setTab(tab.dataset.tab);
  });
  function setTab(t) {
    $("main").dataset.tab = t;
    document.querySelectorAll(".cf-tabs [data-tab]").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
  }
  setTab("board");

  setInterval(() => {
    if (!S || !S.case) return;
    const secs = running ? elapsedAt + (Date.now() - recvAt) / 1000 : elapsedAt;
    $("timer").textContent = clock(secs);
  }, 500);

  // ---- The briefing -----------------------------------------------------------------------
  function openBrief() {
    const c = S.case;
    const mine = S.mySeat != null ? S.hand.length : 0;
    $("brief").innerHTML = `<div class="cf-folder" style="--cc:${esc(c.colour || "#e0b64a")}">
      <div class="tab">Case No. ${c.no}</div>
      <div class="paper">
        <span class="stamp">Confidential</span>
        <p class="setting">${esc(c.setting)}</p>
        <h2>${esc(c.title)}</h2>
        <p class="intro">${esc(c.intro)}</p>
        <p class="q">${esc(c.question)}</p>
        <h3>The suspects</h3>
        <ul class="sus-list">${c.suspects.map((x, i) => `<li><span class="face" style="--c:${SUS[i % SUS.length]}">${esc(initials(x.name))}</span><div><b>${esc(x.name)}</b> <small>${esc(x.role)}</small><p>${esc(x.about)}</p></div></li>`).join("")}</ul>
        <h3>How it works</h3>
        <ol class="how">
          <li>${S.mySeat != null ? `You hold <b>${mine} piece${mine === 1 ? "" : "s"} of evidence</b> nobody else can see.` : "Each detective holds evidence nobody else can see."} So does everyone else. Talk it through on the call.</li>
          <li>Pin the cards that matter to the board so everyone can read them. ${S.open ? "Every card fits." : `It only has room for <b>${S.limit}</b>, so choose.`}</li>
          <li>Drag cards about the board and tie <b>red string</b> between the ones that connect. The <b>Timeline</b> lines up every time you can see, and <b>Find</b> lights up every card that mentions a word.</li>
          <li>Mark <b>your own hunch</b> as well as the team pick, so everyone can see what everyone thinks.</li>
          <li>Stuck? Open a sealed lead (−${S.leadCost}), ask the chief for a hint (−${S.hintCost}), or check your theory once (−${S.checkCost}).</li>
          <li>Agree on <b>who, how and why</b>. When everyone presses Ready, the accusation is made. 50 points for who, 25 each for how and why.</li>
        </ol>
        <button type="button" class="btn primary big" id="briefGo">Open the file</button>
      </div></div>`;
    $("brief").hidden = false;
    $("briefGo").addEventListener("click", closeBrief);
    $("brief").scrollTop = 0;
  }
  function closeBrief() { $("brief").hidden = true; }
  $("brief").addEventListener("click", ev => { if (ev.target === $("brief")) closeBrief(); });

  // ---- The reveal -------------------------------------------------------------------------
  function drawReveal() {
    const box = $("reveal");
    const show = (S.phase === "reveal" || S.phase === "done") && revealClosed !== S.case.id + S.phase;
    box.hidden = !show;
    if (!show) return;
    const c = S.case, v = S.verdict || {};
    const label = { who: "Who", how: "How", why: "Why" };
    const text = (k, id) => { const list = k === "who" ? c.suspects : c[k]; const it = list.find(x => x.id === id) || {}; return k === "who" ? it.name : it.text; };
    const cards = ["who", "how", "why"].map((k, i) => {
      const got = v[k];
      const state = !got ? "" : got.right ? " right" : " wrong";
      const who = k === "who" ? c.suspects.findIndex(x => x.id === S.picks.who) : -1;
      return `<div class="rv-card${state}" style="--d:${i * 0.12}s">
        <span class="lbl">${label[k]}</span>
        ${who >= 0 ? `<span class="face big" style="--c:${SUS[who % SUS.length]}">${esc(initials(text("who", S.picks.who) || "?"))}</span>` : ""}
        <b>${esc(text(k, S.picks[k]) || "Nobody")}</b>
        ${got ? `<span class="verdict">${got.right ? "Correct" : "Wrong"}</span>${got.right ? "" : `<small>It was: <b>${esc(text(k, got.answer))}</b></small>`}` : `<span class="pending">?</span>`}
        <span class="pts">${got ? (got.right ? `+${S.points[k]}` : "+0") : ""}</span>
      </div>`;
    }).join("");
    const done = S.phase === "done";
    let tail = "";
    if (done) {
      const leads = S.leads.filter(l => l.opened).length;
      tail = `<div class="rv-score">
        <div class="stars">${[1, 2, 3].map(n => `<i class="${n <= S.stars ? "on" : ""}">★</i>`).join("")}</div>
        <div class="num"><b id="rvNum">${S.score}</b><span>/100</span></div>
        <p>${costLine()}${clock(S.secs)} on the case.</p>
        <span class="closed ${v.who && v.who.right ? "" : "fail"}">${v.who && v.who.right ? (S.score >= 100 ? "Case closed" : "Culprit caught") : "Case unsolved"}</span>
      </div>
      <div class="rv-actions">
        <button type="button" class="btn primary" data-rv="solution">${showSolution ? "Hide the solution" : "What really happened"}</button>
        <button type="button" class="btn" data-rv="file">Look through the whole file</button>
        ${S.isHost ? `<button type="button" class="btn" data-rv="shelf">Pick another case</button>` : `<span class="muted small">The leader picks the next case.</span>`}
      </div>
      ${reportHtml()}
      ${showSolution ? `<div class="rv-solution">
        <p class="story">${esc(S.story)}</p>
        <h3>How you could have worked it out</h3>
        <ol>${S.steps.map(st => `<li><p>${esc(st.text)}</p><span class="chips">${st.cards.map(id => {
          const card = (S.file || []).find(x => x.id === id);
          return card ? `<button type="button" class="chip" data-open="${esc(id)}">${icon(card.type)}${esc(card.title)}${card.heldBy ? `<small>${esc(card.heldBy)}</small>` : ""}</button>` : "";
        }).join("")}</span></li>`).join("")}</ol></div>` : ""}`;
    }
    const html = `<div class="rv">
      <p class="kicker">Case No. ${c.no} · ${esc(c.title)}</p>
      <h2>${done ? (v.who && v.who.right ? "Case solved" : "The truth comes out") : "The accusation"}</h2>
      <div class="rv-row">${cards}</div>${tail}</div>
      ${done ? `<button type="button" class="rv-close" data-rv="close" aria-label="Close">×</button>` : ""}`;
    if (box.dataset.sig !== html) {
      box.dataset.sig = html;
      box.innerHTML = html;
    }
  }
  // "100 points, minus 20 for 2 leads and 5 for 1 hint." (nothing when nothing was spent)
  function costLine() {
    const r = S.report || {}, c = r.costs || {};
    const bits = [];
    if (c.leads) bits.push(`${c.leads} for ${r.leads} lead${r.leads === 1 ? "" : "s"}`);
    if (c.hints) bits.push(`${c.hints} for ${r.hints} hint${r.hints === 1 ? "" : "s"}`);
    if (c.check) bits.push(`${c.check} for the theory check`);
    if (!bits.length) return "";
    return `${S.raw} points, minus ${bits.length > 1 ? bits.slice(0, -1).join(", ") + " and " + bits[bits.length - 1] : bits[0]}. `;
  }

  // The detective report: who held what, which key cards never made the board, and who called it first.
  function reportHtml() {
    const r = S.report;
    if (!r || !r.people) return "";
    const mark = v => v == null ? `<span class="h none">·</span>` : v ? `<span class="h yes">✓</span>` : `<span class="h no">✗</span>`;
    return `<div class="rv-report">
      <h3>Detective report</h3>
      ${r.called ? `<p class="called"><b>${esc(r.called.name)}</b> suspected the culprit first, ${clock(r.called.secs)} in.</p>` : ""}
      <table><thead><tr><th>Detective</th><th title="Key evidence they were dealt">Key cards</th><th title="Of their key cards, how many reached the board">Pinned</th><th title="Their own hunch: who, how, why">Hunch</th></tr></thead>
      <tbody>${r.people.map(p => `<tr><td><span class="dot" style="--pc:${FX.color(p.seat)}"></span>${esc(p.name)}</td>
        <td>${p.keys} of ${p.cards}</td><td>${p.keysPinned}/${p.keys}</td><td>${mark(p.hunch.who)}${mark(p.hunch.how)}${mark(p.hunch.why)}</td></tr>`).join("")}</tbody></table>
      ${r.missed.length ? `<p class="missed">Key evidence that never made the board: ${r.missed.map(m => `<button type="button" class="chip" data-open="${esc(m.id)}">${esc(m.title)}<small>${esc(m.by)}</small></button>`).join(" ")}</p>`
        : `<p class="missed">Every piece of key evidence made it to the board.</p>`}
    </div>`;
  }

  $("reveal").addEventListener("click", ev => {
    const b = ev.target.closest("[data-rv]");
    if (!b) return;
    const what = b.dataset.rv;
    if (what === "solution") { showSolution = !showSolution; drawReveal(); }
    else if (what === "file" || what === "close") {
      revealClosed = S.case.id + S.phase;
      drawReveal();
      if (what === "file") setTab("hand");
    } else if (what === "shelf") api.send("new_game", { options: { case: "next", board: S.options.board } });
  });

  function soundsForReveal() {
    if (S.phase === "reveal" && S.step !== lastStep) {
      const k = ["who", "how", "why"][S.step - 1];
      if (k && S.verdict && S.verdict[k]) FX.sound(S.verdict[k].right ? "chime" : "buzz");
      else FX.sound("tick");
    }
    if (S.phase === "done" && lastPhase === "reveal") {
      const v = S.verdict || {};
      if (v.why) FX.sound(v.why.right ? "chime" : "buzz");
      if ((S.score || 0) >= 75) FX.confetti();
      const n = $("rvNum");
      if (n) FX.countUp(n, 0, S.score, x => String(Math.round(x)), 900);
    }
    lastStep = S.step;
    lastPhase = S.phase;
  }

  // ---- The shelf --------------------------------------------------------------------------
  function drawShelf(s) {
    const box = $("shelf");
    const shelf = s.shelf || [];
    const leader = s.isHost;
    const seated = s.players.filter(p => p.role === "player").length;
    const sig = JSON.stringify([shelf, leader, boardSize, seated]);
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    const solved = shelf.filter(c => c.best != null).length;
    box.innerHTML = `
      <div class="cf-shelf-head">
        <h1>ACE <span>Case Files</span></h1>
        <p>Everyone gets different evidence. Talk it through, pin what matters, and accuse together.
          ${solved ? `You've cracked ${solved} of ${shelf.length}.` : ""} ${leader ? "Pick a case to open it for everyone." : "The leader picks the case."}</p>
        ${leader ? `<div class="cf-size" role="radiogroup" aria-label="Board size">
          ${[["tight", "Tight board", "Fewer pins, more talking"], ["normal", "Normal board", "Room for about 4 in 10 cards"], ["open", "Open board", "Every card fits"]]
            .map(([v, l, t]) => `<button type="button" role="radio" aria-checked="${boardSize === v}" data-size="${v}" title="${t}">${l}</button>`).join("")}</div>` : ""}
      </div>
      <ol class="cf-files">${shelf.map(c => `
        <li><button type="button" class="cf-file${c.best != null ? " solved" : ""}" data-case="${esc(c.id)}" style="--cc:${esc(c.colour)}"${leader ? "" : " disabled"}>
          <span class="tab">No. ${c.no}</span>
          <b>${esc(c.title)}</b>
          <span class="cf-tagline">${esc(c.tagline)}</span>
          <span class="meta"><span class="diff" title="Difficulty">${[1, 2, 3].map(n => `<i class="${n <= c.difficulty ? "on" : ""}"></i>`).join("")}</span>
            <span>${["", "Easy", "Medium", "Hard"][c.difficulty] || ""} · about ${c.minutes} min</span></span>
          ${c.best != null ? `<span class="best">${"★".repeat(c.stars || 0)}${"☆".repeat(3 - (c.stars || 0))} <small>best ${c.best}</small></span>` : ""}
        </button></li>`).join("")}</ol>`;
  }
  $("shelf").addEventListener("click", ev => {
    const size = ev.target.closest("[data-size]");
    if (size) { boardSize = size.dataset.size; S && drawShelf(S); return; }
    const f = ev.target.closest("[data-case]");
    if (f && !f.disabled) api.send("start", { options: { case: f.dataset.case, board: boardSize } });
  });

  // ---- Private notes -------------------------------------------------------------------------
  let notesFor = "";
  $("myNotes").addEventListener("input", () => {
    if (notesFor) try { localStorage.setItem("ace-case-notes-" + notesFor, $("myNotes").value.slice(0, 5000)); } catch (e) { /* storage full: fine */ }
  });

  // ---- Render from the room -----------------------------------------------------------------
  function render(s, a) {
    S = s; api = a;
    if (!liveHooked && a.socket) {
      liveHooked = true;
      a.socket.on("live", m => { if (m && m.type === "ping" && S && S.board) showPing(m); });
    }
    recvAt = Date.now();
    elapsedAt = s.elapsed || 0;
    running = !!s.running;
    if (s.options && s.options.board && !drawShelf.set) { drawShelf.set = true; boardSize = s.options.board; }

    const playing = !!(s.started && s.case);
    $("shelf").hidden = playing;
    $("desk").hidden = !playing;
    document.body.classList.toggle("cf-playing", playing);
    if (!playing) {
      viewing = null; drawViewer();
      $("brief").hidden = true; $("reveal").hidden = true;
      lastBoard = -1; lastStep = -1; lastPhase = ""; lastReady = 0; showSolution = false;
      tying = ""; noteEdit = null; $("noteBox").hidden = true; drag = null;
      drawShelf(s);
      a.status("ACE Case Files", s.over ? s.result : "Pick a case from the shelf");
      a.hint("");
      return;
    }
    if (notesFor !== s.case.id) {                     // private notes are per case, kept in this browser only
      notesFor = s.case.id;
      $("myNotes").value = localStorage.getItem("ace-case-notes-" + s.case.id) || "";
    }
    drawBar();
    drawHand();
    drawBoard();
    drawNotes();
    drawViewer();
    if (s.phase === "investigating" && briefSeen !== s.case.id) { briefSeen = s.case.id; openBrief(); }
    if (s.phase !== "investigating") $("brief").hidden = true;
    if (s.phase === "reveal" && viewing) { viewing = null; drawViewer(); }
    drawReveal();
    soundsForReveal();
    // The big status words drive the host's voice lines (voice/lines.json "on" patterns), so the reveal and the
    // result each get their own words instead of "Case No. N" the whole way through.
    const v = s.verdict || {};
    const main = s.phase === "reveal" ? "The accusation" : s.phase === "done"
      ? (v.who && v.who.right ? ((s.score || 0) >= 100 ? "Case closed" : "Culprit caught") : "Case unsolved") : `Case No. ${s.case.no}`;
    a.status(main, s.over ? s.result : s.case.title, s.over ? "win" : "");
    a.hint("");
  }

  AceRoom.start({
    game: "case",
    title: "ACE Case Files",
    blurb: "A co-op detective game. Everyone holds different evidence: witness statements, camera stills, receipts and texts. Talk it through, pin what matters to the board, and accuse together: who, how and why.",
    players: "1 to 8 detectives. Best with 3 to 5 on a call.",
    options: [
      { key: "board", label: "Board", choices: [["normal", "Normal board"], ["tight", "Tight board (harder)"], ["open", "Open board (every card fits)"]] },
      { key: "case", label: "Case", choices: [["next", "Next case we haven't solved"]] },
    ],
    lobbyText: (s, text) => s.isHost ? "Pick a case from the shelf, or press Start game for the next unsolved one." : text,
    myTurn: () => false,
    iWon: s => (s.score || 0) >= 75,
    rules: `<ol>
      <li>Everyone works the same case <b>together</b>. You win or lose as a team.</li>
      <li>Each detective is dealt different evidence that <b>only they can see</b>: witness statements, camera stills, receipts, phone messages, logs and reports. Read yours out and talk it through on the call.</li>
      <li><b>Pin</b> a card to the board to show it to everyone. The board only has so much room, so pin the ones that matter. Tap a board card and press <b>Point everyone at this</b> to make it flash on everyone's screen.</li>
      <li>Drag cards about the board and <b>tie red string</b> between cards that connect (tap a card, Tie red string, tap the other). <b>Timeline</b> lines up every clock time you can see. <b>Find</b> lights up every card mentioning a name, time or word.</li>
      <li><b>Leads &amp; hints</b>: sealed leads are extra evidence (−10, not every lead helps). The chief's hints name the cards behind one step of the solution (−5). Once per case you can check your theory: how many of who, how and why are right, not which (−10).</li>
      <li>Switch the notebook to <b>My hunch</b> to mark what you think in your own colour, without touching the team pick.</li>
      <li>The accusation is shared: tap a suspect, a how and a why (× rules one out). When everyone presses <b>Ready</b>, it's made. 50 points for who, 25 for how, 25 for why. Then see what really happened, and how you could have worked it out.</li>
    </ol>`,
    render,
  });
})();
