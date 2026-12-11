// ACE Games in Discord: the game picker. Discord opens the site's top page, shared/discord-start.js sends the
// ACE Games app here, and then:
//  1. You sign in with Discord (the games server swaps the code for a token, server/discord_auth.py, app "games"),
//     so every game uses your Discord name.
//  2. The picker shows who is in the activity and the rooms people in this call have open (the server keeps one
//     room per game per call, server.py "call").
//  3. Pick a game: if someone in the call already has it open you go straight into their room; if not, you get the
//     game's start screen, and the room you create shows up for everyone else, who are taken to it automatically.
(() => {
  "use strict";
  const D = window.AceDiscord;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const games = {};                     // folder -> { title, art (svg html), style }
  let me = null, people = [], live = [], elsewhere = [], known = null, timer = 0, pending = null, playing = null;

  // ---- Games: the cards from the home page, minus ACEdle (its own activity) and hidden games ----------------
  async function loadGames() {
    const [html, hidden] = await Promise.all([
      fetch("/index.html", { cache: "no-store" }).then(r => r.text()),
      fetch("/hidden.json?t=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    ]);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const skip = new Set([...(hidden.hidden || []), "acedle"]);
    const box = $("shelves");
    box.innerHTML = "";
    doc.querySelectorAll("section.shelf").forEach(shelf => {
      shelf.querySelectorAll("a.game").forEach(a => {
        const folder = AcePaths.id("/" + (a.getAttribute("href") || ""));     // "party/sketch/" -> "sketch"
        if (!/^[a-z]+$/.test(folder) || skip.has(folder)) { a.remove(); return; }
        games[folder] = { title: a.querySelector("h3")?.textContent || folder, art: a.querySelector(".art")?.innerHTML || "",
          style: a.getAttribute("style") || "" };
        a.setAttribute("href", "#" + folder);
        a.dataset.game = folder;
        a.classList.remove("feature");
      });
      const n = shelf.querySelectorAll("a.game").length;
      if (!n) return;
      shelf.style.setProperty("--n", n);
      shelf.dataset.n = n;
      shelf.removeAttribute("aria-labelledby");
      box.appendChild(document.importNode(shelf, true));
    });
    if (window.AceShelves) AceShelves.tabs(box);
    box.addEventListener("click", e => {
      const a = e.target.closest("a.game");
      if (!a) return;
      e.preventDefault();
      open(a.dataset.game);
    });
    drawLive();
  }

  // Games open in a full-screen frame on top of the picker, so this page (and Discord's SDK, which only says hello
  // once per launch) stays alive. The game's "Games" button calls D.closeGame(), which only hides the frame: the game
  // keeps running behind the picker (still connected, still in your seat) until you go back to it or open another one.
  let parked = null;                    // { game, room } of the game hidden behind the picker
  // Board, Bingo and Tabletop rooms are named ("b:<slug>"), and their pages take their own link (?b=<slug>, ?c=<slug>),
  // not ?room=: without this, a friend taken to someone's board from the picker landed on the start screen.
  const OWN = { board: ["b:", "b"], bingo: ["bingo:", "c"], dnd: ["c:", "c"] };
  function roomLink(folder, room) {
    const o = OWN[folder];
    if (o && room.startsWith(o[0])) return o[1] + "=" + encodeURIComponent(room.slice(o[0].length));
    return "room=" + encodeURIComponent(room);
  }
  function frameRoom(frame) {           // the room the game in the frame is in now (a new game puts ?room= in its address)
    try {
      const q = new URLSearchParams(frame.contentWindow.location.search), o = OWN[playing || parked?.game];
      if (o && q.get(o[1])) return o[0] + q.get(o[1]);
      return q.get("room") || "";
    } catch { return ""; }
  }
  function open(folder, room, watch) {
    const w = watch && room ? "&watch=1" : "";          // Watch: spectate (shared/room.js), no seat and no hidden cards
    if (!D) { location.href = AcePaths.path(folder) + (room ? "?room=" + room + w : ""); return; }
    const r = room || live.find(x => x.game === folder)?.room;
    window.AceFX?.sound?.("tick");
    clearInterval(timer); pending = null; $("toast").hidden = true;
    let frame = $("gameFrame");
    if (!frame) {
      frame = document.createElement("iframe");
      frame.id = "gameFrame";
      frame.className = "game-frame";
      frame.title = "Game";
      frame.allow = "autoplay; fullscreen; clipboard-write; microphone";   // microphone: ACE Dub Off
      document.body.appendChild(frame);
    }
    const resume = !w && parked && parked.game === folder && (!room || room === (frameRoom(frame) || parked.room));
    if (!resume) frame.src = AcePaths.path(folder) + (r ? "?" + roomLink(folder, r) + w : "");   // another game: leaves the old one
    parked = null;
    drawResume();
    frame.hidden = false;
    document.body.classList.add("playing");
    playing = folder;
    frame.focus();
    if (resume) try { frame.contentWindow.dispatchEvent(new Event("resize")); } catch { /* not ours */ }
  }
  D && (D.closeGame = () => {
    const frame = $("gameFrame");
    if (frame && playing) { parked = { game: playing, room: frameRoom(frame) }; frame.hidden = true; }
    document.body.classList.remove("playing");
    playing = null;
    drawResume();
    drawLive();
  });
  function leaveParked() {
    const frame = $("gameFrame");
    if (frame) { frame.src = "about:blank"; frame.hidden = true; }    // leaving the page leaves its room
    parked = null;
    drawResume();
    drawLive();
  }
  function drawResume() {
    const box = $("resume");
    if (!box) return;
    box.hidden = !parked;
    if (parked) $("resumeTitle").textContent = `You're still in ${games[parked.game]?.title || parked.game}`;
  }
  $("resumeGo")?.addEventListener("click", () => parked && open(parked.game));
  $("resumeLeave")?.addEventListener("click", leaveParked);

  // ---- People ------------------------------------------------------------------------------------------------
  function avatar(id, hash) {
    const base = D && D.inDiscord ? location.origin + "/dcdn" : "https://cdn.discordapp.com";
    if (hash) return `${base}/avatars/${id}/${hash}.png?size=64`;
    let n = 0;
    try { n = Number(BigInt(id || "0") >> 22n) % 6; } catch { /* not a Discord id */ }
    return `${base}/embed/avatars/${n}.png`;
  }
  const face = (name, src) => src ? `<img src="${esc(src)}" alt="" data-name="${esc(name)}">` : `<span class="initial">${esc((name || "?").charAt(0).toUpperCase())}</span>`;
  document.addEventListener("error", e => {           // a picture that won't load becomes the person's initial
    const img = e.target;
    if (img.tagName !== "IMG" || !img.dataset.name) return;
    const s = document.createElement("span");
    s.className = "initial";
    s.textContent = img.dataset.name.trim().charAt(0).toUpperCase() || "?";
    img.replaceWith(s);
  }, true);

  function drawPeople() {
    const list = people.length ? people : me ? [me] : [];
    $("people").innerHTML = list.map(p => {
      const where = live.find(r => r.players.includes(p.name.slice(0, 20)));
      return `<li class="${me && p.id === me.id ? "me-face" : ""}">${face(p.name, avatar(p.id, p.avatar))}<span>${esc(p.name)}</span>${where ? `<span class="where">${esc(games[where.game]?.title || where.game)}</span>` : ""}</li>`;
    }).join("") || `<li class="muted">…</li>`;
  }

  // ---- Rooms open in this call -------------------------------------------------------------------------------
  function drawLive() {
    const box = $("live");
    box.innerHTML = live.length ? live.map(r => {
      const g = games[r.game] || { title: r.game, art: "", style: "" };
      const who = r.players.length ? r.players.slice(0, 4).join(", ") + (r.players.length > 4 ? ` +${r.players.length - 4}` : "") : "Nobody in it right now";
      const watch = r.inGame && r.canWatch && !(me && r.players.includes(me.name.slice(0, 20)));
      return `<div class="live-wrap"><button class="live-room" type="button" data-game="${esc(r.game)}" data-room="${esc(r.room)}" style="${esc(g.style)}">
        <span class="mini-art">${g.art.replace(/<div class="art">|<\/div>/g, "")}</span>
        <span><b><i class="pulse"></i>${esc(g.title)}</b><small>${esc(who)}${r.watchers ? ` · 👀 ${r.watchers}` : ""}</small></span><span class="go">Join</span></button>` +
        (watch ? `<button class="watch-btn" type="button" data-watch data-game="${esc(r.game)}" data-room="${esc(r.room)}" title="Watch without taking a seat">👀 Watch</button>` : "") + `</div>`;
    }).join("") : `<p class="muted">Nothing yet. Pick a game below and everyone in the call can jump in.</p>`;
    drawElsewhere();
    document.querySelectorAll("#shelves a.game").forEach(a => {
      const r = live.find(x => x.game === a.dataset.game);
      a.classList.toggle("has-room", !!r);
      let badge = a.querySelector(".room-badge");
      if (r && !badge) { badge = document.createElement("span"); badge.className = "room-badge"; a.appendChild(badge); }
      if (badge) { if (r) badge.textContent = `${r.players.length || "Open"} playing`; else badge.remove(); }
      if (badge && r && !r.players.length) badge.textContent = "Open";
    });
    drawPeople();
  }
  $("live").addEventListener("click", e => {
    const b = e.target.closest(".live-room, [data-watch]");
    if (b) open(b.dataset.game, b.dataset.room, b.hasAttribute("data-watch"));
  });

  // ---- Games on elsewhere (the website, the Hangout, other calls): watch them from here -----------------------
  function drawElsewhere() {
    const box = $("elsewhere");
    if (!box) return;
    const here = new Set(live.map(r => r.room));
    const list = elsewhere.filter(r => r.inGame && !here.has(r.room) && games[r.game]);
    box.hidden = !list.length;
    $("elsewhereList").innerHTML = list.map(r => {
      const g = games[r.game];
      const who = r.players.slice(0, 4).join(", ") + (r.players.length > 4 ? ` +${r.players.length - 4}` : "") + (r.bots ? ` + ${r.bots} bot${r.bots > 1 ? "s" : ""}` : "");
      return `<button class="live-room" type="button" data-watch data-game="${esc(r.game)}" data-room="${esc(r.room)}" style="${esc(g.style)}">
        <span class="mini-art">${g.art.replace(/<div class="art">|<\/div>/g, "")}</span>
        <span><b><i class="pulse"></i>${esc(g.title)}</b><small>${esc(who)}${r.watchers ? ` · 👀 ${r.watchers}` : ""}</small></span><span class="go">Watch</span></button>`;
    }).join("");
  }
  async function loadElsewhere() {
    try {
      const r = await fetch(AceLive.SERVER + "/api/live", { cache: "no-store" });
      elsewhere = r.ok ? ((await r.json()).games || []) : [];
    } catch { elsewhere = []; }
    drawElsewhere();
  }
  $("elsewhereList")?.addEventListener("click", e => {
    const b = e.target.closest("[data-watch]");
    if (b) open(b.dataset.game, b.dataset.room, true);
  });
  loadElsewhere();
  setInterval(() => { if (!document.hidden && !playing) loadElsewhere(); }, 15000);

  // Someone in the call opened a game: show it, and take everyone still on the picker there in a few seconds.
  function toast(r, countdown) {
    clearInterval(timer);
    pending = r;
    const g = games[r.game] || { title: r.game };
    const host = people.find(p => p.name.slice(0, 20) === r.by);
    $("toastFace").src = host ? avatar(host.id, host.avatar) : avatar("0", "");
    $("toastTitle").textContent = `${r.by || "Someone"} opened ${g.title}`;
    $("toast").hidden = false;
    let left = countdown;
    const tick = () => {
      $("toastSub").textContent = left ? `Taking you there in ${left}…` : "Everyone in the call can join.";
      if (countdown && left-- <= 0) { clearInterval(timer); open(r.game, r.room); }
    };
    tick();
    if (countdown) timer = setInterval(tick, 1000);
    window.AceFX?.sound?.("ding");
  }
  $("toastGo").addEventListener("click", () => pending && open(pending.game, pending.room));
  $("toastStay").addEventListener("click", () => { clearInterval(timer); pending = null; $("toast").hidden = true; });

  function gotRooms(rooms) {
    live = Array.isArray(rooms) ? rooms : [];
    const codes = new Set(live.map(r => r.room));
    if (known) {
      const fresh = live.find(r => !known.has(r.room) && (!me || r.by !== me.name.slice(0, 20)));
      if (fresh && !playing && !parked) toast(fresh, 5);         // not while you're already in a game
    } else if (live.length === 1 && !playing && !parked) {
      toast(live[0], 0);                              // you opened the activity after someone started a game
    }
    if (pending && !codes.has(pending.room)) { clearInterval(timer); pending = null; $("toast").hidden = true; }
    known = codes;
    drawLive();
  }

  function listen() {
    const socket = AceLive.connect();
    socket.on("connect", () => socket.emit("call", { call: D.call, playerId: AceLive.playerId() }, r => {
      if (r?.error) return note(r.error);
      note("");
      const back = (r.mine || [])[0];               // Discord dropped you mid-game: straight back to your seat
      if (back && !playing && !parked) { known = new Set((r.rooms || []).map(x => x.room)); open(back.game, back.room); }
      gotRooms(r.rooms);
    }));
    socket.on("call", d => gotRooms(d.rooms));
    socket.on("connect_error", () => note("The games server is offline, so online rooms can't open right now. It runs on the ACE host's PC."));
  }

  function note(t) { $("note").textContent = t; $("note").hidden = !t; }
  function setMe(text, cls) { $("me").className = "me " + (cls || ""); $("meText").textContent = text; }

  // ---- Discord sign-in ---------------------------------------------------------------------------------------
  async function signIn() {
    if (!D.inDiscord) {                              // ?dctest=1 on the PC: no Discord, pretend to be signed in
      const name = AceLive.name() || "Tester";
      AceLive.setName(name);
      me = { id: AceLive.playerId(), name, avatar: "" };
      return;
    }
    const sdk = await D.ready;
    setMe("Asking Discord who you are…");
    const { code } = await sdk.commands.authorize({
      client_id: D.clientId, response_type: "code", state: "", prompt: "none", scope: ["identify"],
    });
    let r;
    for (let i = 0; ; i++) {                        // a slow first trip through Discord's proxy: try again before giving up
      try {
        r = await fetch(D.play + "/api/discord/token", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, app: "games" }),
        });
        break;
      } catch (e) {
        if (i >= 2) throw e;
        await new Promise(res => setTimeout(res, 1500));
      }
    }
    const d = await r.json().catch(() => ({ error: `The games server answered ${r.status}. Close ACE Games and open it again.` }));
    if (!r.ok) throw new Error(d.error || "Discord sign-in failed.");
    await sdk.commands.authenticate({ access_token: d.access_token });
    me = d.user;
    AceLive.setName(me.name);                        // every game's "Your name"
    AceLive.store.set("ace-player", "d" + me.id);    // the same seat on every game page and after a refresh
    if (d.ticket) AceLive.store.set("ace-discord-ticket", d.ticket);   // proof of who you are (the cinema's OBS key)
    const fill = list => {
      people = (list || []).map(p => ({ id: p.id, name: p.nickname || p.global_name || p.username || "Player", avatar: p.avatar || "" }));
      drawPeople();
    };
    sdk.commands.getInstanceConnectedParticipants().then(x => fill(x.participants)).catch(() => {});
    sdk.subscribe("ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE", x => fill(x.participants)).catch(() => {});
  }

  loadGames().catch(() => { $("shelves").innerHTML = `<p class="muted">Couldn't load the games. Close ACE Games and open it again.</p>`; });
  if (!D) {
    setMe("Open this from a Discord call", "bad");
    note("This is the ACE Games Discord Activity. Open it with the rocket button in a Discord voice call, or play on games.aceclan.lol.");
    return;
  }
  signIn().then(() => {
    setMe("", "ok");
    $("me").innerHTML = `${face(me.name, avatar(me.id, me.avatar))}<span>${esc(me.name)}</span>`;
    drawPeople();
    listen();
  }).catch(e => {
    console.warn("ACE Games activity:", e);
    let msg = e && e.message;
    if (e && e.code !== undefined && !String(msg || "").includes(" ")) msg = `Discord said no (${e.code}${msg ? ": " + msg : ""}).`;
    if (msg === "Failed to fetch") msg = "The games server is offline. It runs on the ACE host's PC.";
    setMe("Not signed in", "bad");
    note(msg || "Discord sign-in failed. Close ACE Games and open it again.");
    listen();                                         // still show what's open; games ask for a name instead
  });
})();
