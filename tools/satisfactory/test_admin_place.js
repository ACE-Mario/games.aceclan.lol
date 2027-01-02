// Browser test for "Place the city" on the Satisfactory admin page, against tools/satisfactory/admin_api_mock.py.
//   node tools/satisfactory/test_admin_place.js     (starts the mock itself on port 5079, twice: new mod, then --old)
// Signs in, opens the tab, finds the best spot on the mock's made-up hills, checks the fit summary, turns it,
// places it (two-step confirm), checks the history, takes it down again. With --old: the "needs 1.8.0" note.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const PORT = 5079;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { console.error("FAIL: " + msg); process.exitCode = 1; throw new Error(msg); }
function check(ok, msg) { if (!ok) fail(msg); console.log("ok - " + msg); }

async function withMock(args, fn) {
  const mock = spawn("python3", [path.join(ROOT, "tools/satisfactory/admin_api_mock.py"), "--port", String(PORT), ...args], { stdio: "ignore" });
  await wait(800);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 1500 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`http://localhost:${PORT}/satisfactory/admin/`);
    await page.fill("#key", "testkey-testkey-1");
    await page.click("#keyform button");
    await page.waitForSelector("#app:not([hidden])");
    await page.click('[data-tab="place"]');
    await fn(page);
    check(!errors.length, "no page errors " + errors.join(" | "));
  } finally { await browser.close(); mock.kill(); }
}

(async () => {
  await withMock([], async (page) => {
    await page.waitForFunction(() => !document.getElementById("pfind").disabled, null, { timeout: 30000 });
    check(/pieces ready/.test(await page.textContent("#pmsg")), "plan loaded");
    await page.click("#pfind");
    await page.waitForSelector("#presult:not([hidden])", { timeout: 120000 });
    const spots = await page.$$eval("#pspots button", (b) => b.map((x) => x.textContent));
    check(spots.length > 0, `found ${spots.length} spots: ${spots[0]}`);
    const sum = await page.textContent("#psummary");
    check(/ramps/.test(sum) && /skirt walls/.test(sum), "fit summary: " + sum.replace(/\s+/g, " ").slice(0, 160));
    check(!/over water/.test(sum), "best spot isn't over water");
    // turn it, and it fits again
    const before = await page.textContent("#psummary");
    await page.click("#pturn");
    await page.waitForFunction((b) => document.getElementById("psummary").textContent !== b, before, { timeout: 30000 });
    check(/turned (90|180|270|0)°/.test(await page.textContent("#psummary")), "turned and refitted");
    // place: two steps
    await page.click("#pplace");
    check(await page.isVisible("#pconfirm"), "asks before building");
    await page.click("#pyes");
    await page.waitForFunction(() => /Done:/.test(document.getElementById("pmsg").textContent), null, { timeout: 60000 });
    const msg = await page.textContent("#pmsg");
    const built = +msg.match(/Done: ([\d,]+)/)[1].replace(/,/g, "");
    check(built > 50000, "built " + built + " pieces");
    check(/Mall spots/.test(await page.textContent("#psummary")), "lists where each mall goes");
    await page.waitForSelector("#phistory button");
    check(/acecity-/.test(await page.textContent("#phistory")), "history lists it");
    await page.click("#phistory button");
    check(/Yes, remove/.test(await page.textContent("#phistory button")), "take down asks first");
    await page.click("#phistory button");
    await page.waitForFunction(() => /Nothing placed/.test(document.getElementById("phistory").textContent), null, { timeout: 10000 });
    check(true, "taken down");
  });
  await withMock(["--old"], async (page) => {
    await page.waitForFunction(() => /1\.8\.0/.test(document.getElementById("pmsg").textContent), null, { timeout: 30000 });
    check(true, "old mod: says it needs 1.8.0");
  });
  console.log(process.exitCode ? "FAILED" : "test_admin_place: all good");
})().catch((e) => { console.error(e); process.exit(1); });
