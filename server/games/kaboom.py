"""ACE Kaboom rules for live rooms: pass the bomb round the call with words.

A bomb is lit and handed to one player. Its fuse is a secret: somewhere between a few seconds
and half a minute, and nobody (not even the page) knows when it will go off. Whoever holds it
sees a few letters, like "AN" or "RTH", and must type a real English word with those letters
together in it (ANT, MONTH ...) to throw the bomb to the next player, who gets new letters.
If it goes off in your hands you lose a heart. Lose them all and you're out; the last player
with a heart left wins.

- A word can only be used once per game, by anyone.
- It gets harder as the game goes on: rarer letter groups and shorter fuses after each blast.
- Every holder gets a few seconds at least, so a bomb never goes off the instant it lands (the
  leader can set that minimum, or switch it off).
- A long word (11+ letters) wins back a heart, up to what everyone started with.
- Alphabet bonus (on by default): use every letter in ALPHABET across your words and you win back
  a heart too, then your letters start again.
- When a bomb blows, everyone sees a few words that would have worked.

Words: kaboom/words.txt.gz, about 115,000 English words from SCOWL (spelling lists by Kevin
Atkinson, see kaboom/WORDS-LICENSE.txt), British and American spellings, no names. Words that
end in * are everyday words: the letter groups are picked from those, so each one has plenty
of answers people actually know, and bots answer with them.
"""
import gzip
import os
import random
import re
import time
from collections import Counter

from .base import SeatedGame
from .paths import game_dir

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORDS_FILE = os.path.join(game_dir("kaboom"), "words.txt.gz")

BOOM_SECONDS = 3.2          # the pause after a blast before the next bomb is lit
START_SECONDS = 2.6         # "Get ready" before the very first bomb
HEAL_LENGTH = 11            # a word this long wins back a heart
ALPHABET = "ABCDEFGHILMNOPRSTU"   # play every one of these (across your words) to win back a heart
MAX_WORD = 30

# Extra words people will try that aren't in the spelling lists.
EXTRA = """ok okay noob gg lol emoji emojis selfie selfies yeet vlog vlogs vlogger blog blogger
wifi app apps esports gamer gamers streamer streamers respawn respawns nerf nerfed buff buffed
""".split()

# Letter groups by how many everyday words contain them, from easy to very hard. The level a
# game is at decides which group the next prompt comes from (see _prompt).
TIERS = [(700, 10 ** 9), (300, 700), (120, 300), (50, 120), (20, 50)]
LEVEL_UP = 2.0              # words per player before the prompts get a level harder

# Fuse length range (seconds) for the first bomb, and how much shorter the longest fuse gets
# after each blast, down to a floor.
FUSES = {
    "normal": {"lo": 9, "hi": 30, "drop": 1.6, "floor": 16, "hold": 4.0},
    "short": {"lo": 6, "hi": 20, "drop": 1.2, "floor": 11, "hold": 3.0},
    "long": {"lo": 14, "hi": 42, "drop": 2.0, "floor": 22, "hold": 5.0},
}

_DICT = None


def words():
    """(every word, everyday words, prompts by tier). Loaded once, the first time a room needs it."""
    global _DICT
    if _DICT is None:
        every, common = set(EXTRA), []
        with gzip.open(WORDS_FILE, "rt", encoding="utf-8") as f:
            for line in f:
                w = line.strip()
                if not w:
                    continue
                if w.endswith("*"):
                    w = w[:-1]
                    common.append(w)
                every.add(w)
        counts = Counter()
        for w in common:
            seen = set()
            for n in (2, 3):
                for i in range(len(w) - n + 1):
                    seen.add(w[i:i + n])
            counts.update(seen)
        tiers = [[] for _ in TIERS]
        for sub, n in counts.items():
            for t, (lo, hi) in enumerate(TIERS):
                if lo <= n < hi:
                    tiers[t].append(sub)
        for t in tiers:
            t.sort()
        _DICT = (every, common, tiers)
    return _DICT


def clean_word(value):
    return re.sub(r"[^a-z]", "", str(value or "").lower())[:MAX_WORD]


class Kaboom(SeatedGame):
    id = "kaboom"
    name = "ACE Kaboom"
    min_players = 2
    max_players = 10
    bots = True
    options = {
        "lives": [("3", "3 hearts"), ("2", "2 hearts (quick)"), ("4", "4 hearts"), ("5", "5 hearts (long game)")],
        "fuse": [("normal", "Normal fuse"), ("short", "Short fuse (frantic)"), ("long", "Long fuse (relaxed)")],
        "start": [("1", "Start easy, get harder"), ("0", "Start very easy (kids, new players)"),
                  ("2", "Start hard"), ("3", "Brutal from the start")],
        "alphabet": [("on", "Alphabet bonus on"), ("off", "Alphabet bonus off")],
        "hold": [("auto", "Fuse's own (4 s normal, 3 short, 5 long)"), ("2", "At least 2 s after a pass"),
                 ("3", "At least 3 s"), ("4", "At least 4 s"), ("5", "At least 5 s"), ("6", "At least 6 s"),
                 ("8", "At least 8 s"), ("10", "At least 10 s"), ("0", "None (it can blow the moment it lands)")],
    }
    lobby_text = "Take a seat, then the leader lights the first bomb."

    # ---- Set up --------------------------------------------------------------------------
    def begin(self, room, s):
        words()
        n = len(s["seats"])
        lives = int(s["options"]["lives"])
        s.update({
            "lives": [lives] * n, "maxLives": lives, "words": [0] * n, "best": [""] * n,
            "used": {}, "recent": [], "count": 0, "bomb": 0, "blasts": 0,
            "turn": random.randrange(n), "phase": "ready", "until": time.time() + START_SECONDS,
            "prompt": "", "promptLevel": 0, "blow_at": 0, "lit_at": 0, "held_at": 0,
            "event": None, "eventNo": 0, "typing": "", "bot": None,
            "letters": [""] * n, "alphas": [0] * n, "fast": [None] * n, "hardest": [None] * n,
            "outOrder": [], "survived": [0] * n, "ended": None,
        })
        self._log(s, f"The fuse is lit... {self.seat_name(room, s, s['turn'])} gets the bomb first.")
        return None

    def alive(self, s):
        return [i for i, h in enumerate(s["lives"]) if h > 0]

    def _next_alive(self, s, seat):
        n = len(s["seats"])
        for step in range(1, n + 1):
            j = (seat + step) % n
            if s["lives"][j] > 0:
                return j
        return seat

    def _level(self, s):
        base = int(s["options"]["start"])
        alive = max(2, len(self.alive(s)))
        grow = s["count"] / (LEVEL_UP * alive) + s["blasts"] * 0.35
        return min(len(TIERS) - 1 + 0.6, base + grow)

    def _prompt(self, s):
        """New letters for the holder: mostly from the game's current level, sometimes one either side."""
        every, common, tiers = words()
        level = self._level(s)
        t = int(level)
        roll, ahead = random.random(), level - int(level)      # further into a level: more chance of the next one
        if roll < 0.2 and t > 0:
            t -= 1
        elif roll > 0.9 - ahead * 0.35 and t < len(TIERS) - 1:
            t += 1
        t = max(0, min(len(TIERS) - 1, t))
        recent = set(s.get("recentPrompts", []))
        pool = [p for p in tiers[t] if p not in recent and p != s.get("prompt")]
        prompt = random.choice(pool or tiers[t])
        s["recentPrompts"] = (s.get("recentPrompts", []) + [prompt])[-12:]
        s["prompt"] = prompt
        s["promptLevel"] = t
        s["typing"] = ""

    def _event(self, s, kind, seat, word="", extra=None):
        s["eventNo"] += 1
        s["event"] = {"no": s["eventNo"], "kind": kind, "seat": seat, "word": word, **(extra or {})}

    def _fuse(self, s):
        f = FUSES.get(s["options"]["fuse"], FUSES["normal"])
        hi = max(f["floor"], f["hi"] - f["drop"] * s["blasts"])
        lo = min(f["lo"], hi - 4)
        hold = s["options"].get("hold", "auto")
        if hold != "auto":                         # the leader picked a fixed minimum
            return random.uniform(lo, hi), float(hold)
        return random.uniform(lo, hi), f["hold"] if s["blasts"] < 4 else max(2.2, f["hold"] - 1)

    def _light(self, room, s, now):
        """A new bomb, lit and handed to whoever's turn it is."""
        s["bomb"] += 1
        fuse, _ = self._fuse(s)
        s["phase"] = "lit"
        s["lit_at"] = s["held_at"] = now
        s["blow_at"] = now + fuse
        self._prompt(s)
        self._event(s, "lit", s["turn"])
        self._plan_bot(room, s, now)

    def _plan_bot(self, room, s, now):
        """If a bot holds the bomb, decide now what it will type and when (or that it's stumped)."""
        s["bot"] = None
        seat = s["turn"]
        if not self.is_bot(room, s["seats"][seat]):
            return
        every, common, tiers = words()
        found = [w for w in common if s["prompt"] in w and w not in s["used"] and len(w) <= 12]
        knows = {0: .97, 1: .93, 2: .85, 3: .72, 4: .58}.get(s["promptLevel"], .6)
        if not found or random.random() > knows:
            s["bot"] = {"word": "", "start": now + random.uniform(2, 5), "done": 0}
            return
        found.sort(key=len)
        word = random.choice(found[: max(3, len(found) // 3)])
        think = random.uniform(1.0, 2.6) + s["promptLevel"] * random.uniform(0.3, 1.1)
        s["bot"] = {"word": word, "start": now + think, "done": now + think + len(word) * random.uniform(0.11, 0.2)}

    # ---- Clock ---------------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        if "letters" not in s:                     # a game saved before the alphabet/results update
            n = len(s["seats"])
            s.update({"letters": [""] * n, "alphas": [0] * n, "fast": [None] * n, "hardest": [None] * n,
                      "outOrder": [i for i in range(n) if s["lives"][i] <= 0], "survived": [0] * n, "ended": None})
        if s["phase"] in ("ready", "boom"):
            if now >= s["until"]:
                self._light(room, s, now)
                return True
            return False
        if s["phase"] != "lit":
            return False
        if now >= s["blow_at"]:
            self._blow(room, s, now)
            return True
        holder = s["seats"][s["turn"]]
        if not self.present(room, holder):
            # the holder has gone (closed the page, lost their connection): the bomb doesn't wait the whole fuse for
            # someone who isn't there. It goes off once their few safe seconds are up, so the game keeps moving.
            s["blow_at"] = min(s["blow_at"], max(now, s["held_at"] + self._fuse(s)[1]))
        holder_bot = self.is_bot(room, holder)
        if holder_bot != bool(s.get("bot")):          # the leader swapped a bot in or out mid-bomb
            if holder_bot:
                self._plan_bot(room, s, now)
            else:
                s["bot"] = None
        b = s.get("bot")
        if b and now >= b["start"]:
            if not b["word"]:                      # stumped: types a little, gives up, sweats it out
                if s["typing"] != "...":
                    s["typing"] = "..."
                    return True
                return False
            if now >= b["done"]:
                self._pass(room, s, s["turn"], b["word"], now)
                return True
            shown = b["word"][: max(1, int(len(b["word"]) * (now - b["start"]) / max(0.1, b["done"] - b["start"])))]
            if shown != s["typing"]:
                s["typing"] = shown
                return True
        return False

    def _blow(self, room, s, now):
        seat = s["turn"]
        name = self.seat_name(room, s, seat)
        s["lives"][seat] = max(0, s["lives"][seat] - 1)
        s["blasts"] += 1
        s["bot"] = None
        out = s["lives"][seat] == 0
        left = self.alive(s)
        self._event(s, "boom", seat, extra={"out": out, "prompt": s["prompt"], "could": self._could(s)})
        for i in left:
            s["survived"][i] += 1
        if out:
            s["outOrder"].append(seat)
        if out:
            self._log(s, f"KABOOM! {name} is out.", "bad")
        else:
            hearts = s["lives"][seat]
            self._log(s, f"KABOOM! {name} loses a heart ({hearts} left).", "bad")
        if len(left) <= 1:
            s["phase"] = "over"
            win = left[0] if left else seat
            s["ended"] = now
            self.finish(s, win, f"{self.seat_name(room, s, win)} is the last one standing!")
            return
        s["phase"] = "boom"
        s["until"] = now + BOOM_SECONDS
        s["turn"] = seat if not out else self._next_alive(s, seat)

    def _could(self, s, n=3):
        """A few everyday words that would have saved the holder, shortest-ish first."""
        _, common, _ = words()
        found = [w for w in common if s["prompt"] in w and w not in s["used"] and w != s["prompt"] and 3 <= len(w) <= 10]
        found.sort(key=lambda w: (abs(len(w) - 6), w))
        pick = found[:12]
        random.shuffle(pick)
        return [w for w in pick[:n]]

    def _alphabet(self, room, s, seat, word):
        """Tick off this word's letters; True if that finished the set."""
        if s["options"].get("alphabet", "on") != "on":
            return False
        have = set(s["letters"][seat]) | (set(word.upper()) & set(ALPHABET))
        if set(ALPHABET) <= have:
            s["letters"][seat] = ""
            s["alphas"][seat] += 1
            return True
        s["letters"][seat] = "".join(ch for ch in ALPHABET if ch in have)
        return False

    def _pass(self, room, s, seat, word, now):
        s["used"][word] = seat
        s["count"] += 1
        s["words"][seat] += 1
        if len(word) > len(s["best"][seat]):
            s["best"][seat] = word
        s["recent"] = ([{"word": word, "seat": seat, "prompt": s["prompt"]}] + s["recent"])[:10]
        took = round(now - s["held_at"], 1)
        if s["fast"][seat] is None or took < s["fast"][seat]["t"]:
            s["fast"][seat] = {"t": took, "word": word}
        h = s["hardest"][seat]
        if h is None or s["promptLevel"] > h["lv"] or (s["promptLevel"] == h["lv"] and len(s["prompt"]) > len(h["prompt"])):
            s["hardest"][seat] = {"lv": s["promptLevel"], "prompt": s["prompt"], "word": word}
        alpha = self._alphabet(room, s, seat, word)
        long_word = len(word) >= HEAL_LENGTH
        healed = (long_word or alpha) and s["lives"][seat] < s["maxLives"]
        name = self.seat_name(room, s, seat)
        if healed:
            s["lives"][seat] += 1
            why = f"({len(word)} letters)" if long_word else "and finished the alphabet"
            self._log(s, f"{name} played {word.upper()} {why} and wins back a heart!", "good")
        elif alpha:
            self._log(s, f"{name} finished the alphabet (hearts already full).", "good")
        nxt = self._next_alive(s, seat)
        self._event(s, "pass", seat, word, {"to": nxt, "prompt": s["prompt"], "heal": healed, "alpha": alpha})
        s["turn"] = nxt
        s["held_at"] = now
        _, hold = self._fuse(s)
        s["blow_at"] = max(s["blow_at"], now + hold)       # everyone gets a moment, never an instant blast
        self._prompt(s)
        self._plan_bot(room, s, now)

    # ---- Moves ---------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        if action != "word":
            return "Unknown action."
        if s["phase"] != "lit":
            return "Wait for the next bomb."
        if seat != s["turn"]:
            return "It's not your bomb. Yet."
        word = clean_word(data.get("word"))
        prompt = s["prompt"]
        if not word:
            return "Type a word first."
        if prompt not in word:
            return f"It needs {prompt.upper()} in it."
        if len(word) < 3 or word == prompt:
            return "Make it a longer word than that."
        if word in s["used"]:
            who = self.seat_name(room, s, s["used"][word])
            return f"{word.upper()} has been used already (by {who})."
        every, _, _ = words()
        if word not in every:
            return f"{word.upper()} isn't in the dictionary."
        self._pass(room, s, seat, word, time.time())
        return None

    def relay(self, room, pid, data):
        """What the holder is typing, passed on live so everyone can watch them sweat."""
        s = room.state
        if not self.in_game(s) or s.get("phase") != "lit" or data.get("t") != "type":
            return None
        seat = self.seat_of(s, pid)
        if seat is None or seat != s["turn"]:
            return None
        text = clean_word(data.get("text"))
        s["typing"] = text
        return {"t": "type", "seat": seat, "text": text, "bomb": s["bomb"], "prompt": s["prompt"]}

    def skip(self, room, s):
        if s["phase"] != "lit":
            return "There's no bomb to pass right now."
        seat = s["turn"]
        nxt = self._next_alive(s, seat)
        self._event(s, "skip", seat, extra={"to": nxt})
        s["turn"] = nxt
        s["held_at"] = time.time()
        s["blow_at"] = max(s["blow_at"], s["held_at"] + self._fuse(s)[1])
        self._prompt(s)
        self._plan_bot(room, s, s["held_at"])
        return None

    def skip_label(self, room, s):
        return f"{self.seat_name(room, s, s['turn'])}'s bomb"

    # ---- View ----------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        if not s["started"]:
            return {"phase": "lobby"}
        now = time.time()
        return {
            "phase": s["phase"], "turn": s["turn"], "prompt": s["prompt"], "promptLevel": s["promptLevel"],
            "lives": s["lives"], "maxLives": s["maxLives"], "words": s["words"], "best": s["best"],
            "bomb": s["bomb"], "blasts": s["blasts"], "count": s["count"], "recent": s["recent"],
            "event": s["event"], "typing": s["typing"],
            # How long the bomb has been burning and how long this player has held it. Never how long is left.
            "litFor": round(now - s["lit_at"], 2) if s["phase"] == "lit" else 0,
            "heldFor": round(now - s["held_at"], 2) if s["phase"] == "lit" else 0,
            "wait": round(max(0, s.get("until", 0) - now), 2) if s["phase"] in ("ready", "boom") else 0,
            "level": min(5, int(self._level(s)) + 1),
            "healAt": HEAL_LENGTH,
            "alphabet": ALPHABET if s["options"].get("alphabet", "on") == "on" else "",
            "letters": s["letters"], "alphas": s["alphas"],
            "results": self._results(room, s) if s["phase"] == "over" else None,
        }

    def _results(self, room, s):
        """Final standings: winner first, then the last out to the first out, with each player's numbers."""
        order = [i for i in self.alive(s)] + list(reversed(s["outOrder"]))
        order += [i for i in range(len(s["seats"])) if i not in order]
        rows = []
        for place, i in enumerate(order, 1):
            rows.append({"seat": i, "place": place, "words": s["words"][i], "best": s["best"][i],
                         "fast": s["fast"][i], "hardest": s["hardest"][i], "alphas": s["alphas"][i],
                         "survived": s["survived"][i]})
        return rows
