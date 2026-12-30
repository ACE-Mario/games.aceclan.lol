# Read the Room host voice

The game has a spoken host. Record the lines in the **Voice Booth** (games.aceclan.lol/voicebooth): it lists this
game, shows each line with when it plays, and saves the finished take here as `<id>.ogg`. A line with no file is
simply silent, so record as many or as few as you like.

- `lines.json`: what the host says at game moments (`id`, `text`, `context`). Ids are `<group>_<n>`; each group
  (`intro_crowd_1`...`_6`) picks a random recorded line, so one per group is enough to start.
- `howto.json`: the spoken How to play (`howto-1`...`howto-13`, in order). Once recorded, the How to play box on the
  title screen gets a Listen button by itself (shared/room.js).
- `voice.js`: picks and plays the lines, using the site's shared player (`shared/voicelines.js`).

To add a line, give it the next number in its group (`reveal_crowd_7`). A new group also needs a
`RRVoice.say("<group>")` call in `../readroom.js` (see `voice()` and `revealLine()` there).
