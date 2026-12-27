# ACE Senseless audio

`../sounds.js` is the sound engine (same API the game has always used: `makeSounds`, `SOUNDS`, `TONE_OF`). This folder
holds what it plays:

| File | What |
| --- | --- |
| `sprite.ogg` + `sprite.json` | one "sound sheet": 172 short CC0 recordings back to back, cut into named groups with variants (`bank.js`) |
| `loops/*.ogg` | seamless machine loops (engine, door motor, control panel chatter) |
| `bank.js` | loads and cuts the sheet; `clip(ctx, out, group, opts)` plays a random variant with a little pitch jitter |
| `space.js` | reverb made in code per place (`works` concrete, `vault` steel, `garden` glass, `deep` tunnels) |
| `ambience.js` | room tone per place, far-off noises placed on real map spots, lapping water at each pool |
| `music.js` | the generative score (pads, drone, glass notes per place) and stingers (start, checkpoint, clear, fall) |
| `demo.html` | sound board: every sound, 3D placement pad, each place's ambience + music, the mix sliders |
| `build.py` | rebuilds the sheet and loops from Kenney's packs (`python -I party/senseless/audio/build.py`) |
| `CREDITS.md` | where every recording came from (all CC0) |

How it's mixed: four volumes (`setMix({ sfx, ambience, music, ui })`, saved in localStorage `ace-senseless-mix`)
under the master volume, then a limiter. 3D sounds use HRTF panning, a distance fade that reaches silence at the
sound's `range`, walls (the game's `occlusion()`: quieter + muffled), air (far sounds lose their top end) and more
reverb the further or more muffled they are. Music sits low and ducks while the narrator speaks: the blind player
plays by ear, so footsteps, knocks and code tones always win.

The deaf player never gets an AudioContext at all: `play()` only draws a ripple, everything else does nothing.

Tests: open `demo.html` (any static server) and press every button. Automatic: Playwright plays every button and
checks levels and console errors (see the PR that added this folder).
