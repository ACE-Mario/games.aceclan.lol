"""Every game's voice script is in a shape the Voice Booth and the games can use.

    python -I tools/test/voice_lines_check.py

Game threads write <game>/voice/lines.json and voice/howto.json by hand ([{"id", "text", "context"}]) and the Voice
Booth (server/voicebooth.py) adds voice/<id>.ogg, voice/say.json and voice/made.json. A mistake in those files
fails quietly: a line with a bad id never shows in the booth, two lines sharing an id overwrite each other's .ogg,
and a [tag] in a caption is shown to players as text. This checks, for every voice/ folder:
  - lines.json / howto.json parse, are a list (or {"lines": [...]}) of objects with a usable id and some text;
  - ids are unique across both files of a game (they share one voice/ folder of .ogg files);
  - howto.json ids start with "howto-" (room.js finds the spoken How to play by that);
  - captions have no ElevenLabs [tags] (those go in say.json, which only the booth reads);
  - say.json / made.json only name lines that exist;
  - every .ogg belongs to a line (a leftover file after a line was renamed is dead weight on the site).
Exit code 0 = all fine, 1 = something to fix (each problem printed).
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GOOD_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")   # same rule as server/voicebooth.py
TAG = re.compile(r"\[[a-z][a-z ,'-]{1,30}\]")                 # [laughs], [shouts], [dramatic pause] ...
SKIP = {".git", "node_modules", "server", "tools"}


def voice_folders():
    for top, dirs, _ in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP and not d.startswith(".")]
        if os.path.basename(top) == "voice" and any(
                os.path.exists(os.path.join(top, n)) for n in ("lines.json", "howto.json")):
            yield top


def load(path, problems):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as e:
        problems.append(f"{path}: can't be read ({e})")
        return None
    return data


def main():
    problems = []
    folders = lines_total = 0
    for folder in sorted(voice_folders()):
        folders += 1
        rel = os.path.relpath(folder, ROOT).replace(os.sep, "/")
        seen = {}
        for name in ("howto", "lines"):
            data = load(os.path.join(folder, name + ".json"), problems)
            if data is None:
                continue
            if isinstance(data, dict):
                data = data.get("lines")
            if not isinstance(data, list):
                problems.append(f"{rel}/{name}.json: should be a list of lines")
                continue
            for i, ln in enumerate(data):
                where = f"{rel}/{name}.json line {i + 1}"
                if not isinstance(ln, dict):
                    problems.append(f"{where}: not an object")
                    continue
                lid, text = str(ln.get("id", "")), ln.get("text")
                lines_total += 1
                if not GOOD_ID.match(lid):
                    problems.append(f"{where}: id {lid!r} can't be used (letters, numbers, _ and -, up to 64)")
                if not isinstance(text, str) or not text.strip():
                    problems.append(f"{where} ({lid}): no text")
                elif TAG.search(text):
                    problems.append(f"{where} ({lid}): caption has a voice [tag]; put the spoken version in say.json "
                                    "(the booth's direction box) so players don't read it")
                if name == "howto" and not lid.startswith("howto-"):
                    problems.append(f"{where}: How to play ids must start with howto- (got {lid!r})")
                if lid in seen:
                    problems.append(f"{where}: id {lid!r} is used twice ({seen[lid]} too): both would share one .ogg")
                seen.setdefault(lid, f"{name}.json")
        for extra in ("say", "made"):
            data = load(os.path.join(folder, extra + ".json"), problems)
            if data is None:
                continue
            if not isinstance(data, dict):
                problems.append(f"{rel}/{extra}.json: should be {{id: ...}}")
                continue
            for lid in data:
                if lid not in seen:
                    problems.append(f"{rel}/{extra}.json: {lid!r} isn't a line any more")
        for n in sorted(os.listdir(folder)):
            if n.endswith(".ogg") and n[:-4] not in seen:
                problems.append(f"{rel}/{n}: no line with that id (renamed or removed?)")
    for p in problems:
        print("FAIL " + p)
    print(f"{folders} voice folders, {lines_total} lines: " + ("all fine" if not problems else f"{len(problems)} problems"))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
