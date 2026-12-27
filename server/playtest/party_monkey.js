// Browser smoke test for any seated game: three real browsers (Ann, Bo, Cy) open a room, fill empty seats with bots,
// start, then keep clicking random buttons and typing into boxes inside the game area (never the Room panel or Leader
// tools) for a while. Reports every page error and console error, and saves screenshots every 20 s.
// It finds crashes on odd clicks, not whether the game is fun: look at the screenshots too.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/party_monkey.js <game id> <folder> [seconds 150] [width 1280] [height 760]
//   e.g. node server/playtest/party_monkey.js wingit party/wingit 120 390 844     (phone size)
// Screenshots go to /tmp/ace-monkey/<game>/ (SHOTDIR=... to change). NOKEYS=1 stops the random Space/Enter presses.
const { chromium } = require("playwright");
const fs = require("fs");
const [game, path, secs = "150", W = "1280", H = "760"] = process.argv.slice(2);
const OUT = `${process.env.SHOTDIR || "/tmp/ace-monkey"}/${game}`; fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Which games server to test: ACE_BASE (tools/test/run.py sets it to its own throwaway server), else the usual local one.
const BASE = process.env.ACE_BASE || "http://localhost:5050";
(async () => {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const errs = new Set(); const pages = [];
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); window.confirm = () => true; window.alert = () => {}; window.prompt = () => "test"; }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message} ${String(e.stack||"").split("\n")[1]||""}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, ...rest] = pages;
  await A.goto(`${BASE}/${path}/`);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.fill("#playerName", "Ann").catch(() => {});
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of rest) { await p.goto(`${BASE}/${path}/?room=${code}`); await p.waitForSelector("#roomCode").catch(() => {}); await sleep(500);
    const seat = await p.$("#seatBtns button:not([disabled])"); if (seat) await seat.click().catch(() => {}); }
  await sleep(800);
  const fb = await A.$("#fillBots"); if (fb && await fb.isVisible()) { await fb.click().catch(() => {}); await sleep(500); }
  await A.screenshot({ path: `${OUT}/00-lobby.png` });
  await A.click("#startGame").catch(e => errs.add("start: " + e.message.split("\n")[0]));
  const t0 = Date.now(); let n = 0, shot = 0;
  while (Date.now() - t0 < +secs * 1000) {
    for (const p of pages) {
      await p.evaluate(() => {
        const root = document.getElementById("gameView") || document.body; const inPanel = e => e.closest("#panel, #adminBox, #hostBox, .admin-people, #lobbyBar, #seatList, #watchers");
        const vis = e => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && getComputedStyle(e).visibility !== "hidden"; };
        const bad = /leave|kick|end game|new game|copy|sign in|discord|settings|sound|mute|fullscreen|quit|home|report|download|save as image|exit/i;
        document.querySelectorAll("input[type=text]:not([disabled]), textarea:not([disabled])").forEach(i => { if (vis(i) && !i.value && root.contains(i)) { i.value = ["ace", "the bunnings sausage", "teemo", "paris", "cat"][Math.random()*5|0]; i.dispatchEvent(new Event("input", { bubbles: true })); } });
        const bs = [...root.querySelectorAll("button:not([disabled]), [role=button], .card, .tile, .choice, .opt, [data-i], [data-k]")].filter(b => vis(b) && !inPanel(b) && !bad.test(b.textContent + " " + (b.title||"") + " " + (b.id||"")));
        for (let k = 0; k < 2 && bs.length; k++) { const b = bs[Math.random() * bs.length | 0]; try { b.click(); } catch (e) {} }
        const f = [...root.querySelectorAll("form")].filter(vis); if (f.length && Math.random() < .3) f[0].requestSubmit?.();
        // canvases: scribble
        const cv = [...root.querySelectorAll("canvas")].filter(vis)[0];
        if (cv && Math.random() < .4) { const r = cv.getBoundingClientRect(); const ev = (t, x, y) => cv.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.left + x * r.width, clientY: r.top + y * r.height, pointerId: 1, buttons: 1 }));
          ev("pointerdown", .3, .3); ev("pointermove", .5, .6); ev("pointermove", .7, .4); ev("pointerup", .7, .4); }
      }).catch(e => errs.add(p.nm + " eval: " + e.message.split("\n")[0]));
      if (!process.env.NOKEYS && Math.random() < .15) await p.keyboard.press(["Space", "Enter", "ArrowRight"][Math.random()*3|0]).catch(() => {});
    }
    n++;
    if (Date.now() - t0 > shot * 20000) { for (const p of pages) await p.screenshot({ path: `${OUT}/${String(shot).padStart(2, "0")}-${p.nm}.png` }).catch(() => {}); shot++; }
    await sleep(700);
  }
  const ended = await A.evaluate(() => document.body.innerText.slice(0, 4000));
  fs.writeFileSync(`${OUT}/text.txt`, ended);
  console.log(`${game}: ${n} rounds, ${errs.size} errors`); for (const e of errs) console.log("  " + e);
  await browser.close();
  // A page error is a failed run (exit 1), so tools/test/run.py and CI notice it, not just a line in the log.
  process.exitCode = errs.size ? 1 : 0;
})().catch(e => { console.log(game + " HARNESS FAIL " + e.message); process.exit(1); });
