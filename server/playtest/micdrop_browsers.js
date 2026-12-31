// Browser playthrough of Mic Drop (party/micdrop): three real browsers (Ann, Bo, Cy) + one bot play a one-round
// game the way people would, and check the Dec 29 changes:
//   * the club set is behind the page
//   * tapping a rhyme chip puts the word on the end of your line, and the note says "rhymes" / "callout"
//   * a line typed but never saved (no Enter, no blur) is still performed when the clock runs out (draft autosave),
//     and is NOT the house's line
//   * a saved line marks you done, editing it again takes "done" back (the phase doesn't end under you)
//   * the stage shows the battle and the fire button floats flames, the vote counts, the end screen shows awards
// Fails on any page error or a missing step.
//
//   python server/server.py --local            # in another terminal (or ACE_BASE=http://host:port)
//   node server/playtest/micdrop_browsers.js [width 1280] [height 800]
// Screenshots go to /tmp/ace-micdrop/ (SHOTDIR=... to change).
const { chromium } = require("playwright");
const fs = require("fs");
const [W = "1280", H = "800"] = process.argv.slice(2);
const OUT = process.env.SHOTDIR || "/tmp/ace-micdrop"; fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.ACE_BASE || "http://localhost:5050";
const URL = `${BASE}/party/micdrop/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) fails.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errs = new Set(), pages = [];
  for (const n of ["Ann", "Bo", "Cy"]) {
    const ctx = await browser.newContext({ viewport: { width: +W, height: +H } });
    await ctx.addInitScript(nm => { localStorage.setItem("ace-name", nm); localStorage.setItem("micdrop-speaker", "off"); }, n);
    const p = await ctx.newPage(); p.nm = n;
    p.on("pageerror", e => errs.add(`${n} pageerror: ${e.message}`));
    p.on("console", m => { if (m.type() === "error" && !/404|favicon|Failed to load resource|net::/.test(m.text())) errs.add(`${n} console: ${m.text().slice(0, 300)}`); });
    pages.push(p);
  }
  const [A, B, C] = pages;
  const shot = async (p, name) => p.screenshot({ path: `${OUT}/${name}-${p.nm}.png` });
  const waitFor = async (p, sel, ms = 40000) => p.waitForSelector(`#kitBoard ${sel}`, { timeout: ms }).then(() => true, () => false);

  // ---- Room: 1 round, words only (no robot voice in a headless browser), 90 s to write, 12 s to vote ----
  await A.goto(URL);
  await A.waitForSelector("#createBtn", { timeout: 15000 });
  check(await A.$(".ace-set.set-club") !== null, "the club set is painted behind the page");
  await A.selectOption("#startView [data-opt=rounds]", "1");
  await A.selectOption("#startView [data-opt=voice]", "text");
  await A.selectOption("#startView [data-opt=clock]", "90");
  await A.selectOption("#startView [data-opt=vote]", "12");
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
  await shot(A, "00-lobby");
  await A.evaluate(() => document.getElementById("startGame").click());

  // ---- Writing ----
  for (const p of pages) check(await waitFor(p, ".md-write", 15000), `${p.nm} is asked to write bars`);
  await shot(A, "01-write");

  // Ann: tap a rhyme chip under line 1, then type in front of it, then save with Enter.
  const chip = await A.$(".md-verse .md-given .md-chip");
  check(!!chip, "Ann sees rhyme chips under the game's line");
  const word = chip ? (await chip.innerText()).trim() : "";
  if (chip) await chip.click();
  const box = A.locator(".md-verse .md-yours input").first();
  check((await box.inputValue()).endsWith(word), `tapping "${word}" put it on the end of Ann's line`);
  await box.focus();
  await A.keyboard.press("Home");
  await A.keyboard.type("Bo I am here to say ");
  await sleep(300);
  const note = await A.locator(".md-verse .md-yours .md-note").first().innerText();
  check(/rhymes/.test(note), `the note says it rhymes ("${note}")`);
  check((await A.locator(".md-verse .md-yours .md-flow").first().innerText()).startsWith("flow:"), "the flow counter shows syllables");
  await A.keyboard.press("Enter");
  // Ann's second line, saved too: Ann is now done.
  const box2 = A.locator(".md-verse .md-yours input").nth(1);
  await box2.fill("and that is the end of my very short " + word);
  await box2.press("Enter");
  await sleep(800);
  check(await A.$(".md-done") !== null, "Ann is marked done after saving both lines");
  // Editing again takes "done" back (shown once the server says so).
  await box2.focus();
  await A.keyboard.type(" again");
  await sleep(1600);
  check(await A.$(".md-done") === null, "changing a saved line makes Ann not done again (until Enter)");
  await box2.press("Enter");

  // Bo: types both lines and never presses Enter or leaves the box: the drafts must still be performed.
  const boLine = "this line was never saved but still gets played";
  const bBoxes = B.locator(".md-verse .md-yours input");
  await bBoxes.nth(0).click();
  await B.keyboard.type(boLine, { delay: 5 });
  await sleep(1200);                                   // the draft goes out after a short pause
  // Cy: saves line 1 only, then waits: line 2 is written by the house.
  const cBoxes = C.locator(".md-verse .md-yours input");
  await cBoxes.nth(0).fill("Cy is here with a line for the crowd");
  await cBoxes.nth(0).press("Enter");
  await sleep(500);
  await shot(B, "02-writing");
  // The leader skips the rest of the writing clock.
  await A.evaluate(() => { const b = document.getElementById("adminSkip"); if (b) b.click(); });

  // ---- Perform -> vote -> result, for every battle ----
  check(await waitFor(A, ".md-stage", 100000), "the first battle hits the stage");
  await shot(A, "03-stage");
  // Fire taps from whoever isn't rapping (try everyone; the page disables it for the rapper).
  const seenLines = new Set();
  let flamed = false, voted = 0;
  const end = Date.now() + 240000;
  while (Date.now() < end) {
    const over = await A.$("#kitBoard .md-over");
    if (over) break;
    // The battle on stage, from the room state: every line of both verses (the house's and the players').
    // Reading the state as well as the on-screen lyric means a slow loop on a busy CI runner can't miss a line
    // that was only on screen for a couple of seconds (that's what made this check flaky on GitHub).
    const staged = await A.evaluate(() => {
      const s = window.AceRoom && AceRoom.__state && AceRoom.__state();
      const b = s && s.pub && s.pub.battle;
      return b ? b.verses.flatMap(v => v.lines.map(l => l.text || "")) : [];
    }).catch(() => []);
    staged.forEach(l => seenLines.add(l.replace(/\s+/g, " ").trim()));
    for (const p of pages) {
      const lyric = await p.$("#kitBoard .md-lyric");
      if (lyric) seenLines.add((await lyric.innerText()).replace(/\s+/g, " ").trim());
      const fire = await p.$("#kitBoard .md-fire:not([disabled])");
      if (fire) { await fire.click().catch(() => {}); if (await p.$(".md-flame")) flamed = true; }
      const vote = await p.$("#kitBoard .md-vote button.btn.primary:not([disabled])");
      if (vote) { await vote.click().catch(() => {}); voted++; }
    }
    await sleep(250);
  }
  check([...seenLines].some(l => l.includes("never saved")), "Bo's unsaved draft line was performed (not replaced by the house)");
  check(flamed, "fire taps float flames off the rapper's plate");
  check(voted > 0, "the crowd could vote");

  // ---- End screen ----
  check(await waitFor(A, ".md-over", 30000), "the game reaches the end screen");
  await sleep(800);
  check(await A.$(".md-awards .md-award") !== null, "the end screen shows awards");
  const hist = await A.locator(".md-history").innerText();
  check(hist.length > 0, "every battle is listed");
  await shot(A, "04-over");
  check(errs.size === 0, "no page errors" + (errs.size ? ": " + [...errs].join(" | ") : ""));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} check(s) failed` : "\nall checks passed");
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
