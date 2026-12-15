"""ACE Cinema: YouTube played by the clan PC's own Chrome, signed in to the clan PC's YouTube (Premium, so no ads).

Someone pastes a YouTube link in the cinema. The games server opens YouTube in a Chrome of its own (a separate
profile, server/saved/cinema/cinema-chrome): a normal Chrome window, put on Windows virtual desktop 3 (ACE_YT_DESKTOP;
made if there are fewer desktops), so it's out of the way but you can go there to look at it, move it or resize it
(the stream is scaled to fit). That Chrome shares its own tab (video and sound) with WebRTC into MediaMTX on this PC (path "yt"), and
viewers get it as HLS through the games server (/api/cinema/yt/...), like the OBS live stream. Nothing is
downloaded: it is YouTube's own page playing, captured as it plays.

- Muted here: this Chrome's sound is muted in Windows' volume mixer (mute_local_audio), so it goes into the stream
  and not out of this PC's speakers. Chrome captures the tab's sound inside itself, before Windows, so the stream
  keeps it. (The tab is also shared with suppressLocalAudioPlayback, but Chrome doesn't always honour that for its
  own tab, and the video plays for a moment before sharing starts, which is how people on the PC heard it twice.)
  Leave Chrome's own "Mute site" off: that mutes the stream too (so does starting Chrome with --mute-audio).
  Windows saves that mute for every chrome.exe, so it has to be undone or the person's own Chrome stays silent. The
  file saved/cinema/chrome-muted is there while it may still be saved; if this Chrome crashed or the server was
  killed, the mute is cleared as soon as nothing is playing, or when the server starts (clear_saved_mute).
- Kept drawing on a desktop you're not looking at: Chrome is told not to slow down hidden or covered windows, and a
  tab that's being shared counts as visible.
- Play, pause and skipping in the cinema drive this Chrome. The hangout server (games/hangout.py, tick) tells it
  what should be on each moment (want), and follows it back (status): the length and title it found, where it
  really is (after buffering), and when the video ended.
- It starts when a YouTube-through-the-PC video comes on and closes after IDLE_CLOSE seconds with nothing to play.

Sign in once (YouTube Premium account): close the games server's Chrome and open the profile in a normal window:

    python server/cinema_chrome.py --sign-in

Google won't let you sign in in a Chrome that is being remote controlled, which is why that window is a plain one.
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
SAVE = os.path.join(HERE, "saved", "cinema")
PROFILE = os.environ.get("ACE_YT_PROFILE") or os.path.join(SAVE, "cinema-chrome")
INFO = PROFILE.rstrip("\\/") + ".json"         # what we last found out about that profile: signed in or not
MUTED = os.path.join(SAVE, "chrome-muted")      # there while Windows may have our mute saved for chrome.exe
CDP_PORT = int(os.environ.get("ACE_YT_CDP_PORT", "9224"))
WIDTH = int(os.environ.get("ACE_YT_WIDTH", "1920"))
HEIGHT = int(os.environ.get("ACE_YT_HEIGHT", "1080"))
FPS = int(os.environ.get("ACE_YT_FPS", "60"))
KBPS = int(os.environ.get("ACE_YT_KBPS", "8000"))
WHIP = os.environ.get("ACE_YT_WHIP", "http://127.0.0.1:8889/yt/whip")
PATH = "yt"
IDLE_PAUSE = 3                 # seconds with nothing to play before the video is paused
IDLE_CLOSE = 10 * 60           # ... and before Chrome is closed
OFF = -20000                   # where the window starts (off every screen) before it moves to its desktop
DESKTOP = int(os.environ.get("ACE_YT_DESKTOP", "3"))   # the Windows virtual desktop its window goes on (0: leave it)
SIGN_IN_URL = "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F"
YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")


def find_chrome():
    for p in (os.environ.get("ACE_CHROME"),
              os.path.join(os.environ.get("PROGRAMFILES", r"C:\Program Files"), r"Google\Chrome\Application\chrome.exe"),
              os.path.join(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"), r"Google\Chrome\Application\chrome.exe"),
              os.path.join(os.environ.get("LOCALAPPDATA", ""), r"Google\Chrome\Application\chrome.exe")):
        if p and os.path.isfile(p):
            return p
    return None


def _load_info():
    try:
        with open(INFO, encoding="utf-8") as f:
            d = json.load(f)
            return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save_info(d):
    try:
        os.makedirs(SAVE, exist_ok=True)
        with open(INFO, "w", encoding="utf-8") as f:
            json.dump(d, f)
    except OSError:
        pass


# ---- What runs inside the YouTube page ----------------------------------------------------------------------------
# The player fills the window, YouTube's own buttons and overlays are hidden: the shared tab is only the film.
PAGE_CSS = """
html, body, ytd-app { background: #000 !important; overflow: hidden !important; cursor: none !important; }
body * { visibility: hidden !important; }
#movie_player, #movie_player * { visibility: visible !important; }
* { cursor: none !important; }
#movie_player { position: fixed !important; left: 0 !important; top: 0 !important; width: 100vw !important;
  height: 100vh !important; z-index: 2147483647 !important; background: #000 !important; }
#movie_player .html5-video-container { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; }
#movie_player video.html5-main-video { left: 0 !important; top: 0 !important; width: 100vw !important;
  height: 100vh !important; object-fit: contain !important; }
#movie_player .ytp-chrome-top, #movie_player .ytp-chrome-bottom, #movie_player .ytp-gradient-top,
#movie_player .ytp-gradient-bottom, #movie_player .ytp-pause-overlay, #movie_player .ytp-ce-element,
#movie_player .ytp-endscreen-content, #movie_player .ytp-autonav-endscreen-countdown-overlay,
#movie_player .ytp-paid-content-overlay, #movie_player .ytp-spinner, #movie_player .ytp-bezel,
#movie_player .ytp-bezel-text-wrapper, #movie_player .ytp-cards-teaser, #movie_player .ytp-cards-button,
#movie_player .ytp-tooltip, #movie_player .ytp-watermark, #movie_player .ytp-suggested-action,
#movie_player .iv-branding, #movie_player .ytp-contextmenu, #movie_player .ytp-featured-product,
#movie_player .ytp-show-cards-title, #movie_player .ytp-doubletap-ui-legacy, #movie_player .ytp-player-content,
#movie_player .ytp-ad-overlay-container, #movie_player .ytp-fullerscreen-edu-button, #movie_player .ytp-overlays-container,
#movie_player .ytp-time-display-notification, #movie_player .ytp-skip-intro-button { display: none !important; }
"""

PAGE_JS = r"""
window.__ace = window.__ace || {};
__ace.player = () => document.querySelector('#movie_player');
__ace.css = css => {
  let s = document.getElementById('ace-css');
  if (!s) { s = document.createElement('style'); s.id = 'ace-css'; (document.head || document.documentElement).appendChild(s); }
  if (s.textContent !== css) s.textContent = css;
  return true;
};
__ace.capture = async (W, H, FPS) => {
  if (__ace.pc) { try { __ace.pc.close(); } catch (e) {} }
  if (__ace.stream) for (const t of __ace.stream.getTracks()) t.stop();
  const s = __ace.stream = await navigator.mediaDevices.getDisplayMedia({
    preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude', monitorTypeSurfaces: 'exclude',
    video: { frameRate: { ideal: FPS, max: FPS }, width: { ideal: W, max: W }, height: { ideal: H, max: H }, cursor: 'never' },
    audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false,
             channelCount: 2, sampleRate: 48000 },
  });
  for (const t of s.getVideoTracks()) t.contentHint = 'motion';
  const pc = __ace.pc = new RTCPeerConnection();
  for (const t of s.getTracks()) pc.addTransceiver(t, { direction: 'sendonly', streams: [s] });
  for (const tr of pc.getTransceivers()) {
    if (tr.sender.track && tr.sender.track.kind === 'video' && tr.setCodecPreferences) {
      const all = RTCRtpSender.getCapabilities('video').codecs;
      const h264 = all.filter(c => /h264/i.test(c.mimeType));     // HLS needs H.264
      const high = h264.filter(c => /profile-level-id=64/.test(c.sdpFmtpLine || ''));
      if (h264.length) tr.setCodecPreferences([...high, ...h264.filter(c => !high.includes(c))]);
    }
  }
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise(r => {
    if (pc.iceGatheringState === 'complete') return r();
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') r(); });
    setTimeout(r, 3000);
  });
  return pc.localDescription.sdp;
};
__ace.answer = async (sdp, KBPS, FPS) => {
  await __ace.pc.setRemoteDescription({ type: 'answer', sdp });
  for (const snd of __ace.pc.getSenders()) {
    if (!snd.track || snd.track.kind !== 'video') continue;
    const p = snd.getParameters();
    p.encodings = p.encodings && p.encodings.length ? p.encodings : [{}];
    p.encodings[0].maxBitrate = KBPS * 1000;
    p.encodings[0].maxFramerate = FPS;
    p.degradationPreference = 'maintain-resolution';   // over 127.0.0.1 there's room for both: don't let a slow start shrink the picture
    try { await snd.setParameters(p); } catch (e) {}
  }
  return true;
};
__ace.status = () => {
  const p = __ace.player();
  // Little chores while we're here: skip an ad (only without Premium) and answer "Are you still watching?".
  try {
    const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern');
    if (skip) skip.click();
    const still = document.querySelector('yt-confirm-dialog-renderer #confirm-button button, ytd-popup-container #confirm-button button');
    if (still && still.offsetParent) still.click();
    const auto = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"]');   // no autoplay: the queue decides
    if (auto) auto.click();
  } catch (e) {}
  const out = { pc: __ace.pc ? __ace.pc.connectionState : 'none', w: innerWidth, h: innerHeight,
                signed: !!(window.ytcfg && ytcfg.get && ytcfg.get('LOGGED_IN')), ok: !!(p && p.getPlayerState) };
  if (!out.ok) return out;
  const d = (p.getVideoData && p.getVideoData()) || {};
  const err = p.querySelector('.ytp-error');
  return Object.assign(out, { st: p.getPlayerState(), t: p.getCurrentTime() || 0, d: p.getDuration() || 0,
    id: d.video_id || '', title: d.title || '', ad: p.classList.contains('ad-showing'),
    err: err && err.offsetParent ? (err.innerText || 'YouTube couldn\'t play it.').trim().split('\n')[0].slice(0, 120) : '' });
};
__ace.load = (id, start, quality) => {
  const p = __ace.player();
  p.unMute && p.unMute(); p.setVolume && p.setVolume(100);
  try { p.setPlaybackQualityRange && p.setPlaybackQualityRange(quality, quality); } catch (e) {}
  p.loadVideoById({ videoId: id, startSeconds: start });
  return true;
};
__ace.go = (playing, want, seek, quality) => {
  const p = __ace.player();
  if (!p || !p.getPlayerState) return false;
  if (p.isMuted && p.isMuted()) p.unMute();
  if (p.getVolume && p.getVolume() < 100) p.setVolume(100);
  try { if (quality && p.getPlaybackQuality && p.getPlaybackQuality() !== quality && p.setPlaybackQualityRange) p.setPlaybackQualityRange(quality, quality); } catch (e) {}
  const st = p.getPlayerState();
  if (seek) p.seekTo(want, true);
  if (playing && st !== 1 && st !== 3 && st !== 0) p.playVideo();
  if (!playing && (st === 1 || st === 3)) p.pauseVideo();
  return true;
};
true;
"""


# ---- Chrome DevTools, the bare minimum ------------------------------------------------------------------------------
class CDP:
    def __init__(self, ws_url):
        import simple_websocket
        self.ws = simple_websocket.Client.connect(ws_url, max_message_size=32 * 2 ** 20)
        self.n = 0

    def call(self, method, timeout=15, **params):
        self.n += 1
        me = self.n
        self.ws.send(json.dumps({"id": me, "method": method, "params": params}))
        end = time.time() + timeout
        while True:
            left = end - time.time()
            if left <= 0:
                raise TimeoutError(f"Chrome didn't answer {method}")
            raw = self.ws.receive(timeout=left)
            if raw is None:
                continue
            m = json.loads(raw)
            if m.get("id") == me:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error'].get('message')}")
                return m.get("result") or {}

    def js(self, expr, gesture=False, timeout=15):
        r = self.call("Runtime.evaluate", timeout=timeout, expression=expr, awaitPromise=True, returnByValue=True,
                      userGesture=gesture)
        if r.get("exceptionDetails"):
            d = r["exceptionDetails"]
            raise RuntimeError((d.get("exception") or {}).get("description") or d.get("text") or "script error")
        return (r.get("result") or {}).get("value")

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass


# ---- The window: a normal Chrome window on its own virtual desktop ---------------------------------------------------
def _windows_of(pid):
    if os.name != "nt":
        return []
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    found = []
    proto = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, _):
        p = wintypes.DWORD()
        u.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
        if p.value == pid and u.IsWindowVisible(hwnd):
            cls = ctypes.create_unicode_buffer(64)
            u.GetClassNameW(hwnd, cls, 64)
            if cls.value.startswith("Chrome_WidgetWin"):
                found.append(hwnd)
        return True
    u.EnumWindows(proto(cb), 0)
    return found


def move_to_desktop(hwnd, number):
    """Put a window on Windows virtual desktop `number` (1 = the first), making desktops up to it if there are fewer.
    Windows has no public way to do this for another program's window, so this uses the shell's own (undocumented)
    virtual desktop interfaces, as laid out on Windows 11 22H2 and later (build 22621+; 24H2 is 26100)."""
    import ctypes
    import uuid
    build = sys.getwindowsversion().build
    if build < 22621:
        raise RuntimeError(f"moving windows between desktops isn't supported on Windows build {build}")
    ole = ctypes.windll.ole32
    vp = ctypes.c_void_p

    class GUID(ctypes.Structure):
        _fields_ = [("b", ctypes.c_ubyte * 16)]

    def g(s):
        x = GUID()
        ctypes.memmove(ctypes.byref(x), uuid.UUID(s).bytes_le, 16)
        return x

    def call(obj, idx, *args, types=()):
        fn = ctypes.cast(obj, ctypes.POINTER(ctypes.POINTER(vp)))[0][idx]
        return ctypes.WINFUNCTYPE(ctypes.HRESULT, vp, *types)(fn)(obj, *args)

    clsid_shell = g("C2F03A33-21F5-47FA-B4BB-156362A2F239")
    iid_services = g("6D5140C1-7436-11CE-8034-00AA006009FA")
    clsid_vdm = g("C5E0CDCA-7B6E-41B2-9FC4-D93975CC467B")
    iid_vdm = g("53F5CA0B-158F-4124-900C-057158060B27" if build >= 26100 else
                "4970BA3D-FD4E-4647-BEA3-D89076EF4B9C" if build >= 22631 else "A3175F2D-239C-4BD2-8AA0-EEBA8B0B138E")
    iid_views = g("1841C6D7-4F9D-42C0-AF41-8747538F10E5")
    iid_desktop = g("3F07F4BE-B107-441A-AF0F-39D82529072C")
    create_at = 11 if build >= 26100 else 10          # CreateDesktopW's place in IVirtualDesktopManagerInternal
    ole.CoInitializeEx(None, 2)
    held = []

    def keep(p):
        held.append(p)
        return p
    try:
        services, vdm, views = keep(vp()), keep(vp()), keep(vp())
        ole.CoCreateInstance(ctypes.byref(clsid_shell), None, 4, ctypes.byref(iid_services), ctypes.byref(services))
        if not services.value:
            raise RuntimeError("the Windows shell didn't answer")
        three = (vp, vp, vp)
        call(services, 3, ctypes.byref(clsid_vdm), ctypes.byref(iid_vdm), ctypes.byref(vdm), types=three)
        call(services, 3, ctypes.byref(iid_views), ctypes.byref(iid_views), ctypes.byref(views), types=three)
        count = ctypes.c_uint()
        call(vdm, 3, ctypes.byref(count), types=(vp,))                    # GetCount
        while count.value < number:                                     # CreateDesktopW
            d = keep(vp())
            call(vdm, create_at, ctypes.byref(d), types=(vp,))
            count.value += 1
        arr, desk, view = keep(vp()), keep(vp()), keep(vp())
        call(vdm, 7, ctypes.byref(arr), types=(vp,))                      # GetDesktops
        call(arr, 4, number - 1, ctypes.byref(iid_desktop), ctypes.byref(desk), types=(ctypes.c_uint, vp, vp))
        call(views, 6, hwnd, ctypes.byref(view), types=(vp, vp))           # GetViewForHwnd
        call(vdm, 4, view, desk, types=(vp, vp))                           # MoveViewToDesktop
    finally:
        for p in reversed(held):
            if p.value:
                try:
                    call(p, 2)                                          # Release
                except OSError:
                    pass


def place_window(pid, desktop, size=None):
    """Chrome's window: onto its own virtual desktop (so it's out of the way, but a normal window you can open,
    move and resize), then onto the screen there. size=(w, h) sets its outer size."""
    if os.name != "nt":
        return ""
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    SWP_NOZORDER, SWP_NOACTIVATE, SWP_NOSIZE = 0x4, 0x10, 0x1
    note = ""
    wins = []
    for _ in range(40):                               # the window shows a moment after Chrome answers
        wins = _windows_of(pid)
        if wins:
            break
        time.sleep(0.25)
    if not wins:
        return "its window didn't show up"
    for hwnd in wins:
        if desktop:
            err = None
            for _ in range(20):                       # the shell needs a moment to know a new window
                try:
                    move_to_desktop(hwnd, desktop)
                    err = None
                    break
                except OSError as e:
                    err = e
                    time.sleep(0.25)
                except RuntimeError as e:
                    err = e
                    break
            if err:
                note = f"couldn't move it to desktop {desktop}: {err}"
        w, h = size or (0, 0)
        u.SetWindowPos(hwnd, 0, 60, 60, w, h, SWP_NOZORDER | SWP_NOACTIVATE | (0 if size else SWP_NOSIZE))
    return note


def resize_window(pid, grow_w, grow_h):
    """Make Chrome's window bigger or smaller by this much (so the page inside is WIDTH x HEIGHT)."""
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    for hwnd in _windows_of(pid):
        r = wintypes.RECT()
        u.GetWindowRect(hwnd, ctypes.byref(r))
        u.SetWindowPos(hwnd, 0, 0, 0, r.right - r.left + grow_w, r.bottom - r.top + grow_h, 0x4 | 0x10 | 0x2)


# ---- Keeping its sound off this PC's speakers -------------------------------------------------------------------------
def _process_tree(root, chromes=None):
    """root and every process under it (Chrome plays sound from a child 'audio service' process). If chromes is a set,
    every chrome.exe running on this PC is added to it too (the person's own Chrome as well as the cinema's)."""
    import ctypes
    from ctypes import wintypes
    k = ctypes.windll.kernel32

    class PE(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD), ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", ctypes.c_long), ("dwFlags", wintypes.DWORD), ("szExeFile", ctypes.c_wchar * 260)]
    k.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    snap = k.CreateToolhelp32Snapshot(2, 0)                       # TH32CS_SNAPPROCESS
    if not snap or snap == wintypes.HANDLE(-1).value:
        return {root}
    kids = {}
    try:
        e = PE()
        e.dwSize = ctypes.sizeof(PE)
        ok = k.Process32FirstW(snap, ctypes.byref(e))
        while ok:
            kids.setdefault(e.th32ParentProcessID, []).append(e.th32ProcessID)
            if chromes is not None and e.szExeFile.lower() == "chrome.exe":
                chromes.add(e.th32ProcessID)
            ok = k.Process32NextW(snap, ctypes.byref(e))
    finally:
        k.CloseHandle(snap)
    tree, todo = set(), [root]
    while todo:
        p = todo.pop()
        if p in tree:
            continue
        tree.add(p)
        todo.extend(kids.get(p, []))
    return tree


def mute_local_audio(root_pid, mute=True, freed=None, seen=None):
    """Mute this Chrome in Windows' volume mixer, on every output device. Only what reaches the speakers is muted:
    Chrome's tab capture takes the sound inside Chrome, so the stream still has it. Returns how many were muted.

    Windows remembers a mute for chrome.exe as a whole, so the person's own Chrome can start muted while (or after)
    the cinema's Chrome is muted. With freed (a set), any other Chrome's sound that comes up muted is unmuted once
    (its process id goes in freed, so a mute the person sets themselves afterwards stays). mute=False unmutes the
    cinema's Chrome, done just before it closes so Windows remembers Chrome as unmuted. With seen (a set), the
    process ids of this Chrome's mixer entries go in it, changed or not."""
    if os.name != "nt" or not root_pid:
        return 0
    import ctypes
    import uuid
    ole = ctypes.windll.ole32
    vp = ctypes.c_void_p

    class GUID(ctypes.Structure):
        _fields_ = [("b", ctypes.c_ubyte * 16)]

    def g(s):
        x = GUID()
        ctypes.memmove(ctypes.byref(x), uuid.UUID(s).bytes_le, 16)
        return x

    def call(obj, idx, *args, types=()):
        fn = ctypes.cast(obj, ctypes.POINTER(ctypes.POINTER(vp)))[0][idx]
        return ctypes.WINFUNCTYPE(ctypes.HRESULT, vp, *types)(fn)(obj, *args)

    clsid_enum = g("BCDE0395-E52F-467C-8E3D-C4579291692E")      # MMDeviceEnumerator
    iid_enum = g("A95664D2-9614-4F35-A746-DE8DB63617E6")        # IMMDeviceEnumerator
    iid_mgr2 = g("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")        # IAudioSessionManager2
    iid_ctl2 = g("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")        # IAudioSessionControl2
    iid_vol = g("87CE5498-68D6-44E5-9215-6DA47EF883D8")         # ISimpleAudioVolume
    chromes = set()
    pids = _process_tree(root_pid, chromes)
    ole.CoInitializeEx(None, 2)
    held, muted = [], 0

    def keep(p):
        held.append(p)
        return p
    try:
        en = keep(vp())
        ole.CoCreateInstance(ctypes.byref(clsid_enum), None, 23, ctypes.byref(iid_enum), ctypes.byref(en))
        if not en.value:
            return 0
        devs = keep(vp())
        call(en, 3, 0, 1, ctypes.byref(devs), types=(ctypes.c_int, ctypes.c_uint, vp))   # render, active
        n = ctypes.c_uint()
        call(devs, 3, ctypes.byref(n), types=(vp,))
        for i in range(n.value):
            dev, mgr, sessions = keep(vp()), keep(vp()), keep(vp())
            call(devs, 4, i, ctypes.byref(dev), types=(ctypes.c_uint, vp))
            if not dev.value:
                continue
            call(dev, 3, ctypes.byref(iid_mgr2), 23, None, ctypes.byref(mgr), types=(vp, ctypes.c_uint, vp, vp))
            if not mgr.value:
                continue
            call(mgr, 5, ctypes.byref(sessions), types=(vp,))                    # GetSessionEnumerator
            if not sessions.value:
                continue
            count = ctypes.c_int()
            call(sessions, 3, ctypes.byref(count), types=(vp,))
            for j in range(count.value):
                ctl, ctl2, vol = keep(vp()), keep(vp()), keep(vp())
                call(sessions, 4, j, ctypes.byref(ctl), types=(ctypes.c_int, vp))
                if not ctl.value:
                    continue
                call(ctl, 0, ctypes.byref(iid_ctl2), ctypes.byref(ctl2), types=(vp, vp))   # QueryInterface
                if not ctl2.value:
                    continue
                pid = ctypes.c_uint()
                call(ctl2, 14, ctypes.byref(pid), types=(vp,))                  # GetProcessId
                ours = pid.value in pids
                other = (not ours and freed is not None and pid.value in chromes and pid.value not in freed)
                if not ours and not other:
                    continue
                if ours and seen is not None:
                    seen.add(pid.value)
                call(ctl, 0, ctypes.byref(iid_vol), ctypes.byref(vol), types=(vp, vp))
                if not vol.value:
                    continue
                m = ctypes.c_int()
                call(vol, 6, ctypes.byref(m), types=(vp,))                      # GetMute
                if other:                                                       # the person's own Chrome
                    freed.add(pid.value)
                    if m.value:
                        call(vol, 5, 0, None, types=(ctypes.c_int, vp))         # SetMute(FALSE)
                elif bool(m.value) != mute:
                    call(vol, 5, 1 if mute else 0, None, types=(ctypes.c_int, vp))
                    muted += 1
    finally:
        for p in reversed(held):
            if p.value:
                try:
                    call(p, 2)                                                  # Release
                except OSError:
                    pass
    return muted


def clear_saved_mute(chrome_exe, keep_with_us=None, wait=10):
    """Make Windows forget the mute it saved for chrome.exe, when the cinema's Chrome is gone without undoing it.
    A saved mute can only be changed through a mixer entry, so this opens a hidden Chrome (blank temporary profile)
    that plays silence, unmutes its entry and closes it. Returns True once that's done. Windows saves the mute per
    output device: this clears it for the one in use now."""
    page = ("data:text/html,<script>const c=new AudioContext(),o=c.createOscillator(),g=c.createGain();"
            "g.gain.value=0.00001;o.connect(g).connect(c.destination);o.start();c.resume()</script>")
    no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    profile = tempfile.mkdtemp(prefix="ace-unmute-")
    proc = None
    try:
        proc = subprocess.Popen([chrome_exe, "--headless=new", f"--user-data-dir={profile}", "--no-first-run",
                                 "--no-default-browser-check", "--disable-sync",
                                 "--autoplay-policy=no-user-gesture-required", page],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=no_window)
        if keep_with_us:
            try:
                keep_with_us(proc)
            except Exception:
                pass
        end, seen, freed = time.time() + wait, set(), set()
        while time.time() < end and proc.poll() is None:
            time.sleep(0.5)
            mute_local_audio(proc.pid, mute=False, freed=freed, seen=seen)   # freed: the person's own Chrome too
            if seen:
                time.sleep(1)                         # let Windows save it
                return True
        return False
    finally:
        if proc and proc.poll() is None:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, creationflags=no_window)
        for _ in range(10):                           # Chrome lets go of its files a moment after it ends
            shutil.rmtree(profile, ignore_errors=True)
            if not os.path.exists(profile):
                break
            time.sleep(0.5)


# ---- The player -----------------------------------------------------------------------------------------------------
class Player:
    def __init__(self):
        self.lock = threading.Lock()
        self.log = print
        self.key = ""                       # MediaMTX publish password (the cinema's stream key)
        self.keep_with_us = None
        self.enabled = False                # MediaMTX is running (set by cinema.start_mediamtx)
        self.chrome_exe = find_chrome()
        self.proc = None
        self.cdp = None
        self.thread = None
        self.fresh, self.fitted, self.tab_id = False, 0, None
        self.want_ = None                   # {owner, n, vid, playing, pos, at, cmd}
        self.idle_since = time.time()
        self.page_vid = ""                  # the video the page has loaded
        self.loaded_n = None
        self.applied_cmd = None
        self.applied_at = 0.0
        self.ended_n = None
        self.error_n = None
        self.problem = ""
        self.stat = {}
        self.last_t = (None, 0.0, 0.0)      # (n, time, length) the last time it was on our video
        self.muted_at, self.mute_logged = 0.0, False
        self.freed = set()
        self.clear_after = 0.0              # when to try clearing a leftover mute (again)
        info = _load_info()
        self.signed_in = info.get("signed_in")

    # Called by the hangout server ------------------------------------------------------------------------------------
    def configure(self, key, log=None, keep_with_us=None):
        self.key, self.enabled = key, True
        if log:
            self.log = log
        self.keep_with_us = keep_with_us
        if os.path.exists(MUTED):           # the server was killed while its Chrome was muted: _idle clears it
            self._ensure_thread()

    def want(self, owner, n, vid, playing, pos, cmd):
        """What should be on now: queue item n (YouTube id vid), playing or not, at pos seconds (now)."""
        if not YOUTUBE_ID.match(str(vid)):
            return
        with self.lock:
            self.want_ = {"owner": owner, "n": n, "vid": vid, "playing": bool(playing), "pos": float(pos),
                          "at": time.time(), "cmd": cmd}
        self._ensure_thread()

    def release(self, owner):
        with self.lock:
            if self.want_ and self.want_["owner"] == owner:
                self.want_ = None
                self.idle_since = time.time()

    def status(self):
        """For the hangout server's tick: what the PC's player is doing."""
        with self.lock:
            s = dict(self.stat)
            s.update(n=self.loaded_n, cmd=self.applied_cmd, applied_at=self.applied_at, ended_n=self.ended_n,
                     error_n=self.error_n, problem=self.problem)
            return s

    def public(self, ready=False):
        """For the cinema picker: can YouTube play through the clan PC, and is it signed in?"""
        return {"available": bool(self.enabled and self.chrome_exe), "on": bool(ready),
                "running": bool(self.proc and self.proc.poll() is None), "signedIn": self.signed_in,
                "problem": self.problem}

    def close(self):
        """Close this Chrome (for signing in, or when the server stops)."""
        with self.lock:
            self.want_ = None
        self._stop_chrome()

    # The worker ------------------------------------------------------------------------------------------------------
    def _ensure_thread(self):
        if self.thread and self.thread.is_alive():
            return
        self.thread = threading.Thread(target=self._loop, name="cinema-chrome", daemon=True)
        self.thread.start()

    def _loop(self):
        fails = 0
        while True:
            with self.lock:
                w = dict(self.want_) if self.want_ else None
            try:
                if w:
                    self._run(w)
                    fails = 0
                    time.sleep(0.25)
                else:
                    self._idle()
                    time.sleep(0.5)
            except Exception as e:                  # Chrome closed, the page broke, MediaMTX said no ...
                fails += 1
                msg = str(e) or type(e).__name__
                with self.lock:
                    self.problem = msg[:200]
                self.log(f"cinema youtube: {msg}")
                if self.cdp:
                    self.cdp.close()
                    self.cdp = None
                if fails >= 3:                      # start again from scratch
                    self._stop_chrome()
                    fails = 0
                time.sleep(min(10, 2 * fails + 1))

    def _mute_here(self):
        """Every second or so: keep this Chrome muted on this PC's speakers (Windows makes a new mixer entry when
        Chrome starts playing again or the output device changes)."""
        if time.time() - self.muted_at < 1.0 or not self.proc:
            return
        self.muted_at = time.time()
        try:
            if not os.path.exists(MUTED):           # before muting, so a crash can't leave a mute we don't know of
                with open(MUTED, "w", encoding="utf-8") as f:
                    f.write("The cinema muted its Chrome in Windows. Deleted when that is undone.\n")
            if mute_local_audio(self.proc.pid, freed=self.freed) and not self.mute_logged:
                self.mute_logged = True
                self.log("cinema youtube: muted its Chrome on this PC's speakers (the stream still has the sound)")
        except Exception as e:
            if not self.mute_logged:
                self.mute_logged = True
                self.log(f"cinema youtube: couldn't mute its Chrome on this PC ({e})")

    def _clear_leftover_mute(self):
        """Our Chrome is gone but its mute may still be saved for the person's own Chrome: clear it."""
        if time.time() < self.clear_after or not os.path.exists(MUTED) or not self.chrome_exe:
            return
        self.clear_after = time.time() + 600         # if it doesn't work, not again straight away
        if clear_saved_mute(self.chrome_exe, self.keep_with_us):
            os.remove(MUTED)
            self.clear_after = 0.0
            self.log("cinema youtube: cleared the mute its Chrome left in Windows")
        else:
            self.log("cinema youtube: couldn't clear the mute its Chrome left in Windows, trying again in 10 minutes")

    def _idle(self):
        if not self.proc or self.proc.poll() is not None:
            self._clear_leftover_mute()
        if not self.cdp:
            return
        idle = time.time() - self.idle_since
        if idle > IDLE_CLOSE:
            self.log("cinema youtube: nothing to play for a while, closing its Chrome")
            self._stop_chrome()
        elif idle > IDLE_PAUSE:
            try:
                self.cdp.js("__ace.go(false, 0, false, '')")
            except Exception:
                self.cdp.close()
                self.cdp = None

    def _run(self, w):
        self._ensure_chrome()
        c = self.cdp
        self._mute_here()
        # The page: YouTube, our helpers in it, the video we want.
        if not c.js("!!(window.__ace && __ace.status && location.host.endsWith('youtube.com'))"):
            self._open_page(w)
            return
        c.js(f"__ace.css({json.dumps(PAGE_CSS)})")
        want = w["pos"] + (time.time() - w["at"]) if w["playing"] else w["pos"]
        quality = "hd1080" if HEIGHT >= 1000 else "hd720"
        if self.loaded_n != w["n"]:
            if self.page_vid != w["vid"] or self.loaded_n is not None:
                c.js(f"__ace.load({json.dumps(w['vid'])}, {want:.2f}, {json.dumps(quality)})")
            with self.lock:
                self.loaded_n, self.page_vid = w["n"], w["vid"]
                self.applied_cmd, self.applied_at = w["cmd"], time.time()
                self.ended_n = self.error_n = None
                self.stat = {}
            return
        # Sharing the tab into MediaMTX.
        s = c.js("__ace.status()")
        if s.get("pc") not in ("connected", "connecting", "new") or not s.get("pc"):
            self._publish()
            return
        if self.fitted < 2 and s.get("pc") == "connected":
            self._fit_window(s)
        if s.get("signed") != self.signed_in and s.get("ok"):
            self.signed_in = bool(s.get("signed"))
            _save_info({"signed_in": self.signed_in, "checked": int(time.time())})
        # Following the cinema: a new command (play, pause, skip) moves the player there.
        seek = False
        if self.applied_cmd != w["cmd"]:
            seek = s.get("ok") and abs(float(s.get("t") or 0) - want) > 1.0 and not s.get("ad")
            with self.lock:
                self.applied_cmd, self.applied_at = w["cmd"], time.time()
        if s.get("ok") and s.get("id") and s.get("id") != w["vid"] and not s.get("ad"):
            # YouTube moved on by itself (autoplay): ours finished if it was nearly done, otherwise put it back.
            lt = self.last_t if self.last_t[0] == w["n"] else (None, 0, 0)
            if lt[2] and lt[1] >= lt[2] - 3:
                with self.lock:
                    self.ended_n = w["n"]
                c.js("__ace.go(false, 0, false, '')")
            else:
                c.js(f"__ace.load({json.dumps(w['vid'])}, {want:.2f}, {json.dumps(quality)})")
            return
        if s.get("ok") and s.get("id") == w["vid"]:
            self.last_t = (w["n"], float(s.get("t") or 0), float(s.get("d") or 0))
        if s.get("ok") and s.get("id") == w["vid"] and s.get("st") == 0 and s.get("d") and s["t"] >= s["d"] - 2:
            with self.lock:
                self.ended_n = w["n"]
        elif s.get("ok"):
            c.js(f"__ace.go({'true' if w['playing'] else 'false'}, {want:.2f}, {'true' if seek else 'false'}, "
                 f"{json.dumps(quality)})")
        with self.lock:
            self.stat = {"t": float(s.get("t") or 0), "at": time.time(), "st": s.get("st"), "dur": float(s.get("d") or 0),
                         "title": s.get("title") or "", "vid": s.get("id") or "", "ad": bool(s.get("ad"))}
            if s.get("err") and s.get("id") in ("", w["vid"]):
                self.error_n = w["n"]
                self.problem = s["err"]
            elif self.problem and s.get("st") == 1:
                self.problem = ""

    # Chrome --------------------------------------------------------------------------------------------------------
    def _ensure_chrome(self):
        if self.cdp:
            return
        if not self.enabled:
            raise RuntimeError("MediaMTX isn't running, so there's nowhere to send the video.")
        if not self.chrome_exe:
            raise RuntimeError("Google Chrome isn't installed on the clan PC.")
        if not self.proc or self.proc.poll() is not None:
            self._start_chrome()
        ws = None
        for _ in range(60):
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json", timeout=2) as r:
                    tabs = json.loads(r.read().decode("utf-8"))
                pages = [t for t in tabs if t.get("type") == "page"]
                # Our own tab if it's still there (other tabs may be open in the window), else a YouTube one, else any.
                page = (next((t for t in pages if t.get("id") == self.tab_id), None)
                        or next((t for t in pages if "youtube.com" in t.get("url", "")), None)
                        or (pages[0] if pages else None))
                if page:
                    self.tab_id = page.get("id")
                    ws = page["webSocketDebuggerUrl"]
                    break
            except (OSError, ValueError):
                pass
            if self.proc and self.proc.poll() is not None:
                break
            time.sleep(0.25)
        if not ws:
            self._stop_chrome()
            raise RuntimeError("Chrome didn't start. If the YouTube sign-in window is still open, close it.")
        self.cdp = CDP(ws)
        self.page_vid, self.loaded_n = "", None
        if self.fresh:                                  # just started: put its window on its desktop
            self.fresh = False
            note = place_window(self.proc.pid, DESKTOP)
            if note:
                self.log(f"cinema youtube: window left on this desktop ({note})")

    def _start_chrome(self):
        os.makedirs(PROFILE, exist_ok=True)
        args = [self.chrome_exe, f"--user-data-dir={PROFILE}", f"--remote-debugging-port={CDP_PORT}",
                "--remote-debugging-address=127.0.0.1",
                "--no-first-run", "--no-default-browser-check", "--disable-default-apps", "--disable-sync",
                "--disable-notifications", "--hide-crash-restore-bubble", "--noerrdialogs",
                "--autoplay-policy=no-user-gesture-required",
                "--auto-accept-this-tab-capture",            # sharing its own tab without asking anyone
                "--allow-loopback-in-peer-connection",       # WebRTC to MediaMTX on 127.0.0.1
                "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
                "--disable-background-timer-throttling",
                "--disable-features=CalculateNativeWinOcclusion,MediaRouter,GlobalMediaControls,"
                "HardwareMediaKeyHandling,Translate",
                f"--window-position={OFF},{OFF}", f"--window-size={WIDTH + 16},{HEIGHT + 140}",
                "about:blank"]
        si = None
        if os.name == "nt":
            si = subprocess.STARTUPINFO()
            si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            si.wShowWindow = 4                        # SW_SHOWNOACTIVATE: don't take focus from someone's game
        self.proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, startupinfo=si)
        if self.keep_with_us:
            try:
                self.keep_with_us(self.proc)
            except Exception:
                pass
        self.fresh, self.fitted, self.tab_id = True, 0, None
        self.muted_at, self.mute_logged = 0.0, False
        self.freed = set()
        self.log(f"cinema youtube: started its Chrome" + (f" (on desktop {DESKTOP})" if DESKTOP else ""))

    def _stop_chrome(self):
        if self.proc and self.proc.poll() is None:
            try:                                      # leave Windows remembering Chrome as unmuted
                if mute_local_audio(self.proc.pid, mute=False) and os.path.exists(MUTED):
                    os.remove(MUTED)                  # nothing unmuted: the file stays and _idle clears it
            except Exception:
                pass
        if self.cdp:
            try:
                self.cdp.call("Browser.close", timeout=3)
            except Exception:
                pass
            self.cdp.close()
            self.cdp = None
        if self.proc and self.proc.poll() is None:
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.proc = None
        with self.lock:
            self.page_vid, self.loaded_n, self.stat = "", None, {}

    def _open_page(self, w):
        c = self.cdp
        start = int(w["pos"] + (time.time() - w["at"])) if w["playing"] else int(w["pos"])
        c.call("Page.navigate", url=f"https://www.youtube.com/watch?v={w['vid']}&t={max(0, start)}s")
        for _ in range(80):
            time.sleep(0.25)
            try:
                ok = c.js("!!(document.querySelector('#movie_player') && document.querySelector('#movie_player').getPlayerState"
                          " && document.querySelector('video.html5-main-video'))", timeout=5)
            except Exception:
                ok = False
            if ok:
                break
        else:
            raise RuntimeError("YouTube didn't load in the PC's Chrome.")
        c.js(PAGE_JS)
        c.js(f"__ace.css({json.dumps(PAGE_CSS)})")
        quality = "hd1080" if HEIGHT >= 1000 else "hd720"
        c.js(f"(() => {{ const p = __ace.player(); p.unMute && p.unMute(); p.setVolume && p.setVolume(100);"
             f" try {{ p.setPlaybackQualityRange({json.dumps(quality)}, {json.dumps(quality)}); }} catch (e) {{}} return true; }})()")
        with self.lock:
            self.page_vid, self.loaded_n = w["vid"], w["n"]
            self.applied_cmd, self.applied_at = None, time.time()   # None: line up with the cinema straight away
            self.ended_n = self.error_n = None
            self.stat = {}
        self._fit_window(c.js("__ace.status()"))

    def _fit_window(self, s):
        """Size the window once so the page inside is WIDTH x HEIGHT, and once more when the 'sharing this tab' bar
        shows. After that it's left alone: move or resize it as you like (the stream is scaled to fit)."""
        if self.fitted >= 2 or not self.proc:
            return
        dw, dh = WIDTH - int(s.get("w") or WIDTH), HEIGHT - int(s.get("h") or HEIGHT)
        if dw or dh:
            resize_window(self.proc.pid, dw, dh)
        self.fitted += 1

    def _publish(self):
        """Share the tab (video and sound) and send it to MediaMTX over WebRTC (WHIP)."""
        c = self.cdp
        offer = c.js(f"__ace.capture({WIDTH}, {HEIGHT}, {FPS})", gesture=True, timeout=20)
        req = urllib.request.Request(WHIP, data=offer.encode("utf-8"), method="POST", headers={
            "Content-Type": "application/sdp",
            "Authorization": "Basic " + base64.b64encode(f"chrome:{self.key}".encode()).decode()})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                answer = r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"MediaMTX turned the stream down ({e.code})")
        # Start the video at a good bitrate straight away instead of working up to it.
        answer = re.sub(r"(a=fmtp:\d+ [^\r\n]*profile-level-id[^\r\n]*)",
                        lambda m: m.group(1) + f";x-google-start-bitrate={KBPS * 2 // 3};x-google-min-bitrate={KBPS // 4};"
                                               f"x-google-max-bitrate={KBPS}", answer)
        # Opus in stereo at a good bitrate (WebRTC's default is mono-ish speech quality).
        opus = set(re.findall(r"a=rtpmap:(\d+) opus/", answer, re.I))
        answer = re.sub(r"(a=fmtp:(\d+) [^\r\n]*)", lambda m: m.group(1) + (
            ";stereo=1;sprop-stereo=1;maxaveragebitrate=192000" if m.group(2) in opus and "stereo=1" not in m.group(1) else ""),
            answer)
        c.js(f"__ace.answer({json.dumps(answer)}, {KBPS}, {FPS})")
        self.log(f"cinema youtube: sharing the tab into MediaMTX ({WIDTH}x{HEIGHT}, up to {FPS} fps)")


player = Player()


# ---- Signing in (once) ----------------------------------------------------------------------------------------------
def sign_in():
    exe = find_chrome()
    if not exe:
        print("Google Chrome isn't installed.")
        return 1
    try:                                              # the games server's Chrome uses the same profile: close it
        req = urllib.request.Request("http://127.0.0.1:5050/api/cinema/admin/youtube/close", data=b"{}",
                                     method="POST", headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=10).read()
        time.sleep(1.5)
    except (OSError, urllib.error.URLError):
        pass
    os.makedirs(PROFILE, exist_ok=True)
    print("A Chrome window opens on Google's sign-in page.")
    print("Sign in with the YouTube Premium account, check a video plays without ads, then close that window.")
    print("(It's a separate Chrome just for the cinema: your normal Chrome isn't touched.)")
    proc = subprocess.Popen([exe, f"--user-data-dir={PROFILE}", "--no-first-run", "--no-default-browser-check",
                             "--new-window", SIGN_IN_URL])
    proc.wait()
    _save_info({"signed_in": None, "checked": int(time.time())})
    print("Done. The cinema checks the sign-in the next time it plays a YouTube video.")
    return 0


if __name__ == "__main__":
    if "--sign-in" in sys.argv:
        sys.exit(sign_in())
    print(__doc__)
