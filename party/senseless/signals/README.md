# ACE Senseless: hand signals

Everything a player can "say" without words, for the blind / deaf / mute co-op game. Plugs into the engine through
`Signals` (SPEC.md section 3). Only this folder is ours; the engine loads `signals.js` + `signals.css` if they exist.

## What's in it

| File | What it does |
| --- | --- |
| `signals.js` | `Signals.init / receive / update / blocking / destroy / sign(id)`: input, sending, receiving, role checks, badges, trails, pings and marks, edge arrows, flashes, taps, nudges, leading by the hand, first-person hands |
| `gestures.js` | Every signal (48): label, wheel group, icon, length, and its body pose over time. Edit poses here |
| `pose.js` | The cartoon hands (palm, two-part fingers, thumb, dark outline) added to every Kenney character, and the maths that points arms, bends wrists and curls fingers on top of the animation mixer |
| `signcam.js` | The sign cam: while someone signs (you included), a framed close-up of them from the front, on the left under the level name, aimed at the head and whichever hands are out (from the side for pointing). Drawn with the game's renderer in `Signals.post()`, which the engine calls after its frame. Off for the blind. `Signals.setPref("cam", false)` turns it off (next load) |
| `wheel.js` | The Q wheel: groups in the inner ring, signals in the outer ring, "Blind can't see it" hints per teammate |
| `sfx.js` | Extra world sounds (snap, stomp, nudge, lead) added to the engine's `SOUNDS`, wheel ticks + spoken labels for the blind player, phone vibration + gamepad rumble |
| `icons.js` | One picture per signal (emoji for hand signs; keypad shapes, numbers and colours drawn to match the keypads) |
| `signals.css` | Wheel, toasts, signal log, edge arrows, edge flashes, nudge arrow, phone buttons |
| `demo.html` | Test room without the engine or server: three players side by side, the page acts as the server and strips parts like `senseless.py` does. `demo.html?role=mute` is one player (click, WASD, Q/F/G/1-9, C = first person) |
| `test_signals.mjs` | `node party/senseless/signals/test_signals.mjs`: every pose at every moment is valid, arms point where asked, counts show the right number of fingers |
| `test_room.cjs` | `node party/senseless/signals/test_room.cjs` (Playwright): 24 checks that each cue reaches exactly who it should |

## Controls

- **Q** (hold) wheel: push toward a group, keep going out to a signal, let go. Fast: **Q then 1-8** picks the numbered signal of the open group (it always opens on the everyday 8). Tap Q and the wheel stays open: click a signal, press a number, scroll for the next group, Q / Esc / right click closes. Gamepad: hold LB, right stick.
- **1-9**: hold up that many fingers (6-9 use both hands).
- **F**: point there (ping, 6 s). Double-tap F: danger there. Hold F: leave a mark (60 s, two each; F on your own mark removes it). Middle mouse / RB also ping.
- **G**: tap the nearest teammate within 2.5 m (tap-tap = 2, up to 4). G while holding a move key: nudge them that way. Hold G: take their hand and lead them (G again lets go).
- Mouse back / forward buttons: Yes / No.
- Phones: three buttons (signals, tap/hold to lead, ping/hold to mark).

Suggested tap code (shown on the toasts): 1 = yes / go, 2 = no / stop, 3 = danger, 4 = come to me.

## Who gets what

| Cue | Blind | Deaf | Mute |
| --- | --- | --- | --- |
| Hand signal (`gesture`) | nothing | animation (hands only come out to sign), badge over the head, sign cam close-up, log line, edge glow toward the signer when they're off screen | same |
| Body sound (`knock`: knock, stomp, snap, clap) | the sound, from where the signer stands, on the beat | animation + a ripple (never the sound) | both |
| Ping / mark | nothing | beam, ring, icon, edge arrow when off screen, edge flash | same |
| Tap / nudge (`tap` with `feel`, target only) | felt (vibration / rumble) + tap heard on that shoulder | felt + edge flash on that side + small jolt + arrow for a nudge | all of it |
| Being led by the hand | squeezes every ~0.6 s from the leader's side, stronger the further ahead they pull | same, as edge glows | both |
| Hey / Help / Danger signals | nothing | screen edge lights toward the signer | same |

The server strips `see` for the blind and `hear` for the deaf (SPEC.md section 3); `receive()` checks again. The
blind player's screen stays black: their wheel reads each label out (the game's narrator voice) with soft ticks.

Settings (localStorage `senseless-signals`): `labels` (badges over heads, default on), `calm` (gentler flashes, no
jolt). `prefers-reduced-motion` turns off the pop-in animations and repeats.

A nudge also fires `window` event `senseless-nudge` `{ from, dir: [x, z] }` in case the engine wants to move the
player a little.
