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

A "split room" is a round where nobody got more than one vote (3+ voters, every vote on someone different). There
is no top pick then, so every bet is handed back (0 points) and nobody gets the title. Without this rule, a 1-1-1
split in a 3-player game made EVERY bet a winner, the easiest +300 of the night.

Extras the leader can turn on in the lobby:
    Your own prompts   before the first prompt, everyone writes 1 or 2 prompts of their own ("write" phase). They
                       are shuffled into the deck in place of pack prompts and shown as "written by someone in this
                       room" (never who wrote it).
    Swap prompt        during a vote the leader can throw away a prompt that falls flat (or might sting) and draw
                       a new one, up to SWAPS_PER_GAME times a game. Everyone's picks start again.

The room remembers which prompts it has already played (Room.yearbook_seen), so "Play again" in the same room
deals prompts nobody has seen tonight until the pack runs out.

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
SWAPS_PER_GAME = 3       # how many times a game the leader may swap a prompt for a fresh one
WRITE_SECONDS = 90       # the "write your own prompts" phase
PROMPT_MIN, PROMPT_MAX = 4, 90     # length limits (characters) for a written prompt
FAN_MIN = 2              # "biggest fan" on a yearbook page needs at least this many votes from one person


class Yearbook(KitGame):
    id = "yearbook"          # the folder name; never change it once people have played (rejoin links use it)
    spectate = True          # watchers can follow along (they see votes only at the reveal, like everyone)
    REVEAL_SECONDS = 12      # how long the votes and bets stay up before the next prompt (plus the drum roll)
    VOTE_BEAT = .45          # the page shows the votes one by one, this many seconds apart (see reveal_seconds)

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

    @staticmethod
    def seen(room):
        """The prompts this room has already played tonight (kept on the Room, so it lasts across games)."""
        if not hasattr(room, "yearbook_seen"):
            room.yearbook_seen = set()
        return room.yearbook_seen

    def fresh_order(self, room, bank, rounds):
        """The bank shuffled, prompts this room hasn't played yet first. When fewer than a game's worth are
        left unseen, the room's memory is wiped so the next games get the full pack again."""
        seen = self.seen(room)
        unseen = [p for p in bank if p not in seen]
        if len(unseen) < rounds:
            seen.clear()
            unseen = list(bank)
        return shuffled(unseen) + shuffled([p for p in bank if p not in unseen])

    # ---- Start of a game -------------------------------------------------------------------------------------
    def setup(self, room, s):
        bank = self.deck_for(self.option(s, "pack"))
        rounds = int(self.option(s, "rounds"))
        if len(bank) < rounds:
            return f"There are only {len(bank)} prompts in that pack. Pick another pack or fewer rounds."
        order = self.fresh_order(room, bank, rounds)
        s["deck"] = order[:rounds]               # kept out of s["pub"], so nobody can read ahead
        s["spare"] = order[rounds:]              # what the leader's Swap draws from
        s["own_prompts"] = []                    # prompts written by the players (never who wrote which)
        n = len(s["seats"])
        s["pub"].update(rounds=rounds, prompt=None, reveal=None, book=[], awards=[], fans=[],
                        swaps_left=SWAPS_PER_GAME, own=False, write_each=int(self.option(s, "own") or 0))
        # Running totals for the end-of-night awards (server only until the end).
        s["tally"] = {
            "votes_got": [0] * n,     # votes each player received over the night
            "right": [0] * n,         # bets that came in
            "lone": [0] * n,          # votes cast for someone nobody else voted for
            "with_room": [0] * n,     # votes cast for the round's top pick
            "self": [0] * n,          # votes for yourself
            "chips": [0] * n,         # chips staked in total
            "won": [0] * n,           # chips' worth of points won from bets (for the High Roller award)
            "pair": [[0] * n for _ in range(n)],   # pair[voter][picked]: for "biggest fan" on the yearbook pages
        }
        if s["pub"]["write_each"]:
            # Everyone writes their own prompts first; end_write mixes them into the deck.
            self.phase(s, "write", seconds=WRITE_SECONDS, everyone=True)
            return None
        self.ask(room, s)

    def last_call(self, s):
        """True in the final round, when every stake counts double."""
        return s["round"] >= s["pub"]["rounds"]

    def ask(self, room, s):
        """Show the next prompt and open the vote: everyone picks at once (the "vote" phase)."""
        prompt = s["deck"][s["round"] - 1]
        self.seen(room).add(prompt)
        s["pub"].update(prompt=prompt, reveal=None, last_call=self.last_call(s),
                        own=prompt in s["own_prompts"])
        # Each round the bots get a fresh, secret "feel" for who fits this prompt, so they agree with each other
        # a bit (like real people would) without being copies. Never sent to any page.
        s["lean"] = [random.random() ** 2 for _ in s["seats"]]
        self.phase(s, "vote", seconds=int(self.option(s, "clock")), everyone=True)

    # ---- Moves -------------------------------------------------------------------------------------------------
    @staticmethod
    def tidy_prompt(text):
        """A written prompt as the deck keeps it: no "Who's most likely to" at the front (the card already says
        it), no question mark, first letter small. None if it's too short once tidied."""
        if not isinstance(text, str):
            return None
        t = " ".join(text.split())
        low = t.lower()
        for lead in ("who's most likely to", "whos most likely to", "who is most likely to", "who’s most likely to",
                     "most likely to"):
            if low.startswith(lead):
                t = t[len(lead):].strip(" .,:;-")
                break
        t = t.rstrip(" ?!.")[:PROMPT_MAX].strip()
        if len(t) < PROMPT_MIN:
            return None
        return t[0].lower() + t[1:] if t[:2] != t[:2].upper() else t     # keep "TV ..." as written

    @move("write", phase="write")
    def write(self, room, s, seat, data):
        """The page sends {prompts: ["...", "..."]}: up to write_each prompts. An empty list means "I've got
        nothing", which still counts as done (bots send that). Sending again replaces what you sent."""
        raw = data.get("prompts")
        if not isinstance(raw, list):
            return "Write a prompt first."
        typed = [x for x in raw[:s["pub"]["write_each"]] if isinstance(x, str) and x.strip()]   # blank boxes skipped
        tidy = [self.tidy_prompt(x) for x in typed]
        if None in tidy:
            return f"A prompt needs at least {PROMPT_MIN} letters (after \"Who's most likely to\")."
        return self.answer(s, seat, tidy)

    @move("swap", phase="vote")
    def swap(self, room, s, seat, data):
        """The leader throws this prompt away and draws a new one. Everyone's picks start again (a vote for
        the old prompt means nothing for the new one), and so does the clock."""
        if not room.is_host(s["seats"][seat]):
            return "Only the leader can swap the prompt."
        if s["pub"]["swaps_left"] <= 0:
            return "No swaps left this game."
        if not s["spare"]:
            return "There are no more prompts in this pack to swap in."
        old = s["deck"][s["round"] - 1]
        s["deck"][s["round"] - 1] = s["spare"].pop(0)
        if old in s["own_prompts"]:
            s["own_prompts"].remove(old)
        s["pub"]["swaps_left"] -= 1
        self.say(s, f"{self.who(room, s, seat)} swapped the prompt.")
        self.ask(room, s)
        return None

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
    def end_write(self, room, s):
        """Everyone has written (or the clock ran out): mix the players' prompts into the deck. They replace pack
        prompts at random places, never the same prompt twice, and at most every round. The pack prompts they
        push out go to the front of the swap pile."""
        rounds = s["pub"]["rounds"]
        written, keys = [], set()
        for seat, got in sorted(self.answers(s).items()):
            for p in got or []:
                k = p.lower()
                if k not in keys and len(written) < rounds:
                    keys.add(k)
                    written.append(p)
        if written:
            spots = sorted(random.sample(range(rounds), len(written)))
            for spot, p in zip(spots, shuffled(written)):
                s["spare"].insert(0, s["deck"][spot])
                s["deck"][spot] = p
            s["own_prompts"] = written
            self.say(s, f"{len(written)} prompt{'s' if len(written) != 1 else ''} from the room are in the deck.", "good")
        s["pub"]["written"] = len(written)
        self.ask(room, s)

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
        # A split room: 3+ votes and nobody got more than one. There's no real top pick, so bets are handed back.
        split = best == 1 and len(got) > 2
        top = [] if split else [i for i in range(n) if best and votes[i] == best]

        double = 2 if self.last_call(s) else 1
        right = [seat for seat, a in got.items() if a["bet"] in top]
        bets = []
        for seat in sorted(got):
            a = got[seat]
            hit = a["bet"] in top
            gain = 0 if split else (WIN_PER_CHIP if hit else -LOSE_PER_CHIP) * a["stake"] * double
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
            t["pair"][seat][a["vote"]] += 1
        for i in range(n):
            t["votes_got"][i] += votes[i]

        prompt = s["pub"]["prompt"]
        # The log line naming who the room picked waits for end_reveal: the log pops up as a toast, which would give
        # the answer away before the page's one-by-one vote reveal gets there.
        s["pub"]["reveal"] = {
            "votes": votes, "voters": voters, "top": top, "bets": bets, "double": double, "split": split,
            "missing": [i for i in range(n) if i not in got],     # didn't pick in time
            "beat": self.VOTE_BEAT,                                # the page's one-by-one vote reveal pace
        }
        s["pub"]["book"].append({"prompt": prompt, "top": top, "votes": votes, "own": bool(s["pub"].get("own"))})
        self.phase(s, "reveal", seconds=self.reveal_seconds(len(got)))

    def log_result(self, room, s):
        """The round's line in the game log (who the room picked), once the reveal is over."""
        r, prompt = s["pub"]["reveal"], s["pub"]["prompt"]
        if r["split"]:
            self.say(s, f"Split room on \"{prompt}\": everyone picked someone different. Bets handed back.")
        elif not r["top"]:
            self.say(s, f"Nobody voted on \"{prompt}\".")
        else:
            best = r["votes"][r["top"][0]]
            names = " and ".join(self.who(room, s, i) for i in r["top"])
            self.say(s, f"Most likely to {prompt}: {names} ({best} vote{'s' if best != 1 else ''}).", "good")

    def reveal_seconds(self, cast):
        """The reveal's clock: the page drops the votes in one at a time (VOTE_BEAT apart), so a bigger room
        gets a little longer to read the result once they're all in."""
        return self.REVEAL_SECONDS + round(cast * self.VOTE_BEAT)

    def end_reveal(self, room, s):
        self.log_result(room, s)
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["awards"] = self.awards(room, s)
            s["pub"]["fans"] = self.fans(s)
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

    def fans(self, s):
        """Each player's biggest fan: the other player who voted for them most often (at least FAN_MIN times).
        [{seat, fans: [seats], n}] for the pages; a tie lists everyone tied; nobody qualifying = left out."""
        pair = s["tally"]["pair"]
        n = len(pair)
        out = []
        for me in range(n):
            counts = [pair[v][me] if v != me else 0 for v in range(n)]
            best = max(counts) if counts else 0
            if best >= FAN_MIN:
                out.append({"seat": me, "fans": [v for v in range(n) if counts[v] == best], "n": best})
        return out

    # ---- Bots --------------------------------------------------------------------------------------------------
    def bot(self, room, s, seat):
        """A bot votes from this round's secret "feel" (so bots tend to agree, like a real room), bets on whoever
        feels most obvious most of the time, and stakes more when it's sure."""
        if s["phase"] == "write":
            return "write", {"prompts": []}          # bots don't write prompts: the room's are the fun ones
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
