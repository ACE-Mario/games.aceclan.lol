// ACE Hangout proximity voice: everyone who turns voice on is connected to everyone else who has it on, straight
// from browser to browser (WebRTC). The games server only passes the set-up messages along. Each voice plays through
// a 3D panner placed on that person's avatar, so it's louder when they're close, comes from their side, and fades
// to nothing about 18 metres away. People in another room can't be heard at all.
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }, { urls: "stun:stun.cloudflare.com:3478" }];
export const HEAR_DISTANCE = 18;

export class Voice {
  constructor({ myId, signal }) {
    this.myId = myId;
    this.signal = signal;            // (toId, data) => send to that player
    this.peers = new Map();          // id -> { pc, audio, src, gain, panner, analyser, level, pending: [] }
    this.on = false;
    this.muted = false;
    this.stream = null;
    this.ctx = null;
    this.level = 0;                  // my own mic level (0..1), for my talking ring
  }

  /** Turn voice on: ask for the mic (if that fails, you can still listen). Resolves to "mic" or "listen". */
  async start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = this.ctx || new AC();
    await this.ctx.resume().catch(() => {});
    let mode = "listen";
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.myAnalyser = this.ctx.createAnalyser();
      this.myAnalyser.fftSize = 512;
      src.connect(this.myAnalyser);
      mode = "mic";
    } catch (e) {
      this.micError = e;
      this.stream = null;
    }
    this.on = true;
    this.setMuted(this.muted);
    return mode;
  }

  stop() {
    this.on = false;
    for (const id of [...this.peers.keys()]) this.drop(id);
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.myAnalyser = null;
    this.level = 0;
  }

  setMuted(m) {
    this.muted = m;
    if (this.stream) this.stream.getAudioTracks().forEach(t => { t.enabled = !m; });
  }

  /** Who has voice on right now (ids, not counting me): connect to new ones, drop ones who left. */
  sync(ids) {
    if (!this.on) return;
    const want = new Set(ids);
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id);
    for (const id of want) {
      if (!this.peers.has(id) && this.myId < id) this.call(id).catch(e => { console.warn("Hangout voice: call", e); this.drop(id); });   // the lower id starts the call, so two never cross
    }
  }

  peer(id) {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    p = { pc, pending: [], level: 0, gainValue: 0 };
    this.peers.set(id, p);
    pc.onicecandidate = e => { if (e.candidate) this.signal(id, { c: e.candidate.toJSON() }); };
    pc.ontrack = e => this.hook(p, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") { this.drop(id); }
    };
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
    p.panner = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "linear", refDistance: 2, maxDistance: HEAR_DISTANCE, rolloffFactor: 1 });
    p.src.connect(p.analyser);
    p.src.connect(p.gain).connect(p.panner).connect(ctx.destination);
  }

  drop(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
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
    for (const [id, p] of this.peers) {
      if (!p.panner) continue;
      const w = where(id);
      const g = w && w.sameRoom ? 1 : 0;
      if (g !== p.gainValue) { p.gainValue = g; p.gain.gain.setTargetAtTime(g, t, 0.15); }
      if (w) {
        p.panner.positionX.setTargetAtTime(w.x, t, 0.05);
        p.panner.positionY.setTargetAtTime(1.6, t, 0.05);
        p.panner.positionZ.setTargetAtTime(w.z, t, 0.05);
      }
      const lv = g ? Voice.rms(p.analyser) : 0;
      p.level += (lv - p.level) * Math.min(1, dt * (lv > p.level ? 18 : 5));
    }
    const mine = this.myAnalyser && !this.muted ? Voice.rms(this.myAnalyser) : 0;
    this.level += (mine - this.level) * Math.min(1, dt * (mine > this.level ? 18 : 5));
  }

  levelOf(id) { return this.peers.get(id)?.level || 0; }
  connectedCount() { let n = 0; for (const p of this.peers.values()) if (p.pc.connectionState === "connected") n++; return n; }
}
