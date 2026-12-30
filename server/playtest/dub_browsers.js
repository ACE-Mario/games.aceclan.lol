// ACE Dub Off end to end in two real browsers with a fake mic (a wobbling tone that goes on and off like talking).
// Ann records the whole scene in one take, Bo records line by line with the R key; both press I'm done; during the
// premiere both react; both vote; the game ends with awards. Fails on page errors, takes that hang, a missing tip,
// reactions the server didn't count, or no awards.
//
//   python server/server.py --local            # in another terminal (ACE_DUB_DIR=/tmp/x keeps takes out of server/saved)
//   node server/playtest/dub_browsers.js [screenshot folder]
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/party/dub/";
const OUT = process.argv[2] || "";
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The fake mic: 48 kHz mono WAV, a 160 Hz voice wobbling 30 Hz either way, on for 2.6 s then off for 1.4 s, a minute long.
function fakeVoice() {
  const rate = 48000, n = rate * 60, data = Buffer.alloc(44 + n * 2);
  data.write("RIFF", 0); data.writeUInt32LE(36 + n * 2, 4); data.write("WAVEfmt ", 8); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(n * 2, 40);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, on = (t % 4) < 2.6 ? 1 : 0;
    ph += 2 * Math.PI * (160 + 30 * Math.sin(2 * Math.PI * 0.7 * t)) / rate;
    data.writeInt16LE(Math.round(on * 0.4 * Math.sin(ph) * 32767), 44 + i * 2);
  }
  const file = path.join(os.tmpdir(), "ace-dub-fake-voice.wav");
  fs.writeFileSync(file, data);
  return file;
}

(async () => {
  const wav = fakeVoice();
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${wav}`, "--autoplay-policy=no-user-gesture-required"] });
  const errs = [], pages = [];
  const fail = msg => { errs.push(msg); };
  const shot = async (p, name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: path.join(OUT, name + ".png") }); } };
  for (const n of ["Ann", "Bo"]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); window.confirm = () => true; }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => fail(`${n} page error: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load/.test(m.text())) fail(`${n} console: ${m.text().slice(0, 200)}`); });
    pages.push(p);
  }
  const [A, B] = pages;
  const st = p => p.evaluate(() => AceRoom.__state());
  // A take is over when the ON AIR light is off and the Record buttons work again.
  const idle = p => p.waitForFunction(() => !document.body.classList.contains("on-air") && !document.querySelector("[data-rec][disabled]"), null, { timeout: 45000 });
  try {
    await A.goto(BASE);
    await A.waitForSelector("#createBtn");
    for (const [k, v] of Object.entries({ rounds: "1", length: "scene", time: "180", script: "orig" }))
      await A.$eval(`#startView [data-opt="${k}"]`, (s, v) => { if (s.tagName === "SELECT") s.value = v; }, v).catch(() => {});
    await A.click("#createBtn");
    await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
    const code = await A.textContent("#roomCode");
    await B.goto(BASE + "?room=" + code); await sleep(1200);
    for (const p of pages) { const s = await p.$("#seatBtns button:not([disabled])"); if (s) await s.click().catch(() => {}); await sleep(400); }
    await sleep(600);
    await A.click("#startGame");
    for (const p of pages) await p.waitForSelector("[data-rec]", { timeout: 25000 });
    const lines = (await A.$$("[data-rec]")).length;
    // Ann: the whole scene in one take
    await A.click("#runBtn");
    await sleep(2500); await shot(A, "1-one-take");
    await idle(A); await sleep(500); await shot(A, "2-one-take-scores");
    const recorded = await A.$$eval(".line-row.has", x => x.length);
    if (recorded !== lines) fail(`one take recorded ${recorded} of ${lines} lines`);
    const tips = await A.$$eval(".row-tip, .score-pop .tip-line", x => x.length);
    if (!tips) fail("no coaching tip after the one take (the fake voice can't be perfect)");
    // Bo: line by line with the R key
    for (let i = 0; i < lines; i++) { await B.keyboard.press("r"); await sleep(400); await idle(B); await sleep(300); }
    if ((await B.$$eval(".line-row.has", x => x.length)) !== lines) fail("the R key didn't record every line");
    // wait for every upload, then both are done
    await sleep(1500);
    for (const p of pages) {
      await p.waitForFunction(n => (AceRoom.__state().taken || {})[AceRoom.__state().you] === n, lines, { timeout: 20000 })
        .catch(() => fail(`${p.nm}'s takes didn't all reach the server`));
      await p.click("#doneBtn");
    }
    // premiere: both react to whichever dub is on
    await A.waitForFunction(() => AceRoom.__state().phase === "show", null, { timeout: 20000 });
    await A.waitForSelector('#reactBar:not(.off) [data-react="laugh"]', { timeout: 20000 });
    for (let i = 0; i < 4; i++) { for (const p of pages) await p.click('[data-react="laugh"]').catch(() => {}); await sleep(400); }
    await B.keyboard.press("2");
    await sleep(800); await shot(A, "3-premiere");
    const rx = (await st(A)).reacts || {};
    const counted = Object.values(rx).reduce((t, r) => t + Object.values(r).reduce((a, b) => a + b, 0), 0);
    if (counted < 2) fail(`the server counted ${counted} reactions (wanted the other player's at least)`);
    // vote, results, game over
    await A.waitForSelector("[data-vote]", { timeout: 120000 });
    for (const p of pages) { const v = await p.$("[data-vote]:not([disabled])"); if (v) await v.click(); }
    await A.waitForSelector(".awards", { timeout: 60000 });
    await sleep(1500); await shot(A, "4-awards");
    const awards = (await st(A)).awards || [];
    if (!awards.length) fail("no awards at the end");
    console.log(`room ${code}: ${lines} lines, ${counted} reactions counted, awards: ${awards.map(a => `${a.title} (${a.names.join(" & ")})`).join(", ")}`);
  } catch (e) {
    fail("stopped: " + e.message.split("\n")[0]);
  }
  await browser.close();
  if (errs.length) { console.log("FAILED\n" + errs.join("\n")); process.exit(1); }
  console.log("Dub Off browser test passed");
})();
