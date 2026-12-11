# ACE Link: Minecraft <-> the Hangout

A box of the clan's Minecraft server (the "region") shows up live in the Hangout's **Minecraft World** room. Blocks
placed or broken in either one change for everyone, Minecraft players walk around the Hangout room (dressed in their
real skin's colours), and Hangout and Roblox people stand in Minecraft as player-shaped mannequins with their name over
them and "Hangout" or "Roblox" under it (armour stands on servers older than 1.21.9).

Also linked:

- **One chat:** Minecraft chat shows in the Hangout's chat (and Roblox's), and theirs shows in Minecraft as
  `[Hangout] name: text` / `[Roblox] name: text`. `chat.from-minecraft` / `chat.to-minecraft` in the plugin's config:
  `everyone` (default), `near` (only near the region) or `off`.
- **Sky:** the Minecraft World room's sky follows Minecraft's time of day (sunset, night) and rain.
- **Restarts:** when the games server restarts it asks the plugin for the whole region again, so nothing that changed
  in Minecraft while it was off is missed.

```
Minecraft server (Apex, Paper 26.2)            clan PC                                   browsers / Discord
  plugins/ACELink.jar  --POST /api/mclink/sync-->  games server (play.aceclan.lol)  --socket-->  Hangout: Minecraft World
                       <--Hangout edits, people--  server/mclink.py, games/mcworld.py            hangout/rooms/mcworld.js
```

## Set it up

1. **Games server (clan PC):** pull this repo and restart the games server. The first start makes the link key in
   `server/saved/mclink/key.txt`.
2. **Minecraft server (Apex panel):** server type Paper, version 26.2. Upload `ACELink-1.1.0.jar` to `plugins/` and
   restart the server.
3. **In Minecraft, as an op:**
   - `/acelink key <the text in key.txt>`
   - stand where the middle of the linked area should be and run `/acelink here 64 40 64` (width, height, depth;
     the block under your feet becomes the ground). At most 256 x 192 x 256 and 4 million blocks.
   - `/acelink` shows whether it's connected.
4. **Hangout:** walk through the Hallway's Minecraft World door (or quick travel). Press **B** to build.

## What the Hangout can do there

- Place plain building blocks (the list is `PLACEABLE` in `server/games/mcworld.py`) and break blocks, up to 12 m away.
- It can't break chests or anything else that holds items, beds, signs, spawners, bedrock and the like, and it can't
  place TNT, lava, water or redstone. The plugin double-checks containers and puts the block back if it says no.
- Building pauses while the Minecraft server is offline. The room then shows the world as it was last seen
  (saved in `server/saved/mclink/world.json`).

## Commands

`/acelink` status · `/acelink here [w h d]` · `/acelink show` (outline the region in gold particles for 30 s) · `/acelink key <key>` · `/acelink url <url>` (default
https://play.aceclan.lol) · `/acelink resend` (send the whole region again) · `/acelink on|off`. Permission
`acelink.admin` (ops).

## Build the plugin

`cd minecraft/ace-link` then `gradlew build` (Windows: `gradlew.bat build`). Gradle downloads Java 25 by itself if
needed. The jar is `build/libs/ACELink-1.1.0.jar`.

## Test without Minecraft

`python minecraft/fake_plugin.py --url http://localhost:5050` pretends to be the plugin: a small region with a house,
a player called TestSteve walking round it, a tower growing, a fast day (`--day-seconds`) with rain now and then, a chat
line every 15 seconds, and it prints every block the Hangout changes and every chat line it gets.

## Protocol (for other outside servers, e.g. Roblox)

`POST /api/mclink/sync`, header `X-ACE-Key`. Body: `hello` + `snapshot` (`{palette, rle}`, the same vox format as the
Minecraft Import Room, cells x then z then y, index 0 = air) on the first call; then `changes: [[x, y, z, state]]`,
`players: [{n, x, y, z, f, s, skin}]` (block units inside the region, f = yaw in degrees, skin = textures.minecraft.net
id), `ack` (the last edit seq done), `sky: {t, rain, thunder}`, `chat: [{n, text}]`, `chatAck` (-1 at first).
Answer: `{ok, epoch, seq, edits: [[seq, x, y, z, state, by]], people: [{n, x, y, z, f, c, c2, src}], chat: [{n, by, text,
src}], chatAck}`, or `{need: "snapshot"}` (also the first time after the games server starts).
Other outside servers use `apply_changes`, `edits_since`, `set_outside_players` and `people` in `server/games/mcworld.py`.
