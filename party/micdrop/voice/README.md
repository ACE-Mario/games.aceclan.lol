# Mic Drop host voice

The game's announcer. `lines.json` = lines the game plays at its own moments (`id`, `text`, `context` = when),
`howto.json` = the spoken "How to play" (`howto-1` ...), played in order from the lobby's "Hear how to play" button
and the How to play box's Listen button.

Record them in the Voice Booth (games.aceclan.lol/voicebooth), which saves each one here as `<id>.ogg`. A missing
file is fine: the line just shows as a caption. Groups with several lines (`winner_1`, `winner_2` ...) are picked at
random, so any number of them works.
