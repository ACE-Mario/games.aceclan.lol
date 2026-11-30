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

  // Is the server running? Resolves to true or false within about 4 seconds.
  async function isOnline() {
    if (!window.io) return false;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(SERVER + "/health", { signal: ctl.signal, cache: "no-store" });
      clearTimeout(t);
      return r.ok;
    } catch { return false; }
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

  function connect() {
    if (!DC) return window.io(SERVER, { transports: ["websocket", "polling"], reconnectionDelayMax: 4000 });
    const socket = window.io(location.origin, { path: DC.socketPath, transports: ["websocket", "polling"], reconnectionDelayMax: 4000 });
    const emit = socket.emit.bind(socket);
    socket.emit = (ev, data, ...rest) =>                 // a room made in a Discord call belongs to that call
      emit(ev, ev === "create" && data && typeof data === "object" && DC.call ? { ...data, call: DC.call } : data, ...rest);
    return socket;
  }

  return {
    SERVER, store, playerId, isOnline, connect, mine,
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
