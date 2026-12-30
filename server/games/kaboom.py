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
- When a bomb blows, everyone sees a few words that would have worked, and who passed it on with
  the least time to spare (revealed only after the blast, so it never gives away the fuse).
- Stuck letters (option): letters that blew someone up stay on the next bomb, up to STICK_MAX
  blasts in a row, like the classic browser version. Everyone remembers the letters that got them.
- Words (option): plain English, or English plus every League champion and VALORANT agent name.
- Bots (option): easy, normal or sharp.
- Every game goes in the Kaboom record book (server/saved/shows/, see showbook.py): wins, most
  words in a game, and feats like the longest word ever, the quickest throw and the closest shave.
  Bots never count. The end screen shows the game bomb by bomb ("How it went").

Words: kaboom/words.txt.gz, about 115,000 English words from SCOWL (spelling lists by Kevin
Atkinson, see kaboom/WORDS-LICENSE.txt), British and American spellings, no names. Words that
end in * are everyday words: the letter groups are picked from those, so each one has plenty
of answers people actually know, and bots answer with them. kaboom/extra.txt adds gaming and
internet words (NERFED, RESPAWNING, SKILLSHOT ...) that the spelling lists don't have.
"""
import gzip
import os
import random
import re
import time
from collections import Counter

from . import showbook
from .base import SeatedGame
from .paths import game_dir

SITE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WORDS_FILE = os.path.join(game_dir("kaboom"), "words.txt.gz")
EXTRA_FILE = os.path.join(game_dir("kaboom"), "extra.txt")
# The "clan words" option also takes these names (one per line, name first, "|" then clues).
NAME_FILES = [os.path.join(game_dir("acedle"), "champions.txt"), os.path.join(game_dir("acedle"), "agents.txt")]

BOOM_SECONDS = 3.2          # the pause after a blast before the next bomb is lit
START_SECONDS = 2.6         # "Get ready" before the very first bomb
HEAL_LENGTH = 11            # a word this long wins back a heart
ALPHABET = "ABCDEFGHILMNOPRSTU"   # play every one of these (across your words) to win back a heart
MAX_WORD = 30
STICK_MAX = 2               # stuck letters: how many blasts in a row the same letters can cause
CLOSE_SHAVE = 1.5           # a pass with less than this many seconds left on the fuse is a close shave
KEEP_BOMBS = 60             # bombs kept for the end screen's "How it went"
KEEP_CHAIN = 40             # words kept per bomb for it

# Bot skill: how likely they are to know a word for each level of letters, and how long they think.
BOT_SKILL = {
    "easy": {"knows": {0: .9, 1: .8, 2: .65, 3: .5, 4: .35}, "think": 1.6},
    "normal": {"knows": {0: .97, 1: .93, 2: .85, 3: .72, 4: .58}, "think": 1.0},
    "sharp": {"knows": {0: .99, 1: .98, 2: .95, 3: .88, 4: .78}, "think": 0.6},
}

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
_NAMES = None


def _extra_words():
    """kaboom/extra.txt: gaming and internet words that count everywhere (missing file = none)."""
    try:
        with open(EXTRA_FILE, encoding="utf-8") as f:
            text = "\n".join(ln for ln in f if not ln.lstrip().startswith("#"))
    except OSError:
        return set()
    return {w for w in (clean_word(x) for x in text.split()) if len(w) >= 3}


def clan_names():
    """League champion + VALORANT agent names for the "clan words" option, as the game spells them typed:
    KAISA for Kai'Sa, DRMUNDO and MUNDO for Dr. Mundo, KAYO for KAY/O. Read from ACEdle's lists."""
    global _NAMES
    if _NAMES is None:
        names = set()
        for path in NAME_FILES:
            try:
                with open(path, encoding="utf-8") as f:
                    for line in f:
                        if line.startswith("#") or not line.strip():
                            continue
                        name = line.split("|")[0].strip()
                        whole = clean_word(name)
                        if len(whole) >= 3:
                            names.add(whole)
                        for part in re.split(r"[\s&.]+", name):   # each part of a two-word name too
                            part = clean_word(part)
                            if len(part) >= 3:
                                names.add(part)
            except OSError:
                pass
        _NAMES = names
    return _NAMES


def words():
    """(every word, everyday words, prompts by tier). Loaded once, the first time a room needs it."""
    global _DICT
    if _DICT is None:
        every, common = _extra_words(), []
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
        "stick": [("new", "New letters after a blast"), ("stick", "Letters stick after a blast (up to 2 blasts)")],
        "dict": [("english", "English words"), ("clan", "English + League champions + VALORANT agents")],
        "bots": [("normal", "Normal bots"), ("easy", "Easy bots"), ("sharp", "Sharp bots")],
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
            # stuck letters, close shaves and the bomb-by-bomb story for the end screen
            "stuck": 0, "lastPass": None, "shave": [None] * n, "history": [], "chain": [], "recentPrompts": [],
            "feats": [],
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
        s["lastPass"] = None
        s["chain"] = []
        stuck = s.get("stuck", 0)
        if s["options"].get("stick") == "stick" and 0 < stuck <= STICK_MAX - 1 and s.get("prompt"):
            s["typing"] = ""                       # the letters that just blew someone up stay on the bomb
        else:
            stuck = 0
            s["stuck"] = 0
            self._prompt(s)
        self._event(s, "lit", s["turn"], extra={"stuck": stuck})
        self._plan_bot(room, s, now)

    def _plan_bot(self, room, s, now):
        """If a bot holds the bomb, decide now what it will type and when (or that it's stumped)."""
        s["bot"] = None
        seat = s["turn"]
        if not self.is_bot(room, s["seats"][seat]):
            return
        every, common, tiers = words()
        found = [w for w in common if s["prompt"] in w and w not in s["used"] and len(w) <= 12]
        skill = BOT_SKILL.get(s["options"].get("bots", "normal"), BOT_SKILL["normal"])
        knows = skill["knows"].get(s["promptLevel"], .6)
        if not found or random.random() > knows:
            s["bot"] = {"word": "", "start": now + random.uniform(2, 5), "done": 0}
            return
        found.sort(key=len)
        word = random.choice(found[: max(3, len(found) // 3)])
        think = (random.uniform(1.0, 2.6) + s["promptLevel"] * random.uniform(0.3, 1.1)) * skill["think"]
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
        if "shave" not in s:                       # a game saved before stuck letters / close shaves / history
            s.update({"stuck": 0, "lastPass": None, "shave": [None] * len(s["seats"]), "history": [], "chain": [],
                      "feats": []})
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
        # who got rid of it with the least time left (told only now, after the blast)
        lp = s.get("lastPass")
        escaped = lp if lp and lp["left"] < CLOSE_SHAVE else None
        s["stuck"] = s.get("stuck", 0) + 1 if s["options"].get("stick") == "stick" else 0
        sticks = s["options"].get("stick") == "stick" and s["stuck"] < STICK_MAX
        # with stuck letters the answers stay hidden: the next holder gets these same letters
        self._event(s, "boom", seat, extra={"out": out, "prompt": s["prompt"], "could": [] if sticks else self._could(s),
                                            "escaped": escaped, "secs": round(now - s["lit_at"], 1),
                                            "sticks": sticks})
        s.setdefault("history", []).append({"n": s["bomb"], "chain": s.get("chain", [])[-KEEP_CHAIN:],
                                            "words": len(s.get("chain", [])), "boom": seat, "prompt": s["prompt"],
                                            "secs": round(now - s["lit_at"], 1), "out": out})
        del s["history"][:-KEEP_BOMBS]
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
            self._save_records(room, s, win)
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
        left = round(max(0.0, s["blow_at"] - now), 2)      # how close it was: kept secret until this bomb blows
        s["lastPass"] = {"seat": seat, "left": left, "word": word}
        if s["shave"][seat] is None or left < s["shave"][seat]["left"]:
            s["shave"][seat] = {"left": left, "word": word}
        s.setdefault("chain", []).append([seat, word, s["prompt"]])
        s["stuck"] = 0                                      # somebody beat the letters: they're unstuck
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
        if word not in every and not (s["options"].get("dict") == "clan" and word in clan_names()):
            more = " Champion and agent names count with the clan words option." if word in clan_names() else ""
            return f"{word.upper()} isn't in the dictionary.{more}"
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
        s["stuck"] = 0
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
            return {"phase": "lobby", **showbook.view("kaboom", s)}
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
            "history": s.get("history", []) if s["phase"] == "over" else None,
            "stuck": s.get("stuck", 0) if s["options"].get("stick") == "stick" else 0,
            "feats": s.get("feats", []) if s["phase"] == "over" else None,
            **(showbook.view("kaboom", s) if s["phase"] == "over" else {}),
        }

    def _results(self, room, s):
        """Final standings: winner first, then the last out to the first out, with each player's numbers."""
        order = [i for i in self.alive(s)] + list(reversed(s["outOrder"]))
        order += [i for i in range(len(s["seats"])) if i not in order]
        rows = []
        for place, i in enumerate(order, 1):
            rows.append({"seat": i, "place": place, "words": s["words"][i], "best": s["best"][i],
                         "fast": s["fast"][i], "hardest": s["hardest"][i], "alphas": s["alphas"][i],
                         "survived": s["survived"][i], "shave": (s.get("shave") or [None] * len(s["seats"]))[i]})
        return rows

    # ---- Record book ---------------------------------------------------------------------------
    def _save_records(self, room, s, win):
        """Once per game: wins and words for the Hall of Fame, plus all-time feats. People only, never bots.
        s["feats"] gets the feats this game broke, for the end screen."""
        if s.get("book_saved"):
            return
        seats = list(enumerate(s["seats"]))
        people = set(showbook.people(room, [pid for _, pid in seats]))
        scores = {pid: s["words"][i] for i, pid in seats if pid in people}
        detail = {pid: (s["best"][i] or "").upper() for i, pid in seats if pid in people}
        showbook.save_show("kaboom", room, s, scores, [s["seats"][win]] if s["seats"][win] in people else [],
                           label="words", detail=detail)
        got = []
        try:
            # longest bomb (most words passed before it blew): anyone holding it may be a bot, so it goes to the room
            for i, pid in seats:
                if pid not in people:
                    continue
                name = room.players.get(pid, {}).get("name", "Someone")
                if s["best"][i]:
                    w = s["best"][i]
                    if showbook.set_feat("kaboom", "longest", "Longest word", name, len(w), w.upper()):
                        got.append({"feat": "Longest word", "name": name, "value": f"{w.upper()} ({len(w)})"})
                if s["fast"][i]:
                    f = s["fast"][i]
                    if showbook.set_feat("kaboom", "fastest", "Quickest throw", name, f["t"],
                                         f["word"].upper(), low=True, unit="s"):
                        got.append({"feat": "Quickest throw", "name": name, "value": f"{f['t']:.1f} s"})
                if s["hardest"][i]:
                    h = s["hardest"][i]
                    score = h["lv"] * 10 + len(h["prompt"])
                    if showbook.set_feat("kaboom", "hardest", "Toughest letters", name, score,
                                         f"{h['prompt'].upper()} → {h['word'].upper()}", show=h["prompt"].upper()):
                        got.append({"feat": "Toughest letters", "name": name, "value": h["prompt"].upper()})
                if s["shave"][i] is not None:
                    c = s["shave"][i]
                    if showbook.set_feat("kaboom", "shave", "Closest shave", name, c["left"], c["word"].upper(),
                                         low=True, unit="s left"):
                        got.append({"feat": "Closest shave", "name": name, "value": f"{c['left']:.2f} s left"})
            biggest = max(s.get("history", []), key=lambda b: b["words"], default=None)
            if biggest and biggest["words"]:
                names = sorted({room.players.get(s["seats"][c[0]], {}).get("name", "?")
                                for c in biggest["chain"] if s["seats"][c[0]] in people})
                if names and showbook.set_feat("kaboom", "rally", "Longest bomb", " & ".join(names)[:60],
                                               biggest["words"], f"bomb {biggest['n']}", unit="words"):
                    got.append({"feat": "Longest bomb", "name": " & ".join(names)[:60], "value": f"{biggest['words']} words"})
        except Exception:                          # the record book must never break the end of a game
            pass
        s["feats"] = got
