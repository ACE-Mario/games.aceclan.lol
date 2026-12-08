"""The game-show kit: shared pieces for the Game Show shelf (ACE Summit and the other studio shows).

    from .showtime import ShowGame, load_bank, general_bank, BANK_DIR

Question banks
    load_bank(path) reads a questions.js file written like crown/questions.js:

        window.SOME_PACKS = {
          key: { name: "Pack name", questions: `
            Question? | Right answer | Wrong answer | Wrong answer | Wrong answer
          ` },
        };

    One question per line, right answer first (the game shuffles), 1 to 4 wrong answers. Lines starting
    with # are ignored. Extra columns a show needs can follow the wrong answers if the show parses
    `raw` itself (every question keeps its split columns in q["cols"]). Files are cached until they change.

    general_bank() is every ACE Crown Quest question (six everyday categories, ~700 questions) as one
    multiple-choice pool, for shows that just need general knowledge.

ShowGame (a SeatedGame)
    Timed phases:  self.phase(s, "question", seconds)  then in tick: if self.due(s, now): ...
                   seconds=None means no clock.  self.left(s) = seconds remaining (None = no clock).
    Cues:          self.cue(s, sound="sting", light="tension", host="Here's your question...")
                   Every client plays each cue once (shared/showtime.js AceShow.play(state)), so a
                   sound, a lighting change and the host's line hit every screen at the same moment.
                   sound: any AceShow sound (sting, suspense, lockin, correct, wrong, applause, buzzer,
                   whoosh, tick, heartbeat, fanfare, wheel) or any AceFX sound.
                   light: idle, tension, reveal, right, wrong, win, dark (see showtime.css).
    The view:      call self.show_view(s) inside game_view and merge it in (phase, remaining, limit, cues, host).
    Bots:          tick() here runs the base class bot turns too; override tick and call super().tick().
"""
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CROWN_JS = os.path.join(game_dir("crown"), "questions.js")
LETTERS = "ABCD"

_cache = {}


def load_bank(path):
    """{pack key: {"name": str, "questions": [{"q", "right", "wrong": [...], "cols": [...]}, ...]}}"""
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        return {}
    hit = _cache.get(path)
    if hit and hit[0] == mtime:
        return hit[1]
    try:
        with open(path, encoding="utf-8") as f:
            text = f.read()
    except OSError:
        return {}
    packs = {}
    for m in re.finditer(r'(\w+)\s*:\s*\{\s*name:\s*"([^"]+)"\s*,\s*questions:\s*`([^`]*)`', text):
        qs = []
        for line in m.group(3).splitlines():
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            cols = [p.strip() for p in line.split("|")]
            if len(cols) >= 2 and cols[0] and cols[1]:
                qs.append({"q": cols[0][:300], "right": cols[1][:120],
                           "wrong": [w[:120] for w in cols[2:5] if w], "cols": cols})
        if qs:
            packs[m.group(1)] = {"name": m.group(2), "questions": qs}
    _cache[path] = (mtime, packs)
    return packs


def general_bank():
    """Every ACE Crown Quest question with at least one wrong answer, tagged with its category name."""
    out, seen = [], set()
    for key, pack in load_bank(CROWN_JS).items():
        for q in pack["questions"]:
            if q["wrong"] and q["q"].lower() not in seen:
                seen.add(q["q"].lower())
                out.append(dict(q, cat=pack["name"], pack=key))
    return out


def shuffled(q):
    """A multiple-choice question ready to show: {"q", "answers": [...], "right": index}."""
    answers = [q["right"]] + list(q["wrong"])[:3]
    random.shuffle(answers)
    return {"q": q["q"], "answers": answers, "right": answers.index(q["right"])}


class ShowGame(SeatedGame):
    """A SeatedGame with a clock, lighting/sound/host cues and the studio look."""

    def new_state(self, options=None, old=None):
        s = super().new_state(options, old)
        s.update({"phase": "lobby", "until": None, "limit": None, "cues": [], "cue_n": 0, "host": ""})
        return s

    # ---- Clock -------------------------------------------------------------------------------
    def phase(self, s, name, seconds=None):
        s["phase"] = name
        s["phase_at"] = time.time()
        s["limit"] = seconds
        s["until"] = time.time() + seconds if seconds else None

    def due(self, s, now):
        return s.get("until") is not None and now >= s["until"]

    def left(self, s):
        return None if s.get("until") is None else max(0.0, s["until"] - time.time())

    # ---- Cues --------------------------------------------------------------------------------
    def cue(self, s, sound=None, light=None, host=None):
        s["cue_n"] = s.get("cue_n", 0) + 1
        c = {"n": s["cue_n"]}
        if sound:
            c["sound"] = sound
        if light:
            c["light"] = light
        if host is not None:
            c["host"] = host
            s["host"] = host
        s.setdefault("cues", []).append(c)
        del s["cues"][:-8]

    # ---- View --------------------------------------------------------------------------------
    def show_view(self, s):
        left = self.left(s)
        return {"phase": s.get("phase"), "remaining": None if left is None else round(left, 2),
                "limit": s.get("limit"), "cues": s.get("cues", []), "host": s.get("host", "")}

    def name_of(self, room, pid):
        return room.players.get(pid, {}).get("name", "Someone")
