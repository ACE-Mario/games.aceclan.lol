// Town of ACE, online. The server (server/games/town.py) deals the secret roles, runs the night and the
// trials, and sends each player only what they're allowed to know: their own role and notebook, the
// other wolves (if they're a wolf), and the public story of the town.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const TEAM_NAMES = { town: "Town", wolves: "Wolves", neutral: "On their own" };
  const PHASES = {
    night: ["Night", "The town sleeps. Night powers are being used."],
    dawn: ["Dawn", "The sun comes up on the town."],
    day: ["Day", "Talk it out, then vote someone onto trial."],
    defence: ["Trial", "The accused has a moment to defend themselves."],
    judgement: ["Judgement", "Guilty or innocent?"],
    verdict: ["Verdict", ""],
    hunter: ["Last shot", "A Hunter has fallen and raises their bow."],
    done: ["Game over", ""],
  };
  const ING = { Check: "Checking", Protect: "Protecting", Watch: "Watching", Stun: "Stunning", Kill: "Killing", Shoot: "Shooting", Guard: "Guarding", Follow: "Following", Frame: "Framing" };
  const MOON = `<svg viewBox="0 0 40 40"><path d="M27 6a15 15 0 1 0 7 22A13 13 0 0 1 27 6z" fill="#c9d4ff"/><circle cx="31" cy="9" r="1.4" fill="#fff"/><circle cx="36" cy="17" r="1" fill="#fff"/></svg>`;
  const SUN = `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="8" fill="#ffc53d"/><g stroke="#ffc53d" stroke-width="3" stroke-linecap="round"><path d="M20 3v5M20 32v5M3 20h5M32 20h5M8 8l3.5 3.5M28.5 28.5L32 32M8 32l3.5-3.5M28.5 11.5L32 8"/></g></svg>`;
  const SCALES = `<svg viewBox="0 0 40 40"><g fill="none" stroke="#ff4655" stroke-width="2.6" stroke-linecap="round"><path d="M20 5v29M10 34h20M7 11h26"/><path d="M7 11l-5 11h10zM33 11l-5 11h10z"/></g></svg>`;

  let send = null, state = null, api = null;
  let deadline = 0, timer = 0, lastSecond = null, prevPhase = null, chatKey = "", tab = null, hideRole = false;
  let willDirty = false, willTimer = 0, notesKey = "", phaseKey = "", phaseTotal = 1, pane = "chat";
  // whisperTo: the seat the chat box is whispering to (null = talking out loud).
  let whisperTo = null, newsKey = "";
  const ico = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const WOLF = '<path d="M4 3l4 5h8l4-5v9l-3 5-5 4-5-4-3-5z"/><path d="M9 12h.01M15 12h.01"/><path d="M10 16l2 1 2-1"/>';
  const EMBLEM = {
    villager: ico('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>'),
    seer: ico('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    healer: ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M12 8v8M8 12h8"/>'),
    hunter: ico('<path d="M6 3a16 16 0 0 1 15 15"/><path d="M6 3l15 15"/><path d="M3 21l10-10"/><path d="M3 21v-4M3 21h4"/>'),
    lookout: ico('<circle cx="7" cy="15" r="4"/><circle cx="17" cy="15" r="4"/><path d="M11 15h2M5 11l2-6h3v6M19 11l-2-6h-3v6"/>'),
    stunner: ico('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
    mayor: ico('<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>'),
    vigilante: ico('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>'),
    bodyguard: ico('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
    tracker: ico('<path d="M6 18c-1.5 0-2.5-1.2-2.5-3S5 11 6.5 11 9 12.5 9 14.5 7.5 18 6 18z"/><path d="M16 13c-1.5 0-2.5-1.2-2.5-3S15 6 16.5 6 19 7.5 19 9.5 17.5 13 16 13z"/><path d="M5 8h.01M7.5 7h.01M15 3h.01M17.5 2.5h.01"/>'),
    cursed: ico('<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M12 11c-2 0-3 1.5-3 3 0 2 3 4 3 4s3-2 3-4c0-1.5-1-3-3-3z"/>'),
    wolf: ico(WOLF),
    alpha: ico(WOLF + '<path d="M8.5 5.5L10 2l2 2.5L14 2l1.5 3.5"/>'),
    medium: ico('<circle cx="12" cy="10" r="6"/><path d="M6 20h12M8 20l1.5-4.5M16 20l-1.5-4.5"/><path d="M10 9h.01M14 9h.01"/>'),
    framer: ico(WOLF + '<rect x="2" y="2" width="20" height="20" rx="1" stroke-dasharray="3 2"/>'),
    executioner: ico('<path d="M5 21V4h9"/><path d="M14 4v4"/><circle cx="14" cy="10" r="2"/><path d="M3 21h6"/>'),
    jester: ico('<path d="M4 18c2-6 4.5-10 8-11 3.5 1 6 5 8 11"/><path d="M12 7C10 4 7 3 4 4M12 7c2-3 5-4 8-3"/><circle cx="4" cy="4" r="1.5"/><circle cx="20" cy="4" r="1.5"/><path d="M3 18h18v3H3z"/>'),
  };

  const name = (s, seat) => (s.people[seat] || {}).name || "Someone";
  const roleName = (s, id) => (id && s.roleNames[id]) || "";
  const mySeat = s => s.mySeat;

  // ---- Player marks ---------------------------------------------------------------------------
  // Your own private notes on each player ("I suspect them", "they claim Seer"), shown on their card. They never
  // leave this browser: kept in localStorage as {game: game id, <seat>: mark}, wiped when a new game
  // starts.
  // Stored under one key per browser; the game id inside tells a reload of this game from a new one.
  const MARK_KEY = "ace-town-marks";
  let marks = {};
  try { marks = JSON.parse(localStorage.getItem(MARK_KEY) || "{}") || {}; } catch (e) { marks = {}; }
  const saveMarks = () => { try { localStorage.setItem(MARK_KEY, JSON.stringify(marks)); } catch (e) { /* private mode */ } };
  const MARKS = [["sus", "🐺 Suspect"], ["trust", "✓ Trust"], ["unsure", "? Not sure"]];
  function markLabel(s, v) {
    if (!v) return "";
    const fixed = MARKS.find(m => m[0] === v);
    if (fixed) return fixed[1];
    return v.startsWith("claim:") ? "Says " + (roleName(s, v.slice(6)) || "?") : "";
  }

  // ---- Clock --------------------------------------------------------------------------------
  function tickClock() {
    const s = state;
    if (!s || !s.started || s.over) { $("twClock").textContent = ""; return; }
    const left = Math.max(0, (deadline - Date.now()) / 1000), sec = Math.ceil(left);
    const m = Math.floor(sec / 60), r = sec % 60;
    const shown = m ? `${m}:${String(r).padStart(2, "0")}` : String(sec);
    if ($("twClock").textContent !== shown) $("twClock").textContent = shown;
    $("twClock").parentElement.classList.toggle("low", left < 10);
    $("twClock").parentElement.classList.toggle("off", !s.remaining && !left);
    $("twRing").style.strokeDashoffset = String(119.4 * (1 - Math.min(1, left / phaseTotal)));
    if (left < 6 && left > 0 && sec !== lastSecond && ["night", "judgement", "hunter"].includes(s.phase)) AceFX.sound("tick");
    lastSecond = sec;
  }

  // ---- Page ---------------------------------------------------------------------------------
  // "In this town": each role in the deal with what it does, so nobody has to dig through the rules.
  function setupList(s) {
    const box = $("twSetupText");
    const key = JSON.stringify(s.setup);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = "";
    const idOf = {};
    Object.entries(s.roleNames || {}).forEach(([id, n]) => { idOf[n] = id; });
    s.setup.forEach(([n, c]) => {
      const id = idOf[n];
      const li = document.createElement("li");
      li.className = "team-" + ((s.roleTeams || {})[id] || "");
      const ic = document.createElement("span");
      ic.className = "tw-ref-ic";
      ic.innerHTML = EMBLEM[id] || EMBLEM.villager;
      const b = document.createElement("b");
      b.textContent = (c > 1 ? `${c} × ` : "") + n;
      const p = document.createElement("span");
      p.textContent = (s.roleAbout || {})[id] || "";
      li.append(ic, b, p);
      box.appendChild(li);
    });
  }

  function render(s) {
    state = s;
    deadline = Date.now() + (s.remaining || 0) * 1000;
    const pk = `${s.day}/${s.phase}/${s.trials}/${s.accused}`;
    if (pk !== phaseKey) { phaseKey = pk; phaseTotal = Math.max(1, s.remaining || 1); }
    clearInterval(timer);
    timer = setInterval(tickClock, 250);
    const on = s.started && s.phase && s.phase !== "";
    $("town").hidden = !on;
    $("twLobby").hidden = on;
    if (!on) {
      const n = s.players.filter(p => p.role === "player").length;
      $("twLobbyNote").textContent = n < 4 ? `${n} of at least 4 seats filled. Wolves win when they match the rest of the town; the town wins when every wolf is gone.`
        : `${n} in town. Wolves win when they match the rest of the town; the town wins when every wolf is gone.`;
      lobbyPreview(s);
    }
    // A new game (the server gives each one an id): last game's marks no longer apply.
    if (on && s.gameId && marks.game !== s.gameId) { marks = { game: s.gameId }; saveMarks(); }
    document.body.classList.toggle("is-night", on && !s.over && s.phase === "night");
    document.body.classList.toggle("tw-live", on && !s.over);
    document.body.classList.toggle("is-trial", on && !s.over && ["defence", "judgement", "verdict"].includes(s.phase));
    $("twEnd").hidden = !(s.over && s.people);
    $("twSetup").hidden = !(on && s.setup && s.setup.length);
    if (s.setup) setupList(s);

    if (!on) {
      api.status("Lobby", "Secret roles, night kills and day trials.");
      api.hint(api.me.role === "player" && s.isHost ? "" : api.me.role === "player" ? "You've got a seat. Waiting for the leader to start (4 to 16 players)." : "Take a seat in the Players panel to play.");
      prevPhase = null;
      return;
    }
    head(s);
    roleCard(s);
    trial(s);
    news(s);
    actions(s);
    records(s);
    grid(s);
    chat(s);
    notes(s);
    will(s);
    if (s.over) endList(s);
    sounds(s);
    status(s);
    prevPhase = s.phase;
    tickClock();
  }

  // The lobby's "this deal" card: the roles that are sure to be dealt for the seats filled so far, how many of
  // the ticked extras fit, and a balance meter (town-friendly or wolf-friendly) from the roles' point values.
  function lobbyPreview(s) {
    const box = $("twPreview");
    const pv = s.preview;
    box.hidden = !pv;
    if (!pv) return;
    const counts = {};
    pv.fixed.forEach(r => { counts[r] = (counts[r] || 0) + 1; });
    const parts = Object.entries(counts).map(([r, c]) => (c > 1 ? `${c} × ` : "") + roleName(s, r));
    if (pv.extrasTicked) parts.push(`${pv.extrasFit} of your ${pv.extrasTicked} extra role${pv.extrasTicked === 1 ? "" : "s"}` +
      (pv.extrasFit < pv.extrasTicked ? " (picked at random)" : ""));
    if (pv.villagers) parts.push(`${pv.villagers} Villager${pv.villagers === 1 ? "" : "s"}`);
    $("twPreviewRoles").textContent = parts.join(", ") + ".";
    // -12 .. +12 maps onto the bar; past that it's pinned to the end.
    const sc = pv.score, pos = Math.max(0, Math.min(100, 50 + sc / 24 * 100));
    $("twMeterPin").style.left = pos + "%";
    const word = sc >= 8 ? "Big edge to the town" : sc >= 3 ? "Leans to the town" : sc <= -8 ? "Big edge to the wolves" :
      sc <= -3 ? "Leans to the wolves" : "About even";
    $("twMeterText").textContent = `${word} (${sc > 0 ? "+" : ""}${sc}). A rough guide from the roles' usual point values.`;
  }

  function head(s) {
    const [title, sub] = PHASES[s.over ? "done" : s.phase] || ["", ""];
    const n = ["night", "dawn", "day", "defence", "judgement", "verdict"].includes(s.phase) ? ` ${s.day}` : "";
    $("twPhase").textContent = title + (s.over ? "" : n);
    let text = s.over ? s.result : sub;
    if (s.phase === "night" && !s.nightKill) text = "First night: no kills tonight, but powers still work.";
    if (s.phase === "day") text = `${s.need} vote${s.need === 1 ? "" : "s"} put someone on trial. Trial ${Math.min(s.trials + 1, s.maxTrials)} of ${s.maxTrials} today.`;
    if (s.phase === "defence" || s.phase === "judgement") text = `${name(s, s.accused)} is on trial. ` + sub;
    if (s.phase === "hunter" && s.hunter != null) text = `${name(s, s.hunter)} was the Hunter and gets one last shot.`;
    $("twSub").textContent = text;
    const nightish = s.phase === "night";
    const trialish = ["defence", "judgement", "verdict"].includes(s.phase);
    $("twIcon").innerHTML = trialish ? SCALES : nightish ? MOON : SUN;
    $("town").className = "town ph-" + (s.over ? "done" : s.phase);
  }

  function roleCard(s) {
    const r = s.role, box = $("twRole");
    box.hidden = !r;
    if (!r) return;
    box.className = "tw-role team-" + r.team + (hideRole ? " hidden-role" : "") + (s.alive ? "" : " dead");
    $("twRoleName").textContent = r.name + (s.alive || s.over ? "" : " (dead)");
    $("twEmblem").innerHTML = EMBLEM[r.id] || EMBLEM.villager;
    $("twTeam").textContent = TEAM_NAMES[r.team];
    $("twAbout").textContent = r.about + (s.bullets != null ? ` Bullets left: ${s.bullets}.` : "");
    $("twGoal").textContent = "Goal: " + r.goal + (r.target != null ? ` Your target: ${name(s, r.target)}.` : "") +
      (r.won ? " You've already won!" : "");
    $("twRoleToggle").textContent = hideRole ? "Show my role" : "Hide my role";
    const pack = (s.pack || []).filter(p => p.seat !== mySeat(s));
    $("twPack").hidden = !pack.length;
    $("twPack").textContent = pack.length ? "Your pack: " + pack.map(p => name(s, p.seat) + (s.people[p.seat].alive ? "" : " (dead)")).join(", ") : "";
  }
  $("twRoleToggle").addEventListener("click", () => { hideRole = !hideRole; if (state) roleCard(state); });

  function trial(s) {
    const box = $("twTrial");
    const show = ["defence", "judgement", "verdict"].includes(s.phase) && s.accused != null && !s.over;
    box.hidden = !show;
    if (!show) return;
    box.innerHTML = "";
    const who = document.createElement("div");
    who.className = "tw-accused";
    who.appendChild(AceFX.avatar(name(s, s.accused), s.accused, "lg"));
    const t = document.createElement("div");
    const b = document.createElement("b");
    b.textContent = name(s, s.accused);
    const sm = document.createElement("small");
    sm.textContent = s.phase === "defence" ? "is making their defence" : s.phase === "judgement" ? "is waiting on your verdict" : "";
    t.append(b, sm);
    who.appendChild(t);
    box.appendChild(who);
    if (s.phase === "judgement") {
      const meAccused = mySeat(s) === s.accused;
      const row = document.createElement("div");
      row.className = "tw-judge";
      if (s.alive && !meAccused) {
        [["guilty", "Guilty"], ["innocent", "Innocent"]].forEach(([v, label]) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn " + v + (s.myJudge === v ? " on" : "");
          btn.textContent = label;
          btn.addEventListener("click", () => send("judge", { vote: s.myJudge === v ? null : v }));
          row.appendChild(btn);
        });
      } else {
        const p = document.createElement("p");
        p.className = "muted";
        p.textContent = meAccused ? "The town is deciding your fate…" : "The living are voting.";
        row.appendChild(p);
      }
      const c = document.createElement("small");
      c.className = "muted";
      c.textContent = `${s.judged} voted so far. Votes are shown after the verdict.`;
      row.appendChild(c);
      box.appendChild(row);
    }
    if (s.phase === "verdict" && s.lastJudge) {
      const j = s.lastJudge;
      const v = document.createElement("div");
      v.className = "tw-verdict " + (j.dead ? "guilty" : "innocent");
      const big = document.createElement("b");
      big.textContent = j.dead ? `Guilty, ${j.guilty} to ${j.innocent}` : `Innocent, ${j.innocent} to ${j.guilty}`;
      const g = document.createElement("small");
      g.textContent = `Guilty: ${j.g.join(", ") || "nobody"} · Innocent: ${j.i.join(", ") || "nobody"}`;
      v.append(big, g);
      box.appendChild(v);
    }
  }

  // Dawn: a news card in the middle of the square for each body found (with their will, if they left one).
  function news(s) {
    const box = $("twNews");
    const show = s.phase === "dawn" && !s.over;
    box.hidden = !show;
    if (!show) { newsKey = ""; return; }
    const key = s.day + ":" + s.lastNight.join(",");
    if (key === newsKey) return;
    newsKey = key;
    box.innerHTML = "";
    const h = document.createElement("h3");
    h.textContent = s.lastNight.length ? `Morning news, day ${s.day}` : "A quiet night";
    box.appendChild(h);
    if (!s.lastNight.length) {
      const p = document.createElement("p");
      p.textContent = "Everyone made it through the night.";
      box.appendChild(p);
      return;
    }
    s.lastNight.forEach(seat => {
      const p = s.people[seat] || {};
      const row = document.createElement("div");
      row.className = "tw-news-row";
      row.appendChild(AceFX.avatar(p.name || "?", seat, "md"));
      const t = document.createElement("div");
      const b = document.createElement("b");
      b.textContent = `${p.name} was found dead`;
      const sm = document.createElement("small");
      sm.textContent = [p.role && roleName(s, p.role) ? `They were the ${roleName(s, p.role)}` : "", p.death ? p.death.how : ""]
        .filter(Boolean).join(" · ");
      t.append(b, sm);
      if (p.will) {
        const q = document.createElement("blockquote");
        q.textContent = p.will;
        t.appendChild(q);
      }
      row.appendChild(t);
      box.appendChild(row);
    });
  }

  // Trials pane: every trial so far and who voted which way (public once each verdict is in).
  function records(s) {
    const list = $("twTrials");
    const log = s.trialLog || [];
    const key = log.length + "|" + s.over;
    if (list.dataset.key === key) return;
    list.dataset.key = key;
    list.innerHTML = "";
    if (!log.length) { list.innerHTML = '<li class="muted">No trials yet.</li>'; return; }
    [...log].reverse().forEach(x => {
      const li = document.createElement("li");
      li.className = x.dead ? "dead" : "spared";
      const b = document.createElement("b");
      b.textContent = `Day ${x.day}: ${name(s, x.seat)} ${x.dead ? "executed" : "spared"}, ${x.guilty.length} to ${x.innocent.length}`;
      const g = document.createElement("small");
      g.textContent = `Guilty: ${x.guilty.map(i => name(s, i)).join(", ") || "nobody"}`;
      const i = document.createElement("small");
      i.textContent = `Innocent: ${x.innocent.map(i2 => name(s, i2)).join(", ") || "nobody"}`;
      li.append(b, g, i);
      list.appendChild(li);
    });
  }

  function actions(s) {
    const box = $("twActions");
    box.innerHTML = "";
    const add = (label, cls, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn " + cls;
      b.textContent = label;
      b.addEventListener("click", fn);
      box.appendChild(b);
    };
    if (!s.over && s.alive && s.phase === "day") {
      add(s.myVote === "skip" ? `Voted to skip (${s.skipVotes})` : `Skip the day (${s.skipVotes})`, s.myVote === "skip" ? "on" : "",
          () => send("vote", { target: s.myVote === "skip" ? null : "skip" }));
    }
    if (!s.over && s.alive && s.role && s.role.id === "mayor" && s.mayorSeat !== mySeat(s) && ["day", "defence", "judgement"].includes(s.phase)) {
      add("Reveal I'm the Mayor", "gold", () => send("reveal"));
    }
    box.hidden = !box.childElementCount;
  }

  function grid(s) {
    const box = $("twGrid");
    box.innerHTML = "";
    const me = mySeat(s);
    const n = s.people.length;
    box.classList.toggle("crowd", n > 11);
    const wolfPicks = {};
    (s.pack || []).forEach(p => { if (p.pick != null) (wolfPicks[p.pick] = wolfPicks[p.pick] || []).push(p.seat); });
    s.people.forEach((p, k) => {
      const li = document.createElement("li");
      const team = p.role ? s.roleTeams[p.role] : "";
      li.className = "tw-card" + (p.alive ? "" : " dead") + (p.seat === me ? " me" : "") + (p.online ? "" : " away") +
        (team ? " team-" + team : "") + (s.accused === p.seat && !s.over ? " accused" : "") +
        (s.lastNight.includes(p.seat) ? " fresh" : "");
      li.dataset.key = p.seat;
      // Round the square, with you at the front (the bottom middle).
      const a = Math.PI / 2 + ((k - (me != null ? me : 0)) / n) * Math.PI * 2;
      li.style.left = (50 + Math.cos(a) * 44) + "%";
      li.style.top = (52 + Math.sin(a) * 40) + "%";

      const token = document.createElement("div");
      token.className = "tw-token";
      if (p.alive) token.appendChild(AceFX.avatar(p.name, p.seat, "md"));
      else { const t = document.createElement("span"); t.className = "tw-tomb"; t.textContent = "RIP"; token.appendChild(t); }
      if (p.mayor) { const c = document.createElement("span"); c.className = "tw-crown"; c.textContent = "👑"; token.appendChild(c); }
      if (s.phase === "day" && p.votes) {
        const c = document.createElement("span");
        c.className = "tw-count";
        c.textContent = p.votes;
        c.title = `${p.votes} of ${s.need} votes`;
        token.appendChild(c);
      }
      li.appendChild(token);

      const plate = document.createElement("div");
      plate.className = "tw-plate";
      const nm = document.createElement("b");
      nm.textContent = p.name;
      plate.appendChild(nm);
      const bits = [];
      if (p.seat === me) bits.push("You");
      if (p.mayor) bits.push("Mayor");
      if (p.role && !(p.mayor && p.role === "mayor")) bits.push(roleName(s, p.role));
      if (!p.alive) bits.push(p.death ? `${p.death.how}, day ${p.death.day}` : "dead");
      if (p.bot && p.alive) bits.push("bot");
      if (!p.online && !p.bot) bits.push("away");
      if (bits.length) { const t = document.createElement("small"); t.textContent = bits.join(" · "); plate.appendChild(t); }
      if (s.phase === "day" && p.voteFor != null && p.alive) {
        const v = document.createElement("small");
        v.className = "tw-votefor";
        v.textContent = p.voteFor === "skip" ? "→ skip" : "→ " + name(s, p.voteFor);
        plate.appendChild(v);
      }
      if (p.seat !== me && marks[p.seat]) {
        const m = document.createElement("small");
        m.className = "tw-markchip m-" + (marks[p.seat].startsWith("claim:") ? "claim" : marks[p.seat]);
        m.textContent = markLabel(s, marks[p.seat]);
        plate.appendChild(m);
      }
      if (wolfPicks[p.seat]) {
        const w = document.createElement("small");
        w.className = "tw-wolfpick";
        w.textContent = "🐺 " + wolfPicks[p.seat].map(x => name(s, x)).join(", ");
        plate.appendChild(w);
      }
      li.appendChild(plate);
      const row = document.createElement("div");
      row.className = "tw-cardrow";
      const btn = cardButton(s, p);
      if (btn) row.appendChild(btn);
      if (s.canWhisper && p.alive && p.seat !== me) {
        const w = document.createElement("button");
        w.type = "button";
        w.className = "btn tw-act tw-whisper" + (whisperTo === p.seat ? " on" : "");
        w.title = `Whisper to ${p.name} (everyone sees that you whispered)`;
        w.setAttribute("aria-label", w.title);
        w.textContent = "🤫";
        w.addEventListener("click", () => startWhisper(p.seat));
        row.appendChild(w);
      }
      if (p.seat !== me && !s.over && me != null) row.appendChild(markPicker(s, p));
      if (row.childElementCount) li.appendChild(row);
      if (!p.alive && p.will) {
        const d = document.createElement("details");
        d.className = "tw-will";
        const sum = document.createElement("summary");
        sum.textContent = "📜 Last will";
        const q = document.createElement("p");
        q.textContent = p.will;
        d.append(sum, q);
        li.appendChild(d);
      }
      box.appendChild(li);
    });
  }

  // The little tag on each card: pick a mark for that player (only you see it).
  function markPicker(s, p) {
    const sel = document.createElement("select");
    sel.className = "tw-mark";
    sel.title = `Your note on ${p.name} (only you see it)`;
    sel.setAttribute("aria-label", sel.title);
    const opt = (v, label) => { const o = document.createElement("option"); o.value = v; o.textContent = label; sel.appendChild(o); };
    opt("", marks[p.seat] ? "✕ Clear" : "🏷");
    MARKS.forEach(([v, label]) => opt(v, label));
    // "Says they're the X" for every role in this town (from the role list), so you can track claims.
    const ids = Object.keys(s.roleNames || {}).filter(id => (s.setup || []).some(([n]) => n === s.roleNames[id]));
    ids.forEach(id => opt("claim:" + id, "Says " + s.roleNames[id]));
    sel.value = marks[p.seat] || "";
    sel.addEventListener("change", () => {
      if (sel.value) marks[p.seat] = sel.value; else delete marks[p.seat];
      saveMarks();
      grid(state);
    });
    return sel;
  }

  function cardButton(s, p) {
    if (s.over) return null;
    const me = mySeat(s);
    const mk = (label, on, fn, cls = "") => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn tw-act " + cls + (on ? " on" : "");
      b.textContent = label;
      b.addEventListener("click", fn);
      return b;
    };
    if (s.phase === "night" && s.canAct && s.targets.includes(p.seat)) {
      const on = s.myTarget === p.seat;
      return mk(on ? "✓ " + (ING[s.role.verb] || s.role.verb) : s.role.verb, on,
        () => send("act", { target: on ? null : p.seat }), s.role.act === "kill" ? "kill" : "");
    }
    if (s.phase === "day" && s.alive && p.alive && p.seat !== me) {
      const on = s.myVote === p.seat;
      return mk(on ? "Voted" : "Vote", on, () => send("vote", { target: on ? null : p.seat }));
    }
    if (s.phase === "hunter" && s.hunter === me && p.alive) {
      return mk("Shoot", false, () => send("hunt", { target: p.seat }), "kill");
    }
    return null;
  }

  // ---- Chat ---------------------------------------------------------------------------------
  const CHAN_LABEL = { town: "Town", wolves: "🐺 Pack", dead: "☠ Graveyard" };
  function defaultTab(s) {
    if (!s.alive && s.chans.includes("dead") && s.mySeat != null) return "dead";
    if (s.medium && s.phase === "night" && s.chans.includes("dead")) return "dead";      // the Medium's seance
    if (s.phase === "night" && s.myTeam === "wolves" && s.alive) return "wolves";
    return "town";
  }
  function chat(s) {
    const want = defaultTab(s);
    if (!tab || !s.chans.includes(tab) || prevPhase !== s.phase) tab = want;
    const tabs = $("twTabs");
    tabs.innerHTML = "";
    if (s.chans.length > 1) {
      s.chans.forEach(c => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tw-tab" + (c === tab ? " on" : "");
        b.setAttribute("role", "tab");
        b.textContent = CHAN_LABEL[c];
        b.addEventListener("click", () => { tab = c; chatKey = ""; chat(state); });
        tabs.appendChild(b);
      });
    }
    // Whispers you sent or got show in the Town tab, marked as private.
    const msgs = s.chat.filter(m => m.ch === tab || (tab === "town" && m.ch === "whisper"));
    const key = tab + msgs.length + "|" + (msgs.length ? msgs[msgs.length - 1].text : "");
    if (key !== chatKey) {
      const list = $("twChat");
      const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      const fresh = chatKey !== "" && chatKey.startsWith(tab);
      chatKey = key;
      list.innerHTML = "";
      msgs.forEach(m => {
        const li = document.createElement("li");
        li.className = "m-" + m.kind;
        if (m.ch === "whisper") {
          const b = document.createElement("b");
          b.textContent = `🤫 ${m.seat === s.mySeat ? "You" : m.name} → ${m.to === s.mySeat ? "you" : m.toName}: `;
          li.appendChild(b);
        } else if (m.name) { const b = document.createElement("b"); b.textContent = m.name + ": "; li.appendChild(b); }
        li.appendChild(document.createTextNode(m.text));
        list.appendChild(li);
      });
      if (atEnd || !fresh) list.scrollTop = list.scrollHeight;
    }
    // Who can talk where right now
    const input = $("twText");
    let can = false, ph = "Say something…";
    if (s.mySeat == null) ph = "You're watching.";
    else if (s.over) { can = true; ph = "Good game…"; }
    else if (!s.alive) { can = tab === "dead"; ph = can ? "Talk to the other dead…" : "The dead can only talk in the Graveyard."; }
    else if (tab === "dead" && s.medium) { can = s.phase === "night"; ph = can ? "Speak to the dead (they only see \"the Medium\")…" : "The dead only hear you at night."; }
    else if (tab === "wolves") { can = s.phase === "night"; ph = can ? "Whisper to your pack…" : "The pack only talks at night."; }
    else if (tab === "town") { can = s.phase !== "night"; ph = can ? "Say something to the town…" : "Shh, the town is asleep."; }
    // A whisper in progress: the chip above the box says who to, and the box is open by day.
    if (whisperTo != null && (!s.canWhisper || !(s.people[whisperTo] || {}).alive)) whisperTo = null;
    const chip = $("twWhisperTo");
    chip.hidden = whisperTo == null;
    if (whisperTo != null) {
      $("twWhisperName").textContent = name(s, whisperTo);
      can = true;
      ph = `Whisper to ${name(s, whisperTo)}…`;
    }
    input.disabled = !can;
    input.placeholder = ph;
  }
  function startWhisper(seat) {
    whisperTo = whisperTo === seat ? null : seat;
    tab = "town";
    chatKey = "";
    showPane("chat");
    if (state) { chat(state); grid(state); }
    if (whisperTo != null) $("twText").focus();
  }
  $("twWhisperOff").addEventListener("click", () => { whisperTo = null; if (state) { chat(state); grid(state); } });
  $("twForm").addEventListener("submit", e => {
    e.preventDefault();
    const text = $("twText").value.trim();
    if (!text || !send) return;
    if (whisperTo != null) send("whisper", { to: whisperTo, text });
    else send("chat", { text, ch: tab });
    $("twText").value = "";
  });

  function showPane(name) {
    pane = name;
    document.querySelectorAll(".tw-bt").forEach(b => b.classList.toggle("on", b.dataset.pane === name));
    document.querySelectorAll(".tw-pane").forEach(d => { d.hidden = d.dataset.pane !== name; });
    if (name === "notes") $("twNoteDot").hidden = true;
  }
  document.querySelectorAll(".tw-bt").forEach(b => b.addEventListener("click", () => showPane(b.dataset.pane)));

  function notes(s) {
    const list = $("twNotes");
    const key = s.notes.length + "|" + (s.notes.length ? s.notes[s.notes.length - 1].text : "");
    if (key === notesKey) return;
    if (notesKey && pane !== "notes") $("twNoteDot").hidden = false;
    notesKey = key;
    list.innerHTML = "";
    if (!s.notes.length) list.innerHTML = '<li class="muted">Nothing yet.</li>';
    [...s.notes].reverse().forEach(n => {
      const li = document.createElement("li");
      li.className = "n-" + (n.kind || "plain");
      const d = document.createElement("small");
      d.textContent = `Day ${n.day}`;
      li.append(d, document.createTextNode(" " + n.text));
      list.appendChild(li);
    });
  }

  function will(s) {
    const box = $("twWill");
    const can = s.mySeat != null && s.alive && !s.over;
    box.disabled = !can;
    if (!willDirty && document.activeElement !== box) box.value = s.will || "";
    $("twWillNote").textContent = s.mySeat == null ? "" : !s.alive ? "Your will has been read." :
      "Write down what you found out. If you die, everyone gets to read it.";
  }
  $("twWill").addEventListener("input", () => {
    willDirty = true;
    clearTimeout(willTimer);
    willTimer = setTimeout(() => { send && send("will", { text: $("twWill").value }); willDirty = false; }, 700);
  });

  function endList(s) {
    const list = $("twEndList");
    list.innerHTML = "";
    s.people.forEach(p => {
      const li = document.createElement("li");
      const team = s.roleTeams[p.role] || "";
      li.className = "team-" + team + (p.alive ? "" : " dead");
      li.appendChild(AceFX.avatar(p.name, p.seat, "sm"));
      const b = document.createElement("b");
      b.textContent = p.name;
      const r = document.createElement("span");
      r.textContent = roleName(s, p.role) + (p.alive ? "" : " ☠");
      li.append(b, r);
      list.appendChild(li);
    });
    // What really happened: the whole game, night by night, now that the roles are out.
    const box = $("twStory");
    const hist = s.history || [];
    box.hidden = !hist.length;
    if (!hist.length || box.dataset.key === s.result + hist.length) return;
    box.dataset.key = s.result + hist.length;
    const days = [];
    hist.forEach(h => {
      const night = h.phase === "night";
      const label = night ? `Night ${h.day}` : `Day ${h.day}`;
      if (!days.length || days[days.length - 1].label !== label) days.push({ label, night, lines: [] });
      days[days.length - 1].lines.push(h);
    });
    const ol = $("twStoryList");
    ol.innerHTML = "";
    days.forEach(d => {
      const li = document.createElement("li");
      li.className = d.night ? "night" : "day";
      const h = document.createElement("h3");
      h.textContent = d.label;
      const ul = document.createElement("ul");
      d.lines.forEach(x => { const l = document.createElement("li"); l.className = "k-" + (x.kind || "plain"); l.textContent = x.text; ul.appendChild(l); });
      li.append(h, ul);
      ol.appendChild(li);
    });
  }

  function sounds(s) {
    if (prevPhase === s.phase || prevPhase === null) return;
    if (s.over) return;
    if (s.phase === "night") AceFX.sound("slide");
    else if (s.phase === "dawn") AceFX.sound(s.lastNight.length ? "lose" : "chime");
    else if (s.phase === "defence") AceFX.sound("buzz");
    else if (s.phase === "verdict") AceFX.sound(s.lastJudge && s.lastJudge.dead ? "lose" : "chime");
    else if (s.phase === "day") AceFX.sound("flip");
  }

  function status(s) {
    const me = mySeat(s);
    if (s.over) {
      api.status("Game over", s.result, "win");
      api.hint(s.isHost ? "Press Play again for a new game with new roles." : "Waiting for the leader to start another game.");
      return;
    }
    const [title] = PHASES[s.phase] || [""];
    const cls = s.phase === "night" ? "go" : ["defence", "judgement", "hunter"].includes(s.phase) ? "bad" : "";
    api.status(`${title}${["hunter"].includes(s.phase) ? "" : " " + s.day}`, $("twSub").textContent, cls);
    let hint = "";
    if (me == null) hint = "You're watching. Roles stay secret until the end.";
    else if (!s.alive && s.phase !== "hunter") hint = "You're dead. Chat with the others in the Graveyard.";
    else if (s.phase === "night") {
      if (s.canAct) hint = s.myTarget == null ? `Pick someone to ${s.role.verb.toLowerCase()} tonight.` : `You picked ${name(s, s.myTarget)}. You can change your mind until morning.`;
      else hint = "You've got nothing to do at night. Sleep tight…";
    } else if (s.phase === "day") hint = s.myVote == null ? "Vote for someone to put them on trial, or vote to skip the day." : "You can change your vote any time.";
    else if (s.phase === "defence") hint = me === s.accused ? "You're on trial! Make your case in the chat." : "Listen to their defence.";
    else if (s.phase === "judgement") hint = me === s.accused ? "The town is voting on you." : s.myJudge ? `You voted ${s.myJudge}.` : "Vote guilty or innocent.";
    else if (s.phase === "hunter") hint = s.hunter === me ? "Pick someone to shoot, or let the clock run out to hold your fire." : "";
    api.hint(hint, (s.canAct && s.myTarget == null) || s.hunter === me ? "go" : "");
  }

  AceRoom.start({
    game: "town",
    title: "Town of ACE",
    blurb: "Secret roles, night kills and day trials. Find the wolves hiding in the town before they take it over.",
    players: "4 to 16 players. Bots can fill seats.",
    canSkip: true,
    options: [
      { key: "extras", label: "Extra roles (tick the ones you want; they're added when there are enough players)", multi: true,
        choices: [["hunter", "Hunter"], ["jester", "Jester"], ["lookout", "Lookout"], ["stunner", "Stunner"], ["mayor", "Mayor"], ["alpha", "Alpha Wolf"],
                  ["vigilante", "Vigilante"], ["bodyguard", "Bodyguard"], ["tracker", "Tracker"], ["cursed", "Cursed"],
                  ["medium", "Medium"], ["framer", "Framer"], ["executioner", "Executioner"]] },
      { key: "wolves", label: "Wolves", choices: [["auto", "Wolves: auto (1 for every 3 or 4 players)"], ["1", "1 wolf"], ["2", "2 wolves"], ["3", "3 wolves"], ["4", "4 wolves"]] },
      { key: "day", label: "Day length", choices: [["120", "2 minute days"], ["90", "90 second days"], ["180", "3 minute days"], ["300", "5 minute days"], ["60", "1 minute days"]] },
      { key: "night", label: "Night length", choices: [["40", "40 second nights"], ["30", "30 second nights"], ["60", "1 minute nights"]] },
      { key: "reveal", label: "When someone dies", choices: [["yes", "Show roles when people die"], ["no", "Keep roles hidden until the end"]] },
      { key: "deadsee", label: "The dead", choices: [["no", "The dead see nothing extra"], ["yes", "The dead see everyone's role"]] },
      { key: "firstkill", label: "First night", choices: [["yes", "Wolves kill on night 1"], ["no", "No kill on night 1"]] },
    ],
    myTurn: s => !!(s.started && !s.over && ((s.canAct && s.myTarget == null) || (s.phase === "hunter" && s.hunter === s.mySeat))),
    // An Executioner who got their target executed wins too, whoever wins the game.
    iWon: s => (s.alsoWon || []).includes(s.mySeat) ||
      (s.winner === "jester" ? !!(s.role && s.role.id === "jester") : !!(s.myTeam && s.myTeam === s.winner)),
    seatTag: (i, s) => {
      const p = (s.people || [])[i];
      return p && !p.alive ? "☠" : "";
    },
    rules: `<ol>
      <li>Everyone gets a secret role. Most are the <b>town</b>; a few are <b>wolves</b>, who know each other.</li>
      <li><b>Night:</b> the wolves pick someone to kill. Town roles with a power use it: the Seer checks someone, the Healer protects someone, and so on. Your results land in your notebook.</li>
      <li><b>Day:</b> everyone talks. Vote for someone to put them on trial (a majority of the living is needed), or vote to skip the day. Tap 🤫 on someone's card to whisper to them: everyone sees that you whispered, not what.</li>
      <li><b>Trial:</b> the accused gets a defence, then the living vote guilty or innocent. Guilty wins: they're executed. Up to 3 trials a day.</li>
      <li>The town wins when every wolf is dead. The wolves win when they match the rest in number. The Jester wins by getting executed.</li>
    </ol>
    <p class="small"><b>Roles:</b> Villager (no power) · Seer (check if someone's a wolf) · Healer (protect someone each night) · Hunter (shoots someone when they die) · Lookout (sees who visits a player) · Stunner (blocks someone's night power) · Mayor (reveal by day for a triple vote) · Vigilante (from night 2, two shots; shoot the town and die of guilt) · Bodyguard (dies fighting off an attack on the one they guard, taking the wolf too) · Tracker (sees where someone went) · Cursed (turns into a wolf if the wolves attack them) · Medium (talks with the dead at night) · Werewolf · Alpha Wolf (looks innocent to the Seer) · Framer (a wolf who makes someone look like a wolf to the Seer) · Jester (wants to be executed) · Executioner (wins if their town target is executed; becomes the Jester if the target dies another way).</p>
    <p class="muted small">Use the 🏷 tag on a card to keep your own notes (Suspect, Trust, "Says Seer"…): only you see them. The Trials tab keeps every verdict and who voted which way.</p>
    <p class="muted small"><b>Bots</b> only go on what they could know. A bot Seer, Lookout or Tracker tells the town what it found (a wolf bot may lie about being the Seer), and bots take note when you name someone in the town chat ("Bot 2 is sus", "Ann is cleared", "I'm the Seer, Bo is a wolf").</p>
    <p class="muted small">Write a last will as you go: it's shown to everyone when you die. Dead players chat in the Graveyard. When the game ends, <b>What really happened</b> shows every night's moves.</p>`,
    render(s, a) {
      api = a;
      send = a.send;
      render(s);
    },
  });
})();
