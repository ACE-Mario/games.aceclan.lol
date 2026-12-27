// ACE Senseless proximity voice (built on the Hangout's hangout/voice.js): WebRTC straight between the three
// browsers, the games server only passes the set-up messages along ("rtc" live messages). Each voice comes out of
// a 3D panner on that player's avatar, fades out by HEAR_DISTANCE, is muffled through walls and cut by glass.
//
// The senses rules, enforced here on every page (and the server never relays voice itself):
//   - mute: the microphone is never opened. Their connections are receive-only, so nothing of them is sent.
//   - every page also drops any audio that arrives from the mute's seat (a changed page still isn't heard).
//   - deaf: voices are received only to draw talking rings (analysers); nothing is ever played out loud.
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }, { urls: "stun:stun.cloudflare.com:3478" }];
export const HEAR_DISTANCE = 16;

export class Voice {
  /** role: my role; roleOf(id) -> role of another player; signal(to, data); occlusion(x1,z1,x2,z2) -> {gain, cutoff} */
  /** everyone: true = plain group call (like Discord): no 3D, no panning or distance, same volume for everyone */
  constructor({ myId, role, roleOf, signal, occlusion, everyone = false }) {
    this.everyone = everyone;
    this.myId = myId;
    this.role = role;
    this.roleOf = roleOf;
    this.signal = signal;
    this.occlusion = occlusion;
    this.peers = new Map();
    this.on = false;
    this.muted = false;
    this.stream = null;
    this.ctx = null;
    this.level = 0;
    this.volume = 1;
  }

  get canTalk() { return this.role !== "mute"; }
  get canHear() { return this.role !== "deaf"; }

  async start() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = this.ctx || new AC();
    await this.ctx.resume().catch(() => {});
    this.out = this.ctx.createGain();
    this.out.gain.value = this.canHear ? this.volume : 0;          // the deaf: nothing reaches the speakers, ever
    this.out.connect(this.ctx.destination);
    let mode = this.canTalk ? "mic" : "nomic";
    if (this.canTalk) {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        const src = this.ctx.createMediaStreamSource(this.stream);
        this.myAnalyser = this.ctx.createAnalyser();
        this.myAnalyser.fftSize = 512;
        src.connect(this.myAnalyser);
      } catch (e) {
        this.micError = e;
        this.stream = null;
        mode = "listen";
      }
    }
    this.on = true;
    this.setMuted(this.muted);
    return mode;
  }

  setVolume(v) { this.volume = v; if (this.out && this.canHear) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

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
    if (this.stream) this.stream.getAudioTracks().forEach(t => { t.enabled = !m && this.canTalk; });
  }

  /** Just switched voice on: tell everyone already here, so they (re)connect to us. Offers sent to us while our voice
   *  was off were dropped, so the lower id of each pair calls again (the higher one asks it to with "back"). */
  hello(ids) {
    if (!this.on) return;
    for (const id of ids) if (id !== this.myId) this.signal(id, { hi: 1 });
  }

  sync(ids) {
    if (!this.on) return;
    const want = new Set(ids);
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id);
    for (const id of want) {
      if (!this.peers.has(id) && this.myId < id) this.call(id).catch(e => { console.warn("Senseless voice: call", e); this.drop(id); });
    }
  }

  peer(id) {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    p = { pc, pending: [], level: 0, gainValue: -1 };
    this.peers.set(id, p);
    pc.onicecandidate = e => { if (e.candidate) this.signal(id, { c: e.candidate.toJSON() }); };
    pc.ontrack = e => this.hook(id, p, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") this.drop(id); };
    return p;
  }

  myTrack() { return this.canTalk && this.stream ? this.stream.getAudioTracks()[0] : null; }

  async call(id) {
    const p = this.peer(id);
    const tr = p.pc.addTransceiver("audio", { direction: this.myTrack() ? "sendrecv" : "recvonly" });
    if (this.myTrack()) await tr.sender.replaceTrack(this.myTrack());
    await p.pc.setLocalDescription(await p.pc.createOffer());
    this.signal(id, { sdp: p.pc.localDescription.toJSON() });
  }

  async onSignal(from, d) {
    if (!this.on || !d) return;
    if (d.hi || d.back) {
      this.drop(from);
      if (this.myId < from) this.call(from).catch(e => { console.warn("Senseless voice: call", e); this.drop(from); });
      else if (d.hi) this.signal(from, { back: 1 });
      return;
    }
    try {
      if (d.sdp) {
        if (d.sdp.type === "offer") {
          let p = this.peers.get(from);
          if (p && (p.pc.remoteDescription || p.pc.localDescription)) { this.drop(from); p = null; }
          p = p || this.peer(from);
          await p.pc.setRemoteDescription(d.sdp);
          const tr = p.pc.getTransceivers()[0];
          if (tr) {
            tr.direction = this.myTrack() ? "sendrecv" : "recvonly";
            if (this.myTrack()) await tr.sender.replaceTrack(this.myTrack());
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
      console.warn("Senseless voice:", e);
    }
  }

  hook(id, p, stream) {
    if (p.src) return;
    p.audio = new Audio();               // Chrome only feeds WebRTC audio into Web Audio while an element plays it (silently)
    p.audio.muted = true;
    p.audio.srcObject = stream;
    p.audio.play().catch(() => {});
    const ctx = this.ctx;
    p.src = ctx.createMediaStreamSource(stream);
    p.analyser = ctx.createAnalyser();
    p.analyser.fftSize = 512;
    p.gain = ctx.createGain();
    p.gain.gain.value = 0;
    p.lp = ctx.createBiquadFilter();
    p.lp.type = "lowpass";
    p.lp.frequency.value = 18000;
    p.src.connect(p.analyser);
    if (this.everyone) {                 // straight to the speakers, both ears the same
      p.src.connect(p.gain).connect(p.lp).connect(this.out);
    } else {
      p.panner = new PannerNode(ctx, { panningModel: "HRTF", distanceModel: "linear", refDistance: 2, maxDistance: HEAR_DISTANCE, rolloffFactor: 1 });
      p.src.connect(p.gain).connect(p.lp).connect(p.panner).connect(this.out);
    }
    p.id = id;
  }

  drop(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.peers.delete(id);
    try { p.pc.close(); } catch { /* closed */ }
    try { p.src && p.src.disconnect(); p.gain && p.gain.disconnect(); p.lp && p.lp.disconnect(); p.panner && p.panner.disconnect(); } catch { /* gone */ }
    if (p.audio) p.audio.srcObject = null;
  }

  static rms(an) {
    if (!Voice.buf || Voice.buf.length !== an.fftSize) Voice.buf = new Uint8Array(an.fftSize);
    an.getByteTimeDomainData(Voice.buf);
    let s = 0;
    for (const v of Voice.buf) { const x = (v - 128) / 128; s += x * x; }
    return Math.min(1, Math.sqrt(s / Voice.buf.length) * 6);
  }

  /** Every frame. me = {x, z, yaw}; where(id) -> {x, z} or null. */
  update(me, where, dt) {
    if (!this.on || !this.ctx) return;
    const L = this.ctx.listener, t = this.ctx.currentTime;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    if (L.positionX) {
      L.positionX.setTargetAtTime(me.x, t, 0.05); L.positionY.setTargetAtTime(1.6, t, 0.05); L.positionZ.setTargetAtTime(me.z, t, 0.05);
      L.forwardX.setTargetAtTime(fx, t, 0.05); L.forwardY.setTargetAtTime(0, t, 0.05); L.forwardZ.setTargetAtTime(fz, t, 0.05);
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(me.x, 1.6, me.z);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
    for (const [id, p] of this.peers) {
      if (!p.gain) continue;
      if (this.everyone) {                       // group call: everyone at full volume unless the game silenced them
        const muteSeat = this.roleOf(id) === "mute", g = muteSeat ? 0 : 1;
        if (Math.abs(g - p.gainValue) > 0.01) { p.gainValue = g; p.gain.gain.setTargetAtTime(g, t, 0.05); }
        const lv = muteSeat ? 0 : Voice.rms(p.analyser);
        p.level += (lv - p.level) * Math.min(1, dt * (lv > p.level ? 18 : 5));
        continue;
      }
      const w = where(id);
      const muteSeat = this.roleOf(id) === "mute";
      let g = w && !muteSeat ? 1 : 0;             // the mute's seat is never heard, whatever arrives from it
      let cutoff = 18000;
      if (g && this.occlusion) {
        const oc = this.occlusion(me.x, me.z, w.x, w.z, true);
        g *= oc.gain;
        cutoff = oc.cutoff;
      }
      if (Math.abs(g - p.gainValue) > 0.01) { p.gainValue = g; p.gain.gain.setTargetAtTime(g, t, 0.12); }
      p.lp.frequency.setTargetAtTime(cutoff, t, 0.12);
      if (w) {
        p.panner.positionX.setTargetAtTime(w.x, t, 0.05);
        p.panner.positionY.setTargetAtTime(1.6, t, 0.05);
        p.panner.positionZ.setTargetAtTime(w.z, t, 0.05);
      }
      const lv = muteSeat ? 0 : Voice.rms(p.analyser);
      p.level += (lv - p.level) * Math.min(1, dt * (lv > p.level ? 18 : 5));
    }
    const mine = this.myAnalyser && !this.muted ? Voice.rms(this.myAnalyser) : 0;
    this.level += (mine - this.level) * Math.min(1, dt * (mine > this.level ? 18 : 5));
  }

  levelOf(id) { return this.peers.get(id)?.level || 0; }
  connected(id) { const p = this.peers.get(id); return !!p && p.pc.connectionState === "connected"; }
}
