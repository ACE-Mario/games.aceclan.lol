// Read the Room voice booth: record every host line in lines.json and save them with the file names the game looks
// for (voice/<id>.<ext>, see voice.js). Everything happens in this tab: nothing is uploaded.
(() => {
  "use strict";
  const $ = sel => document.querySelector(sel);
  const takes = new Map();      // id -> { blob, url, ext } for lines recorded in this tab
  const onSite = new Set();     // ids that already have a file in this folder
  let lines = [];
  let here = 0;                 // index of the line the keys work on
  let rec = null;               // { id, recorder, chunks } while recording
  let stream = null;            // the microphone, asked for on the first Record press

  // The best format this browser can record. Firefox records ogg; Chrome/Edge record webm (both Opus voice).
  const FORMATS = [["audio/ogg;codecs=opus", "ogg"], ["audio/webm;codecs=opus", "webm"], ["audio/webm", "webm"], ["audio/mp4", "m4a"]];
  const format = FORMATS.find(([m]) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || [null, "webm"];

  fetch("lines.json", { cache: "no-cache" }).then(r => r.json()).then(async l => {
    lines = l;
    draw();
    // Which lines already have a file here (the game would play them). Checked quietly in the background.
    for (const line of lines) {
      for (const ext of ["ogg", "webm", "m4a", "mp3"]) {
        const r = await fetch(`${line.id}.${ext}`, { method: "HEAD", cache: "no-cache" }).catch(() => null);
        if (r && r.ok) { onSite.add(line.id); break; }
      }
    }
    draw();
  });

  // ---- Drawing ----------------------------------------------------------------------------------------------
  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
      else if (k === "class") e.className = v;
      else if (v != null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids) if (kid != null) e.append(kid);   // text is always plain text
    return e;
  }

  function draw() {
    const box = $("#lines");
    box.replaceChildren();
    const only = $("#onlyMissing").checked;
    let lastGroup = null;
    lines.forEach((line, i) => {
      if (only && onSite.has(line.id) && !takes.has(line.id)) return;
      const g = line.id.replace(/_\d+$/, "");
      if (g !== lastGroup) {                     // a heading per group, with when the game plays it
        lastGroup = g;
        box.append(el("h2", { class: "group" }, g.replace(/_/g, " ")), el("p", { class: "group-ctx" }, line.context));
      }
      const take = takes.get(line.id);
      const recording = rec && rec.id === line.id;
      const cls = ["line", i === here && "here", take && "done", !take && onSite.has(line.id) && "has-file", recording && "rec"];
      box.append(el("div", { class: cls.filter(Boolean).join(" "), id: "line-" + i, on: { click: () => { here = i; mark(); } } },
        el("div", { class: "say" }, line.text),
        el("div", { class: "id" }, line.id + (take ? " · recorded" : onSite.has(line.id) ? " · file already in the game" : "")),
        el("div", { class: "btns" },
          el("button", { type: "button", class: "btn rec-btn", on: { click: e => { e.stopPropagation(); here = i; toggle(line.id); } } },
            recording ? "Stop" : take ? "Redo" : "Record"),
          el("button", { type: "button", class: "btn", disabled: !take && !onSite.has(line.id),
            on: { click: e => { e.stopPropagation(); play(line.id); } } }, "Play"))));
    });
    $("#saveAll").textContent = `Save all (${takes.size})`;
    $("#saveAll").disabled = !takes.size;
    $("#count").textContent = `${takes.size} recorded here · ${onSite.size} already in the game · ${lines.length} lines`;
  }

  // Move the highlight without redrawing everything (and keep the line in view).
  function mark() {
    document.querySelectorAll(".line.here").forEach(n => n.classList.remove("here"));
    const n = document.getElementById("line-" + here);
    if (n) { n.classList.add("here"); n.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  }

  // ---- Recording --------------------------------------------------------------------------------------------
  async function toggle(id) {
    if (rec) { rec.recorder.stop(); return; }   // a second press (on any line) stops the take
    try {
      // Plain voice: echo cancelling on, but no automatic gain/noise games that make it sound like a phone call.
      stream = stream || await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
    } catch (err) {
      const note = $("#micNote");
      note.hidden = false;
      note.textContent = "The microphone didn't open: " + err.message + ". Allow the mic for this page and try again.";
      return;
    }
    const chunks = [];
    const recorder = new MediaRecorder(stream, format[0] ? { mimeType: format[0] } : {});
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: recorder.mimeType || format[0] || "audio/webm" });
      const old = takes.get(id);
      if (old) URL.revokeObjectURL(old.url);
      takes.set(id, { blob, url: URL.createObjectURL(blob), ext: format[1] });
      rec = null;
      draw();
    };
    rec = { id, recorder, chunks };
    recorder.start();
    draw();
  }

  let player = null;
  function play(id) {
    if (player) player.pause();
    const take = takes.get(id);
    if (take) { player = new Audio(take.url); player.play(); return; }
    // a file already in the game: try each type
    const tries = ["ogg", "webm", "m4a", "mp3"].map(e => `${id}.${e}`);
    const next = () => { const u = tries.shift(); if (!u) return; player = new Audio(u); player.onerror = next; player.play().catch(() => {}); };
    next();
  }

  // ---- Saving: one download per line, named <id>.<ext> --------------------------------------------------------
  $("#saveAll").addEventListener("click", async () => {
    for (const [id, take] of takes) {
      const a = el("a", { href: take.url, download: `${id}.${take.ext}` });
      document.body.append(a);
      a.click();
      a.remove();
      await new Promise(r => setTimeout(r, 250));   // browsers drop downloads fired all at once
    }
  });
  $("#onlyMissing").addEventListener("change", draw);
  window.addEventListener("beforeunload", e => { if (takes.size) { e.preventDefault(); e.returnValue = ""; } });

  // ---- Keys ----------------------------------------------------------------------------------------------------
  document.addEventListener("keydown", e => {
    if (!lines.length || e.target.matches("input, textarea")) return;
    if (e.key === " ") { e.preventDefault(); toggle(lines[here].id); }
    else if (e.key === "Enter") { e.preventDefault(); play(lines[here].id); }
    else if (e.key === "ArrowDown") { e.preventDefault(); here = Math.min(lines.length - 1, here + 1); mark(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); here = Math.max(0, here - 1); mark(); }
  });
})();
