// ACE Hangout proximity voice: everyone who turns voice on is connected to everyone else who has it on, straight
// from browser to browser (WebRTC). The games server only passes the set-up messages along. Each voice plays through
// a 3D panner placed on that person's avatar, so it's louder when they're close, comes from their side, and fades
// to nothing about 18 metres away. People in another room can't be heard at all.
//
// Dec 29 deep pass, what's new in here:
//   - Echo fix: Chrome's echo cancellation only "hears" audio that plays through a media element, not audio played by
//     Web Audio (that's how the 3D voices play). So people on speakers sent everyone's voices straight back to them.
//     The fix is the well-known loopback: the mixed 3D sound goes into a local pair of WebRTC connections and comes
//     out of a normal <audio> element, which the echo canceller does see. Chrome/Edge only; Firefox doesn't need it.
//   - Reconnecting: a call that drops (Wi-Fi blip, laptop sleep) used to stay dead until someone toggled voice. Now
//     it is redialled with a growing wait (2, 4, 8 ... up to 30 s), and either side can ask the other to call again.
//   - Distance feels more natural: a gentle "inverse" fall-off (like real sound, and like Roblox voice) instead of a
//     straight line, with a soft fade to silence over the last few metres so nobody cuts out with a click.
//   - Per-person volume and mute, a master voice volume, push-to-talk, picking your mic, and "lower the film while
//     people talk" for the Cinema (screen.js asks loudest()).
//   - Each call has a status ("connecting", "ok", "trouble") so the players list can show who you can't reach.
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }, { urls: "stun:stun.cloudflare.com:3478" }];
export const HEAR_DISTANCE = 18;
const FADE_FROM = 13;            // metres: from here the voice also fades out to nothing at HEAR_DISTANCE
const REF_DISTANCE = 2;          // closer than this a voice is at full volume
const ROLLOFF = 0.6;             // how fast it falls off after that (inverse model: 2 m 100%, 6 m ~45%, 12 m ~25%)

// Only Chromium browsers (Chrome, Edge, Opera, Brave, Discord's own) need the loopback for echo cancellation.
const CHROMIUM = typeof navigator !== "undefined" && /Chrome\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);

export class Voice {
  /** opts: { myId, signal(toId, data), settings?: { volume, ptt, mic, echoFix, people: {id: vol} } } */
  constructor({ myId, signal, settings }) {
    this.myId = myId;
    this.signal = signal;            // (toId, data) => send to that player
    this.peers = new Map();          // id -> { pc, audio, src, gain, panner, analyser, level, pending: [], status }
    this.retry = new Map();          // id -> { n: tries so far, timer }
    this.on = false;
    this.muted = false;
    this.stream = null;
    this.ctx = null;
    this.level = 0;                  // my own mic level (0..1), for my talking ring
    const s = settings || {};
    this.volume = s.volume ?? 1;     // all voices, 0..2 (above 1 = boost for quiet friends)
    this.ptt = !!s.ptt;              // push-to-talk: the mic only sends while the key/button is held
    this.pttDown = false;
    this.micId = s.mic || "";        // chosen microphone (deviceId), "" = the browser's default
    this.echoFix = s.echoFix ?? true;
    this.people = { ...(s.people || {}) };   // per-person volume, 0 = muted by you
    this.duckFilm = s.duck ?? true;  // the Cinema film gets quieter while someone near you talks
    this.onChange = null;            // main.js redraws the players list when a call's status changes
  }

  // ---- Turning voice on and off --------------------------------------------------------------------------------------
  /** Turn voice on: ask for the mic (if that fails, you can still listen). Resolves to "mic" or "listen". */
  async start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = this.ctx || new AC();
    await this.ctx.resume().catch(() => {});
    this.wakeAudio();
    this.buildOutput();
    let mode = "listen";
    try {
      await this.openMic();
      mode = "mic";
    } catch (e) {
      this.micError = e;
      this.stream = null;
    }
    this.on = true;
    this.applyMic();
    return mode;
  }

  /** Ask for the microphone (the chosen one if it's still plugged in) and meter it for my talking ring. */
  async openMic() {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (this.micId) audio.deviceId = { exact: this.micId };
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio }); }
    catch (e) {
      if (!this.micId) throw e;
      delete audio.deviceId;                                 // that mic is gone: fall back to the default one
      stream = await navigator.mediaDevices.getUserMedia({ audio });
    }
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = stream;
    if (this.micSrc) try { this.micSrc.disconnect(); } catch { /* gone */ }
    this.micSrc = this.ctx.createMediaStreamSource(stream);
    this.myAnalyser = this.ctx.createAnalyser();
    this.myAnalyser.fftSize = 512;
    this.micSrc.connect(this.myAnalyser);
    // Calls that are already up get the new mic without ringing again.
    const track = stream.getAudioTracks()[0];
    for (const p of this.peers.values()) for (const tr of p.pc.getTransceivers()) if (tr.sender && tr.direction !== "recvonly") tr.sender.replaceTrack(track).catch(() => {});
  }

  /** Switch microphone while talking. "" = default. */
  async setMic(id) {
    this.micId = id || "";
    if (!this.on || !this.stream) return;
    try { await this.openMic(); this.applyMic(); } catch (e) { console.warn("Hangout voice: mic", e); }
  }

  /** The microphones this browser knows about (names only show once the mic was allowed). */
  static async mics() {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput"); } catch { return []; }
  }

  stop() {
    this.on = false;
    for (const id of [...this.peers.keys()]) this.drop(id);
    for (const r of this.retry.values()) clearTimeout(r.timer);
    this.retry.clear();
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.myAnalyser = null;
    this.level = 0;
    this.closeLoopback();
  }

  // ---- Mute and push-to-talk -----------------------------------------------------------------------------------------
  setMuted(m) { this.muted = m; this.applyMic(); }
  setPtt(on) { this.ptt = !!on; this.pttDown = false; this.applyMic(); }
  /** Push-to-talk key or button pressed (true) or let go (false). */
  hold(down) { if (this.pttDown !== down) { this.pttDown = down; this.applyMic(); } }
  /** Am I being heard right now? */
  get sending() { return !!this.stream && !this.muted && (!this.ptt || this.pttDown); }
  applyMic() {
    const live = this.sending;
    if (this.stream) this.stream.getAudioTracks().forEach(t => { t.enabled = live; });
  }

  // ---- Where the voices come out: one master volume, optionally through the echo-cancelling loopback ----------------
  buildOutput() {
    if (this.out) return;
    this.out = this.ctx.createGain();
    this.out.gain.value = this.volume;
    this.routeOutput();
  }
  routeOutput() {
    try { this.out.disconnect(); } catch { /* not connected yet */ }
    this.closeLoopback();
    if (this.echoFix && CHROMIUM && window.RTCPeerConnection) {
      this.openLoopback().catch(e => {                       // didn't work: play straight out instead
        console.warn("Hangout voice: echo fix off", e);
        this.closeLoopback();
        try { this.out.disconnect(); } catch { /* fine */ }
        this.out.connect(this.ctx.destination);
      });
    } else {
      this.out.connect(this.ctx.destination);
    }
  }
  /** Mixed voices -> local WebRTC pair -> <audio>. The echo canceller listens to <audio> output, so it can remove it. */
  async openLoopback() {
    const dest = this.ctx.createMediaStreamDestination();
    this.out.connect(dest);
    const a = new RTCPeerConnection(), b = new RTCPeerConnection();
    const lb = this.loop = { a, b, dest, el: null };
    a.onicecandidate = e => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
    b.onicecandidate = e => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
    b.ontrack = e => {
      const el = lb.el = new Audio();
      el.autoplay = true;
      el.srcObject = e.streams[0] || new MediaStream([e.track]);
      el.play().catch(() => {});
    };
    dest.stream.getTracks().forEach(t => a.addTrack(t, dest.stream));
    await a.setLocalDescription(await a.createOffer());
    // Voices are speech: ask for high-bitrate stereo Opus so the loopback doesn't squash the 3D sound.
    const sdp = a.localDescription.sdp.replace(/a=fmtp:111 ([^\r\n]*)/, (m, p) => `a=fmtp:111 ${p};stereo=1;sprop-stereo=1;maxaveragebitrate=256000`);
    await b.setRemoteDescription({ type: "offer", sdp });
    await b.setLocalDescription(await b.createAnswer());
    const ans = b.localDescription.sdp.replace(/a=fmtp:111 ([^\r\n]*)/, (m, p) => `a=fmtp:111 ${p};stereo=1;sprop-stereo=1;maxaveragebitrate=256000`);
    await a.setRemoteDescription({ type: "answer", sdp: ans });
  }
  closeLoopback() {
    const lb = this.loop;
    if (!lb) return;
    this.loop = null;
    try { lb.a.close(); lb.b.close(); } catch { /* closed */ }
    if (lb.el) { lb.el.pause(); lb.el.srcObject = null; }
  }
  setEchoFix(on) { this.echoFix = !!on; if (this.out) this.routeOutput(); }
  setVolume(v) { this.volume = Math.max(0, Math.min(2, v)); if (this.out) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05); }
  /** One person's volume (0 = you muted them, 1 = normal, up to 2). Applied on the next frame. */
  setPersonVolume(id, v) { id = String(id); if (v === 1) delete this.people[id]; else this.people[id] = Math.max(0, Math.min(2, v)); }
  personVolume(id) { return this.people[String(id)] ?? 1; }

  /** Browsers pause audio until a click, and phones pause it again when the tab goes to the background. */
  wakeAudio() {
    if (this.woke) return;
    this.woke = true;
    const wake = () => {
      if (this.ctx && this.ctx.state !== "running") this.ctx.resume().catch(() => {});
      if (this.loop?.el?.paused) this.loop.el.play().catch(() => {});
    };
    addEventListener("pointerdown", wake, true);
    addEventListener("keydown", wake, true);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
  }

  // ---- Calls ------------------------------------------------------------------------------------------------------------
  /** Who has voice on right now (ids, not counting me): connect to new ones, drop ones who left. */
  sync(ids) {
    if (!this.on) return;
    const want = new Set(ids);
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id);
    for (const id of [...this.retry.keys()]) if (!want.has(id)) { clearTimeout(this.retry.get(id).timer); this.retry.delete(id); }
    for (const id of want) {
      if (!this.peers.has(id) && !this.retry.get(id)?.timer && this.myId < id) this.dial(id);   // the lower id starts the call, so two never cross
    }
  }
  dial(id) { this.call(id).catch(e => { console.warn("Hangout voice: call", e); this.lost(id); }); }

  /** A call failed or dropped: hang up and try again after a growing wait (or ask them to, if they ring us). */
  lost(id) {
    this.drop(id);
    if (!this.on) return;
    const r = this.retry.get(id) || { n: 0, timer: 0 };
    clearTimeout(r.timer);
    r.n++;
    const wait = Math.min(30, 2 ** r.n) * 1000;
    r.timer = setTimeout(() => {
      r.timer = 0;
      if (!this.on) return;
      if (this.myId < id) this.dial(id);
      else this.signal(id, { re: 1 });                   // they're the one who rings: ask them to
    }, wait);
    this.retry.set(id, r);
    this.onChange?.();
  }

  peer(id) {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    p = { pc, pending: [], level: 0, gainValue: -1, status: "connecting" };
    this.peers.set(id, p);
    pc.onicecandidate = e => { if (e.candidate) this.signal(id, { c: e.candidate.toJSON() }); };
    pc.ontrack = e => this.hook(p, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== p) return;              // an old call we already replaced
      const st = pc.connectionState;
      clearTimeout(p.flaky);
      if (st === "connected") {
        p.status = "ok";
        const r = this.retry.get(id);
        if (r) { clearTimeout(r.timer); this.retry.delete(id); }
      } else if (st === "failed") {
        p.status = "trouble";
        this.lost(id);
      } else if (st === "disconnected") {
        // Often comes back on its own within a few seconds (Wi-Fi blip). If not, start over.
        p.status = "trouble";
        p.flaky = setTimeout(() => { if (this.peers.get(id) === p && pc.connectionState !== "connected") this.lost(id); }, 6000);
      }
      this.onChange?.();
    };
    // Nothing at all after 20 s (a firewall eating everything): count it as failed so the retry kicks in.
    p.giveUp = setTimeout(() => { if (this.peers.get(id) === p && p.status === "connecting") { p.status = "trouble"; this.lost(id); } }, 20000);
    return p;
  }

  async call(id) {
    const p = this.peer(id);
    const tr = p.pc.addTransceiver("audio", { direction: "sendrecv" });
    if (this.stream) await tr.sender.replaceTrack(this.stream.getAudioTracks()[0]);
    const offer = await p.pc.createOffer();
    await p.pc.setLocalDescription(offer);
    this.signal(id, { sdp: p.pc.localDescription.toJSON() });
  }

  async onSignal(from, d) {
    if (!this.on || !d) return;
    try {
      if (d.re) {                                         // they lost us and want us (the lower id) to ring again
        if (this.myId < from) { this.drop(from); this.dial(from); }
        return;
      }
      if (d.sdp) {
        if (d.sdp.type === "offer") {
          let p = this.peers.get(from);
          if (p && (p.pc.remoteDescription || p.pc.localDescription)) { this.drop(from); p = null; }   // they started over (a reload)
          p = p || this.peer(from);
          await p.pc.setRemoteDescription(d.sdp);
          const tr = p.pc.getTransceivers()[0];
          if (tr) {
            tr.direction = "sendrecv";
            if (this.stream) await tr.sender.replaceTrack(this.stream.getAudioTracks()[0]);
          }
          await p.pc.setLocalDescription(await p.pc.createAnswer());
          this.signal(from, { sdp: p.pc.localDescription.toJSON() });
          for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        } else {
          const p = this.peers.get(from);
          if (!p) return;
          await p.pc.setRemoteDescription(d.sdp);
          for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        }
      } else if (d.c) {
        const p = this.peers.get(from) || this.peer(from);
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.c).catch(() => {});
        else p.pending.push(d.c);
      }
    } catch (e) {
      console.warn("Hangout voice:", e);
    }
  }

  hook(p, stream) {
    if (p.src) return;
    // Chrome only feeds a WebRTC stream into Web Audio while a media element is playing it, so play it silently too.
    p.audio = new Audio();
    p.audio.muted = true;
    p.audio.srcObject = stream;
    p.audio.play().catch(() => {});
    const ctx = this.ctx;
    p.src = ctx.createMediaStreamSource(stream);
    p.analyser = ctx.createAnalyser();
    p.analyser.fftSize = 512;
    p.gain = ctx.createGain();
    p.gain.gain.value = 0;
    // Distance volume is done by the panner ("inverse", like real sound); the last few metres fade in p.gain.
    p.panner = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "inverse", refDistance: REF_DISTANCE, maxDistance: 10000, rolloffFactor: ROLLOFF });
    p.src.connect(p.analyser);
    p.src.connect(p.gain).connect(p.panner).connect(this.out || ctx.destination);
  }

  drop(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    clearTimeout(p.flaky); clearTimeout(p.giveUp);
    try { p.pc.close(); } catch { /* already closed */ }
    try { p.src && p.src.disconnect(); p.gain && p.gain.disconnect(); p.panner && p.panner.disconnect(); } catch { /* gone */ }
    if (p.audio) p.audio.srcObject = null;
  }

  static rms(an) {
    if (!Voice.buf || Voice.buf.length !== an.fftSize) Voice.buf = new Uint8Array(an.fftSize);   // one buffer, not a new one per voice per frame
    const buf = Voice.buf;
    an.getByteTimeDomainData(buf);
    let s = 0;
    for (const v of buf) { const x = (v - 128) / 128; s += x * x; }
    return Math.min(1, Math.sqrt(s / buf.length) * 6);
  }

  /** 1 near, easing to 0 between FADE_FROM and HEAR_DISTANCE (smoothstep, so there's no sudden edge). */
  static edge(dist) {
    if (dist <= FADE_FROM) return 1;
    if (dist >= HEAR_DISTANCE) return 0;
    const k = 1 - (dist - FADE_FROM) / (HEAR_DISTANCE - FADE_FROM);
    return k * k * (3 - 2 * k);
  }

  /** Every frame: me = {x, y, z, yaw}; where(id) -> {x, z, sameRoom} or null. Returns nothing; levels are on peers. */
  update(me, where, dt) {
    if (!this.on || !this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw);
    if (L.positionX) {
      L.positionX.setTargetAtTime(me.x, t, 0.05); L.positionY.setTargetAtTime(1.6, t, 0.05); L.positionZ.setTargetAtTime(me.z, t, 0.05);
      L.forwardX.setTargetAtTime(fx, t, 0.05); L.forwardY.setTargetAtTime(0, t, 0.05); L.forwardZ.setTargetAtTime(fz, t, 0.05);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(me.x, 1.6, me.z);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
    let loud = 0;
    for (const [id, p] of this.peers) {
      if (!p.panner) continue;
      const w = where(id);
      const dist = w ? Math.hypot(w.x - me.x, w.z - me.z) : Infinity;
      // round to 2 decimals so we don't schedule a gain change every frame for nothing
      const g = w && w.sameRoom ? Math.round(Voice.edge(dist) * this.personVolume(id) * 100) / 100 : 0;
      if (g !== p.gainValue) { p.gainValue = g; p.gain.gain.setTargetAtTime(g, t, 0.15); }
      if (w) {
        p.panner.positionX.setTargetAtTime(w.x, t, 0.05);
        p.panner.positionY.setTargetAtTime(1.6, t, 0.05);
        p.panner.positionZ.setTargetAtTime(w.z, t, 0.05);
      }
      const lv = g ? Voice.rms(p.analyser) : 0;
      p.level += (lv - p.level) * Math.min(1, dt * (lv > p.level ? 18 : 5));
      // how loud they are where I stand (for ducking the film): their level x my volume for them x distance fall-off
      if (g) loud = Math.max(loud, p.level * g * REF_DISTANCE / (REF_DISTANCE + ROLLOFF * Math.max(0, dist - REF_DISTANCE)));
    }
    const mine = this.myAnalyser && this.sending ? Voice.rms(this.myAnalyser) : 0;
    this.level += (mine - this.level) * Math.min(1, dt * (mine > this.level ? 18 : 5));
    this.loud = Math.max(loud, this.level);
  }

  /** 0..1: how loud the talking around me is right now (me included). The Cinema lowers the film by it. */
  loudest() { return this.on ? this.loud || 0 : 0; }
  levelOf(id) { return this.peers.get(id)?.level || 0; }
  /** "connecting", "ok", "trouble", or "" (no call with them). */
  statusOf(id) { const p = this.peers.get(id); return p ? p.status : this.retry.has(id) ? "trouble" : ""; }
  connectedCount() { let n = 0; for (const p of this.peers.values()) if (p.pc.connectionState === "connected") n++; return n; }
}
