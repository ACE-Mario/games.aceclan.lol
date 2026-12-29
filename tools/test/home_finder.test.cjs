// Browser test for the home page game finder (index.html + shared/shelves.js + home.css).
//   node tools/test/home_finder.test.cjs        (serves the repo itself on a free port; no games server needed)
// The games server is faked with page.route: first switched off (cards that need it get marked, the server pill
// shows "Works now"), then switched on (marks go, Live now shows a made-up room). Also checks the kind chips,
// "New" badges, "Pick for us", search, the size filter, phone layout (no sideways scroll) and no page errors.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const net = require("net");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
function check(ok, msg) { console.log((ok ? "ok - " : "FAIL - ") + msg); if (!ok) { failed++; process.exitCode = 1; } }

function freePort() {
  return new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
}

(async () => {
  const port = await freePort();
  const py = process.platform === "win32" ? "python" : "python3";
  const web = spawn(py, ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore", windowsHide: true });
  await wait(900);
  const base = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch();
  try {
    // ---- Desktop, server OFF ----
    let up = false;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/health", (r) => (up ? r.fulfill({ status: 200, body: "ok" }) : r.fulfill({ status: 503, body: "off" })));
    await page.route("**/api/live", (r) => r.fulfill({ contentType: "application/json",
      body: JSON.stringify({ games: [{ game: "sketch", room: "ABCD", players: ["Mario", "Bot"], inGame: false, title: "Sketch & Guess" }] }) }));
    await page.route("**/api/rejoin", (r) => r.fulfill({ contentType: "application/json", body: "{}" }));
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector(".games").aceFinder && document.querySelector("#serverPill.down"));
    await wait(300);

    const counts = await page.evaluate(() => ({
      cards: document.querySelectorAll(".games a.game").length,
      needs: document.querySelectorAll(".games a.game.needs-server").length,
      offline: document.querySelectorAll(".games a.game[data-offline]").length,
      badges: document.querySelectorAll(".games .new-badge").length,
    }));
    check(counts.cards > 30, `home shows the game cards (${counts.cards})`);
    check(counts.needs === counts.cards - counts.offline, `server off: every card without data-offline says it needs the server (${counts.needs})`);
    check(await page.isVisible('.kind-chip[data-kind="offline"]'), "server off: the Works now chip shows");

    await page.click("#serverPill");
    await wait(200);
    const shown = await page.$$eval(".games a.game", (as) => as.filter((a) => !a.hidden && !a.closest(".shelf").hidden).map((a) => a.hasAttribute("data-offline")));
    check(shown.length > 0 && shown.every(Boolean), `clicking the pill shows only games that work now (${shown.length})`);
    await page.click('.kind-chip[data-kind="offline"]');   // tap again: clears

    // Kind chip: Drawing
    await page.click('.kind-chip[data-kind="drawing"]');
    const drawn = await page.$$eval(".games a.game", (as) => as.filter((a) => !a.hidden && !a.closest(".shelf").hidden)
      .map((a) => [...a.querySelectorAll(".tags span")].some((s) => /draw/i.test(s.textContent))));
    check(drawn.length >= 2 && drawn.every(Boolean), `Drawing chip shows only drawing games (${drawn.length})`);
    await page.click('.kind-chip[data-kind="drawing"]');

    // New badges match data-added within 14 days
    const fresh = await page.evaluate(() => [...document.querySelectorAll(".games a.game")].filter((a) => AceShelves.isNew(a)).length);
    check(fresh === counts.badges, `"New" badge on every recently added game (${fresh})`);

    // Search + size
    await page.fill(".finder-search input", "poker");
    const hits = await page.$$eval(".games a.game", (as) => as.filter((a) => !a.hidden && !a.closest(".shelf").hidden).map((a) => a.querySelector("h3").textContent));
    check(hits.some((t) => /poker/i.test(t)), `search finds Poker (${hits.join(", ")})`);
    await page.fill(".finder-search input", "");
    await page.selectOption(".finder-size select", "1");
    const solo = await page.$$eval(".games a.game", (as) => as.filter((a) => !a.hidden && !a.closest(".shelf").hidden).map((a) => a.querySelector(".tags span").textContent));
    check(solo.length > 0 && solo.every((t) => !/^([2-9]|1\d)\s*[–-]/.test(t)), `"Just me" hides games that need 2+ (${solo.length} left)`);
    await page.selectOption(".finder-size select", "any");

    // Pick for us: picks a showing game, Another changes it, Esc closes, Play opens it
    await page.click('.shelf-tabs button[data-shelf="shelf-party"]');
    await page.click("#pickBtn");
    check(await page.isVisible(".pick-spot"), "Pick for us opens the spotlight");
    const first = await page.textContent(".pick-spot h3");
    const party = await page.$$eval(".shelf-party a.game h3", (hs) => hs.map((h) => h.textContent));
    check(party.includes(first), `the pick is from the Party tab that's showing (${first})`);
    await page.click(".pick-again");
    const second = await page.textContent(".pick-spot h3");
    check(second !== first, `Another picks a different game (${second})`);
    await page.keyboard.press("Escape");
    check(!(await page.isVisible(".pick-spot")), "Esc closes the spotlight");
    await page.click("#pickBtn");
    const going = await page.textContent(".pick-spot h3");
    await Promise.all([page.waitForNavigation(), page.click(".pick-go")]);
    check(/\/party\//.test(page.url()), `Play opens the picked game (${going} -> ${page.url().replace(base, "")})`);

    // ---- Server comes ON: the page notices by itself (re-checks every 30 s while off) ----
    await page.goto(base);
    await page.waitForFunction(() => document.querySelector("#serverPill.down") && document.querySelector(".games").aceFinder);
    up = true;
    await page.waitForFunction(() => document.querySelector("#serverPill.up"), null, { timeout: 40000 });
    await wait(300);
    check(await page.$$eval(".games a.game.needs-server", (a) => a.length) === 0, "server on: the needs-server marks go");
    check(!(await page.isVisible('.kind-chip[data-kind="offline"]')), "server on: the Works now chip goes");
    await page.waitForSelector("#liveNow:not([hidden])", { timeout: 5000 }).catch(() => {});
    check(await page.isVisible("#liveNow"), "server on: Live now shows the made-up room");
    check(!errors.length, "no page errors on desktop " + errors.join(" | "));
    await page.close();

    // ---- Phone ----
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const perr = [];
    phone.on("pageerror", (e) => perr.push(e.message));
    await phone.goto(base);
    await phone.waitForFunction(() => document.querySelector(".games").aceFinder);
    await wait(500);
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(wide <= 0, `phone: no sideways scroll (${wide}px extra)`);
    const searchW = await phone.$eval(".finder-search", (e) => e.getBoundingClientRect().width);
    check(searchW > 150, `phone: search box is usable (${Math.round(searchW)}px)`);
    check(!perr.length, "no page errors on phone " + perr.join(" | "));
    await phone.close();

    // ---- Discord picker builds the same finder from the home page ----
    const dc = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const derr = [];
    dc.on("pageerror", (e) => derr.push(e.message));
    await dc.goto(base + "discord/").catch(() => {});
    await dc.waitForFunction(() => document.querySelector("#shelves") && document.querySelector("#shelves").aceFinder, null, { timeout: 8000 }).catch(() => {});
    check(await dc.evaluate(() => !!(document.querySelector("#shelves") || {}).aceFinder), "Discord picker builds the finder too");
    check(!(await dc.isVisible('.kind-chip[data-kind="offline"]')), "Discord picker never shows Works now");
  } finally {
    await browser.close();
    web.kill();
  }
  console.log(failed ? `${failed} failed` : "all passed");
})();
