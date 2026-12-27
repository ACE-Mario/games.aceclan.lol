"""Yearbook: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

A phone-in-hand "who in this room is most likely to..." game with bets on how the room votes.

Each round shows one prompt ("Who's most likely to... become famous for something silly?"). At the same time,
everyone makes three picks in secret:

    vote   who YOU think fits the prompt best (any player, yourself included)
    bet    who you think THE ROOM will pick most (the player with the most votes)
    stake  how sure you are: 1, 2 or 3 chips

The reveal shows every vote (who voted for whom) and then settles the bets:

    bet on a player who topped the vote (ties count)     +100 per chip
    bet on anyone else                                    -50 per chip
    the only player who called it                         +50 extra ("called it alone")

The last round is "Last call": every stake counts double. Getting voted for scores nothing, so nobody is
punished for being picked; the points are all in reading the room. Most points at the end wins.

The end screen is the yearbook: a page per player with every superlative the room gave them, plus a few awards
worked out from the night's votes (Mind Reader, Lone Wolf, ...). The awards are made here, on the server, and sent
in s["pub"]["awards"], so every page shows the same ones.

Prompts are in prompts.txt next to the page, grouped into packs by "[pack]" lines. Edit it while the server runs:
the next game reads the new file.
"""
import random

from .kit import KitGame, move, shuffled

WIN_PER_CHIP = 100       # a right bet, per chip staked
LOSE_PER_CHIP = 50       # a wrong bet, per chip staked
ALONE_BONUS = 50         # the only player whose bet was right
STAKES = (1, 2, 3)


class Yearbook(KitGame):
    id = "yearbook"          # the folder name; never change it once people have played (rejoin links use it)
    spectate = True          # watchers can follow along (they see votes only at the reveal, like everyone)
    REVEAL_SECONDS = 12      # how long the votes and bets stay up before the next prompt

    # ---- Prompts ----------------------------------------------------------------------------------------------
    def prompts(self):
        """prompts.txt as {pack: [prompt, ...]}. A "[pack]" line starts a pack; prompts before any pack line go
        in "everyday"."""
        packs, pack = {}, "everyday"
        for line in self.lines("prompts.txt"):
            if line.startswith("[") and line.endswith("]"):
                pack = line[1:-1].strip().lower()
                continue
            packs.setdefault(pack, []).append(line.strip())
        return packs

    def deck_for(self, choice):
        """The prompts the leader's "Prompts" option allows ("mix" = every pack)."""
        packs = self.prompts()
        if choice in packs:
            return list(packs[choice])
        return [p for pack in packs.values() for p in pack]

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.deck_for(self.option(s, "pack"))
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} prompts in that pack. Pick another pack or fewer rounds."
        s["deck"] = shuffled(bank)[:rounds]      # kept out of s["pub"], so nobody can read ahead
        n = len(s["seats"])
        s["pub"].update(rounds=rounds, prompt=None, reveal=None, book=[], awards=[])
        # Running totals for the end-of-night awards (server only until the end).
        s["tally"] = {
            "votes_got": [0] * n,     # votes each player received over the night
            "right": [0] * n,         # bets that came in
            "lone": [0] * n,          # votes cast for someone nobody else voted for
            "with_room": [0] * n,     # votes cast for the round's top pick
            "self": [0] * n,          # votes for yourself
            "chips": [0] * n,         # chips staked in total
            "won": [0] * n,           # chips' worth of points won from bets (for the High Roller award)
        }
        self.ask(room, s)

    def last_call(self, s):
        """True in the final round, when every stake counts double."""
        return s["round"] >= s["pub"]["rounds"]

    def ask(self, room, s):
        """Show the next prompt and open the vote: everyone picks at once (the "vote" phase)."""
        s["pub"].update(prompt=s["deck"][s["round"] - 1], reveal=None, last_call=self.last_call(s))
        # Each round the bots get a fresh, secret "feel" for who fits this prompt, so they agree with each other
        # a bit (like real people would) without being copies. Never sent to any page.
        s["lean"] = [random.random() ** 2 for _ in s["seats"]]
        self.phase(s, "vote", seconds=int(self.option(s, "clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @move("pick", phase="vote")
    def pick(self, room, s, seat, data):
        """The page sends all three picks at once: {vote: seat, bet: seat, stake: 1-3}. Changing your mind is
        fine until the vote closes (the last one sent counts)."""
        seats = list(range(len(s["seats"])))
        vote = self.pick_of(data, "vote", seats)
        bet = self.pick_of(data, "bet", seats)
        stake = self.pick_of(data, "stake", list(STAKES))
        if vote is None or bet is None:
            return "Pick who fits, and who you think the room will pick."
        if stake is None:
            return "Pick how many chips to bet (1, 2 or 3)."
        return self.answer(s, seat, {"vote": vote, "bet": bet, "stake": stake})

    # ---- Phase ends --------------------------------------------------------------------------------------------
    def end_vote(self, room, s):
        """Everyone has picked, the clock ran out, or the leader pressed Skip: count the votes, settle the bets."""
        n = len(s["seats"])
        got = self.answers(s)                      # {seat: {vote, bet, stake}}
        t = s["tally"]
        votes = [0] * n
        voters = [[] for _ in range(n)]            # who voted for each player (shown at the reveal)
        for seat, a in got.items():
            votes[a["vote"]] += 1
            voters[a["vote"]].append(seat)
        best = max(votes) if got else 0
        top = [i for i in range(n) if best and votes[i] == best]

        double = 2 if self.last_call(s) else 1
        right = [seat for seat, a in got.items() if a["bet"] in top]
        bets = []
        for seat in sorted(got):
            a = got[seat]
            hit = a["bet"] in top
            gain = (WIN_PER_CHIP if hit else -LOSE_PER_CHIP) * a["stake"] * double
            alone = hit and len(right) == 1 and len(got) > 2   # "called it alone" needs a few people to mean much
            if alone:
                gain += ALONE_BONUS
            self.points(s, seat, gain)
            bets.append({"seat": seat, "bet": a["bet"], "stake": a["stake"], "hit": hit, "alone": alone,
                         "gain": gain})
            # Awards bookkeeping.
            t["chips"][seat] += a["stake"]
            if hit:
                t["right"][seat] += 1
                t["won"][seat] += gain
            if votes[a["vote"]] == 1 and len(got) > 2:
                t["lone"][seat] += 1
            if a["vote"] in top:
                t["with_room"][seat] += 1
            if a["vote"] == seat:
                t["self"][seat] += 1
        for i in range(n):
            t["votes_got"][i] += votes[i]

        prompt = s["pub"]["prompt"]
        s["pub"]["reveal"] = {
            "votes": votes, "voters": voters, "top": top, "bets": bets, "double": double,
            "missing": [i for i in range(n) if i not in got],     # didn't pick in time
        }
        s["pub"]["book"].append({"prompt": prompt, "top": top, "votes": votes})
        if not top:
            self.say(s, f"Nobody voted on \"{prompt}\".")
        else:
            names = " and ".join(self.who(room, s, i) for i in top)
            self.say(s, f"Most likely to {prompt}: {names} ({best} vote{'s' if best != 1 else ''}).", "good")
        self.phase(s, "reveal", seconds=self.REVEAL_SECONDS)

    def end_reveal(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["awards"] = self.awards(room, s)
            s["pub"]["prompt"] = None
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.ask(room, s)

    # ---- End of the night ------------------------------------------------------------------------------------
    def awards(self, room, s):
        """The yearbook's awards: [{title, why, seats}]. An award only goes out if someone actually earned it
        (a count above zero), and a tie gives it to everyone tied."""
        t = s["tally"]
        rounds = s["pub"]["rounds"]
        table = [
            ("Mind Reader", "right", lambda v: f"called the room {v} of {rounds} times"),
            ("Main Character", "votes_got", lambda v: f"{v} vote{'s' if v != 1 else ''} over the night"),
            ("In Sync", "with_room", lambda v: f"voted with the room {v} times"),
            ("Lone Wolf", "lone", lambda v: f"the only vote for someone {v} time{'s' if v != 1 else ''}"),
            ("Honest Mirror", "self", lambda v: f"voted for themselves {v} time{'s' if v != 1 else ''}"),
            ("High Roller", "chips", lambda v: f"staked {v} chips"),
        ]
        out = []
        for title, key, why in table:
            col = t[key]
            best = max(col) if col else 0
            if best <= 0:
                continue
            seats = [i for i, v in enumerate(col) if v == best]
            if len(seats) == len(col) and len(col) > 1:
                continue                     # everyone tied: the award says nothing, so leave it out
            out.append({"title": title, "why": why(best), "seats": seats})
        return out

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """A bot votes from this round's secret "feel" (so bots tend to agree, like a real room), bets on whoever
        feels most obvious most of the time, and stakes more when it's sure."""
        if s["phase"] != "vote":
            return None
        lean = s["lean"]
        n = len(lean)
        weights = [lean[i] + .05 for i in range(n)]
        vote = random.choices(range(n), weights=weights)[0]
        favourite = max(range(n), key=lambda i: lean[i])
        bet = favourite if random.random() < .65 else random.randrange(n)
        gap = sorted(lean)[-1] - (sorted(lean)[-2] if n > 1 else 0)
        stake = 3 if gap > .35 else 2 if gap > .15 else 1
        return "pick", {"vote": vote, "bet": bet, "stake": stake}
