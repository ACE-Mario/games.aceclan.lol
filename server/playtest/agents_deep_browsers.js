// Browser test of the Dec 29 Ace Agents pass: tap twice to turn a card, the spymaster's plan ticks (number fills
// itself in), the clue rule (letters inside a word are fine, glued words aren't), the recap at the end, the
// "Tonight" series score, Rematch swapping spymasters, the leader's own words, and the one-screen recap.
//   python server/server.py --local            # in another terminal
//   node server/playtest/agents_deep_browsers.js
const { chromium } = require("playwright");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const U = `${process.env.ACE_BASE || `http://localhost:${process.env.PORT || 5050}`}/party/agents/`;
let bad = 0;
const check = (ok, what) => { console.log(`  ${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) bad++; };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const mk = async n => {
    const c = await b.newContext({ viewport: { width: 1280, height: 860 } });
    await c.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await c.newPage();
    p.on("pageerror", e => errs.push(n + ": " + e.message));
    p.c = c;
    return p;
  };
  const click = (p, q) => p.evaluate(q => document.querySelector(q).click(), q);
  const cardsOf = p => p.evaluate(() => [...document.querySelectorAll("#grid .card")].map(c => ({
    word: c.dataset.word, cls: c.className })));
  const roleOf = cls => ["red", "purple", "neutral", "bomb"].find(r => cls.split(" ").includes(r));
  const turnText = p => p.textContent("#turnText");

  // ---- Online: four players ----
  const A = await mk("Ann");                       // leader, red spymaster
  await A.goto(U); await A.click("#createBtn");
  await A.waitForFunction(() => document.getElementById("roomCode").textContent.length === 4);
  const code = await A.textContent("#roomCode");
  const P = { A };
  for (const n of ["Bo", "Cy", "Di"]) { P[n] = await mk(n); await P[n].goto(U + "?room=" + code); await sleep(400); }
  await click(A, '[data-seat="red:spymaster"]'); await click(P.Bo, '[data-seat="red:operative"]');
  await click(P.Cy, '[data-seat="purple:spymaster"]'); await click(P.Di, '[data-seat="purple:operative"]');
  await sleep(500);
  await click(A, "#startGame"); await sleep(700);

  // Who's up first? Their spymaster plans two of their own cards, then gives a clue.
  const first = /Red/.test(await turnText(A)) ? "red" : "purple";
  const spy = first === "red" ? A : P.Cy, op = first === "red" ? P.Bo : P.Di;
  const key = await cardsOf(spy);
  const mine = key.map((c, i) => ({ ...c, i })).filter(c => roleOf(c.cls) === first);
  await spy.evaluate(([x, y]) => { const g = document.querySelectorAll("#grid .card"); g[x].click(); g[y].click(); }, [mine[0].i, mine[1].i]);
  await sleep(200);
  check(await spy.locator("#grid .card.planned").count() === 2, "spymaster ticked 2 cards to plan a clue");
  check(await spy.inputValue("#clueNum") === "2", "the clue number filled itself in with 2");
  check(await op.locator("#grid .card.planned").count() === 0, "the plan ticks are only on the spymaster's screen");

  // Clue rule: a word glued to a board word is refused on the page before it's sent.
  const glued = key[0].word + "man";
  await spy.fill("#clueWord", glued); await spy.click('#clueForm button[type="submit"]'); await sleep(300);
  check(/too close/.test(await spy.textContent("#actionError")), `"${glued}" is refused (glued to ${key[0].word})`);
  await spy.fill("#clueWord", "zqxv"); await spy.click('#clueForm button[type="submit"]'); await sleep(500);
  check(/ZQXV/i.test(await op.textContent("#clueText")), "a fine clue reaches the operatives");
  check(await spy.locator("#grid .card.planned").count() === 0, "the plan clears once the clue is given");

  // Tap twice: the first tap only picks the card out.
  const t = mine[0].i;
  await op.evaluate(i => document.querySelectorAll("#grid .card")[i].click(), t); await sleep(400);
  let c = (await cardsOf(op))[t];
  check(/armed/.test(c.cls) && !/revealed/.test(c.cls), "first tap picks the card out (not turned over)");
  await op.evaluate(i => document.querySelectorAll("#grid .card")[i].click(), t); await sleep(500);
  c = (await cardsOf(op))[t];
  check(/revealed/.test(c.cls), "second tap turns it over");
  // Keyboard: type the square of the second planned card twice.
  const sq = "ABCDE"[Math.floor(mine[1].i / 5)] + (mine[1].i % 5 + 1);
  for (let k = 0; k < 2; k++) { await op.keyboard.press(sq[0]); await op.keyboard.press(sq[1]); await sleep(300); }
  await sleep(300);
  check(/revealed/.test((await cardsOf(op))[mine[1].i].cls), `typing ${sq} twice turns that card over`);

  // One tap setting
  await op.check("#quickPick");
  check(await op.evaluate(() => localStorage.getItem("ace-agents-quick")) === "1", "One tap setting is saved");

  // End the game: the operative turns over the bomb (one tap now).
  const bomb = key.findIndex(x => roleOf(x.cls) === "bomb");
  await op.evaluate(i => document.querySelectorAll("#grid .card")[i].click(), bomb); await sleep(800);
  check(/wins/.test(await turnText(A)), "bomb ends the game");
  check(await A.isVisible("#recap"), "recap shows under the board");
  const recap = await A.textContent("#recap");
  check(/Clues given/.test(recap) && /Best clue: ZQXV/i.test(recap), "recap has team numbers and the best clue");
  check(new RegExp(`${first === "red" ? "Bo" : "Di"} picked the bomb`).test(recap), "recap names who picked the bomb");
  check(/Tonight/.test(recap) && await A.isVisible("#series"), "Tonight series score shows");

  // Rematch: spymasters swap.
  await A.evaluate(() => [...document.querySelectorAll("#recap button")].find(x => /Rematch/.test(x.textContent)).click());
  await sleep(700);
  const red = (await A.textContent("#team-red")).replace(/\s+/g, " ");
  const purple = (await A.textContent("#team-purple")).replace(/\s+/g, " ");
  check(/Bo ?spymaster/.test(red) && /Di ?spymaster/.test(purple), `Rematch swapped spymasters: ${red} | ${purple}`);
  check(/rematch with new spymasters/.test(await A.textContent("#log")), "the log says so");
  check(/Tonight 1/.test(await A.textContent("#series")) || /–1/.test(await A.textContent("#series")), "series score kept after Rematch");

  // Leader's own words
  const own = Array.from({ length: 30 }, (_, i) => "word" + "abcdefghijklmnopqrstuvwxyz"[i % 26] + "abc"[Math.floor(i / 26)] + "x").join(", ");
  await A.evaluate(() => { document.getElementById("customBox").open = true; });
  await A.evaluate(v => { const t = document.getElementById("customWords"); t.value = v; t.dispatchEvent(new Event("input")); }, "too few words here");
  await click(A, "#useCustom"); await sleep(400);
  check(/at least 25/.test(await A.textContent("#actionError")), "too few own words is refused");
  await A.evaluate(v => { const t = document.getElementById("customWords"); t.value = v; t.dispatchEvent(new Event("input")); }, own);
  check(/30 words/.test(await A.textContent("#customCount")), "own words are counted as you type");
  await click(A, "#useCustom"); await sleep(700);
  await click(A, "#startGame"); await sleep(600);
  const words = (await cardsOf(P.Bo)).map(x => x.word);
  check(words.every(w => /^word[a-z][abc]x$/.test(w)), "the board is dealt from the leader's own words");
  check(await A.evaluate(() => [...document.getElementById("roomPack").options].some(o => o.value === "custom")), "Your own words is in the Words menu");
  check(!(await P.Bo.evaluate(() => document.getElementById("customWords").value)), "players never get the leader's word list");

  // ---- One screen: play to the end, recap shows ----
  const L = await mk("Solo");
  await L.goto(U + "?code=FALCON-42&pack=classic");
  await L.waitForSelector("#grid .card");
  await L.fill("#clueWord", "zqxv"); await L.click('#clueForm button[type="submit"]'); await sleep(200);
  await L.check("#quickPick");
  // Show the key to find the bomb, then hide it again and pick it.
  await L.click("#spyToggle"); await L.click("#spyYes"); await sleep(200);
  const lb = (await cardsOf(L)).findIndex(x => roleOf(x.cls) === "bomb");
  await L.click("#spyToggle");
  await L.evaluate(i => document.querySelectorAll("#grid .card")[i].click(), lb); await sleep(500);
  check(await L.isVisible("#recap") && /ZQXV/i.test(await L.textContent("#clueHistory")), "one-screen: clue history + recap at the end");

  check(!errs.length, "no page errors " + errs.join(" | "));
  await b.close();
  console.log(bad ? `${bad} problem(s)` : "all good");
  process.exit(bad ? 1 : 0);
})();
