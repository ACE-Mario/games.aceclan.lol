// "Watch how to play": the narrated How to play video of a game, in a pop-up player.
//
// The videos are too big for git / GitHub Pages, so they live in a folder on the ACE host's PC and the games server
// streams them (server/howto_videos.py, /api/howto/...). That means:
//   - the button only shows when the server is up AND has a video for this game (no file = no button, as before);
//   - the video comes through the same address as everything else live (play.aceclan.lol, or Discord's proxy inside
//     the ACE Games activity, via AceLive.SERVER), so it plays inside Discord too;
//   - the server answers range requests, so the player's seek bar works without downloading the whole file.
//
// Use: AceHowtoVideo.button(game, spot)  `spot` is the element the button goes into (room.js passes the How to play
// box's <h2> or its Listen bar). Safe to call again and again: a spot that already has the button is left alone.
// AceHowtoVideo.open(game) opens the player directly. Needs shared/live.js (AceLive) on the page.
window.AceHowtoVideo = (() => {
  const SERVER = () => (window.AceLive && AceLive.SERVER) || "https://play.aceclan.lol";
  let listing = null;          // one /api/howto/videos request per page: Promise<{game: {v, size}}>

  // Which games have a video. Any failure (server off, slow Discord proxy) = no videos, so no buttons.
  function videos() {
    if (!listing) {
      listing = (async () => {
        for (let attempt = 0; attempt < 2; attempt++) {        // a cold Discord proxy can miss the first try
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 9000);
          try {
            const r = await fetch(SERVER() + "/api/howto/videos", { signal: ctl.signal, cache: "no-store" });
            if (r.ok) return (await r.json()).videos || {};
          } catch { /* try again once, then give up quietly */ } finally { clearTimeout(timer); }
        }
        return {};
      })();
      // Forget a failed (empty) answer after a while, so a server that comes up later still gets its buttons.
      listing.then(v => { if (!Object.keys(v).length) setTimeout(() => { listing = null; }, 30000); });
    }
    return listing;
  }

  // The page's own styles for the button and the player (one <style>, added the first time it's needed), in the
  // shared "matte game night" look (shared/site.css tokens, with fallbacks for pages that don't load it).
  function styles() {
    if (document.getElementById("ace-howto-video-css")) return;
    const s = document.createElement("style");
    s.id = "ace-howto-video-css";
    s.textContent = `
      .howto-watch { font-size: .78rem; padding: 4px 12px; letter-spacing: .02em; margin-right: 8px; }
      .rules summary h2 .howto-watch { margin-left: auto; }
      .rules summary h2 .howto-watch + .listen { margin-left: 0; }
      .howto-pop { position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center;
        background: rgba(6, 6, 10, .82); padding: 3vh 3vw; }
      .howto-pop .hv-box { width: min(100%, calc(94vh * 16 / 9 - 90px), 1280px); display: flex; flex-direction: column; gap: 10px; }
      .howto-pop .hv-top { display: flex; align-items: center; gap: 12px; color: var(--text, #eceaf3); }
      .howto-pop .hv-top h2 { margin: 0; flex: 1; font-size: 1.05rem; }
      .howto-pop video { width: 100%; aspect-ratio: 16 / 9; background: #000; border-radius: var(--r-sm, 8px);
        box-shadow: 0 20px 60px rgba(0, 0, 0, .6); }
      .howto-pop .hv-msg { margin: 0; color: var(--muted, #a4a1b3); font-size: .9rem; }`;
    document.head.appendChild(s);
  }

  // A nice title for the pop-up: the page's own game name from its <title> ("Bomb Squad · ACE Games" -> "Bomb Squad").
  const titleOf = () => (document.title || "").split(/\s[·|–-]\s/)[0].trim() || "How to play";

  let pop = null;              // the open player, if any
  function close() {
    if (!pop) return;
    const v = pop.querySelector("video");
    v.pause();
    v.removeAttribute("src");  // stops the download too, not just the picture
    v.load();
    pop.remove();
    pop = null;
    document.removeEventListener("keydown", onKey, true);
  }
  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  }

  async function open(game) {
    const info = (await videos())[game];
    if (!info) return;
    close();
    styles();
    // Don't talk over the video: stop the spoken How to play (room.js Listen) and any host line that's playing.
    if (window.AceRoom && AceRoom.stopHowto) AceRoom.stopHowto();
    else if (window.AceVoice && AceVoice.stop) AceVoice.stop();
    pop = document.createElement("div");
    pop.className = "howto-pop";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-modal", "true");
    pop.setAttribute("aria-label", "How to play video");
    pop.innerHTML = `
      <div class="hv-box">
        <div class="hv-top"><h2></h2><button class="btn sm hv-close" type="button">Close ✕</button></div>
        <video controls autoplay playsinline preload="metadata"></video>
        <p class="hv-msg" hidden>The video couldn't load. The game server may have just restarted: try again in a minute.</p>
      </div>`;
    pop.querySelector("h2").textContent = titleOf() + ": how to play";
    const v = pop.querySelector("video");
    // ?v= is the file's modified time, so a new take of the video is never served from an old cache.
    v.src = `${SERVER()}/api/howto/video/${encodeURIComponent(game)}?v=${info.v}`;
    v.addEventListener("error", () => { pop && (pop.querySelector(".hv-msg").hidden = false); });
    pop.querySelector(".hv-close").addEventListener("click", close);
    pop.addEventListener("click", e => { if (e.target === pop) close(); });     // click outside the video closes it
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(pop);
    pop.querySelector(".hv-close").focus({ preventScroll: true });
    v.play().catch(() => { /* autoplay refused: the controls are there to press play */ });
  }

  // Puts a "▶ Watch video" button in `spot` once we know this game has a video.
  async function button(game, spot) {
    if (!game || !spot) return;
    const list = await videos();
    if (!list[game] || !spot.isConnected || spot.querySelector(".howto-watch")) return;
    styles();
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn sm howto-watch";
    b.textContent = "▶ Watch video";
    b.title = "Watch a short narrated video of how to play";
    b.addEventListener("click", e => {
      e.preventDefault();      // inside a <summary> the click would fold the How to play box
      e.stopPropagation();
      open(game);
    });
    // Before Listen, so the two sit together in the same order everywhere. In a <summary>'s <h2> the button goes
    // after the "How to play" words; in a Listen bar it goes first.
    if (spot.tagName === "H2") spot.insertBefore(b, spot.querySelector(".listen"));
    else spot.prepend(b);
  }

  return { button, open, close, videos };
})();
