// "Who's on the sites right now" for the ACE host's admin page (aceclan.lol/admin).
//
// The same file is in all three site repos (aceclan.lol: /shared/presence.js, loaded by nav.js; hypixel.aceclan.lol:
// /shared/presence.js, loaded by shared/nav.js; games.aceclan.lol: /shared/presence.js, a <script> on every page).
// Change one, change all three.
//
// While a page is open it tells the games server (play.aceclan.lol, on the clan PC) "this tab is on this page",
// every 30 seconds and whenever the #route changes, and "off" when the tab closes. The server keeps that in memory
// only and forgets a tab 75 seconds after its last ping (server/suite.py in the games repo). What's sent:
//   tab   a random id for this tab (sessionStorage), v  a random id for this browser (localStorage),
//   path  the page + #route, title  the page title, name  the name picked on the games site (if any),
//   phone touch screen or not, away  tab in the background, ref  the other site they came from (host only).
// No IP addresses are kept; it never sends anything typed into a page.
//
// sendBeacon with text/plain: no CORS preflight, nothing waits for an answer, and a PC that's off costs nothing.
// Not sent: inside Discord (the activity proxy only allows its own routes), from file:// or localhost (unless a test
// sets window.ACE_PRESENCE_URL first), or from the admin pages themselves.
(() => {
  "use strict";
  if (window.__acePresence) return;            // loaded twice on one page: one is enough
  window.__acePresence = true;

  const host = location.hostname;
  const local = host === "localhost" || host === "127.0.0.1";
  const url = window.ACE_PRESENCE_URL || (local ? "" : "https://play.aceclan.lol/api/presence");
  if (!url || location.protocol === "file:" || /discordsays\.com$/.test(host) || window.AceDiscord) return;
  if (/^\/admin(\/|$)/.test(location.pathname)) return;      // the host looking at the admin page isn't a visitor

  const ABC = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => ABC[b % ABC.length]).join("");
  function kept(store, key) {                   // a random id kept in local/sessionStorage (or for this page only)
    try {
      let id = store.getItem(key);
      if (!/^[A-Za-z0-9]{8,40}$/.test(id || "")) { id = rid(); store.setItem(key, id); }
      return id;
    } catch { return rid(); }                   // storage blocked: still counted, just as a new visitor each page
  }
  const visitor = kept(localStorage, "ace-presence-v");
  const tab = kept(sessionStorage, "ace-presence-tab");

  function name() {                             // the games site's chosen name, when there is one
    try { return (localStorage.getItem("ace-name") || "").slice(0, 20); } catch { return ""; }
  }
  function ref() {                              // only the other site's name, and only when it's another site
    try {
      const r = document.referrer ? new URL(document.referrer).hostname : "";
      return r && r !== host ? r.replace(/^www\./, "") : "";
    } catch { return ""; }
  }
  const firstRef = ref();
  const phone = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);

  function send(kind) {
    const body = JSON.stringify({
      k: kind, tab, v: visitor, path: (location.pathname + location.hash).slice(0, 160),
      title: (document.title || "").slice(0, 80), name: name(), phone, away: document.hidden, ref: firstRef,
    });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }))) return;
    } catch { /* fall through to fetch */ }
    try { fetch(url, { method: "POST", body, mode: "no-cors", keepalive: true }).catch(() => {}); } catch { /* offline */ }
  }

  send("on");
  setInterval(() => send("on"), 30000);
  addEventListener("hashchange", () => send("on"));
  document.addEventListener("visibilitychange", () => send("on"));   // "away" flips straight away
  addEventListener("pagehide", () => send("off"));
  addEventListener("pageshow", e => { if (e.persisted) send("on"); });   // back from the browser's back/forward cache
})();
