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

async function open(browser, [w, h], game, { query = "", seed = {}, riot = true, noData = false, noSound = false, noCors = false, missing = null, day = DAY } = {}) {
  const phone = w < 600;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 });
  await mocks.route(ctx, { day, riot, noSound, noCors, missing });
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
    // Marks: pencil two tiles teal in mark mode, right-click (desktop) a third, then group the marked ones.
    const rest = ans.slice(1).flatMap(g => g.tiles);
    await p.click("#markBtn"); await p.click('#markBar .pen[data-pen="teal"]');
    await tap(rest[0]); await tap(rest[5]);
    if (size[0] >= 600) await p.click(`.tile[data-t="${rest[9].replace(/"/g, '\\"')}"]`, { button: "right" });
    await p.shot("04b-marked");
    const marks = await p.evaluate(() => [...document.querySelectorAll(".tile[data-mark]")].map(t => t.dataset.mark));
    if (marks.filter(m => m === "teal").length !== 2) errors.push(`squads ${size[0]}: expected 2 teal marks, got ${marks}`);
    await p.click("#sortMarks"); await sleep(300);
    const first = await p.evaluate(() => document.querySelector(".tile").dataset.mark);
    if (!first) errors.push(`squads ${size[0]}: Group marked didn't put a marked tile first`);
    await p.click("#markBtn");                                         // back to picking
    // Drag (mouse) one tile onto another: they swap places.
    if (size[0] >= 600) {
      const before = await p.evaluate(() => [...document.querySelectorAll(".tile")].map(t => t.dataset.t));
      const A = await p.locator(".tile").nth(0).boundingBox(), B = await p.locator(".tile").nth(5).boundingBox();
      await p.mouse.move(A.x + A.width / 2, A.y + A.height / 2); await p.mouse.down();
      await p.mouse.move(A.x + 40, A.y + 30, { steps: 4 }); await p.mouse.move(B.x + B.width / 2, B.y + B.height / 2, { steps: 6 });
      await p.shot("04c-dragging"); await p.mouse.up(); await sleep(200);
      const after = await p.evaluate(() => [...document.querySelectorAll(".tile")].map(t => t.dataset.t));
      if (after[0] !== before[5] || after[5] !== before[0]) errors.push(`squads ${size[0]}: drag didn't swap tiles`);
      if (await p.locator(".tile.on").count()) errors.push(`squads ${size[0]}: a drag also picked the tile`);
    }
    // Two more squads by hand; the fourth locks in by itself.
    for (const g of ans.slice(1, 3)) { for (const t of g.tiles) await tap(t); await p.click("#submit"); await sleep(1300); }
    await p.waitForSelector("#end:not([hidden])", { timeout: 8000 }).catch(() => errors.push(`squads ${size[0]}: last squad didn't lock in by itself`));
    await sleep(600);
    await p.shot("05-won"); await p.full("05-won");
    const share = await p.evaluate(() => { document.querySelector("#share").click(); return navigator.clipboard.readText(); }).catch(() => "");
    if (share && share.split("\n").filter(l => /^[🟨🟩🟪🟥]+$/u.test(l)).length !== 5) errors.push(`squads ${size[0]}: share grid should have 5 rows: ${share}`);
    await p.click("#statsBtn"); await p.shot("06-stats"); await p.keyboard.press("Escape");
    await p.ctx.close();
    // Reverse rainbow on a hand-made puzzle with notes (#65): red, purple, teal; gold locks in.
    p = await open(b, size, "squads", { query: "?day=65" });
    await p.waitForSelector(".tile");
    const a65 = await p.evaluate(() => window.squadsAnswer);
    if (!a65[3].note) errors.push(`squads ${size[0]}: #65 lost its notes`);
    for (const g of [a65[3], a65[2], a65[1]]) { for (const t of g.tiles) await tap(t); await p.click("#submit"); await sleep(1300); }
    await p.waitForSelector("#end:not([hidden])", { timeout: 8000 });
    await sleep(700);
    const got = await p.evaluate(() => [...document.querySelectorAll("#badges .badge.got")].map(b => b.textContent));
    if (!got.some(t => /Reverse rainbow/.test(t)) || !got.some(t => /Hardest first/.test(t))) errors.push(`squads ${size[0]}: badges missing: ${got}`);
    await p.full("09-rainbow-notes");
    await p.ctx.close();
    // A built puzzle on a new day (#80): kits, runes, spells allowed; must have 3+ tiers.
    p = await open(b, size, "squads", { query: "?day=80" });
    await p.waitForSelector(".tile");
    const a80 = await p.evaluate(() => window.squadsAnswer);
    if (!a80 || new Set(a80.map(g => g.tier)).size < 2) errors.push(`squads ${size[0]}: #80 didn't build`);
    console.log("squads #80:", a80.map(g => `${g.colour} ${g.name}`).join(" / "));
    await p.shot("10-day80");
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
    // A results map opens big, with every callout labelled.
    await p.click(".recap figure"); await sleep(400); await p.shot("04b-big-map"); await p.keyboard.press("Escape");
    await p.click("#other"); await p.waitForSelector("#map img"); await p.shot("05-league");
    // League: a near miss (zooms to frame both pins, score rings, "you pinned").
    const la = await p.evaluate(() => window.mappinAnswer.league[0].at);
    await tapMap(Math.min(.95, la[0] + .03), Math.min(.95, la[1] + .02));
    await p.click("#lock"); await sleep(900); await p.shot("05b-league-near-miss");
    // Keyboard: Next, then arrows drop and move a pin, Enter locks in.
    await p.click("#lock"); await p.waitForSelector("#map img");
    await p.focus("#map"); await p.keyboard.press("ArrowRight"); await p.keyboard.press("Shift+ArrowDown");
    if (await p.$eval("#lock", b => b.disabled)) throw new Error("mappin: arrow keys didn't drop a pin");
    await p.keyboard.press("Enter"); await sleep(300); await p.shot("05c-keyboard-pin");
    // Dragging the pin moves it (mouse on desktop, a long press on phones shows the magnifier).
    await p.click("#lock"); await p.waitForSelector("#map img");
    const box = await p.$eval("#map", m => { const r = m.getBoundingClientRect(); return [r.left, r.top, r.width]; });
    if (size[0] >= 600) {
      await tapMap(.3, .3);
      await p.mouse.move(box[0] + box[2] * .3, box[1] + box[2] * .3); await p.mouse.down();
      await p.mouse.move(box[0] + box[2] * .5, box[1] + box[2] * .45, { steps: 6 }); await p.mouse.up();
      const moved = await p.$eval("#map g.mine", g => g.getAttribute("transform"));
      if (!/translate\(5\d\d/.test(moved)) throw new Error("mappin: dragging the pin didn't move it: " + moved);
      await p.shot("05d-dragged");
    } else {
      // Long press: dispatch touch pointer events straight at the map (Playwright has no touch drag).
      await p.$eval("#map", m => {
        const r = m.getBoundingClientRect(), at = (fx, fy) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, pointerId: 7, pointerType: "touch", bubbles: true, isPrimary: true });
        m.dispatchEvent(new PointerEvent("pointerdown", at(.4, .6)));
        window.__lp = () => m.dispatchEvent(new PointerEvent("pointermove", at(.45, .62)));
        window.__up = () => m.dispatchEvent(new PointerEvent("pointerup", at(.45, .62)));
      });
      await sleep(500); await p.evaluate(() => window.__lp());
      await p.shot("05d-magnifier");
      if (await p.$eval(".loupe", l => l.hidden)) throw new Error("mappin: the magnifier didn't show on a long press");
      await p.evaluate(() => window.__up());
    }
    await p.ctx.close();
    // Practice: pick a map, pin twice, open the study map.
    p = await open(b, size, "mappin", { seed: { "mappin-track": '"learn"' } });
    await p.waitForSelector(".learn-map"); await p.shot("07-practice-maps");
    await p.click(".learn-map"); await p.waitForSelector("#map img");
    for (let i = 0; i < 2; i++) { await tapMap(.5, .5); await p.click("#lock"); await sleep(300); if (!i) await p.shot("08-practice-reveal"); await p.click("#lock"); }
    await p.click("#learnStudy"); await sleep(400); await p.shot("09-practice-study"); await p.keyboard.press("Escape");
    const mem = await p.evaluate(() => JSON.parse(localStorage.getItem("mappin-learn") || "{}"));
    if (Object.values(mem).reduce((a, m) => a + Object.values(m).reduce((x, e) => x + e.n, 0), 0) !== 2) throw new Error("mappin: practice didn't remember 2 pins");
    if (await p.evaluate(d => localStorage.getItem(`mappin-valorant-day-${d}`), DAY)) throw new Error("mappin: practice touched the daily save");
    await p.click("#learnMaps"); await p.waitForSelector(".learn-map"); await p.shot("10-practice-maps-after");
    await p.ctx.close();
    p = await open(b, size, "mappin", { noData: true });
    await sleep(3000); await p.shot("06-no-data");
    await p.ctx.close();
  },

  async voices(b, size) {
    const need = async (p, ok, what) => { if (!(await p.evaluate(ok))) errors.push(`voices ${size.join("x")}: ${what}`); };
    // Endless, Type it: a miss, suggestions, a nickname, the right answer.
    let p = await open(b, size, "voices", { seed: { "voices-mode": "\"type\"", "voices-set": "\"endless\"" }, missing: /champion-ban-vo/ });
    await p.waitForSelector("#playBtn");
    await p.shot("01-start");
    await need(p, () => !!document.querySelector("#wave"), "no real waveform drawn when the sound fetch works");
    await need(p, () => window.voicesRound().kind !== "ban", "a missing (404) ban line was served instead of swapped");
    await p.click("#playBtn"); await sleep(300); await p.shot("02-playing");
    const champ = (await p.evaluate(() => window.voicesRound().champ)).name;
    await p.fill("#guess", champ === "Ahri" ? "Annie" : "Ahri"); await p.keyboard.press("Enter");
    await p.shot("03-one-miss");
    await p.fill("#guess", "mf");
    await need(p, () => document.querySelector("#sugg li")?.textContent.includes("Miss Fortune"), "nickname mf didn't suggest Miss Fortune");
    await p.fill("#guess", champ.slice(0, 3)); await p.shot("04-suggestions");
    await need(p, () => document.querySelector(".modes [data-m=choices]").disabled, "answer tabs not locked mid-sound");
    await p.keyboard.press("Escape");
    await p.fill("#guess", champ); await p.keyboard.press("Enter");
    await p.shot("05-right"); await p.full("05-right");
    // Choices, then a miss on purpose so My misses has something.
    await p.click(".modes [data-m=choices]"); await p.waitForSelector(".choice"); await p.shot("06-choices");
    const wrongAt = await p.evaluate(() => window.voicesRound().choices.findIndex(c => c.id !== window.voicesRound().champ.id));
    await p.keyboard.press(String(wrongAt + 1)); await sleep(900); await p.shot("07-choice-missed");
    // Short clip in Endless, Type it.
    await p.click(".modes [data-m=type]"); await p.waitForSelector("#guess");
    await p.check("#clipBox"); await sleep(100);
    await p.click("#giveUp"); await p.click("#next"); await p.waitForSelector("#guess");
    await need(p, () => !!document.querySelector(".clip-note"), "Short clip note missing");
    await p.shot("08-short-clip");
    // My misses.
    await p.click(".modes [data-set=misses]"); await p.waitForSelector("#playBtn, .empty"); await sleep(200);
    await need(p, () => window.voicesRound()?.set === "misses", "My misses didn't start a round");
    await p.shot("09-misses");
    await p.ctx.close();
    // My misses with nothing in it.
    p = await open(b, size, "voices", { seed: { "voices-set": "\"misses\"" } });
    await p.waitForSelector(".empty"); await p.shot("10-misses-empty");
    await p.ctx.close();
    // Today's 10: play all ten (first two by typing the answer, the rest skipped), refresh mid-way keeps it.
    p = await open(b, size, "voices", { seed: { "voices-set": "\"daily\"" } });
    await p.waitForSelector("#guess"); await p.shot("11-daily-start");
    const first = (await p.evaluate(() => window.voicesRound().champ.name));
    for (let i = 0; i < 10; i++) {
      await p.waitForSelector("#guess");
      if (i === 3) {                                   // refresh mid-sound: same sound comes back
        const before = await p.evaluate(() => window.voicesRound().champ.id);
        const wrong = await p.evaluate(() => window.voicesRound().champ.name === "Ahri" ? "Annie" : "Ahri");
        await p.fill("#guess", wrong); await p.keyboard.press("Enter");
        await p.reload(); await p.waitForSelector("#guess");
        const after = await p.evaluate(() => window.voicesRound().champ.id);
        if (before !== after) errors.push(`voices ${size.join("x")}: refresh rerolled Today's 10 sound`);
        await p.shot("12-daily-after-refresh");
      }
      if (i < 2) { const n = await p.evaluate(() => window.voicesRound().champ.name); await p.fill("#guess", n); await p.keyboard.press("Enter"); }
      else await p.click("#giveUp");
      await p.waitForSelector("#next"); await p.click("#next");
    }
    await p.waitForSelector(".end"); await sleep(300); await p.shot("13-daily-end"); await p.full("13-daily-end");
    await need(p, () => document.querySelector(".end h2").textContent.trim().startsWith("6"), "Today's 10 score isn't 6 after two first-try rights");
    await p.ctx.close();
    // Same day in a fresh browser: same first sound.
    p = await open(b, size, "voices", { seed: { "voices-set": "\"daily\"" } });
    await p.waitForSelector("#guess");
    if ((await p.evaluate(() => window.voicesRound().champ.name)) !== first) errors.push(`voices ${size.join("x")}: Today's 10 differs between browsers`);
    await p.ctx.close();
    // No CORS: plain <audio> fallback still plays, no waveform.
    p = await open(b, size, "voices", { noCors: true, seed: { "voices-set": "\"endless\"" } });
    await p.waitForSelector("#playBtn"); await p.click("#playBtn"); await sleep(500); await p.shot("14-no-cors");
    await p.ctx.close();
    p = await open(b, size, "voices", { noSound: true, seed: { "voices-set": "\"endless\"" } });
    await p.waitForSelector("#playBtn"); await p.click("#playBtn"); await sleep(800); await p.shot("15-sound-missing");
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

    // Dec 29 additions. The Champion stage's Position column (puzzle #45 on), with a miss, in colour-blind colours too.
    const LANE_DAY = 46;
    p = await open(b, size, "acedle", { query: "?day=" + LANE_DAY });
    await p.waitForSelector("#stage .pick input", { timeout: 15000 });
    if (!(await p.$$eval(".clues th", ths => ths.some(t => t.textContent === "Position")))) errors.push(`acedle ${size[0]}: no Position column on puzzle #${LANE_DAY}`);
    await p.type("#stage .pick input", "Ahri"); await sleep(150); await p.keyboard.press("Enter"); await sleep(900);
    await p.shot("30-lanes-miss");
    await p.click(".cb-btn"); await sleep(300); await p.shot("31-colourblind");
    await p.ctx.close();
    // A finished stage says how the clan did on it (from the stand-in board's per-stage results).
    p = await open(b, size, "acedle", { query: "?day=" + DAY, seed: solved(1) });
    await p.waitForSelector("#stage .pick input", { timeout: 15000 });
    await p.type("#stage .pick input", answers[1].answer); await sleep(150); await p.keyboard.press("Enter"); await sleep(1500);
    const line = await p.$eval(".clan-line", e => e.textContent).catch(() => "");
    if (!/Clan today/.test(line)) errors.push(`acedle ${size[0]}: no clan line after a stage ("${line}")`);
    await p.shot("32-clan-line");
    await p.ctx.close();
    // Finish: clan hit rate per stage, where you stand, and yesterday's answers opened.
    p = await open(b, size, "acedle", { query: "?day=" + DAY, seed: done });
    await p.waitForSelector("#finish h2"); await sleep(1200);
    if (!(await p.$eval("#clanSum", e => !e.hidden).catch(() => false))) errors.push(`acedle ${size[0]}: no clan summary on the finish screen`);
    await p.click("#ydayTop summary");
    await p.waitForSelector("#ydayTop .yday-list ul", { timeout: 15000 }).catch(() => errors.push(`acedle ${size[0]}: yesterday's answers didn't load`));
    await p.full("33-finish-clan-yesterday");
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
