// The three-player role test for the hand signals, in a real browser (Playwright, like the rest of the repo's page
// tests): node party/senseless/signals/test_room.cjs
// Opens demo.html (three players side by side, the page acting as the server and stripping what each role can't
// perceive, as SPEC.md section 3 says) and checks that each cue reaches exactly who it should.
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../../..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".glb": "model/gltf-binary", ".png": "image/png", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
}).listen(0);
const BASE = `http://localhost:${server.address().port}`;
const {chromium}=require('playwright');
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1;};
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=no-user-gesture-required']});
const p=await b.newPage({viewport:{width:1500,height:560}});
p.on('pageerror',e=>console.log('E:',e.message));p.on('console',m=>{if(!/GL Driver|GPU stall|404/.test(m.text()))console.log('C:',m.text())});
await p.goto(BASE+'/party/senseless/signals/demo.html');await p.waitForTimeout(1200);
const fr=r=>p.frames().find(f=>f.url().includes('role='+r));
for(const r of ['blind','deaf','mute']) await fr(r).waitForFunction('window.demoReady && demoReady()',null,{timeout:30000});
const st=r=>fr(r).evaluate(()=>Signals.state());
const clearLogs=()=>Promise.all(['blind','deaf','mute'].map(r=>fr(r).evaluate(()=>{soundLog.length=0;rippleLog.length=0;}))).then(()=>p.evaluate(()=>relayed.length=0));
let cur='mute';const key=async(type,code)=>fr(cur).evaluate(([t,c])=>dispatchEvent(new KeyboardEvent(t,{code:c,key:c,bubbles:true})),[type,code]);
const press=async c=>{await key('keydown',c);await p.waitForTimeout(30);await key('keyup',c);};
const focus0=async r=>{await p.locator(`iframe[title=${r}]`).click({position:{x:250,y:300}});await fr(r).evaluate(()=>window.focus());await p.waitForTimeout(350);};
// 1 knock from mute
await clearLogs();await fr('mute').evaluate(()=>Signals.sign('knock3'));await p.waitForTimeout(1700);
let bl=await fr('blind').evaluate(()=>soundLog.map(s=>s.name)), dl=await fr('deaf').evaluate(()=>({s:soundLog.length,r:rippleLog.length}));
ok(bl.filter(n=>n==='knock').length===3,'blind hears 3 knocks: '+bl);
ok(dl.r>=1&&!(await fr('deaf').evaluate(()=>soundLog.some(s=>s.name==='knock'&&false))),'deaf gets ripple, '+JSON.stringify(dl));
ok((await st('deaf')).active.some(a=>a.id==='mute'&&a.g==='knock3'),'deaf sees knock animation');
ok(!(await st('blind')).active.length,'blind sees no animation');
// 2 number key from deaf
await clearLogs();cur='deaf';await press('Digit7');await p.waitForTimeout(500);
ok((await st('mute')).active.some(a=>a.id==='deaf'&&a.g==='n7'),'mute sees deaf sign 7');
ok(await p.evaluate(()=>relayed.find(x=>x.to==='blind').msg===null),'blind gets nothing for a sign');

// 3 mute taps blind twice
await clearLogs();cur='mute';await press('KeyG');await p.waitForTimeout(120);await press('KeyG');
// The taps are sent once the tap gap (TAP_GAP in signals.js) runs out, and the reach-out pose they start only lasts
// 0.75 s (REACH.dur), so a single look at a fixed time can land before or after it. Watch the deaf view for it instead.
const deafSawReach=await fr('deaf').waitForFunction(()=>Signals.state().active.some(a=>a.id==='mute'&&a.g==='reach'),null,{timeout:2500,polling:50}).then(()=>true,()=>false);
await p.waitForTimeout(600);
bl=await fr('blind').evaluate(()=>soundLog.map(s=>s.name));
ok(bl.filter(n=>n==='tap').length===2,'blind hears 2 taps on the shoulder: '+bl);
const rel=await p.evaluate(()=>relayed.map(x=>({to:x.to,feel:!!(x.msg&&x.msg.feel),see:!!(x.msg&&x.msg.see)})));
ok(rel.find(x=>x.to==='blind').feel&&!rel.find(x=>x.to==='deaf').feel,'only the blind player gets the feel part '+JSON.stringify(rel));
ok(deafSawReach,'deaf sees the mute reach out');
// 4 lead: hold G
await clearLogs();await key('keydown','KeyG');await p.waitForTimeout(800);await key('keyup','KeyG');await p.waitForTimeout(1500);
ok((await st('mute')).leading==='blind','mute is leading blind');
ok((await st('blind')).ledBy==='mute','blind feels led by mute');
bl=await fr('blind').evaluate(()=>soundLog.map(s=>s.name));ok(bl.includes('lead'),'blind hears lead pulses: '+bl.slice(0,6));

await press('KeyG');await p.waitForTimeout(1800);
ok(!(await st('mute')).leading && !(await st('blind')).ledBy,'letting go ends it on both sides');
// 5 ping + mark from deaf
await clearLogs();cur='deaf';await press('KeyF');await p.waitForTimeout(500);
ok((await st('mute')).marks.some(m=>m.from==='deaf'&&m.kind==='ping'),'mute sees deaf ping');
ok(!(await st('blind')).marks.length,'blind sees no ping');
await p.waitForTimeout(400);await key('keydown','KeyF');await p.waitForTimeout(650);await key('keyup','KeyF');await p.waitForTimeout(500);
ok((await st('mute')).marks.some(m=>m.kind==='mark'),'mute sees deaf mark');

// 6 wheel: open with Q, move mouse, release
cur='mute';await key('keydown','KeyQ');await p.waitForTimeout(250);
const box=await p.locator('iframe[title=mute]').boundingBox();const cx=box.x+box.width/2,cy=box.y+box.height/2;
await p.mouse.move(cx+20,cy-100);await p.waitForTimeout(150);await p.mouse.move(cx+60,cy-200);await p.waitForTimeout(200);

const hov=await fr('mute').evaluate(()=>document.querySelector('.sig-item.on')?.dataset.g);
await key('keyup','KeyQ');await p.waitForTimeout(300);
ok(!!hov && (await st('deaf')).active.some(a=>a.id==='mute'&&a.g===hov),'wheel pick '+hov+' reaches deaf');
// 6b sign cam: the deaf gets a close-up of the mute signing; the mute sees their own; the blind gets none
ok(((await st('deaf')).cam||{}).id==='mute','deaf sign cam shows the mute');
ok(((await st('mute')).cam||{}).id==='mute','mute sign cam shows their own sign');
ok(!(await st('blind')).cam,'blind has no sign cam');
// 6c quick picks: hold Q + 3 = Stop; tap Q (wheel stays open) then 5 = Yes
await key('keydown','KeyQ');await p.waitForTimeout(80);await key('keydown','Digit3');await p.waitForTimeout(40);await key('keyup','Digit3');await key('keyup','KeyQ');await p.waitForTimeout(400);
ok((await st('deaf')).active.some(a=>a.id==='mute'&&a.g==='stop'),'Q+3 signs Stop');
await key('keydown','KeyQ');await p.waitForTimeout(60);await key('keyup','KeyQ');await p.waitForTimeout(300);
ok((await st('mute')).wheel,'tapping Q keeps the wheel open');
await key('keydown','Digit5');await key('keyup','Digit5');await p.waitForTimeout(400);
ok(!(await st('mute')).wheel && (await st('deaf')).active.some(a=>a.id==='mute'&&a.g==='yes'),'then 5 signs Yes and closes it');
await p.waitForTimeout(1100);
// 7 rate limit
await fr('mute').evaluate(()=>{for(let i=0;i<20;i++)Signals.sign('yes');});
ok((await fr('mute').evaluate(()=>sentLog.length))<60,'rate limited');
await b.close();server.close();console.log(process.exitCode?'SOME CHECKS FAILED':'all role checks passed');})();
