"""Back of the Napkin: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

An invention pitch party game. Each round:

  write    everyone writes two everyday problems that need fixing                          (everyone at once)
  pick     everyone is dealt three problems and keeps one: two written by OTHER players (never your own, from two
           different people) and one backup from problems.txt, in case neither grabs you  (everyone at once)
  draw     everyone sketches an invention that fixes it on a "napkin" (a drawing pad), names it, writes a
           slogan and up to three selling points                                            (everyone at once)
  pitch    one inventor at a time: their napkin goes up on the big screen and they sell it OUT LOUD (voice
           call or same room). Investors can send short questions and tap reactions while they talk  (a turn)
  invest   straight after each pitch, every other player makes a SEALED offer from the round's $1M budget.
           Nobody sees anyone's offers until the deals                                        (everyone at once)
  deals    after the last pitch: every invention's money is revealed. Inventors score what they raised. The
           top raiser "goes to market" and everyone who backed it gets half their stake back as a bonus

Richest player after the last round wins. Money is counted in thousands ($1M budget = 1000), so the scores are
whole numbers like every other kit game.

Pen strokes don't go through moves (they're checked by server/games/drawing.py, shared with Sketch and Relay): a move sends a fresh view to every player, which is far too much for a
drawing. Like ACE Relay, the pad sends small "live" messages (relay() below) that are only kept as the drawer's
draft; nobody sees a napkin until its pitch. After a reload the page asks for its draft back with the "mine"
move, which answers with data and changes nothing.

Files: problems.txt (the backup problems, one per line; they also stand in for anyone who didn't write theirs) and bots.txt (words bots use for names, slogans, selling
points and investor questions) sit next to the page and can be edited while the server runs.
"""
import random
import re
import time

from . import drawing
from .kit import KitGame, move, shuffled

BUDGET = 1000                 # each investor's money per round, in $1000s ($1M)
STEP = 50                     # offers are in steps of $50k
WRITE_SECONDS = 60            # time to write your two problems
WRITE_EACH = 2                # problems each player writes (and is dealt from other players) per round
PROBLEM_MAX = 90              # longest problem, in characters
PICK_SECONDS = 30             # time to choose a problem
INVEST_SECONDS = 25           # time to make an offer after each pitch
DEALS_SECONDS = 14            # how long the deals stay up before the next round
BOT_PITCH = 14                # a bot "pitches" for this long (its selling points are on screen), then hands over
MAX_ASKS = 12                 # questions shown per pitch
ASKS_EACH = 3                 # ... and per investor
REACTIONS = ("want", "ooh", "hmm", "yikes")   # "Take my money", "Ooh", "Hmm...", "Lawsuit waiting to happen"


class BackOfTheNapkin(KitGame):
    id = "napkin"             # the folder name; never change it once people have played (rejoin links use it)
    spectate = True           # watchers see the pitches (and can react), never the sealed offers

    # ==========================================================================================================
    # Files
    # ==========================================================================================================
    def problems(self):
        return self.lines("problems.txt")

    def bot_words(self):
        """bots.txt as {section: [lines]}. Sections are written [name] on a line of their own."""
        out, cur = {}, None
        for line in self.lines("bots.txt"):
            m = re.fullmatch(r"\[(\w+)\]", line)
            if m:
                cur = out.setdefault(m.group(1), [])
            elif cur is not None:
                cur.append(line)
        return out

    # ==========================================================================================================
    # Start of the game, start of a round
    # ==========================================================================================================
    def setup(self, room, s):
        n = len(s["seats"])
        rounds = int(self.option(s, "rounds"))
        if len(self.problems()) < n * 3:
            return f"problems.txt needs at least {n * 3} problems for {n} players."
        s["pub"].update(rounds=rounds, budget=BUDGET, gallery=[], stage=None, deals=None)
        s["used"] = []                          # problems already dealt this game, so nobody gets one twice
        self.new_round(room, s)

    def new_round(self, room, s):
        """Wipe last round's napkins, wallets and offers, then everyone writes two problems."""
        n = len(s["seats"])
        s["ink"] = [[] for _ in range(n)]       # everyone's napkin strokes (drafts until the pitch)
        s["pitch"] = [None] * n                 # name / slogan / selling points, once handed in
        s["offers"] = [{} for _ in range(n)]    # offers[inventor][investor seat] = $k (sealed until the deals)
        for seat in range(n):
            s["hidden"][seat] = {"deal": [], "from": [], "problem": None, "by": None, "wallet": BUDGET, "offers": {}}
        s["pub"].update(stage=None, deals=None, pitched=[], order=[])
        self.say(s, f"Round {s['round']}: everyone writes {WRITE_EACH} problems that need fixing.")
        self.phase(s, "write", seconds=WRITE_SECONDS, everyone=True)

    # ==========================================================================================================
    # Write two problems
    # ==========================================================================================================
    @move("write", phase="write")
    def write(self, room, s, seat, data):
        """Hand in your problems: {"problems": [two lines]}. You can hand in again (to fix a typo) until time's up."""
        raw = data.get("problems") if isinstance(data.get("problems"), list) else []
        mine = []
        for v in raw[:WRITE_EACH]:
            t = self.text({"v": v}, "v", PROBLEM_MAX)
            if t and t.lower() not in (m.lower() for m in mine):
                mine.append(t)
        if len(mine) < WRITE_EACH:
            return f"Write {WRITE_EACH} different problems."
        return self.answer(s, seat, mine)

    def end_write(self, room, s):
        """Deal each player two problems written by two other players, plus one backup from problems.txt.

        Seats go round in a random circle: you get the first problem of the writer one along from you and the second
        problem of the writer two along. With 3+ players those are always two different people and never you, and
        every written problem is dealt exactly once. Anyone who didn't write theirs is covered by problems.txt."""
        seats = list(range(len(s["seats"])))
        written = self.answers(s)
        bank = [p for p in self.problems() if p not in s["used"]]
        if len(bank) < len(seats) * 3:          # a long game ran the file dry: start again from the whole list
            s["used"], bank = [], self.problems()
        bank = shuffled(bank)

        def backup():
            p = bank.pop()
            s["used"].append(p)
            return p

        circle = shuffled(seats)
        for pos, seat in enumerate(circle):
            me = s["hidden"][seat]
            deal, by = [], []
            for k in range(WRITE_EACH):
                writer = circle[(pos + 1 + k) % len(circle)]
                theirs = written.get(writer)
                text = theirs[k] if isinstance(theirs, list) and k < len(theirs) else None
                if text and writer != seat and text not in deal:
                    deal.append(text)
                    by.append(writer)
                else:                           # they didn't write in time: a problem from the file instead
                    deal.append(backup())
                    by.append(None)
            deal.append(backup())               # the backup option, always from the file
            by.append(None)
            me["deal"], me["from"] = deal, by
        self.say(s, "The problems are in. Everyone picks one to fix.")
        self.phase(s, "pick", seconds=PICK_SECONDS, everyone=True)

    # ==========================================================================================================
    # Pick a problem
    # ==========================================================================================================
    @move("pick", phase="pick")
    def pick(self, room, s, seat, data):
        i = self.num(data, "value", 0, 2)
        if i is None or i >= len(s["hidden"][seat]["deal"]):
            return "Pick one of your three problems."
        me = s["hidden"][seat]
        me["problem"], me["by"] = me["deal"][i], me["from"][i]
        return self.answer(s, seat, i)

    def end_pick(self, room, s):
        for seat in range(len(s["seats"])):     # anyone who didn't choose gets the first one
            me = s["hidden"][seat]
            if not me["problem"] and me["deal"]:
                me["problem"], me["by"] = me["deal"][0], me["from"][0]
        self.phase(s, "draw", seconds=int(self.option(s, "draw")), everyone=True)

    # ==========================================================================================================
    # Sketch: strokes arrive as live messages (relay), the name/slogan/selling points as the "submit" move
    # ==========================================================================================================
    def relay(self, room, pid, data):
        """A piece of a player's napkin. Kept as their draft; nothing is passed on to anyone (returns None)."""
        s = room.state
        if not self.in_game(s) or s.get("phase") != "draw":
            return None
        seat = self.seat_of(s, pid)
        if seat is None:
            return None
        drawing.apply(s["ink"][seat], data)   # checked and kept by the shared stroke rules (drawing.py)
        return None

    @move("mine", phase="draw")
    def mine(self, room, s, seat, data):
        """My napkin so far, after a reload. Returning a dict answers the page without a room update."""
        return {"ink": s["ink"][seat], "pitch": s["pitch"][seat]}

    @move("submit", phase="draw")
    def submit(self, room, s, seat, data):
        """Hand in the name, slogan and selling points. You can hand in again (and keep drawing) until time's up."""
        name = self.text(data, "name", 40)
        if not name:
            return "Give your invention a name."
        points = data.get("points") if isinstance(data.get("points"), list) else []
        s["pitch"][seat] = {
            "name": name,
            "slogan": self.text(data, "slogan", 90) or "",
            "points": [p for p in (self.text({"v": v}, "v", 80) for v in points[:3]) if p],
        }
        return self.answer(s, seat, True)

    def end_draw(self, room, s):
        """Time's up (or everyone handed in): every napkin is final. Pitches go in a random order."""
        for seat in range(len(s["seats"])):
            if not s["pitch"][seat]:            # never pressed Hand in: the drawing still counts
                s["pitch"][seat] = {"name": "Untitled invention", "slogan": "", "points": []}
        order = [i for i in shuffled(self.in_seats(s)) if self.present(room, s["seats"][i]) or s["ink"][i]]
        s["pub"]["order"] = order or self.in_seats(s)
        self.next_pitch(room, s)

    # ==========================================================================================================
    # Pitches
    # ==========================================================================================================
    def invention(self, s, seat):
        """One invention as everyone may see it (once it's being pitched)."""
        p = s["pitch"][seat] or {}
        return {"seat": seat, "round": s["round"], "problem": s["hidden"][seat]["problem"],
                "by": s["hidden"][seat].get("by"), "name": p.get("name", ""),
                "slogan": p.get("slogan", ""), "points": p.get("points", []), "strokes": s["ink"][seat]}

    def next_pitch(self, room, s):
        done = s["pub"]["pitched"]
        left = [i for i in s["pub"]["order"] if i not in done]
        if not left:
            self.deals(room, s)
            return
        seat = left[0]
        s["pub"]["stage"] = self.invention(s, seat)
        s["pub"].update(asks=[], reacts={k: 0 for k in REACTIONS})
        s["chat_due"] = time.time() + random.uniform(3, 6)
        self.say(s, f"{self.who(room, s, seat)} pitches {s['pub']['stage']['name']}.")
        self.start_turn(room, s, seat, phase="pitch", seconds=int(self.option(s, "pitch")))

    @move("done", turn=True, phase="pitch")
    def done(self, room, s, seat, data):
        """The inventor finished talking early."""
        self.end_phase(room, s)

    @move("ask", phase="pitch", watchers=True)
    def ask(self, room, s, seat, data):
        """An investor's question, shown on the big screen for the inventor to answer out loud."""
        if seat is not None and seat == s["turn"]:
            return "You're the one pitching!"
        q = self.text(data, "value", 80)
        if not q:
            return "Type a question."
        asks = s["pub"]["asks"]
        if len(asks) >= MAX_ASKS:
            return "That's plenty of questions for one pitch."
        if seat is not None and sum(1 for a in asks if a["seat"] == seat) >= ASKS_EACH:
            return f"You've asked {ASKS_EACH} already. Let them answer!"
        asks.append({"seat": seat, "text": q})
        return None

    @move("react", phase=("pitch", "invest"), watchers=True)
    def react(self, room, s, seat, data):
        kind = self.pick_of(data, "value", REACTIONS)
        if not kind or (seat is not None and seat == s["pub"]["stage"]["seat"]):
            return "Pick a reaction."
        s["pub"]["reacts"][kind] += 1
        return None

    def end_pitch(self, room, s):
        """Pitch over: the investors make their sealed offers. The inventor counts as answered straight away."""
        self.phase(s, "invest", seconds=INVEST_SECONDS, everyone=True)
        s["answers"][str(s["pub"]["stage"]["seat"])] = "pitching"

    # ==========================================================================================================
    # Sealed offers
    # ==========================================================================================================
    @move("offer", phase="invest")
    def offer(self, room, s, seat, data):
        inventor = s["pub"]["stage"]["seat"]
        if seat == inventor:
            return "You can't invest in your own invention."
        amount = self.num(data, "value", 0, BUDGET)
        wallet = s["hidden"][seat]["wallet"]
        if amount is None or amount % STEP:
            return f"Offers go up in steps of ${STEP}k."
        if amount > wallet:
            return f"You only have {money(wallet)} left this round."
        return self.answer(s, seat, amount)    # changing your mind is fine until the clock runs out

    def end_invest(self, room, s):
        inventor = s["pub"]["stage"]["seat"]
        for seat, amount in self.answers(s).items():
            if seat == inventor or not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
                continue
            me = s["hidden"][seat]
            amount = min(amount, me["wallet"])
            me["wallet"] -= amount
            me["offers"][str(inventor)] = amount   # so the investor can see their own offers during the round
            s["offers"][inventor][seat] = amount
        s["pub"]["pitched"].append(inventor)
        self.next_pitch(room, s)

    # ==========================================================================================================
    # The deals: reveal every offer, score, next round
    # ==========================================================================================================
    def deals(self, room, s):
        raised = {i: sum(s["offers"][i].values()) for i in s["pub"]["order"]}
        best = max(raised.values(), default=0)
        market = [i for i, v in raised.items() if v == best and v > 0]
        rows = []
        for inv in sorted(raised, key=lambda i: -raised[i]):
            self.points(s, inv, raised[inv])
            backers = sorted(s["offers"][inv].items(), key=lambda kv: -kv[1])
            bonus = []
            if inv in market:
                for seat, amt in backers:
                    self.points(s, seat, amt // 2)
                    bonus.append(seat)
            row = self.invention(s, inv)
            row.pop("strokes")                  # the gallery keeps the drawings separately, see below
            row.update(raised=raised[inv], market=inv in market,
                       backers=[{"seat": seat, "amount": amt} for seat, amt in backers])
            rows.append(row)
        s["pub"]["deals"] = rows
        s["pub"]["stage"] = None
        # The gallery is only shown at the end; drawings go into it then (sending every napkin with every update
        # mid-game would be a lot of data for nothing).
        s.setdefault("napkins", []).extend({"round": s["round"], "seat": i, "strokes": s["ink"][i]} for i in raised)
        s["pub"]["gallery"].extend(rows)
        if market:
            names = " and ".join(f"{rows_by(rows, i)['name']}" for i in market)
            self.say(s, f"{names} goes to market with {money(best)}!", "good")
        else:
            self.say(s, "Nobody invested a cent this round. Tough room.", "bad")
        self.phase(s, "deals", seconds=DEALS_SECONDS + 2 * len(rows))

    def end_deals(self, room, s):
        if s["round"] >= s["pub"]["rounds"]:
            s["pub"]["napkins"] = s.get("napkins", [])   # now the end screen can show every drawing
            self.win(room, s, self.top(s))
            return
        s["round"] += 1
        self.new_round(room, s)

    # ==========================================================================================================
    # What each player is sent on top of the kit's view
    # ==========================================================================================================
    def extra_view(self, room, s, seat):
        if not s.get("started") or seat is None or seat >= len(s.get("pitch", [])):
            return {}
        return {"handedIn": s["pitch"][seat] is not None and s.get("phase") == "draw"}

    # ==========================================================================================================
    # Bots
    # ==========================================================================================================
    def bot(self, room, s, seat):
        phase = s["phase"]
        if phase == "write":
            return "write", {"problems": self.bot_problems(s)}
        if phase == "pick":
            return "pick", {"value": random.randrange(len(s["hidden"][seat]["deal"]))}
        if phase == "draw":
            s["ink"][seat] = bot_napkin()
            w = self.bot_words()
            name = (random.choice(w.get("first", ["The"])) + " " + random.choice(w.get("second", ["Thing"]))).replace(" -", "-")
            points = random.sample(w.get("selling", []), min(3, len(w.get("selling", []))))
            return "submit", {"name": name, "slogan": random.choice(w.get("tagline", [""])), "points": points}
        if phase == "pitch":
            return "done", {}
        if phase == "invest":
            return "offer", {"value": self.bot_offer(s, seat)}
        return None

    def bot_problems(self, s):
        """Two problems for a bot to "write": from bots.txt's [problem] list (so they don't eat the backups), or
        problems.txt if that list is empty. Avoids ones already handed in this round."""
        pool = self.bot_words().get("problem") or self.problems()
        taken = {p for v in self.answers(s).values() if isinstance(v, list) for p in v}
        fresh = [p for p in pool if p not in taken and p not in s["used"]] or pool
        return random.sample(fresh, min(WRITE_EACH, len(fresh)))

    def bot_offer(self, s, seat):
        """How much a bot puts in: a gut feeling about this one, nudged by the room's reactions, spread over the
        pitches still to come (money left at the end of a round is wasted, so it spends more as pitches run out)."""
        wallet = s["hidden"][seat]["wallet"]
        to_come = [i for i in s["pub"]["order"] if i not in s["pub"]["pitched"] and i != seat]
        if not to_come or wallet <= 0:
            return 0
        if len(to_come) == 1:                   # the last pitch it can back: all in, mostly
            share = random.uniform(.7, 1)
        else:
            r = s["pub"]["reacts"]
            buzz = (r["want"] * 2 + r["ooh"] - r["yikes"]) / max(1, len(s["seats"]))
            share = max(0, min(.9, random.uniform(.2, 1.6) / len(to_come) + .12 * buzz))
        return int(wallet * share) // STEP * STEP

    def bot_seat(self, room, s):
        """A bot inventor holds the floor for BOT_PITCH seconds (its selling points are on screen) before handing over."""
        if s.get("phase") == "pitch" and time.time() < s.get("phase_at", 0) + BOT_PITCH:
            return None
        return super().bot_seat(room, s)

    def tick(self, room, now):
        changed = super().tick(room, now)
        s = room.state
        if self.in_game(s) and s.get("phase") == "pitch" and now >= s.get("chat_due", now + 1):
            s["chat_due"] = now + random.uniform(3, 7)
            changed = self.bot_chatter(room, s) or changed
        return changed

    def bot_chatter(self, room, s):
        """Bots in the audience heckle a little: a reaction, or now and then a question from bots.txt."""
        inventor = s["turn"]
        crowd = [i for i in self.in_seats(s) if i != inventor and self.is_bot(room, s["seats"][i])]
        if not crowd:
            return False
        seat = random.choice(crowd)
        if random.random() < .3:
            qs = self.bot_words().get("question", [])
            if qs and self.ask(room, s, seat, {"value": random.choice(qs)}) is None:
                return True
        return self.react(room, s, seat, {"value": random.choice(("want", "ooh", "ooh", "hmm", "yikes"))}) is None


# ---- Small helpers ----------------------------------------------------------------------------------------------
def clamp(v, hi):
    return max(0, min(hi, int(v)))


def money(k):
    """1250 -> "$1.25M", 300 -> "$300k" (amounts are in thousands)."""
    if k >= 1000:
        return f"${k / 1000:.2f}".rstrip("0").rstrip(".") + "M"
    return f"${k}k"


def rows_by(rows, seat):
    return next(r for r in rows if r["seat"] == seat)


def bot_napkin():
    """A quick doodle for a bot's invention: a body, a few gadgets stuck on, arrows pointing at things. It looks
    like someone drew it in a hurry, which is the point."""
    ink = "#1d1d2b"
    pens = ["#e5484d", "#3e63dd", "#30a46c", "#f5a524", "#8e4ec6"]
    out = []
    cx, cy = random.randint(380, 620), random.randint(300, 440)
    bw, bh = random.randint(180, 300), random.randint(120, 220)
    body = random.choice(("rect", "ellipse"))
    out.append({"c": random.choice(pens), "w": 6, "sh": "f" + body, "p": [cx - bw, cy - bh, cx + bw, cy + bh]})
    out.append({"c": ink, "w": 8, "sh": body, "p": [cx - bw, cy - bh, cx + bw, cy + bh]})
    for _ in range(random.randint(2, 4)):          # knobs, wheels, a chimney ...
        x = random.randint(cx - bw, cx + bw)
        y = random.choice((cy - bh, cy + bh))
        r = random.randint(25, 60)
        out.append({"c": ink, "w": 6, "sh": random.choice(("ellipse", "rect", "fellipse")), "p": [x - r, y - r, x + r, y + r]})
    for _ in range(random.randint(1, 3)):          # wobbly pen squiggles (springs, steam, sparkle)
        x, y = random.randint(150, 850), random.randint(100, 650)
        pts = []
        for k in range(14):
            pts += [clamp(x + k * 12, 1000), clamp(y + (18 if k % 2 else -18) + random.randint(-6, 6), 750)]
        out.append({"c": random.choice(pens), "w": 5, "p": pts})
    for _ in range(random.randint(1, 3)):          # arrows pointing at the clever bits
        x1, y1 = random.randint(60, 940), random.choice((random.randint(40, 140), random.randint(610, 710)))
        x2, y2 = cx + random.randint(-bw, bw), cy + random.randint(-bh, bh)
        out.append({"c": ink, "w": 5, "sh": "line", "p": [x1, y1, x2, y2]})
        out.append({"c": ink, "w": 5, "sh": "fellipse", "p": [x2 - 9, y2 - 9, x2 + 9, y2 + 9]})
    return out
