// Browser playthrough of Back of the Napkin (party/napkin): three real browsers (Ann, Bo, Cy) + one bot play a whole
// one-round game the way people would: write two problems, pick one someone else wrote, sketch with the mouse, name the invention, hand in, reload
// mid-sketch (the drawing must come back), pitch (click through the selling points, wave the laser pointer, put a
// question in the spotlight) and press I'm done, ask questions, react, split the money on the funding screen (one
// investor reloads there: the thumbnails must come back), then check the deals, the awards and the end gallery.
// Fails on any page error, a missing step or a blank napkin.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/napkin_browsers.js [width 1280] [height 800]
// Screenshots go to /tmp/ace-napkin/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-napkin"; fs.mkdirSync(OUT, { recursive: true });
// ACE_BASE (set by tools/test/run.py) points at a throwaway test server; otherwise the usual local one.
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/napkin/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const state = p => p.evaluate(() => {      // the phase, read off the page's own banner/board
    const b = document.querySelector("#kitBoard");
    return { text: b ? b.innerText : "", phase: [...document.querySelectorAll("#kitBoard > *")].map(e => e.className).join(" ") };
  });
  const waitFor = async (p, cls, ms = 40000) => p.waitForSelector(`#kitBoard .${cls}`, { timeout: ms }).then(() => true, () => false);

  // ---- Room: Ann makes it, Bo and Cy sit down, one bot fills the 4th seat ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of [B, C]) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");   // joining by link usually seats you already
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(800);
  const fb = await A.$("#fillBots"); if (fb) await fb.evaluate(b => b.click());
  await sleep(600);
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());   // the lobby bar can sit off-screen

  // ---- Write two problems each (Cy reloads half-way: the typed problems must come back) ----
  const mine = {};
  for (const p of pages) check(await waitFor(p, "napkin-write", 15000), `${p.nm} is asked to write two problems`);
  for (const p of pages) {
    mine[p.nm] = [`${p.nm}'s kettle whistles too quietly.`, `${p.nm}'s umbrella only works indoors.`];
    await p.fill(".napkin-write input >> nth=0", mine[p.nm][0]);
    await p.fill(".napkin-write input >> nth=1", mine[p.nm][1]);
  }
  await C.reload();
  check(await waitFor(C, "napkin-write", 15000), "Cy is back in the writing phase after a reload");
  check(await C.inputValue(".napkin-write input >> nth=1") === mine.Cy[1], "Cy's typed problems came back after the reload");
  await shot(A, "00-write");
  for (const p of pages) await p.click(".napkin-write button[type=submit]");

  // ---- Pick a problem: two written by OTHER players (two different people) + one backup ----
  for (const p of pages) check(await waitFor(p, "napkin-pick", 30000), `${p.nm} sees three problems`);
  const everyone = Object.values(mine).flat();
  for (const p of pages) {
    const cards = await p.$$eval(".napkin-pick .kit-choice", bs => bs.map(b => ({ text: b.querySelector("b").innerText, sub: (b.querySelector("small") || {}).innerText || "" })));
    const fromPlayers = cards.filter(c => /^Written by/.test(c.sub));
    check(cards.length === 3 && /Backup/.test(cards[2].sub), `${p.nm} has 3 problems, the last a backup (${cards.map(c => c.sub)})`);
    check(!cards.some(c => mine[p.nm].includes(c.text)), `${p.nm} never gets their own problem`);
    check(new Set(fromPlayers.map(c => c.sub)).size === fromPlayers.length, `${p.nm}'s two player problems come from two different people`);
    check(fromPlayers.length === 2, `${p.nm} has two problems written by other players`);
  }
  await shot(A, "01-pick");
  for (const [i, p] of pages.entries()) await p.click(`.napkin-pick .kit-choice >> nth=${i % 3}`);

  // ---- Sketch: real mouse strokes, a box, a fill, then the form ----
  for (const p of pages) check(await waitFor(p, "napkin-draw"), `${p.nm} reaches the sketching phase`);
  for (const [i, p] of pages.entries()) {
    const r = await p.locator(".napkin-pad").boundingBox();
    const at = (x, y) => [r.x + x * r.width, r.y + y * r.height];
    await p.mouse.move(...at(.2, .5)); await p.mouse.down();
    for (let k = 0; k <= 20; k++) await p.mouse.move(...at(.2 + k * .03, .5 + Math.sin(k / 3) * .15));
    await p.mouse.up();
    await p.click(".napkin-tools button:text-is('Box')");
    await p.mouse.move(...at(.35, .3)); await p.mouse.down(); await p.mouse.move(...at(.65, .7), { steps: 6 }); await p.mouse.up();
    await p.click(".napkin-tools .swatch >> nth=3");
    await p.click(".napkin-tools button:text-is('Fill')");
    await p.mouse.click(...at(.5, .5));
    await p.fill(".napkin-form input >> nth=0", ["The Toast Cannon", "Sock Radar", "Gull Guard"][i]);
    await p.fill(".napkin-form input >> nth=1", "You'll never go back.");
    await p.fill(".napkin-form input >> nth=2", "It has a little light on it.");
  }
  await sleep(500);
  await shot(A, "02-draw");
  // Bo reloads mid-sketch: the drawing and the typed name must come back from the server.
  await B.reload();
  check(await waitFor(B, "napkin-draw", 15000), "Bo is back in the sketching phase after a reload");
  await sleep(1500);
  const restored = await B.evaluate(() => {
    const c = document.querySelector(".napkin-pad"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let ink = 0; for (let i = 0; i < d.length; i += 40) if (d[i] < 200) ink++;
    return { ink, name: document.querySelector(".napkin-form input").value };
  });
  check(restored.ink > 50, `Bo's drawing came back after the reload (${restored.ink} inked samples)`);
  check(restored.name === "Sock Radar", `Bo's typed name came back after the reload (${restored.name})`);
  for (const p of pages) await p.click(".napkin-form button[type=submit]");

  // ---- Pitches: up to 4 (3 people + the bot). People press I'm done after a few seconds ----
  let pitches = 0, asked = false, deals = [], revealed = false, lasered = false, spotted = false, funded = 0, fundChecked = false;
  for (let guard = 0; guard < 400 && pitches < 9; guard++) {
    const phases = await Promise.all(pages.map(state));
    if (phases.some(s => /napkin-over/.test(s.phase))) break;
    if (phases.some(s => /napkin-deals/.test(s.phase))) {   // the deals: read them once they've all slid in
      if (!deals.length) {
        await sleep(6000);                    // the reveal: one row a second, smallest first, amounts counting up
        await shot(A, "04-deals");
        deals = await A.evaluate(() => [...document.querySelectorAll(".napkin-deal-list > li")].map(li => li.innerText.replace(/\s+/g, " ")));
      }
      await sleep(500);
      continue;
    }
    for (const [i, p] of pages.entries()) {
      const s = phases[i];
      if (/napkin-fund/.test(s.phase)) {
        if (!fundChecked && i === 1) {        // Bo reloads on the funding screen: every napkin's thumbnail comes back
          fundChecked = true;
          await B.reload();
          check(await waitFor(B, "napkin-fund", 15000), "Bo is back on the funding screen after a reload");
          await sleep(1500);
          const n = await B.$$eval(".napkin-fund-card img", is => is.length);
          check(n === 4, `the funding screen shows all 4 napkins after a reload (${n})`);
          await shot(B, "04-fund");
        }
        if (await p.$(".napkin-fund-card:not(.mine) .napkin-fund-amt button:text-is('+100k')")) {
          if (!(await p.innerText(".napkin-fund")).includes("Offers in")) {
            const plus = p.locator(".napkin-fund-card:not(.mine) .napkin-fund-amt button:text-is('+100k')").first();
            await plus.click(); await plus.click();     // (the screen redraws on each click, so a locator, not a handle)
            await p.click(".napkin-fund-card:not(.mine) >> nth=1 >> button:text-is('Rest')");
            const left = await p.innerText(".napkin-fund-left strong");
            check(left === "$0", `${p.nm}'s whole $1M is split (left: ${left})`);
            await p.click(".napkin-fund button:text-is('Hand in my offers')");
            funded++;
          }
        }
        continue;
      }
      if (/napkin-pitch/.test(s.phase) && s.text.includes("You're on!")) {
        // The clicker: the selling point is hidden for the others until the inventor shows it.
        const other = pages[(i + 1) % 3];
        const hidden = await other.$$eval(".napkin-card", cs => cs.filter(c => /1 (more|selling point) to come/.test(c.innerText)).length);
        const btn = await p.$("button:text-matches('Show selling point')");
        if (btn) {
          check(hidden === 1, `${other.nm} sees "1 more to come" before ${p.nm} shows the point (${hidden})`);
          await btn.click(); await sleep(700);
          const out = await other.$$eval(".napkin-selling li.out", ls => ls.map(l => l.innerText));
          if (out.includes("It has a little light on it.")) revealed = true;
        }
        // The laser pointer: moving over the napkin puts a dot on another player's screen.
        const r = await p.locator(".napkin-stage-pad").boundingBox();
        await p.mouse.move(r.x + r.width * .3, r.y + r.height * .3);
        await p.mouse.move(r.x + r.width * .5, r.y + r.height * .4, { steps: 5 });
        await sleep(400);
        if (await other.$eval(".napkin-laser", d => !d.hidden).catch(() => false)) lasered = true;
        await sleep(1500);
        if (!spotted && !(await p.$(".napkin-q"))) {     // make sure there's a question to put in the spotlight
          await other.fill(".napkin-asks input", "Does it come in blue?", { timeout: 3000 })
            .then(() => other.press(".napkin-asks input", "Enter")).then(() => sleep(600), () => {});
        }
        const q = await p.$(".napkin-q");
        if (q) { await q.click(); await sleep(500); spotted = spotted || await other.$(".napkin-asks li.spot").then(Boolean); }
        await shot(p, `03-pitching-${++pitches}`);
        await shot(other, `03-watching-${pitches}`);
        await p.click("button:text-is(\"I'm done\")").catch(() => {});
      } else if (/napkin-pitch/.test(s.phase) && s.text.includes("is pitching")) {
        await p.click(".napkin-react.r-ooh").catch(() => {});
        if (!asked && i === 2) {
          // (the pitch can end while we type: then try again at the next pitch)
          asked = await p.fill(".napkin-asks input", "Is it dishwasher safe?", { timeout: 3000 })
            .then(() => p.press(".napkin-asks input", "Enter", { timeout: 3000 })).then(() => true, () => false);
        }
      } else if (/napkin-pitch/.test(s.phase) && s.text.includes("Your sealed offer")) {
        await p.click(".napkin-offer .kit-choice >> nth=2").catch(() => {});   // $200k
      }
    }
    await sleep(700);
  }
  check(asked, "an investor asked a question");
  check(revealed, "an inventor clicked a selling point onto everyone's screen");
  check(lasered, "the laser pointer showed on another player's screen");
  check(spotted, "a question was put in the spotlight");
  check(funded === 3, `all three people handed in on the funding screen (${funded})`);
  console.log("     deals:", deals);
  check(deals.length === 4, "four inventions in the deals");
  check(deals.some(d => /goes to market/i.test(d)), "one invention went to market");
  check(deals.some(d => /\$[1-9]/.test(d)), "money was raised");

  // ---- End screen: the gallery with every napkin drawn ----
  check(await waitFor(A, "napkin-over", 60000), "the game ended on the expo screen");
  await sleep(600);
  await shot(A, "05-over");
  const gallery = await A.evaluate(() => [...document.querySelectorAll(".napkin-gallery img")].map(i => i.src.length));
  check(gallery.length === 4 && gallery.every(n => n > 3000), `gallery shows 4 drawn napkins (${gallery})`);
  const awards = await A.$$eval(".napkin-awards li", ls => ls.map(l => l.innerText.replace(/\s+/g, " ")));
  console.log("     awards:", awards);
  check(awards.length >= 1, "the end screen hands out awards");

  for (const e of errs) fails.push(e);
  console.log(errs.size ? [...errs].join("\n") : "no page errors");
  await browser.close();
  console.log(fails.length ? `${fails.length} problem(s)` : "all good");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
