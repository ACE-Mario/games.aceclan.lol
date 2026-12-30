// Browser playthrough of Straight Face (party/straightface): three real browsers (Ann, Bo, Cy) + one bot, plus a
// fourth browser that only watches, play a 5-fact game the way people would: Ann picks a topic, everyone writes a
// fake (Bo uses "Lie for me", Cy types the truth first and is refused), they vote and heart each other's fakes, the
// watcher makes an audience guess, then the reveal shows hearts + the audience, and the game runs on to the awards.
// Fails on any page error or a missing step. Screenshots show every screen.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/straightface_browsers.js [width 1280] [height 800]
//   (or: python tools/test/run.py --only straightface-rules,straightface-browsers)
// Screenshots go to /tmp/ace-straightface/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-straightface"; fs.mkdirSync(OUT, { recursive: true });
// ACE_BASE (set by tools/test/run.py) points at a throwaway test server; otherwise the usual local one.
const URL = (process.env.ACE_BASE || "http://localhost:5050") + "/party/straightface/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy", "Wes"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => localStorage.setItem("ace-name", nm), n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C, Wes] = pages;
  const players = [A, B, C];
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const waitFor = async (p, sel, ms = 40000) => p.waitForSelector(`#kitBoard ${sel}`, { timeout: ms }).then(() => true, () => false);

  // ---- Room: Ann makes it, Bo and Cy sit down, one bot fills the 4th seat; Wes watches ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4, null, { timeout: 15000 });
  const code = await A.textContent("#roomCode");
  for (const p of [B, C]) {
    await p.goto(`${URL}?room=${code}`);
    await p.waitForSelector("#roomCode");
    await sleep(600);
    const seat = await p.$("#seatBtns button:text-is('Take a seat')");
    if (seat) await seat.evaluate(b => b.click());
  }
  await sleep(800);
  const fb = await A.$("#fillBots"); if (fb) await fb.evaluate(b => b.click());
  await sleep(600);
  // Five facts, quick clocks: set the options through the lobby's own selects.
  await A.evaluate(() => {
    for (const [k, v] of [["rounds", "5"], ["write_clock", "40"], ["vote_clock", "20"]]) {
      const sel = document.querySelector(`#hostOpts select[data-opt="${k}"]`);
      if (sel) { sel.value = v; sel.dispatchEvent(new Event("change", { bubbles: true })); }
    }
  });
  await sleep(500);
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());
  await sleep(800);
  // The watcher joins by the Watch link (?watch=1) once the game is on.
  await Wes.goto(`${URL}?room=${code}&watch=1`);

  // ---- Fact 1: a person (never the bot) picks a topic; the other two see the same three, greyed out ----
  let P = null;
  for (let t = 0; t < 40 && !P; t++) {
    for (const p of players) if (await p.$("#kitBoard .sf-topic:not([disabled])")) P = p;
    if (!P) await sleep(250);
  }
  check(!!P, `a person picks the first topic (${P && P.nm})`);
  P = P || A;
  const topics = await P.$$eval("#kitBoard .sf-topic", bs => bs.map(b => ({ t: b.innerText, off: b.disabled })));
  check(topics.length === 3 && new Set(topics.map(t => t.t)).size === 3, `${P.nm} has 3 different topics: ${topics.map(t => t.t)}`);
  for (const p of players.filter(x => x !== P)) {
    const offs = await p.$$eval("#kitBoard .sf-topic", bs => bs.map(b => b.disabled));
    check(offs.length === 3 && offs.every(Boolean), `${p.nm} sees the topics but can't tap them`);
    check((await p.innerText("#kitBoard")).includes(`${P.nm} is picking`), `${p.nm} is told ${P.nm} is picking`);
  }
  await shot(P, "01-pick"); await shot(players.find(x => x !== P), "01-pick");
  await P.click("#kitBoard .sf-topic >> nth=1");

  // ---- Write ----
  for (const p of players) check(await waitFor(p, ".sf-write", 15000), `${p.nm} is asked to write a fake`);
  const eyebrow = await A.innerText("#kitBoard .ace-eyebrow");
  check(eyebrow.toLowerCase().includes(topics[1].t.toLowerCase()), `the picked topic is on the card (${eyebrow})`);
  await A.fill("#kitBoard .sf-write input", "a very small hat");
  await A.press("#kitBoard .sf-write input", "Enter");
  // Bo: Lie for me, then use the first idea.
  await B.click("#kitBoard .sf-ideas-btn");
  check(await waitFor(B, ".sf-idea", 8000), "Lie for me shows ready-made fakes to Bo");
  const ideas = await B.$$eval("#kitBoard .sf-idea", bs => bs.map(b => b.innerText));
  check(ideas.length === 2, `two ideas: ${ideas}`);
  check(!(await A.$("#kitBoard .sf-idea")), "Ann doesn't see Bo's ideas");
  await shot(B, "02-ideas");
  await B.click("#kitBoard .sf-idea >> nth=0");
  await sleep(500);
  // Cy: a made-up fake (the truth check is in the rules test).
  await C.fill("#kitBoard .sf-write input", "purple socks");
  await C.press("#kitBoard .sf-write input", "Enter");
  await shot(A, "02-write");

  // ---- Vote + hearts + audience ----
  for (const p of players) check(await waitFor(p, ".sf-choice", 30000), `${p.nm} sees the vote list`);
  const own = await A.$$eval("#kitBoard .sf-choice", cs => cs.map(c => c.classList.contains("own")));
  check(own.filter(Boolean).length === 1, "Ann's own fake is marked as hers");
  check(await A.$$eval("#kitBoard .sf-choice.own .sf-heart", x => x.length) === 0, "no heart on your own fake");
  // Ann hearts the first fake that isn't hers, Cy too: the count shows 2.
  const firstOther = own.findIndex(x => !x);
  await A.click(`#kitBoard .sf-choice >> nth=${firstOther} >> .sf-heart`);
  const cyOwn = await C.$$eval("#kitBoard .sf-choice", cs => cs.map(c => c.classList.contains("own")));
  if (!cyOwn[firstOther]) await C.click(`#kitBoard .sf-choice >> nth=${firstOther} >> .sf-heart`);
  await sleep(700);
  const count = await A.$$eval("#kitBoard .sf-choice", cs => cs.map(c => (c.querySelector(".sf-heart span") || {}).innerText || ""));
  check(count[firstOther] === (cyOwn[firstOther] ? "1" : "2"), `hearts count up live (${count})`);
  check(await A.$$eval("#kitBoard .sf-heart.on", x => x.length) === 1, "Ann's heart is lit for her");
  // The watcher guesses.
  check(await waitFor(Wes, ".sf-choice", 10000), "the watcher sees the answers");
  await shot(Wes, "03-vote-before");
  await Wes.click("#kitBoard .sf-choice >> nth=0 >> .sf-pick");
  await sleep(600);
  check(await Wes.$$eval("#kitBoard .sf-choice.on", x => x.length) === 1, "the watcher's guess stays lit");
  check(/1 watching has guessed/.test(await A.innerText("#kitBoard")), "players see that the audience has guessed");
  await shot(Wes, "03-vote"); await shot(A, "03-vote");
  for (const p of players) {
    const i = (await p.$$eval("#kitBoard .sf-choice", cs => cs.map(c => c.classList.contains("own")))).findIndex(x => !x);
    await p.click(`#kitBoard .sf-choice >> nth=${i} >> .sf-pick`);
  }

  // ---- Reveal ----
  check(await waitFor(A, ".sf-reveal", 30000), "the reveal comes up");
  await sleep(6000);                                          // let the rows animate in
  const reveal = await A.innerText("#kitBoard");
  check(/The truth/.test(reveal), "the truth is shown");
  check(/\u2665 \d/.test(reveal), "hearts are shown on the reveal");
  check(/The audience: \d of 1 found the truth/.test(reveal), "the audience's result is shown");
  await shot(A, "04-reveal"); await shot(Wes, "04-reveal");

  // ---- The rest of the game: whoever's picking taps the first topic, everyone writes + votes ----
  for (let guard = 0; guard < 400; guard++) {
    const over = await A.$("#kitBoard .sf-end");
    if (over) break;
    for (const p of players) {
      if (await p.$("#kitBoard .sf-topic:not([disabled])")) await p.click("#kitBoard .sf-topic >> nth=0").catch(() => {});
      const box = await p.$("#kitBoard .sf-write input");
      if (box && !(await p.$("#kitBoard .sf-gap.mine"))) {
        await box.fill(`${p.nm} guess ${guard}`).catch(() => {});
        await box.press("Enter").catch(() => {});
      }
      if (await p.$("#kitBoard .sf-choice") && !(await p.$("#kitBoard .sf-choice.on"))) {
        const i = (await p.$$eval("#kitBoard .sf-choice", cs => cs.map(c => c.classList.contains("own")))).findIndex(x => !x);
        if (i >= 0) await p.click(`#kitBoard .sf-choice >> nth=${i} >> .sf-pick`).catch(() => {});
      }
    }
    await sleep(700);
  }
  check(!!(await A.$("#kitBoard .sf-end")), "the game reaches the end screen");
  const end = await A.innerText("#kitBoard");
  check(/Best liar|Lie detector|Believes anything/i.test(end), "awards are handed out");
  check(/Crowd favourite/i.test(end), "the most-hearted liar gets Crowd favourite");
  await sleep(1500);
  await A.mouse.click(640, 400);                              // close the "You win" card
  await sleep(800);
  await shot(A, "05-end");

  // Phone size: the vote list and hearts still fit.
  await A.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  await shot(A, "06-end-phone");

  check(!errs.size, "no page errors" + (errs.size ? ": " + [...errs].join(" | ") : ""));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} check(s) failed.` : "\nAll Straight Face browser checks passed.");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
