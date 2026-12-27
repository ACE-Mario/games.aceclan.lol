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
                Spot on scores 3, one out scores 1.

The last round counts double. Most points wins. The end screen recaps what the room said each round.

Questions live in prompts.txt next to the page, one [section] per round kind. Edit it while the server runs: the
next game reads the new file. Settings (rounds, clock, rules text) are in game.json.
"""
import random

from .kit import KitGame, move, shuffled

# The round kinds in the order they take turns. Round 1 is a Crowd, 2 a Split, 3 a Hot Seat, then round again.
KINDS = ("crowd", "split", "hot")
REVEAL_SECONDS = 10          # how long a reveal stays up before the next question
HOT_OPTIONS = 4              # Crowd and Hot Seat questions always have four answers to pick from

# Points (before the last round's double)
CROWD_MATCH = 2              # you picked the room's most common answer
HOT_RIGHT = 2                # you guessed the hot seat's answer
HOT_READ = 1                 # the hot seat, per player who guessed them right
SPLIT_EXACT = 3              # your count of first-side pickers was spot on
SPLIT_NEAR = 1               # ... or one out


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
        rounds = int(self.option(s, "rounds"))
        kinds = [KINDS[i % len(KINDS)] for i in range(rounds)]
        bank = self.bank()
        decks = {}
        for kind in KINDS:
            need = kinds.count(kind)
            if len(bank[kind]) < need:
                return f"prompts.txt only has {len(bank[kind])} [{kind}] questions. Add more, or pick fewer rounds."
            decks[kind] = shuffled(bank[kind])[:need]   # kept out of s["pub"], so nobody can read ahead
        s["decks"] = decks
        s["kinds"] = kinds
        # Hot seats go round the table from a random start, so everyone gets a turn before anyone has two.
        n = len(s["seats"])
        first = random.randrange(n)
        s["hot_order"] = [(first + i) % n for i in range(n)]
        s["hot_count"] = 0
        s["pub"].update(rounds=rounds, recap=[], reveal=None)   # recap: one line per round for the end screen
        self.ask(room, s)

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
        """The Split: data {"side": 0|1, "count": how many of the room pick side 0 (you included)}."""
        if s["pub"]["card"]["kind"] != "split":
            return "This round isn't a Split."
        side = self.num(data, "side", 0, 1)
        count = self.num(data, "count", 0, len(s["seats"]))
        if side is None:
            return "Pick a side first."
        if count is None:
            return "Guess how many pick the first side."
        if side == 0 and count == 0:
            return "You picked the first side yourself, so it's at least 1."
        if side == 1 and count == len(s["seats"]):
            return "You picked the second side yourself, so not everyone picks the first."
        return self.answer(s, seat, {"side": side, "count": count})

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_answer(self, room, s):
        """Everyone answered, the clock ran out, or the leader pressed Skip: score the round and show the reveal."""
        card = s["pub"]["card"]
        got = self.answers(s)                         # {seat: answer}
        mult = 2 if card["double"] else 1
        gains = {i: 0 for i in range(len(s["seats"]))}
        reveal = {"kind": card["kind"]}

        if card["kind"] == "crowd":
            counts = [0] * HOT_OPTIONS
            for option in got.values():
                counts[option] += 1
            best = max(counts)
            tops = [i for i, c in enumerate(counts) if c == best] if best >= 2 or len(got) == 1 else []
            for i, option in got.items():
                if option in tops:
                    gains[i] += CROWD_MATCH * mult
            reveal.update(counts=counts, tops=tops,
                          picks=[{"seat": i, "option": got[i]} for i in sorted(got)])
            if tops:
                said = " / ".join(card["options"][i] for i in tops)
                s["pub"]["recap"].append({"kind": "crowd", "text": card["text"], "said": said})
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
                off = abs(a["count"] - first)
                gains[i] += (SPLIT_EXACT if off == 0 else SPLIT_NEAR if off == 1 else 0) * mult
            s["pub"]["recap"].append({"kind": "split", "text": card["text"],
                                      "said": f"{card['options'][0]} {first}, {card['options'][1]} {len(got) - first}"})
            self.say(s, f"The room split {first} to {len(got) - first}.")

        for i, g in gains.items():
            if g:
                self.points(s, i, g)
        reveal["gains"] = [gains[i] for i in range(len(s["seats"]))]
        s["pub"]["reveal"] = reveal
        self.phase(s, "reveal", seconds=REVEAL_SECONDS)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.ask(room, s)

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
        guess = min(hi, max(lo, round(n * random.uniform(.25, .75))))
        return "split", {"side": side, "count": guess}
