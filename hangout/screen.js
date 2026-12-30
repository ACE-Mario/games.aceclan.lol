// ACE Hangout shared screen: a big screen in a room that everyone in the room watches together (the Cinema).
//
// What's on is kept by the hangout server (server/games/hangout.py, action "screen"): a queue, playing or paused, and
// the position at a moment on the server's clock. Every browser works out where the video should be now and nudges
// its own player to match (a tiny speed change for small drift, a jump for big drift), so everyone sees the same
// moment, and someone walking in halfway through a film lands in the right place.
//
// Four kinds of video:
//   file  a video in the cinema folder on the clan PC (G:\AceClan\cinema), streamed by the games server with range
//         requests. Drawn onto the 3D screen as a video texture. Works on the website and inside Discord.
//   yt    a YouTube video through YouTube's own embedded player (nothing is downloaded). A YouTube player can't be
//         drawn into 3D, so the screen becomes a see-through hole (kit.hole) and the player sits behind the 3D view,
//         bent to fit the screen exactly each frame. People in front of the screen still cover it. Website only:
//         Discord doesn't let activities load YouTube.
//   live  the OBS stream (MediaMTX on the clan PC, passed through the games server as HLS). Like a file.
//   ytpc  YouTube played by the clan PC's own Chrome (on its desktop 3), signed in to its YouTube Premium (no ads), and sent in
//         like the live stream (server/cinema_chrome.py, /api/cinema/yt/). Play, pause and skipping drive that
//         Chrome; here it's a live stream a few seconds behind. Works inside Discord too.
//
// Focus mode: the same player, full screen and flat (2D), still in sync. Esc or the button goes back. Keys there:
// Space/K play-pause, Left/Right (J/L) 10 s back/forward, M mute, F fill/fit, C subtitles, 1-6 reactions.
//
// Also (Dec 29 pass):
//   Subtitles   a .srt/.vtt next to a cinema-folder video (server/cinema.py) is read here and drawn under the picture:
//               on a strip just in front of the 3D screen, and as plain text in focus mode. CC turns them off for you.
//   Reactions   😂 😮 😱 ❤️ 👏 🍿 float up the side of everyone's view in the cinema (kit.net, nothing stored). They
//               drift up and fade slowly: nothing flashes or blinks.
//   Resume      the picker offers "Resume 1:02:13" for a video that came off the screen part way through, and a film
//               that "Play now" pushed back carries on from where it was (both kept by the server).
import * as THREE from "../shared/vendor/three-ace.min.js";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};
const ytId = url => {
  const s = String(url || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s.startsWith("http") ? s : "https://" + s);
    const host = u.hostname.replace(/^(www|m|music)\./, "");
    if (host === "youtu.be") return u.pathname.slice(1, 12);
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (u.searchParams.get("v")) return u.searchParams.get("v").slice(0, 11);
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch { /* not a link */ }
  return null;
};
// ?export=1 is the Roblox/Minecraft map export (tools/hangout_map_export.mjs). Nothing can play in those worlds, so the
// screen gets a still title card there: no "click the screen", no queue, no live-stream line.
const EXPORT = typeof location !== "undefined" && /[?&]export=1\b/.test(location.search);
const isStream = item => item && (item.kind === "live" || item.kind === "ytpc");   // HLS from the clan PC, not seekable here
const ytStart = url => { try { const t = new URL(url).searchParams.get("t"); return t ? parseInt(t, 10) || 0 : 0; } catch { return 0; } };

let ytApi = null;
function loadYT() {
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (!ytApi) ytApi = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) try { prev(); } catch { /* */ } resolve(window.YT); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { ytApi = null; reject(new Error("YouTube's player didn't load (an ad blocker or network filter?).")); };
    document.head.appendChild(s);
    // Give up for now, but let the next video try again (a rejected promise kept here failed every YouTube video until a reload).
    setTimeout(() => { if (!(window.YT && window.YT.Player)) { ytApi = null; reject(new Error("YouTube's player took too long to load.")); } }, 15000);
  });
  return ytApi;
}
let hlsLib = null;
function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!hlsLib) hlsLib = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = new URL("../shared/vendor/hls.min.js?v=1.7.4", import.meta.url).href;
    s.onload = () => resolve(window.Hls);
    s.onerror = () => { hlsLib = null; reject(new Error("The live player didn't load.")); };
    document.head.appendChild(s);
  });
  return hlsLib;
}

// ---- Bending a flat web page onto the 3D screen (a projective transform as a CSS matrix3d) ------------------------
function adj(m) {
  return [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];
}
function mm(a, b) {
  const c = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j]; c[3 * i + j] = s; }
  return c;
}
function mv(m, v) { return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }
function basis(p) {
  const m = [p[0], p[2], p[4], p[1], p[3], p[5], 1, 1, 1];
  const v = mv(adj(m), [p[6], p[7], 1]);
  return mm(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
}
/** CSS matrix3d that maps the rectangle (0,0)-(w,h) onto four screen points [x0,y0, x1,y1, x2,y2, x3,y3] (TL, TR, BL, BR). */
function warp(w, h, d) {
  const t = mm(basis(d), adj(basis([0, 0, w, 0, 0, h, w, h])));
  for (let i = 0; i < 9; i++) t[i] /= t[8];
  return `matrix3d(${t[0]},${t[3]},0,${t[6]},${t[1]},${t[4]},0,${t[7]},0,0,1,0,${t[2]},${t[5]},0,${t[8]})`;
}

const VOL_KEY = "ace-cinema-volume";
const CC_KEY = "ace-cinema-cc";                 // "off" = subtitles hidden for you (they're on by default)
const REACTS = ["😂", "😮", "😱", "❤️", "👏", "🍿"];
const REACT_GAP_MS = 350;                       // one reaction per this long from you, so nobody floods the room
const MAX_FLOATS = 24;                          // reactions on screen at once (older ones go first)

/** Subtitles from a .srt or .vtt file: [{a: start s, b: end s, t: text}], sorted by start. Tags (<i>, {\an8}) are
 *  dropped; line breaks are kept. */
export function parseSubs(text) {
  const time = t => {
    const m = String(t).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?/);
    return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +m[4].padEnd(3, "0") / 1000 : 0) : NaN;
  };
  const out = [];
  for (const block of String(text || "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.split("\n");
    const i = lines.findIndex(l => l.includes("-->"));
    if (i < 0) continue;
    const [a, b] = lines[i].split("-->").map(time);
    const t = lines.slice(i + 1).join("\n").replace(/<[^>]*>|\{[^}]*\}/g, "").trim();
    if (Number.isFinite(a) && Number.isFinite(b) && b > a && t) out.push({ a, b, t });
  }
  return out.sort((x, y) => x.a - y.a);
}
/** The subtitle showing at t seconds, or "". hint: the index found last time (films only go forward, so this is quick). */
function cueAt(cues, t, hint = 0) {
  if (!cues || !cues.length) return { i: 0, t: "" };
  let i = Math.min(Math.max(0, hint), cues.length - 1);
  if (cues[i].a > t) i = 0;                     // skipped back: start again from the top
  while (i < cues.length - 1 && cues[i + 1].a <= t) i++;
  return { i, t: cues[i].a <= t && t < cues[i].b ? cues[i].t : "" };
}
const BASE_W = 1280, BASE_H = 720;

export class SharedScreen {
  /** opts: { w, h (metres), x, y (centre), z, ry, title, onLights(level 0..1, color) } */
  constructor(kit, opts) {
    this.kit = kit;
    this.o = opts;
    this.area = kit.area.id;
    this.Live = window.AceLive;
    this.inDiscord = !!(window.AceDiscord && window.AceDiscord.inDiscord);
    this.vol = Number(this.Live?.store?.get(VOL_KEY) ?? 0.8);
    if (!Number.isFinite(this.vol)) this.vol = 0.8;
    this.duckF = 1;             // 0.4..1: the film dips while people near you talk (proximity voice), see duck()
    this.duckSet = 1;           // the duck level last sent to the player (so we only touch it when it changes)
    this.cur = null;            // the queue item that's loaded
    this.sc = null;             // the server's screen state
    this.here = false;
    this.focusOn = false;
    this.lastV = -1;
    this.live = { on: false, configured: false };
    this.cc = this.Live?.store?.get(CC_KEY) !== "off";
    this.subs = null;           // the loaded video's subtitles ([{a, b, t}]) or null
    this.capText = "";
    this.lastReact = 0;

    // The screen itself
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(opts.w, opts.h), new THREE.MeshBasicMaterial({ color: "#000", toneMapped: false }));
    this.mesh.position.set(opts.x || 0, opts.y, opts.z || 0);
    this.mesh.rotation.y = opts.ry || 0;
    kit.add(this.mesh);
    this.poster = this.makePoster();
    this.holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, blending: THREE.NoBlending, toneMapped: false, fog: false });
    this.mesh.material = this.poster.mat;
    this.caption = this.makeCaption();

    // Reactions from other people in the cinema (kit.net only reaches people in this room). Only the six emoji above
    // are shown, never any text someone sends.
    if (kit.net) kit.net.on("react", (d, from) => {
      if (!d || !REACTS.includes(d.e)) return;
      const who = (kit.people() || []).find(p => p.id === from);
      this.floatReact(d.e, who ? who.name : "");
    });

    if (!EXPORT) kit.click(this.mesh, () => { if (!this.cur) this.openPicker(); });
    kit.onState(s => this.onState(s));
    kit.onEnter(() => this.enter());
    kit.onLeave(() => this.leave());
    let acc = 0;
    kit.onFrame((dt, t) => {
      if (this.cur && this.cur.kind === "yt" && this.ytBox && !this.focusOn) this.placeYT();
      // Draw the newest video frame onto the screen every frame. (VideoTexture waits for the browser to say a new frame
      // was shown, and Chrome stops saying so for a video hidden behind the 3D view, so the screen froze.)
      if (this.vtex && this.video && this.video.readyState >= 2 && !this.video.paused) this.vtex.needsUpdate = true;
      acc += dt;
      if (acc > 0.4) { acc = 0; this.sync(); this.drawBar(); }
      this.updateCaption();
      if (this.poster.dirty || (!this.cur && Math.floor(t) !== this.poster.sec)) { this.poster.sec = Math.floor(t); this.poster.draw(t); }
      this.ambient(dt);
      this.duck(dt);
    });
  }

  // ---- Coming and going ---------------------------------------------------------------------------------------
  enter() {
    this.here = true;
    this.buildDom();
    this.bar.hidden = false;
    this.pollLive();
    this.liveTimer = setInterval(() => this.pollLive(), 6000);
    const s = this.kit.state();
    if (s) this.onState(s);
  }
  leave() {
    this.here = false;
    clearInterval(this.liveTimer);
    this.exitFocus();
    this.unload();
    if (this.bar) this.bar.hidden = true;
    if (this.tray) this.tray.hidden = true;
    if (this.floats) this.floats.replaceChildren();
  }

  async pollLive() {
    try {
      const r = await fetch(this.Live.SERVER + "/api/cinema/live", { cache: "no-store" });
      if (r.ok) { this.live = await r.json(); this.drawBar(true); }   // (also refreshes how many are watching)
    } catch { /* server off */ }
  }

  // ---- Server state ---------------------------------------------------------------------------------------------
  onState(s) {
    const sc = (s.screens || {})[this.area] || null;
    this.sc = sc;
    if (!this.here) return;
    const item = sc && sc.queue && sc.queue[0] || null;
    // The number alone isn't enough: after a games server restart the numbers start again from 1.
    const key = it => it ? it.n + "|" + it.kind + "|" + it.src : "";
    if (key(item) !== key(this.cur)) this.load(item);
    if (sc && sc.v !== this.lastV) {
      if (this.lastV >= 0 && sc.last && !sc.last.startsWith((this.kit.me().name || "\u0000") + " ")) this.kit.toast("🎬 " + sc.last, 2600);
      this.lastV = sc.v;
      this.sync(true);
      this.drawBar(true);
      if (this.pickerOpen) this.drawQueue();
    }
    this.poster.dirty = true;
  }
  /** Where the video should be now, in seconds. */
  target() {
    const sc = this.sc;
    if (!sc || !sc.queue.length) return 0;
    return sc.playing ? sc.pos + Math.max(0, this.kit.serverTime() - sc.at) : sc.pos;
  }
  act(op, data = {}) {
    return this.kit.action("screen", { op, ...data }).then(err => { if (err) this.kit.toast(err, 3500); return err; });
  }

  // ---- Loading a video --------------------------------------------------------------------------------------------
  unload() {
    if (this.video) { try { this.video.pause(); } catch { /* */ } this.video.removeAttribute("src"); this.video.load(); }
    if (this.hls) { this.hls.destroy(); this.hls = null; }
    if (this.yt) { try { this.yt.stopVideo(); } catch { /* */ } }
    if (this.ytBox) this.ytBox.hidden = true;
    if (this.vtex) { this.vtex.dispose(); this.vtex = null; }
    this.cur = null;
    this.problem = "";
    this.subs = null;
    this.setCaption("");
    this.mesh.material = this.poster.mat;
    this.poster.dirty = true;
  }
  load(item) {
    this.unload();
    if (!item) return;
    this.cur = item;
    this.ready = false;
    this.endedSent = 0;
    if (item.kind === "yt") this.loadYT(item);
    else this.loadVideo(item);
    if (item.kind === "file" && item.subs) this.loadSubs(item);
    if (this.bar) this.drawBar(true);
  }
  /** Fetch a cinema-folder video's subtitles (server/cinema.py). No subtitles is fine: the video plays without. */
  async loadSubs(item) {
    try {
      const r = await fetch(this.Live.SERVER + "/api/cinema/subs/" + encodeURIComponent(item.src), { cache: "no-store" });
      if (!r.ok) return;
      const cues = parseSubs(await r.text());
      if (this.cur === item && cues.length) { this.subs = cues; this.subI = 0; this.drawBar(true); }
    } catch { /* the games server is off: no subtitles this time */ }
  }
  videoEl() {
    if (this.video) return this.video;
    const v = this.video = document.createElement("video");
    v.className = "cine-video";
    v.crossOrigin = "anonymous";
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.preload = "auto";
    v.addEventListener("ended", () => this.ended());
    v.addEventListener("loadedmetadata", () => {
      this.ready = true;
      // Tell the server the real length when it doesn't know it, or knows a wrong one (a different file under the same name).
      if (this.cur && this.cur.kind === "file" && Number.isFinite(v.duration) && v.duration > 0
          && (!this.cur.dur || Math.abs(v.duration - this.cur.dur) > 2)) this.act("meta", { n: this.cur.n, dur: v.duration });
      this.sync(true);
    });
    v.addEventListener("error", () => {
      if (!this.cur) return;
      const c = this.cur;
      // A dropped connection to the clan PC (the tunnel hiccups) isn't a broken video: try again a few times.
      if (c.kind === "file" && v.error && v.error.code === 2 && (c.retries || 0) < 3) {
        c.retries = (c.retries || 0) + 1;
        setTimeout(() => { if (this.cur === c && this.here) this.load(c); }, 3000);   // sync() puts it back at the right moment
        return;
      }
      this.problem = c.kind === "live" ? "The live stream isn't on right now." : c.kind === "ytpc" ? "" :
        "This video won't play in the browser. MP4 (H.264 + AAC) works best.";
      this.mesh.material = this.poster.mat;
      this.poster.dirty = true;
      if (isStream(c)) setTimeout(() => { if (this.cur === c && this.here) this.load(c); }, c.kind === "ytpc" ? 2500 : 6000);
    });
    this.stage.appendChild(v);
    return v;
  }
  async loadVideo(item) {
    const v = this.videoEl();
    v.volume = this.out();
    this.vtex = new THREE.VideoTexture(v);
    this.vtex.colorSpace = THREE.SRGBColorSpace;
    this.vidMat = this.vidMat || new THREE.MeshBasicMaterial({ toneMapped: false });
    this.vidMat.map = this.vtex;
    this.vidMat.needsUpdate = true;
    v.addEventListener("playing", () => { if (this.cur === item) { this.mesh.material = this.vidMat; this.problem = ""; this.poster.dirty = true; } }, { once: true });
    if (item.kind === "file") {
      v.src = this.Live.SERVER + "/api/cinema/video/" + encodeURIComponent(item.src);
    } else {
      const pc = item.kind === "ytpc";
      const friend = !pc && /^live-\d+$/.test(item.src || "") ? item.src + "/" : "";   // a friend's OBS, not the host's
      const url = this.Live.SERVER + (pc ? "/api/cinema/yt/index.m3u8" : "/api/cinema/hls/" + friend + "index.m3u8");
      if (v.canPlayType("application/vnd.apple.mpegurl") && !window.MediaSource) v.src = url;
      else {
        try {
          const Hls = await loadHls();
          if (this.cur !== item) return;
          if (!Hls.isSupported()) { v.src = url; return; }
          const h = this.hls = new Hls({
            // Everyone about 3 s behind the PC, and gently caught up (a touch faster) if they fall behind, so people
            // watching together stay within a moment of each other.
            liveSyncDuration: 3, liveMaxLatencyDuration: 8, maxLiveSyncPlaybackRate: 1.08, lowLatencyMode: false, xhrSetup: x => { x.withCredentials = false; } });
          h.on(Hls.Events.ERROR, (e, d) => {
            if (!d.fatal) return;
            // The PC's Chrome takes a few seconds to start: "Starting YouTube on the clan PC…" (the poster), not a problem
            this.problem = pc ? (this.live.yt && this.live.yt.problem) || "" : "This stream isn't on right now. It'll start by itself when OBS goes live.";
            this.mesh.material = this.poster.mat; this.poster.dirty = true;
            h.destroy(); if (this.hls === h) this.hls = null;
            setTimeout(() => { if (this.cur === item && this.here) this.load(item); }, pc ? 2500 : 6000);
          });
          h.loadSource(url);
          h.attachMedia(v);
        } catch (e) { this.problem = e.message; this.poster.dirty = true; }
      }
    }
    this.sync(true);
  }

  async loadYT(item) {
    if (this.inDiscord) {
      this.problem = "Discord doesn't let activities play YouTube. Watch this one on games.aceclan.lol/hangout, or open it on YouTube.";
      this.poster.dirty = true;
      return;
    }
    try {
      const YT = await loadYT();
      if (this.cur !== item) return;
      if (!this.ytBox) {
        this.ytBox = document.createElement("div");
        this.ytBox.className = "cine-yt";
        this.ytBox.style.width = BASE_W + "px"; this.ytBox.style.height = BASE_H + "px";
        const slot = document.createElement("div");
        this.ytBox.appendChild(slot);
        document.body.appendChild(this.ytBox);
        await new Promise((resolve, reject) => {
          this.yt = new YT.Player(slot, {
            width: BASE_W, height: BASE_H, host: "https://www.youtube-nocookie.com",
            playerVars: { controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0, origin: location.origin },
            events: {
              onReady: () => resolve(),
              onStateChange: e => { if (e.data === 0) this.ended(); if (e.data === 1) this.onYTPlaying(); },
              onError: e => { this.problem = e.data === 101 || e.data === 150 ? "This video's owner doesn't allow it to play on other sites." : "YouTube couldn't play this video."; this.mesh.material = this.poster.mat; this.poster.dirty = true; if (this.ytBox) this.ytBox.hidden = true; },
            },
          });
          setTimeout(() => reject(new Error("YouTube's player didn't start.")), 15000);
        });
        this.ytBox.querySelector("iframe")?.setAttribute("allow", "autoplay; encrypted-media");
      }
      if (this.cur !== item) return;
      this.yt.setVolume(Math.round(this.out() * 100));
      if (this.vol === 0) this.yt.mute(); else this.yt.unMute();
      this.ytCuedAt = this.target();
      this.yt.cueVideoById({ videoId: item.src, startSeconds: this.ytCuedAt });
      this.ytBox.hidden = false;
      this.mesh.material = this.holeMat;
      this.ready = true;
      this.sync(true);
    } catch (e) {
      // A player that never got ready is useless next time too: throw it away so the next video makes a new one.
      if (this.ytBox && !(this.yt && this.yt.cueVideoById)) { this.ytBox.remove(); this.ytBox = null; this.yt = null; }
      this.problem = e.message || "YouTube didn't load.";
      this.poster.dirty = true;
    }
  }
  onYTPlaying() {
    const c = this.cur;
    if (!c || c.kind !== "yt") return;
    if (!c.metaSent) {
      c.metaSent = true;
      const d = this.yt.getVideoData ? this.yt.getVideoData() : {};
      const dur = this.yt.getDuration ? this.yt.getDuration() : 0;
      if ((d && d.title && c.title === "YouTube video") || (!c.dur && dur)) this.act("meta", { n: c.n, title: d && d.title, dur });
    }
  }
  ended() {
    // The server ignores "ended" from a browser that got there early (it checks its own clock). Ask again every few
    // seconds while we're still past the end, instead of only once: if every browser asked once too early, the screen
    // sat on the last frame until someone pressed skip.
    if (!this.cur || isStream(this.cur)) return;
    const now = performance.now();
    if (this.endedSent && now - this.endedSent < 4000) return;
    this.endedSent = now;
    this.act("ended", { n: this.cur.n });
  }

  // ---- Keeping in step ------------------------------------------------------------------------------------------------
  sync(hard) {
    const c = this.cur, sc = this.sc;
    if (!this.here || !c || !sc || !this.ready && !isStream(c)) return;
    const want = this.target(), playing = sc.playing;
    if (c.kind === "yt") {
      const p = this.yt;
      if (!p || !p.getPlayerState) return;
      const st = p.getPlayerState(), at = p.getCurrentTime() || 0;
      if (c.dur && want > c.dur + 2) { this.ended(); return; }
      if (playing) {
        if (Math.abs(at - want) > (hard ? 0.6 : 1.4)) p.seekTo(want, true);
        if (st !== 1 && st !== 3) p.playVideo();
        if (st === 1 && p.isMuted && p.isMuted() && this.vol > 0 && !this.soundBlocked) { /* muted by the browser */ }
      } else {
        if (st === 1 || st === 3) p.pauseVideo();
        // seekTo on a video that's only cued (a late joiner while it's paused) starts it playing, so it played with
        // sound for a moment before the next check paused it. Cue it at the right spot instead.
        if (st === 5 || st === -1) {
          if (Math.abs((this.ytCuedAt ?? -9) - want) > 0.5) { this.ytCuedAt = want; p.cueVideoById({ videoId: c.src, startSeconds: want }); }
        } else if (Math.abs(at - want) > 0.5) p.seekTo(want, true);
      }
      return;
    }
    const v = this.video;
    if (!v) return;
    if (c.kind === "ytpc") {                         // the PC's Chrome pauses and skips: just keep showing its stream
      if (v.paused) this.play(v);
      return;
    }
    if (isStream(c)) {
      if (playing && v.paused) {                      // back at the live edge after a pause
        if (this.hls && Number.isFinite(this.hls.liveSyncPosition)) v.currentTime = this.hls.liveSyncPosition;
        this.play(v);
      }
      if (!playing && !v.paused) v.pause();
      return;
    }
    const dur = Number.isFinite(v.duration) ? v.duration : c.dur;
    if (dur && want >= dur - 0.25) { if (playing) this.ended(); if (!v.paused) v.pause(); return; }
    const drift = v.currentTime - want;
    if (playing) {
      if (Math.abs(drift) > (hard ? 0.5 : 1.2)) { v.currentTime = want; v.playbackRate = 1; }
      else if (Math.abs(drift) > 0.12) v.playbackRate = 1 - Math.max(-0.08, Math.min(0.08, drift * 0.4));
      else v.playbackRate = 1;
      if (v.paused) this.play(v);
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(drift) > 0.2) v.currentTime = want;
    }
  }
  play(v) {
    const p = v.play();
    if (p && p.catch) p.catch(() => {                   // the browser wants a click before sound: play muted for now
      v.muted = true;
      this.soundBlocked = true;
      v.play().catch(() => {});
      this.drawBar(true);
    });
  }
  unmute() {
    this.soundBlocked = false;
    if (this.video) { this.video.muted = false; this.video.volume = this.out(); if (this.cur && this.sc?.playing) this.video.play().catch(() => {}); }
    if (this.yt && this.yt.unMute) { this.yt.unMute(); this.yt.setVolume(Math.round(this.out() * 100)); }
    this.drawBar(true);
  }
  setVolume(v) {
    this.vol = Math.max(0, Math.min(1, v));
    this.Live?.store?.set(VOL_KEY, String(this.vol));
    if (this.video) { this.video.volume = this.out(); if (this.vol > 0 && !this.soundBlocked) this.video.muted = false; }
    if (this.yt && this.yt.setVolume) { this.yt.setVolume(Math.round(this.out() * 100)); if (this.vol === 0) this.yt.mute(); else this.yt.unMute(); }
  }
  /** The volume the player really plays at: your slider times the talk dip. */
  out() { return this.vol * this.duckF; }

  // ---- Talking over the film -----------------------------------------------------------------------------------------
  // Like a voice call app's "attenuation": while someone near you talks in proximity voice (or you do), the film drops to
  // 40% within about a tenth of a second, and comes back up gently once the talking stops for a moment. Only with
  // voice on and "Lower the Cinema film while people talk" ticked in Settings (on by default).
  duck(dt) {
    const v = window.hangout?.voice;
    const talk = v && v.duckFilm && this.cur && this.sc?.playing ? v.loudest() : 0;
    if (talk > 0.12) this.duckHold = 0.7;                          // keep it down through short pauses between words
    else this.duckHold = Math.max(0, (this.duckHold || 0) - dt);
    const want = this.duckHold > 0 ? 0.4 : 1;
    this.duckF += (want - this.duckF) * Math.min(1, dt * (want < this.duckF ? 10 : 1.5));
    if (Math.abs(this.duckF - this.duckSet) < 0.03 && !(want === 1 && this.duckF > 0.995 && this.duckSet !== 1)) return;
    this.duckSet = want === 1 && this.duckF > 0.995 ? (this.duckF = 1) : this.duckF;
    if (this.video && !this.video.muted) this.video.volume = this.out();
    if (this.cur?.kind === "yt" && this.yt && this.yt.setVolume && this.vol > 0) this.yt.setVolume(Math.round(this.out() * 100));
  }
  /** Where the video really is on this computer (for pausing at the right spot). */
  localTime() {
    const c = this.cur;
    if (!c) return 0;
    if (c.kind === "yt" && this.yt && this.yt.getCurrentTime) return this.yt.getCurrentTime() || this.target();
    if (this.video && c.kind === "file") return this.video.currentTime || this.target();
    return this.target();
  }

  // ---- Lining YouTube's player up behind the 3D screen ------------------------------------------------------------
  placeYT() {
    const cam = this.kit.engine.camera, box = this.ytBox;
    if (!cam || !box || box.hidden) return;
    const w = this.o.w / 2, h = this.o.h / 2;
    this.mesh.updateMatrixWorld();
    const pts = [[-w, h], [w, h], [-w, -h], [w, -h]];
    const out = [];
    const v = this._v || (this._v = new THREE.Vector3()), c = this._c || (this._c = new THREE.Vector3());
    for (const [x, y] of pts) {
      v.set(x, y, 0).applyMatrix4(this.mesh.matrixWorld);
      c.copy(v).applyMatrix4(cam.matrixWorldInverse);
      if (c.z > -cam.near) { box.style.visibility = "hidden"; return; }   // part of the screen is behind you
      v.project(cam);
      out.push((v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight);
    }
    box.style.visibility = "";
    box.style.transform = warp(BASE_W, BASE_H, out);
  }

  // ---- The room's lights follow the film -----------------------------------------------------------------------------
  ambient(dt) {
    if (!this.o.onLights) return;
    const on = !!(this.cur && this.sc && this.sc.playing && !this.problem);
    this.dim = (this.dim ?? 0) + ((on ? 1 : 0) - (this.dim ?? 0)) * Math.min(1, dt * 1.5);
    this.colT = (this.colT || 0) + dt;
    if (this.colT > 0.35 && on && this.video && this.cur.kind !== "yt" && this.video.readyState >= 2) {
      this.colT = 0;
      try {
        const c = this._cc || (this._cc = Object.assign(document.createElement("canvas"), { width: 8, height: 4 }));
        const g = c.getContext("2d", { willReadFrequently: true });
        g.drawImage(this.video, 0, 0, 8, 4);
        const d = g.getImageData(0, 0, 8, 4).data;
        let r = 0, gg = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
        const n = d.length / 4;
        this.glow = [r / n / 255, gg / n / 255, b / n / 255];
      } catch { this.glow = null; }
    }
    // The spill on the seats follows the film's colour slowly (about two seconds to change), so a quick cut from a
    // dark scene to a bright one never flashes the room.
    const want = this.glow || [0.55, 0.6, 0.9], k = Math.min(1, dt * 0.6);
    const g = this.glowS || (this.glowS = want.slice());
    for (let i = 0; i < 3; i++) g[i] += (want[i] - g[i]) * k;
    this.o.onLights(this.dim, on ? g : null);
  }

  // ---- Subtitles ---------------------------------------------------------------------------------------------------------
  /** A see-through strip across the bottom of the 3D screen, just in front of it, that the subtitles are drawn on. */
  makeCaption() {
    const c = document.createElement("canvas");
    c.width = 1280; c.height = 220;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const h = this.o.w * c.height / c.width;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(this.o.w, h),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false, fog: false }));
    m.position.set(0, -this.o.h / 2 + h / 2 + this.o.h * 0.03, 0.02);   // a hair in front of the picture
    m.visible = false;
    m.renderOrder = 2;
    this.mesh.add(m);
    return { mesh: m, canvas: c, tex };
  }
  /** Which subtitle is showing now (every frame; only redraws when it changes). */
  updateCaption() {
    const c = this.cur, v = this.video;
    let text = "";
    if (this.cc && this.subs && c && c.kind === "file" && v && v.readyState >= 1 && !this.problem) {
      const r = cueAt(this.subs, v.currentTime, this.subI);
      this.subI = r.i;
      text = r.t;
    }
    if (text !== this.capText) this.setCaption(text);
  }
  setCaption(text) {
    this.capText = text;
    if (this.capEl) { this.capEl.textContent = text; this.capEl.hidden = !text; }
    const C = this.caption;
    if (!C) return;
    C.mesh.visible = !!text && !this.focusOn;
    if (!text) return;
    const g = C.canvas.getContext("2d"), W = C.canvas.width, H = C.canvas.height;
    g.clearRect(0, 0, W, H);
    g.font = "600 46px system-ui, 'Segoe UI', sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    // Wrap each line to fit, at most three lines (the last ones win: they're what's being said)
    const lines = [];
    for (const raw of text.split("\n")) {
      let line = "";
      for (const word of raw.split(/\s+/)) {
        const t = line ? line + " " + word : word;
        if (g.measureText(t).width > W * 0.86 && line) { lines.push(line); line = word; } else line = t;
      }
      if (line) lines.push(line);
    }
    const show = lines.slice(-3), lh = 58, top = H - 14 - show.length * lh;
    const bw = Math.min(W - 20, Math.max(...show.map(l => g.measureText(l).width)) + 48);
    g.fillStyle = "rgba(8, 6, 10, .72)";                     // a soft dark box behind the words, like a TV's subtitles
    g.beginPath(); g.roundRect((W - bw) / 2, top - 8, bw, show.length * lh + 16, 14); g.fill();
    g.fillStyle = "#f4efe6";
    show.forEach((l, i) => g.fillText(l, W / 2, top + lh / 2 + i * lh));
    C.tex.needsUpdate = true;
  }
  setCC(on) {
    this.cc = on;
    this.Live?.store?.set(CC_KEY, on ? "" : "off");
    this.capText = null;                                      // redraw (or hide) next frame
    this.drawBar(true);
    this.kit.toast(on ? "Subtitles on" : "Subtitles off", 1400);
  }

  // ---- Reactions -----------------------------------------------------------------------------------------------------
  react(e) {
    if (!REACTS.includes(e)) return;
    const now = performance.now();
    if (now - this.lastReact < REACT_GAP_MS) return;
    this.lastReact = now;
    this.kit.net?.send("react", { e });
    this.floatReact(e, this.kit.me()?.name || "You", true);
  }
  /** One emoji drifting up the right-hand side of the view and fading out (CSS: .cine-float). */
  floatReact(e, name, mine) {
    if (!this.here || !this.floats) return;
    while (this.floats.childElementCount >= MAX_FLOATS) this.floats.firstElementChild.remove();
    const el = document.createElement("div");
    el.className = "cine-float" + (mine ? " mine" : "");
    el.style.right = Math.round(18 + Math.random() * 70) + "px";
    el.style.setProperty("--sway", Math.round(Math.random() * 30 - 15) + "px");
    el.innerHTML = `<span class="cfl-e">${esc(e)}</span>${name ? `<small>${esc(name)}</small>` : ""}`;
    el.addEventListener("animationend", () => el.remove());
    this.floats.appendChild(el);
  }

  // ---- The picture on the screen when nothing's playing -------------------------------------------------------------
  makePoster() {
    const c = document.createElement("canvas");
    c.width = 1280; c.height = Math.round(1280 * this.o.h / this.o.w);
    const g = c.getContext("2d");
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const P = { mat, dirty: true, sec: -1, draw: t => {
      P.dirty = false;
      const W = c.width, H = c.height;
      const grd = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.7);
      grd.addColorStop(0, "#2a1440"); grd.addColorStop(1, "#08060d");
      g.fillStyle = grd; g.fillRect(0, 0, W, H);
      g.textAlign = "center"; g.textBaseline = "middle";
      if (EXPORT) {
        g.fillStyle = "#fff"; g.shadowColor = "#ff4655"; g.shadowBlur = 30;
        g.font = "700 150px Rajdhani, sans-serif"; g.fillText("ACE CINEMA", W / 2, H * 0.42);
        g.shadowBlur = 0;
        g.fillStyle = "#ffd43b"; g.font = "700 46px Rajdhani, sans-serif"; g.fillText("MOVIE NIGHT WITH THE CLAN", W / 2, H * 0.6);
        g.fillStyle = "#e5e7eb"; g.font = "600 36px system-ui, sans-serif"; g.fillText("Grab a seat and some popcorn", W / 2, H * 0.72);
        return;
      }
      const c0 = this.cur;
      if (c0 && this.problem) {
        g.fillStyle = "#ff8787"; g.font = "700 54px Rajdhani, sans-serif"; g.fillText(c0.title.slice(0, 50), W / 2, H * 0.34);
        g.fillStyle = "#e5e7eb"; g.font = "500 34px system-ui, sans-serif";
        wrap(g, this.problem, W / 2, H * 0.5, W * 0.75, 46);
        return;
      }
      if (c0) {
        g.fillStyle = "#fff"; g.font = "700 60px Rajdhani, sans-serif"; g.fillText(c0.title.slice(0, 50), W / 2, H * 0.42);
        g.fillStyle = "#c4b5fd"; g.font = "600 32px system-ui, sans-serif";
        g.fillText(c0.kind === "live" ? "Connecting to the live stream…" : c0.kind === "ytpc" ? "Starting YouTube on the clan PC…" : "Loading…", W / 2, H * 0.56);
        return;
      }
      g.fillStyle = "#fff"; g.shadowColor = "#ff4655"; g.shadowBlur = 30;
      g.font = "700 150px Rajdhani, sans-serif"; g.fillText("ACE CINEMA", W / 2, H * 0.38);
      g.shadowBlur = 0;
      g.fillStyle = "#e5e7eb"; g.font = "600 40px system-ui, sans-serif";
      g.fillText("Nothing's on. Pick something to watch together:", W / 2, H * 0.58);
      g.fillStyle = "#ffd43b"; g.font = "700 44px Rajdhani, sans-serif";
      g.fillText(this.kit.mobile ? "TAP THE SCREEN" : "CLICK THE SCREEN  ·  OR  “CHOOSE” BELOW", W / 2, H * 0.7);
      if (this.live.on || (this.live.streams || []).length) { g.fillStyle = "#ff4655"; g.font = "700 48px Rajdhani, sans-serif"; g.globalAlpha = 0.6 + 0.4 * (Math.sin(t * 2) + 1) / 2; g.fillText((this.live.streams || []).length > 1 ? "● LIVE NOW: " + this.live.streams.length + " STREAMS" : "● LIVE NOW ON OBS", W / 2, H * 0.84); g.globalAlpha = 1; }   // a slow pulse, no blinking
    } };
    P.draw(0);
    const redraw = P.draw;
    P.draw = t => { redraw(t); tex.needsUpdate = true; };
    return P;
  }

  // ---- The control bar, focus mode and the picker ----------------------------------------------------------------------
  buildDom() {
    if (this.bar) return;
    // Where the video element lives: behind the 3D view normally (it only feeds the screen's texture), full screen in focus mode.
    this.stage = document.createElement("div");
    this.stage.className = "cine-stage";
    this.stage.innerHTML = `<div class="cine-focus-bar"><b class="cf-title"></b><span class="cf-live" hidden>● LIVE</span><button type="button" class="btn ghost cf-sound" hidden>🔇 Sound on</button><small class="cf-keys">Space pause · ← → 10 s · M mute · C subtitles · 1–6 react</small><button type="button" class="btn ghost cf-fill" title="Fill the screen (crops the edges) or fit the whole picture">⤢ Fill</button><button type="button" class="btn ghost cf-x">✕ Back to the cinema <kbd>Esc</kbd></button></div><div class="cf-cap" hidden></div>`;
    document.body.appendChild(this.stage);
    if (this.video) this.stage.appendChild(this.video);
    this.capEl = this.stage.querySelector(".cf-cap");
    // Where reactions float up (over the 3D view and over focus mode alike; clicks go straight through it)
    this.floats = document.createElement("div");
    this.floats.className = "cine-floats";
    document.body.appendChild(this.floats);
    this.stage.querySelector(".cf-x").addEventListener("click", () => this.exitFocus());
    this.stage.querySelector(".cf-sound").addEventListener("click", () => this.unmute());
    // The browser starts a video muted until you've clicked or pressed a key. Any click or key in the cinema counts,
    // so the sound comes on by itself the moment you move, instead of waiting for "Sound on".
    const wake = () => { if (this.here && this.soundBlocked) this.unmute(); };
    document.addEventListener("pointerdown", wake, true);
    document.addEventListener("keydown", wake, true);
    const fillBtn = this.stage.querySelector(".cf-fill");
    const setFill = on => { this.stage.classList.toggle("fill", on); fillBtn.textContent = on ? "⤡ Fit" : "⤢ Fill"; this.Live?.store?.set("ace-cinema-fill", on ? "1" : ""); };
    setFill(!!this.Live?.store?.get("ace-cinema-fill"));
    fillBtn.addEventListener("click", () => setFill(!this.stage.classList.contains("fill")));

    const bar = this.bar = document.createElement("div");
    bar.className = "cine-bar";
    bar.innerHTML = `
      <button type="button" class="cb-play" title="Play / pause">▶</button>
      <div class="cb-mid">
        <div class="cb-title">Nothing's on</div>
        <div class="cb-seek"><span class="cb-t">0:00</span><input type="range" class="cb-range" min="0" max="1000" value="0" step="1" aria-label="Seek"><span class="cb-d">0:00</span></div>
      </div>
      <button type="button" class="cb-btn cb-sound" hidden title="Your browser started this muted">🔇 Sound on</button>
      <label class="cb-vol" title="Volume (just for you)">🔊<input type="range" min="0" max="100" value="${Math.round(this.vol * 100)}"></label>
      <button type="button" class="cb-btn cb-cc" hidden title="Subtitles (just for you)">CC</button>
      <button type="button" class="cb-btn cb-react" title="React (everyone in the cinema sees it)">☺</button>
      <button type="button" class="cb-btn cb-next" title="Skip to the next one">⏭</button>
      <button type="button" class="cb-btn cb-pick">🎞 Choose</button>
      <button type="button" class="cb-btn cb-focus" title="Full screen, still in sync with everyone">⛶ Focus</button>`;
    document.body.appendChild(bar);
    // The reactions tray: pops up over the bar from the ☺ button
    const tray = this.tray = document.createElement("div");
    tray.className = "cine-tray";
    tray.hidden = true;
    tray.innerHTML = REACTS.map((e, i) => `<button type="button" data-r="${i}" title="${i + 1}">${e}</button>`).join("");
    document.body.appendChild(tray);
    tray.addEventListener("click", ev => { const b = ev.target.closest("[data-r]"); if (b) this.react(REACTS[+b.dataset.r]); });
    const q = s => bar.querySelector(s);
    const range = q(".cb-range");
    q(".cb-play").addEventListener("click", () => {
      if (!this.cur) { this.openPicker(); return; }
      this.act(this.sc?.playing ? "pause" : "play", { pos: this.localTime() });
      if (this.soundBlocked) this.unmute();
    });
    q(".cb-next").addEventListener("click", () => this.cur && this.act("next", { n: this.cur.n }));
    q(".cb-pick").addEventListener("click", () => this.openPicker());
    q(".cb-focus").addEventListener("click", () => this.focusOn ? this.exitFocus() : this.enterFocus());
    q(".cb-sound").addEventListener("click", () => this.unmute());
    q(".cb-cc").addEventListener("click", () => this.setCC(!this.cc));
    q(".cb-react").addEventListener("click", () => { tray.hidden = !tray.hidden; q(".cb-react").classList.toggle("on", !tray.hidden); });
    q(".cb-vol input").addEventListener("input", e => this.setVolume(e.target.value / 100));
    range.addEventListener("input", () => { this.seeking = true; const d = this.duration(); q(".cb-t").textContent = fmt(range.value / 1000 * d); });
    range.addEventListener("change", () => { this.seeking = false; const d = this.duration(); if (d) this.act("seek", { pos: range.value / 1000 * d }); });
    for (const el of [bar, this.stage, tray]) el.addEventListener("keydown", e => e.stopPropagation());
    this.onKey = e => {
      if (!this.here) return;
      if (e.key === "Escape" && !tray.hidden && !this.focusOn) { tray.hidden = true; q(".cb-react").classList.remove("on"); return; }
      if (!this.focusOn) return;
      if (e.key === "Escape") { e.stopImmediatePropagation(); this.exitFocus(); return; }
      // Focus mode's keys (the 3D world is paused, so these never move you)
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "")) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const used = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (k === " " || k === "k") { used(); q(".cb-play").click(); }
      else if (k === "ArrowLeft" || k === "j") { used(); this.skipBy(-10); }
      else if (k === "ArrowRight" || k === "l") { used(); this.skipBy(10); }
      else if (k === "m") { used(); this.toggleMute(); }
      else if (k === "f") { used(); fillBtn.click(); }
      else if (k === "c") { used(); if (this.subs) this.setCC(!this.cc); else this.kit.toast("This one has no subtitles.", 1500); }
      else if (/^[1-6]$/.test(k)) { used(); this.react(REACTS[+k - 1]); }
    };
    addEventListener("keydown", this.onKey, true);
    this.drawBar(true);
  }
  /** Back or forward a few seconds for everyone (focus mode's arrow keys). */
  skipBy(sec) {
    const c = this.cur;
    if (!c || c.kind === "live" || c.kind === "ytpc" && !c.dur) return;
    const d = this.duration();
    let pos = Math.max(0, this.localTime() + sec);
    if (d) pos = Math.min(pos, d - 1);
    this.act("seek", { pos });
    this.kit.toast(sec < 0 ? `⏪ ${-sec} s` : `⏩ ${sec} s`, 900);
  }
  toggleMute() {
    if (this.vol > 0) { this.unmuteVol = this.vol; this.setVolume(0); }
    else this.setVolume(this.unmuteVol || 0.8);
    const r = this.bar?.querySelector(".cb-vol input");
    if (r) r.value = Math.round(this.vol * 100);
    this.kit.toast(this.vol ? "🔊 Sound on" : "🔇 Muted (just for you)", 1200);
  }
  duration() {
    const c = this.cur;
    if (!c) return 0;
    if (c.kind === "file" && this.video && Number.isFinite(this.video.duration)) return this.video.duration;
    if (c.kind === "yt" && this.yt && this.yt.getDuration) return this.yt.getDuration() || c.dur;
    return c.dur || 0;
  }
  drawBar(full) {
    if (!this.bar || !this.here) return;
    const q = s => this.bar.querySelector(s);
    const c = this.cur, sc = this.sc;
    const playing = !!(sc && sc.playing && c);
    q(".cb-play").textContent = playing ? "❚❚" : "▶";
    q(".cb-play").classList.toggle("on", playing);
    const d = this.duration(), t = Math.min(this.target(), d || Infinity);
    const live = c && c.kind === "live";
    if (full) {
      const next = sc && sc.queue[1];
      const n = (this.kit.people() || []).length + 1;              // you and everyone else in the cinema
      const here = n > 1 ? ` · ${n} watching` : "";
      q(".cb-title").innerHTML = c ? `${live ? '<span class="cb-live">● LIVE</span> ' : ""}${esc(c.title)} <small>${c.by ? "· " + esc(c.by) : ""}${here}${next ? " · next: " + esc(next.title) : ""}</small>`
        : (this.live.on || (this.live.streams || []).length ? 'Nothing\'s on · <span class="cb-live">● Someone is live on OBS</span>, press Choose' : "Nothing's on. Press Choose to pick something");
      q(".cb-sound").hidden = !this.soundBlocked;
      q(".cb-cc").hidden = !this.subs;
      q(".cb-cc").classList.toggle("on", !!this.cc);
      q(".cb-next").disabled = !c;
      q(".cb-seek").classList.toggle("off", !c || live);
      this.stage.querySelector(".cf-title").textContent = c ? c.title : "";
      this.stage.querySelector(".cf-live").hidden = !live;
      this.stage.querySelector(".cf-sound").hidden = !this.soundBlocked;
    }
    if (!this.seeking) {
      q(".cb-range").value = d ? Math.round(t / d * 1000) : 0;
      q(".cb-t").textContent = live ? "LIVE" : fmt(t);
      q(".cb-d").textContent = live ? "" : fmt(d);
    }
    q(".cb-range").disabled = !c || live || !d;
  }
  enterFocus() {
    if (!this.cur) { this.kit.toast("Put something on first, then Focus shows it full screen.", 3000); return; }
    if (this.cur.kind === "yt" && (this.inDiscord || !this.ytBox)) { this.kit.toast(this.problem || "YouTube isn't ready yet.", 3500); return; }
    this.focusOn = true;
    document.body.classList.add("cine-focused");
    window.hangout?.pause(true);
    if (this.cur.kind === "yt") { this.ytBox.style.transform = ""; this.ytBox.style.visibility = ""; this.ytBox.classList.add("focus"); }
    this.stage.classList.add("focus", this.cur.kind === "yt" ? "is-yt" : "is-video");
    this.bar.querySelector(".cb-focus").textContent = "⛶ Back";
    this.capText = null;                                      // captions move to the flat view
    const fs = document.documentElement.requestFullscreen && !this.inDiscord && !this.kit.mobile;
    if (fs && this.wantFullscreen !== false) document.documentElement.requestFullscreen().catch(() => {});
  }
  exitFocus() {
    if (!this.focusOn) return;
    this.focusOn = false;
    document.body.classList.remove("cine-focused");
    window.hangout?.pause(false);
    if (this.ytBox) this.ytBox.classList.remove("focus");
    this.stage.classList.remove("focus", "is-yt", "is-video");
    if (this.bar) this.bar.querySelector(".cb-focus").textContent = "⛶ Focus";
    this.capText = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  async openPicker() {
    const p = this.kit.panel({ title: "What's on at the ACE Cinema", wide: true, html: `
      <div class="cine-pick">
        <div class="cp-tabs">
          <button type="button" data-t="lib" class="on">🎞 Videos</button>
          <button type="button" data-t="yt">▶ YouTube</button>
          <button type="button" data-t="live">● Live</button>
          <button type="button" data-t="queue">☰ Queue</button>
        </div>
        <div class="cp-body"></div>
      </div>`, onClose: () => { this.pickerOpen = null; } });
    this.pickerOpen = p;
    const tabs = p.el.querySelector(".cp-tabs"), body = p.el.querySelector(".cp-body");
    const show = t => {
      this.tab = t;
      tabs.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
      if (t === "lib") this.drawLibrary(body);
      if (t === "yt") this.drawYouTube(body);
      if (t === "live") this.drawLive(body);
      if (t === "queue") this.drawQueue();
    };
    tabs.addEventListener("click", e => { const b = e.target.closest("button"); if (b) show(b.dataset.t); });
    p.el.addEventListener("keydown", e => e.stopPropagation());
    show(this.sc && this.sc.queue.length > 1 ? "queue" : "lib");
  }
  addButtons(onAdd) {
    const now = !!(this.cur);
    return `<span class="cp-acts">${now ? `<button type="button" class="btn ghost" data-add="queue">+ Queue</button>` : ""}<button type="button" class="btn primary" data-add="now">${now ? "Play now" : "Play"}</button></span>`;
  }
  async drawLibrary(body) {
    body.innerHTML = `<p class="muted">Loading the cinema folder…</p>`;
    let d;
    try {
      const r = await fetch(this.Live.SERVER + "/api/cinema/library", { cache: "no-store" });
      d = await r.json();
    } catch {
      body.innerHTML = `<p class="cp-empty">The games server is offline, so the cinema folder can't be read right now.</p>`;
      return;
    }
    if (this.tab !== "lib") return;
    const vids = d.videos || [];
    if (!vids.length) {
      body.innerHTML = `<div class="cp-empty"><b>The cinema folder is empty.</b><p>Put videos in <code>G:\\AceClan\\cinema</code> on the clan PC and they show up here (MP4 works best). Only things you're allowed to share, like your own clips and recordings.</p></div>`;
      return;
    }
    body.innerHTML = `<input class="cp-search" placeholder="Search ${vids.length} video${vids.length === 1 ? "" : "s"}…"><ul class="cp-list"></ul>`;
    const list = body.querySelector(".cp-list");
    const draw = f => {
      const k = f.trim().toLowerCase();
      const rows = vids.filter(v => !k || (v.title + " " + v.folder).toLowerCase().includes(k));
      list.innerHTML = rows.map(v => `<li data-id="${esc(v.id)}"><span class="cp-ico">🎞</span><span class="cp-name"><b>${esc(v.title)}</b><small>${esc([v.folder, v.dur ? fmt(v.dur) : "", mb(v.size), v.ext.toUpperCase(), v.subs ? "Subtitles" : ""].filter(Boolean).join(" · "))}</small>${v.resume ? `<small class="cp-resume-at">Stopped at ${fmt(v.resume)}${v.dur ? ` of ${fmt(v.dur)}` : ""}</small>` : ""}</span>${v.resume ? `<span class="cp-acts"><button type="button" class="btn ghost" data-add="resume" title="Carry on from ${fmt(v.resume)}">↻ Resume ${fmt(v.resume)}</button></span>` : ""}${this.addButtons()}</li>`).join("")
        || `<li class="cp-none">Nothing matches.</li>`;
    };
    draw("");
    body.querySelector(".cp-search").addEventListener("input", e => draw(e.target.value));
    list.addEventListener("click", e => {
      const b = e.target.closest("[data-add]"), li = e.target.closest("li[data-id]");
      if (!b || !li) return;
      const v = vids.find(x => x.id === li.dataset.id);
      // Resume plays it now from where it stopped (or queues it to start there, if something's on)
      const how = b.dataset.add, now = how === "now" || (how === "resume" && !this.cur);
      this.act("add", { kind: "file", src: v.id, title: v.title, dur: v.dur, now, ...(how === "resume" ? { pos: v.resume } : {}) })
        .then(err => { if (!err && now) this.pickerOpen?.close(); else if (!err) this.kit.toast(`Queued ${v.title}${how === "resume" ? ` (from ${fmt(v.resume)})` : ""}`); });
      if (this.soundBlocked) this.unmute();
    });
  }
  drawYouTube(body) {
    const Y = this.live.yt || {}, viaPc = !!Y.available;
    const pcNote = Y.signedIn === false ? "The clan PC isn't signed in to YouTube yet, so ads may play." : "No ads (the clan PC's YouTube Premium).";
    body.innerHTML = `
      <label class="field">YouTube link<span class="cp-row"><input class="cp-yt" placeholder="https://www.youtube.com/watch?v=…" autocomplete="off">${this.addButtons()}</span></label>
      ${viaPc ? `<div class="cp-how">
        <label><input type="radio" name="cp-how" value="ytpc" checked> <b>Through the clan PC</b> <small>${pcNote} Works inside Discord too, a few seconds behind.</small></label>
        <label><input type="radio" name="cp-how" value="yt"> <b>YouTube's own player</b> <small>On each screen, with ads. Website only.</small></label>
      </div>` : ""}
      <p class="muted cp-yt-note"></p>
      <p class="cp-err" hidden></p>`;
    const inp = body.querySelector(".cp-yt"), err = body.querySelector(".cp-err"), note = body.querySelector(".cp-yt-note");
    const how = () => body.querySelector("input[name=cp-how]:checked")?.value || "yt";
    const drawNote = () => {
      note.innerHTML = how() === "ytpc" ? "The clan PC plays it in its own Chrome and streams it into the cinema, so nothing is downloaded. Play, pause and skipping work for everyone."
        : "Plays through YouTube's own player, so nothing is downloaded." + (this.inDiscord ? " <b>Inside Discord YouTube can't play</b> (Discord blocks it): people on the website see it, and you get a button to open it on YouTube." : " It plays for everyone on the website. Inside Discord, YouTube is blocked, so people there get a button to open it on YouTube instead.");
    };
    drawNote();
    body.querySelector(".cp-how")?.addEventListener("change", drawNote);
    inp.focus();
    body.querySelector(".cp-acts").addEventListener("click", e => {
      const b = e.target.closest("[data-add]");
      if (!b) return;
      const id = ytId(inp.value);
      if (!id) { err.textContent = "That doesn't look like a YouTube link."; err.hidden = false; return; }
      this.act("add", { kind: how(), src: id, title: "YouTube video", now: b.dataset.add === "now" }).then(e2 => {
        if (e2) return;
        const t = ytStart(inp.value);
        if (t && b.dataset.add === "now") setTimeout(() => this.act("seek", { pos: t }), 400);
        if (b.dataset.add === "now") this.pickerOpen?.close(); else { inp.value = ""; this.kit.toast("Queued the YouTube video"); }
      });
    });
    inp.addEventListener("keydown", e => { if (e.key === "Enter") body.querySelector("[data-add=now]").click(); });
  }
  drawLive(body) {
    const L = this.live, friends = (L.streams || []).filter(x => x.id !== "live");
    const host = L.on
      ? `<div class="cp-live on" data-src="live"><span class="cp-dot"></span><div><b>The ACE host is live on OBS</b><p class="muted">Put the stream on the big screen for everyone, with sound. It runs a few seconds behind OBS.</p></div>${this.addButtons()}</div>`
      : `<div class="cp-live" data-src="live"><span class="cp-dot"></span><div><b>${L.configured ? "The ACE host's OBS isn't streaming" : "Live streaming isn't set up on the clan PC yet"}</b><p class="muted">${L.configured ? "When the host streams from the clan PC this turns on by itself. You can put it on now and it starts when OBS goes live." : "The ACE host needs MediaMTX next to the games server (see the OBS guide)."}</p></div>${L.configured ? this.addButtons() : ""}</div>`;
    const rows = friends.map(f => `<div class="cp-live on" data-src="${esc(f.id)}"><span class="cp-dot"></span><div><b>${esc(f.name)} is live</b><p class="muted">Streaming from their own PC with OBS.</p></div>${this.addButtons()}</div>`).join("");
    body.innerHTML = `<div class="cp-lives">${rows}${host}</div>${L.configured ? `<div class="cp-obs"><h3>Stream from your PC with OBS</h3><div class="cp-obs-body"></div></div>` : ""}`;
    body.querySelector(".cp-lives").addEventListener("click", e => {
      const b = e.target.closest("[data-add]"), row = b && b.closest("[data-src]");
      if (!row) return;
      const src = row.dataset.src, f = friends.find(x => x.id === src);
      this.act("add", { kind: "live", src, title: f ? `${f.name}'s stream` : "Live stream", now: b.dataset.add === "now" })
        .then(err => { if (!err && b.dataset.add === "now") this.pickerOpen?.close(); });
    });
    const box = body.querySelector(".cp-obs-body");
    if (box) this.drawObs(box);
  }
  drawObs(box, reset = false) {
    // Anyone signed in with Discord gets their own stream key. OBS's "WHIP" service sends to the clan PC from anywhere.
    const ticket = this.Live.store.get("ace-discord-ticket");
    if (!ticket) {
      box.innerHTML = this.inDiscord
        ? `<p class="muted">Open the Hangout on <b>games.aceclan.lol/hangout</b> and sign in with Discord to get your OBS settings.</p>`
        : `<p class="muted">Go live from your own PC and anyone in the cinema can put you on the big screen. Sign in with Discord first, so the stream has your name on it.</p>
           <a class="btn primary" href="../signin/?back=${encodeURIComponent(location.pathname + location.search)}">Sign in with Discord</a>`;
      return;
    }
    box.innerHTML = `<p class="muted">Getting your settings…</p>`;
    fetch(this.Live.SERVER + "/api/cinema/stream/me", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ ticket, reset }) })
      .then(r => r.json().then(d => ({ ok: r.ok, status: r.status, d })))
      .then(({ ok, status, d }) => {
        if (status === 401) { this.Live.store.set("ace-discord-ticket", ""); this.drawObs(box); return; }
        if (!ok || d.error) { box.innerHTML = `<p class="cp-err">${esc(d.error || "That didn't work.")}</p>`; return; }
        box.innerHTML = `
          <ol class="cp-steps">
            <li>Get <b>OBS 30.2 or newer</b> (obsproject.com).</li>
            <li>In OBS: <b>Settings → Stream</b>, Service <b>WHIP</b>.</li>
            <li>Server: <span class="cp-copy"><code>${esc(d.server)}</code><button type="button" class="btn ghost" data-copy="${esc(d.server)}">Copy</button></span></li>
            <li>Bearer Token (your own key, keep it secret): <span class="cp-copy"><code class="cp-key">••••••••••••</code><button type="button" class="btn ghost" data-show>Show</button><button type="button" class="btn ghost" data-copy="${esc(d.key)}">Copy</button></span></li>
            <li><b>Settings → Output</b>: Video encoder x264 or NVENC (H.264), <b>keyframe interval 1 s</b>, bitrate about 4000–6000 Kbps. Then press <b>Start Streaming</b>.</li>
            <li>You show up here as <b>${esc(d.name)} is live</b>. Anyone in the cinema presses Play to put you on the screen.</li>
          </ol>
          <p class="muted small">Key leaked? <button type="button" class="btn ghost" data-reset>Get a new key</button> (the old one stops working).</p>`;
        box.querySelector("[data-show]").onclick = e => { box.querySelector(".cp-key").textContent = d.key; e.target.remove(); };
        box.querySelectorAll("[data-copy]").forEach(b => b.onclick = () => navigator.clipboard.writeText(b.dataset.copy)
          .then(() => this.kit.toast("Copied", 1500), () => this.kit.toast("Couldn't copy. Select it and copy it yourself.", 3000)));
        box.querySelector("[data-reset]").onclick = () => this.drawObs(box, true);
      })
      .catch(() => { box.innerHTML = `<p class="cp-err">The games server isn't answering.</p>`; });
  }
  drawQueue() {
    const p = this.pickerOpen;
    if (!p || this.tab !== "queue") return;
    const body = p.el.querySelector(".cp-body");
    const qu = (this.sc && this.sc.queue) || [];
    if (!qu.length) { body.innerHTML = `<p class="cp-empty">The queue's empty. Add something from Videos, YouTube or Live.</p>`; return; }
    const ico = k => k === "yt" || k === "ytpc" ? "▶" : k === "live" ? "●" : "🎞";
    body.innerHTML = `<ol class="cp-queue">${qu.map((it, i) => `<li data-n="${it.n}" class="${i === 0 ? "now" : ""}"><span class="cp-ico">${ico(it.kind)}</span><span class="cp-name"><b>${esc(it.title)}</b><small>${i === 0 ? (this.sc.playing ? "Playing now" : "Paused") : "Up " + (i === 1 ? "next" : "#" + i)} · added by ${esc(it.by)}${it.dur ? " · " + fmt(it.dur) : ""}</small></span>
      <span class="cp-acts">${i > 1 ? `<button type="button" class="btn ghost" data-q="up" title="Play next">⤒ Next</button>` : ""}${i > 0 ? `<button type="button" class="btn ghost" data-q="now">Play now</button>` : ""}<button type="button" class="btn ghost" data-q="rm" title="Take it off">✕</button></span></li>`).join("")}</ol>
      <p><button type="button" class="btn ghost cp-clear">Clear the queue</button></p>`;
    body.querySelector(".cp-queue").addEventListener("click", e => {
      const b = e.target.closest("[data-q]"), li = e.target.closest("li[data-n]");
      if (!b || !li) return;
      const n = Number(li.dataset.n);
      if (b.dataset.q === "rm") this.act("remove", { n });
      if (b.dataset.q === "up") this.act("move", { n });
      if (b.dataset.q === "now") this.act("move", { n, now: true });
    });
    body.querySelector(".cp-clear").addEventListener("click", () => this.act("clear"));
  }
}

function mb(bytes) { return bytes > 1e9 ? (bytes / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(bytes / 1e6)) + " MB"; }
function wrap(ctx, text, x, y, max, lh) {
  let line = "";
  const lines = [];
  for (const word of String(text).split(" ")) {
    const t = line ? line + " " + word : word;
    if (ctx.measureText(t).width > max && line) { lines.push(line); line = word; } else line = t;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, x, y + (i - (lines.length - 1) / 2) * lh));
}
