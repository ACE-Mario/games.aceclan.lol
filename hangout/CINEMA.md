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

## Subtitles

Put a **.srt** or **.vtt** file next to a video with the same name: `Movie.mp4` + `Movie.srt` (or `Movie.en.srt`).
The picker shows "Subtitles" on that video, and they appear under the picture on the big screen and in Focus.
Everyone can switch them off just for themselves with the **CC** button (or **C** in Focus).

## Resume

When a video from the folder comes off the screen part way through (skipped, taken off the queue, the queue
cleared, paused, or the games server restarted mid-film), the picker shows **↻ Resume 1:02:13** next to it. Anything
stopped in the first minute or the last two minutes starts from the top as normal. A film that someone's
**Play now** pushed back down the queue also carries on from where it was when it comes round again.
The spots are kept in `G:\AceClan\cinema\cinema.json` (`resume`).

## Watching together

- **☺** on the bar opens the reactions: 😂 😮 😱 ❤️ 👏 🍿 drift up the side of everyone's view in the cinema (with
  your name) and fade. Nothing is stored and nothing flashes.
- The bar shows how many people are watching.
- **Focus** keys: Space or K play/pause, ← → (or J L) 10 seconds back/forward for everyone, M mute (just you),
  F fill/fit, C subtitles, 1–6 reactions, Esc back.
- The screen's coloured light on the seats changes slowly with the film, so a sudden bright scene never flashes the room.

## YouTube

**Choose → YouTube**, paste a link, then pick how it plays:

- **Through the clan PC** (the default once live streaming is set up). The clan PC plays it in its own Chrome window,
  signed in to the clan PC's YouTube Premium, so there are **no ads**, and streams that tab into the cinema like the
  OBS stream (1920x1080, up to 60 FPS, stereo sound). That window sits on **virtual desktop 3** (Win+Ctrl+arrows
  to go there), muted on the PC's speakers,
  and nothing is downloaded. **Works inside Discord too.** Play, pause, skipping and the queue drive that Chrome;
  everyone sees it a few seconds behind the PC.
- **YouTube's own player** on each person's screen, lined up behind the 3D screen (with ads unless they have
  Premium). Website only: Discord blocks YouTube inside activities.

### Signing the clan PC in to YouTube (once)

Double-click **`G:\AceClan\Launchers\Cinema YouTube sign-in.bat`** (or `python server\cinema_chrome.py --sign-in`). It closes
the cinema's Chrome if it's open and opens that Chrome profile (`server\saved\cinema\cinema-chrome`, separate from
your normal Chrome) on Google's sign-in page. Sign in with the YouTube Premium account, then close the window. Google
blocks signing in to a Chrome that's being remote controlled, which is why this is a normal window.

How it works (`server/cinema_chrome.py`): the games server starts that Chrome when a "through the clan PC" video comes
on, puts its window on Windows virtual desktop 3 (made if there are fewer), and closes it after 10 minutes with
nothing to play. It's a normal window: go to desktop 3 to look at it, move it or resize it (the stream is scaled
to fit). Leave Chrome's own "Mute site" off, since the tab is already silent on the PC. The tab
shares itself (`getDisplayMedia` with `suppressLocalAudioPlayback`, so the sound goes into the stream, not the
speakers) and sends it to MediaMTX over WebRTC (path `yt`, this PC only); viewers get HLS from `/api/cinema/yt/`.
It shows in ACE Status as **Cinema YouTube (Chrome)**. Optional settings (environment variables): `ACE_YT_WIDTH`,
`ACE_YT_HEIGHT` (1920x1080), `ACE_YT_FPS` (60), `ACE_YT_KBPS` (8000), `ACE_YT_DESKTOP` (3; 0 leaves it where it
opens), `ACE_CHROME` (Chrome's path).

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

## Friends going live from their own PC (OBS, from anywhere)

Anyone can stream into the cinema from their own PC with OBS, over the internet. Each person gets their own key, and
several people can be live at once: the cinema's **Choose → Live** tab lists everyone who's live ("Mario is live")
and anyone in the cinema presses **Play** to put that stream on the big screen.

What a friend does (the **Live** tab walks them through it):

1. On games.aceclan.lol/hangout, go to the cinema, **Choose → Live**, and **Sign in with Discord** (so the stream
   has their name). Their OBS settings appear under "Stream from your PC with OBS".
2. OBS **30.2 or newer**: **Settings → Stream**, Service **WHIP**, Server `https://play.aceclan.lol/api/cinema/whip`,
   Bearer Token = their own key (Show/Copy buttons). **Get a new key** makes a fresh one if it leaks.
3. **Settings → Output**: x264 or NVENC H.264, **keyframe interval 1 s**, about 4000–6000 Kbps. **Start Streaming**.

How it works: OBS sends its offer to the games server (through the tunnel), which checks the key and passes it to
MediaMTX for that person's own path (`live-<Discord id>`). The picture and sound then go **straight from their PC to
this PC over UDP port 8189**, found with STUN (Cloudflare's and Google's), so no router change is needed in most homes.
Viewers get it as HLS through `/api/cinema/hls/live-<id>/`, the same as the host's stream, so it works in Discord too.
Keys are kept in `server/saved/cinema/streamers.json` (delete someone's entry to take their key away). The host can
use WHIP too, with the main key from `stream-key.txt` as the Bearer Token: that goes to the normal host stream.

If Windows asks whether **mediamtx** may use the network, press **Allow** (tick both Private and Public), or friends'
streams can't reach this PC. If a friend's OBS says it connected but the cinema never shows them live, their network
or this PC's blocks UDP: forwarding UDP 8189 on the router to this PC fixes it (`ACE_WHIP_UDP_PORT` changes the port).

## Bingo board

An ACE Bingo card can hang on the cinema's right-hand wall (hangout/rooms/cinema-bingo.js, server/cinema_bingo.py).
Turn it on or off and pick the card in Jerry's dashboard (Games tab, "Cinema bingo board"). Everyone in the cinema
sees the card live; click the board to step up to it, then click a square to stamp it. Stamps go on the real card,
so the bingo page (bingo/?c=<card>) shows them too. The choice is saved in server/saved/cinema/bingo.json.
