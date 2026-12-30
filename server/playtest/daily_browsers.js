// Screen-by-screen browser check of the daily games (ACEdle, Squads, Map Pin, ACE Mini, Sound Check) with the
// stand-in data from daily_mocks.js, so it runs anywhere (no Riot sites, no clan PC needed). Plays each game
// through its states (start, picks, misses, wins, losses, end screen, leaderboard, offline / no data) at desktop
// and phone size, saves a screenshot of each and lists every page error.
//
//   python -m http.server 8790          # from the repo root, in another terminal (the static site is enough)
//   node server/playtest/daily_browsers.js [game ...]        e.g.  node server/playtest/daily_browsers.js squads mini
// Screenshots go to /tmp/ace-daily/ (SHOTDIR=... to change); SIZES=1280x800,390x844 to change the sizes.
const fs = require("fs");
const { chromium } = require("playwright");
const mocks = require("./daily_mocks");

const BASE = process.env.BASE || "http://localhost:8790";
const OUT = process.env.SHOTDIR || "/tmp/ace-daily";
const SIZES = (process.env.SIZES || "1280x800,390x844").split(",").map(s => s.split("x").map(Number));
const DAY = 38;
const only = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const errors = [];

async function open(browser, [w, h], game, { query = "", seed = {}, riot = true, noData = false, noSound = false, day = DAY } = {}) {
  const phone = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 });
  await mocks.route(ctx, { day, riot, noSound });
  if (noData) await ctx.route(/ddragon|valorant-api/, r => r.abort());
  await ctx.addInitScript(s => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  }, seed);
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  const p = await ctx.newPage();
  p.on("pageerror", e => errors.push(`${game} ${w}: ${e.message}`));
  p.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(`${game} ${w} console: ${m.text().slice(0, 200)}`); });
  await p.goto(`${BASE}/daily/${game}/${query}`);
  p.shot = async name => { fs.mkdirSync(`${OUT}/${game}`, { recursive: true }); await sleep(450); await p.screenshot({ path: `${OUT}/${game}/${name}-${w}.png` }); };
  p.full = async name => { fs.mkdirSync(`${OUT}/${game}`, { recursive: true }); await sleep(450); await p.screenshot({ path: `${OUT}/${game}/${name}-${w}-full.png`, fullPage: true }); };
  p.ctx = ctx;
  return p;
}

const GAMES = {
  async squads(b, size) {
    let p = await open(b, size, "squads");
    await p.waitForSelector(".tile");
    await p.shot("01-start");
    const ans = await p.evaluate(() => window.squadsAnswer);
    const tap = async t => p.click(`.tile[data-t="${t.replace(/"/g, '\\"')}"]`);
    // A wrong guess: three from one squad, one from another ("One away").
    for (const t of [...ans[3].tiles.slice(0, 3), ans[2].tiles[0]]) await tap(t);
    await p.shot("02-four-picked");
    await p.click("#submit"); await sleep(250); await p.shot("03-one-away");
    await sleep(600); await p.click("#clearSel");
    for (const t of ans[0].tiles) await tap(t);
    await p.click("#submit"); await sleep(1200); await p.shot("04-found-one");
    for (const g of ans.slice(1)) { for (const t of g.tiles) await tap(t); await p.click("#submit"); await sleep(1300); }
    await p.shot("05-won"); await p.full("05-won");
    await p.click("#statsBtn"); await p.shot("06-stats"); await p.keyboard.press("Escape");
    await p.ctx.close();
    // Out of tries.
    p = await open(b, size, "squads", { riot: false });
    await p.waitForSelector(".tile");
    const a2 = await p.evaluate(() => window.squadsAnswer);
    for (let i = 0; i < 4; i++) {
      for (const t of [a2[0].tiles[i], a2[1].tiles[i], a2[2].tiles[i], a2[3].tiles[(i + 1) % 4]]) await tap(t);
      await p.click("#submit"); await sleep(900);
      if (i < 3) await p.click("#clearSel");
    }
    await sleep(600); await p.shot("07-lost-offline"); await p.full("07-lost-offline");
    await p.ctx.close();
    p = await open(b, size, "squads", { noData: true });
    await sleep(5000); await p.shot("08-no-data");
    await p.ctx.close();
  },

  async crossword(b, size) {
    let p = await open(b, size, "crossword");
    await p.waitForSelector("#grid input");
    await p.shot("01-start");
    const puz = await p.evaluate(() => window.miniAnswer);
    const typeKey = async k => size[0] < 600 ? p.locator(`#keypad [data-k="${k}"]`).dispatchEvent("pointerdown") : p.keyboard.press(k);
    const e0 = puz.entries[0];
    for (const ch of e0.word.slice(0, -1)) await typeKey(ch);
    await typeKey(e0.word.endsWith("Z") ? "Y" : "Z");                 // one wrong letter
    await p.shot("02-typing");
    await p.click("#check"); await p.shot("03-check-wrong");
    await p.click("#reveal"); await p.shot("04-revealed");
    // Fill the rest straight in.
    // Fill in the rest square by square.
    for (const [r, row] of puz.cells.entries()) for (const [c, ch] of row.entries()) {
      if (!ch || await p.$(".end")) continue;
      await p.click(`.sq[data-r="${r}"][data-c="${c}"] input`);
      await typeKey(ch);
    }
    await sleep(500); await p.shot("05-solved"); await p.full("05-solved");
    await p.ctx.close();

    // A day from the puzzle bank (puzzles.json): a real, fully crossed grid. Checks the Dec 30 additions:
    // finishing a word hops to the next open clue, Tab, the crossing clue, Pause, and the "full but wrong" note.
    p = await open(b, size, "crossword", { day: 50 });
    await p.waitForSelector("#grid input");
    const bank = await p.evaluate(() => window.miniAnswer);
    const whites = bank.cells.flat().filter(Boolean).length;
    if (bank.entries.length < 8 || whites < 15) errors.push(`crossword ${size[0]}: bank puzzle #50 looks wrong (${bank.entries.length} words, ${whites} squares)`);
    await p.shot("11-bank-start");
    const first = bank.entries[0];
    await p.click(`.sq[data-r="${first.row}"][data-c="${first.col}"] input`);
    for (const ch of first.word) await typeKey(ch);
    const at = await p.evaluate(() => document.querySelector(".clue-now b")?.textContent);
    if (at === `${first.num} Across`) errors.push(`crossword ${size[0]}: finishing 1 Across didn't move on to the next clue`);
    if (!(await p.$(".clues li.cross"))) errors.push(`crossword ${size[0]}: no crossing clue marked in the list`);
    await p.shot("12-next-clue");
    if (size[0] >= 600) {
      const before = await p.evaluate(() => document.querySelector(".clue-now b")?.textContent);
      await p.keyboard.press("Tab");
      const after = await p.evaluate(() => document.querySelector(".clue-now b")?.textContent);
      if (before === after) errors.push(`crossword ${size[0]}: Tab didn't change the clue`);
    }
    await p.click("#pauseBtn"); await p.shot("13-paused");
    if (!(await p.$(".play.paused"))) errors.push(`crossword ${size[0]}: Pause didn't pause`);
    const t1 = await p.textContent("#time"); await sleep(2200);
    if (await p.textContent("#time") !== t1) errors.push(`crossword ${size[0]}: the clock kept going while paused`);
    await p.click("#cover");
    if (await p.$(".play.paused")) errors.push(`crossword ${size[0]}: tapping the cover didn't resume`);
    // Fill every square, with one wrong letter, then fix it.
    const cellsList = [];
    for (const [r, row] of bank.cells.entries()) for (const [c, ch] of row.entries()) if (ch) cellsList.push([r, c, ch]);
    const [wr, wc, wch] = cellsList[cellsList.length - 1];
    for (const [r, c, ch] of cellsList) {
      await p.click(`.sq[data-r="${r}"][data-c="${c}"] input`);
      await typeKey(r === wr && c === wc ? (wch === "Z" ? "Y" : "Z") : ch);
    }
    await sleep(300);
    const note = await p.textContent("#note").catch(() => "");
    if (!/isn't right/.test(note || "")) errors.push(`crossword ${size[0]}: full-but-wrong grid gave no note`);
    await p.shot("14-full-wrong");
    await p.click(`.sq[data-r="${wr}"][data-c="${wc}"] input`);
    await typeKey(wch);
    await sleep(600);
    if (!(await p.$(".end"))) errors.push(`crossword ${size[0]}: fixing the last letter didn't solve the bank puzzle`);
    await p.shot("15-bank-solved"); await p.full("15-bank-solved");
    await p.ctx.close();
  },

  async mappin(b, size) {
    let p = await open(b, size, "mappin");
    await p.waitForSelector("#map img");
    await p.shot("01-start");
    const tapMap = async (fx, fy) => { const r = await p.$eval("#map", m => [m.clientWidth, m.clientHeight]); await p.click("#map", { position: { x: r[0] * fx, y: r[1] * fy } }); };
    for (let i = 0; i < 5; i++) {
      const at = await p.evaluate(i => (window.mappinAnswer.valorant || [])[i]?.at, i);
      await tapMap(at ? Math.min(.8, Math.max(.1, at[0] + (i % 3) * .06)) : .5, at ? Math.min(.9, Math.max(.3, at[1])) : .5);
      if (i === 0) await p.shot("02-pin-dropped");
      await p.click("#lock");
      if (i === 0) await p.shot("03-locked");
      await p.click("#lock");
    }
    await sleep(900); await p.shot("04-valorant-done"); await p.full("04-valorant-done");
    await p.click("#other"); await p.waitForSelector("#map img"); await p.shot("05-league");
    await p.ctx.close();
    p = await open(b, size, "mappin", { noData: true });
    await sleep(3000); await p.shot("06-no-data");
    await p.ctx.close();
  },

  async voices(b, size) {
    let p = await open(b, size, "voices", { seed: { "voices-mode": "type" } });
    await p.waitForSelector("#playBtn");
    await p.shot("01-start");
    await p.click("#playBtn"); await sleep(200); await p.shot("02-playing");
    const champ = (await p.evaluate(() => window.voicesRound().champ)).name;
    await p.fill("#guess", champ === "Ahri" ? "Annie" : "Ahri"); await p.keyboard.press("Enter");
    await p.shot("03-one-miss");
    await p.fill("#guess", champ.slice(0, 3)); await p.shot("04-suggestions");
    await p.keyboard.press("Escape");
    await p.fill("#guess", champ); await p.keyboard.press("Enter");
    await p.shot("05-right"); await p.full("05-right");
    await p.click(".modes [data-m=choices]"); await p.shot("06-choices");
    await p.keyboard.press("1"); await sleep(900); await p.shot("07-choice-picked");
    await p.ctx.close();
    p = await open(b, size, "voices", { noSound: true });
    await p.waitForSelector("#playBtn"); await p.click("#playBtn"); await sleep(800); await p.shot("08-sound-missing");
    await p.ctx.close();
  },

  async acedle(b, size) {
    // Today's answers, the way Jerry's panel reads them.
    const probe = await open(b, size, "acedle", { query: "?day=" + DAY });
    const answers = await probe.evaluate(async d => {
      const s = document.createElement("script");
      return new Promise(res => { window.ACEDLE_REVEAL = { day: d, ace: null, done: a => res(a) }; s.src = "acedle.js?reveal"; document.body.append(s); });
    }, DAY);
    await probe.ctx.close();
    const keys = answers.map(a => a.key);
    const solved = upto => ({ [`acedle-day-${DAY}`]: { results: Object.fromEntries(keys.slice(0, upto).map(k => [k, { guesses: 2, solved: true }])), guesses: {} } });
    for (const [i, key] of keys.entries()) {
      const p = await open(b, size, "acedle", { query: "?day=" + DAY, seed: solved(i) });
      await p.waitForSelector("#stage h2", { timeout: 15000 });
      await sleep(400);
      await p.shot(`${String(i + 1).padStart(2, "0")}-${key}`);
      // One wrong guess (the first suggestion that isn't the answer), then one more screenshot.
      const input = await p.$("#stage .pick input");
      if (input) {
        await input.type(answers[i].answer.length > 1 ? (answers[i].answer[0] === "A" ? "B" : "A") : "A");
        await sleep(150);
        const first = await p.$eval("#stage .pick li", li => li.textContent).catch(() => null);
        if (first && first !== answers[i].answer) { await p.keyboard.press("Enter"); await sleep(800); await p.shot(`${String(i + 1).padStart(2, "0")}-${key}-miss`); }
      }
      await p.ctx.close();
    }
    const done = { [`acedle-day-${DAY}`]: { results: Object.fromEntries(keys.map((k, i) => [k, i % 4 === 3 ? { guesses: 6, solved: false } : { guesses: 1 + i % 3, solved: true }])), guesses: {} } };
    let p = await open(b, size, "acedle", { query: "?day=" + DAY, seed: done });
    await p.waitForSelector("#finish h2"); await sleep(800);
    await p.shot("20-finish"); await p.full("20-finish");
    await p.fill("#name", "ACE Tester"); await p.click("#submit"); await sleep(600); await p.full("21-finish-added");
    await p.ctx.close();
    p = await open(b, size, "acedle", { query: "?day=" + DAY, seed: done, riot: false });
    await p.waitForSelector("#finish h2"); await sleep(800); await p.full("22-finish-offline");
    await p.ctx.close();
    p = await open(b, size, "acedle", { query: "?day=" + DAY, noData: true });
    await sleep(4000); await p.shot("23-no-data");
    await p.ctx.close();
  },
};

(async () => {
  const browser = await chromium.launch();
  for (const [name, run] of Object.entries(GAMES)) {
    if (only.length && !only.includes(name)) continue;
    for (const size of SIZES) {
      try { await run(browser, size); console.log("ok", name, size.join("x")); }
      catch (e) { errors.push(`${name} ${size[0]} FAILED: ${e.message.split("\n")[0]}`); console.log("FAILED", name, size.join("x"), e.message.split("\n")[0]); }
    }
  }
  await browser.close();
  console.log(errors.length ? `\n${errors.length} problem(s):\n` + [...new Set(errors)].join("\n") : "\nNo page errors.");
  console.log(`Screenshots: ${OUT}/`);
})();
