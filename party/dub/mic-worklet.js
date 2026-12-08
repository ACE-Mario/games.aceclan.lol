// ACE Dub Off: the mic tap (an AudioWorklet, loaded by engine.js's Mic). It runs on the browser's audio thread and
// hands the page the mic sound in chunks, each with the audio clock time of its first sample. The page used to read
// the mic on its own thread (ScriptProcessor), which loses pieces of sound whenever it's busy drawing the scene.
class AceMicTap extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.size = (options && options.processorOptions && options.processorOptions.size) || 2048;
    this.buf = new Float32Array(this.size);
    this.n = 0;                                // samples in buf so far
    this.start = 0;                            // audio clock time of buf[0]
    this.next = -1;                            // the time the next sample should have, to spot a gap
  }
  flush() {
    if (this.n) this.port.postMessage({ start: this.start, data: this.buf.slice(0, this.n) });
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) { this.flush(); return true; }    // nothing connected right now
    if (this.n && Math.abs(currentTime - this.next) > 0.5 / sampleRate) this.flush();   // the clock jumped
    let i = 0;
    while (i < ch.length) {
      if (!this.n) this.start = currentTime + i / sampleRate;
      const k = Math.min(ch.length - i, this.size - this.n);
      this.buf.set(ch.subarray(i, i + k), this.n);
      this.n += k;
      i += k;
      if (this.n === this.size) {
        this.port.postMessage({ start: this.start, data: this.buf }, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.n = 0;
      }
    }
    this.next = currentTime + ch.length / sampleRate;
    return true;
  }
}
registerProcessor("ace-mic-tap", AceMicTap);
