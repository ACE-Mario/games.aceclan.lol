// The paper for ACE Relay: draws Sketch & Guess style strokes on a 1000 x 750 canvas.
// A stroke is { c: "#rrggbb", w: width, p: [x, y, x, y, ...] } or a paint-bucket fill { c, fill: true, p: [x, y] }.
//
//   const pad = AcePad.make(canvas);   pad.set(strokes); pad.add(stroke); pad.extend(from); pad.replay(strokes, ms)
//   AcePad.picture(strokes, width)     // a PNG data URL of a drawing (cached), for thumbnails and the album
window.AcePad = (() => {
  "use strict";
  const W = 1000, H = 750;

  function paper(ctx) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
  }
  // Part of a line: points from index a (inclusive, in numbers) to b (exclusive).
  function line(ctx, st, a = 0, b = st.p.length) {
    const p = st.p;
    ctx.strokeStyle = st.c;
    ctx.fillStyle = st.c;
    ctx.lineWidth = st.w;
    ctx.lineCap = ctx.lineJoin = "round";
    if (p.length === 2) {                                 // a single tap: a dot
      ctx.beginPath();
      ctx.arc(p[0], p[1], st.w / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const start = Math.max(0, a - 2);
    if (b - start < 4) return;
    ctx.beginPath();
    ctx.moveTo(p[start], p[start + 1]);
    for (let i = start + 2; i < b; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
  }
  // Paint bucket: fill the area of (about) the same colour around the point.
  function fill(ctx, x, y, hex) {
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    const sx = Math.min(W - 1, x), sy = Math.min(H - 1, y);
    const at = (sy * W + sx) * 4;
    const t = [d[at], d[at + 1], d[at + 2]];
    const c = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    if (Math.abs(t[0] - c[0]) + Math.abs(t[1] - c[1]) + Math.abs(t[2] - c[2]) < 8) return;
    const same = i => Math.abs(d[i] - t[0]) + Math.abs(d[i + 1] - t[1]) + Math.abs(d[i + 2] - t[2]) < 90;
    const seen = new Uint8Array(W * H), stack = [sy * W + sx];
    while (stack.length) {
      const n = stack.pop();
      if (seen[n]) continue;
      seen[n] = 1;
      const i = n * 4;
      if (!same(i)) continue;
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
      const px = n % W;
      if (px > 0) stack.push(n - 1);
      if (px < W - 1) stack.push(n + 1);
      if (n >= W) stack.push(n - W);
      if (n < W * (H - 1)) stack.push(n + W);
    }
    ctx.putImageData(img, 0, 0);
  }
  // Line, box or oval from one corner to the other ("f" in front: solid).
  function shape(ctx, st) {
    const [x1, y1, x2, y2] = st.p, solid = st.sh[0] === "f", kind = solid ? st.sh.slice(1) : st.sh;
    ctx.strokeStyle = ctx.fillStyle = st.c;
    ctx.lineWidth = st.w;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath();
    if (kind === "line") { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); return; }
    if (kind === "rect") ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    else ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(1, Math.abs(x2 - x1) / 2), Math.max(1, Math.abs(y2 - y1) / 2), 0, 0, Math.PI * 2);
    if (solid) ctx.fill(); else ctx.stroke();
  }
  function one(ctx, st) {
    if (st.sh) shape(ctx, st);
    else if (st.fill) fill(ctx, st.p[0], st.p[1], st.c);
    else line(ctx, st);
  }
  function all(ctx, strokes) {
    paper(ctx);
    (strokes || []).forEach(st => one(ctx, st));
  }

  function make(canvas) {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    let anim = 0;
    const stop = () => { cancelAnimationFrame(anim); anim = 0; };
    paper(ctx);
    return {
      ctx, canvas,
      set(strokes) { stop(); all(ctx, strokes); },
      add(st) { one(ctx, st); },
      extend(st, from) { line(ctx, st, from); },
      shape(st) { shape(ctx, st); },
      stop,
      get playing() { return !!anim; },
      // Draw the strokes again from nothing over about `ms`, the way they were drawn.
      replay(strokes, ms = 3000, done) {
        stop();
        paper(ctx);
        strokes = strokes || [];
        const total = strokes.reduce((n, st) => n + (st.fill || st.sh ? 40 : Math.max(2, st.p.length / 2)), 0);
        if (!total) { if (done) done(); return; }
        let si = 0, pi = 0, budget = 0, last = performance.now();
        const step = now => {
          budget += (now - last) / ms * total;
          last = now;
          while (budget > 0 && si < strokes.length) {
            const st = strokes[si];
            if (st.fill || st.sh) { one(ctx, st); budget -= 40; si++; pi = 0; continue; }
            const n = st.p.length / 2;
            const take = Math.min(n - pi, Math.max(1, Math.floor(budget)));
            const from = pi * 2;
            pi += take;
            budget -= take;
            if (st.p.length === 2) line(ctx, st);
            else line(ctx, st, from, pi * 2);
            if (pi >= n) { si++; pi = 0; }
          }
          if (si < strokes.length) anim = requestAnimationFrame(step);
          else { anim = 0; if (done) done(); }
        };
        anim = requestAnimationFrame(step);
      },
    };
  }

  // Thumbnails: draw at full size once, then shrink to a PNG.
  const cache = new Map();
  let big = null;
  function picture(strokes, width = 400) {
    strokes = strokes || [];
    const key = width + "|" + strokes.length + "|" + strokes.reduce((n, st) => n + st.p.length, 0) + "|" +
      strokes.slice(0, 6).map(st => st.c + st.p.slice(0, 4).join(",")).join(";") + "|" +
      (strokes.length ? strokes[strokes.length - 1].p.slice(-4).join(",") : "");
    if (cache.has(key)) return cache.get(key);
    if (!big) { big = document.createElement("canvas"); big.width = W; big.height = H; }
    const bctx = big.getContext("2d", { willReadFrequently: true });
    all(bctx, strokes);
    const small = document.createElement("canvas");
    small.width = width;
    small.height = Math.round(width * H / W);
    const sctx = small.getContext("2d");
    sctx.imageSmoothingQuality = "high";
    sctx.drawImage(big, 0, 0, small.width, small.height);
    const url = small.toDataURL("image/png");
    if (cache.size > 300) cache.clear();
    cache.set(key, url);
    return url;
  }

  return { W, H, make, picture, draw: all };
})();
