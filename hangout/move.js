// ACE Hangout movement styles. Each one only changes how YOU move on your own screen (everyone sees where you are, so
// nobody gets an edge). Units are metres and seconds.
//   roblox:   third person, orbit with the right mouse button, Shift lock. Like a Roblox character: almost instant to
//             full speed and to a stop, full steering in the air, every jump the same height (letting go of Space early
//             doesn't cut it short), and holding Space keeps hopping each time you land.
//   tactical: first person, a tactical shooter feel: quick to full speed, crisp stops, Shift to walk quietly, very little
//             steering in the air.
//   source:   first person, the classic Source engine: ground friction and acceleration, air strafing (hold A or D and
//             turn the mouse the same way while in the air), bunny hops (jump the moment you land, the scroll wheel
//             jumps too), crouch-jump to get higher.
//   blocky:   a block-game feel: double-tap W to sprint, Shift to sneak (you won't walk off an edge), F5 or V to swap
//             between first person, behind and in front. A quick hop of a jump with heavy gravity.
export const STYLES = {
  roblox: {
    name: "Roblox", blurb: "Third person. Hold right-click to look, Shift lock, double-tap W to sprint.",
    view: "third", model: "accel",
    walk: 5.0, sprint: 7.6, crouch: 2.4, slow: 2.6,
    accel: 62, decel: 50, air: 0.95, gravity: 26, fallMult: 1.3, jump: 7.6, coyote: 0.12, buffer: 0.14,
    step: 0.45, bob: 1, fovKick: 7, turn: 15,
    fixedJump: true,   // Roblox jumps are always full height
    holdJump: true,    // keep Space held to jump again the moment you land (main.js reads this)
  },
  tactical: {
    name: "Tactical FPS", blurb: "First person like a tactical shooter. Crisp stops, Shift walks quietly, C crouches.",
    view: "first", model: "accel",
    walk: 5.4, sprint: 5.4, crouch: 2.1, slow: 2.9,
    accel: 64, decel: 80, air: 0.1, gravity: 21, fallMult: 1.1, jump: 6.2, coyote: 0.05, buffer: 0.08,
    step: 0.3, bob: 0.15, fovKick: 0, turn: 30,
  },
  source: {
    name: "Source engine", blurb: "First person with air strafing and bunny hops. Shift walks, C ducks, the wheel jumps.",
    view: "first", model: "quake",
    walk: 6.1, sprint: 6.1, crouch: 2.0, slow: 3.0,
    accelerate: 5.6, friction: 4.8, stopspeed: 1.9, airaccelerate: 12, aircap: 0.58, maxAir: 22,
    gravity: 15.2, fallMult: 1, jump: 5.1, coyote: 0.0, buffer: 0.1, step: 0.34, bob: 0.25, fovKick: 0, turn: 30,
  },
  blocky: {
    name: "Block game", blurb: "Double-tap W to sprint, Shift sneaks (no falling off edges), F5 or V swaps the camera.",
    view: "first", model: "accel", views: ["first", "third", "front"],
    walk: 4.3, sprint: 5.6, crouch: 1.3, slow: 1.3,
    accel: 22, decel: 26, air: 0.3, gravity: 32, fallMult: 1, jump: 8.4, coyote: 0.06, buffer: 0.12, sprintJump: 1.12,
    step: 0.55, bob: 1, fovKick: 9, turn: 30, sneakEdge: true,
  },
};
export const STYLE_IDS = Object.keys(STYLES);

/** Move the player one frame.
 *  p: { x, z, y, vx, vz, vy, ground, air, coyote, buffer, crouch }
 *  input: { wx, wz (wanted direction, length 0..1), sprint, crouch, slow, jumpHeld }
 *  world: { collide(x, z, y, stepUp) -> [x, z], groundAt(x, z, y) -> height }
 *  Returns events: { jumped, landed (impact speed), stepUp (how far a step lifted you), stepDown (how far you stepped
 *  down without a hop) }. main.js smooths stepUp/stepDown out of what you see so stairs don't jolt the camera. */
export function stepMove(S, p, input, dt, world) {
  const ev = { jumped: false, landed: 0 };
  const onGround = !p.air;
  const len = Math.min(1, Math.hypot(input.wx, input.wz));
  const dx = len > 0.001 ? input.wx / Math.hypot(input.wx, input.wz) : 0, dz = len > 0.001 ? input.wz / Math.hypot(input.wx, input.wz) : 0;
  const top = input.crouch ? S.crouch : input.slow ? S.slow : input.sprint ? S.sprint : S.walk;
  const wish = top * len;

  if (S.model === "quake") {
    if (onGround && !(p.buffer > 0 && input.canJump)) friction(S, p, dt);
    if (onGround) accelerate(p, dx, dz, wish, S.accelerate, dt);
    else accelerate(p, dx, dz, Math.min(wish, S.aircap), S.airaccelerate, dt, wish);
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > S.maxAir) { p.vx *= S.maxAir / sp; p.vz *= S.maxAir / sp; }
  } else {
    // ease the velocity towards where you want to go: quick to start, a touch slower to stop
    const tx = dx * wish, tz = dz * wish;
    const ctl = onGround ? 1 : S.air;
    const rate = (len > 0.05 ? S.accel : S.decel) * ctl;
    const ex = tx - p.vx, ez = tz - p.vz, el = Math.hypot(ex, ez);
    if (el > 0) { const k = Math.min(el, rate * dt) / el; p.vx += ex * k; p.vz += ez * k; }
  }

  // jumping: a short grace period after walking off a ledge (coyote time), and a jump pressed just before landing counts
  p.coyote = onGround ? S.coyote : Math.max(0, p.coyote - dt);
  p.buffer = Math.max(0, p.buffer - dt);
  if (p.buffer > 0 && input.canJump && (onGround || p.coyote > 0)) {
    p.vy = S.jump;
    if (S.sprintJump && input.sprint && len > 0.5) { p.vx *= S.sprintJump; p.vz *= S.sprintJump; }
    p.air = true; p.coyote = 0; p.buffer = 0;
    ev.jumped = true;
  }

  // sideways, with collision and steps
  let nx = p.x + p.vx * dt, nz = p.z + p.vz * dt;
  if (S.sneakEdge && input.crouch && onGround && p.y > 0.01) {      // sneaking never walks off an edge
    if (world.groundAt(nx, p.z, p.y) < p.y - 0.05) { nx = p.x; p.vx = 0; }
    if (world.groundAt(nx, nz, p.y) < p.y - 0.05) { nz = p.z; p.vz = 0; }
  }
  const stepUp = onGround ? Math.max(S.step, world.minStep ? world.minStep() : 0) : 0.04;   // Minecraft builds: slabs and stairs
  const [cx, cz] = world.collide(nx, nz, p.y, stepUp);
  if (dt > 0 && (Math.abs(cx - nx) > 1e-4 || Math.abs(cz - nz) > 1e-4)) {   // hit something: keep only the slide along it
    const before = Math.hypot(p.vx, p.vz);
    p.vx = (cx - p.x) / dt; p.vz = (cz - p.z) / dt;
    const after = Math.hypot(p.vx, p.vz);
    if (after > before) { p.vx *= before / after; p.vz *= before / after; }
  }
  p.x = cx; p.z = cz;

  // up and down
  const g = world.groundAt(p.x, p.z, p.y + stepUp);
  if (!p.air && g < p.y - 0.02) {
    if (p.y - g <= S.step * 0.6 && p.vy <= 0) { ev.stepDown = p.y - g; p.y = g; }   // walk down small steps without a hop
    else { p.air = true; p.vy = 0; }
  }
  if (!p.air && g > p.y) { ev.stepUp = g - p.y; p.y = g; }
  if (p.air) {
    p.vy -= S.gravity * (p.vy < 0 ? S.fallMult : 1) * dt;
    // let go early: a lower jump (not in the Roblox style, where a jump is always full height)
    if (!input.jumpHeld && p.vy > 0 && S.model !== "quake" && !S.fixedJump) p.vy -= S.gravity * 0.9 * dt;
    p.y += p.vy * dt;
    if (p.vy > 0 && world.ceilingAt) {                                // bump your head on a ceiling
      const c = world.ceilingAt(p.x, p.z, p.y);
      if (p.y + 1.75 > c) { p.y = Math.max(g, c - 1.75); p.vy = 0; }
    }
    if (p.y <= g) {
      ev.landed = Math.max(0.01, -p.vy);
      p.y = g; p.vy = 0; p.air = false;
    }
  }
  p.ground = g;
  return ev;
}

function friction(S, p, dt) {
  const sp = Math.hypot(p.vx, p.vz);
  if (sp < 0.01) { p.vx = p.vz = 0; return; }
  const control = Math.max(sp, S.stopspeed);
  const ns = Math.max(0, sp - control * S.friction * dt);
  p.vx *= ns / sp; p.vz *= ns / sp;
}
// The Source engine's acceleration: only adds speed along the wanted direction up to the cap, which is what makes air
// strafing work (turning while holding a strafe key keeps finding new speed to add).
function accelerate(p, dx, dz, wishspeed, accel, dt, full) {
  const cur = p.vx * dx + p.vz * dz;
  const add = wishspeed - cur;
  if (add <= 0) return;
  const a = Math.min(add, accel * dt * (full ?? wishspeed));
  p.vx += a * dx; p.vz += a * dz;
}
