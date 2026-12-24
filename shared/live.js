// Connection to the ACE Games live server (server/server.py), shared by every game.
// On games.aceclan.lol it talks to https://play.aceclan.lol (the tunnel to the host's PC).
// When the page is opened from the server itself (http://localhost:5050) it uses that.
// Inside Discord (the ACE Games activity, shared/discord-game.js) it goes through Discord's proxy, and rooms
// people create are tied to the voice call, so everyone in the call lands in the same room.
window.AceLive = (() => {
  const DC = window.AceDiscord || null;
  const onServer = ["localhost", "127.0.0.1"].includes(location.hostname);
  const SERVER = DC ? DC.play : onServer ? location.origin : "https://play.aceclan.lol";

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked storage: keep going */ } },
  };

  // A random id for this browser, so a refresh puts you back in your seat.
  let memId = "";
  function playerId() {
    let id = store.get("ace-player") || memId;
    if (!/^[A-Za-z0-9]{8,40}$/.test(id)) {
      const abc = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => abc[b % abc.length]).join("");
      store.set("ace-player", id);
      memId = id;
    }
    return id;
  }

  // Is the server running? Asks twice before saying no: inside Discord the first request goes through Discord's
  // proxy and the tunnel to the PC, and can take several seconds when nothing has warmed them up yet (a single
  // 4 second try used to say "offline" while the server was fine). Resolves to true or false within ~20 seconds.
  async function isOnline() {
    if (!window.io) return false;
    const waits = DC ? [9000, 10000] : [6000, 8000];
    for (const [i, ms] of waits.entries()) {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), ms);
        const r = await fetch(SERVER + "/health", { signal: ctl.signal, cache: "no-store" });
        clearTimeout(t);
        if (r.ok) return true;
      } catch { /* timed out or no answer: try again */ }
      if (i < waits.length - 1) await new Promise(res => setTimeout(res, 1000));
    }
    return false;
  }

  // Keeps showing whether the server is up on a start screen: checks now, and while it's down, again every
  // 5 seconds for as long as the element is on the page, so a server that comes up (or a slow first answer)
  // fixes the message by itself. show(up) is called with each result.
  function watchOnline(el, show) {
    const check = () => isOnline().then(up => {
      if (!el.isConnected) return;
      show(up);
      if (!up) setTimeout(check, 5000);
    });
    check();
  }

  // Games on right now where this browser (or Discord account) has a seat: after the page was closed or Discord
  // reloaded the activity, the game page uses this to put you straight back in. Resolves to [] if anything fails.
  async function mine(game) {
    if (!window.io) return [];
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 3000);
      const r = await fetch(SERVER + "/api/rejoin", {
        method: "POST", body: JSON.stringify({ playerId: playerId(), game: game || "" }),
        headers: { "Content-Type": "text/plain" }, signal: ctl.signal, cache: "no-store",
      });
      clearTimeout(t);
      return r.ok ? ((await r.json()).games || []) : [];
    } catch { return []; }
  }

  // A message from the ACE host (games.aceclan.lol/admin): "restarting in 30 seconds", "this room was closed"...
  // Shown as a banner at the top of any game page, on top of everything (the Hangout's 3D view too).
  let noticeBox = null;
  function showNotice(m) {
    if (!m || !m.text || !document.body) return;
    if (!noticeBox) {
      noticeBox = document.createElement("div");
      noticeBox.setAttribute("role", "status");
      noticeBox.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483000;" +
        "display:flex;flex-direction:column;gap:8px;width:min(560px,calc(100vw - 24px));pointer-events:none";
      document.body.appendChild(noticeBox);
    }
    const card = document.createElement("div");
    const warn = m.kind === "warn";
    card.style.cssText = "pointer-events:auto;display:flex;gap:12px;align-items:flex-start;padding:12px 14px;" +
      "border-radius:14px;font:500 15px/1.35 system-ui,sans-serif;color:#f4f1ea;box-shadow:0 10px 30px rgba(0,0,0,.45);" +
      "background:" + (warn ? "#4a2a12" : "#232033") + ";border:1px solid " + (warn ? "#f0a04b" : "#8d7cf0");
    const text = document.createElement("div");
    text.style.flex = "1";
    const who = document.createElement("b");
    who.textContent = (m.from || "ACE host") + ": ";
    text.append(who, document.createTextNode(String(m.text)));
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "\u00d7";
    x.setAttribute("aria-label", "Close");
    x.style.cssText = "background:none;border:0;color:inherit;font-size:20px;line-height:1;cursor:pointer;padding:0 2px";
    x.onclick = () => card.remove();
    card.append(text, x);
    noticeBox.appendChild(card);
    while (noticeBox.children.length > 3) noticeBox.firstChild.remove();
    setTimeout(() => card.remove(), 20000);
  }

  function connect() {
    let socket;
    if (!DC) socket = window.io(SERVER, { transports: ["websocket", "polling"], reconnectionDelayMax: 4000 });
    else {
      socket = window.io(location.origin, { path: DC.socketPath, transports: ["websocket", "polling"], reconnectionDelayMax: 4000 });
      const emit = socket.emit.bind(socket);
      socket.emit = (ev, data, ...rest) =>               // a room made in a Discord call belongs to that call
        emit(ev, ev === "create" && data && typeof data === "object" && DC.call ? { ...data, call: DC.call } : data, ...rest);
    }
    socket.on("ace-notice", showNotice);
    return socket;
  }

  return {
    SERVER, store, playerId, isOnline, watchOnline, connect, mine, showNotice,
    name: () => (store.get("ace-name") || "").slice(0, 20),
    setName: n => store.set("ace-name", n.trim().slice(0, 20)),
  };
})();

// Effects (shared/fx.js) are optional. Every game page loads this file first, so if a page
// doesn't load fx.js (an old copy still in someone's browser cache), the games carry on without
// sounds or animations instead of stopping. fx.js, when loaded, replaces this.
window.AceFX = window.AceFX || {
  sound() {}, soundButton() {}, setMuted() {}, muted: true, confetti() {}, banner() {}, pulse() {}, slide() {},
  fly: () => Promise.resolve(),
  countUp(el, from, to, fmt = String) { if (el) el.textContent = fmt(to); },
  snap: () => new Map(),
  avatar: () => Object.assign(document.createElement("span"), { hidden: true }),
  color: () => "#a78bfa", COLORS: [], still: () => true,
};
