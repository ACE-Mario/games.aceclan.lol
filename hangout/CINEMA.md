# ACE Cinema: videos and going live from OBS

The Cinema is at the far end of the Hangout's Hallway (Lounge, south door). Everyone in the room watches the same
moment: play, pause, skipping around and the queue are shared. **Focus** shows the video full screen (still in sync);
Esc goes back.

## Videos from the PC

Put videos in **`G:\AceClan\cinema`** (folders inside it work too). They show up in the cinema's **Choose → Videos**
list within a few seconds. No restart needed.

- **MP4 (H.264 video + AAC sound)** plays everywhere. WebM works too. MKV/MOV only play if the browser understands
  what's inside. Convert them to MP4 if they don't.
- They play on the website **and inside Discord**.
- Only things you're allowed to share: your own clips, recordings and videos.
- Rename or remove them in Jerry: Games tab → **Cinema videos**. Removing moves the file to `G:\AceClan\cinema\_removed`.
  Nothing is deleted.

## YouTube

**Choose → YouTube**, paste a link. It plays through YouTube's own player (nothing is downloaded), lined up behind the
3D screen. Website only: Discord blocks YouTube inside activities, so people in Discord see a note instead.

## Going live from OBS

One-time setup on the clan PC:

1. Download MediaMTX for Windows (`mediamtx_vX.Y.Z_windows_amd64.zip`) from
   https://github.com/bluenviron/mediamtx/releases and unzip it so the file is
   **`G:\AceClan\tools\mediamtx\mediamtx.exe`**.
2. Restart the games server. Its window says `cinema live streams on`. The games server starts MediaMTX by itself
   from then on, and writes its settings (`server/saved/cinema/mediamtx.yml`). Everything stays on this PC. Viewers get the
   stream through the games server, so it works through play.aceclan.lol and in Discord.
3. In OBS: **Settings → Stream**
   - Service: **Custom…**
   - Server: `rtmp://127.0.0.1:1935`
   - Stream Key: `cinema?user=obs&pass=YOUR-KEY`. Jerry's **Cinema videos** page shows the full key (Show button).
     It's also in `games.aceclan.lol\server\saved\cinema\stream-key.txt`. Keep it private.
4. **Settings → Output** (Advanced): video encoder x264 or NVENC H.264, **keyframe interval 1 s**, audio **AAC**.
   About 4000–6000 Kbps is plenty.

To go live: **Start Streaming** in OBS, then in the cinema **Choose → Live → Play**. The sound plays for everyone
in the cinema. Expect 3–6 seconds of delay. If the stream drops, the screen waits and picks it up again by itself.
