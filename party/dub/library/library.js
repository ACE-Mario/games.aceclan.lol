// ACE Dub Off clip library, shown inside Jerry (/dub_clips). The boss can see every clan clip, watch it, rename it,
// hide it from the games, fix its lines (timing and words) and delete it.
//
//   mountLibrary(el, api)
//     api.list()               -> { clips: [meta] }            every clip, hidden ones too
//     api.save(body)           -> { ok, clip } | { error }     body: { id, title?, hidden?, lines? }
//     api.remove(id)           -> { ok } | { error }
//     api.video(meta)          -> URL of the clip's video (uploaded clips; YouTube clips play in YouTube's player)
//     api.engine               -> URL of dub/engine.js (measures the original voice when line timings change)
//
// Saving lines re-measures each line's original voice (loudness and pitch) from the video's sound, the same way the
// uploader does, so the games keep scoring takes against the right moment.

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function loadScript(src) {
  if (window.DubEngine) return Promise.resolve();
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error("couldn't load " + src));
    document.head.appendChild(s);
  });
}

export async function mountLibrary(el, api) {
  await loadScript(api.engine);
  const E = window.DubEngine;
  el.classList.add("lib");
  el.innerHTML = `
    <header class="lib-top"><h1>Dub Off clips</h1><input id="libFind" type="search" placeholder="Find a clip">
      <span id="libCount" class="muted"></span></header>
    <div class="lib-body">
      <ul id="libList" class="lib-list"></ul>
      <section id="libEdit" class="lib-edit"><p class="muted big">Pick a clip on the left.</p></section>
    </div>
    <div id="libToast" class="lib-toast" hidden></div>`;
  let clips = [], cur = null, filter = "";
  const $ = id => el.querySelector("#" + id);
  const toast = (t, bad) => {
    const b = $("libToast");
    b.textContent = t; b.className = "lib-toast" + (bad ? " bad" : ""); b.hidden = false;
    clearTimeout(b.t); b.t = setTimeout(() => { b.hidden = true; }, 3500);
  };
  $("libFind").addEventListener("input", e => { filter = e.target.value.trim().toLowerCase(); renderList(); });

  async function refresh(keep) {
    const d = await api.list();
    if (!d || d.error) { $("libList").innerHTML = `<li class="muted">${esc((d && d.error) || "Couldn't reach the games server. Is it running?")}</li>`; return; }
    clips = d.clips || [];
    renderList();
    if (keep) { const c = clips.find(x => x.id === keep); if (c) open(c); else close(); }
  }
  function renderList() {
    const ul = $("libList");
    const shown = clips.filter(c => !filter || (c.title + " " + (c.byName || "")).toLowerCase().includes(filter));
    $("libCount").textContent = `${clips.length} clip${clips.length === 1 ? "" : "s"} · ${clips.filter(c => c.hidden).length} hidden`;
    ul.innerHTML = shown.length ? "" : `<li class="muted">${clips.length ? "No clip matches." : "No clips yet. Upload one in a Dub Off lobby."}</li>`;
    for (const c of shown) {
      const li = document.createElement("li");
      li.className = "lib-item" + (cur && cur.id === c.id ? " on" : "") + (c.hidden ? " hid" : "");
      li.innerHTML = `<b>${esc(c.title)}</b><small>${esc(c.byName || "someone")} · ${Math.round(c.dur)}s · ${c.lines.length} line${c.lines.length === 1 ? "" : "s"}${c.yt ? " · YouTube" : ""}${c.hidden ? ' · <i class="tag">Hidden</i>' : ""}</small>`;
      li.addEventListener("click", () => open(c));
      ul.appendChild(li);
    }
  }
  function close() { cur = null; $("libEdit").innerHTML = `<p class="muted big">Pick a clip on the left.</p>`; renderList(); }

  // ---- One clip -------------------------------------------------------------------------------------------------
  let pcm = null, feat = null, sel = -1, lines = [], dirty = false, stopT = 0, leaving = null, ytPlayer = null, ytTimer = 0;
  function open(c) {
    if (dirty && cur && cur.id !== c.id && leaving !== c.id) {
      leaving = c.id;
      toast("This clip has changes that aren't saved. Click the other clip again to drop them.", true);
      return;
    }
    leaving = null;
    cur = c; dirty = false; sel = -1; pcm = null; feat = null;
    lines = c.lines.map(l => ({ t: l.t, d: l.d, text: l.text || "", ref: l.ref, tone: l.tone, moved: false }));
    renderList();
    const box = $("libEdit");
    box.innerHTML = `
      <div class="lib-row"><label class="lib-f grow">Title <input id="libTitle" maxlength="40" value="${esc(c.title)}"></label>
        <label class="lib-switch"><input id="libShow" type="checkbox" ${c.hidden ? "" : "checked"}> In games</label></div>
      <p class="muted small">Uploaded by ${esc(c.byName || "someone")}${c.added ? " on " + new Date(c.added * 1000).toLocaleDateString() : ""} · ${c.dur.toFixed(1)} seconds · id ${esc(c.id)}</p>
      ${c.yt ? `<p class="muted small">YouTube: <a href="https://www.youtube.com/watch?v=${esc(c.yt.v)}&t=${Math.floor(c.yt.start)}" target="_blank" rel="noopener">${esc(c.yt.v)}</a>, ${c.yt.start.toFixed(1)}s to ${c.yt.end.toFixed(1)}s. Lines are scored on timing and the delivery you pick.</p>
        <div id="libYT" class="lib-video lib-yt"></div>` : `<video id="libVideo" class="lib-video" playsinline controls preload="auto" src="${esc(api.video(c))}"></video>`}
      <canvas id="libWave" class="lib-wave" width="1200" height="120"></canvas>
      <p class="muted small">Drag a line's edges on the waveform to fit the voice. Click the waveform to jump there.</p>
      <ol id="libLines" class="lib-lines"></ol>
      <div class="lib-row"><button id="libAdd" class="lib-btn" type="button">+ Add a line at the video's position</button></div>
      <div class="lib-row end">
        <button id="libDel" class="lib-btn danger" type="button">Delete clip</button>
        <span class="grow"></span>
        <button id="libSave" class="lib-btn primary" type="button">Save changes</button>
      </div>
      <p id="libNote" class="muted small"></p>`;
    let v = $("libVideo");
    const wave = $("libWave");
    const note = t => { $("libNote").textContent = t; };
    const touch = () => { dirty = true; note("Not saved yet."); };
    $("libTitle").addEventListener("input", touch);
    $("libShow").addEventListener("change", async e => {
      const r = await api.save({ id: c.id, hidden: !e.target.checked });
      if (r && r.ok) { Object.assign(c, { hidden: !!r.clip.hidden }); renderList(); toast(r.clip.hidden ? "Hidden: it won't come up in games." : "Back in the games."); }
      else { e.target.checked = !e.target.checked; toast((r && r.error) || "Couldn't change that.", true); }
    });
    // The sound, for the waveform and for measuring the voice again.
    if (c.yt) {
      if (ytPlayer) ytPlayer.pause();
      ytPlayer = new E.YTClip($("libYT"));
      v = ytPlayer;
      note("Loading YouTube…");
      ytPlayer.load(c.yt.v, c.yt.start, c.yt.end, { controls: true }).then(() => { if (cur === c) { note(""); ytPlayer.currentTime = 0; } })
        .catch(err => { if (cur === c) note(err && err.message === "noembed" ? "That YouTube video no longer lets other sites play it." : err && err.message === "gone" ? "That YouTube video has gone (private or taken down)." : "YouTube's player didn't load."); });
      clearInterval(ytTimer);
      ytTimer = setInterval(() => {
        if (cur !== c || !wave.isConnected) { clearInterval(ytTimer); return; }
        if (!ytPlayer.paused && ytPlayer.currentTime > c.dur + 0.15) ytPlayer.pause();
        draw();
      }, 120);
    } else {
    note("Loading the sound…");
    fetch(api.video(c)).then(r => r.arrayBuffer()).then(buf => E.audio().decodeAudioData(buf)).then(ab => {
      const mono = new Float32Array(ab.length);
      for (let ch = 0; ch < ab.numberOfChannels; ch++) {
        const d = ab.getChannelData(ch);
        for (let i = 0; i < d.length; i++) mono[i] += d[i] / ab.numberOfChannels;
      }
      if (cur !== c) return;
      pcm = E.resample(mono, ab.sampleRate, E.RATE);
      feat = E.analyze(E.resample(pcm, E.RATE, 11025), 11025);
      note(""); draw();
    }).catch(() => { if (cur === c) note("Couldn't read this video's sound here. You can still rename, hide or delete it, and fix the words."); });
    }
    const dur = c.dur;
    function draw() {
      const g = wave.getContext("2d"), Wd = wave.width, Hd = wave.height, x = t => t / dur * Wd;
      g.fillStyle = "#13111e"; g.fillRect(0, 0, Wd, Hd);
      if (feat) {
        g.fillStyle = "#5eb3f2";
        const peak = Math.max(...feat.db);
        for (let i = 0; i < feat.n; i++) {
          const h = Math.max(1, (feat.db[i] - (peak - 50)) / 50 * Hd * 0.9);
          g.fillRect(i / feat.n * Wd, (Hd - h) / 2, Math.max(1, Wd / feat.n), h);
        }
      }
      lines.forEach((l, i) => {
        g.fillStyle = i === sel ? "rgba(255,210,63,.33)" : "rgba(167,139,250,.28)";
        g.fillRect(x(l.t), 0, x(l.d), Hd);
        g.fillStyle = i === sel ? "#ffd23f" : "#a78bfa";
        g.fillRect(x(l.t) - 2, 0, 4, Hd); g.fillRect(x(l.t + l.d) - 2, 0, 4, Hd);
        g.font = "700 16px Rajdhani, sans-serif"; g.fillText(String(i + 1), x(l.t) + 6, 18);
      });
      g.fillStyle = "#ff4655"; g.fillRect(x(v.currentTime || 0) - 1, 0, 2, Hd);
    }
    if (!c.yt) v.addEventListener("timeupdate", draw);
    let drag = null;
    const tAt = e => { const r = wave.getBoundingClientRect(); return Math.max(0, Math.min(dur, (e.clientX - r.left) / r.width * dur)); };
    wave.addEventListener("pointerdown", e => {
      const t = tAt(e), near = 0.012 * dur + 0.05;
      drag = null;
      lines.forEach((l, i) => {
        if (Math.abs(t - l.t) < near) drag = { i, edge: "a" };
        else if (Math.abs(t - (l.t + l.d)) < near) drag = { i, edge: "b" };
      });
      if (drag) { sel = drag.i; wave.setPointerCapture(e.pointerId); }
      else { v.currentTime = t; sel = lines.findIndex(l => t >= l.t && t <= l.t + l.d); }
      draw(); list();
    });
    wave.addEventListener("pointermove", e => {
      if (!drag) return;
      const l = lines[drag.i], t = tAt(e);
      if (drag.edge === "a") { const endT = l.t + l.d; l.t = Math.min(t, endT - 0.4); l.d = endT - l.t; }
      else l.d = Math.max(0.4, Math.min(10, t - l.t, dur - l.t));
      l.moved = true;
      draw();
    });
    wave.addEventListener("pointerup", () => { if (drag) { lines.sort((a, b) => a.t - b.t); drag = null; touch(); list(); draw(); } });
    function list() {
      const ol = $("libLines");
      ol.innerHTML = "";
      lines.forEach((l, i) => {
        const li = document.createElement("li");
        li.className = i === sel ? "sel" : "";
        li.innerHTML = `<span class="n">${i + 1}</span><span class="tm">${l.t.toFixed(1)}–${(l.t + l.d).toFixed(1)}s</span>
          <input maxlength="90" placeholder="What's said (shows as a subtitle)" value="${esc(l.text)}">
          ${c.yt ? `<select title="How it's said">${Object.entries(E.TONES).map(([k, x]) => `<option value="${k}" ${k === (l.tone || "normal") ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>` : ""}
          <button class="lib-btn icon" type="button" title="Play this line">▶</button><button class="lib-btn icon" type="button" title="Remove this line">✕</button>`;
        li.querySelector("input").addEventListener("input", e => { l.text = e.target.value; touch(); });
        const toneSel = li.querySelector("select");
        if (toneSel) toneSel.addEventListener("change", e => { l.tone = e.target.value; touch(); });
        const [playB, delB] = li.querySelectorAll("button");
        playB.addEventListener("click", () => {
          sel = i; draw();
          v.currentTime = Math.max(0, l.t - 0.3); v.play();
          clearTimeout(stopT); stopT = setTimeout(() => v.pause(), (l.d + 0.6) * 1000);
        });
        delB.addEventListener("click", () => {
          if (lines.length <= 1) return note("A clip needs at least one line. Delete the clip instead.");
          lines.splice(i, 1); sel = -1; touch(); list(); draw();
        });
        ol.appendChild(li);
      });
    }
    $("libAdd").addEventListener("click", () => {
      if (lines.length >= 12) return note("12 lines is the most a clip can have.");
      if (!pcm && !c.yt) return note("Wait for the sound to load first.");
      const t = Math.min(Math.max(0, v.currentTime || 0), Math.max(0, dur - 1));
      lines.push({ t: +t.toFixed(2), d: Math.min(2, dur - t), text: "", tone: c.yt ? "normal" : undefined, moved: true });
      lines.sort((a, b) => a.t - b.t);
      sel = lines.findIndex(l => Math.abs(l.t - t) < 0.01);
      touch(); list(); draw();
    });
    $("libSave").addEventListener("click", async () => {
      if (lines.some(l => l.moved) && !pcm && !c.yt) return note("Wait for the sound to load, so the moved lines can be measured.");
      const btn = $("libSave");
      btn.disabled = true;
      const out = lines.map(l => ({ t: +l.t.toFixed(2), d: +l.d.toFixed(2), text: l.text.trim(),
        ref: c.yt ? null : pcm ? E.reference(pcm, E.RATE, l.t, l.d) : l.ref, tone: l.tone }));
      const r = await api.save({ id: c.id, title: $("libTitle").value.trim(), lines: out });
      btn.disabled = false;
      if (r && r.ok) {
        Object.assign(c, r.clip);
        lines = c.lines.map(l => ({ t: l.t, d: l.d, text: l.text || "", ref: l.ref, tone: l.tone, moved: false }));
        dirty = false; note(""); list(); draw(); renderList();
        toast("Saved. The next round that picks this clip uses it.");
      } else note((r && r.error) || "Couldn't save.");
    });
    $("libDel").addEventListener("click", async () => {
      const b = $("libDel");
      if (!b.dataset.sure) {
        b.dataset.sure = "1"; b.textContent = "Click again to delete it for good";
        setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = "Delete clip"; } }, 4000);
        return;
      }
      const r = await api.remove(c.id);
      if (r && r.ok) { toast(`Deleted ${c.title}.`); dirty = false; cur = null; await refresh(); close(); }
      else toast((r && r.error) || "Couldn't delete it.", true);
    });
    list(); draw();
  }
  await refresh();
}
