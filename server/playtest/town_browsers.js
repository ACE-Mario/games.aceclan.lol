// Town of ACE browser test (party/town): Ann (leader) and Bo play with bots, every extra role ticked, 1 minute days.
// Checks the lobby's deal preview + balance meter, the role card, the "In this town" role list, dawn news, a
// whisper (Bo gets it; the text never reaches a bot seat's view... the server test covers that), the 🏷 player
// marks (kept on reload), the Trials pane, and that nothing on the page throws. Screenshots go to --shots.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/town_browsers.js [--base http://localhost:5050] [--shots /tmp/town-shots]
const { chromium } = require("playwright");
const fs = require("fs");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("base", process.env.ACE_BASE || "http://localhost:5050") + "/party/town/";
const SHOTS = arg("shots", "/tmp/town-shots");
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(SHOTS, { recursive: true });
const problems = [];
const check = (ok, m) => { console.log(ok ? "  ok  " : "  FAIL", m); if (!ok) problems.push(m); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (n, url, w = 1440, h = 900) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await ctx.addInitScript(nm => { if (nm) localStorage.setItem("ace-name", nm); }, n);
    const p = await ctx.newPage();
    p.setDefaultTimeout(60000);
    p.on("pageerror", e => errors.push(`${n}: ${e.message}`));
    if (url) await p.goto(url);
    return p;
  };
  const st = p => p.evaluate(() => AceRoom.__state());
  const until = async (p, ok, ms = 90000) => {
    const end = Date.now() + ms; let s = await st(p);
    while (!(s && ok(s)) && Date.now() < end) { await sleep(300); s = await st(p); }
    return s;
  };

  const A = await open("Ann");
  await A.goto(BASE);
  await A.waitForSelector("#createBtn");
  await A.fill("#playerName", "Ann");
  // Every extra role, short days and nights.
  await A.evaluate(() => {
    document.querySelectorAll('#startView [data-opt="extras"] input').forEach(b => { b.checked = true; });
    document.querySelector('#startView [data-opt="day"]').value = "60";
    document.querySelector('#startView [data-opt="night"]').value = "30";
    document.querySelector('#startView [data-opt="firstkill"]').value = "no";          // both people alive on day 1
  });
  await A.click("#createBtn");
  await A.waitForFunction(() => (document.getElementById("roomCode") || {}).textContent?.length === 4);
  const code = await A.textContent("#roomCode");
  console.log("room", code);
  const B = await open("Bo", BASE + "?room=" + code, 390, 844);         // Bo is on a phone
  await sleep(1200);
  await A.click("#fillBots");
  await sleep(1200);
  check(await A.locator("#twPreview").isVisible(), "lobby: This deal card is shown");
  const pv = await A.textContent("#twPreviewRoles");
  check(/Seer/.test(pv) && /extra role/.test(pv), "lobby preview lists the roles: " + pv);
  check(/even|town|wolves/i.test(await A.textContent("#twMeterText")), "balance meter has a reading");
  await A.screenshot({ path: `${SHOTS}/00-lobby.png` });
  await A.click("#startGame");
  let s = await until(A, s => s.started && s.phase === "night");
  check(!!s.role && !!s.role.name, "Ann has a role: " + (s.role && s.role.name));
  check(await A.locator("#twSetupText li").count() >= 3, "In this town lists each role with what it does");
  await A.screenshot({ path: `${SHOTS}/01-night.png` });
  await B.screenshot({ path: `${SHOTS}/01-night-phone.png` });

  // Dawn news card
  s = await until(A, s => s.phase === "dawn" || s.over);
  if (!s.over) {
    await sleep(400);
    check(await A.locator("#twNews").isVisible(), "dawn: the morning news card is up");
    await A.screenshot({ path: `${SHOTS}/02-dawn.png` });
  }
  // Day: Ann whispers to Bo (if both are alive), marks a bot as Suspect.
  s = await until(A, s => s.phase === "day" || s.over);
  if (!s.over) {
    const ann = s.mySeat, bo = s.people.findIndex(p => p.name === "Bo");
    if (s.alive && s.people[bo].alive) {
      const card = A.locator(`#twGrid li[data-key="${bo}"] .tw-whisper`);
      check(await card.count() === 1, "Bo's card has a whisper button");
      await card.click();
      check(await A.locator("#twWhisperTo").isVisible(), "whispering-to chip shows");
      await A.fill("#twText", "psst I trust you");
      await A.press("#twText", "Enter");
      const sb = await until(B, s => s.chat.some(m => m.ch === "whisper" && /psst/.test(m.text)), 8000);
      check(sb.chat.some(m => m.ch === "whisper"), "Bo got Ann's whisper");
      const pub = await until(A, s => s.chat.some(m => m.kind === "whisper" && m.ch === "town"), 4000);
      check(pub.chat.some(m => m.kind === "whisper" && m.ch === "town" && /whispers to Bo/.test(m.text)), "the town sees that Ann whispered to Bo");
      await B.click('.tw-bt[data-pane="chat"]').catch(() => {});
      await B.screenshot({ path: `${SHOTS}/03-whisper-phone.png` });
    }
    const bot = s.people.findIndex(p => p.bot && p.alive);
    if (bot >= 0 && ann != null) {
      await A.selectOption(`#twGrid li[data-key="${bot}"] .tw-mark`, "sus");
      await sleep(300);
      check(/Suspect/.test(await A.textContent(`#twGrid li[data-key="${bot}"] .tw-plate`)), "the Suspect mark shows on the card");
      await A.reload();
      await A.waitForSelector(`#twGrid li[data-key="${bot}"]`);
      await sleep(800);
      check(/Suspect/.test(await A.textContent(`#twGrid li[data-key="${bot}"] .tw-plate`)), "marks survive a reload");
    }
    await A.screenshot({ path: `${SHOTS}/04-day.png` });
  }
  // Play on until a trial has happened (or the game ends), then check the Trials pane.
  s = await until(A, s => (s.trialLog || []).length > 0 || s.over, 240000);
  await A.click('.tw-bt[data-pane="trials"]');
  await sleep(300);
  if ((s.trialLog || []).length) check(/Day \d/.test(await A.textContent("#twTrials")), "Trials pane lists the trial");
  await A.screenshot({ path: `${SHOTS}/05-trials.png` });
  // Hurry to the end with the leader's Skip button, then the end screen.
  // Each phase gets 8 s before it's skipped: bots make their move 2-7 s into a phase (BOT_THINK in town.py), and
  // skipping every phase straight away meant the wolves never killed and the town never voted. Phases nobody acts
  // in (dawn news, verdict) are skipped at once.
  // Ann and Bo are people who stop playing here, so the game can't always end by itself: if Ann is the town's only
  // wolf, nobody kills at night and the bots may never vote her out (that failed on GitHub after 10 minutes). So after
  // 150 s the leader ends it with End game (two clicks: End game, then "End it for everyone?"), and the check is
  // that the game is over and the end screen shows, either way. The log says which one happened.
  let seen = "", since = Date.now();
  for (const end = Date.now() + 150000; Date.now() < end;) {
    const now = await st(A);
    if (now.over) break;
    const key = now.phase + " " + now.day;
    if (key !== seen) { seen = key; since = Date.now(); }
    if (now.phase === "dawn" || now.phase === "verdict" || Date.now() - since > 8000) {
      await A.evaluate(() => { const b = document.getElementById("adminSkip"); if (b && !b.disabled) b.click(); });
    }
    await sleep(700);
  }
  if (!(await st(A)).over) {
    console.log("     (no winner after 150 s of play: the leader ends the game)");
    await A.evaluate(() => { const b = document.getElementById("adminEnd"); b.click(); b.click(); });
    await until(A, s => s.over, 15000);
  }
  s = await st(A);
  check(s.over, "the game finished: " + s.result);
  await sleep(600);
  await A.screenshot({ path: `${SHOTS}/06-end.png`, fullPage: true });
  check(!errors.length, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
  await browser.close();
  console.log(problems.length ? `${problems.length} problem(s)` : "All good.");
  process.exit(problems.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
