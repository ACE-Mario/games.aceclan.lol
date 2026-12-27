# Read the Room host voice

The game has a spoken host. Every line it can say is in `lines.json` (`id`, `text`, `context` = when it plays).
Nothing is recorded yet, and that's fine: a line with no file is simply silent.

## Recording

1. Open `party/readroom/voice/record.html` (on the site: games.aceclan.lol/party/readroom/voice/record.html).
2. Press **Record**, read the line (your own words are fine), press **Stop**. Space / Enter / arrow keys work too.
3. **Save all** downloads one file per line, already named (`intro_vote_1.webm`, `howto_3.webm` ...).
4. Put the files in this folder and push. The game finds them by name: `<id>.ogg`, `.webm`, `.m4a` or `.mp3`.

You don't need every line. Each group (`intro_vote_1`...`_6`) picks a random recorded line, so one per group is
enough to start. `howto_1`...`howto_12` play in order from the lobby's **Hear how to play** button.

## Adding lines

Add an entry to `lines.json` with the next number in its group (`reveal_vote_7`). A new group also needs a
`RRVoice.say("<group>")` call in `../readroom.js` (see `voice()` and `revealLine()` there).
