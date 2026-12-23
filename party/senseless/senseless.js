// ACE Senseless room page: start screen, lobby (pick who's blind, deaf and mute), the results screen, and
// mounting the 3D game (game.js) while a level is on. Rules are in server/games/senseless.py.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ROLES = [
    { id: "blind", name: "Blind", color: "#f5a524", icon: "👁",
      can: ["Talk", "Hear everything, in 3D"], cant: "See. Your screen stays dark. Clap to see the room by echo for a moment.",
      tip: "Best with headphones. You're the ears of the team." },
    { id: "deaf", name: "Deaf", color: "#2bb3a3", icon: "👂",
      can: ["See everything", "Talk"], cant: "Hear. No game sound, no voices. Sounds show as ripples and captions.",
      tip: "You're the eyes and the voice. Nobody can tell you anything out loud." },
    { id: "mute", name: "Mute", color: "#8b7bff", icon: "👄",
      can: ["See everything", "Hear everything"], cant: "Talk. Your mic stays off. Hand signals, pings, taps and claps only.",
      tip: "You're the bridge: the only one who gets both halves." },
  ];
  let game = null, loading = null;

  function lobby(s, api) {
    const el = $("lobbyArt");
    el.hidden = false;
    const seated = s.players.filter(p => p.role === "player");
    const pickOf = id => (s.picks || {})[id] || "any";
    const me = s.you;
    const cards = ROLES.map(R => {
      const who = seated.filter(p => pickOf(p.id) === R.id);
      const mine = pickOf(me) === R.id;
      return `<article class="sl-rcard${mine ? " mine" : ""}${who.length ? " taken" : ""}" style="--rc:${R.color}">
        <div class="sl-rart"><span>${R.icon}</span><i></i></div>
        <h3>${R.name}</h3>
        <ul>${R.can.map(c => `<li class="can">${esc(c)}</li>`).join("")}<li class="cant">${esc(R.cant)}</li></ul>
        <p class="sl-tip">${esc(R.tip)}</p>
        <div class="sl-who">${who.length ? who.map(p => `<span>${esc(p.name)}${p.id === me ? " (you)" : ""}</span>`).join("") : "<em>Nobody yet</em>"}</div>
        ${s.spectating || seated.every(p => p.id !== me) ? "" : `<button type="button" class="btn ${mine ? "" : "primary"}" data-role="${mine ? "any" : R.id}">${mine ? "Change my mind" : "I'll be " + R.name.toLowerCase()}</button>`}
      </article>`;
    }).join("");
    const anyone = seated.filter(p => !ROLES.some(R => R.id === pickOf(p.id)));
    const results = s.over && s.started ? resultsHtml(s) : "";
    el.innerHTML = `${results}
      <header class="sl-lobby-head">
        <p class="sl-kicker">ACE Clan presents</p>
        <h2>The Quiet Works</h2>
        <p>Three of you wake up inside a sealed facility. One can't see, one can't hear, one can't speak. Get everyone out.</p>
      </header>
      <div class="sl-rcards">${cards}</div>
      <p class="sl-any">${anyone.length ? `Any role is fine for: ${anyone.map(p => esc(p.name)).join(", ")}. Free roles are handed out at random when the game starts.` : "Everyone has picked."}</p>
      <ul class="sl-musts">
        <li><b>Leave Discord voice</b> while you play. The game has proximity voice that keeps the rules: the deaf player hears nothing, the mute player's mic never opens, and you only hear people near you.</li>
        <li>Allow the microphone when your browser asks (not the mute). Headphones help a lot.</li>
        <li>No typing in the game. Talk, listen, look, clap and use hand signals.</li>
      </ul>`;
    el.querySelectorAll("[data-role]").forEach(b => b.addEventListener("click", () => api.send("pick_role", { role: b.dataset.role })));
  }

  function resultsHtml(s) {
    const splits = s.splits || [];
    const total = splits.reduce((a, x) => a + x.secs, 0);
    const f = s.falls || {};
    const fmt = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
    const won = s.phase === "won";
    return `<section class="sl-results ${won ? "won" : ""}">
      <p class="sl-kicker">${won ? "You got out" : "Run over"}</p>
      <h2>${won ? "Escaped the Quiet Works" : esc(s.result || "Game over")}</h2>
      <div class="sl-stats">
        <div><b>${fmt(total)}</b><small>total time</small></div>
        <div><b>${splits.length}</b><small>levels cleared</small></div>
        <div><b>${(f.blind || 0) + (f.deaf || 0) + (f.mute || 0)}</b><small>falls and zaps</small></div>
        <div><b>${s.claps || 0}</b><small>claps</small></div>
      </div>
      ${splits.length ? `<ol class="sl-splits">${splits.map(x => `<li><span>${esc(x.name)}</span><b>${fmt(x.secs)}</b></li>`).join("")}</ol>` : ""}
    </section>`;
  }

  function render(s, api) {
    const inGame = s.started && !s.over && !!s.level;
    document.body.classList.toggle("sl-playing", inGame);
    if (inGame) {
      $("lobbyArt").hidden = true;
      $("play").hidden = false;
      if (game) { game.update(s); return; }
      if (!loading) {
        loading = import("./game.js?v=20261223a").then(m => {
          game = m.mount({ root: $("play"), api });
          game.update(api.state || s);
        }).catch(e => {
          console.error(e);
          $("play").innerHTML = `<div class="sl-nogl"><h2>The game couldn't load</h2><p>${esc(e.message || e)}</p><p>Reload the page to try again.</p></div>`;
        }).finally(() => { loading = null; });
      }
      return;
    }
    if (game) { game.unmount(); game = null; }
    $("play").hidden = true;
    api.status(s.over ? "Run over" : "Lobby", s.over ? "The leader can start again" : "Pick your roles", s.over ? "" : "go");
    lobby(s, api);
  }

  AceRoom.start({
    game: "senseless",
    title: "ACE Senseless",
    blurb: "Three players. One can't see, one can't hear, one can't talk. Get out of the Quiet Works together, with proximity voice, hand signals and a lot of clapping.",
    players: "3 players (Practice works with 1 or 2). Each on their own computer, with headphones.",
    options: [
      { key: "mode", label: "Team", choices: [["team", "Full team: blind, deaf and mute"], ["practice", "Practice: 1 or 2 players"]] },
      { key: "start", label: "Start at", choices: [["first", "From the first level"], ["pick", "Carry on from the furthest level reached"]] },
    ],
    lobbyText: (s, text) => {
      const seated = s.players.filter(p => p.role === "player").length;
      if (s.options && s.options.mode === "team" && seated !== 3) return `ACE Senseless needs exactly 3 players with a seat (${seated} now). Or pick Practice.`;
      return text;
    },
    iWon: s => s.phase === "won",
    seatTag: (i, s) => {
      const x = s.seats[i];
      const r = x && (s.roleOf || {})[x.id];
      return r ? r[0].toUpperCase() + r.slice(1) : "";
    },
    rules: `<ol>
      <li>Three roles: <b>Blind</b> (dark screen, clap to see by echo), <b>Deaf</b> (no sound or voices at all) and <b>Mute</b> (no microphone). Pick one each in the lobby.</li>
      <li>The game enforces it: the server never sends the blind what's written on walls, never sends the deaf what anything sounds like, and the mute's mic never opens.</li>
      <li>Puzzles are split between the senses. Some codes are only written, some only played. Plates need people standing on them, doors open on far sides.</li>
      <li>Voice is proximity: you hear people near you, walls muffle them and glass cuts them off. Claps carry far.</li>
      <li>Hand signals (<b>Q</b>), pings (<b>F</b>) and taps (<b>G</b>) are how the mute talks, and how anyone talks to the deaf.</li>
      <li>Falling or touching a laser sends you back to the last checkpoint. <b>R</b> goes back by choice. Everyone on the exit pad clears the level.</li>
      <li>The leader can restart or skip a level from the admin panel (Skip turn).</li>
    </ol>`,
    canSkip: true,
    render,
  });
})();
