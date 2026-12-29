"""ACE Winging It rules for live rooms.

An improv slideshow game. One player gives a talk they have never seen, out loud (on the call, or the page's
own voice chat). The next player round the table is their assistant, behind the scenes: before each slide,
they pick it from two surprises of the kind that comes next. Everyone else is the audience: they listen
and tap thumbs up or down while the talk is on (the crowd meter), then write a short comment. The presenter
scores from the meter and the assistant gets half of that. At the end everyone hands out an award they name. Everyone presents once
(or twice).

Every talk has the same 8 slides (DECK): the intro (the title), then text, photo, text, photo, text, photo,
and a closing slide. A text slot offers a line and a second line, a chart or a quote; a photo slot two photos, the
closing slot two closing lines. Two room options change the deck: "Long talks" (DECK_LONG, 12 slides) and
"Plot twist", which turns the text slot nearest the middle into a twist slide that changes what the talk is about. There's no clock on a talk: it ends when the presenter moves on from the closing slide.
A third option, "mode", is Free play (the genre's own free play mode): no points and no awards, and talks have no set
length (text and photo take turns until the presenter presses Wrap up, then the closing slide comes).
The review shows the crowd meter's average for every slide and the crowd's favourite one; the end screen adds
highlights worked out from the game (crowd favourite, best behind the scenes, best title writer, biggest fan...).

    ready   a few seconds before the game
    prep    everyone fills the blank in three talk-title templates ("Why I Will Never Again ___"); each template
            can be swapped for another once (SWAPS)
    pick    the presenter picks one of three titles; the assistant lines up the first text slide
    talk    the presenter clicks through the 8 slides, the assistant picks each next one, the audience taps
            thumbs up / down into the crowd meter
    comment the audience writes a short comment on the talk
    review  the meter graph, comments and points for that talk, then the next presenter
    awards  after the last talk everyone names an award and gives it to the talk they loved most

The presenter never sees the next slide before it lands. Players' filled-in titles are dealt first (never your
own), then stock titles. Templates, fillers, lines, charts and closings are in party/wingit/slides.txt. Photos are the CC BY photos of ACE Out of Context
(party/context/pictures.json, files in party/context/pictures/). Reactions arrive as quick live messages
(relay), and so does the optional page voice (WebRTC set-up only; the server never carries voice).
"""
import json
import os
import random
import re
import time

from .base import SeatedGame
from .util import clean          # typed text on one line, trimmed to a limit
from .paths import game_dir
from .filecache import by_mtime

SLIDES_TXT = os.path.join(game_dir("wingit"), "slides.txt")
PICTURES_JSON = os.path.join(game_dir("context"), "pictures.json")
READY_SECONDS = 5
PICK_SECONDS = 20
REVIEW_SECONDS = 12
DECK = ("title", "line", "photo", "line", "photo", "line", "photo", "close")   # every talk: intro .. closing
# "Long talks" option: two more text + photo pairs before the closing slide
DECK_LONG = ("title", "line", "photo", "line", "photo", "line", "photo", "line", "photo", "line", "photo", "close")
TEXT_EXTRAS = ("line", "chart", "quote")   # a text slot offers a line plus one of these
CHOICES = 2                   # the assistant picks each next slide from this many
TITLE_CHOICES = 3             # the presenter picks their talk from this many titles
# The crowd meter (0-100, starts at 50). Each person in the audience taps thumbs up or down: a tap moves their own
# lean by VOTE_STEP (-1..1), and every lean drifts back to 0 by VOTE_DECAY a second, so a crowd has to keep tapping
# to keep the meter up. The meter is 50 + 50 x the average lean of everyone who can vote.
# When every voter is maxed out and keeps tapping, the meter can stretch past 100 (to 150) until they ease off.
VOTE_STEP = 0.25
VOTE_DECAY = 0.12
VOTE_GAP = 0.25               # seconds between counted taps from one person
PREP_SECONDS = 75
BLANKS = 3                    # title templates each player fills in
MAX_FILL = 40
WRITER_POINTS = 50            # your filled-in title was picked for a talk
SAMPLE_EVERY = 1.0            # seconds between meter samples (the talk's graph)
TALK_POINTS = 8               # presenter: times the average meter over the talk (0-800)
ASSIST_SHARE = 0.5            # assistant: this share of the presenter's points
COMMENT_SECONDS = 40
MAX_COMMENT = 90
AWARD_SECONDS = 75
MAX_AWARD = 40
AWARD_POINTS = 250            # each award you're given
SWAPS = 1                     # prep: each title template can be swapped for another this many times
COMMENT_SUGGEST = 3           # comment time: stock comments offered as one-tap chips
# Free play (room option "mode": "free", the genre's own free play mode): no points and no awards, and a talk
# has no set length. After the intro, text and photo slots take turns for as long as the presenter likes; they
# press Wrap up (from FREE_MIN_WRAP slides on) and the assistant's next pick is the closing slide. FREE_MAX_SLIDES
# is a safety stop: the closing slide comes up by itself after that many.
FREE_MIN_WRAP = 3
FREE_MAX_SLIDES = 40
FREE_TWIST_AT = 5             # free play with Plot twist on: the 3rd text slot (slide 6) is the twist


@by_mtime(SLIDES_TXT)
def load_bank():
    """slides.txt: [title], [blank], [fill], [line], [chart], [close], [comment], [award], [quote] and [twist]
    sections, one per line. [quote] and [twist] are optional: without them a text slot only offers lines and charts."""
    out = {"title": [], "blank": [], "fill": [], "line": [], "chart": [], "close": [], "comment": [], "award": [],
           "quote": [], "twist": []}
    try:
        with open(SLIDES_TXT, encoding="utf-8") as f:
            lines = f.read().splitlines()
    except OSError:
        return out
    cur = None
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^\[(\w+)\]$", line)
        if m:
            cur = m.group(1) if m.group(1) in out else None
            continue
        if cur == "chart":
            chart = parse_chart(line)
            if chart:
                out["chart"].append(chart)
        elif cur == "quote":
            quote = parse_quote(line)
            if quote:
                out["quote"].append(quote)
        elif cur == "blank":
            if line.count("___") == 1:
                out[cur].append(line[:120])
        elif cur:
            out[cur].append(line[:200])
    return out


def parse_chart(line):
    """'pie:Title | Label 40 | Label 60' -> {"title", "bars": [[label, value]], "pie"}."""
    pie = line.lower().startswith("pie:")
    parts = [p.strip() for p in (line[4:] if pie else line).split("|")]
    bars = []
    for p in parts[1:]:
        m = re.match(r"^(.+?)\s+(\d{1,3})$", p)
        if m:
            bars.append([m.group(1)[:40], int(m.group(2))])
    if not parts[0] or not 2 <= len(bars) <= 5:
        return None
    return {"title": parts[0][:80], "bars": bars, "pie": pie}


def parse_quote(line):
    """'Never trust a duck. | My nan, 1987' -> {"text", "who"}. The part after | says who said it."""
    text, _, who = line.partition("|")
    text, who = text.strip(), who.strip()
    if not text or not who:
        return None
    return {"text": text[:140], "who": who[:60]}


def make_plan(length, twist):
    """The slide kinds of one talk, in order. With a twist, the text slot nearest the middle (counting from the
    middle onwards first, so the twist lands after the talk has found its feet) becomes the "twist" slot."""
    plan = list(DECK_LONG if str(length) == "12" else DECK)
    if str(twist) == "on":
        mid = len(plan) // 2
        lines = [i for i, k in enumerate(plan) if k == "line"]
        later = [i for i in lines if i >= mid] or lines
        plan[min(later, key=lambda i: abs(i - mid))] = "twist"
    return plan


@by_mtime(PICTURES_JSON)
def load_pictures():
    """ACE Out of Context's photos: {id: {"file", "alt", "by"}}."""
    try:
        with open(PICTURES_JSON, encoding="utf-8") as f:
            data = json.load(f)
        return {str(p["id"]): {"file": str(p["file"]), "alt": str(p.get("alt") or ""), "by": str(p.get("by") or "")}
                for p in data if re.fullmatch(r"[\w.-]+", str(p.get("file") or ""))}
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        return {}




class WingingIt(SeatedGame):
    id = "wingit"
    name = "ACE Winging It"
    min_players = 3
    max_players = 8
    late_join = True              # sit down mid-game: you join the audience and get a talk at the end
    bots = True
    lobby_text = "Take a seat to play. Give a talk you've never seen while a friend behind the scenes picks your slides."
    options = {
        "talks": [("1", "Everyone presents once"), ("2", "Everyone presents twice")],
        "length": [("8", "8 slides a talk"), ("12", "Long talks: 12 slides")],
        "twist": [("off", "No plot twist"), ("on", "Plot twist halfway through every talk")],
        "mode": [("scored", "Scored: crowd meter, points and awards"),
                 ("free", "Free play: no points, talk for as long as you like")],
    }

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        bank = load_bank()
        if not all(bank[k] for k in ("title", "blank", "fill", "line", "chart", "close", "comment", "award")):
            return "The slides file is missing (party/wingit/slides.txt)."
        pics = list(load_pictures())
        if len(pics) < 4:
            return "The photos are missing (party/context/pictures.json)."
        stock = {k: list(v) for k, v in bank.items()}
        for v in stock.values():
            random.shuffle(v)
        random.shuffle(pics)
        s.update({
            "scores": {pid: 0 for pid in s["seats"]}, "gained": {},
            "phase": "ready", "until": time.time() + READY_SECONDS,
            "stock": stock, "pics": pics, "used": {k: 0 for k in stock} | {"pic": 0},
            "titles": [],                     # players' filled-in titles: {"text", "by", "used"}
            "entries": {}, "queue": [], "ti": -1, "talk": None, "talks": [], "bot_due": {}, "vote_at": {},
            "awards": {}, "given": [],
            "thumbs": {},                     # pid -> [ups, downs] they tapped all game (the end-of-game highlights)
            "highlights": [],
            # the slide kinds every talk in this game goes through (room options: length, twist)
            "plan": make_plan(s["options"].get("length"), s["options"].get("twist")),
        })
        self._log(s, "ACE Winging It: everyone gives a talk they've never seen. Your assistant picks the slides.", "go")
        return None

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            if s["queue"]:
                s["queue"].append(pid)
            if s["phase"] == "prep":          # still writing time: they fill in titles too
                s["entries"].setdefault(pid, self._entry(s))
                self._log(s, f"{room.players[pid]['name']} joined. Fill in your titles with everyone else.")
                return
            self._log(s, f"{room.players[pid]['name']} joined the audience. Their talk comes at the end.")

    def _name(self, room, pid):
        return room.players.get(pid, {}).get("name", "Someone")

    def _here(self, room, s):
        """Seated players who are still playing and here."""
        return [pid for pid in s["seats"] if room.players.get(pid, {}).get("role") == "player" and self.present(room, pid)]

    def _people(self, room, pids):
        return [p for p in pids if not self.is_bot(room, p)]

    def _fill(self, room, text, me):
        """{player} -> someone else in the game."""
        names = [q for q in self._here(room, room.state) if q != me] or list(room.state["seats"])
        while "{player}" in text and names:
            text = text.replace("{player}", self._name(room, random.choice(names)), 1)
        return text

    def _free(self, s):
        """Free play (room option): no points, no awards, open-ended talks."""
        return s["options"].get("mode") == "free"

    def _plan(self, s):
        """This game's slide plan (games started before the option existed fall back to the standard 8)."""
        return s.get("plan") or list(DECK)

    def _stock(self, s, kind):
        pool = s["stock"][kind]
        i = s["used"][kind] % len(pool)
        s["used"][kind] += 1
        if s["used"][kind] % len(pool) == 0:
            random.shuffle(pool)
        return pool[i]

    # ---- Writing: fill in the blanks ---------------------------------------------------------
    def _entry(self, s):
        blanks = []
        while len(blanks) < BLANKS:
            b = self._stock(s, "blank")
            if b not in blanks or len(s["stock"]["blank"]) < BLANKS:
                blanks.append(b)
        return {"blanks": blanks, "fills": [""] * BLANKS, "safe": False, "swaps": [0] * BLANKS}

    def _start_prep(self, room, s, now):
        s["entries"] = {pid: self._entry(s) for pid in self._here(room, s)}
        s["phase"] = "prep"
        s["until"] = now + PREP_SECONDS
        self._log(s, "Fill in the blanks: three talk titles. Someone else has to give the talk.", "go")

    def _end_prep(self, room, s):
        for pid, e in s["entries"].items():
            for blank, fill in zip(e["blanks"], e["fills"]):
                if fill:
                    s["titles"].append({"text": blank.replace("___", fill), "by": pid, "used": False})
        random.shuffle(s["titles"])
        s["entries"] = {}

    def _todo(self, s, pid):
        if s["phase"] == "prep":
            e = s["entries"].get(pid)
            return int(bool(e) and not e["safe"] and not all(e["fills"]))
        return 0

    def _make_queue(self, room, s):
        here = self._here(room, s)
        people = self._people(room, here)
        presenters = people or here           # bots only present when there's nobody else (bot test rounds)
        order = [p for p in s["seats"] if p in presenters]
        s["queue"] = order * int(s["options"]["talks"])
        s["ti"] = -1

    def _next_talk(self, room, s, now):
        while True:
            s["ti"] += 1
            if s["ti"] >= len(s["queue"]):
                self._start_awards(room, s, now)
                return
            pres = s["queue"][s["ti"]]
            here = self._here(room, s)
            if pres not in here:
                self._log(s, f"{self._name(room, pres)} isn't here, so their talk is skipped.")
                continue
            if len(here) < 2:
                self._log(s, "Not enough players left to carry on.")
                self._end(room, s)
                return
            break
        s["talk"] = {"presenter": pres, "assistant": self._assistant(room, s, pres), "choices": self._titles(room, s, pres),
                     "title": None, "deck": [], "offer": [], "queued": None, "ups": 0, "downs": 0,
                     "lean": {}, "lean_at": now, "meter": 50.0, "graph": [], "marks": [], "sampled": 0, "start": 0,
                     "comments": {}, "res": None}
        s["gained"] = {}
        self._deal(room, s)
        s["phase"] = "pick"
        s["until"] = now + PICK_SECONDS
        t = s["talk"]
        self._log(s, f"Talk {s['ti'] + 1} of {len(s['queue'])}: {self._name(room, pres)} presents, "
                     f"{self._name(room, t['assistant'])} is behind the scenes on slides.", "go")

    def _drop_talk(self, room, s, now):
        """The presenter left before their talk got going: no talk, no points, no comments, on to the next one."""
        t = s["talk"]
        self._log(s, f"{self._name(room, t['presenter'])} left, so their talk is skipped.")
        for c in t["choices"]:                # their titles can turn up for someone else
            for x in s["titles"]:
                if c.get("by") and x["text"] == c["text"] and x["by"] == c["by"]:
                    x["used"] = False
        # The writer's points are only given when the talk starts (_start_talk sets up the deck), so only take them
        # back if that happened; a title picked a moment before the presenter left never paid out.
        if t["deck"] and t["title"] and t["title"].get("by") and t["title"]["by"] != t["presenter"] and not self._free(s):
            self._add(s, t["title"]["by"], -WRITER_POINTS)   # the writer's points were for a talk that didn't happen
        self._next_talk(room, s, now)

    def _assistant(self, room, s, pres):
        """The next player round the table who's here (people before bots when the presenter is a person)."""
        here = self._here(room, s)
        ring = s["seats"][s["seats"].index(pres) + 1:] + s["seats"][:s["seats"].index(pres)]
        ring = [p for p in ring if p in here]
        done = {}
        for t in s["talks"]:
            done[t["assistant"]] = done.get(t["assistant"], 0) + 1
        people = [p for p in ring if not self.is_bot(room, p)]
        pool = people if people and not self.is_bot(room, pres) else ring
        least = min(done.get(p, 0) for p in pool)
        return next(p for p in pool if done.get(p, 0) == least)

    def _titles(self, room, s, pres):
        """Titles for the presenter: players' own filled-in ones (not theirs) first, then stock."""
        out = []
        for t in s["titles"]:
            if not t["used"] and t["by"] != pres and len(out) < TITLE_CHOICES:
                t["used"] = True
                out.append({"text": t["text"], "by": t["by"]})
        tries = 0
        while len(out) < TITLE_CHOICES and tries < 50:
            tries += 1
            text = self._fill(room, self._stock(s, "title"), pres)
            if all(o["text"] != text for o in out):
                out.append({"text": text, "by": None})
        return out

    # ---- Slides ----------------------------------------------------------------------------
    def _slot(self, s):
        """The kind of the next slide to go up (plan order), or None after the closing slide.
        Free play has no plan: text and photo take turns until the presenter wraps up (or FREE_MAX_SLIDES)."""
        t = s["talk"]
        n = len(t["deck"])
        if self._free(s):
            if n and t["deck"][-1]["k"] == "close":
                return None
            if t.get("wrap") or n >= FREE_MAX_SLIDES - 1:
                return "close"
            if str(s["options"].get("twist")) == "on" and n == FREE_TWIST_AT:
                return "twist"
            return "line" if n % 2 == 1 else "photo"
        plan = self._plan(s)
        return plan[n] if n < len(plan) else None

    def _make(self, room, s, kind):
        t = s["talk"]
        if kind == "photo":
            pics = s["pics"]
            pid = pics[s["used"]["pic"] % len(pics)]
            s["used"]["pic"] += 1
            return {"k": "photo", "pic": pid}
        if kind == "chart":
            c = self._stock(s, "chart")
            return {"k": "chart", "title": c["title"], "bars": [list(b) for b in c["bars"]], "pie": c["pie"]}
        if kind == "quote":
            q = self._stock(s, "quote")
            return {"k": "quote", "text": self._fill(room, q["text"], t["presenter"]),
                    "who": self._fill(room, q["who"], t["presenter"])}
        return {"k": kind, "text": self._fill(room, self._stock(s, kind), t["presenter"])}

    def _deal(self, room, s):
        """The assistant's choices for the next slot: two photos, two closings, or a text line and a second text
        line or a chart."""
        t = s["talk"]
        slot = self._slot(s) if t["deck"] else self._plan(s)[1]   # before the talk: line up the slide after the intro
        if slot is None:
            t["offer"], t["queued"] = [], None
            return
        if slot == "twist" and not s["stock"].get("twist"):
            slot = "line"                     # no twists in the file: it's an ordinary text slot
        if slot == "line":
            extras = [k for k in TEXT_EXTRAS if s["stock"].get(k)]
            kinds = ["line", random.choice(extras or ["line"])]
        else:
            kinds = [slot] * CHOICES
        offer = []
        for k in kinds:
            for _ in range(5):                # no two the same
                o = self._make(room, s, k)
                if o not in offer:
                    break
            offer.append(o)
        random.shuffle(offer)
        t["offer"] = offer
        t["queued"] = None

    def _advance_slide(self, room, s, now):
        t = s["talk"]
        q = t["queued"]
        i = q if q is not None and q < len(t["offer"]) else random.randrange(len(t["offer"]))
        t["deck"].append(dict(t["offer"][i], auto=q is None))
        t["marks"].append(len(t["graph"]))
        self._deal(room, s)

    def _start_talk(self, room, s, now):
        t = s["talk"]
        if not t["title"]:
            t["title"] = random.choice(t["choices"])
        if t["title"].get("by") and t["title"]["by"] != t["presenter"] and not self._free(s):
            self._add(s, t["title"]["by"], WRITER_POINTS)
        for c in t["choices"]:                # the titles that weren't picked can turn up for someone else
            if c is not t["title"] and c.get("by"):
                for x in s["titles"]:
                    if x["text"] == c["text"] and x["by"] == c["by"]:
                        x["used"] = False
        t["deck"] = [{"k": "title", "text": t["title"]["text"]}]
        t["marks"] = [0]
        t["start"] = t["lean_at"] = t["sampled"] = now
        s["phase"] = "talk"
        s["until"] = None                     # no clock: the talk ends after the closing slide
        self._log(s, f"{self._name(room, t['presenter'])} presents: {t['title']['text']}", "go")

    # ---- The crowd meter -------------------------------------------------------------------
    def _voters(self, room, s):
        """Who's in the audience: everyone here but the presenter and the assistant (watchers too, not spectators)."""
        t = s["talk"]
        return [pid for pid, p in room.players.items()
                if pid not in (t["presenter"], t["assistant"]) and self.present(room, pid) and not p.get("spectator")
                and (p.get("role") == "player" or not p.get("bot"))]

    def _settle(self, room, s, now):
        """Let every lean drift back towards 0 and work out the meter."""
        t = s["talk"]
        fade = VOTE_DECAY * max(0.0, now - t["lean_at"])
        t["lean_at"] = now
        for pid, v in list(t["lean"].items()):
            t["lean"][pid] = max(0.0, v - fade) if v > 0 else min(0.0, v + fade)
        voters = self._voters(room, s)
        avg = sum(t["lean"].get(p, 0.0) for p in voters) / len(voters) if voters else 0.0
        t["meter"] = round(max(0.0, min(150.0, 50 + 50 * avg)), 1)
        return t["meter"]

    def vote(self, room, s, pid, up, now):
        t = s["talk"]
        if now - s["vote_at"].get(pid, 0) < VOTE_GAP or pid not in self._voters(room, s):
            return None
        s["vote_at"][pid] = now
        self._settle(room, s, now)
        v = t["lean"].get(pid, 0.0) + (VOTE_STEP if up else -VOTE_STEP)
        voters = self._voters(room, s)
        stretch = up and all(t["lean"].get(p, 0.0) >= 0.99 for p in voters if p != pid)   # everyone's at the top
        cap = 2.0 if stretch else max(1.0, t["lean"].get(pid, 0.0))   # past 1 only while the whole crowd is
        t["lean"][pid] = max(-1.0, min(cap, v))
        t["ups" if up else "downs"] += 1
        mine = s.setdefault("thumbs", {}).setdefault(pid, [0, 0])   # for "Biggest fan" / "Toughest crowd"
        mine[0 if up else 1] += 1
        return self._settle(room, s, now)

    # ---- Scoring ---------------------------------------------------------------------------
    def _add(self, s, pid, pts):
        if pts:
            s["scores"][pid] = s["scores"].get(pid, 0) + pts
            s["gained"][pid] = s["gained"].get(pid, 0) + pts

    def _score(self, room, s, now):
        t = s["talk"]
        t["offer"] = []
        g = t["graph"] or [t["meter"]]
        avg = round(sum(g) / len(g), 1)
        free = self._free(s)
        p_pts = 0 if free else round(avg * TALK_POINTS)
        a_pts = round(p_pts * ASSIST_SHARE)
        self._add(s, t["presenter"], p_pts)
        self._add(s, t["assistant"], a_pts)
        per = self._per_slide(t)
        # the intro is left out: the meter always starts at 50 there, so it would be the "tough crowd" every time
        rated = [i for i, v in enumerate(per) if v is not None and i > 0]
        best = max(rated, key=lambda i: per[i]) if len(rated) >= 3 else None
        worst = min(rated, key=lambda i: per[i]) if len(rated) >= 3 else None
        by = t["title"].get("by")
        t["res"] = {"meter": avg, "peak": max(g), "ups": t["ups"], "downs": t["downs"],
                    "presenterPts": p_pts, "assistantPts": a_pts, "seconds": round(now - t["start"]) if t["start"] else 0,
                    # the crowd meter's average while each slide was up, and which slide did best / worst
                    "slides": per, "best": best, "worst": worst if worst != best else None,
                    # who finished this title in prep (None = a stock title), and what they got for it
                    "by": by if by and by != t["presenter"] else None,
                    "writerPts": WRITER_POINTS if by and by != t["presenter"] and not free else 0}
        s["talks"].append({"presenter": t["presenter"], "assistant": t["assistant"], "title": t["title"]["text"],
                           "deck": list(t["deck"]), "graph": list(t["graph"]), "marks": list(t["marks"]),
                           "ti": s["ti"], **t["res"]})
        self._log(s, f"{self._name(room, t['presenter'])}: the crowd meter averaged {avg:.0f} out of 100.", "good")
        if self._voters(room, s):
            s["phase"] = "comment"
            s["until"] = now + COMMENT_SECONDS
        else:
            self._to_review(room, s, now)

    @staticmethod
    def _per_slide(t):
        """The crowd meter's average while each slide was up (None for a slide gone before a sample was taken).
        marks[i] is where slide i starts in the graph (one sample a second)."""
        g, marks, out = t["graph"], t["marks"], []
        for i in range(len(t["deck"])):
            a = marks[i] if i < len(marks) else len(g)
            b = marks[i + 1] if i + 1 < len(marks) else len(g)
            seg = g[a:b]
            out.append(round(sum(seg) / len(seg), 1) if seg else None)
        return out

    def _to_review(self, room, s, now):
        t = s["talk"]
        s["talks"][-1]["comments"] = [{"by": p, "text": c} for p, c in t["comments"].items() if c]
        s["phase"] = "review"
        s["until"] = now + REVIEW_SECONDS

    # ---- Awards ----------------------------------------------------------------------------
    def _start_awards(self, room, s, now):
        if self._free(s):                     # free play: no awards, straight to the talks list
            self._end(room, s)
            return
        here = self._here(room, s)
        presenters = {x["presenter"] for x in s["talks"]}
        s["awards"] = {pid: {"name": "", "to": None} for pid in here if presenters - {pid}}
        if not s["awards"]:
            self._end(room, s)
            return
        s["phase"] = "awards"
        s["until"] = now + AWARD_SECONDS
        self._log(s, "Awards: name an award and give it to the talk you loved most.", "go")

    def _award_todo(self, s, pid):
        a = s["awards"].get(pid)
        return int(bool(a) and not (a["name"] and a["to"]))

    def _give_awards(self, room, s):
        presenters = [x["presenter"] for x in s["talks"]]
        s["given"] = []
        for pid, a in s["awards"].items():
            if not a["to"] and not a["name"]:
                continue                       # didn't hand one out
            to = a["to"] if a["to"] in presenters and a["to"] != pid else None
            if to is None:
                others = [p for p in presenters if p != pid]
                if not others:
                    continue
                to = random.choice(others)
            name = a["name"] or self._stock(s, "award")
            self._add(s, to, AWARD_POINTS)
            s["given"].append({"from": pid, "to": to, "name": name})
        self._end(room, s)

    def _highlights(self, s):
        """End-of-game highlights from what actually happened (the meter, the thumbs, who wrote which title).
        Each is {"label", "who", "detail"}; one only shows when there's something real behind it."""
        talks, out = s["talks"], []
        if not talks:
            return out
        best = max(talks, key=lambda x: x["meter"])
        out.append({"label": "Crowd favourite", "who": best["presenter"],
                    "detail": f"“{best['title']}” averaged {round(best['meter'])}"})
        peak = max(talks, key=lambda x: x["peak"])
        if peak is not best and peak["peak"] > best["meter"] + 5:
            out.append({"label": "Highest peak", "who": peak["presenter"],
                        "detail": f"the meter hit {round(peak['peak'])} during “{peak['title']}”"})
        runs = {}
        for x in talks:
            runs.setdefault(x["assistant"], []).append(x["meter"])
        if len(runs) > 1:
            a = max(runs, key=lambda p: sum(runs[p]) / len(runs[p]))
            n = len(runs[a])
            out.append({"label": "Best behind the scenes", "who": a,
                        "detail": f"the talk{'s' if n > 1 else ''} they ran slides for averaged {round(sum(runs[a]) / n)}"})
        wrote = {}
        for x in talks:
            if x.get("by"):
                wrote.setdefault(x["by"], []).append(x["meter"])
        if wrote:
            w = max(wrote, key=lambda p: (sum(wrote[p]) / len(wrote[p]), len(wrote[p])))
            n = len(wrote[w])
            mine = [x for x in talks if x.get("by") == w]
            out.append({"label": "Best title writer", "who": w,
                        "detail": f"{n} of their titles got picked, averaging {round(sum(wrote[w]) / n)}" if n > 1
                        else f"wrote “{mine[0]['title']}”, which averaged {round(wrote[w][0])}"})
        thumbs = s.get("thumbs") or {}
        fan = max(thumbs, key=lambda p: thumbs[p][0], default=None)
        if fan and thumbs[fan][0] >= 10:
            out.append({"label": "Biggest fan", "who": fan, "detail": f"{thumbs[fan][0]} thumbs up"})
        tough = max(thumbs, key=lambda p: thumbs[p][1], default=None)
        if tough and thumbs[tough][1] >= 10 and tough != fan:
            out.append({"label": "Toughest crowd", "who": tough, "detail": f"{thumbs[tough][1]} thumbs down"})
        long = max(talks, key=lambda x: x.get("seconds", 0))
        if long.get("seconds", 0) >= 90:
            sec = long["seconds"]
            out.append({"label": "Longest talk", "who": long["presenter"],
                        "detail": f"{sec // 60}:{sec % 60:02d} on “{long['title']}”"})
        return out

    def _end(self, room, s):
        s["phase"] = "done"
        s["highlights"] = self._highlights(s)
        if self._free(s):                     # free play: nobody wins, it's the talks that count
            s["winners"] = []
            n = len(s["talks"])
            self.finish(s, None, f"That's free play: {n} talk{'s' if n != 1 else ''} given.", "good")
            return
        ranked = sorted(s["seats"], key=lambda p: -s["scores"].get(p, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [p for p in ranked if s["scores"].get(p, 0) == top]
        s["winners"] = winners
        ns = [self._name(room, p) for p in winners]
        names = ", ".join(ns[:-1]) + " and " + ns[-1] if len(ns) > 1 else "".join(ns)
        self.finish(s, winners[0] if winners else None,
                    f"{names} {'win' if len(winners) > 1 else 'wins'} with {top} points!" if winners else "Game over.")

    def _advance(self, room, s, now):
        ph = s["phase"]
        if ph == "ready":
            self._start_prep(room, s, now)
        elif ph == "prep":
            self._end_prep(room, s)
            self._make_queue(room, s)
            self._next_talk(room, s, now)
        elif ph == "pick":
            self._start_talk(room, s, now)
        elif ph == "talk":
            self._settle(room, s, now)
            self._score(room, s, now)
        elif ph == "comment":
            self._to_review(room, s, now)
        elif ph == "review":
            self._next_talk(room, s, now)
        elif ph == "awards":
            self._give_awards(room, s)

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        changed = False
        for pid, p in room.players.items():
            if p.get("role") == "player" and pid not in s["seats"]:
                self.joined(room, s, pid)
                changed = True
        changed |= self._bots(room, s, now)
        ph = s["phase"]
        done = False
        t = s.get("talk")
        if ph == "prep":
            busy = [pid for pid in s["entries"] if self._todo(s, pid)]
            done = not any(self.present(room, pid) for pid in busy)
        elif ph == "pick":
            if not self.present(room, t["presenter"]):
                self._drop_talk(room, s, now)
                return True
            done = bool(t["title"])
        elif ph == "talk":
            if not self.present(room, t["presenter"]) and len(t["deck"]) <= 1:
                self._drop_talk(room, s, now)         # gone before the first slide: nothing to score
                return True
            done = not self.present(room, t["presenter"])
            if now - t["sampled"] >= SAMPLE_EVERY:
                t["sampled"] = now
                before = t["meter"]
                t["graph"].append(self._settle(room, s, now))
                del t["graph"][:-1800]        # the last 30 minutes of a (very) long talk
                changed |= abs(t["meter"] - before) >= 0.5
        elif ph == "comment":
            voters = [p for p in self._voters(room, s) if not self.is_bot(room, p)]
            done = all(p in t["comments"] for p in voters) and all(p in t["comments"] for p in self._voters(room, s))
        elif ph == "awards":
            done = not any(self._award_todo(s, p) and self.present(room, p) for p in s["awards"])
        if (s["until"] is not None and now >= s["until"]) or done:
            self._advance(room, s, now)
            return True
        return changed

    # ---- Bots ------------------------------------------------------------------------------
    def _bots(self, room, s, now):
        changed = False
        t = s.get("talk")
        key = f"{s['phase']}/{s['ti']}/{len(t['deck']) if t else 0}"
        for pid, p in room.players.items():
            if not p.get("bot") or p.get("role") != "player":
                continue
            ph = s["phase"]
            if ph == "talk" and t and pid in self._voters(room, s):    # the audience taps along all talk long
                if random.random() < 0.5:
                    if self.vote(room, s, pid, random.random() < 0.75, now) is not None:
                        changed = True
                continue
            due = s["bot_due"].get(pid)
            if not due or due[0] != key:
                s["bot_due"][pid] = [key, now + random.uniform(2, 5)]
                continue
            if now < due[1]:
                continue
            act = None
            if ph == "prep" and self._todo(s, pid):
                act = ("fill_for_me", {})
            elif ph == "pick" and t["presenter"] == pid:
                act = ("title", {"i": random.randrange(len(t["choices"]))})
            elif ph in ("pick", "talk") and t["assistant"] == pid and t["queued"] is None and t["offer"]:
                act = ("queue", {"i": random.randrange(len(t["offer"]))})
            elif ph == "talk" and t["presenter"] == pid and now - t["start"] > 3:
                # free play has no set length: a bot wraps up after 6 slides
                wrap = self._free(s) and len(t["deck"]) >= 6 and not t.get("wrap")
                act = ("wrap", {}) if wrap else ("next", {})
            elif ph == "comment" and pid in self._voters(room, s) and pid not in t["comments"]:
                act = ("comment", {"text": self._stock(s, "comment")})
            elif ph == "awards" and self._award_todo(s, pid):
                others = [x["presenter"] for x in s["talks"] if x["presenter"] != pid]
                act = ("award", {"name": self._stock(s, "award"), "to": random.choice(others)}) if others else None
            s["bot_due"][pid] = [key, now + random.uniform(3, 6) if ph == "talk" else float("inf")]
            if act and self.play(room, s, pid, act[0], act[1]) is None:
                changed = True
        return changed

    # ---- Actions ---------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        data = data if isinstance(data, dict) else {}
        ph = s["phase"]
        t = s.get("talk")
        if action in ("fill", "fill_for_me"):
            if ph != "prep":
                return "Writing time is over."
            e = s["entries"].get(pid)
            if not e:
                return "You'll get a talk at the end. Sit back for now."
            if action == "fill_for_me":
                for i in range(BLANKS):
                    if not e["fills"][i]:
                        e["fills"][i] = self._stock(s, "fill")
                e["safe"] = True
                return None
            fills = data.get("fills")
            fills = [clean(x, MAX_FILL) if isinstance(x, str) else "" for x in (fills if isinstance(fills, list) else [])][:BLANKS]
            if not any(fills):
                return "Fill in a blank first (or press Fill the rest for me)."
            e["fills"] = fills + [""] * (BLANKS - len(fills))
            return None
        if action == "swap":
            # prep: swap one title template for another (SWAPS times each), e.g. one you can't think of a fill for
            if ph != "prep":
                return "Writing time is over."
            e = s["entries"].get(pid)
            if not e:
                return "You'll get a talk at the end. Sit back for now."
            try:
                i = int(data.get("i"))
            except (TypeError, ValueError):
                return "Pick a title to swap."
            if not 0 <= i < BLANKS:
                return "Pick a title to swap."
            swaps = e.setdefault("swaps", [0] * BLANKS)
            if swaps[i] >= SWAPS:
                return "You've already swapped that one."
            pool = [b for b in s["stock"]["blank"] if b not in e["blanks"]]
            if not pool:
                return "There are no other titles to swap in."
            e["blanks"][i] = random.choice(pool)
            e["fills"][i] = ""
            e["safe"] = False
            swaps[i] += 1
            return None
        if action == "comment":
            if ph != "comment" or not t:
                return "There's nothing to comment on right now."
            if pid not in self._voters(room, s):
                return "The audience writes the comments."
            t["comments"][pid] = clean(data.get("text"), MAX_COMMENT)    # empty = no comment
            return None
        if action in ("award", "award_for_me"):
            if ph != "awards":
                return "It's not awards time."
            a = s["awards"].get(pid)
            if not a:
                return "Sit back and enjoy the ceremony."
            presenters = [x["presenter"] for x in s["talks"]]
            if action == "award_for_me":
                a["name"] = a["name"] or self._stock(s, "award")
                return None
            if "name" in data:
                a["name"] = clean(data.get("name"), MAX_AWARD)
            if "to" in data:
                to = str(data.get("to") or "")
                if to == pid:
                    return "You can't give yourself an award."
                if to not in presenters:
                    return "Give it to someone who gave a talk."
                a["to"] = to
            return None
        if action == "title":
            if ph != "pick" or not t or t["presenter"] != pid:
                return "It's not your talk to pick."
            try:
                i = int(data.get("i"))
            except (TypeError, ValueError):
                return "Pick a title."
            if not 0 <= i < len(t["choices"]):
                return "Pick a title."
            t["title"] = t["choices"][i]
            return None
        if action == "queue":
            if ph not in ("pick", "talk") or not t or t["assistant"] != pid:
                return "You're not picking the slides for this talk."
            try:
                i = int(data.get("i"))
            except (TypeError, ValueError):
                return "Pick a slide."
            if not 0 <= i < len(t["offer"]):
                return "Pick a slide."
            t["queued"] = i
            return None
        if action == "next":
            if ph != "talk" or not t or t["presenter"] != pid:
                return "It's not your talk."
            if self._slot(s) is None:         # moving on from the closing slide ends the talk
                self._advance(room, s, time.time())
                return None
            self._advance_slide(room, s, time.time())
            return None
        if action == "wrap":
            # free play: the presenter's ready to finish; the assistant's next pick becomes the closing slide
            if ph != "talk" or not t or t["presenter"] != pid:
                return "It's not your talk."
            if not self._free(s):
                return "This talk has a set number of slides."
            if len(t["deck"]) < FREE_MIN_WRAP:
                return f"Give it at least {FREE_MIN_WRAP} slides first."
            if t.get("wrap") or self._slot(s) is None:
                return None
            t["wrap"] = True
            self._deal(room, s)               # swap whatever was lined up for two closing slides
            self._log(s, f"{self._name(room, pid)} is wrapping up.")
            return None
        return "Unknown action."

    def skip(self, room, s):
        self._advance(room, s, time.time())
        return None

    def skip_label(self, room, s):
        return {"prep": "the writing time", "pick": "the title pick", "talk": "the rest of the talk",
                "comment": "the comments", "awards": "the awards"}.get(s.get("phase"), "ahead")

    # ---- Live: thumbs and page voice set-up --------------------------------------------------
    def relay(self, room, pid, data):
        kind = data.get("t")
        if kind == "rtc":
            to = str(data.get("to", ""))
            try:
                size = len(json.dumps(data.get("d")))
            except (TypeError, ValueError):
                return None
            if to == pid or to not in room.players or size > 12000:
                return None
            return {"t": "rtc", "from": pid, "d": data.get("d"), "_to": to}
        if kind == "vote":
            s = room.state
            k = data.get("k")
            if not self.in_game(s) or s.get("phase") != "talk" or not s.get("talk") or k not in ("up", "down"):
                return None
            m = self.vote(room, s, pid, k == "up", time.time())
            if m is None:
                return None
            return {"t": "vote", "k": k, "from": pid, "meter": m}
        return None

    # ---- View ------------------------------------------------------------------------------
    def _slide(self, room, slide):
        """One slide as the page draws it."""
        if not slide:
            return None
        k = slide["k"]
        if k == "photo":
            p = load_pictures().get(slide["pic"]) or {"file": "", "alt": "A photo", "by": ""}
            out = {"k": "photo", "file": p["file"], "alt": p["alt"], "by": p["by"]}
        elif k == "chart":
            out = {"k": "chart", "title": slide["title"], "bars": slide["bars"], "pie": slide["pie"]}
        elif k in ("line", "close", "twist"):
            out = {"k": k, "text": slide["text"]}
        elif k == "quote":
            out = {"k": "quote", "text": slide["text"], "who": slide.get("who", "")}
        else:
            out = {"k": "title", "text": slide["text"]}
        if slide.get("auto"):
            out["auto"] = True
        return out

    def game_view(self, room, s, pid):
        plan = self._plan(s) if s["started"] else make_plan(s["options"].get("length"), s["options"].get("twist"))
        free = self._free(s)
        t = s.get("talk")
        if free and s["started"] and t and s.get("phase") == "talk":
            # free play has no set plan: the dots show the slides so far plus the one coming up
            nxt = self._slot(s)
            plan = [d["k"] for d in t["deck"]] + ([nxt] if nxt else [])
        out = {"deckPlan": plan, "blanks": BLANKS, "maxFill": MAX_FILL, "free": free,
               "swaps": SWAPS, "freeMinWrap": FREE_MIN_WRAP}
        if not s["started"]:
            return out
        now = time.time()
        ph = s["phase"]
        board = [{
            "id": p, "name": self._name(room, p), "score": s["scores"].get(p, 0),
            "online": bool(room.players.get(p, {}).get("sids")) or self.is_bot(room, p),
            "playing": room.players.get(p, {}).get("role") == "player",
            "todo": self._todo(s, p) or (self._award_todo(s, p) if ph == "awards" else 0), "gained": s["gained"].get(p) if ph in ("review", "done") else None,
            "role": ("presenter" if t and t["presenter"] == p else "assistant" if t and t["assistant"] == p else "")
            if ph in ("pick", "talk", "comment", "review") else "",
        } for p in s["seats"]]
        board.sort(key=lambda r: -r["score"])
        out.update({
            "phase": ph, "ti": s["ti"], "of": len(s["queue"]),
            "remaining": max(0.0, round(s["until"] - now, 2)) if ph != "done" and s["until"] is not None else 0,
            "board": board, "winners": s.get("winners", []),
            "writing": sum(1 for p in s["entries"] if self._todo(s, p)) if ph == "prep" else 0,
        })
        if ph == "prep":
            e = s["entries"].get(pid)
            out["mine"] = {"blanks": e["blanks"], "fills": e["fills"], "safe": e["safe"],
                           "swaps": e.get("swaps", [0] * BLANKS)} if e else None
        if ph == "awards":
            a = s["awards"].get(pid)
            out["myAward"] = dict(a) if a else None
            seen = []
            for x in s["talks"]:
                if x["presenter"] != pid and x["presenter"] not in [c["id"] for c in seen]:
                    seen.append({"id": x["presenter"], "name": self._name(room, x["presenter"]), "title": x["title"]})
            out["nominees"] = seen
        if t and ph in ("pick", "talk", "comment", "review"):
            role = "presenter" if pid == t["presenter"] else "assistant" if pid == t["assistant"] else "audience"
            tv = {"presenter": t["presenter"], "presenterName": self._name(room, t["presenter"]),
                  "assistant": t["assistant"], "assistantName": self._name(room, t["assistant"]),
                  "title": t["title"]["text"] if t["title"] else None, "role": role,
                  "n": len(t["deck"]), "slide": self._slide(room, t["deck"][-1]) if t["deck"] else None,
                  "next": self._slot(s) if ph == "talk" else (plan[1] if ph == "pick" else None),
                  "wrap": bool(t.get("wrap")),
                  "meter": t["meter"], "canVote": ph == "talk" and pid in self._voters(room, s),
                  "elapsed": round(now - t["start"], 1) if ph == "talk" and t["start"] else 0}
            if ph == "pick" and role == "presenter":
                tv["choices"] = [c["text"] for c in t["choices"]]
            if role == "assistant" and ph in ("pick", "talk"):
                tv["offer"] = [self._slide(room, o) for o in t["offer"]]
                tv["queued"] = t["queued"]
            if ph == "comment":
                tv["canComment"] = pid in self._voters(room, s)
                tv["myComment"] = t["comments"].get(pid)
                tv["commented"] = sum(1 for p in self._voters(room, s) if p in t["comments"])
                tv["commenters"] = len(self._voters(room, s))
                if tv["canComment"]:
                    # a few stock comments as one-tap chips (the same ones on every refresh of this talk)
                    pool = [c for c in s["stock"].get("comment", []) if "{" not in c]
                    rng = random.Random(f"{pid}/{s['ti']}")
                    tv["suggest"] = rng.sample(pool, min(COMMENT_SUGGEST, len(pool)))
            if ph == "review":
                tv["comments"] = [{"name": self._name(room, p), "text": c} for p, c in t["comments"].items() if c]
                tv["deck"] = [self._slide(room, d) for d in t["deck"]]
                tv["res"] = dict(t["res"], byName=self._name(room, t["res"]["by"]) if t["res"].get("by") else None)
                tv["graph"] = t["graph"]
                tv["marks"] = t["marks"]
            out["talk"] = tv
        if ph == "done":
            out["talks"] = [{**x, "presenterName": self._name(room, x["presenter"]),
                             "byName": self._name(room, x["by"]) if x.get("by") else None,
                             "assistantName": self._name(room, x["assistant"]),
                             "comments": [{"name": self._name(room, c["by"]), "text": c["text"]} for c in x.get("comments", [])],
                             "deck": [self._slide(room, d) for d in x.get("deck", [])]} for x in s["talks"]]
            out["highlights"] = [dict(h, name=self._name(room, h["who"])) for h in s.get("highlights", [])]
            out["given"] = [{"fromName": self._name(room, g["from"]), "to": g["to"], "toName": self._name(room, g["to"]),
                             "name": g["name"], "pts": AWARD_POINTS} for g in s.get("given", [])]
        return out
