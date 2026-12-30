"""Straight Face: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

A bluffing party game played on phones. Each round shows a strange but TRUE fact with one bit missing:

    "Wombats are famous for doing poos shaped like ___."

1. Write  (everyone at once): each player writes a fake answer that sounds true ("tiny stars"). Writing the real
          answer is refused ("that's the truth, write a fake!") but earns a small Know-it-all bonus.
2. Vote   (everyone at once): every fake plus the truth are shown in a shuffled list. With only a few players the
          game adds house fibs from the question bank, so there are always at least four choices. Everyone picks
          the one they think is real (never their own). A player can also Bet on their pick once per game:
          right doubles what the truth is worth, wrong costs points.
3. Reveal: who fell for what, then the truth.

Before each fact (when "Topic" is on its default) one player picks the topic from three, taking turns round the
table, so everyone gets a say in what comes up. Stuck while writing? "Lie for me" shows two ready-made fakes from
the bank, privately. While voting you can also tap the heart on any fake you found funny (no points, but the
most-liked liar gets an award), and people watching the room can guess too (the audience's picks are shown at the
reveal; they score nothing). Facts played recently on this server are kept in server/saved/straightface/, so the
next game picks facts you haven't seen first.

Scoring (the last round counts double when that option is on):
    picked the truth              +1000          (+1000 more if you bet on it, -500 if you bet and were wrong)
    each player fooled by you     +500
    knew the real answer          +250 once a round (you still have to write a fake)

Questions live in questions.txt next to the page (format at the top of that file). The server reads it again
whenever it changes. Settings (rounds, clocks, double last round) and the rules text are in game.json.
"""
import json
import os
import random
import re
import threading

from .kit import KitGame, move, shuffled

# ---- Points (kept together so they're easy to tune with `gamekit.py sim straightface`) --------------------------
TRUTH = 1000          # you found the real answer
FOOLED = 500          # per player who picked your fake
KNOW_IT_ALL = 250     # you typed the real answer while writing (once per round)
BET_LOSS = 500        # you bet on a fake

MIN_CHOICES = 4       # house fibs top the vote list up to this many choices
MAX_FIB = 60          # longest fake answer, in characters
IDEAS = 2             # "Lie for me" shows this many ready-made fakes
TOPIC_CHOICES = 3     # topics offered to the picker each round
PICK_SECONDS = 15     # how long the picker has before a topic is picked for them

# Facts played lately, oldest first, so the next game deals unseen facts first. Kept between server restarts in
# server/saved/ (not in git). Only the fact text is stored.
RECENT_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "saved", "straightface",
                           "recent.json")
RECENT_KEEP = 600     # more than the bank holds, so "oldest seen" still means something once everything's been played
_recent_lock = threading.Lock()
_recent = None        # loaded on first use

# Words that don't change what an answer means: "the moon" = "moon", "a pig" = "pig".
_FILLER = {"a", "an", "the", "some", "of", "its", "their", "his", "her"}


def norm(text):
    """Text cut down to what matters for "is this the same answer?": lower case, letters and digits only, no
    little filler words, simple plurals folded ("cubes" -> "cube")."""
    words = re.sub(r"[^a-z0-9 ]+", " ", str(text).lower().replace("&", " and ")).split()
    out = []
    for w in words:
        if w in _FILLER:
            continue
        if len(w) > 3 and w.endswith("es") and not w.endswith("ses"):
            w = w[:-2]
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        out.append(w)
    return " ".join(out)


def typo_close(a, b):
    """True when two normed answers are the same thing written with a slip: one wrong, missing or extra letter (or
    two in long answers). Short words must match exactly, since "moon" and "mood" are different answers, and so must
    every number."""
    if a == b:
        return True
    if re.sub(r"\D", "", a) != re.sub(r"\D", "", b):
        return False                             # "12 hours" and "13 hours" are different answers, not a slip
    n = min(len(a), len(b))
    allow = 2 if n >= 9 else 1 if n >= 5 else 0
    if not allow or abs(len(a) - len(b)) > allow:
        return False
    # Edit distance, stopping early once a row can't get back under the limit.
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
        if min(cur) > allow:
            return False
        prev = cur
    return prev[-1] <= allow


def recent_facts():
    """The facts played lately, oldest first (a list of fact strings)."""
    global _recent
    with _recent_lock:
        if _recent is None:
            try:
                with open(RECENT_FILE, encoding="utf-8") as f:
                    data = json.load(f)
                _recent = [x for x in data if isinstance(x, str)] if isinstance(data, list) else []
            except (OSError, ValueError):
                _recent = []
        return list(_recent)


def note_played(fact):
    """Remember that a fact was just played (moves it to the newest end) and save the list."""
    global _recent
    recent_facts()                               # make sure it's loaded
    with _recent_lock:
        _recent = [x for x in _recent if x != fact] + [fact]
        _recent = _recent[-RECENT_KEEP:]
        try:
            os.makedirs(os.path.dirname(RECENT_FILE), exist_ok=True)
            tmp = RECENT_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(_recent, f)
            os.replace(tmp, RECENT_FILE)
        except OSError:
            pass                                 # can't save: the game still plays, it just may repeat sooner


def fresh_first(bank):
    """The bank in dealing order: facts never played here first (shuffled), then the ones played longest ago."""
    seen = {fact: i for i, fact in enumerate(recent_facts())}
    return sorted(shuffled(bank), key=lambda q: seen.get(q["fact"], -1))


def parse_question(line):
    """One questions.txt line -> a question dict, or None when the line doesn't read right.
    topic | fact with ___ | real answer | other ways to write it (;) | house fibs (;)"""
    parts = [p.strip() for p in line.split("|")]
    if len(parts) != 5 or "___" not in parts[1] or not parts[2]:
        return None
    topic, fact, truth, alts, fibs = parts
    alts = [a.strip() for a in alts.split(";") if a.strip()]
    fibs = [f.strip() for f in fibs.split(";") if f.strip()]
    same = {norm(truth)} | {norm(a) for a in alts}
    fibs = [f for f in fibs if norm(f) not in same]       # a house fib that's secretly the truth would be unfair
    if len(fibs) < 2:
        return None
    return {"topic": topic, "fact": fact, "truth": truth, "same": sorted(same), "fibs": fibs}


class StraightFace(KitGame):
    id = "straightface"      # the folder name; never change it once people have played (rejoin links use it)
    spectate = True          # watchers can follow along (they see the vote list and the reveal, not who wrote what)
    REVEAL_BASE = 7          # seconds the reveal stays up, plus a little per choice so long lists can be read
    REVEAL_PER = 1.2
    REVEAL_MAX = 18

    # ---- Questions ---------------------------------------------------------------------------------------------
    def questions(self):
        """questions.txt as a list of question dicts, skipping lines that don't read right."""
        out = []
        for line in self.lines("questions.txt"):
            q = parse_question(line)
            if q:
                out.append(q)
        return out

    def is_truth(self, q, text):
        """Is this typed answer really the true one? Exact match after norm(), a slip of one letter ("flamboyence"),
        or the truth's main words inside it ("a big lobster" for "lobster"), so a player can't sneak the truth in
        as a "fake"."""
        n = norm(text)
        if not n:
            return False
        for same in q["same"]:
            if typo_close(n, same):
                return True
            if len(same) >= 4 and re.search(rf"\b{re.escape(same)}\b", n):
                return True
        return False

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.questions()
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} questions in questions.txt. Add more, or pick fewer rounds."
        n = len(s["seats"])
        # The facts still to come, unseen ones first. Kept out of s["pub"], so nobody can read ahead.
        s["pool"] = fresh_first(bank)
        s["current"] = None
        s["pub"]["rounds"] = rounds
        s["pub"]["double"] = self.option(s, "double") == "on"
        s["pub"]["picking"] = (self.option(s, "topic") or "turns") == "turns"
        s["bets_left"] = [1] * n                 # one Bet per player per game
        # Running totals for the end-of-game awards.
        s["stats"] = {"fooled": [0] * n, "found": [0] * n, "fell": [0] * n, "likes": [0] * n, "knew": [0] * n}
        s["best_lie"] = None                     # the single fake that fooled the most people in one round
        s["picker"] = -1                         # whose turn it was to pick a topic last
        for i in range(n):
            s["hidden"][i]["bets"] = 1
        self.next_fact(room, s)

    def question(self, s):
        return s["current"]

    def worth(self, s):
        """This round's multiplier: 2 on the last round when "Last round counts double" is on."""
        last = s["round"] >= s["pub"]["rounds"]
        return 2 if (last and s["pub"]["double"]) else 1

    def next_fact(self, room, s):
        """A new round: let this round's picker choose a topic, or deal the next fact straight away."""
        s["pub"].update(topic=None, fact=None, choices=None, reveal=None, likes=None, crowd=None, offer=None,
                        chooser=None, worth=self.worth(s), last=s["round"] >= s["pub"]["rounds"])
        offer = self.offer(s) if s["pub"]["picking"] else []
        if len(offer) < 2:                       # topic picking off (or the pool is all one topic): just deal
            return self.ask(room, s, s["pool"][0])
        live = self.in_seats(s)
        people = [i for i in live if not self.is_bot(room, s["seats"][i])] or live   # bots only pick at an all-bot table
        later = [i for i in people if i > s["picker"]]
        seat = later[0] if later else people[0]  # round the table, one picker per fact
        s["picker"] = seat
        s["offer"] = offer
        s["pub"]["offer"] = [q["topic"] for q in offer]
        s["pub"]["chooser"] = seat
        self.start_turn(room, s, seat, "pick", PICK_SECONDS)

    def offer(self, s):
        """Up to TOPIC_CHOICES facts from the front of the pool, each from a different topic."""
        out, topics = [], set()
        for q in s["pool"]:
            if q["topic"] not in topics:
                topics.add(q["topic"])
                out.append(q)
                if len(out) == TOPIC_CHOICES:
                    break
        return out

    def ask(self, room, s, q):
        """Show this fact and start the writing clock."""
        s["pool"] = [x for x in s["pool"] if x is not q]
        s["current"] = q
        s["offer"] = None
        note_played(q["fact"])
        s["likes"] = {}                          # {choice number as text: [seats who liked it]}
        s["crowd"] = {}                          # {watcher: choice number}
        s["pub"].update(topic=q["topic"], fact=q["fact"], offer=None, chooser=None)
        for h in s["hidden"]:
            for key in ("own", "knew", "ideas", "liked"):   # last round's private bits
                h.pop(key, None)
        self.phase(s, "write", seconds=int(self.option(s, "write_clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @move("topic", phase="pick", turn=True)
    def topic(self, room, s, seat, data):
        """The picker chose one of the offered topics. data: {pick: 0..2}."""
        pick = self.num(data, "pick", 0, len(s["offer"]) - 1)
        if pick is None:
            return "Pick one of the topics."
        q = s["offer"][pick]
        self.say(s, f"{self.who(room, s, seat)} picked {q['topic']}.")
        self.ask(room, s, q)
        return None

    def end_pick(self, room, s):
        """The picker ran out of time (or the leader pressed Skip): pick for them."""
        q = random.choice(s["offer"])
        self.say(s, f"Out of time, so it's {q['topic']}.")
        self.ask(room, s, q)

    @move("ideas", phase="write")
    def ideas(self, room, s, seat, data):
        """"Lie for me": show this player (only) a couple of ready-made fakes from the bank. The same ones come back
        if they ask again, so there's no fishing for a better pair."""
        me = s["hidden"][seat]
        if me.get("ideas"):
            return None
        q = self.question(s)
        taken = {norm(t) for t in self.answers(s).values()}
        free = [f for f in q["fibs"] if norm(f) not in taken] or list(q["fibs"])
        me["ideas"] = shuffled(free)[:IDEAS]
        return None

    @move("fib", phase="write")
    def fib(self, room, s, seat, data):
        """A player's fake answer. Kept in s["answers"], so nobody else sees it until the vote (and even then
        nobody sees whose it is until the reveal)."""
        text = self.text(data, "value", MAX_FIB)
        if not text:
            return "Write a fake answer first."
        q = self.question(s)
        if self.is_truth(q, text):
            # They know it! A small reward, once a round, but they still have to bluff.
            if not s["hidden"][seat].get("knew"):
                s["hidden"][seat]["knew"] = True
                s["stats"]["knew"][seat] += 1
                self.points(s, seat, KNOW_IT_ALL)
                self.say(s, f"{self.who(room, s, seat)} knows the real answer (+{KNOW_IT_ALL}). Now they have to fake one.", "good")
            return "That's the real answer! Nice. Now write a fake one to fool everybody."
        return self.answer(s, seat, text)        # changing your fake is fine until the clock runs out

    @move("vote", phase="vote")
    def vote(self, room, s, seat, data):
        """Pick the choice you think is true. data: {pick: choice number, bet: true/false}."""
        choices = s["choice_rows"]
        pick = self.num(data, "pick", 0, len(choices) - 1)
        if pick is None:
            return "Pick one of the answers."
        if seat in choices[pick]["by"]:
            return "That one's yours! Pick the one you think is real."
        bet = bool(data.get("bet")) if isinstance(data, dict) else False
        if bet and s["bets_left"][seat] <= 0:
            return "You've already used your Bet this game."
        return self.answer(s, seat, {"pick": pick, "bet": bet})

    @move("like", phase="vote")
    def like(self, room, s, seat, data):
        """Tap the heart on a fake you found funny (tap again to take it back). Not your own, and not the truth's
        choice either, though nobody knows which that is: a heart on the truth just counts for nobody. No points;
        the end awards name the most-liked liar."""
        rows = s["choice_rows"]
        i = self.num(data, "pick", 0, len(rows) - 1)
        if i is None:
            return "Pick an answer to like."
        if seat in rows[i]["by"]:
            return "You can't like your own fake."
        fans = s["likes"].setdefault(str(i), [])
        if seat in fans:
            fans.remove(seat)
        else:
            fans.append(seat)
        s["hidden"][seat]["liked"] = sorted(int(k) for k, v in s["likes"].items() if seat in v)
        s["pub"]["likes"] = [len(s["likes"].get(str(k), [])) for k in range(len(rows))]
        return None

    @move("guess", phase="vote", watchers=True)
    def guess(self, room, s, seat, data):
        """Someone watching guesses which one is true. Players vote with the big buttons instead."""
        if seat is not None:
            return "Players vote with the answer buttons."
        pick = self.num(data, "pick", 0, len(s["choice_rows"]) - 1)
        if pick is None:
            return "Pick one of the answers."
        who = getattr(room, "current_pid", None) or f"w{len(s['crowd'])}"
        s["crowd"][who] = pick
        s["pub"]["crowd"] = {"count": len(s["crowd"])}   # how many have guessed, never what
        return None

    def handle(self, room, pid, action, data):
        # Note who's guessing so one watcher counts once (kit moves get a seat, not a player id).
        room.current_pid = pid
        try:
            return super().handle(room, pid, action, data)
        finally:
            room.current_pid = None

    def view(self, room, pid):
        # Note whose page this is, so extra_view can hand a watcher back their own guess.
        room.view_pid = pid
        try:
            return super().view(room, pid)
        finally:
            room.view_pid = None

    def extra_view(self, room, s, seat):
        """Watchers are told which answer they guessed, so their pick stays lit on a redraw."""
        if seat is None and s.get("started") and s.get("phase") == "vote":
            pid = getattr(room, "view_pid", None)
            return {"myGuess": s.get("crowd", {}).get(pid)} if pid else {}
        return {}

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_write(self, room, s):
        """Writing is over: build the vote list. Same fakes from two players become one choice (both get credit),
        a one-letter slip counts as the same, then house fibs fill it up to MIN_CHOICES, then the truth goes in and
        everything is shuffled."""
        q = self.question(s)
        rows, keys = [], []
        for seat, text in sorted(self.answers(s).items()):
            key = norm(text)
            twin = next((r for r, k in zip(rows, keys) if typo_close(key, k)), None)
            if twin:
                twin["by"].append(seat)
                continue
            rows.append({"text": text, "by": [seat], "kind": "fib"})
            keys.append(key)
        house = [f for f in shuffled(q["fibs"]) if not any(typo_close(norm(f), k) for k in keys)]
        while len(rows) + 1 < MIN_CHOICES and house:
            rows.append({"text": house.pop(), "by": [], "kind": "house"})
        rows.append({"text": q["truth"], "by": [], "kind": "truth"})
        random.shuffle(rows)
        s["choice_rows"] = rows                  # who wrote what stays on the server until the reveal
        s["pub"]["choices"] = [r["text"] for r in rows]
        s["pub"]["likes"] = [0] * len(rows)
        s["pub"]["crowd"] = {"count": 0}
        for seat in range(len(s["seats"])):      # each writer sees which choice is their own (so it's greyed out)
            s["hidden"][seat]["own"] = next((i for i, r in enumerate(rows) if seat in r["by"]), None)
        wrote = sum(len(r["by"]) for r in rows)
        if wrote == 0:
            self.say(s, "Nobody wrote a fake, so the house wrote them all.")
        self.phase(s, "vote", seconds=int(self.option(s, "vote_clock")), everyone=True)

    def end_vote(self, room, s):
        """Score the round and show who fell for what."""
        rows, mult = s["choice_rows"], s["pub"]["worth"]
        votes = self.answers(s)                  # {seat: {"pick": i, "bet": bool}}
        gains = {i: 0 for i in range(len(s["seats"]))}
        pickers = [[] for _ in rows]
        bets = []
        for seat, v in votes.items():
            row = rows[v["pick"]]
            pickers[v["pick"]].append(seat)
            if v["bet"]:
                s["bets_left"][seat] -= 1
                s["hidden"][seat]["bets"] = s["bets_left"][seat]
                bets.append(seat)
            if row["kind"] == "truth":
                gains[seat] += TRUTH * mult * (2 if v["bet"] else 1)
                s["stats"]["found"][seat] += 1
            else:
                s["stats"]["fell"][seat] += 1
                if v["bet"]:
                    gains[seat] -= BET_LOSS * mult
                for author in row["by"]:         # everyone who wrote this fake scores for each player fooled
                    gains[author] += FOOLED * mult
                    s["stats"]["fooled"][author] += 1
        for seat, g in gains.items():
            if g:
                self.points(s, seat, g)
        likes = [len(s["likes"].get(str(i), [])) for i in range(len(rows))]
        crowd = [0] * len(rows)
        for pick in s["crowd"].values():
            crowd[pick] += 1
        for i, row in enumerate(rows):
            for author in row["by"]:             # hearts count for the award, for everyone who wrote that fake
                s["stats"]["likes"][author] += likes[i]
            if row["kind"] == "fib" and pickers[i]:
                best = s["best_lie"]
                if not best or len(pickers[i]) > best["n"]:
                    s["best_lie"] = {"text": row["text"], "by": list(row["by"]), "n": len(pickers[i]),
                                     "fact": s["pub"]["fact"]}
        # The reveal list: fakes first (most fooled at the end, for drama), then the truth last.
        order = sorted(range(len(rows)), key=lambda i: (rows[i]["kind"] == "truth", len(pickers[i])))
        truth_i = next(i for i, r in enumerate(rows) if r["kind"] == "truth")
        s["pub"]["reveal"] = {
            "rows": [{"text": rows[i]["text"], "kind": rows[i]["kind"], "by": rows[i]["by"], "picked": pickers[i],
                      "likes": likes[i], "crowd": crowd[i]} for i in order],
            "gains": gains, "bets": bets,
            # The audience's score for the round (only when someone was watching and guessed).
            "audience": {"found": crowd[truth_i], "total": len(s["crowd"])} if s["crowd"] else None,
        }
        found = [self.who(room, s, i) for i in pickers[truth_i]]
        q = self.question(s)
        self.say(s, f"The truth: {q['fact'].replace('___', q['truth'].upper())}"
                    + (f" Found by {', '.join(found)}." if found else " Nobody found it!"), "good" if found else "")
        secs = min(self.REVEAL_MAX, self.REVEAL_BASE + self.REVEAL_PER * len(rows))
        self.phase(s, "reveal", seconds=secs)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["awards"] = self.awards(room, s)
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.next_fact(room, s)

    def awards(self, room, s):
        """End screen awards: the best liar, the best lie detector, the most gullible, the know-it-all, the crowd
        favourite (most hearts) and the smoothest single lie of the night. Ties share it; nobody gets an award
        for a total of 0."""
        out = []
        for key, title, line in (("fooled", "Best liar", "fooled people {n} time{s}"),
                                 ("found", "Lie detector", "found the truth {n} time{s}"),
                                 ("fell", "Believes anything", "fell for {n} fake{s}"),
                                 ("likes", "Crowd favourite", "{n} heart{s} for their fakes"),
                                 ("knew", "Know-it-all", "knew the real answer {n} time{s}")):
            vals = s["stats"][key]
            best = max(vals) if vals else 0
            if best <= 0:
                continue
            seats = [i for i, v in enumerate(vals) if v == best]
            out.append({"title": title, "seats": seats, "text": line.format(n=best, s="" if best == 1 else "s")})
        b = s.get("best_lie")
        if b and b["n"] >= 2:                    # one person falling for it isn't much of a story
            out.append({"title": "Smoothest lie", "seats": b["by"], "quote": b["text"],
                        "text": f"fooled {b['n']} people at once"})
        return out

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """Bots pick a random topic, write a house fib from the bank (one nobody else has used) and vote with a
        fair nose for the truth: 45% of the time they spot it, otherwise they fall for something. Now and then
        they Bet, and now and then they heart a fake."""
        if s["phase"] == "pick":
            return "topic", {"pick": random.randrange(len(s["offer"]))}
        q = self.question(s)
        if s["phase"] == "write":
            used = {norm(t) for t in self.answers(s).values()}
            free = [f for f in q["fibs"] if norm(f) not in used]
            if not free:                         # a big table ran the bank dry: borrow a fib from another fact
                other = s["pool"] or [q]
                free = [random.choice(random.choice(other)["fibs"])]
            return "fib", {"value": random.choice(free)}
        if s["phase"] == "vote":
            rows = s["choice_rows"]
            mine = [i for i, r in enumerate(rows) if seat in r["by"]]
            truth = next(i for i, r in enumerate(rows) if r["kind"] == "truth")
            others = [i for i in range(len(rows)) if i not in mine and i != truth]
            if others and random.random() < .25:
                self.like(room, s, seat, {"pick": random.choice(others)})
            pick = truth if (random.random() < .45 or not others) else random.choice(others)
            bet = s["bets_left"][seat] > 0 and random.random() < .2
            return "vote", {"pick": pick, "bet": bet}
        return None
