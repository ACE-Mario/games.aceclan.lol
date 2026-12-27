# Blend In voice lines

`lines.json` lists every line the host can say: `id`, the `text` to read, and `context` (when it plays).

To add your voice: record a line and save it here as `<id>.ogg` (for example `caught_3.ogg`). That's all. The page
plays a line only if its file exists, so record as many or as few as you like; groups with several takes
(`caught_1` ... `caught_6`) pick one at random from the ones you've recorded. `howto_*` plays in order when someone
presses "Hear how to play" in the lobby.

Lines that start with `its_you`, `you_imposter_told` and `you_crew_told` only play on that player's own phone.
Every other line plays on every screen, so in one room together you'll hear it from every phone at once: that's
the "Host voice" switch on the page (off on all phones but one is the tidy way).
