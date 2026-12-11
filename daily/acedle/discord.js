// Opened by Discord as an Activity (in a voice call)? Then load Discord sign-in and the "In this call" panel
// before the game starts. A file of its own, not inline, because Discord's page rules may block inline scripts.
(() => {
  const q = new URLSearchParams(location.search);
  if (!q.has("frame_id")) return;
  // Put back the referrer from before ../../shared/discord-start.js redirected here: the SDK sends its messages to it,
  // and Discord ignores them if they're addressed to our own address instead.
  const ref = q.get("ace_ref");                  // "none": Discord sent no referrer, so the SDK should use "*"
  if (ref === "none" || /^https:\/\/([a-z]+\.)?discord(app)?\.com(\/|$)/.test(ref || "")) {
    const value = ref === "none" ? "" : ref;
    try { Object.defineProperty(document, "referrer", { get: () => value, configurable: true }); } catch { /* keep going */ }
  }
  // Discord's page shim blocks document.write ("disabled in embedded apps", Dec 2026): add the scripts as tags that
  // run in order, and let acedle.js wait for them (window.AceActivityLoading) before it starts.
  const add = src => new Promise(res => {
    const el = document.createElement("script");
    el.src = src; el.async = false;
    el.onload = el.onerror = res;                  // a failed script still lets the game start (as on the web)
    document.head.appendChild(el);
  });
  window.AceActivityLoading = Promise.all(["vendor/discord-sdk.js?v=2.5.0", "vendor/socket.io.min.js?v=4.7.5", "activity.js?v=20261211b"].map(add));
})();
