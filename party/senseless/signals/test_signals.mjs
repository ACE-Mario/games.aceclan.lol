// Checks every hand signal's pose maths without a browser: node party/senseless/signals/test_signals.mjs
// (The 3-player role test runs in a browser: test_room.cjs.)
import * as THREE from "../../../shared/vendor/three-ace.min.js";
import { setThree, armQuat, resolve, HANDS } from "./pose.js?v=20261223s";
import { GESTURES, BY_ID, CATS, weight, senses } from "./gestures.js?v=20261223s";

setThree(THREE);
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log("FAIL " + m); } };
const finite = (a) => Array.isArray(a) ? a.every(finite) : typeof a === "string" || Number.isFinite(a);

ok(new Set(GESTURES.map(g => g.id)).size === GESTURES.length, "gesture ids are unique");
for (const g of GESTURES) {
  ok(CATS.some(c => c.id === g.cat), `${g.id}: has a wheel group`);
  ok(g.label && g.icon && g.dur > 0.8 && g.dur < 3.5, `${g.id}: label, icon, 0.8-3.5 s`);
  ok(weight(g, 0) < 0.01 && weight(g, g.dur) < 0.01 && weight(g, g.dur * 0.5) > 0.95, `${g.id}: eases in and out`);
  for (let t = 0; t <= g.dur; t += 0.05) {
    const p = g.pose(t, { aim: [0.2, 0.1, 0.97], look: { yaw: 0.1, pitch: 0 } });
    for (const side of ["R", "L"]) {
      const P = p[side]; if (!P) continue;
      ok(finite(P.d) && (!P.f || (P.f.length === 5 && P.f.every(x => x >= 0 && x <= 1))), `${g.id} @${t.toFixed(2)} ${side}: valid arm/fingers`);
      const d = resolve(side, P.d), q = armQuat(side, d, resolve(side, P.p));
      ok([q.x, q.y, q.z, q.w].every(Number.isFinite), `${g.id} @${t.toFixed(2)} ${side}: arm rotation`);
      // the arm really ends up pointing where the pose asked
      const axis = new THREE.Vector3(side === "R" ? -1 : 1, 0, 0).applyQuaternion(q);
      ok(axis.distanceTo(new THREE.Vector3(...d).normalize()) < 1e-3, `${g.id} @${t.toFixed(2)} ${side}: arm points the right way`);
    }
    if (p.trace) ok(p.trace.every(x => Math.abs(x) <= 1.01), `${g.id}: trail stays in its frame`);
  }
}
// counts: the fingers held up are the number
const up = (f) => f.slice(1).filter(x => x < 0.5).length + (f[0] < 0.5 ? 1 : 0);
for (let n = 1; n <= 9; n++) {
  const p = BY_ID["n" + n].pose(1, {});
  ok(up(p.R.f) + (p.L ? up(p.L.f) : 0) === n, `n${n}: shows ${n} fingers`);
}
ok(up(HANDS.point) === 1 && up(HANDS.fist) === 0 && up(HANDS.five) === 5, "hand shapes");
// sounds are heard and seen; everything else is sight only
for (const g of GESTURES) ok(senses(g).hear === !!g.sound && senses(g).see, `${g.id}: senses`);
ok(GESTURES.filter(g => g.cat === "shapes").map(g => g.sym).join() === "circle,triangle,square,star,moon,wave", "shape signs match the keypad symbols");
ok(GESTURES.filter(g => g.cat === "colours").map(g => g.sym).join() === "red,yellow,green,blue,white,purple", "colour signs match the keypad colours");
console.log(fails ? `${fails} failed` : `all ${GESTURES.length} signals OK`);
process.exit(fails ? 1 : 0);
