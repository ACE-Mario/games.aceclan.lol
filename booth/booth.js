// Voice Booth (games.aceclan.lol/booth): record the host lines for every game, Dub Off style.
//
// 1. Finds every game folder with a voice/lines.json (all ids in shared/paths.js), so a new game shows up here as
//    soon as it ships a script. Line format: see shared/voice-lines.js.
// 2. Record: 3-2-1 count in, then raw mic audio (no echo cancelling or noise removal, so the voice changer gets a
//    clean signal) until you press Stop. Each take is a 16-bit mono WAV, saved in IndexedDB straight away.
// 3. Download: a zip (made here, no library) of <game>/<id>.wav, ready to Clammify and bring back in with
//    tools/voice/import_lines.py.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const games = [];        // [{ id, name, path, lines: [...] }]
  let gi = 0, li = 0;      // current game and line
  const have = new Set();  // "game/id" keys that have a take saved

  // ---- Storage: one IndexedDB store of WAV blobs keyed "game/id" ---------------------------------------------------
  const dbp = new Promise((ok, no) => {
    const r = indexedDB.open("ace-voice-booth", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("takes");
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const tx = (mode, fn) => dbp.then(db => new Promise((ok, no) => {
    const t = db.transaction("takes", mode), st = t.objectStore("takes"), req = fn(st);
    t.oncomplete = () => ok(req && req.result); t.onerror = () => no(t.error);
  }));
  const put = (k, blob) => tx("readwrite", st => st.put(blob, k));
  const get = k => tx("readonly", st => st.get(k));
  const del = k => tx("readwrite", st => st.delete(k));
  const keys = () => tx("readonly", st => st.getAllKeys());

  // ---- Finding the scripts ---------------------------------------------------------------------------------------------
  const NAMES = {};   // nicer names from the home page cards would need another fetch; the folder id reads fine
  async function findGames() {
    const ids = Object.values(AcePaths.cats).flat();
    const found = await Promise.all(ids.map(async id => {
      const path = ".." + AcePaths.path(id);
      try {
        const r = await fetch(path + "voice/lines.json", { cache: "no-cache" });
        if (!r.ok) return null;
        const lines = await r.json();
        return Array.isArray(lines) && lines.length ? { id, name: NAMES[id] || id, path, lines } : null;
      } catch { return null; }
    }));
    games.push(...found.filter(Boolean));
    (await keys()).forEach(k => have.add(k));
  }
  const key = (g, l) => `${g.id}/${l.id}`;
  const cur = () => games[gi];
  const line = () => cur().lines[li];

  // ---- Drawing the page ------------------------------------------------------------------------------------------------
  function paintGames() {
    $("games").replaceChildren(...games.map((g, i) => {
      const done = g.lines.filter(l => have.has(key(g, l))).length;
      const b = document.createElement("button");
      b.type = "button"; b.className = "vb-g" + (i === gi ? " on" : "");
      b.innerHTML = `<b></b><span></span><i style="--p:${(100 * done / g.lines.length).toFixed(1)}%"></i>`;
      b.querySelector("b").textContent = g.name;
      b.querySelector("span").textContent = `${done} of ${g.lines.length}`;
      b.addEventListener("click", () => { gi = i; li = 0; paint(); });
      const li_ = document.createElement("li"); li_.append(b); return li_;
    }));
  }
  function paintLines() {
    const g = cur();
    $("lines").replaceChildren(...g.lines.map((l, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "vb-l" + (i === li ? " on" : "") + (have.has(key(g, l)) ? " done" : "");
      b.innerHTML = `<code></code><span></span>`;
      b.querySelector("code").textContent = l.id;
      b.querySelector("span").textContent = l.text;
      b.addEventListener("click", () => { li = i; paint(); });
      const x = document.createElement("li"); x.append(b); return x;
    }));
    const on = $("lines").querySelector(".on"); if (on) on.scrollIntoView({ block: "nearest" });
  }
  // When a line plays, in words (from its "on" pattern).
  function whenText(l) {
    if (l.on === "howto") return "How to play (the explainer, played in order)";
    return l.on ? `Plays when the game says: ${l.on.replace(/[\^$\\]/g, "").replace(/\|/g, " / ").replace(/d\+/g, "N")}` : "Played by the game itself";
  }
  async function paint() {
    if (!games.length) { $("text").textContent = "No scripts found yet."; return; }
    const g = cur(), l = line();
    $("gameName").textContent = g.name;
    $("count").textContent = `Line ${li + 1} of ${g.lines.length}`;
    $("when").textContent = whenText(l);
    $("text").textContent = l.text;
    $("how").textContent = l.context ? `How to say it: ${l.context}` : "";
    paintGames(); paintLines();
    take = await get(key(g, l)) || null;
    $("play").disabled = $("del").disabled = !take;
    drawWave(take ? await peaks(take) : null);
  }

  // ---- Recording -------------------------------------------------------------------------------------------------------
  let actx = null, stream = null, proc = null, src = null, chunks = [], recording = false, take = null, counting = false;
  async function mic() {
    if (stream) return stream;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    return stream;
  }
  const beep = (f, d = .12) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = f; g.gain.value = .12; o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + d); };
  async function toggleRec() {
    if (counting) return;
    if (recording) return stopRec();
    try { await mic(); } catch { return note("The browser didn't give the booth your microphone. Allow it in the address bar and try again."); }
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    await actx.resume();
    // Count in, Dub Off style
    counting = true;
    $("countdown").hidden = false;
    for (const n of ["3", "2", "1"]) { $("countdown").textContent = n; beep(660); await new Promise(r => setTimeout(r, 600)); }
    $("countdown").hidden = true; counting = false; beep(990, .08);
    // Raw PCM straight from the mic. ScriptProcessor is old but works everywhere and needs no extra worklet file.
    src = actx.createMediaStreamSource(stream);
    proc = actx.createScriptProcessor(4096, 1, 1);
    chunks = [];
    proc.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(d));
      let peak = 0; for (let i = 0; i < d.length; i += 8) peak = Math.max(peak, Math.abs(d[i]));
      $("meter").style.setProperty("--lvl", Math.min(1, peak * 1.4));
    };
    src.connect(proc); proc.connect(actx.destination);   // ScriptProcessor only runs while connected; it outputs silence
    recording = true;
    document.body.classList.add("on-air");
    $("rec").classList.add("live"); $("rec").querySelector("b").textContent = "Stop";
    note("Recording… press Space or Stop when you're done.");
  }
  async function stopRec() {
    recording = false;
    proc.disconnect(); src.disconnect(); proc.onaudioprocess = null;
    document.body.classList.remove("on-air");
    $("rec").classList.remove("live"); $("rec").querySelector("b").textContent = "Record";
    $("meter").style.setProperty("--lvl", 0);
    const pcm = trim(join(chunks), actx.sampleRate);
    if (pcm.length < actx.sampleRate * 0.2) return note("That take was empty. Try again.");
    const blob = wav(pcm, actx.sampleRate);
    const g = cur(), l = line();
    await put(key(g, l), blob);
    have.add(key(g, l));
    note(`Saved ${g.id}/${l.id}. Press → for the next line.`);
    paint();
  }
  const join = cs => { const n = cs.reduce((a, c) => a + c.length, 0), out = new Float32Array(n); let o = 0; for (const c of cs) { out.set(c, o); o += c.length; } return out; };
  // Cut the silence off both ends (keeping a little air), so the game doesn't wait half a second before you speak.
  function trim(p, rate) {
    const thr = 0.02, pad = Math.round(rate * 0.12);
    let a = 0, b = p.length - 1;
    while (a < b && Math.abs(p[a]) < thr) a++;
    while (b > a && Math.abs(p[b]) < thr) b--;
    return p.subarray(Math.max(0, a - pad), Math.min(p.length, b + pad));
  }
  // 16-bit PCM WAV, mono.
  function wav(p, rate) {
    const buf = new ArrayBuffer(44 + p.length * 2), v = new DataView(buf);
    const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, "RIFF"); v.setUint32(4, 36 + p.length * 2, true); s(8, "WAVE"); s(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, p.length * 2, true);
    for (let i = 0; i < p.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, p[i])) * 0x7fff, true);
    return new Blob([buf], { type: "audio/wav" });
  }

  // ---- Waveform --------------------------------------------------------------------------------------------------------
  async function peaks(blob) {   // read our own WAV back: 16-bit samples after the 44-byte header
    const v = new DataView(await blob.arrayBuffer()), n = (v.byteLength - 44) / 2, cols = 300, out = [];
    for (let c = 0; c < cols; c++) {
      let m = 0; const a = Math.floor(c * n / cols), b = Math.floor((c + 1) * n / cols);
      for (let i = a; i < b; i += 4) m = Math.max(m, Math.abs(v.getInt16(44 + i * 2, true)) / 0x7fff);
      out.push(m);
    }
    return out;
  }
  function drawWave(pk) {
    const c = $("wave"), x = c.getContext("2d"), W = c.width, H = c.height;
    x.clearRect(0, 0, W, H);
    x.fillStyle = "rgba(255,255,255,.06)"; x.fillRect(0, H / 2 - 1, W, 2);
    if (!pk) { x.fillStyle = "rgba(255,255,255,.35)"; x.font = "600 22px Manrope, sans-serif"; x.textAlign = "center"; x.fillText("No take yet", W / 2, H / 2 - 12); return; }
    x.fillStyle = "#e0554f";
    const w = W / pk.length;
    pk.forEach((p, i) => { const h = Math.max(2, p * (H - 16)); x.fillRect(i * w + 1, (H - h) / 2, w - 2, h); });
  }

  // ---- Play / delete / move ----------------------------------------------------------------------------------------------
  let player = null;
  function play() {
    if (!take) return;
    if (player) { player.pause(); player = null; return; }
    player = new Audio(URL.createObjectURL(take));
    player.onended = () => { player = null; };
    player.play();
  }
  async function remove() {
    const g = cur(), l = line();
    await del(key(g, l)); have.delete(key(g, l));
    note(`Deleted the take for ${l.id}.`); paint();
  }
  function move(d) {
    if (recording || counting) return;
    const g = cur(); li += d;
    if (li >= g.lines.length) { if (gi < games.length - 1) { gi++; li = 0; } else li = g.lines.length - 1; }
    if (li < 0) { if (gi > 0) { gi--; li = cur().lines.length - 1; } else li = 0; }
    paint();
  }
  const note = t => { $("note").textContent = t; };

  // ---- Zip (store only, no compression: WAVs don't shrink much anyway) ------------------------------------------------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function zip(files) {   // files: [{ name, blob }]
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const data = new Uint8Array(await f.blob.arrayBuffer()), name = new TextEncoder().encode(f.name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(h, name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(c, name);
      off += 30 + name.length + data.length;
    }
    const size = central.reduce((a, p) => a + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, end], { type: "application/zip" });
  }
  async function download(onlyThisGame) {
    const list = [];
    for (const g of onlyThisGame ? [cur()] : games) for (const l of g.lines) {
      if (!have.has(key(g, l))) continue;
      const b = await get(key(g, l)); if (b) list.push({ name: `${g.id}/${l.id}.wav`, blob: b });
    }
    if (!list.length) return note("Nothing recorded yet.");
    save(await zip(list), onlyThisGame ? `ace-voice-${cur().id}.zip` : "ace-voice-lines.zip");
    note(`Downloaded ${list.length} take${list.length === 1 ? "" : "s"}.`);
  }
  function save(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  function script() {
    const t = games.map(g => `== ${g.name} ==\n\n` + g.lines.map(l => `[${l.id}]  (${l.context || ""})\n${l.text}\n`).join("\n")).join("\n\n");
    save(new Blob([t], { type: "text/plain" }), "ace-voice-script.txt");
  }

  // ---- Wiring ---------------------------------------------------------------------------------------------------------
  $("rec").addEventListener("click", toggleRec);
  $("play").addEventListener("click", play);
  $("del").addEventListener("click", remove);
  $("prev").addEventListener("click", () => move(-1));
  $("next").addEventListener("click", () => move(1));
  $("zipAll").addEventListener("click", () => download(false));
  $("zipGame").addEventListener("click", () => download(true));
  $("script").addEventListener("click", script);
  addEventListener("keydown", e => {
    if (e.target.closest("input, textarea")) return;
    if (e.code === "Space") { e.preventDefault(); toggleRec(); }
    else if (e.key === "ArrowRight") move(1);
    else if (e.key === "ArrowLeft") move(-1);
    else if (e.key.toLowerCase() === "p") play();
  });
  findGames().then(paint).catch(() => note("Couldn't read the scripts. Refresh to try again."));
})();
