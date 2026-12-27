// ACE voice lines: plays a game's recorded lines (host, narrator, "How to play"), and stays silent when a line
// hasn't been recorded yet. The lines are recorded in the Voice Booth (games.aceclan.lol/voicebooth) and land next
// to the game's page:
//
//   <game folder>/voice/lines.json    [{ "id", "text", "context" }, ...]   lines the game plays at its own moments
//   <game folder>/voice/howto.json    the same, ids "howto-1", "howto-2"...  the spoken "How to play"
//   <game folder>/voice/<id>.ogg      one finished line (missing = not recorded yet = say nothing)
//
//   AceVoice.play("spin", "bankrupt")          -> Promise<boolean>: true once it has played, false if there's no file
//   AceVoice.play("spin", "bankrupt", { volume: 0.8, interrupt: false })   interrupt: false waits for the line before
//   AceVoice.has("spin", "bankrupt")           -> Promise<boolean>, checked once per page
//   AceVoice.lines("spin", "howto")            -> Promise<[{ id, text, context }]> ([] when there's no file)
//   AceVoice.sequence("spin", ids, { onLine }) -> plays several lines one after another (skips missing ones)
//   AceVoice.stop()                            stops whatever is playing
//   window "acevoice:line" event               fires as each line starts: detail { game, id, audio } (the <audio>)
//   AceVoice.enabled / AceVoice.setEnabled(b)  remembered per browser (localStorage "ace-voice"); off = never plays
//
// Paths are worked out from where this file was loaded, so it works on games.aceclan.lol, on the games server
// (localhost:5050) and inside Discord's proxy alike. Game folders come from shared/paths.js (AcePaths).
window.AceVoice = (() => {
  "use strict";
  const ROOT = new URL("..", (document.currentScript && document.currentScript.src) || location.href).href;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked: keep going */ } },
  };
  const found = new Map();            // url -> Promise<boolean>: is the file there?
  const lists = new Map();            // url -> Promise<lines>
  let current = null;                 // the <audio> playing now
  let chain = 0;                      // bumps when a sequence is stopped, so it doesn't carry on

  // The folder of a game's page as an absolute URL ("spin" -> https://.../gameshows/spin/).
  function folder(game) {
    const path = window.AcePaths ? AcePaths.path(game) : "/" + game + "/";
    return new URL(path.replace(/^\//, ""), ROOT).href;
  }
  const fileUrl = (game, id) => folder(game) + "voice/" + encodeURIComponent(id) + ".ogg";

  function has(game, id) {
    const url = fileUrl(game, id);
    if (!found.has(url)) {
      found.set(url, fetch(url, { method: "HEAD", cache: "no-cache" })
        .then(r => r.ok && !/text\/html/.test(r.headers.get("content-type") || ""), () => false));
    }
    return found.get(url);
  }

  function lines(game, set = "lines") {
    const url = folder(game) + "voice/" + set + ".json";
    if (!lists.has(url)) {
      lists.set(url, fetch(url, { cache: "no-cache" }).then(r => (r.ok ? r.json() : []))
        .then(d => (Array.isArray(d) ? d : (d && d.lines) || []).filter(l => l && l.id && l.text), () => []));
    }
    return lists.get(url);
  }

  function stop() {
    chain++;
    if (current) { current.pause(); current = null; }
  }

  // Plays one line. Resolves true when it finished, false when there's no recording (or sound is off / blocked).
  async function play(game, id, opts = {}) {
    if (!api.enabled || !(await has(game, id))) return false;
    if (opts.interrupt !== false) { if (current) current.pause(); }
    else while (current && !current.paused && !current.ended) await new Promise(r => current.addEventListener("ended", r, { once: true }));
    const a = new Audio(fileUrl(game, id));
    a.volume = opts.volume == null ? 1 : Math.max(0, Math.min(1, opts.volume));
    current = a;
    // Tell the page a line has started, with its <audio>: an animated How to play (Kangaroo Court's demo) follows
    // the voice by reading a.currentTime, so its pictures land on the words whatever length the recording is.
    try { window.dispatchEvent(new CustomEvent("acevoice:line", { detail: { game, id, audio: a } })); } catch { /* old browser */ }
    return new Promise(resolve => {
      const done = ok => { if (current === a) current = null; resolve(ok); };
      a.addEventListener("ended", () => done(true), { once: true });
      a.addEventListener("pause", () => { if (!a.ended) done(false); }, { once: true });
      a.addEventListener("error", () => done(false), { once: true });
      a.play().catch(() => done(false));          // the browser wants a click first: just stay silent
    });
  }

  // Several lines in a row; recorded ones only. onLine(line, index) fires as each one starts.
  async function sequence(game, list, opts = {}) {
    const my = ++chain;
    let played = 0;
    for (let i = 0; i < list.length; i++) {
      const ln = typeof list[i] === "string" ? { id: list[i] } : list[i];
      if (my !== chain) break;
      if (!(await has(game, ln.id))) continue;
      // warm up the next line while this one plays, so there's no gap while it downloads
      const nx = list[i + 1] && (typeof list[i + 1] === "string" ? list[i + 1] : list[i + 1].id);
      if (nx) { const warm = new Audio(); warm.preload = "auto"; warm.src = fileUrl(game, nx); }
      if (opts.onLine) opts.onLine(ln, i);
      if (await play(game, ln.id, opts)) played++;
      else if (my !== chain) break;                 // stopped half way
    }
    if (opts.onEnd && my === chain) opts.onEnd(played);
    return played;
  }

  const api = {
    enabled: store.get("ace-voice") !== "off",
    setEnabled(on) { api.enabled = !!on; store.set("ace-voice", on ? "on" : "off"); if (!on) stop(); },
    play, has, lines, sequence, stop, folder,
  };
  return api;
})();
