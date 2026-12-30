// Leader tools browser test (shared/room.js + base.py seat moves + server.py kick), on ACE Kangaroo Court:
// Ann (leader), Bo and Cy play with bots; Dee joins mid-game and watches; Eve watches through a Watch link.
// Bo closes his page: Ann must see the red dot on Room, the "dropped out" card, and put Dee in Bo's seat with one
// click. Then Ann kicks Cy (Cy's page goes back to the start screen and can't come back in), swaps two seats with
// Move, and gives Eve (only watching) a bot's seat.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/leader_tools_browsers.js [--base http://localhost:5050] [--shots /tmp/leader-shots]
const { chromium } = require("playwright");
const fs = require("fs");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", process.env.ACE_BASE || "http://localhost:5050") + "/party/court/";
const SHOTS = arg("shots", "/tmp/leader-shots");
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
const check = (ok, m) => { console.log(ok ? "  ok  " : "  FAIL", m); if (!ok) problems.push(m); };

(async () => {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const errors = [];
  const open = async (n, url) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(nm => { if (nm) localStorage.setItem("ace-name", nm); localStorage.setItem("ace-court-fps", "2"); }, n);
    const p = await ctx.newPage();
    // Five pages drawing the 3D court share a few CPU cores on a test machine: a click can take well over
    // Playwright's usual 30 s to go through (seen in the cloud and on GitHub's runners), so give each step longer.
    p.setDefaultTimeout(90000);
    p.on("pageerror", e => errors.push(`${n}: ${e.message}`));
    if (url) await p.goto(url);
    return p;
  };
  const A = await open("Ann");
  await A.goto(BASE);
  await A.waitForSelector("#createBtn");
  await A.fill("#playerName", "Ann");
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await A.textContent("#roomCode");
  console.log("room", code);
  const B = await open("Bo", BASE + "?room=" + code);
  const C = await open("Cy", BASE + "?room=" + code);
  await sleep(1200);
  await A.locator("#adminBox").screenshot({ path: `${SHOTS}/00-lobby-tools.png` });
  check(await A.locator("#adminPeople li").count() === 3, "lobby: Leader tools lists the 3 people");
  await A.click("#fillBots");
  await sleep(500);
  // "Someone leaves" (keepseat): a bot would take Bo's seat a minute after he goes, and this test is about the
  // leader doing it by hand, so turn it off. Its own test is server/playtest/seats_check.py.
  const keep = A.locator('#hostOpts [data-opt="keepseat"]');
  check(await keep.count() === 1 && /Someone leaves/.test(await A.locator("#hostOpts").innerText()),
    "lobby: the leader sees the Someone leaves option");
  await keep.selectOption("off");
  await A.click("#startGame");
  await A.waitForSelector(".kc-gate .btn, .kc-canvas", { timeout: 30000 });
  const D = await open("Dee", BASE + "?room=" + code);
  const E = await open("", BASE + "?room=" + code + "&watch=1");
  await sleep(1500);
  const st = () => A.evaluate(() => ({ seats: AceRoom.__state().seats.map(x => x.name), players: AceRoom.__state().players.map(p => [p.name, p.online, p.kicked]) }));
  // Wait (up to `ms`) until Ann's page shows seats that pass `ok`, then return them. Five browsers drawing the 3D
  // court on a small test machine can be slow, so a fixed sleep after each click sometimes looked too early.
  const until = async (ok, ms = 10000) => {
    const end = Date.now() + ms; let s = await st();
    while (!ok(s) && Date.now() < end) { await sleep(250); s = await st(); }
    return s;
  };
  console.log("seats", (await st()).seats.join(", "));

  // Bo drops out
  await B.context().close();
  await A.waitForSelector(".stage-drawer-btn.alert", { timeout: 25000 }).catch(() => {});
  check(await A.locator(".stage-drawer-btn.alert").count() === 1, "red dot on the Room button after Bo drops out");
  await A.screenshot({ path: `${SHOTS}/01-dot.png` });
  await A.click(".stage-drawer-btn");
  await sleep(500);
  const card = A.locator(".admin-alert");
  check(await card.count() === 1 && /Bo/.test(await card.innerText()), "dropped-out card for Bo");
  await A.locator("#adminBox").screenshot({ path: `${SHOTS}/02-dropped-card.png` });
  await card.locator("button", { hasText: "Put Dee in" }).click();
  let s = await until(s => s.seats.includes("Dee"));
  await sleep(300);
  check(s.seats.includes("Dee") && !s.seats.includes("Bo"), "Dee has Bo's seat: " + s.seats.join(", "));
  check(await A.locator(".stage-drawer-btn.alert").count() === 0, "red dot gone");

  // Kick Cy
  const person = n => A.locator("#adminPeople li").filter({ has: A.locator(".who b", { hasText: new RegExp("^" + n + "( \\(you\\))?$") }) });
  const row = person("Cy");
  // Kick asks "Sure? Kick" and only waits 4 s for the second tap. On a slow test machine two real clicks can be
  // further apart than that, so press it twice inside the page, checking the button asks first.
  const asked = await row.locator("button", { hasText: "Kick" }).evaluate(b => { b.click(); const t = b.textContent; b.click(); return t; });
  check(asked === "Sure? Kick", "Kick asks before it kicks: " + asked);
  s = await until(s => !s.seats.includes("Cy"));
  await C.locator("#startView").waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  check(!s.seats.includes("Cy"), "Cy's seat went to a bot: " + s.seats.join(", "));
  check(await C.locator("#startView").isVisible().catch(() => false), "Cy's page is back on the start screen");
  console.log("  Cy sees:", (await C.locator("#startView").innerText().catch(() => "")).split("\n").find(l => /removed/.test(l)) || "-");
  await C.goto(BASE + "?room=" + code);
  await sleep(1500);
  check(/removed (you )?from this room|removed you/.test(await C.locator("body").innerText()), "Cy can't come straight back in");

  // Move: swap Ann with seat of Dee
  const annRow = person("Ann");
  const deeSeat = s.seats.indexOf("Dee");
  await annRow.locator("select.menu").selectOption(String(deeSeat));
  s = await until(s => s.seats[deeSeat] === "Ann");
  check(s.seats[deeSeat] === "Ann", "Move swapped Ann into Dee's seat: " + s.seats.join(", "));

  // Spectator Eve into a bot's seat
  // The panel doesn't redraw while one of its menus has focus (room.js keeps an open menu from closing under you),
  // and the Move menu above keeps focus after it's used: click away, then give the list a moment to redraw.
  await A.evaluate(() => document.activeElement && document.activeElement.blur());
  const eRow = A.locator("#adminPeople li", { hasText: "watching (link)" });
  await eRow.first().waitFor({ timeout: 10000 }).catch(() => {});
  check(await eRow.count() === 1, "the Watch-link spectator is listed");
  const botSeat = s.seats.findIndex(n => /^Bot/.test(n));
  await eRow.locator("select.menu").selectOption(String(botSeat));
  s = await until(s => s.seats[botSeat] === "Spectator");
  await sleep(500);
  check(s.seats[botSeat] === "Spectator", "the spectator took a bot's seat: " + s.seats.join(", "));
  const eState = await E.evaluate(() => AceRoom.__state() && { spectating: AceRoom.__state().spectating, mySeat: AceRoom.__state().mySeat });
  check(eState && !eState.spectating && eState.mySeat === botSeat, "the spectator's page knows it's playing now");
  await A.locator("#adminBox").screenshot({ path: `${SHOTS}/03-tools-ingame.png` });
  check(!errors.length, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await browser.close();
  console.log(problems.length ? `${problems.length} problem(s)` : "all good");
  process.exit(problems.length ? 1 : 0);
})();
