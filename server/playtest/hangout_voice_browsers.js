// Hangout voice + chat check (Dec 29): two browsers with fake mics walk into the Hangout and turn voice on.
// Checks: the call connects both ways, the Chrome echo-fix loopback is running, a dropped call redials by itself,
// per-person volume and push-to-talk work, chat pop-ups count unread + highlight your name, "/me" lines, the flood
// limit answers "Slow down", Up recalls what you sent, and the chat history closes cleanly.
//
//   python server/server.py --local            # in another terminal
//   node server/playtest/hangout_voice_browsers.js
const { chromium } = require("playwright");
const BASE = (process.env.ACE_BASE || "http://localhost:5050") + "/hangout/";
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { console.log((ok ? "ok   " : "FAIL ") + what); if (!ok) failed++; };

(async () => {
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required", "--enable-unsafe-swiftshader",
    // CI machines can't resolve Chrome's hidden "<random>.local" addresses, so let the two browsers see real local IPs
    "--disable-features=WebRtcHideLocalIpsWithMdns"] });
  const pages = [];
  for (const name of ["Alice", "Bobby"]) {
    // A small window on Low graphics: this test is about voice and chat, and two software-rendered 3D pages at full
    // size starved a GitHub runner's CPU so badly that the call never finished setting up (Dec 31: offer sent, ICE
    // still "new" after 2 minutes, every redial timed out the same way).
    const ctx = await browser.newContext({ viewport: { width: 800, height: 500 }, permissions: ["microphone"] });
    const page = await ctx.newPage();
    page.on("pageerror", e => { console.log(name, "page error:", e.message); failed++; });
    page.on("console", m => { if (m.type() === "error") console.log(name, "console error:", m.text().slice(0, 200)); });
    await page.addInitScript(n => {
      localStorage.setItem("ace-name", n);
      localStorage.setItem("ace-hangout-settings", JSON.stringify({ gfx: "low" }));
    }, name);
    await page.goto(BASE, { waitUntil: "load" });
    // name + close the look editor when it shows (clicks via evaluate: Playwright's own click waits on the render loop)
    for (let i = 0; i < 60; i++) {
      const ok = await page.evaluate(n => {
        const inp = document.getElementById("nameInput"); if (inp && !inp.value) inp.value = n;
        const d = document.getElementById("lookDone"); if (d && d.offsetParent) d.click();
        return !!(window.hangout && window.hangout.connected);
      }, name).catch(() => false);
      if (ok) break;
      await sleep(1000);
    }
    // (connected can blink off for a moment while the socket reconnects on a slow runner, so wait once more)
    const up = await page.waitForFunction(() => window.hangout && window.hangout.connected, null, { timeout: 30000 }).then(() => true, () => false);
    if (!up) {                                           // say why, so a CI log shows more than a timeout
      const why = await page.evaluate(() => ({ hangout: !!window.hangout, net: document.getElementById("netNote")?.textContent || document.querySelector(".net-note")?.textContent || "",
        look: !!document.getElementById("lookDone")?.offsetParent, url: location.href })).catch(e => String(e));
      throw new Error(name + " never joined the Hangout: " + JSON.stringify(why));
    }
    pages.push(page);
  }
  const [A, B] = pages;
  for (const p of pages) await p.evaluate(() => document.getElementById("voiceBtn").click());
  // wait for the call (swiftshader pages are slow)
  const connected = p => p.evaluate(() => [...window.hangout.voice.peers.values()].some(x => x.pc.connectionState === "connected"));
  // Up to 2 minutes: two software-rendered 3D Hangout pages keep a GitHub runner's CPU busy, and the call setup
  // (offer/answer/ICE) only gets the gaps; 60 s wasn't always enough there.
  for (let i = 0; i < 120 && !((await connected(A)) && (await connected(B))); i++) await sleep(1000);
  check(await connected(A) && await connected(B), "voice call connects both ways");
  if (!((await connected(A)) && (await connected(B)))) {
    // Say why in the log (on GitHub the log is often all there is): who each page sees, each call's states, and
    // which kinds of ICE candidates it gathered.
    for (const [n, p] of [["Alice", A], ["Bobby", B]]) {
      const why = await p.evaluate(async () => {
        const v = window.hangout.voice;
        const calls = [];
        for (const [id, x] of v.peers) {
          let kinds = [];
          try { (await x.pc.getStats()).forEach(r => { if (r.type === "local-candidate" || r.type === "remote-candidate") kinds.push(r.type[0] + ":" + r.candidateType + "/" + r.protocol); }); } catch (e) { kinds = [String(e)]; }
          calls.push({ id, status: x.status, conn: x.pc.connectionState, ice: x.pc.iceConnectionState, sig: x.pc.signalingState, gather: x.pc.iceGatheringState, kinds: [...new Set(kinds)] });
        }
        return { on: v.on, me: v.myId, calls, retry: [...v.retry].map(([id, r]) => ({ id, n: r.n, waiting: !!r.timer })) };
      }).catch(e => String(e));
      console.log("FAIL-INFO " + n + " voice: " + JSON.stringify(why));      // FAIL-INFO: run.py shows it with the FAIL lines
    }
  }
  check(await A.evaluate(() => { const v = window.hangout.voice; return !!(v.loop && v.loop.el && v.loop.a.connectionState === "connected"); }), "echo-fix loopback is playing");
  check(await A.evaluate(() => [...window.hangout.voice.peers.values()].every(p => p.status === "ok")), "call status shows ok");

  // per-person volume from the players list
  await A.evaluate(() => document.getElementById("peopleBtn").click());
  await sleep(600);
  check(await A.evaluate(() => { const r = document.querySelector("[data-pvol]"); if (!r) return false; r.value = "0.5"; r.dispatchEvent(new Event("input", { bubbles: true })); return window.hangout.voice.personVolume(r.dataset.pvol) === 0.5; }), "per-person volume slider");

  // push-to-talk
  const ptt = await B.evaluate(() => { const v = window.hangout.voice; v.setPtt(true); const r = [v.sending]; v.hold(true); r.push(v.sending); v.hold(false); r.push(v.sending); v.setPtt(false); return r; });
  check(JSON.stringify(ptt) === "[false,true,false]", "push-to-talk only sends while held");

  // chat
  const say = (p, t) => p.evaluate(t => { document.getElementById("chatBtn").click(); const i = document.getElementById("chatInput"); i.value = t; document.getElementById("chatBox").requestSubmit(); }, t);
  await say(B, "hi Alice, you there?");
  await sleep(400);
  await say(B, "/me waves");
  // (slow machines: wait up to 15 s for both lines to reach Alice)
  const unread = await A.waitForFunction(() => Number(document.getElementById("chatBtn").dataset.unread) >= 2, null, { timeout: 15000 }).then(() => true, () => false);
  check(unread, "unread count on the chat button");
  check(await A.evaluate(() => document.querySelectorAll("#chatLog p.mention").length >= 1), "a line with your name is highlighted");
  check(await A.evaluate(() => [...document.querySelectorAll("#chatLog .act")].some(x => /Bobby\s+waves/.test(x.textContent))), "/me shows as an action line");
  // flood: 7 lines straight down the socket, collecting the server's answers (a toast could be gone on a slow machine)
  const answers = await B.evaluate(() => Promise.all([...Array(7)].map((_, i) => new Promise(res =>
    window.hangout.socket.emit("action", { type: "chat", text: "flood " + i }, r => res(r && r.error || "ok"))))));
  check(answers.some(a => /Slow down/.test(a)), "flood limit says Slow down");
  await B.evaluate(() => { const i = document.getElementById("chatInput"); document.getElementById("chatBtn").click(); i.value = "flood 6"; document.getElementById("chatBox").requestSubmit(); });
  check(await B.evaluate(() => { document.getElementById("chatBtn").click(); const i = document.getElementById("chatInput"); i.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); const v = i.value; i.blur(); return /^flood \d$/.test(v); }), "Up recalls what you sent");
  await A.bringToFront();                                 // focus and blur events only fire in the front tab
  await A.evaluate(() => document.getElementById("chatBtn").click());
  await sleep(400);
  check(await A.evaluate(() => document.getElementById("chatLog").classList.contains("open") && document.querySelectorAll("#chatLog p").length >= 3), "history opens with the earlier lines");
  check(await A.evaluate(async () => {
    const i = document.getElementById("chatInput");
    i.focus(); i.blur();                                   // what clicking the 3D view does
    await new Promise(r => setTimeout(r, 400));
    return !document.getElementById("chatLog").classList.contains("open") && document.getElementById("chatBox").hidden;
  }), "clicking away closes the history");

  // a dropped call comes back by itself
  await A.evaluate(() => { const v = window.hangout.voice; v.lost([...v.peers.keys()][0]); });
  for (let i = 0; i < 60 && !(await connected(A)); i++) await sleep(1000);     // 60 s (was 25): slow runners, see above
  check(await connected(A), "a dropped call redials by itself");

  await browser.close();
  console.log(failed ? `${failed} problem(s)` : "all good");
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
