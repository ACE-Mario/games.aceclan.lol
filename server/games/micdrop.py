"""Mic Drop: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

A head-to-head rhyme battle party game. Each round:

  1. write     Everyone is paired off into battles. Each battle has a topic with two sides ("Cats vs Dogs") and
               each rapper stands up for one side. The game hands you a verse of four lines with the 1st and 3rd
               already written (from bars.txt [setup]); you write the 2nd and 4th, ideally rhyming with the line
               above. Everyone writes at once on their phone.
  2. perform   One battle at a time, the shared screen plays a beat (made in the browser from beats.json) and the
               verses are performed bar by bar: read out by a robot MC (text to speech), or by the rappers
               themselves with the words lighting up on the beat. The crowd can tap fire while a verse plays.
  3. vote      Everyone who isn't in that battle (watchers too) votes for the better verse.
  4. result    Points, then the next battle, or the next round.

Points: 100 a vote (200 in the final round), +100 to the battle winner, +25 for every one of your lines that
rhymes, +10 for each extra rhyme inside a line (at most 2 a line), +15 for a callout (naming your opponent or their
side in one of your lines, once a verse), +5 a fire tap (each person can give a rapper at most 8 a verse).

Saving lines (Dec 29): the page sends what you type as a draft a moment after you stop typing ({"draft": true}), so a
half-finished line is never lost when the clock runs out. Drafts don't count as "done": only a line you saved (Enter,
or leaving the box) does, so the writing phase can't end early while somebody is still mid-line.

Pairing: with an even number of players everyone has one battle a round. With an odd number the last player
battles the first one too, so one player writes two verses that round (a different player each round); each of
their two battles scores half, so battling twice is no edge.

Nobody ever sees anyone else's lines before the performance: drafts sit in s["hidden"][seat] (only that player
gets it) and the finished verses are copied into s["pub"] battle by battle, as each one is performed.
"""
import json
import os
import random
import re
import time

from . import paths
from .kit import KitGame, move, shuffled

LINE_MAX = 70            # characters a written line may have (long lines don't fit a bar)
VOTE_POINTS = 100        # per vote; doubled in the final round
WIN_BONUS = 100          # the battle's winner (most votes); a tie gives both
RHYME_POINTS = 25        # per written line that rhymes with the line above it
FIRE_POINTS = 5          # per fire tap from the crowd
FIRE_CAP = 8             # fire taps one person can give one verse
INNER_POINTS = 10        # per extra word inside a written line that also rhymes with the line above (Dec 29)
INNER_CAP = 2            # extra rhymes that score in one line (so a line of nothing but rhymes can't run away with it)
CALLOUT_POINTS = 15      # once a verse, for naming your opponent or a word from their side in your own lines
RESULT_SECONDS = 9       # how long a battle's result stays up
INTRO_BARS = 2           # bars of beat before the first rapper starts
SWITCH_BARS = 1          # bars of beat between the two rappers
BARS_PER_LINE = 2        # each line of a verse gets two bars of the beat (room to breathe for text to speech)
LINES = 4                # a verse is four lines: game, you, game, you


class MicDrop(KitGame):
    id = "micdrop"

    # ======================================================================================================
    # Data files: bars.txt (words) and beats.json (beat names and tempos)
    # ======================================================================================================
    def bank(self):
        """bars.txt as {"matchup": [(a, b)], "setup": [(line, [rhymes])], "bot": [template]}."""
        out = {"matchup": [], "setup": [], "bot": []}
        section = None
        for line in self.lines("bars.txt"):
            m = re.fullmatch(r"\[(\w+)\]", line)
            if m:
                section = m.group(1)
                continue
            if section == "matchup" and " vs " in line:
                a, b = line.split(" vs ", 1)
                out["matchup"].append((a.strip(), b.strip()))
            elif section == "setup" and "|" in line:
                text, words = line.split("|", 1)
                rhymes = [w.strip().lower() for w in words.split(",") if w.strip()]
                if text.strip() and rhymes:
                    out["setup"].append((text.strip(), rhymes))
            elif section == "bot" and "{r}" in line:
                out["bot"].append(line)
        return out

    def beats(self):
        """beats.json's beats (only id, name and bpm matter here: they time the performance)."""
        try:
            with open(os.path.join(paths.game_dir(self.id), "beats.json"), encoding="utf-8") as f:
                beats = json.load(f).get("beats", [])
        except (OSError, ValueError):
            beats = []
        good = [b for b in beats if isinstance(b.get("bpm"), (int, float)) and 50 <= b["bpm"] <= 200]
        return good or [{"id": "basement", "name": "Basement Tape", "bpm": 90}]

    # ======================================================================================================
    # Start of a game, and of each round
    # ======================================================================================================
    def setup(self, room, s):
        bank = self.bank()
        if len(bank["matchup"]) < 6 or len(bank["setup"]) < 12 or not bank["bot"]:
            return "bars.txt is missing lines (it needs [matchup], [setup] and [bot] sections)."
        s["pub"].update(rounds=int(self.option(s, "rounds")), voice=self.option(s, "voice"),
                        battle=None, result=None, history=[], fire={})
        s["used_matchups"] = []
        s["used_setups"] = []
        s["double"] = []                          # seats that already wrote two verses in a round (odd tables)
        self.new_round(room, s)

    def new_round(self, room, s):
        """Pair everyone off, deal each battle a topic + beat and each verse its two game lines, then write."""
        bank = self.bank()
        seats = shuffled(self.in_seats(s))
        s["twice"] = None                         # this round's double battler (odd tables only)
        # Odd table: the player who battles twice is someone who hasn't done it yet (fair over the night).
        if len(seats) % 2:
            fresh = [i for i in seats if i not in s["double"]] or seats
            twice = random.choice(fresh)
            s["double"].append(twice)
            s["twice"] = twice
            seats.remove(twice)
            seats.insert(0, twice)
        pairs = [(seats[i], seats[i + 1]) for i in range(0, len(seats) - 1, 2)]
        if len(seats) % 2:
            pairs.append((seats[-1], seats[0]))   # the odd one out takes on the "twice" player

        beats = self.beats()
        battles = []
        for n, (a, b) in enumerate(pairs):
            sides = list(self._draw(s, "used_matchups", bank["matchup"]))
            random.shuffle(sides)
            beat = random.choice(beats)
            verses = []
            for seat, side, them in ((a, sides[0], sides[1]), (b, sides[1], sides[0])):
                opp = self.who(room, s, b if seat == a else a)
                lines = []
                for _ in range(LINES // 2):
                    text, rhymes = self._draw(s, "used_setups", bank["setup"])
                    lines.append({"text": fill(text, opp=opp, side=side, them=them), "rhymes": rhymes, "by": None})
                    lines.append({"text": "", "by": seat})      # the rapper writes this one
                verses.append({"seat": seat, "side": side, "lines": lines})
            battles.append({"n": n, "topic": f"{verses[0]['side']} vs {verses[1]['side']}",
                            "beat": {"id": beat["id"], "name": beat.get("name", beat["id"]), "bpm": beat["bpm"]},
                            "verses": verses})
        s["battles"] = battles                     # server-only until each battle is performed
        s["battle_i"] = 0

        # Each player gets only their own verse(s): the game lines, the rhyme hints, and their drafts.
        for seat in range(len(s["seats"])):
            mine = []
            for bt in battles:
                for v_i, v in enumerate(bt["verses"]):
                    if v["seat"] == seat:
                        opp = bt["verses"][1 - v_i]["seat"]
                        mine.append({"battle": bt["n"], "verse": v_i, "side": v["side"], "topic": bt["topic"],
                                     "opp": opp, "lines": [dict(l) for l in v["lines"]]})
            s["hidden"][seat] = {"verses": mine}
        last = s["round"] >= s["pub"]["rounds"]
        s["pub"].update(battle=None, result=None, final=last, battles=len(battles),
                        lineup=[[bt["verses"][0]["seat"], bt["verses"][1]["seat"], bt["topic"]] for bt in battles])
        self.say(s, f"Round {s['round']}{' (final round, double votes)' if last else ''}: "
                    f"{len(battles)} battle{'s' if len(battles) != 1 else ''}. Write your bars!")
        self.phase(s, "write", seconds=int(self.option(s, "clock")), everyone=True)

    def _draw(self, s, used_key, items):
        """A random item nobody has had yet this game (starts again when the list runs out)."""
        used = s[used_key]
        free = [i for i in range(len(items)) if i not in used]
        if not free:
            used.clear()
            free = list(range(len(items)))
        pick = random.choice(free)
        used.append(pick)
        return items[pick]

    # ======================================================================================================
    # Moves
    # ======================================================================================================
    @move("bar", phase="write")
    def bar(self, room, s, seat, data):
        """One written line: {"battle": n, "line": 1 or 3, "value": text, "draft": bool}.

        draft True = the page autosaving while you type: the text is kept (so it's performed even if the clock runs
        out before you press Enter) but doesn't count as finished, and it takes back a "done" you already had, so
        the phase never ends while you're changing a line. When every one of a player's lines is saved for real,
        their answer counts as done; when the last player is done the beat drops straight away."""
        draft = bool(data.get("draft")) if isinstance(data, dict) else False
        text = self.text(data, "value", LINE_MAX)
        if not text and not draft:
            return "Write a line first."
        n, line = self.num(data, "battle", 0, 99), self.num(data, "line", 0, LINES - 1)
        mine = s["hidden"][seat].get("verses", [])
        verse = next((v for v in mine if v["battle"] == n), None)
        if verse is None or line is None or verse["lines"][line].get("by") != seat:
            return "That isn't one of your lines."
        verse["lines"][line]["text"] = text or ""
        verse["lines"][line]["saved"] = bool(text) and not draft
        written = [l for v in mine for l in v["lines"] if l.get("by") == seat]
        if all(l["text"] and l.get("saved") for l in written):
            self.answer(s, seat, True)
        else:
            s["answers"].pop(str(seat), None)        # editing again: not done any more
        return None

    @move("vote", phase="vote", watchers=True)
    def vote(self, room, s, seat, data):
        """A crowd vote for one of the two verses ({"verse": 0 or 1}). Rappers in this battle can't vote."""
        bt = s["battles"][s["battle_i"]]
        pick = self.num(data, "verse", 0, 1)
        if pick is None:
            return "Pick a verse."
        if seat is not None and seat in (bt["verses"][0]["seat"], bt["verses"][1]["seat"]):
            return "You're in this battle. The crowd decides."
        if seat is not None:
            return self.answer(s, seat, pick)
        s["crowd"][s.get("_pid") or "?"] = pick     # a watcher: one vote each, by player id
        return None

    @move("fire", phase="perform", watchers=True)
    def fire(self, room, s, seat, data):
        """A fire tap for whoever's verse is playing now. Capped per person per verse so it can't be spammed."""
        bt = s["battles"][s["battle_i"]]
        v_i = self.playing_verse(s, bt)
        if v_i is None:
            return None                              # between verses: nobody to cheer for, just ignore it
        rapper = bt["verses"][v_i]["seat"]
        if seat == rapper:
            return "No cheering for yourself."
        who = f"s{seat}" if seat is not None else "w" + str(s.get("_pid"))
        key = f"{v_i}:{who}"
        taps = s["fire_taps"].get(key, 0)
        if taps >= FIRE_CAP:
            return None
        s["fire_taps"][key] = taps + 1
        s["pub"]["fire"][str(v_i)] = s["pub"]["fire"].get(str(v_i), 0) + 1
        return None

    def handle(self, room, pid, action, data):
        """Note who sent a move, so watcher votes and fire taps can be counted once per person."""
        room.state["_pid"] = pid
        try:
            return super().handle(room, pid, action, data)
        finally:
            room.state.pop("_pid", None)

    # ======================================================================================================
    # Phase ends: write -> (perform -> vote -> result) per battle -> next round or the end
    # ======================================================================================================
    def end_write(self, room, s):
        """Copy everyone's lines into the server's battles; the house writes any line left empty."""
        bank = self.bank()
        for seat in range(len(s["seats"])):
            for mine in s["hidden"][seat].get("verses", []):
                real = s["battles"][mine["battle"]]["verses"][mine["verse"]]
                for i, line in enumerate(mine["lines"]):
                    if line.get("by") is None:
                        continue
                    text = line["text"]
                    house = not text
                    if house:
                        text = bot_line(bank["bot"], real["lines"][i - 1]["rhymes"])
                    real["lines"][i]["text"] = text
                    real["lines"][i]["house"] = house
        # Mark rhymes, extra rhymes and callouts now, so the performance can flash them as they land.
        for bt in s["battles"]:
            for v_i, v in enumerate(bt["verses"]):
                other = bt["verses"][1 - v_i]
                targets = callout_words(self.who(room, s, other["seat"]), other["side"], v["side"])
                v["callout"] = False
                for i in range(1, LINES, 2):
                    above, mine = v["lines"][i - 1], v["lines"][i]
                    if mine.get("house"):
                        mine["rhymes"], mine["inner"] = False, 0
                        continue
                    target = last_word(above["text"])
                    mine["rhymes"] = rhymes_with(last_word(mine["text"]), target, above["rhymes"])
                    mine["inner"] = inner_rhymes(mine["text"], target, above["rhymes"])
                    if not v["callout"] and targets & set(words_of(mine["text"])):
                        v["callout"] = True
        self.start_battle(room, s)

    def start_battle(self, room, s):
        """Put the next battle on stage: its verses go public now, and the beat clock starts."""
        bt = s["battles"][s["battle_i"]]
        s["fire_taps"] = {}
        s["crowd"] = {}
        s["pub"]["fire"] = {}
        s["pub"]["result"] = None
        s["pub"]["battle"] = public_battle(bt)
        bar = 240.0 / bt["beat"]["bpm"]          # one 4/4 bar in seconds
        verse_bars = LINES * BARS_PER_LINE
        s["pub"]["battle"]["timing"] = {"bar": bar, "intro": INTRO_BARS, "switch": SWITCH_BARS,
                                        "perLine": BARS_PER_LINE, "lines": LINES}
        total = (INTRO_BARS + verse_bars + SWITCH_BARS + verse_bars + 1) * bar
        self.phase(s, "perform", seconds=round(total, 2))
        s["perform_at"] = s["phase_at"]

    def playing_verse(self, s, bt):
        """Which verse (0 or 1) is being performed right now, from the clock, or None between them."""
        if s.get("phase") != "perform":
            return None
        bar = 240.0 / bt["beat"]["bpm"]
        t = (time.time() - s["perform_at"]) / bar - INTRO_BARS
        verse_bars = LINES * BARS_PER_LINE
        if 0 <= t < verse_bars:
            return 0
        t -= verse_bars + SWITCH_BARS
        if 0 <= t < verse_bars:
            return 1
        return None

    def end_perform(self, room, s):
        """The beat's done: the crowd votes. Rappers in this battle are marked as done so nobody waits on them."""
        bt = s["battles"][s["battle_i"]]
        rappers = {bt["verses"][0]["seat"], bt["verses"][1]["seat"]}
        self.phase(s, "vote", seconds=int(self.option(s, "vote")), everyone=True)
        for seat in rappers:
            s["answers"][str(seat)] = "rapper"

    def end_vote(self, room, s):
        bt = s["battles"][s["battle_i"]]
        votes = [0, 0]
        for seat, pick in self.answers(s).items():
            if pick in (0, 1):
                votes[pick] += 1
        for pick in s["crowd"].values():
            votes[pick] += 1
        mult = 2 if s["pub"].get("final") else 1
        lead = max(votes)
        rows = []
        for v_i, v in enumerate(bt["verses"]):
            rhymes = sum(1 for i in range(1, LINES, 2) if v["lines"][i].get("rhymes"))
            inner = sum(v["lines"][i].get("inner", 0) for i in range(1, LINES, 2))
            callout = bool(v.get("callout"))
            fire = s["pub"]["fire"].get(str(v_i), 0)
            won = votes[v_i] == lead and lead > 0
            gain = (votes[v_i] * VOTE_POINTS * mult + (WIN_BONUS if won else 0) + rhymes * RHYME_POINTS
                    + inner * INNER_POINTS + (CALLOUT_POINTS if callout else 0) + fire * FIRE_POINTS)
            half = v["seat"] == s.get("twice")
            if half:
                gain //= 2                           # two battles this round, so each one counts half (fair)
            self.points(s, v["seat"], gain)
            rows.append({"seat": v["seat"], "votes": votes[v_i], "rhymes": rhymes, "inner": inner, "callout": callout,
                         "fire": fire, "won": won, "gain": gain, "half": half})
        s["pub"]["result"] = {"rows": rows, "mult": mult}
        winners = [r["seat"] for r in rows if r["won"]]
        if len(winners) == 1:
            self.say(s, f"{self.who(room, s, winners[0])} takes the battle {max(votes)}-{min(votes)}. Mic drop.", "good")
        elif winners:
            self.say(s, "The crowd can't split them: it's a tie.")
        else:
            self.say(s, "Nobody voted. Rhymes and fire decide the points.")
        # Keep a short record for the end screen (the best line of the night etc.).
        s["pub"]["history"].append({"round": s["round"], "topic": bt["topic"], "verses": s["pub"]["battle"]["verses"],
                                    "rows": rows})
        self.phase(s, "result", seconds=RESULT_SECONDS)

    def end_result(self, room, s):
        s["battle_i"] += 1
        if s["battle_i"] < len(s["battles"]):
            self.start_battle(room, s)
            return
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["battle"] = None
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.new_round(room, s)

    # ======================================================================================================
    # What each player is sent: the kit sends s["pub"] and their own s["hidden"]; add watcher vote counts.
    # ======================================================================================================
    def extra_view(self, room, s, seat):
        """How many watchers have voted (the page shows it under the seated players' ticks)."""
        return {"crowdVotes": len(s.get("crowd", {})) if s.get("phase") == "vote" else 0}

    # ======================================================================================================
    # Bots
    # ======================================================================================================
    def bot(self, room, s, seat):
        """Bots fill in their lines from bars.txt [bot] (ending on a rhyme), and vote for the verse with more
        rhymes most of the time."""
        if s["phase"] == "write":
            mine = s["hidden"][seat].get("verses", [])
            bank = self.bank()
            for v in mine:
                for i, line in enumerate(v["lines"]):
                    if line.get("by") == seat and not line["text"]:
                        return "bar", {"battle": v["battle"], "line": i,
                                       "value": bot_line(bank["bot"], v["lines"][i - 1]["rhymes"])}
            return None
        if s["phase"] == "vote":
            bt = s["battles"][s["battle_i"]]
            score = [sum(1 for l in v["lines"] if l.get("rhymes") is True) + random.random() * 4 for v in bt["verses"]]
            return "vote", {"verse": 0 if score[0] >= score[1] else 1}
        return None

    def _everyone_bots(self, room, s, now):
        """The kit asks each bot once per everyone-phase; a bot writing several lines needs asking again."""
        changed = super()._everyone_bots(room, s, now)
        if s.get("phase") == "write":
            for seat in self.in_seats(s):
                if seat in s["bot_asked"] and str(seat) not in s["answers"] and self.is_bot(room, s["seats"][seat]):
                    want = self.bot(room, s, seat)
                    if want:
                        self.play(room, s, seat, want[0], want[1])
                        changed = True
        return changed


# ---- Helpers ----------------------------------------------------------------------------------------------------
def fill(text, **names):
    """Put the names into a [setup] line: {opp}, {side}, {them}."""
    for k, v in names.items():
        text = text.replace("{" + k + "}", v)
    return text


def public_battle(bt):
    """A battle as everyone may see it (only sent once it's on stage)."""
    return {
        "n": bt["n"], "topic": bt["topic"], "beat": bt["beat"],
        "verses": [{"seat": v["seat"], "side": v["side"], "callout": bool(v.get("callout")),
                    "lines": [{"text": l["text"], "mine": l.get("by") is not None, "house": bool(l.get("house")),
                               "rhymes": bool(l.get("rhymes")) if l.get("by") is not None else None,
                               "inner": int(l.get("inner", 0)) if l.get("by") is not None else 0}
                              for l in v["lines"]]}
                   for v in bt["verses"]],
    }


def bot_line(templates, rhymes):
    return random.choice(templates).replace("{r}", random.choice(rhymes or ["yeah"]))


def words_of(text):
    """A line's words, lower case, without apostrophes at the ends ("opp's" stays "opp's", so names match below)."""
    return [w.strip("'") for w in re.findall(r"[a-z0-9']+", (text or "").lower()) if w.strip("'")]


def last_word(text):
    words = words_of(text)
    return words[-1] if words else ""


# Little words that never count as a callout or an extra rhyme on their own.
_SMALL = {"the", "and", "for", "with", "you", "your", "are", "but", "not", "that", "this", "all", "out", "off", "one",
          "cut", "first", "life", "being", "people", "made", "real", "on", "in", "a", "an", "of", "to", "no"}


def callout_words(opp_name, their_side, my_side):
    """Words that count as calling out your opponent: their name (and its first word, with or without 's), plus
    any 3+ letter word of their side that isn't also in yours ("Pineapple on pizza vs No pineapple on pizza" has
    nothing to call out but the name)."""
    out = set()
    name = words_of(opp_name)
    if name:
        out.update(w for w in name if len(w) >= 3)
        out.update(w + "'s" for w in name if len(w) >= 3)
    mine = set(words_of(my_side))
    for w in words_of(their_side):
        if len(w) >= 3 and w not in mine and w not in _SMALL:
            out.update({w, w + "s", w.rstrip("s")})
    out.discard("")
    return out


def inner_rhymes(text, target, hints=()):
    """Extra rhymes inside a line: other words (not the last one, 3+ letters, each counted once) that rhyme with
    the word the line is answering. "I'm late with my plate, can't wait" against "great" scores two. Capped."""
    words = words_of(text)[:-1]
    seen, n = set(), 0
    for w in words:
        if len(w) < 3 or w in seen or w in _SMALL:
            continue
        seen.add(w)
        if rhymes_with(w, target, hints):
            n += 1
    return min(n, INNER_CAP)


# Spellings that sound the same at the end of a word, folded together before comparing (a rough ear, not a
# dictionary: good enough to spot "late / eight / straight" and "night / bite / height"). Long vowel sounds become
# capital letters (A E I O U) so they can't be mixed up with the short ones ("hat" is not "hate").
_SOUNDS = [("eigh", "A"), ("aigh", "A"), ("igh", "I"), ("ough", "O"), ("ay", "A"), ("ai", "A"), ("ey", "A"),
           ("ee", "E"), ("ea", "E"), ("oa", "O"), ("oo", "U"), ("ew", "U"), ("ue", "U"), ("ou", "W"), ("ow", "W"),
           ("ph", "f"), ("ck", "k"), ("c", "k"), ("q", "k"), ("z", "s")]
_VOWELS = "aeiouyAEIOUW"
# Words English spells against the rules, written the way they sound to the rules above.
_ODD = {"great": "grAt", "break": "brAk", "steak": "stAk", "through": "thrU", "you": "jU", "two": "tU", "do": "dU",
        "to": "tU", "who": "hU", "shoe": "shU", "said": "sed", "says": "sez", "again": "agen", "one": "wun",
        "done": "dun", "none": "nun", "son": "sun", "won": "wun", "ton": "tun", "come": "kum", "some": "sum",
        "love": "luv", "of": "uv", "what": "wut", "was": "wuz", "eye": "I", "buy": "bI", "bye": "bI", "high": "hI"}


def rhyme_key(word):
    """The sound at the end of a word: its last vowel sound and everything after it."""
    w = re.sub(r"[^a-z]", "", word.lower())
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        w = w[:-1]                                   # plurals rhyme with the single word (cats / hat)
    # Magic e: "late" -> "lAt", "bite" -> "bIt", so they can meet "eight" (eigh -> A) and "night" (igh -> I).
    w = _ODD.get(w, w)
    m = re.search(r"([aeiouy])([^aeiouy]{1,2})e$", w)
    if m:
        w = w[:m.start()] + ("I" if m.group(1) == "y" else m.group(1).upper()) + m.group(2)
    if re.search(r"[^aeiou]y$", w):                  # fly / my / why say "I"; happy / funny say "E"
        w = w[:-1] + ("I" if len(w) <= 3 else "E")
    for a, b in _SOUNDS:
        w = w.replace(a, b)
    m = re.search(f"[{_VOWELS}]+[^{_VOWELS}]*$", w)
    return m.group(0) if m else w


def rhymes_with(word, target, hints=()):
    """Does `word` rhyme with `target`? The setup's own rhyme list always counts; otherwise compare the end
    sounds. The same word twice doesn't count (that's not a rhyme, that's a repeat)."""
    if not word or not target or word == target:
        return False
    if word in hints:
        return True
    a, b = rhyme_key(word), rhyme_key(target)
    return bool(a) and (a == b or (len(a) >= 3 and len(b) >= 3 and a[-3:] == b[-3:]))
