// Sends this page's crashes to Jerry's error inbox (the Errors tab on the Jerry dashboard), through the
// games server's /api/errors (inside Discord, the only server a page can reach is the games server).
// Load it first in <head>, before anything else, so it catches errors while the page is starting.
// It never shows anything to the player and never throws. At most 8 reports per page load, and the same
// error is sent once (then counted) so a broken animation loop doesn't send hundreds.
(() => {
  if (window.AceErrors) return;
  const MAX = 8;
  const seen = new Map();          // key -> {report, times}
  let sent = 0, timer = 0;

  const path = location.pathname;
  const source = /^\/hangout(\/|$)/.test(path) ? "hangout" : /^\/casino(\/|$)/.test(path) ? "casino" : "games-site";
  const local = ["localhost", "127.0.0.1"].includes(location.hostname);
  function server() {
    const dc = window.AceDiscord;
    if (dc && dc.play) return dc.play;
    if (/\.discordsays\.com$/.test(location.hostname)) return location.origin + "/play";
    return local ? location.origin : "https://play.aceclan.lol";
  }
  function version() {               // the ?v= of the page's own main script, e.g. hangout main.js?v=20261206d
    const s = [...document.scripts].reverse().find(x => /[?&]v=/.test(x.src) && !/\/shared\//.test(x.src));
    return s ? (s.src.match(/[?&]v=([^&]+)/) || [])[1] || "" : "";
  }
  function where(file, line, col) {
    if (!file) return "";
    return file.replace(/^https?:\/\/[^/]+/, "").replace(/\?.*$/, "") + (line ? ":" + line + (col ? ":" + col : "") : "");
  }
  function ignored(msg, file, stack) {
    const all = (msg || "") + " " + (file || "") + " " + (stack || "");
    return /(chrome|moz|safari)-extension:\/\//.test(all)             // someone's browser extension
      || /^Script error\.?$/.test(msg || "")                          // another site's script, no details
      || /ResizeObserver loop/.test(msg || "")                         // harmless browser warning
      || /^(AbortError|NotAllowedError)\b/.test(msg || "");            // autoplay/mic blocked, user cancelled
  }

  function flush() {
    timer = 0;
    const items = [];
    for (const v of seen.values()) {
      if (!v.times) continue;
      items.push(Object.assign({}, v.report, { times: v.times }));
      v.times = 0;
    }
    if (!items.length) return;
    try {
      fetch(server() + "/api/errors", {
        method: "POST", body: JSON.stringify(items), keepalive: true, mode: "cors",
        headers: { "Content-Type": "text/plain" },   // a "simple" request: no CORS preflight
      }).catch(() => {});
    } catch { /* offline or blocked: nothing to do */ }
  }

  function report(message, info) {
    try {
      info = info || {};
      message = String(message || "Unknown error").slice(0, 400);
      const stack = String(info.stack || "").slice(0, 4000);
      if (ignored(message, info.where, stack)) return;
      const key = message + "|" + (info.where || "");
      const old = seen.get(key);
      if (old) { old.times++; }
      else {
        if (sent >= MAX) return;
        sent++;
        seen.set(key, { times: 1, report: {
          source, kind: info.kind || "error", message, where: info.where || "", stack,
          page: path + (local ? " (local)" : window.AceDiscord && window.AceDiscord.inDiscord ? " (Discord)" : ""),
          version: version(),
          who: (() => { try { return (localStorage.getItem("ace-name") || "").slice(0, 20); } catch { return ""; } })(),
          extra: navigator.userAgent.replace(/^Mozilla\/5\.0 /, "").slice(0, 160),
        } });
      }
      if (!timer) timer = setTimeout(flush, 1500);
    } catch { /* never let the reporter itself break the page */ }
  }

  addEventListener("error", e => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) {
      // a script or stylesheet that failed to load (images are left out: missing art isn't a crash)
      const t = e.target, tag = (t.tagName || "").toLowerCase();
      if (tag === "script" || tag === "link") report("Failed to load " + tag + ": " + where(t.src || t.href), { kind: "load", where: where(t.src || t.href) });
      return;
    }
    report(e.message, { where: where(e.filename, e.lineno, e.colno), stack: e.error && e.error.stack });
  }, true);
  addEventListener("unhandledrejection", e => {
    const r = e.reason;
    const msg = r && r.message ? (r.name ? r.name + ": " : "") + r.message : String(r);
    report(msg, { kind: "promise", stack: r && r.stack, where: (() => {
      const m = String((r && r.stack) || "").match(/(https?:\/\/[^\s)]+):(\d+):(\d+)/);
      return m ? where(m[1], m[2], m[3]) : "";
    })() });
  });
  addEventListener("pagehide", flush);

  // For a game's own catch blocks: AceErrors.report("what went wrong", error)
  window.AceErrors = { report: (msg, err) => report(err && err.message ? msg + ": " + err.message : msg, { kind: "caught", stack: err && err.stack }) };
})();
