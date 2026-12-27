# Mic Drop host voice

The game's announcer. Every line is in `lines.json` (`id`, `text`, `context` = when it plays).
The game plays `voice/<id>.ogg` (or `.mp3`, `.webm`) when that file exists. A missing file is fine: the line just
shows as a caption, so the game works before anything is recorded.

To record: open `games.aceclan.lol/party/micdrop/voice/record.html`, record the lines (Space = record / stop and move
on), press **Download all**. Put the files through a voice changer if you like, keep the names, and drop them in this
folder. Groups with several lines (`winner_1`, `winner_2` ...) are picked at random, so any number of them works.
The `howto_01` ... `howto_13` lines play in order from the lobby's "Hear how to play" button.
