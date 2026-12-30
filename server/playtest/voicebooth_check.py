"""Test for the Voice Booth's server side (server/voicebooth.py). No PC, no internet, no credits spent.

    python server/playtest/voicebooth_check.py

ElevenLabs is faked (a made-up tone comes back instead of a voice) and the booth works in a throwaway copy of a
pretend game folder, so nothing in the real repo or server/saved/ is touched. What it checks:
  1. The catalogue lists the pretend game's two sets with their states, and the character sheet's voice folder
     is no longer skipped.
  2. Tags: a tag at the very end is taken off before the text goes to ElevenLabs; a line of only tags is refused.
  3. An AI line: made into voice/<id>.ogg at the shared loudness (-16 LUFS, within 1.5 LU), with 0.4 s of quiet
     after it, and made.json says how and from what text.
  4. "Changed since it was made": rewriting the caption, or the AI direction in say.json, flags the line.
  5. Versions: making a line again keeps the old .ogg; restoring puts it back and keeps the newer one too.
  6. Make all (dry run): counts only lines still to make and prices them; Stop drops lines still waiting.
  7. Routes: settings never send the voice id itself back; bad voice ids and junk ids are refused.
ffmpeg is needed for 3 and 5 (skipped with a note if it isn't installed). Exits 1 if anything failed.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))                 # server/ on the path, like server.py runs it

import voicebooth as vb  # noqa: E402

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f": {detail}" if detail and not ok else ""))
    if not ok:
        FAILS.append(name)


# ---- A throwaway site with one pretend game ----------------------------------------------------------------------
TMP = tempfile.mkdtemp(prefix="booth-check-")
SITE = os.path.join(TMP, "site")
GAME = os.path.join(SITE, "party", "pretend")
os.makedirs(os.path.join(GAME, "voice"))
os.makedirs(os.path.join(SITE, "sheet", "voice"))
with open(os.path.join(GAME, "index.html"), "w") as f:
    f.write("<title>Pretend Game · ACE Games</title>")
LINES = [{"id": "welcome_1", "text": "Welcome to the pretend game, everyone!", "context": "lobby"},
         {"id": "win_1", "text": "And the winner is... you.", "context": "end"}]
HOWTO = [{"id": "howto-1", "text": "Everyone writes an answer. Then everyone votes for the best one.", "context": ""}]


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f)


write_json(os.path.join(GAME, "voice", "lines.json"), LINES)
write_json(os.path.join(GAME, "voice", "howto.json"), HOWTO)
write_json(os.path.join(SITE, "sheet", "voice", "howto.json"), [{"id": "howto-1", "text": "This is your sheet."}])

vb.SITE = SITE
vb.SAVE = os.path.join(TMP, "saved")
vb.RAW = os.path.join(vb.SAVE, "raw")
vb.LOG = os.path.join(vb.SAVE, "booth.jsonl")
vb.VERSIONS = os.path.join(vb.SAVE, "versions")
vb.SETTINGS = os.path.join(vb.SAVE, "settings.json")
vb.KEY_FILES = []
os.environ["ELEVENLABS_API_KEY"] = "test-key-not-real"
os.environ.pop("ELEVENLABS_BOOTH_VOICE", None)
vb._credits.update(n=500_000, at=10 ** 12)                  # plenty of pretend credits, never asked for
vb._unpublished = lambda: []                                 # the throwaway site isn't a git checkout
FF = vb._ffmpeg()
SENT = []


def fake_tts(text, sett):
    """Instead of ElevenLabs: a quiet tone, about as long as the words, as mp3 (quiet on purpose: the booth's
    loudness step has to bring it up to the shared level)."""
    SENT.append(text)
    secs = max(1.0, len(text) / 15)
    out = os.path.join(TMP, "fake.mp3")
    subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    f"sine=frequency=220:duration={secs}", "-af", "volume=-30dB", out], check=True)
    with open(out, "rb") as f:
        return f.read()


vb._text_to_speech = fake_tts


def find(cat, gid, lid):
    g = next(g for g in cat["games"] if g["id"] == gid)
    return next(ln for s in g["sets"] for ln in s["lines"] if ln["id"] == lid)


def loudness(path):
    p = subprocess.run([FF, "-hide_banner", "-i", path, "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True)
    import re
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", p.stderr)
    return float(m[-1]) if m else None


try:
    # 1. Catalogue
    cat = vb.catalogue()
    ids = sorted(g["id"] for g in cat["games"])
    check("catalogue lists the pretend game and the sheet", ids == ["pretend", "sheet"], str(ids))
    g = next(g for g in cat["games"] if g["id"] == "pretend")
    check("sets in order, How to play first", [s["name"] for s in g["sets"]] == ["howto", "lines"])
    check("game name from the page title", g["name"] == "Pretend Game", g["name"])
    check("nothing made yet", all(ln["state"] == "" for s in g["sets"] for ln in s["lines"]))
    check("settings: no voice id yet, AI mode, v3", cat["settings"]["voice_set"] is False
          and cat["settings"]["mode"] == "ai" and cat["settings"]["model"] == "eleven_v3")

    # 2. Tags
    check("closing tag taken off", vb.clean_for_tts("Order in the court! [laughs]") == "Order in the court!")
    check("tags in the middle kept", vb.clean_for_tts("[shouts] Order! [laughs] Sit down.") == "[shouts] Order! [laughs] Sit down.")
    try:
        vb.clean_for_tts("[laughs] [sighs]")
        check("only tags refused", False)
    except RuntimeError:
        check("only tags refused", True)

    # 7a. Settings
    try:
        vb.save_settings({"voice_id": "not a voice!"})
        check("bad voice id refused", False)
    except ValueError:
        check("bad voice id refused", True)
    vb.save_settings({"voice_id": "abcDEF1234567890wxyz", "stability": 0.4})
    pub = vb.public_settings()
    check("voice id never sent to the page", "abcDEF1234567890wxyz" not in json.dumps(pub) and pub["voice_end"] == "wxyz")
    check("stability snaps to v3's three values", vb.settings()["stability"] == 0.5, str(vb.settings()["stability"]))

    if not FF:
        print("SKIP ffmpeg isn't installed: AI line, loudness and versions checks not run")
    else:
        # 3. One AI line
        vb.convert_ai("pretend", "welcome_1")
        ogg = os.path.join(GAME, "voice", "welcome_1.ogg")
        check("AI line saved as ogg", os.path.exists(ogg))
        lu = loudness(ogg)
        check("AI line at the shared loudness", lu is not None and abs(lu - vb.LOUD["I"]) <= 1.5, str(lu))
        made = vb._read_map(os.path.join(GAME, "voice", "made.json"))
        check("made.json says ai + text hash", made.get("welcome_1", {}).get("how") == "ai"
              and made["welcome_1"]["text"] == vb.text_hash(LINES[0]["text"]))
        tone = max(1.0, len(SENT[-1]) / 15)
        got = vb.seconds_of(FF, ogg)
        check("0.4 s of quiet added at the end", abs(got - (tone + vb.TTS_PAD)) < 0.15, f"{got} vs {tone + vb.TTS_PAD}")
        line = find(vb.catalogue(), "pretend", "welcome_1")
        check("made line shows as live, not changed", line["state"] == "live" and not line.get("stale"), str(line))

        # 4. Changed since made
        vb._update_map(os.path.join(GAME, "voice", "say.json"), "welcome_1", "[excited] Welcome, everyone!")
        check("new direction flags the line", find(vb.catalogue(), "pretend", "welcome_1").get("stale") is True)
        vb.convert_ai("pretend", "welcome_1")
        check("direction sent to the voice", SENT[-1] == "[excited] Welcome, everyone!", SENT[-1])
        check("made again: not changed any more", not find(vb.catalogue(), "pretend", "welcome_1").get("stale"))
        LINES[0]["text"] = "Welcome to the pretend game, all of you!"
        write_json(os.path.join(GAME, "voice", "lines.json"), LINES)
        check("rewritten caption flags the line", find(vb.catalogue(), "pretend", "welcome_1").get("stale") is True)

        # 5. Versions
        vers = vb._versions("pretend", "welcome_1")
        check("old version kept when made again", len(vers) == 1, str(vers))
        before = open(ogg, "rb").read()
        old = open(os.path.join(vb.VERSIONS, "pretend", "welcome_1", vers[0]["v"] + ".ogg"), "rb").read()
        vb.restore_version("pretend", "welcome_1", vers[0]["v"])
        check("restore puts the old one back", open(ogg, "rb").read() == old)
        check("restore keeps the newer one as a version", any(
            open(os.path.join(vb.VERSIONS, "pretend", "welcome_1", v["v"] + ".ogg"), "rb").read() == before
            for v in vb._versions("pretend", "welcome_1")))
        try:
            vb.restore_version("pretend", "welcome_1", "../../etc")
            check("junk version refused", False)
        except ValueError:
            check("junk version refused", True)

    # 6. Make all (dry) + Stop
    todo = vb.todo_lines("pretend")
    want = {"howto-1", "win_1"} | ({"welcome_1"} if FF else {"welcome_1"})   # welcome_1 changed (or never made)
    check("todo = never made + changed", {ln["id"] for ln in todo} == want, str([ln["id"] for ln in todo]))
    vb._queue("pretend", "win_1", [], kind="ai")
    vb._queue("pretend", "howto-1", [], kind="ai")
    check("stop drops lines still waiting", vb.stop_queue() == 2 and not vb._jobs)

    # 7b. Routes (through Flask, as the PC page)
    from flask import Flask
    app = Flask("check")
    vb._from_pc_page = lambda: True
    vb.register(app, lambda *a: None)
    c = app.test_client()
    r = c.post("/api/voicebooth/make", data=json.dumps({"game": "pretend", "all": True, "dry": True}))
    d = r.get_json()
    check("make all dry run prices it", r.status_code == 200 and d["count"] == len(todo)
          and d["credits"] == sum(ln["chars"] for ln in todo), str(d))
    check("dry run queued nothing", not vb._jobs)
    r = c.post("/api/voicebooth/make", data=json.dumps({"game": "pretend", "line": "../x"}))
    check("junk line id refused", r.status_code == 404)
    r = c.post("/api/voicebooth/say", data=json.dumps({"game": "pretend", "line": "win_1", "say": "And the winner is... [whispers] you."}))
    check("say saved", r.status_code == 200 and vb._read_map(os.path.join(GAME, "voice", "say.json")).get("win_1"))
    c.post("/api/voicebooth/say", data=json.dumps({"game": "pretend", "line": "win_1", "say": ""}))
    check("empty say removes it", "win_1" not in vb._read_map(os.path.join(GAME, "voice", "say.json")))
    r = c.post("/api/voicebooth/settings", data=json.dumps({"voice_id": "x y"}))
    check("settings route refuses a bad voice id", r.status_code == 400)
    r = c.post("/api/voicebooth/settings", data=json.dumps({}))
    check("settings route hides the voice id", r.status_code == 200 and "voice_id" not in r.get_json())
finally:
    shutil.rmtree(TMP, ignore_errors=True)

print(f"\n{'All good' if not FAILS else str(len(FAILS)) + ' failed'}.")
sys.exit(1 if FAILS else 0)
