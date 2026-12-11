// ACE Games as a Discord Activity: the part every game page loads (before shared/live.js).
// Outside Discord it does nothing (window.AceDiscord stays null). Inside Discord (the page comes from
// <app id>.discordsays.com) it:
//  - remembers Discord's launch details (frame_id, instance_id, ...) for this tab, so moving between the
//    game picker (discord/) and a game keeps them, and puts Discord's referrer back (see shared/discord-start.js);
//  - points shared/live.js at the games server through Discord's proxy (/play, a URL Mapping in the portal);
//  - loads the Rajdhani font from this site (Google Fonts is outside the proxy);
//  - adds a "Games" button that goes back to the picker, and says hello to Discord (vendor SDK).
// Discord only takes the SDK's hello once per launch, so the picker page never goes away: it opens each game in a
// full-screen frame on top of itself (discord/hub.js), and a game page in that frame borrows the picker's details
// instead of starting the SDK again.
// Everyone in the same voice call is in the same "call" (Discord's instance id): the server keeps one room per
// game per call, so when one person opens Poker, the others' picker shows it and takes them there.
window.AceDiscord = (() => {
  const q = new URLSearchParams(location.search);
  const inDiscord = /\.discordsays\.com$/.test(location.hostname);
  let picker = null;                             // the picker page this game is framed in, if it is
  const embedded = q.get("embed") === "1";      // a page shown inside another ACE page (the Hangout's casino tables)
  try { if (window.parent !== window && window.parent.AceDiscord && (window.parent.AceDiscord.hub || embedded)) picker = window.parent.AceDiscord; } catch { /* not ours */ }
  if (picker) return framed(picker);
  const ss = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* blocked storage: keep going */ } },
  };
  let saved = null;
  try { saved = JSON.parse(ss.get("ace-dc") || "null"); } catch { saved = null; }
  if (q.has("frame_id")) {                       // a fresh launch from Discord (or ?dctest=1 for testing on the PC)
    const keep = new URLSearchParams(location.search);
    keep.delete("room");
    saved = { query: keep.toString(), test: !inDiscord && keep.has("dctest") };
    ss.set("ace-dc", JSON.stringify(saved));
  }
  if (!saved || (!inDiscord && !saved.test)) return null;

  const launch = new URLSearchParams(saved.query);
  const ref = launch.get("ace_ref");             // "none": Discord sent no referrer, so the SDK should use "*"
  if (inDiscord && (ref === "none" || /^https:\/\/([a-z]+\.)?discord(app)?\.com(\/|$)/.test(ref || ""))) {
    const value = ref === "none" ? "" : ref;
    try { Object.defineProperty(document, "referrer", { get: () => value, configurable: true }); } catch { /* keep going */ }
  }
  document.documentElement.classList.add("in-discord");
  const hub = /\/discord\/(index\.html)?$/.test(location.pathname);

  const api = {
    inDiscord, hub,
    call: launch.get("instance_id") || "",
    play: inDiscord ? location.origin + "/play" : location.origin,          // the games server
    socketPath: inDiscord ? "/play/socket.io" : "/socket.io",
    clientId: ss.get("ace-dc-app") || "",
    store: ss,
    // Open a page of the site (e.g. "poker", or "discord" for the picker), keeping Discord's launch details.
    go(folder, extra) {
      location.href = pathOf(folder) + "?" + saved.query + (extra ? "&" + extra : "");
    },
    sdk: null,
  };
  // Kept for the picker's "who's playing what": which game this page is.
  api.game = gameOf(location.pathname);
  extras(api);

  // The SDK needs frame_id in the address when it starts, so it starts now, before a game tidies the address.
  // The picker signs in (it knows the app id from the games server); game pages only say hello.
  if (inDiscord) {
    if (!/[?&]frame_id=/.test(location.search)) history.replaceState(history.state, "", location.pathname + "?" + saved.query + (q.get("room") ? "&room=" + encodeURIComponent(q.get("room")) : ""));
    // Discord's page shim blocks document.write ("disabled in embedded apps", Dec 2026), so the SDK and the hello
    // are added as script tags that run in order. D.ready exists at once; discord-hello.js settles it.
    api.ready = new Promise((res, rej) => { api.settleReady = res; api.failReady = rej; });
    api.ready.catch(() => {});
    const add = src => new Promise((res, rej) => {
      const el = document.createElement("script");
      el.src = src; el.async = false;
      el.onload = res; el.onerror = () => rej(new Error("Couldn't load " + src.split("?")[0]));
      document.head.appendChild(el);
    });
    Promise.all([add("/shared/vendor/discord-sdk.js?v=2.5.0"), add("/shared/discord-hello.js?v=20261211a")])
      .catch(e => { console.warn("ACE Games activity:", e); api.failReady(e); });
  }
  return api;

  // Game folders sit in category folders (shared/paths.js): "poker" is /cards-and-boards/poker/.
  function pathOf(folder) { return window.AcePaths ? AcePaths.path(folder) : "/" + folder + "/"; }
  function gameOf(path) { return window.AcePaths ? AcePaths.id(path) : (path.split("/")[1] || "").toLowerCase(); }

  // A game opened from the picker, in its frame: same games server and call, and "Games" just closes the frame.
  function framed(p) {
    document.documentElement.classList.add("in-discord");
    const a = {
      inDiscord: p.inDiscord, hub: false, framed: true, embedded, call: p.call, play: p.play, socketPath: p.socketPath,
      clientId: p.clientId, store: p.store, sdk: null,
      go(folder, extra) {
        if (!folder || folder === "discord") { if (p.closeGame) p.closeGame(); }
        else location.href = pathOf(folder) + (extra ? "?" + extra : "");
      },
      game: gameOf(location.pathname),
    };
    extras(a);
    return a;
  }

  // The font, the "Games" button and links that stay inside the activity.
  function extras(api) {
  const hub = api.hub;
  const font = document.createElement("style");
  font.textContent = ["600", "700"].map(w => `@font-face{font-family:"Rajdhani";font-style:normal;font-weight:${w};font-display:swap;src:url(/shared/fonts/rajdhani-${w}.woff2) format("woff2")}`).join("");
  document.head.appendChild(font);

  if (!hub && !api.embedded) {
    const css = document.createElement("style");
    css.textContent = `.dc-back{position:fixed;left:max(10px,env(safe-area-inset-left));bottom:max(10px,env(safe-area-inset-bottom));z-index:9000;
      display:inline-flex;align-items:center;gap:6px;padding:8px 13px 8px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.18);
      background:rgba(14,12,24,.82);color:#fff;font:700 14px/1 Rajdhani,system-ui,sans-serif;letter-spacing:.04em;text-transform:uppercase;
      cursor:pointer;backdrop-filter:blur(6px);box-shadow:0 6px 18px rgba(0,0,0,.35)}
      .dc-back:hover{background:rgba(124,58,237,.9)}.dc-back svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}`;
    document.head.appendChild(css);
    const add = () => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dc-back";
      b.title = "Back to the game picker";
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Games`;
      b.addEventListener("click", () => api.go("discord"));
      document.body.appendChild(b);
    };
    if (document.body) add(); else document.addEventListener("DOMContentLoaded", add);
  }

  // Links inside the site (the stage's ACE Games badge, "Play again" links) keep Discord's launch details,
  // and the site's home page means the game picker here.
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || a.target === "_blank" || e.defaultPrevented) return;
    const u = new URL(a.getAttribute("href"), location.href);
    if (u.origin !== location.origin || u.hash && u.pathname === location.pathname) return;
    const folder = gameOf(u.pathname);
    if (folder && !/^[a-z]+$/.test(folder)) return;
    e.preventDefault();
    api.go(folder || "discord", u.search.slice(1));
  });

  }
})();
