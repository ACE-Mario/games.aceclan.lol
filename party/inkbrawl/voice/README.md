# Ink Brawl announcer voice

`lines.json` holds every line the announcer can say: `{"id", "text", "context"}`. `context` says when the game plays
it and how to read it. Lines with the same id before the last `_n` are one group (`duel_1` ... `duel_7`); the game
picks a random recorded line of the group each time, so record as many or as few of a group as you like.

Record them in the Voice Booth (games.aceclan.lol/voicebooth): it lists this folder's `lines.json` and writes
`voice/<id>.ogg`. `voice.js` plays `voice/<id>.ogg` (or `.webm` / `.mp3`) when it exists and stays silent when it
doesn't, so lines can be added a few at a time.

The spoken how-to-play is `howto_1` to `howto_11`, played in order by the "Hear how to play" button in the lobby
(captions show the text, so it also works before anything is recorded).
