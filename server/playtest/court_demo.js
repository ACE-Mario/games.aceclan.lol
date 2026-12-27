// Browser check of Kangaroo Court's animated How to play (party/court/demo.js + demo3d.js): open the lobby, then
//   1. every scene's captions still match its line in voice/howto.json, and its cues fit inside the recording,
//   2. jump to several moments of every scene (the debug hook steps the 3D there) and screenshot each one,
//   3. the real flow: Listen starts the demo in sync, a chapter button jumps, Stop stops both, the last chapter ends
//      on the end card, and with voice lines off it plays on its own clock.
// Reports page errors. Look at the screenshots too: a camera shot can be "working" and still be blocked by someone.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/court_demo.js [--quick]      (screenshots in /tmp/court-demo, SHOTDIR=... to change)
const { chromium } = require("playwright");
const fs = require("fs");
const BASE = process.env.ACE_BASE || "http://localhost:5050";
const OUT = process.env.SHOTDIR || "/tmp/court-demo"; fs.mkdirSync(OUT, { recursive: true });
const QUICK = process.argv.includes("--quick");
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { localStorage.setItem("ace-name", "Ann"); localStorage.setItem("ace-court-debug", "1"); localStorage.removeItem("ace-voice"); });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", e => errs.push("pageerror: " + e.message));
  p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.push("console: " + m.text().slice(0, 300)); });
  const fail = msg => { errs.push(msg); console.log("FAIL", msg); };
  await p.goto(`${BASE}/party/court/`);
  await p.waitForSelector("#createBtn", { timeout: 15000 });
  await p.click("#createBtn");
  await p.waitForSelector(".kc-lobby .kc-demo", { timeout: 15000 });
  const demo = await p.$(".kc-lobby .kc-demo");
  await demo.scrollIntoViewIfNeeded();

  // 1. captions and cue times against howto.json
  const problems = await p.evaluate(async () => {
    const out = [], D = window.__courtDemo;
    const lines = await AceVoice.lines("court", "howto");
    const squash = t => String(t).toLowerCase().replace(/[^a-z]/g, "");
    for (const sc of D.SCENES) {
      const ln = lines.find(l => l.id === sc.id);
      if (!ln) { out.push(`${sc.id}: not in howto.json`); continue; }
      if (squash(sc.subs.map(s => s[1]).join(" ")) !== squash(ln.text)) out.push(`${sc.id}: captions don't match howto.json`);
      if (sc.cues.some(([t]) => t > sc.secs)) out.push(`${sc.id}: a cue is after the end of the line`);
    }
    for (const l of lines) if (!D.SCENES.some(s => s.id === l.id)) out.push(`${l.id}: no scene for this line`);
    return out;
  });
  problems.forEach(fail);

  // 2. moments of every scene
  const n = await p.evaluate(() => window.__courtDemo.SCENES.length);
  for (let i = 0; i < n; i++) {
    const secs = await p.evaluate(i => window.__courtDemo.SCENES[i].secs, i);
    const times = QUICK ? [secs * 0.6] : [0.5, secs * 0.35, secs * 0.65, secs - 0.6];
    for (const t of times) {
      await p.evaluate(([i, t]) => window.__courtDemo.at(i, t), [i, t]);
      await sleep(300);
      await demo.screenshot({ path: `${OUT}/${String(i + 1).padStart(2, "0")}-${t.toFixed(1)}s.jpg`, type: "jpeg", quality: 70 });
    }
  }
  console.log(`shots of ${n} scenes in ${OUT}`);

  // 3. the flow with the voice
  const state = () => p.evaluate(() => ({ mode: window.__courtDemo.st.mode, i: window.__courtDemo.st.i, listen: document.querySelector(".kc-lobby .listen")?.textContent || "" }));
  const listen = await p.waitForSelector(".kc-lobby .listen", { timeout: 10000 }).catch(() => null);
  if (listen) {
    await listen.click(); await sleep(4000);
    let s = await state();
    if (s.mode !== "voice" || s.i !== 0) fail(`Listen didn't start the demo: ${JSON.stringify(s)}`);
    await p.click('[data-ch="4"]'); await sleep(2500);
    s = await state();
    if (s.mode !== "voice" || s.i !== 4) fail(`chapter 5 didn't jump: ${JSON.stringify(s)}`);
    await p.click(".kc-demo-pp"); await sleep(600);
    s = await state();
    if (s.mode !== "paused" || !/Listen/.test(s.listen)) fail(`Stop didn't stop both: ${JSON.stringify(s)}`);
    if (!QUICK) {
      await p.click(`[data-ch="${n - 1}"]`); await sleep(17000);
      s = await state();
      if (s.mode !== "ended" || !(await p.isVisible(".kc-demo-end"))) fail(`the last line didn't end on the end card: ${JSON.stringify(s)}`);
    }
  } else console.log("no Listen button (no recordings): skipped the voice flow");
  await p.evaluate(() => AceVoice.setEnabled(false));
  await p.click(".kc-demo-pp"); await sleep(1500);
  const s = await state();
  if (s.mode !== "silent") fail(`with voice lines off it didn't play on its own: ${JSON.stringify(s)}`);
  await p.evaluate(() => AceVoice.setEnabled(true));

  await browser.close();
  if (errs.length) { console.log(errs.join("\n")); process.exit(1); }
  console.log("court demo OK");
})().catch(e => { console.error(e); process.exit(1); });
