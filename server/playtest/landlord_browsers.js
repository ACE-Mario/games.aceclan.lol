// Browser test for ACE Landlord's Dec 29 extras: two real browsers (Ann leads, Bo) and two bots play with the Rush die
// on for a while. Each browser plays its own turns from the page (Roll / Buy / Shortcut / warp / End turn, the Space
// key, a trade to a bot, Build on the whole set when it shows), and the test checks that the odds badges, the third
// die, the trade summary and the heat map appear, and that no page errors happen. Screenshots: SHOTDIR or /tmp/ace-landlord.
//
//   python server/server.py --local            # in another terminal (or let tools/test/run.py start one)
//   node server/playtest/landlord_browsers.js [seconds 150]
const { chromium } = require("playwright");
const fs = require("fs");
const secs = +(process.argv[2] || 150);
const OUT = `${process.env.SHOTDIR || "/tmp/ace-landlord"}/landlord`;
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.ACE_BASE || "http://localhost:5050";
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), seen = new Set(), pages = [];
  for (const n of ["Ann", "Bo"]) {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("ace-3d-landlord", "0"); }, n);
    const p = await ctx.newPage();
    p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message} ${String(e.stack || "").split("\n")[1] || ""}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B] = pages;
  await A.goto(`${BASE}/cards-and-boards/landlord/`);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.selectOption('#startView select[data-opt="dice"]', "rush").catch(e => errs.add("no Dice option: " + e.message.split("\n")[0]));
  await A.selectOption('#startView select[data-opt="cash"]', "1000").catch(() => {});
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  await B.goto(`${BASE}/cards-and-boards/landlord/?room=${code}`);
  await B.waitForSelector("#roomCode");
  await sleep(600);
  for (const p of pages) {
    const seat = await p.$("#seatBtns button:not([disabled])");
    if (seat) await seat.click().catch(() => {});
    await sleep(300);
  }
  await A.click("#fillBots").catch(() => {});
  await sleep(500);
  await A.click("#startGame");
  await sleep(1500);

  const t0 = Date.now();
  let shot = 0, traded = false;
  while (Date.now() - t0 < secs * 1000) {
    for (const p of pages) {
      // What this page shows right now (the extras we want to see at least once).
      const got = await p.evaluate(() => {
        const out = [];
        const q = s => document.querySelector(s);
        if (q(".ty-tile.odds")) out.push("odds badges");
        if (q(".ty-odds")) out.push("odds line");
        const rd = q("#rushDie");
        if (rd && !rd.hidden) out.push("rush die");
        if (q(".ty-tile.warpable")) out.push("warp");
        if ([...document.querySelectorAll("#action .btn")].some(b => /steps?:/.test(b.textContent))) out.push("shortcut");
        if (q(".ty-tile.heat")) out.push("heat map");
        if (q(".ty-tsum")) out.push("trade summary");
        if (/Add about \$|Nothing you've got/.test(document.body.innerText)) out.push("bot trade hint");
        if (/owns the whole .* set/.test(document.body.innerText)) out.push("set finished");
        if (/Rush! /.test(document.body.innerText)) out.push("rush move");
        return out;
      });
      got.forEach(g => seen.add(g));

      // Play this page's turn from the page, like a person would.
      const warp = await p.$(".ty-tile.warpable");
      if (warp) { await warp.click().catch(() => {}); continue; }
      const sc = await p.$$("#action .btn.primary:not([disabled])");
      const text = sc.length ? await sc[0].textContent() : "";
      if (/steps?:/.test(text)) { await sc[Math.floor(Math.random() * sc.length)].click().catch(() => {}); continue; }
      if (/^Roll|End turn|^Pay/.test(text)) { await p.keyboard.press("Space"); continue; }   // the Space key presses it
      if (/^Buy for/.test(text)) { await p.keyboard.press(Math.random() < .8 ? "b" : "a"); continue; }
      if (await p.$("#action .btn.primary[disabled]:has-text('Buy for')")) { await p.keyboard.press("a"); continue; }   // can't afford: auction
      if (/^\$\d/.test(text) && Math.random() < .3) { await sc[0].click().catch(() => {}); continue; }   // bid sometimes
      const raise = await p.$("#action .btn:has-text('Raise it for me'):not([disabled])");
      if (raise) { await raise.click().catch(() => {}); continue; }
      const broke = await p.$("#action .btn.danger");
      if (broke) { await broke.click(); await sleep(200); await broke.click().catch(() => {}); continue; }

      // Between turns: one trade offer to a bot, a look at a deed (and Build on the whole set if it's there), heat map.
      if (!traded && p === A && await p.isVisible("#tradeBtn")) {
        await p.click("#tradeBtn");
        await sleep(300);
        for (const b of await p.$$(".ty-who .btn")) if (/Bot/.test(await b.textContent())) { await b.click(); break; }
        await sleep(200);
        const ticks = await p.$$(".ty-col:nth-child(2) .ty-tick input");
        if (ticks.length) {
          await ticks[0].check();
          await p.fill(".ty-col:first-child .ty-cashin input", "10");
          await sleep(200);
          seen.add(await p.isVisible(".ty-tsum") ? "trade summary" : "-");
          await p.screenshot({ path: `${OUT}/trade-builder.png` });
          await p.click(".ty-trader > .btn.primary");
          traded = true;
        } else await p.keyboard.press("Escape");
      }
      if (Math.random() < .1) {
        const tiles = await p.$$(".ty-tile");
        await tiles[Math.floor(Math.random() * 40)].click().catch(() => {});
        await sleep(150);
        const ws = await p.$(".ty-manage .btn:has-text('whole set'):not([disabled])");
        if (ws) { await ws.click().catch(() => {}); seen.add("build whole set"); }
        await p.keyboard.press("Escape");
      }
      if (Math.random() < .05) await p.keyboard.press("h");
    }
    if (Date.now() - t0 > shot * 30000) {
      for (const p of pages) await p.screenshot({ path: `${OUT}/${String(shot).padStart(2, "0")}-${p.nm}.png` }).catch(() => {});
      shot++;
    }
    await sleep(500);
  }
  await A.keyboard.press("h");
  await sleep(300);
  await A.screenshot({ path: `${OUT}/zz-heat.png` });

  const need = ["rush die", "odds line", "odds badges", "trade summary", "heat map"];
  const missing = need.filter(x => !seen.has(x));
  console.log("seen: " + [...seen].filter(x => x !== "-").join(", "));
  if (missing.length) errs.add("never saw: " + missing.join(", "));
  console.log(`landlord: ${errs.size} problems`);
  for (const e of errs) console.log("  " + e);
  await browser.close();
  process.exitCode = errs.size ? 1 : 0;      // a page error fails the run, so tools/test/run.py and CI notice
})().catch(e => { console.log("landlord HARNESS FAIL " + e.message); process.exit(1); });
