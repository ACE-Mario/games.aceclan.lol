// Browser test for "Take down a build" on the Satisfactory admin page, against tools/satisfactory/admin_api_mock.py.
//   node tools/satisfactory/test_admin_area.js        (starts the mock itself on port 5078, twice: new mod, then --old)
// Signs in, drags a box over the made-up base, checks the preview (count, types, refund, the player warning, the
// Space Elevator that can't go), unticks the foundations, deletes with the two-step confirm, then undoes it.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const PORT = 5078;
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
    await page.click('[data-tab="area"]');   // the area card lives on its own tab since Dec 30
    await fn(page);
    check(!errors.length, "no page errors " + errors.join(" | "));
  } finally { await browser.close(); mock.kill(); }
}

/** Drags a box between two game points (cm) on the area map. */
async function dragBox(page, a, b) {
  await page.click("#adraw");
  const pts = await page.evaluate(([a, b]) => {
    const el = document.getElementById("amap"), m = el.aceMap, r = el.getBoundingClientRect();
    m.setView([-(a.y + b.y) / 200, (a.x + b.x) / 200], 1, { animate: false });   // zoom to the box first
    const s = (p) => { const q = m.latLngToContainerPoint([-p.y / 100, p.x / 100]); return { x: r.left + q.x, y: r.top + q.y }; };
    return [s(a), s(b)];
  }, [a, b]);
  await page.mouse.move(pts[0].x, pts[0].y);
  await page.mouse.down();
  await page.mouse.move((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2, { steps: 5 });
  await page.mouse.move(pts[1].x, pts[1].y, { steps: 5 });
  await page.mouse.up();
}

(async () => {
  await withMock([], async (page) => {
    // Whole base: 100 foundations, 4 smelters, 4 constructors, 4 belts, a pole, a wire = 114, plus the Space Elevator (stays)
    await dragBox(page, { x: -500, y: -500 }, { x: 8000, y: 8000 });
    await page.waitForFunction(() => /114/.test(document.getElementById("asummary").textContent));
    check(true, "preview counts 114 buildings in the box");
    const s = await page.textContent("#asummary");
    check(/Mario/.test(s), "warns that Mario is standing in the box");
    check(/Space Elevator/.test(s), "says the Space Elevator can't be removed");
    check(/Foundation 8m x 4m/.test(await page.textContent("#atypes")), "lists types by name");
    check(/Concrete/.test(await page.textContent("#arefund")), "shows the refund");
    check((await page.$$eval(".leaflet-overlay-pane canvas", (c) => c.length)) >= 1, "draws the buildings on a canvas");

    // Keep the foundations: untick them and the count drops to 14
    await page.uncheck('#atypes input[data-key*="Foundation"]');
    await page.waitForFunction(() => / 14 building/.test(" " + document.getElementById("asummary").textContent.replace(/\s+/g, " ")));
    check(/kept/.test(await page.textContent("#atypes")), "unticked foundations stay listed as kept");
    check((await page.textContent("#adelete")).includes("Delete 14"), "Delete button names the count");

    // Two-step delete, refund to Mario
    await page.selectOption("#arefundto", "Mario");
    await page.click("#adelete");
    check(await page.isVisible("#aconfirm"), "first press only asks");
    check(/Mario/.test(await page.textContent("#aconfirmtext")), "the question names who gets the refund");
    await page.click("#ayes");
    await page.waitForFunction(() => /Took down 14/.test(document.getElementById("toast").textContent));
    check(true, "delete runs and reports 14 taken down");
    check(await page.isHidden("#apreview"), "box clears after the delete");
    await page.waitForFunction(() => /14 buildings taken down/.test(document.getElementById("ahistory").textContent));
    check(true, "the delete shows in the undo list");
    await page.click('[data-tab="log"]');
    await page.waitForFunction(() => /Took down 14/.test(document.getElementById("log").textContent));
    check(true, "the admin log names the delete");
    await page.click('[data-tab="area"]');

    // Same box again: only the foundations are left
    await dragBox(page, { x: -500, y: -500 }, { x: 8000, y: 8000 });
    await page.waitForFunction(() => /100/.test(document.getElementById("asummary").textContent));
    check(true, "after the delete, 100 foundations are left");
    await page.click("#aclear");

    // Undo: two steps, then everything is back
    await page.click("[data-undo]");
    await page.waitForFunction(() => /WHOLE server/.test(document.getElementById("ahistory").textContent));
    check(true, "undo warns that the whole server goes back");
    await page.click("[data-yes]");
    await page.waitForFunction(() => /Going back to/.test(document.getElementById("toast").textContent));
    await page.waitForFunction(() => /Undone/.test(document.getElementById("ahistory").textContent));
    check(true, "undo runs and the entry shows as undone");
    await dragBox(page, { x: -500, y: -500 }, { x: 8000, y: 8000 });
    await page.waitForFunction(() => /114/.test(document.getElementById("asummary").textContent));
    check(true, "after undo, all 114 are back");
    await page.screenshot({ path: process.env.SHOT || "/tmp/admin-area.png", fullPage: false, clip: { x: 0, y: 300, width: 1200, height: 1000 } });
  });

  await withMock(["--old"], async (page) => {
    await page.waitForFunction(() => /1\.7\.1/.test(document.getElementById("areaver").textContent));
    check(true, "older mod: the card says it needs the 1.7.1 update");
  });
})().catch((e) => { console.error(e); process.exitCode = 1; });
