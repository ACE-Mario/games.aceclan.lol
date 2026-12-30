"""Read the Room: rules for live rooms. Made with the Game Kit (server/games/kit.py, GAMEKIT.md).

An original party game about the people playing. You don't score for knowing facts, you score for knowing your
friends: what most of the room will say, what one player will say about themselves, and how the group splits. Every round
is "everyone answers at once on their phone", then a reveal. Three kinds of round take turns:

  The Crowd     A question about yourself with four answers ("How do you eat a Tim Tam?"). Pick the answer you
                think MOST of the room will pick (yours or not). Match the most common answer for 2 (on a tie,
                every tied answer counts). If no answer gets more than one pick, nobody scores.
  The Hot Seat  One player (each in turn) answers a question about themselves, honestly. Everyone else guesses
                what they picked from the same four options. A right guess scores 2; the hot seat scores 1 for
                each player who read them right (so being honest and predictable pays).
  The Split     A this-or-that. Everyone picks a side AND guesses how many of the room pick the first side.
                Spot on scores 3, one out scores 1. Your side counts the moment you tap it, so a slow count guess
                never takes you out of the split itself.

The Stray (option, on by default; the "odd one out" idea from herd-style party games): in a Crowd round the one
player who is ALONE on an answer nobody else picked takes the Stray, and keeps it until someone else strays. You
can't win while holding it: if the top score holds the Stray, the next best takes the game. Only a single lone
picker takes it (two or more lone pickers = nobody), and only when the room agreed on something.

The last round counts double. Most points wins. The end screen recaps what the room said each round and hands out
awards worked out from the whole game's answers (Mind reader, Open book, Mystery, Herd animal, Pollster, and the
two players who read each other best).

Questions live in prompts.txt next to the page, one [section] per round kind. Edit it while the server runs: the
next game reads the new file. Settings (rounds, clock, rules text) are in game.json.
"""
import random
from collections import deque

from .kit import KitGame, move, shuffled

# The round kinds in the order they take turns. Round 1 is a Crowd, 2 a Split, 3 a Hot Seat, then round again.
KINDS = ("crowd", "split", "hot")
REVEAL_SECONDS = 9           # how long a reveal stays up before the next question ...
REVEAL_PER_PLAYER = .5       # ... plus a little per player (more names to read), up to REVEAL_MAX
REVEAL_MAX = 14
EACH_HOT_ROUNDS_CAP = 30     # "Everyone gets a hot seat" never makes a game longer than this many rounds
HOT_OPTIONS = 4              # Crowd and Hot Seat questions always have four answers to pick from

# Points (before the last round's double)
CROWD_MATCH = 2              # you picked the room's most common answer
HOT_RIGHT = 2                # you guessed the hot seat's answer
HOT_READ = 1                 # the hot seat, per player who guessed them right
SPLIT_EXACT = 3              # your count of first-side pickers was spot on
SPLIT_NEAR = 1               # ... or one out

# Questions asked in recent games, per round kind (newest last). A new game deals questions nobody has seen lately
# first, so the same group playing twice in a night doesn't get the same cards. Kept in memory only: a server
# restart forgets it, which is fine (it's about one night of play).
RECENT = {k: deque(maxlen=400) for k in KINDS}


class ReadTheRoom(KitGame):
    id = "readroom"          # the folder name; never change it once people have played (rejoin links use it)

    # ---- Questions ---------------------------------------------------------------------------------------------
    def bank(self):
        """prompts.txt as {"crowd": [...], "hot": [...], "split": [...]}.

        [crowd]  "question | answer | answer | answer | answer"
        [hot]    "question | answer | answer | answer | answer"; {name} = the hot seat's name
        [split]  "question | first side | second side"
        Lines in the wrong shape are skipped, so a typo can't stop a game.
        """
        out = {k: [] for k in KINDS}
        section = None
        for line in self.lines("prompts.txt"):
            if line.startswith("[") and line.endswith("]"):
                section = line[1:-1].strip().lower()
                continue
            parts = [p.strip() for p in line.split("|")]
            if section in ("crowd", "hot") and len(parts) == 1 + HOT_OPTIONS and all(parts):
                out[section].append(parts)
            elif section == "split" and len(parts) == 3 and all(parts):
                out["split"].append(parts)
        return out

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        n = len(s["seats"])
        # Hot seats: real people first (random order), bots after. Reading a bot is no fun, so when there are fewer
        # Hot Seat rounds than players, people get them before bots do.
        humans = [i for i in range(n) if not self.is_bot(room, s["seats"][i])]
        bots = [i for i in range(n) if i not in humans]
        s["hot_order"] = shuffled(humans) + shuffled(bots)
        s["hot_count"] = 0

        choice = self.option(s, "rounds")
        if choice == "each":
            # "Everyone gets a hot seat": one full lap of the three kinds per person (bots don't need a turn)
            rounds = min(EACH_HOT_ROUNDS_CAP, len(KINDS) * max(2, len(humans)))
        else:
            rounds = int(choice)
        kinds = [KINDS[i % len(KINDS)] for i in range(rounds)]
        bank = self.bank()
        decks = {}
        for kind in KINDS:
            need = kinds.count(kind)
            if len(bank[kind]) < need:
                return f"prompts.txt only has {len(bank[kind])} [{kind}] questions. Add more, or pick fewer rounds."
            decks[kind] = self.deal(kind, bank[kind], need)   # kept out of s["pub"], so nobody can read ahead
        s["decks"] = decks
        s["kinds"] = kinds
        s["stray_on"] = self.option(s, "stray") != "off"
        # Per-seat tallies for the end-of-game awards (server only until the end; see awards()).
        s["tally"] = [{"crowd": 0, "crowd_of": 0, "reads": 0, "reads_of": 0, "read_by": 0, "read_of": 0,
                       "split_exact": 0, "split_off": 0, "split_of": 0, "strays": 0} for _ in range(n)]
        s["pairs"] = {}                                  # "guesser>hot": [right, of]
        s["pub"].update(rounds=rounds, recap=[], reveal=None, stray=None, stray_on=s["stray_on"], awards=None)
        self.ask(room, s)

    @staticmethod
    def deal(kind, questions, need):
        """`need` questions for one kind: ones not asked lately first, then the least recently asked."""
        recent = list(RECENT[kind])
        texts = {q[0] for q in recent}
        fresh = shuffled([q for q in questions if q[0] not in texts])
        if len(fresh) < need:                           # the group has been through the lot: oldest repeats first
            age = {q[0]: i for i, q in enumerate(recent)}
            old = sorted((q for q in questions if q[0] in texts), key=lambda q: age.get(q[0], 0))
            fresh += old
        picked = fresh[:need]
        RECENT[kind].extend(picked)
        return list(reversed(picked))                   # ask() pops from the end: keep the freshest first

    def ask(self, room, s):
        """Set up round s["round"]: pick its question, tell everyone, start the clock."""
        r = s["round"]
        kind = s["kinds"][r - 1]
        q = s["decks"][kind].pop()
        last = r == s["pub"]["rounds"]
        card = {"kind": kind, "double": last, "players": len(s["seats"])}
        if kind == "hot":
            hot = s["hot_order"][s["hot_count"] % len(s["hot_order"])]
            s["hot_count"] += 1
            name = self.who(room, s, hot)
            card.update(hot=hot, text=q[0].replace("{name}", name), options=q[1:])
        else:
            card.update(text=q[0], options=q[1:])
        s["pub"]["card"] = card
        s["pub"]["reveal"] = None
        self.phase(s, "answer", seconds=int(self.option(s, "clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @move("pick", phase="answer")
    def pick(self, room, s, seat, data):
        """The Crowd and the Hot Seat: data {"option": 0-3}.
        Crowd: your bet on the most common answer. Hot Seat: from the hot seat the truth, from anyone else a guess."""
        if s["pub"]["card"]["kind"] not in ("crowd", "hot"):
            return "This round isn't a pick-one-of-four."
        option = self.num(data, "option", 0, HOT_OPTIONS - 1)
        if option is None:
            return "Pick one of the four answers."
        return self.answer(s, seat, option)

    @move("split", phase="answer")
    def split(self, room, s, seat, data):
        """The Split: data {"side": 0|1} and/or {"count": how many of the room pick side 0 (you included)}.

        Tapping a side sends it straight away (count None), so if the clock runs out before you guess the count you
        still count in the split. The phase only ends early once everyone has a count too (see waiting_on)."""
        if s["pub"]["card"]["kind"] != "split":
            return "This round isn't a Split."
        n = len(s["seats"])
        prev = self.answers(s).get(seat) or {}
        side = self.num(data, "side", 0, 1) if "side" in data else prev.get("side")
        count = self.num(data, "count", 0, n) if "count" in data else prev.get("count")
        if side is None:
            return "Pick a side first."
        if "count" in data and count is None:
            return "Guess how many pick the first side."
        # A count that can't be right with your own side is dropped (you switched sides after guessing).
        if count is not None and ((side == 0 and count == 0) or (side == 1 and count == n)):
            if "count" in data:
                return ("You picked the first side yourself, so it's at least 1." if side == 0
                        else "You picked the second side yourself, so not everyone picks the first.")
            count = None
        return self.answer(s, seat, {"side": side, "count": count})

    def waiting_on(self, room, s):
        """As the kit's, but in a Split a player who has a side and no count yet is still being waited for."""
        waiting = super().waiting_on(room, s)
        card = (s.get("pub") or {}).get("card") or {}
        if s.get("everyone") and card.get("kind") == "split":
            got = self.answers(s)
            waiting += [i for i, a in got.items() if a.get("count") is None and i not in waiting
                        and self.present(room, s["seats"][i])]
        return waiting

    def game_view(self, room, s, seat):
        """The kit's view, with "answered" meaning "done" in a Split (side AND count), so the waiting list and the
        ticks next to names don't call someone done who still has to guess the count."""
        out = super().game_view(room, s, seat)
        card = (s.get("pub") or {}).get("card") or {}       # no "pub" yet in the lobby
        if s.get("started") and s.get("everyone") and card.get("kind") == "split":
            got = self.answers(s)
            out["answered"] = sorted(i for i, a in got.items() if a.get("count") is not None)
        return out

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_answer(self, room, s):
        """Everyone answered, the clock ran out, or the leader pressed Skip: score the round and show the reveal."""
        card = s["pub"]["card"]
        got = self.answers(s)                         # {seat: answer}
        mult = 2 if card["double"] else 1
        n = len(s["seats"])
        gains = {i: 0 for i in range(n)}
        tally = s["tally"]
        reveal = {"kind": card["kind"]}

        if card["kind"] == "crowd":
            counts = [0] * HOT_OPTIONS
            for option in got.values():
                counts[option] += 1
            best = max(counts)
            tops = [i for i, c in enumerate(counts) if c == best] if best >= 2 or len(got) == 1 else []
            for i, option in got.items():
                tally[i]["crowd_of"] += 1
                if option in tops:
                    gains[i] += CROWD_MATCH * mult
                    tally[i]["crowd"] += 1
            reveal.update(counts=counts, tops=tops,
                          picks=[{"seat": i, "option": got[i]} for i in sorted(got)])
            stray = self.stray_check(room, s, got, counts, tops)
            if stray is not None:
                reveal["stray"] = stray
            if tops:
                said = " / ".join(card["options"][i] for i in tops)
                s["pub"]["recap"].append({"kind": "crowd", "text": card["text"], "said": said,
                                          "stray": stray})
                self.say(s, f"Most of the room said \"{said}\".", "good")
            elif got:
                self.say(s, "No answer got more than one pick. Nobody scores.")
            else:
                self.say(s, "Nobody answered.")

        elif card["kind"] == "hot":
            hot = card["hot"]
            truth = got.get(hot)
            reveal.update(hot=hot, truth=truth,
                          picks=[{"seat": i, "option": got[i], "right": truth is not None and got[i] == truth}
                                 for i in sorted(got) if i != hot])
            if truth is None:                         # the hot seat didn't answer: nothing to read
                self.say(s, f"{self.who(room, s, hot)} didn't answer, so nobody scores this one.")
            else:
                right = [p["seat"] for p in reveal["picks"] if p["right"]]
                for i in right:
                    gains[i] += HOT_RIGHT * mult
                gains[hot] += HOT_READ * len(right) * mult
                # Tallies for the awards: how well each guesser reads people, how readable the hot seat is, and
                # how well each guesser reads THIS player (the "read each other best" pair).
                for p in reveal["picks"]:
                    g = p["seat"]
                    tally[g]["reads_of"] += 1
                    tally[g]["reads"] += 1 if p["right"] else 0
                    pair = s["pairs"].setdefault(f"{g}>{hot}", [0, 0])
                    pair[0] += 1 if p["right"] else 0
                    pair[1] += 1
                tally[hot]["read_by"] += len(right)
                tally[hot]["read_of"] += len(reveal["picks"])
                who = self.who(room, s, hot)
                s["pub"]["recap"].append({"kind": "hot", "text": card["text"], "said": card["options"][truth],
                                          "seat": hot, "right": len(right), "of": len(reveal["picks"])})
                self.say(s, f"{who} picked \"{card['options'][truth]}\". "
                            f"{len(right)} of {len(reveal['picks'])} read them right.", "good" if right else "")

        else:  # split
            first = sum(1 for a in got.values() if a["side"] == 0)
            reveal.update(first=first, second=len(got) - first,
                          picks=[{"seat": i, "side": got[i]["side"], "count": got[i]["count"]} for i in sorted(got)])
            for i, a in got.items():
                if a["count"] is None:                # picked a side, never guessed the count: in the split, no score
                    continue
                off = abs(a["count"] - first)
                gains[i] += (SPLIT_EXACT if off == 0 else SPLIT_NEAR if off == 1 else 0) * mult
                tally[i]["split_of"] += 1
                tally[i]["split_off"] += off
                tally[i]["split_exact"] += 1 if off == 0 else 0
            s["pub"]["recap"].append({"kind": "split", "text": card["text"],
                                      "said": f"{card['options'][0]} {first}, {card['options'][1]} {len(got) - first}"})
            self.say(s, f"The room split {first} to {len(got) - first}.")

        for i, g in gains.items():
            if g:
                self.points(s, i, g)
        reveal["gains"] = [gains[i] for i in range(n)]
        s["pub"]["reveal"] = reveal
        seconds = min(REVEAL_MAX, REVEAL_SECONDS + REVEAL_PER_PLAYER * n)
        self.phase(s, "reveal", seconds=seconds)

    def stray_check(self, room, s, got, counts, tops):
        """The Stray after a Crowd round: the ONE player alone on an answer nobody else picked takes it.
        Needs the room to have agreed on something (tops), and exactly one lone picker. Returns the seat or None."""
        if not s.get("stray_on") or not tops:
            return None
        lone = [i for i, option in got.items() if counts[option] == 1 and option not in tops]
        if len(lone) != 1:
            return None
        seat = lone[0]
        s["tally"][seat]["strays"] += 1
        before = s["pub"].get("stray")
        s["pub"]["stray"] = seat
        if before == seat:
            self.say(s, f"{self.who(room, s, seat)} strays again and keeps the Stray.", "bad")
        else:
            self.say(s, f"{self.who(room, s, seat)} was the only one on their answer and takes the Stray.", "bad")
        return seat

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["awards"] = self.awards(room, s)
            self.finish_game(room, s)
            return
        s["round"] += 1
        self.ask(room, s)

    def finish_game(self, room, s):
        """Most points wins, but nobody wins holding the Stray: the best score without it takes the game."""
        top = self.top(s)
        stray = s["pub"].get("stray")
        if stray is None or stray not in top:
            self.win(room, s, top)
            return
        others = [i for i in range(len(s["seats"])) if i != stray]
        if not others:
            self.win(room, s, top)
            return
        best = max(s["scores"][i] for i in others)
        winners = [i for i in others if s["scores"][i] == best]
        names = " and ".join(self.who(room, s, i) for i in winners)
        self.win(room, s, winners, f"{self.who(room, s, stray)} had the most points but was holding the Stray, "
                                   f"so {names} win{'s' if len(winners) == 1 else ''}!")

    # ---- Awards ------------------------------------------------------------------------------------------------
    def awards(self, room, s):
        """End-of-game awards, worked out from what everyone answered. Each one names the player(s) who earned
        it and why, in numbers. An award needs enough data to mean something (at least two chances), so short or
        bot-heavy games just show fewer of them. Returns a list of {"id", "title", "seats", "why"}."""
        t = s["tally"]
        n = len(s["seats"])
        out = []

        def best(key, score, need, why, title, low=False):
            # The seat(s) with the best score among those with at least `need` chances at it
            pool = [i for i in range(n) if need(i)]
            if not pool:
                return
            vals = {i: score(i) for i in pool}
            if len(pool) > 1 and len(set(vals.values())) == 1:   # everyone the same: nothing stands out
                return
            target = (min if low else max)(vals.values())
            if not low and target <= 0:
                return
            seats = [i for i in pool if vals[i] == target]
            if len(seats) > max(2, n // 2):         # half the room tied: not much of an award
                return
            out.append({"id": key, "title": title, "seats": seats, "why": why(seats[0])})

        # Mind reader: reads the hot seats best (share of right guesses)
        best("mind", lambda i: t[i]["reads"] / t[i]["reads_of"], lambda i: t[i]["reads_of"] >= 2,
             lambda i: f"read the hot seat right {t[i]['reads']} of {t[i]['reads_of']} times", "Mind reader")
        # Open book: the hot seat everyone could read
        best("open", lambda i: t[i]["read_by"] / t[i]["read_of"], lambda i: t[i]["read_of"] >= 2,
             lambda i: f"{t[i]['read_by']} of {t[i]['read_of']} guesses about them were right", "Open book")
        # Mystery: the hot seat nobody could read
        # (only when the Open book went to someone else: on a tiny table the same player can be both)
        best("mystery", lambda i: t[i]["read_by"] / t[i]["read_of"], lambda i: t[i]["read_of"] >= 2,
             lambda i: f"only {t[i]['read_by']} of {t[i]['read_of']} guesses about them were right", "Mystery",
             low=True)
        opens = [a["seats"] for a in out if a["id"] == "open"]
        if opens and out[-1]["id"] == "mystery" and set(out[-1]["seats"]) & set(opens[0]):
            out.pop()
        # Herd animal: matched the Crowd most often
        best("herd", lambda i: t[i]["crowd"], lambda i: t[i]["crowd_of"] >= 2,
             lambda i: f"went with the room {t[i]['crowd']} of {t[i]['crowd_of']} Crowd rounds", "Herd animal")
        # Pollster: smallest average miss on Split counts
        best("poll", lambda i: t[i]["split_off"] / t[i]["split_of"], lambda i: t[i]["split_of"] >= 2,
             lambda i: (f"called {t[i]['split_exact']} of {t[i]['split_of']} splits spot on" if t[i]["split_exact"]
                        else f"off by {t[i]['split_off'] / t[i]['split_of']:.1f} on average"), "Pollster", low=True)
        # Lone wolf: strayed the most (only when the Stray is on and someone strayed twice or more)
        if s.get("stray_on"):
            best("wolf", lambda i: t[i]["strays"], lambda i: t[i]["strays"] >= 2,
                 lambda i: f"was the only one on their answer {t[i]['strays']} times", "Lone wolf")

        # The pair who read EACH OTHER best: both directions guessed, highest combined share of right guesses
        pairs = s["pairs"]
        duo, duo_score = None, 0
        for a in range(n):
            for b in range(a + 1, n):
                ab, ba = pairs.get(f"{a}>{b}"), pairs.get(f"{b}>{a}")
                if not ab or not ba:
                    continue
                right, of = ab[0] + ba[0], ab[1] + ba[1]
                score = right / of
                if right >= 2 and score > duo_score:
                    duo, duo_score = (a, b, right, of), score
        if duo:
            a, b, right, of = duo
            out.append({"id": "duo", "title": "On the same wavelength", "seats": [a, b],
                        "why": f"read each other right {right} of {of} times"})
        return out

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """A bot answers like a so-so friend: it has a soft spot for some players and leans on what it's seen.

        Each bot gets a fixed "taste" (stored server-side), and all bots share one "vibe" too, like a real
        group's shared idea of the obvious answer. So bots often agree in a Crowd round (a room that never
        agrees gives nobody points) without being perfectly predictable.
        """
        if s["phase"] != "answer":
            return None
        card = s["pub"]["card"]
        n = len(s["seats"])
        likes = s.setdefault("bot_likes", {}).setdefault(str(seat), shuffled(range(n)))
        if card["kind"] == "crowd":
            # half the time the shared "obvious" answer for this round, else its own taste or anything
            vibe = s.setdefault("bot_vibe", random.randrange(1 << 30))
            roll = random.random()
            option = ((vibe + s["round"]) % HOT_OPTIONS if roll < .5 else likes[0] % HOT_OPTIONS if roll < .8
                      else random.randrange(HOT_OPTIONS))
            return "pick", {"option": option}
        if card["kind"] == "hot":
            # as the hot seat: a steady taste (the option at its favourite index); as a guesser: a guess
            if card["hot"] == seat:
                return "pick", {"option": likes[0] % HOT_OPTIONS}
            return "pick", {"option": random.randrange(HOT_OPTIONS)}
        side = random.randrange(2)
        lo, hi = (1, n) if side == 0 else (0, n - 1)
        # a bot leans its guess towards its own side, like people do ("surely most people agree with me")
        lean = .6 if side == 0 else .4
        guess = min(hi, max(lo, round(n * random.uniform(lean - .25, lean + .25))))
        return "split", {"side": side, "count": guess}
