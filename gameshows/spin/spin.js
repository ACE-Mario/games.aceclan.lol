// ACE Spin & Solve: the wheel game show. A lit puzzle board up top, the wheel and the letter
// keys in the middle, contestant desks along the bottom. The server (server/games/spin.py)
// picks where the wheel lands; every screen animates the same spin from that.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const FX = window.AceFX;
  const SH = window.AceShow || null;           // the Game Show kit (shared/showtime.js), if the page has it
  const sfx = (name, fallback) => {
    if (SH && SH.sound) { try { SH.sound(name); return; } catch { /* fall back */ } }
    if (fallback) FX.sound(fallback);
  };
  const fmt = n => Number(n || 0).toLocaleString("en-GB");
  const VOWELS = "AEIOU";
  const COLORS = ["#c8434f", "#d9a53a", "#3f6fd1", "#2f9e6a", "#7d55c9", "#c9722f", "#c25a8a", "#2a9aa8"];
  const WEDGE = 15;

  let api = null, S = null;

  // ---- The wheel ----------------------------------------------------------------------------
  let wheelBuilt = "", rot = 0, spinSeen = 0, rotor = null, flapper = null, lastPeg = 0;

  function polar(r, deg) {
    const a = (deg - 90) * Math.PI / 180;
    return [+(r * Math.cos(a)).toFixed(2), +(r * Math.sin(a)).toFixed(2)];
  }
  function wedgeLook(w, i) {
    if (w === "BANKRUPT") return { fill: "#111", ink: "#fff", label: "BANKRUPT", kind: "bk" };
    if (w === "LOSE") return { fill: "#f4f1ea", ink: "#1d1626", label: "LOSE A TURN", kind: "lose" };
    if (w === "ACE") return { fill: "url(#ssGold)", ink: "#3b2604", label: "ACE", kind: "ace" };
    if (w === "2500") return { fill: "url(#ssSilver)", ink: "#1d1626", label: w, kind: "top" };
    return { fill: COLORS[i % COLORS.length], ink: "#fff", label: w, kind: "cash" };
  }
  function buildWheel(wheel) {
    const key = wheel.join(",");
    if (wheelBuilt === key) return;
    wheelBuilt = key;
    const n = wheel.length;
    let g = "";
    wheel.forEach((w, i) => {
      const L = wedgeLook(w, i);
      const a0 = (i - 0.5) * WEDGE, a1 = (i + 0.5) * WEDGE;
      const [x0, y0] = polar(100, a0), [x1, y1] = polar(100, a1);
      g += `<path class="wd wd-${L.kind}" d="M0 0L${x0} ${y0}A100 100 0 0 1 ${x1} ${y1}Z" fill="${L.fill}"/>`;
      let text = "";
      if (L.kind === "bk" || L.kind === "lose") {
        text = `<text class="wl wl-word" x="0" y="0" transform="rotate(${i * WEDGE}) translate(0 -58) rotate(90)" fill="${L.ink}">${L.label}</text>`;
      } else if (L.kind === "ace") {
        text = `<g transform="rotate(${i * WEDGE})" fill="${L.ink}"><text class="wl wl-ace" y="-80">A</text><text class="wl wl-ace" y="-69">C</text><text class="wl wl-ace" y="-58">E</text>` +
          `<text class="wl wl-mini" y="-46">1000</text></g>`;
      } else {
        const chars = [...L.label];
        const step = chars.length > 3 ? 12 : 13;
        text = `<g transform="rotate(${i * WEDGE})" fill="${L.ink}">` +
          chars.map((c, k) => `<text class="wl" y="${-82 + k * step}">${c}</text>`).join("") + "</g>";
      }
      g += text;
    });
    let pegs = "";
    for (let i = 0; i < n; i++) {
      const [x, y] = polar(95.5, (i - 0.5) * WEDGE);
      pegs += `<circle class="peg" cx="${x}" cy="${y}" r="1.9"/>`;
    }
    $("wheel").innerHTML = `
      <svg class="ss-wheel-svg" viewBox="-118 -122 236 240" aria-hidden="true">
        <defs>
          <linearGradient id="ssGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset=".45" stop-color="#e0b64a"/><stop offset="1" stop-color="#a8761b"/></linearGradient>
          <linearGradient id="ssSilver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#c9d1df"/><stop offset="1" stop-color="#8d97aa"/></linearGradient>
          <radialGradient id="ssShine" cx=".5" cy=".5" r=".5"><stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/></radialGradient>
          <radialGradient id="ssHub" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#fff6d0"/><stop offset=".5" stop-color="#e0b64a"/><stop offset="1" stop-color="#7a5310"/></radialGradient>
        </defs>
        <circle r="112" class="rim-glow"/>
        <circle r="106" class="rim"/>
        ${Array.from({ length: 36 }, (_, k) => { const [x, y] = polar(109, k * 10); return `<circle class="bulb" style="--d:${(k % 6) * 0.18}s" cx="${x}" cy="${y}" r="2"/>`; }).join("")}
        <g id="rotor">${g}<circle r="100" fill="url(#ssShine)" pointer-events="none"/>${pegs}</g>
        <circle r="19" fill="url(#ssHub)" stroke="#5b3a08" stroke-width="1.2"/>
        <text class="hub-text" y="4.5">ACE</text>
        <g id="flapper" class="flapper"><path d="M-7 -121 L7 -121 L0 -96 Z"/></g>
      </svg>`;
    rotor = $("rotor");
    flapper = $("flapper");
    paintRot();
  }
  function paintRot() {
    if (rotor) rotor.setAttribute("transform", `rotate(${rot.toFixed(2)})`);
  }
  function targetFor(spin) {
    return ((-(spin.wedge - 0.5 + spin.offset) * WEDGE) % 360 + 360) % 360;
  }
  function runSpin(spin) {
    spinSeen = spin.n;
    const target = targetFor(spin);
    const left = spin.seconds - 0.45 - spin.age;
    const cur = ((rot % 360) + 360) % 360;
    if (left <= 0.3) {                         // joined late: just show where it landed
      rot = rot - cur + target;
      paintRot();
      return;
    }
    const turns = Math.round(3 + spin.power * 4);
    const delta = ((target - cur) % 360 + 360) % 360 + turns * 360;
    const from = rot, dur = left * 1000, t0 = performance.now();
    lastPeg = Math.floor((from + WEDGE / 2) / WEDGE);
    $("landed").hidden = true;
    const step = now => {
      const u = Math.min(1, (now - t0) / dur);
      const eased = 1 - Math.pow(1 - u, 3.2);          // friction: fast off the hand, slow crawl at the end
      rot = from + delta * eased;
      paintRot();
      const peg = Math.floor((rot + WEDGE / 2) / WEDGE);
      if (peg !== lastPeg) {
        lastPeg = peg;
        kickFlapper(u);
      }
      if (u < 1) requestAnimationFrame(step);
      else {
        flapper.style.transform = "";
        landedPop(spin);
      }
    };
    requestAnimationFrame(step);
  }
  let tickAt = 0;
  function kickFlapper(u) {
    const now = performance.now();
    if (now - tickAt > 45) { sfx("wheel", "tick"); tickAt = now; }
    flapper.style.transition = "none";
    flapper.style.transform = `rotate(${u < 0.8 ? -14 : -22}deg)`;
    requestAnimationFrame(() => {
      flapper.style.transition = `transform ${u < 0.8 ? 0.06 : 0.16}s ease-out`;
      flapper.style.transform = "";
    });
  }
  function landedPop(spin) {
    const w = S && S.wheel ? S.wheel[spin.wedge] : "";
    const box = $("landed");
    box.className = "ss-landed";
    if (w === "BANKRUPT") { box.textContent = "BANKRUPT!"; box.classList.add("bk"); sfx("wrong", "lose"); }
    else if (w === "LOSE") { box.textContent = "Lose a turn"; box.classList.add("lose"); sfx("buzzer", "buzz"); }
    else {
      let v = w === "ACE" ? (S.aceValue || 1000) : +w;
      if (spin.seat == null && S.speed) v += S.speedBonus || 1000;     // the host's speed-up spin pays 1,000 more
      box.textContent = fmt(v);
      if (w === "ACE" || w === "2500") box.classList.add("big");
      sfx("reveal", "ding");
    }
    box.hidden = false;
    clearTimeout(landedPop.t);
    landedPop.t = setTimeout(() => { box.hidden = true; }, 2600);
  }

  // Hold Spin to wind up: a power meter swings while you hold, letting go spins.
  let charge = null;
  function startCharge(btn) {
    if (charge) return;
    const t0 = performance.now();
    charge = { t0, power: 0.5, raf: 0, btn };
    btn.classList.add("charging");
    const base = rot;
    const step = now => {
      if (!charge) return;
      const p = 0.5 - 0.5 * Math.cos((now - t0) / 1300 * Math.PI * 2);
      charge.power = 0.15 + p * 0.85;
      btn.style.setProperty("--pw", (charge.power * 100).toFixed(0) + "%");
      rot = base - charge.power * 9;                      // the wheel rocks back as you wind up
      paintRot();
      charge.raf = requestAnimationFrame(step);
    };
    charge.raf = requestAnimationFrame(step);
    charge.base = base;
  }
  function releaseCharge(go) {
    if (!charge) return;
    const c = charge;
    charge = null;
    cancelAnimationFrame(c.raf);
    c.btn.classList.remove("charging");
    rot = c.base;
    paintRot();
    if (go) api.send("spin", { power: c.power });
  }

  // ---- The puzzle board ------------------------------------------------------------------------
  let boardKey = "", tiles = [], shownMask = "", revealQ = [];

  function wrap(text, cols) {
    const rows = [];
    let cur = null;
    text.split(" ").forEach(w => {
      if (cur === null) cur = w;
      else if (cur.length + 1 + w.length <= cols) cur += " " + w;
      else { rows.push(cur); cur = w; }
    });
    if (cur !== null) rows.push(cur);
    return rows;
  }
  function buildBoard(mask, cols, nrows) {
    const key = mask ? mask.replace(/[A-Z_]/g, "x") + "|" + (S.cat || "") + "|" + S.round + "|" + S.phase.slice(0, 4) : "empty";
    if (key === boardKey) return false;
    boardKey = key;
    const grid = $("board");
    grid.style.setProperty("--cols", cols);
    grid.innerHTML = "";
    tiles = [];
    shownMask = "";
    const cells = Array.from({ length: nrows }, () => Array(cols).fill(-1));
    if (mask) {
      const rows = wrap(mask, cols);
      const top = rows.length <= 2 ? 1 : 0;
      let idx = 0;
      rows.forEach((r, ri) => {
        const left = Math.floor((cols - r.length) / 2);
        for (let k = 0; k < r.length; k++) cells[top + ri][left + k] = r[k] === " " ? -1 : idx + k;
        idx += r.length + 1;
      });
    }
    cells.forEach((row, ri) => row.forEach((pi, ci) => {
      const t = document.createElement("div");
      const corner = (ri === 0 || ri === nrows - 1) && (ci === 0 || ci === cols - 1);
      t.className = "tile" + (pi < 0 ? (corner ? " corner" : " off") : " on");
      if (pi >= 0) {
        t.innerHTML = "<span></span>";
        tiles[pi] = t;
      }
      grid.appendChild(t);
    }));
    return true;
  }
  function paintBoard(mask, animate) {
    if (!mask) return;
    const prev = shownMask;
    shownMask = mask;
    const fresh = [];
    for (let i = 0; i < mask.length; i++) {
      const t = tiles[i];
      if (!t) continue;
      const ch = mask[i];
      const was = prev ? prev[i] : "_";
      if (ch === "_") {
        t.classList.remove("open", "lit");
        t.firstChild.textContent = "";
        continue;
      }
      if (/[A-Z]/.test(ch) && was === "_" && animate) {
        fresh.push(i);
        continue;
      }
      if (/[A-Z]/.test(ch) && !t.classList.contains("open") && !t.classList.contains("lit")) {
        t.classList.add("open");
        t.firstChild.textContent = ch;
      } else if (!/[A-Z]/.test(ch)) {
        t.classList.add("open", "punct");
        t.firstChild.textContent = ch;
      }
    }
    if (!fresh.length) return;
    if (animate === "fast") {
      fresh.forEach((i, k) => setTimeout(() => flipOpen(i, mask[i]), k * 45));
      return;
    }
    if (animate === "toss") {
      fresh.forEach(i => { flipOpen(i, mask[i]); });
      FX.sound("flick");
      return;
    }
    // A called letter: each tile lights up in turn with a ding, then turns over.
    fresh.forEach((i, k) => {
      const t = tiles[i];
      revealQ.push(setTimeout(() => {
        t.classList.add("lit");
        sfx("ding", "ding");
      }, k * 560));
      revealQ.push(setTimeout(() => flipOpen(i, mask[i]), k * 560 + 520));
    });
  }
  function flipOpen(i, ch) {
    const t = tiles[i];
    if (!t) return;
    t.classList.remove("lit");
    t.classList.add("open", "flip");
    t.firstChild.textContent = ch;
    setTimeout(() => t.classList.remove("flip"), 500);
  }

  // ---- Letter keys ------------------------------------------------------------------------------
  let buyMode = false, bonusPick = [];
  function buildKeys() {
    const k = $("keys");
    if (k.childElementCount) return;
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").forEach(L => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "key" + (VOWELS.includes(L) ? " vowel" : "");
      b.textContent = L;
      b.dataset.l = L;
      b.addEventListener("click", () => pressLetter(L));
      k.appendChild(b);
    });
  }
  function keyMode(s) {
    const mine = s.mySeat != null && s.turn === s.mySeat;
    if (!api.inGame || !mine) return null;
    if (s.phase === "call") return "consonant";
    if (s.phase === "speedcall") return "any";
    if (s.phase === "turn" && buyMode) return "vowel";
    if (s.phase === "bonuspick" && s.bonus && s.bonus.seat === s.mySeat) return "bonus";
    return null;
  }
  function paintKeys(s) {
    const mode = keyMode(s);
    const called = new Set(s.called || []);
    $("keys").dataset.mode = mode || "";
    $("keys").querySelectorAll(".key").forEach(b => {
      const L = b.dataset.l, v = VOWELS.includes(L);
      const used = called.has(L);
      const given = s.phase && s.phase.startsWith("bonus") && s.given && s.given.includes(L);
      b.classList.toggle("used", used && !given);
      b.classList.toggle("given", !!given);
      b.classList.toggle("picked", mode === "bonus" && bonusPick.includes(L));
      let ok = false;
      if (mode === "consonant") ok = !v && !used;
      else if (mode === "vowel") ok = v && !used;
      else if (mode === "bonus") ok = !given;
      else if (mode === "any") ok = !used;
      b.disabled = !ok;
    });
  }
  function pressLetter(L) {
    const s = S;
    const mode = keyMode(s);
    if (mode === "consonant" && !VOWELS.includes(L)) { api.send("call", { letter: L }); return; }
    if (mode === "vowel" && VOWELS.includes(L)) { buyMode = false; api.send("buy", { letter: L }); return; }
    if (mode === "any") { api.send("speed_call", { letter: L }); return; }
    if (mode === "bonus") {
      if (bonusPick.includes(L)) bonusPick = bonusPick.filter(x => x !== L);
      else {
        const v = VOWELS.includes(L);
        const kind = bonusPick.filter(x => VOWELS.includes(x) === v);
        if (v && kind.length >= 1) bonusPick = bonusPick.filter(x => !VOWELS.includes(x));
        if (!v && kind.length >= 3) return api.error("You've picked 3 consonants. Tap one to drop it.");
        bonusPick.push(L);
      }
      FX.sound("flick");
      render(S, api);
    }
  }
  document.addEventListener("keydown", e => {
    if (!S || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    const L = e.key.length === 1 ? e.key.toUpperCase() : "";
    if (/^[A-Z]$/.test(L) && keyMode(S)) {
      const b = $("keys").querySelector(`[data-l="${L}"]`);
      if (b && !b.disabled) { e.preventDefault(); pressLetter(L); }
    } else if (e.key === " " && $("spinBtn") && !$("spinBtn").disabled) {
      e.preventDefault();
      if (!e.repeat) startCharge($("spinBtn"));
    }
  });
  document.addEventListener("keyup", e => {
    if (e.key === " " && charge) releaseCharge(true);
  });

  // ---- Moves ----------------------------------------------------------------------------------
  function button(id, text, cls, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "btn " + (cls || "");
    b.innerHTML = text;
    if (fn) b.addEventListener("click", fn);
    return b;
  }
  let movesKey = "";
  function paintMoves(s) {
    const box = $("moves");
    const mine = s.mySeat != null && s.turn === s.mySeat;
    const me = s.mySeat;
    const t = s.toss;
    let key = [s.phase, mine, buyMode, s.canSpin, me != null && s.bank ? s.bank[me] >= s.vowelCost : 0,
      t ? [t.buzz, t.out.join(), t.done].join() : "", bonusPick.join(""), api.inGame].join("|");
    let solveOpen = false;
    const vowelsLeft = [...VOWELS].some(v => !(s.called || []).includes(v));
    if (api.inGame) {
      if (s.phase === "toss" && me != null) solveOpen = t.buzz === me;
      if (mine && (s.phase === "solving" || s.phase === "bonussolve" || s.phase === "speedsolve")) solveOpen = true;
    }
    $("solveForm").hidden = !solveOpen;
    $("solveCancel").hidden = s.phase !== "solving";
    if (solveOpen && $("solveForm").dataset.open !== s.phase) {
      $("solveForm").dataset.open = s.phase;
      $("solveInput").value = "";
      setTimeout(() => $("solveInput").focus(), 30);
    }
    if (!solveOpen) $("solveForm").dataset.open = "";
    if (key === movesKey) return;
    movesKey = key;
    box.innerHTML = "";
    if (!api.inGame) return;
    if (s.phase === "toss" && me != null && !t.done && t.buzz == null) {
      const out = t.out.includes(me);
      const b = button("buzzBtn", out ? "Out this time" : "Buzz in!", "ss-buzz", () => { sfx("buzzer", "buzz"); api.send("buzz"); });
      b.disabled = out;
      box.appendChild(b);
      return;
    }
    if (!mine) return;
    if (s.phase === "speedsolve") {
      box.appendChild(button("passBtn", "Pass", "", () => api.send("speed_pass")));
      return;
    }
    if (s.phase === "turn") {
      if (buyMode) {
        box.appendChild(button("cancelBuy", "Back", "", () => { buyMode = false; render(S, api); }));
        return;
      }
      const spin = button("spinBtn", "<span>Spin</span><i class='pw'></i>", "primary ss-spin");
      spin.title = "Hold to wind up, let go to spin (or hold the space bar)";
      spin.disabled = !s.canSpin;
      spin.addEventListener("pointerdown", e => { if (!spin.disabled) { e.preventDefault(); spin.setPointerCapture(e.pointerId); startCharge(spin); } });
      spin.addEventListener("pointerup", () => releaseCharge(true));
      spin.addEventListener("pointercancel", () => releaseCharge(false));
      spin.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); api.send("spin", { power: 0.7 }); } });
      box.appendChild(spin);
      const buy = button("buyBtn", `Buy a vowel <small>${fmt(s.vowelCost)}</small>`, "", () => { buyMode = true; render(S, api); });
      buy.disabled = !(s.bank[me] >= s.vowelCost && vowelsLeft);
      box.appendChild(buy);
      box.appendChild(button("solveBtn", "Solve", "gold", () => api.send("solve_start")));
      return;
    }
    if (s.phase === "bonuspick" && s.bonus && s.bonus.seat === me) {
      const c = bonusPick.filter(x => !VOWELS.includes(x)).length, v = bonusPick.filter(x => VOWELS.includes(x)).length;
      const chips = document.createElement("div");
      chips.className = "ss-chips";
      for (let i = 0; i < 4; i++) {
        const ch = document.createElement("b");
        const list = i < 3 ? bonusPick.filter(x => !VOWELS.includes(x)) : bonusPick.filter(x => VOWELS.includes(x));
        ch.textContent = (i < 3 ? list[i] : list[0]) || (i < 3 ? "?" : "V");
        ch.className = ch.textContent.length === 1 && /[A-Z]/.test(ch.textContent) && ch.textContent !== "V" ? "on" : "";
        chips.appendChild(ch);
      }
      box.appendChild(chips);
      const go = button("lockBtn", "Lock in", "primary", () => api.send("bonus_letters", { letters: bonusPick.join("") }));
      go.disabled = !(c === 3 && v === 1);
      box.appendChild(go);
    }
  }

  // ---- Desks ----------------------------------------------------------------------------------
  let flashSeen = null;
  function paintDesks(s) {
    const ol = $("desks");
    if (ol.childElementCount !== s.seats.length) {
      ol.innerHTML = "";
      s.seats.forEach((p, i) => {
        const li = document.createElement("li");
        li.className = "desk";
        li.style.setProperty("--av", FX.color(i));
        li.innerHTML = `<div class="desk-top"></div><div class="desk-name"></div><div class="desk-bank"></div><div class="desk-total"></div>`;
        li.querySelector(".desk-top").appendChild(FX.avatar(p.name, i, "sm"));
        ol.appendChild(li);
      });
    }
    [...ol.children].forEach((li, i) => {
      const p = s.seats[i];
      const turn = api.inGame && s.phase !== "toss" && s.turn === i && !["roundend", "bonusend"].includes(s.phase);
      li.classList.toggle("turn", turn);
      li.classList.toggle("me", i === s.mySeat);
      li.classList.toggle("away", !p.online);
      li.classList.toggle("buzzed", !!(s.toss && s.toss.buzz === i));
      li.classList.toggle("out", !!(s.toss && s.toss.out.includes(i) && !s.toss.done));
      li.classList.toggle("bonus", !!(s.bonus && s.bonus.seat === i));
      li.classList.toggle("champ", !!(s.over && s.winners && s.winners.includes(i)));
      li.querySelector(".desk-name").textContent = p.name + (i === s.mySeat ? " (you)" : "");
      const bank = li.querySelector(".desk-bank");
      const nb = s.bank ? s.bank[i] : 0;
      if (bank.dataset.v !== String(nb)) {
        const old = +(bank.dataset.v || 0);
        bank.dataset.v = String(nb);
        if (nb > old) { FX.countUp(bank, old, nb, fmt, 600); FX.pulse(li, "gain"); }
        else bank.textContent = fmt(nb);
      }
      li.querySelector(".desk-total").textContent = "Total " + fmt(s.total ? s.total[i] : 0);
    });
    const f = s.flash;
    if (f && flashSeen !== null && f.n !== flashSeen) {
      const li = ol.children[f.seat];
      if (li) FX.pulse(li, f.kind === "bankrupt" ? "bust" : "shake");
      if (f.kind === "wrong") sfx("wrong", "buzz");
    }
    flashSeen = f ? f.n : 0;
  }

  // ---- Clock ----------------------------------------------------------------------------------
  let deadline = 0, clockLimit = 30, speedAt = 0;
  setInterval(() => {
    const soon = $("ssSoon");
    if (soon) {                                   // the round clock: shown in the last minute before the speed-up
      const left = Math.max(0, Math.ceil((speedAt - Date.now()) / 1000));
      soon.textContent = left <= 60 ? ` · speed-up in ${left}s` : "";
    }
    if (!deadline) return;
    const left = Math.max(0, (deadline - Date.now()) / 1000);
    $("clockNum").textContent = Math.ceil(left);
    const arc = $("clockArc");
    const frac = Math.min(1, left / clockLimit);
    arc.style.strokeDashoffset = String(97.4 * (1 - frac));
    $("clock").classList.toggle("low", left <= 5);
  }, 200);

  // ---- Overlays & status ------------------------------------------------------------------------
  let overlayKey = "";
  function paintOverlay(s) {
    const ov = $("boardOverlay");
    let key = "", html = "";
    if (s.phase === "roundend" && s.roundWin) {
      key = "r" + s.round;
      html = `<div class="ss-card"><small>Round ${s.round} solved</small><b>${api.esc(api.seatName(s.roundWin.seat))}</b><span>+${fmt(s.roundWin.won)}</span></div>`;
    } else if (s.phase === "bonusend" && s.bonus) {
      key = "b";
      const won = s.bonus.won;
      html = `<div class="ss-card envelope ${won ? "won" : ""}"><small>${won ? "Solved! The golden envelope holds" : "So close. The envelope held"}</small><b>${fmt(s.bonus.prize)}</b><span>${won ? "points for " + api.esc(api.seatName(s.bonus.seat)) : "points"}</span></div>`;
    }
    if (key === overlayKey) return;
    overlayKey = key;
    ov.hidden = !html;
    ov.innerHTML = html;
    if (key.startsWith("r")) { sfx("applause", "win"); }
    if (key === "b") {
      if (s.bonus.won) { FX.confetti(); sfx("fanfare", "win"); } else sfx("wrong", "lose");
    }
  }

  function setStatus(s) {
    const turnName = api.seatName(s.turn);
    const mine = s.mySeat != null && s.turn === s.mySeat;
    const you = name => (name === api.seatName(s.mySeat) && s.mySeat != null && s.turn === s.mySeat ? "You" : name);
    let main = "", sub = "", cls = "", note = "";
    switch (s.phase) {
      case "toss": {
        const t = s.toss;
        main = "Toss-up";
        if (t.done) sub = t.winner >= 0 ? `${api.seatName(t.winner)} got it!` : "Nobody got it.";
        else if (t.buzz != null) sub = t.buzz === s.mySeat ? "You buzzed! Type the answer." : `${api.seatName(t.buzz)} buzzed in…`;
        else sub = "Letters are appearing. Buzz in when you know it!";
        cls = "go";
        note = "Toss-ups are worth 1,000 and the winner starts the round. A wrong answer locks you out of this one.";
        break;
      }
      case "turn":
        main = mine ? "Your turn" : `${turnName}'s turn`;
        sub = mine ? (buyMode ? "Pick a vowel to buy." : s.canSpin ? "Spin the wheel, buy a vowel or solve." : "No more consonants: buy a vowel or solve.")
          : "Spinning, buying or solving…";
        cls = mine ? "go" : "";
        note = mine && s.canSpin ? "Hold Spin to wind it up (or hold the space bar). Let go to spin." : "";
        break;
      case "spinning":
        main = mine ? "You spun!" : `${turnName} spins…`;
        sub = "Round and round it goes…";
        break;
      case "call":
        main = mine ? "Call a consonant" : `${turnName} is calling a letter`;
        sub = `${fmt(s.wedge)} for every one on the board.`;
        cls = mine ? "go" : "";
        note = mine ? "Tap a letter, or type it." : "";
        break;
      case "solving":
        main = mine ? "Solve it!" : `${turnName} is solving…`;
        sub = mine ? "Type the whole puzzle. Spelling counts, spaces and punctuation don't." : "Fingers crossed.";
        cls = mine ? "go" : "";
        break;
      case "speedspin":
        main = "Speed-up!";
        sub = "The host spins one last time. Consonants will pay that plus 1,000.";
        cls = "go";
        break;
      case "speedcall":
        main = mine ? "Call a letter" : `${turnName} calls a letter`;
        sub = `Speed-up: ${fmt(s.speed && s.speed.value)} for every consonant. Vowels are free.`;
        cls = mine ? "go" : "";
        note = mine ? "Any letter, consonant or vowel. If it's there you get a few seconds to solve." : "";
        break;
      case "speedsolve":
        main = mine ? "Solve it now!" : `${turnName} has a go at solving…`;
        sub = mine ? "Type the puzzle, or pass if you don't know it." : `Speed-up: ${fmt(s.speed && s.speed.value)} a consonant.`;
        cls = mine ? "go" : "";
        break;
      case "roundend":
        main = s.roundWin ? `${you(api.seatName(s.roundWin.seat))} solved it!` : "Solved!";
        sub = s.round < s.rounds ? "Next round coming up." : "That's the last round.";
        cls = "win";
        break;
      case "bonuspick": {
        const me = s.bonus && s.bonus.seat === s.mySeat;
        main = "Bonus round";
        sub = me ? "R S T L N E are on the board. Pick 3 more consonants and a vowel." : `${api.seatName(s.bonus.seat)} is picking letters.`;
        cls = "win";
        break;
      }
      case "bonussolve": {
        const me = s.bonus && s.bonus.seat === s.mySeat;
        main = me ? "Solve it! Keep guessing" : `${api.seatName(s.bonus.seat)} is solving the bonus`;
        sub = s.bonus.guesses.length ? `Tried: ${s.bonus.guesses.slice(-3).join(", ")}` : "The golden envelope is waiting.";
        cls = "win";
        break;
      }
      case "bonusend":
        main = s.bonus.won ? "Bonus solved!" : "Out of time";
        cls = s.bonus.won ? "win" : "bad";
        break;
      default:
        main = s.over ? "Show's over" : "ACE Spin & Solve";
        sub = s.result || "";
        cls = s.over ? "win" : "";
    }
    if (s.over) { main = "Show's over"; sub = s.result; cls = "win"; note = ""; }
    api.status(main, sub, cls);
    $("ctrlNote").textContent = note;
  }

  // ---- Render ---------------------------------------------------------------------------------
  let lastCallSeen = null, prevPhase = "", prevRound = 0;
  function render(s, a) {
    if (window.AceShowbook) AceShowbook.update(s);
    api = a;
    S = s;
    buildWheel(s.wheel || []);
    buildKeys();
    if (!s.started || !s.phase) {
      buildBoard(null, s.cols || 14, s.rows || 4);
      boardKey = "";
      $("catTag").textContent = "Spin · Call · Solve";
      $("roundTag").textContent = "ACE Spin & Solve";
      $("desks").innerHTML = "";
      $("moves").innerHTML = "";
      movesKey = "";
      $("solveForm").hidden = true;
      $("clock").hidden = true;
      deadline = 0;
      paintKeys(s);
      $("ctrlNote").textContent = "";
      // the lobby had an empty status card; say what the show is and who starts it, like the other shows
      api.status("Lobby", "Spin the wheel, call letters, solve the puzzle.");
      api.hint(a.me && a.me.role === "player" ? (s.isHost ? "You've got a seat. Press Start game when everyone's in." : "You've got a seat. Waiting for the leader to start the show.") : "Take a seat in the Room panel to play.");
      return;
    }
    if (s.phase !== "turn" || s.turn !== s.mySeat) buyMode = false;      // a turn that ran out in buy mode
    if (s.phase !== "bonuspick") bonusPick = [];

    // Board
    const rebuilt = buildBoard(s.board, s.cols, s.rows);
    const callNew = s.lastCall && lastCallSeen !== null && s.lastCall.n !== lastCallSeen;
    let anim = false;
    if (!rebuilt) {
      if (s.phase === "toss") anim = "toss";
      else if (["roundend", "bonusend"].includes(s.phase) || (s.toss && s.toss.done)) anim = "fast";
      else if (callNew) anim = "call";
      else anim = "fast";
    }
    if (rebuilt && s.phase === "bonuspick") anim = false;
    paintBoard(s.board, anim);
    if (callNew && !s.lastCall.count && !s.lastCall.bonus) sfx("buzzer", "buzz");
    lastCallSeen = s.lastCall ? s.lastCall.n : 0;
    $("catTag").textContent = s.cat || "";
    $("roundTag").innerHTML = s.phase === "toss" ? `Round ${s.round} · <b>Toss-up</b> · ${fmt(1000)}`
      : s.phase.startsWith("bonus") ? "<b>Bonus round</b>"
      : s.speed ? `Round ${s.round} of ${s.rounds} · <b>Speed-up</b>` + (s.speed.value ? ` · ${fmt(s.speed.value)} a consonant` : "")
      : `Round ${s.round} of ${s.rounds}` + (s.speedIn != null ? `<span id="ssSoon" class="ss-soon"></span>` : "");
    speedAt = s.speedIn != null ? Date.now() + s.speedIn * 1000 : 0;
    if (s.round !== prevRound || (s.phase.startsWith("bonus") && !prevPhase.startsWith("bonus"))) {
      sfx("sting", "chime");
    }
    prevRound = s.round;

    // Wheel
    if (s.phase === "speedspin" && prevPhase !== "speedspin") sfx("sting", "chime");
    if (s.spin && s.spin.n !== spinSeen) {
      if (spinSeen === 0 && s.phase !== "spinning" && s.phase !== "speedspin") {      // a reload: put the wheel where it last stopped
        spinSeen = s.spin.n;
        rot = targetFor(s.spin);
        paintRot();
      } else runSpin(s.spin);
    }
    $("turnTag").innerHTML = s.phase === "toss" ? "Anyone can buzz" :
      s.phase.startsWith("bonus") ? `<i style="--av:${FX.color(s.bonus.seat)}"></i>${api.esc(api.seatName(s.bonus.seat))}` :
      `<i style="--av:${FX.color(s.turn)}"></i>${api.esc(s.turn === s.mySeat ? "You" : api.seatName(s.turn))}` +
      (s.phase === "call" ? ` <b>${fmt(s.wedge)}</b>` : s.speed && s.speed.value && s.phase !== "roundend" ? ` <b>${fmt(s.speed.value)}</b>` : "");

    // Clock
    const clocked = s.remaining != null && ["turn", "call", "solving", "bonuspick", "bonussolve", "speedcall", "speedsolve"].includes(s.phase)
      || (s.toss && s.toss.remaining != null);
    $("clock").hidden = !clocked || s.over;
    if (clocked) {
      const rem = s.phase === "toss" ? s.toss.remaining : s.remaining;
      deadline = Date.now() + rem * 1000;
      clockLimit = s.phase === "toss" ? 15 : s.phase === "solving" ? 25 : s.phase === "bonuspick" ? 40
        : s.phase.startsWith("speed") ? (s.phaseLen || 10)
        : s.phase === "bonussolve" ? Math.floor(s.limit / 2) + 2.5 : s.limit;
    } else deadline = 0;

    paintDesks(s);
    paintKeys(s);
    paintMoves(s);
    paintOverlay(s);
    setStatus(s);
    document.body.classList.toggle("ss-bonus", s.phase.startsWith("bonus"));
    document.body.classList.toggle("ss-speed", !!s.speed && s.phase.startsWith("speed"));
    prevPhase = s.phase;
  }

  $("solveForm").addEventListener("submit", e => {
    e.preventDefault();
    const g = $("solveInput").value.trim();
    if (!g) return;
    api.send("solve", { guess: g });
    if (S && S.phase === "bonussolve") $("solveInput").select();
  });
  $("solveCancel").addEventListener("click", () => api.send("solve_cancel"));

  AceRoom.start({
    game: "spin",
    title: "ACE Spin & Solve",
    blurb: "The wheel game show. Spin for cash, call consonants, buy vowels and solve the puzzle before anyone else. Then the champion plays the bonus round for the golden envelope.",
    players: "1 to 6 players, plus bots.",
    options: [
      { key: "rounds", label: "Rounds", choices: [["4", "4 rounds"], ["3", "3 rounds (quick)"], ["5", "5 rounds"], ["6", "6 rounds"]] },
      { key: "mix", label: "Puzzles", choices: [["all", "Every category"], ["classic", "Everyday categories"], ["games", "Gaming & League"]] },
      { key: "tossups", label: "Toss-ups", choices: [["on", "Toss-ups on"], ["off", "No toss-ups"]] },
      { key: "bonus", label: "Bonus round", choices: [["on", "Bonus round on"], ["off", "No bonus round"]] },
      { key: "time", label: "Time", choices: [["30", "30 seconds a move"], ["20", "20 seconds"], ["45", "45 seconds"], ["60", "60 seconds"]] },
      { key: "speedup", label: "Speed-up", choices: [["180", "Speed-up after 3 minutes"], ["120", "Speed-up after 2 minutes"], ["300", "Speed-up after 5 minutes"], ["off", "No speed-up"]] },
    ],
    rules: `<ol>
      <li>Each round hides a phrase on the board. The category is shown underneath.</li>
      <li>Rounds can start with a <b>toss-up</b>: letters appear one at a time and anyone can buzz in. Solve it for 1,000 and you start the round.</li>
      <li>On your turn, <b>spin</b> the wheel (hold Spin to wind it up), then call a consonant. You bank the wedge for every time it's on the board.</li>
      <li><b>Bankrupt</b> wipes your bank for this round. <b>Lose a turn</b> does what it says. A letter that isn't there, or one already called, ends your turn.</li>
      <li><b>Buy a vowel</b> for 250 from your bank, or <b>solve</b> when you know it. Solve it and your bank (at least 1,000) goes into your total.</li>
      <li>A round that runs long ends with the <b>speed-up</b>: the host spins once and every consonant pays that plus 1,000. Take turns calling one letter (vowels are free); if it's there you get a few seconds to solve. No more spins or buying.</li>
      <li>After the last round whoever has the biggest total plays the <b>bonus round</b>: R S T L N E go up, they pick 3 more consonants and a vowel, then solve it against the clock for the golden envelope.</li>
      <li>Biggest total wins. Points only, never real money.</li>
    </ol>`,
    canSkip: true,
    seatTag: (seat, s) => (s.total ? fmt(s.total[seat]) : ""),
    myTurn: s => s.phase === "turn" && s.turn === s.mySeat,
    iWon: s => !!(s.winners && s.winners.includes(s.mySeat)),
    render,
  });
})();
