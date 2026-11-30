// ACE Case Files, online. A co-op detective game: the server (server/games/casefiles.py) deals each player
// their own evidence and keeps the answer. This page draws the desk: your evidence on the left, the shared
// cork board in the middle, the shared accusation on the right, a big viewer for reading a card, the case
// briefing, and the reveal with the full solution.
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
    return `<button type="button" class="mini mini-${esc(c.type)}${extra.pinned ? " is-pinned" : ""}" data-card="${esc(c.id)}" data-list="${extra.list}" style="--pc:${pc}">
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

  function drawBoard() {
    const box = $("board");
    const html = S.board.map((c, i) => mini(c, { list: "board" }).replace('class="mini', `data-i="${i % 7}" class="mini`)).join("");
    if (box.dataset.sig !== html) {
      box.dataset.sig = html;
      box.innerHTML = html;
    }
    $("slots").innerHTML = S.limit >= 99 ? "" : `<b>${S.used}</b>/${S.limit} pinned`;
    $("slots").classList.toggle("full", S.used >= S.limit);
    $("tabBoard").textContent = S.board.length;
    if (lastBoard >= 0 && S.board.length > lastBoard) FX.sound("flip");
    lastBoard = S.board.length;
    // Leads
    const opened = S.leads.filter(l => l.opened).length;
    $("leadsBtn").textContent = `Leads ${opened}/${S.leads.length}`;
    $("leadsBtn").hidden = !S.leads.length;
    const can = S.phase === "investigating" && S.mySeat != null;
    $("leads").innerHTML = `<p class="small">Sealed leads you can follow up. Each one opened costs the team ${S.leadCost} points, and not every lead helps.</p>`
      + S.leads.map(l => `<div class="lead${l.opened ? " open" : ""}"><span class="env" aria-hidden="true"></span><b>${esc(l.title)}</b>
        ${l.opened ? `<small>Opened by ${esc(l.by)}</small>` : can ? `<button type="button" class="btn${leadArm === l.id ? " danger" : ""}" data-lead="${esc(l.id)}">${leadArm === l.id ? "Tap again to open" : `Open (−${S.leadCost})`}</button>` : `<small>Sealed</small>`}</div>`).join("");
  }

  function drawNotes() {
    const c = S.case;
    const can = S.phase === "investigating" && S.mySeat != null;
    const part = (key, label, items, face) => {
      const pick = S.picks[key], out = S.crossed[key] || [];
      const by = S.pickBy[key];
      return `<div class="nb-part nb-${key}"><h3>${label}${pick && by ? `<small>picked by ${esc(by)}</small>` : ""}</h3>
        <div class="nb-items">${items.map((it, i) => `<div class="nb-item${pick === it.id ? " on" : ""}${out.includes(it.id) ? " out" : ""}">
          <button type="button" class="nb-pick" data-part="${key}" data-v="${esc(it.id)}"${can ? "" : " disabled"} title="${esc(it.about || it.text || "")}">
            ${face ? `<span class="face" style="--c:${SUS[i % SUS.length]}">${esc(initials(it.name))}</span><span class="nm"><b>${esc(it.name)}</b><small>${esc(it.role)}</small></span>` : `<span class="tx">${esc(it.text)}</span>`}
          </button>${can ? `<button type="button" class="nb-x" data-part="${key}" data-x="${esc(it.id)}" aria-label="Rule out">×</button>` : ""}</div>`).join("")}</div></div>`;
    };
    const html = part("who", "Who", c.suspects, true) + part("how", "How", c.how) + part("why", "Why", c.why);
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
      btns.push(`<button type="button" class="btn primary" data-do="ping">Point everyone at this</button>`);
    }
    let where = "";
    if (viewing.list === "hand") where = card.pinned ? "Yours · on the board" : "Yours · only you can see it";
    else if (viewing.list === "board") where = card.on === "case" ? "Case file · everyone has it" : card.on === "lead" ? `Lead opened by ${card.by}` : `Pinned by ${card.by}`;
    else where = card.lead ? `Lead: ${card.lead}` : `${card.heldBy ? `Held by ${card.heldBy}` : "On the board from the start"}${card.key ? " · key evidence" : ""}`;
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
  });
  document.addEventListener("keydown", ev => {
    if (!$("viewer").hidden) {
      if (ev.key === "Escape") { viewing = null; drawViewer(); ev.stopPropagation(); }
      else if (ev.key === "ArrowLeft") $("viewer").querySelector('[data-do="prev"]')?.click();
      else if (ev.key === "ArrowRight") $("viewer").querySelector('[data-do="next"]')?.click();
    } else if (ev.key === "Escape" && !$("brief").hidden) { closeBrief(); }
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
    const m = ev.target.closest(".mini[data-card]");
    if (m && !m.closest(".cf-reveal")) { openCard(m.dataset.card, m.dataset.list); return; }
    const chip = ev.target.closest("[data-open]");
    if (chip) { openCard(chip.dataset.open, "file"); return; }
    const pick = ev.target.closest(".nb-pick");
    if (pick && !pick.disabled) {
      const item = pick.closest(".nb-item");
      const part = pick.dataset.part;
      api.send("pick", { part, value: item.classList.contains("on") ? null : pick.dataset.v });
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
        leadTimer = setTimeout(() => { leadArm = ""; if (S && S.case) drawBoard(); }, 3000);
        drawBoard();
      } else {
        leadArm = "";
        api.send("lead", { lead: lead.dataset.lead }).then(ok => { if (ok) FX.sound("flip"); });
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
          <li>Pin the cards that matter to the board so everyone can read them. It only has room for <b>${S.limit >= 99 ? "every card" : S.limit}</b>, so choose.</li>
          <li>Stuck? Open a sealed lead, at ${S.leadCost} points each.</li>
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
        <p>${leads ? `${S.raw} points, minus ${leads * S.leadCost} for ${leads} lead${leads === 1 ? "" : "s"}. ` : ""}Solved in ${clock(S.secs)}.</p>
        <span class="closed ${v.who && v.who.right ? "" : "fail"}">${v.who && v.who.right ? (S.score >= 100 ? "Case closed" : "Culprit caught") : "Case unsolved"}</span>
      </div>
      <div class="rv-actions">
        <button type="button" class="btn primary" data-rv="solution">${showSolution ? "Hide the solution" : "What really happened"}</button>
        <button type="button" class="btn" data-rv="file">Look through the whole file</button>
        ${S.isHost ? `<button type="button" class="btn" data-rv="shelf">Pick another case</button>` : `<span class="muted small">The leader picks the next case.</span>`}
      </div>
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
      drawShelf(s);
      a.status("ACE Case Files", s.over ? s.result : "Pick a case from the shelf");
      a.hint("");
      return;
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
    a.status(`Case No. ${s.case.no}`, s.over ? s.result : s.case.title, s.over ? "win" : "");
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
      <li><b>Leads</b> are sealed extra evidence. Anyone can open one, but it costs the team 10 points and not every lead helps.</li>
      <li>The accusation is shared: tap a suspect, a how and a why (× rules one out). When everyone presses <b>Ready</b>, it's made. 50 points for who, 25 for how, 25 for why. Then see what really happened, and how you could have worked it out.</li>
    </ol>`,
    render,
  });
})();
