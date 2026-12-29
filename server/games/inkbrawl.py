"""Ink Brawl: rules for live rooms. Made with the ACE Game Kit (server/games/kit.py, GAMEKIT.md).

A phone-in-hand drawing party game. How a game goes:

  1. draw    Everyone gets a secret prompt ("a fighter made entirely of leftovers"), draws a fighter for it on
             their own screen and names it. With 3 or 4 players (or the "2 each" option) there are two draw
             rounds, so the bracket has enough fighters.
  2. name    Every fighter is handed to someone who didn't draw it. They see only the drawing and its name and
             write its finishing move. So nobody fully owns a fighter: the artist and the move writer share it.
  3. vote    The fighters go into a knockout bracket. Each duel shows the two fighters side by side with a
             question ("Who wins a fight in a lift?"). Everyone who didn't draw either fighter votes. Watchers can
             cheer for a side; cheers only matter when the vote is tied.
  4. result  The winner goes through. Points: 100 a vote to the artist, 50 a vote to the move writer, 200 for
             the win.
  5. grudge  After each bracket round, the artist of every knocked-out fighter writes a weakness for the fighter
             that beat it. The weakness is shown in that fighter's next duel; if it loses there, the grudge pays
             the writer 250. (Option "Grudges", on by default.)

  The last fighter standing is the champion (+500 to its artist). Most points then wins the game.

Who sees what (the kit's rule: s["pub"] everyone, s["hidden"][seat] one player, anything else nobody):

  s["art"]           every drawing, by fighter id. Never in pub: drawings are big, so extra_view sends each
                     player only the ones on screen for them (the fighter they're naming, the two in the duel, and
                     everything once the game is over).
  s["pub"]["fighters"]  name, artist, finishing move (once the name phase is over), weakness, record.
  s["hidden"][seat]  this player's draw prompt, and which fighters they're writing a move or weakness for.
  s["answers"]       the kit's "everyone answers" box: a submitted drawing, finished moves, or a vote. Seats with
                     nothing to do in a phase (the two artists in a duel) get a placeholder answer up front, so the
                     phase never waits for them and their page doesn't ask them for anything.

Words (prompts, duel questions, house moves, bot weaknesses and names) are in party/inkbrawl/prompts.txt.
"""
import random
import re

from .kit import KitGame, move, shuffled

# ---- Drawing limits (a drawing is a list of AcePad strokes; party/relay/pad.js draws them) -----------------
COLOUR = re.compile(r"^#[0-9a-fA-F]{6}$")
SHAPES = ("line", "rect", "ellipse", "frect", "fellipse")
MAX_STROKES = 400
MAX_NUMBERS = 16000          # x and y numbers in one drawing (the page thins pen lines, so this is plenty)
NAME_LEN = 32
MOVE_LEN = 40
WEAK_LEN = 48

# ---- Points -------------------------------------------------------------------------------------------------
PER_VOTE_ART = 100
PER_VOTE_MOVE = 50
DUEL_WIN = 200
CHAMPION = 500
GRUDGE = 250

NAME_SECONDS = 50
GRUDGE_SECONDS = 40
RESULT_SECONDS = 7
BYE_SECONDS = 4
SKIP = "-"                   # the placeholder answer for a seat with nothing to do this phase


class InkBrawl(KitGame):
    id = "inkbrawl"          # the folder name; never change it once people have played (rejoin links use it)

    # ================================================================================================
    # Word lists
    # ================================================================================================
    def words(self):
        """prompts.txt as {"draw": [...], "topic": [...], "move": [...], "weakness": [...], "name": [[...], [...]]}."""
        out, cur = {}, None
        for line in self.lines("prompts.txt"):
            if line.startswith("[") and line.endswith("]"):
                cur = out.setdefault(line[1:-1].strip().lower(), [])
            elif cur is not None:
                cur.append(line)
        # [name] holds two comma lists: first words and second words.
        rows = out.get("name", [])
        out["name"] = [[w.strip() for w in row.split(",") if w.strip()] for row in rows[:2]]
        return out

    def take(self, s, kind):
        """The next line of a word list, without repeats until the list runs out (then it reshuffles)."""
        decks = s.setdefault("decks", {})
        if not decks.get(kind):
            decks[kind] = shuffled(self.words().get(kind) or ["..."])
        return decks[kind].pop()

    # ================================================================================================
    # Start
    # ================================================================================================
    def setup(self, room, s):
        n = len(s["seats"])
        pick = self.option(s, "fighters")
        per = 2 if (pick == "2" or (pick == "auto" and n <= 4)) else 1
        s["art"] = {}                     # fighter id -> strokes (server only; see extra_view)
        s["drafts"] = {}                  # fighter id -> text typed so far in the name/grudge phases
        s["crowd"] = {}                   # watcher player id -> "a" / "b" for the current duel
        # game: a token per game, so the page's saved half-drawings never carry over into the next game.
        s["pub"].update(game=random.randint(1, 10 ** 9), per=per, sheet=0, fighters={}, order=[], bracket=[], duel=None, result=None, champion=None)
        self.start_draw(room, s)

    # ---- 1. Draw ---------------------------------------------------------------------------------------------
    def start_draw(self, room, s):
        s["pub"]["sheet"] += 1
        for seat in range(len(s["seats"])):
            s["hidden"][seat] = {"prompt": self.take(s, "draw")}
        self.phase(s, "draw", seconds=int(self.option(s, "draw")), everyone=True)

    @move("fighter", phase="draw")
    def fighter(self, room, s, seat, data):
        """A finished drawing and its name. Sending again replaces it (until the clock runs out)."""
        strokes = clean_strokes(data.get("strokes"))
        if strokes is None:
            return "That drawing didn't come through. Try again."
        if not strokes:
            return "Draw something first."
        name = self.text(data, "name", NAME_LEN)
        if not name:
            return "Give your fighter a name."
        fid = f"f{seat}_{s['pub']['sheet']}"
        s["art"][fid] = strokes
        self.add_fighter(s, fid, seat, name, s["hidden"][seat]["prompt"])
        return self.answer(s, seat, True)

    def add_fighter(self, s, fid, seat, name, prompt, house=False):
        fighters = s["pub"]["fighters"]
        if fid not in fighters:
            s["pub"]["order"].append(fid)
        fighters[fid] = {"id": fid, "by": seat, "name": name, "prompt": prompt, "house": house,
                         "move": None, "move_by": None, "weak": None, "weak_by": None,
                         "wins": 0, "votes": 0, "out": False}

    def end_draw(self, room, s):
        """Clock's up (the page sends unfinished drawings by itself a moment before). Anyone who still has no
        fighter gets one scribbled by the house, so the bracket always has a fighter from every seat."""
        sheet = s["pub"]["sheet"]
        for seat in range(len(s["seats"])):
            fid = f"f{seat}_{sheet}"
            if fid not in s["pub"]["fighters"]:
                s["art"][fid] = bot_drawing(random)
                self.add_fighter(s, fid, seat, self.bot_name(s), s["hidden"][seat]["prompt"], house=True)
        if sheet < s["pub"]["per"]:
            self.start_draw(room, s)
        else:
            self.start_name(room, s)

    # ---- 2. Name a finishing move -------------------------------------------------------------------------
    def start_name(self, room, s):
        """Hand each fighter to someone else to write its move. Fighter (seat i, sheet k) goes to seat
        (i + k) mod n: never its own artist (k is 1 or 2 and there are at least 3 seats), and everyone gets
        exactly `per` fighters to write for."""
        n = len(s["seats"])
        shift = random.randint(0, n - 2)          # so it isn't always the next seat along
        for seat in range(n):
            s["hidden"][seat] = {"name_for": []}
        for fid in s["pub"]["order"]:
            f = s["pub"]["fighters"][fid]
            k = int(fid.split("_")[1])
            writer = (f["by"] + 1 + (shift + k - 1) % (n - 1)) % n
            s["hidden"][writer]["name_for"].append(fid)
        s["drafts"] = {}
        self.phase(s, "name", seconds=NAME_SECONDS, everyone=True)
        self.skip_idle(s, "name_for")

    def skip_idle(self, s, key):
        """Seats with nothing to write this phase get the placeholder answer (see the top of the file)."""
        for seat in self.in_seats(s):
            if not s["hidden"][seat].get(key):
                s["answers"][str(seat)] = SKIP

    def write_for(self, s, seat, data, key, limit):
        """Shared by the move and weakness phases: data is {fid, value} (one box) or {all: {fid: value}}
        (bots, or a page sending everything at once). Answered once every fighter this seat has is written."""
        mine = s["hidden"][seat].get(key) or []
        if not mine:
            return "You've nothing to write this time."
        if isinstance(data.get("all"), dict):
            given = data["all"]
        else:
            fid = data.get("fid")
            # a fid that isn't a plain id (e.g. a dict from a bad or fuzzed request) can't be a dict key: ignore it
            given = {fid: data.get("value")} if isinstance(fid, (str, int)) else {}
        took = False
        for fid, value in given.items():
            text = self.text({"v": value}, "v", limit)
            if fid in mine and text:
                s["drafts"][fid] = text
                took = True
        if not took:
            return "Write something first."
        if all(fid in s["drafts"] for fid in mine):
            return self.answer(s, seat, True)
        return None

    @move("move", phase="name")
    def name_move(self, room, s, seat, data):
        return self.write_for(s, seat, data, "name_for", MOVE_LEN)

    def end_name(self, room, s):
        fighters = s["pub"]["fighters"]
        for seat in range(len(s["seats"])):
            for fid in s["hidden"][seat].get("name_for", []):
                text = s["drafts"].get(fid)
                fighters[fid]["move"] = text or self.take(s, "move")
                fighters[fid]["move_by"] = seat if text else None     # None = the house wrote it
            s["hidden"][seat] = {}
        self.say(s, "The bracket is drawn. Let the brawl begin!", "good")
        self.new_round(room, s, list(s["pub"]["order"]))

    # ---- 3. The bracket ---------------------------------------------------------------------------------
    def new_round(self, room, s, entrants):
        """Pair the fighters still in for a bracket round. Fighters by the same artist are kept apart when
        possible; with an odd number one fighter gets a bye (whoever has had the fewest)."""
        pairs, bye = pair_up(entrants, s["pub"]["fighters"], s.setdefault("byes", {}))
        rnd = [{"a": a, "b": b, "win": None, "votes": None, "topic": None} for a, b in pairs]
        if bye:
            rnd.append({"a": bye, "b": None, "win": bye, "votes": None, "topic": None})
            s["byes"][bye] = s["byes"].get(bye, 0) + 1
        s["pub"]["bracket"].append(rnd)
        self.next_duel(room, s)

    def next_duel(self, room, s):
        rnd = s["pub"]["bracket"][-1]
        for i, duel in enumerate(rnd):
            if duel["win"] is None:
                self.start_duel(room, s, len(s["pub"]["bracket"]) - 1, i)
                return
        self.end_bracket_round(room, s)

    def start_duel(self, room, s, r, i):
        duel = s["pub"]["bracket"][r][i]
        duel["topic"] = self.take(s, "topic")
        s["pub"]["duel"] = {"r": r, "i": i, "a": duel["a"], "b": duel["b"], "topic": duel["topic"],
                            "final": self.is_final(s), "number": self.duels_done(s) + 1}
        s["pub"]["result"] = None
        s["crowd"] = {}
        self.phase(s, "vote", seconds=int(self.option(s, "vote")), everyone=True)
        artists = {s["pub"]["fighters"][duel["a"]]["by"], s["pub"]["fighters"][duel["b"]]["by"]}
        for seat in self.in_seats(s):
            if seat in artists:
                s["answers"][str(seat)] = SKIP      # can't vote in a duel your own drawing is in

    def is_final(self, s):
        rnd = s["pub"]["bracket"][-1]
        return len(rnd) == 1 and rnd[0]["b"] is not None

    def duels_done(self, s):
        return sum(1 for rnd in s["pub"]["bracket"] for d in rnd if d["b"] is not None and d["win"])

    @move("vote", phase="vote")
    def vote(self, room, s, seat, data):
        if s["answers"].get(str(seat)) == SKIP:
            return "One of these is your fighter, so you sit this vote out."
        side = self.pick_of(data, "side", ("a", "b"))
        if side is None:
            return "Pick a fighter."
        return self.answer(s, seat, side)           # changing your vote is fine until the clock runs out

    @move("cheer", phase="vote", watchers=True)
    def cheer(self, room, s, seat, data):
        """Watchers cheer for a side. Seated players vote instead (their cheer would count twice)."""
        if seat is not None:
            return "Players vote with the buttons above."
        side = self.pick_of(data, "side", ("a", "b"))
        if side is None:
            return "Pick a fighter."
        pid = room.current_pid if hasattr(room, "current_pid") else None
        s["crowd"][pid or f"w{len(s['crowd'])}"] = side
        return None

    def handle(self, room, pid, action, data):
        # Note who's cheering so one watcher counts once (kit moves get a seat, not a player id).
        room.current_pid = pid
        try:
            return super().handle(room, pid, action, data)
        finally:
            room.current_pid = None

    def end_vote(self, room, s):
        """Count the votes, pay out, and show the result."""
        d = s["pub"]["duel"]
        duel = s["pub"]["bracket"][d["r"]][d["i"]]
        fighters = s["pub"]["fighters"]
        a, b = fighters[duel["a"]], fighters[duel["b"]]
        votes = {"a": [], "b": []}
        for seat, side in self.answers(s).items():
            if side in votes:
                votes[side].append(seat)
        cheers = {"a": 0, "b": 0}
        for side in s["crowd"].values():
            cheers[side] += 1
        va, vb = len(votes["a"]), len(votes["b"])
        how = "votes"
        if va != vb:
            side = "a" if va > vb else "b"
        elif cheers["a"] != cheers["b"]:
            side, how = ("a" if cheers["a"] > cheers["b"] else "b"), "cheers"
        else:
            side, how = random.choice("ab"), "coin"
        win, lose = (a, b) if side == "a" else (b, a)
        gains = {}

        def pay(seat, n, why):
            if seat is None or n <= 0:
                return
            self.points(s, seat, n)
            gains.setdefault(seat, []).append([n, why])

        for f, count in ((a, va), (b, vb)):
            f["votes"] += count
            pay(f["by"], PER_VOTE_ART * count, f"{count} vote{'s' if count != 1 else ''} for {f['name']}")
            pay(f["move_by"], PER_VOTE_MOVE * count, f"{f['name']}'s move")
        pay(win["by"], DUEL_WIN, f"{win['name']} won")
        if lose["weak_by"] is not None:
            pay(lose["weak_by"], GRUDGE, "Grudge settled")
        win["wins"] += 1
        lose["out"] = True
        duel.update(win=win["id"], votes=[va, vb])
        s["pub"]["result"] = {"win": win["id"], "lose": lose["id"], "votes": [va, vb],
                              "voters": {"a": votes["a"], "b": votes["b"]}, "cheers": [cheers["a"], cheers["b"]],
                              "how": how, "grudge": lose["weak"] if lose["weak_by"] is not None else None,
                              "gains": [[seat, sum(n for n, _ in g), g] for seat, g in gains.items()]}
        tail = {"votes": f"{max(va, vb)} to {min(va, vb)}", "cheers": "on the crowd's cheers",
                "coin": "on a coin toss"}[how]
        self.say(s, f"{win['name']} beats {lose['name']} ({tail}).", "good")
        self.phase(s, "result", seconds=RESULT_SECONDS)

    def end_result(self, room, s):
        self.next_duel(room, s)

    # ---- 4. Between bracket rounds: grudges ----------------------------------------------------------
    def end_bracket_round(self, room, s):
        rnd = s["pub"]["bracket"][-1]
        winners = [d["win"] for d in rnd]
        fighters = s["pub"]["fighters"]
        if len(winners) == 1:
            self.crown(room, s, winners[0])
            return
        # Who writes a weakness for whom: the knocked-out fighter's artist, for the fighter that beat it.
        for seat in range(len(s["seats"])):
            s["hidden"][seat] = {"weak_for": []}
        jobs = 0
        if self.option(s, "grudges") != "off":
            for d in rnd:
                if d["b"] is None:
                    continue
                lose = d["b"] if d["win"] == d["a"] else d["a"]
                artist = fighters[lose]["by"]
                if artist != fighters[d["win"]]["by"] and artist in self.in_seats(s):
                    s["hidden"][artist]["weak_for"].append(d["win"])
                    jobs += 1
        s["pub"]["duel"] = None
        s["pub"]["result"] = None
        s["pub"]["next"] = winners
        if not jobs:
            self.end_grudge(room, s)
            return
        s["drafts"] = {}
        self.phase(s, "grudge", seconds=GRUDGE_SECONDS, everyone=True)
        self.skip_idle(s, "weak_for")

    @move("weakness", phase="grudge")
    def weakness(self, room, s, seat, data):
        return self.write_for(s, seat, data, "weak_for", WEAK_LEN)

    def end_grudge(self, room, s):
        fighters = s["pub"]["fighters"]
        for seat in range(len(s["seats"])):
            for fid in s["hidden"][seat].get("weak_for", []):
                text = s["drafts"].get(fid)
                if text:                                   # an empty grudge keeps the old one (or none)
                    fighters[fid]["weak"], fighters[fid]["weak_by"] = text, seat
            s["hidden"][seat] = {}
        self.new_round(room, s, s["pub"].pop("next"))

    # ---- 5. The champion ---------------------------------------------------------------------------
    def crown(self, room, s, fid):
        f = s["pub"]["fighters"][fid]
        s["pub"]["champion"] = fid
        s["pub"]["duel"] = None
        self.points(s, f["by"], CHAMPION)
        self.say(s, f"{f['name']} is the champion! +{CHAMPION} to {self.who(room, s, f['by'])}.", "win")
        best = self.top(s)
        names = " and ".join(self.who(room, s, i) for i in best)
        self.win(room, s, best, f"{f['name']} takes the belt. {names} win{'s' if len(best) == 1 else ''} the night!")

    # ================================================================================================
    # What each player is sent
    # ================================================================================================
    def extra_view(self, room, s, seat):
        """Drawings for the fighters this player has on screen right now (see the top of the file)."""
        if not s.get("started"):
            return {}
        want = []
        if s.get("over"):
            want = list(s["pub"]["fighters"])
        elif s["phase"] in ("vote", "result") and s["pub"].get("duel"):
            want = [s["pub"]["duel"]["a"], s["pub"]["duel"]["b"]]
        elif seat is not None and s["phase"] in ("name", "grudge"):
            want = list(s["hidden"][seat].get("name_for") or s["hidden"][seat].get("weak_for") or [])
        out = {"art": {fid: s["art"][fid] for fid in want if fid in s["art"]}}
        if seat is not None and s["phase"] in ("name", "grudge"):
            out["drafts"] = {fid: s["drafts"][fid] for fid in want if fid in s["drafts"]}
        if s["phase"] == "vote":
            out["cheers"] = len(s["crowd"])
            out["myCheer"] = s["crowd"].get(getattr(room, "current_pid", None))
        return out

    def view(self, room, pid):
        room.current_pid = pid                  # extra_view reads it for "myCheer"
        try:
            return super().view(room, pid)
        finally:
            room.current_pid = None

    # ================================================================================================
    # Bots
    # ================================================================================================
    def bot_name(self, s):
        first, second = (self.words().get("name") + [["Big"], ["Brawler"]])[:2]
        return f"{random.choice(first)} {random.choice(second)}"

    def bot(self, room, s, seat):
        phase = s["phase"]
        if phase == "draw":
            return "fighter", {"name": self.bot_name(s), "strokes": bot_drawing(random)}
        if phase == "name":
            return "move", {"all": {fid: self.take(s, "move") for fid in s["hidden"][seat].get("name_for", [])}}
        if phase == "grudge":
            return "weakness", {"all": {fid: self.take(s, "weakness") for fid in s["hidden"][seat].get("weak_for", [])}}
        if phase == "vote":
            # Bots lean a little towards the fighter with more wins so far, otherwise it's a coin toss.
            d = s["pub"]["duel"]
            fa, fb = s["pub"]["fighters"][d["a"]], s["pub"]["fighters"][d["b"]]
            lean = 0.5 + 0.08 * (fa["wins"] - fb["wins"])
            return "vote", {"side": "a" if random.random() < lean else "b"}
        return None


# ---- Helpers ---------------------------------------------------------------------------------------------
def clean_strokes(raw):
    """A drawing from the page, checked stroke by stroke: colours, widths, numbers on the 1000 x 750 paper.
    Returns the tidy list, or None if it isn't a drawing at all. Anything past the limits is dropped."""
    if not isinstance(raw, list):
        return None
    out, numbers = [], 0
    for st in raw[:MAX_STROKES]:
        if not isinstance(st, dict) or not isinstance(st.get("c"), str) or not COLOUR.match(st["c"]):
            continue
        p = st.get("p")
        if not isinstance(p, list) or len(p) < 2 or len(p) % 2:
            continue
        try:
            pts = [max(0, min(1000, int(v))) for v in p]
        except (TypeError, ValueError, OverflowError):
            continue
        if numbers + len(pts) > MAX_NUMBERS:
            break
        try:
            w = max(1, min(60, int(st.get("w", 6))))
        except (TypeError, ValueError, OverflowError):
            w = 6
        c = st["c"].lower()
        if st.get("fill"):
            out.append({"c": c, "fill": True, "p": pts[:2]})
        elif st.get("sh") in SHAPES and len(pts) == 4:
            out.append({"c": c, "w": w, "sh": st["sh"], "p": pts})
        else:
            out.append({"c": c, "w": w, "p": pts})
        numbers += len(pts)
    return out


def pair_up(entrants, fighters, byes, tries=40):
    """Shuffle the entrants into pairs, trying to keep each artist's fighters apart. Returns (pairs, bye)."""
    entrants = list(entrants)
    bye = None
    if len(entrants) % 2:
        fewest = min(byes.get(f, 0) for f in entrants)
        bye = random.choice([f for f in entrants if byes.get(f, 0) == fewest])
        entrants.remove(bye)
    best, best_clash = None, None
    for _ in range(tries):
        order = shuffled(entrants)
        pairs = [(order[i], order[i + 1]) for i in range(0, len(order), 2)]
        clash = sum(fighters[a]["by"] == fighters[b]["by"] for a, b in pairs)
        if best is None or clash < best_clash:
            best, best_clash = pairs, clash
        if not clash:
            break
    return best or [], bye


# A bot's fighter: a blobby body, a head, eyes, arms and legs, in a random colour, with a random "thing"
# (a sword, a hat, a cape...). Drawn with AcePad strokes so it looks like it came from the same pen.
COLOURS = ["#e5484d", "#f76b15", "#ffc53d", "#46a758", "#12a594", "#0090ff", "#8e4ec6", "#d6409f", "#a18072"]


def bot_drawing(rng):
    ink, body = "#1b1b24", rng.choice(COLOURS)
    cx, cy = rng.randint(430, 570), rng.randint(380, 430)
    bw, bh = rng.randint(110, 190), rng.randint(130, 200)
    hr = rng.randint(55, 85)
    hy = cy - bh // 2 - hr + 20
    out = []

    def ln(c, w, *p):
        out.append({"c": c, "w": w, "p": [int(v) for v in p]})

    def shape(c, w, sh, x1, y1, x2, y2):
        out.append({"c": c, "w": w, "sh": sh, "p": [int(x1), int(y1), int(x2), int(y2)]})

    # legs and arms first, so the body covers their ends
    for side in (-1, 1):
        lx = cx + side * bw // 3
        ln(ink, 14, lx, cy + bh // 3, lx + side * rng.randint(0, 40), cy + bh // 2 + 120, lx + side * 50, cy + bh // 2 + 125)
        ay = cy - bh // 6
        ln(ink, 12, cx + side * bw // 2, ay, cx + side * (bw // 2 + 70), ay - rng.randint(-60, 80),
           cx + side * (bw // 2 + 120), ay - rng.randint(-20, 140))
    shape(body, 8, "fellipse", cx - bw // 2, cy - bh // 2, cx + bw // 2, cy + bh // 2)
    shape(ink, 8, "ellipse", cx - bw // 2, cy - bh // 2, cx + bw // 2, cy + bh // 2)
    shape("#f4d9b8", 8, "fellipse", cx - hr, hy - hr, cx + hr, hy + hr)
    shape(ink, 8, "ellipse", cx - hr, hy - hr, cx + hr, hy + hr)
    # angry eyebrows, eyes, a grin
    for side in (-1, 1):
        ex = cx + side * hr // 3
        shape(ink, 6, "fellipse", ex - 8, hy - 12, ex + 8, hy + 6)
        ln(ink, 7, ex - side * 22, hy - 34, ex + side * 14, hy - 22)
    ln(ink, 7, cx - hr // 3, hy + hr // 3, cx, hy + hr // 2, cx + hr // 3, hy + hr // 3)
    extra = rng.choice(["sword", "hat", "cape", "crown", "belt", "none"])
    hx = cx + bw // 2 + 120
    if extra == "sword":
        ln("#8b8d98", 12, hx, cy - 60, hx + 30, cy - 260)
        ln("#a18072", 14, hx - 25, cy - 70, hx + 30, cy - 50)
    elif extra == "hat":
        shape(ink, 6, "frect", cx - hr + 10, hy - hr - 70, cx + hr - 10, hy - hr + 10)
        shape(ink, 6, "frect", cx - hr - 25, hy - hr, cx + hr + 25, hy - hr + 14)
    elif extra == "cape":
        ln("#e5484d", 18, cx - bw // 2, cy - bh // 2 + 10, cx - bw // 2 - 70, cy + bh // 2 + 40)
    elif extra == "crown":
        ln("#ffc53d", 10, cx - hr + 10, hy - hr + 5, cx - hr + 15, hy - hr - 45, cx - 20, hy - hr - 15,
           cx, hy - hr - 55, cx + 20, hy - hr - 15, cx + hr - 15, hy - hr - 45, cx + hr - 10, hy - hr + 5)
    elif extra == "belt":
        shape("#ffc53d", 6, "frect", cx - bw // 2 + 6, cy + 10, cx + bw // 2 - 6, cy + 38)
    return out
