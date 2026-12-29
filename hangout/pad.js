// ACE Hangout game controller support (Xbox, PlayStation, Switch Pro and most others in the browser's "standard"
// layout). main.js calls pad.poll() once a frame and reads what it returns; nothing here touches the world itself.
//
// The layout follows Roblox on a controller, so it feels familiar:
//   Left stick      walk (push it all the way to run, or click it in to sprint)
//   Right stick     turn the camera
//   A / Cross       jump (hold it to keep hopping)
//   X / Square      use the thing you're next to (sit, play, open)
//   B / Circle      back: closes a panel, a screen you're looking at, or a game open over the Hangout
//   Y / Triangle    quick travel map
//   LB / RB         zoom out / in (all the way in is first person)
//   Start / Menu    settings
//   D-pad           emotes 1 to 4
//
// Browsers only show a controller to the page after a button is pressed on it, which is also when the "controller
// connected" hint shows.

// Stick drift: a stick resting at the centre still reads a little off zero. Anything inside this radius counts as 0,
// and the rest is stretched back out to 0..1 so the first bit of a push still moves you slowly (a "radial" dead zone,
// which keeps diagonals round instead of snapping to the axes like a per-axis one does).
const DEAD = 0.17;
function stick(x, y) {
  const len = Math.hypot(x, y);
  if (len < DEAD) return [0, 0];
  const k = Math.min(1, (len - DEAD) / (1 - DEAD)) / len;
  return [x * k, y * k];
}

// The standard layout's button numbers.
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };

export function makePad() {
  let was = {};          // which buttons were down last poll (to find fresh presses)
  let seen = false;      // has a controller been used yet (for the one-time hint)
  const state = {
    connected: false,
    mx: 0, my: 0,        // left stick (walk), -1..1, y is down
    lx: 0, ly: 0,        // right stick (camera), -1..1
    jump: false,         // A held
    run: false,          // left stick pushed (nearly) all the way
    pressed: new Set(),  // buttons pressed since the last poll: "a", "b", "x", ...
    firstUse: false,     // true once, the first poll a controller is used (main.js shows the hint)
  };
  /** Read the first connected controller. Cheap when there isn't one. */
  state.poll = () => {
    state.pressed.clear();
    state.firstUse = false;
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    let g = null;
    for (const p of list) if (p && p.connected && p.mapping === "standard") { g = p; break; }
    if (!g) for (const p of list) if (p && p.connected) { g = p; break; }     // an odd layout: sticks usually still match
    state.connected = !!g;
    if (!g) { state.mx = state.my = state.lx = state.ly = 0; state.jump = state.run = false; was = {}; return state; }
    const ax = i => g.axes[i] || 0;
    [state.mx, state.my] = stick(ax(0), ax(1));
    // The camera stick gets a curve (speed grows with the square of the push) so small pushes aim finely and a full
    // push still turns quickly. That's how console games tame a stick that's only a few centimetres wide.
    const [rx, ry] = stick(ax(2), ax(3));
    const rl = Math.hypot(rx, ry);
    state.lx = rx * rl; state.ly = ry * rl;
    state.run = Math.hypot(state.mx, state.my) > 0.97;
    const down = {};
    for (const [name, i] of Object.entries(B)) {
      const b = g.buttons[i];
      down[name] = !!b && (b.pressed || b.value > 0.5);
      if (down[name] && !was[name]) state.pressed.add(name);
    }
    state.jump = down.a;
    was = down;
    if (!seen && (state.pressed.size || Math.hypot(state.mx, state.my) > 0.3 || rl > 0.3)) { seen = true; state.firstUse = true; }
    return state;
  };
  return state;
}
