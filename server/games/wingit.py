"""ACE Winging It rules for live rooms.

An improv slideshow game. One player gives a talk they have never seen, out loud (on the call, or the page's
own voice chat). The next player round the table is their assistant: every time the presenter moves on, the
assistant has already picked the next slide from three surprises (a stock photo, a line of text, a silly
chart). Everyone else is the audience: they tap reactions while the talk is on, then score the talk and the
slides out of five. Everyone presents once (or twice).

    ready   a few seconds before the game
    prep    (option) everyone writes two talk titles and two text slides for other people's talks
    pick    the presenter picks one of two titles; the assistant lines up the first slide
    talk    the clock runs; the presenter clicks through, the assistant keeps picking what comes next
    rate    the audience scores the talk and the slides
    review  the marks and points for that talk, then the next presenter

The presenter never sees the next slide before it lands. Titles and text slides that players wrote are used
before the stock ones in party/wingit/slides.txt. Photos are the CC BY photos of ACE Out of Context
(party/context/pictures.json, files in party/context/pictures/). Reactions arrive as quick live messages
(relay), and so does the optional page voice (WebRTC set-up only; the server never carries voice).
"""
import json
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir
from .filecache import by_mtime

SLIDES_TXT = os.path.join(game_dir("wingit"), "slides.txt")
PICTURES_JSON = os.path.join(game_dir("context"), "pictures.json")
READY_SECONDS = 5
PREP_SECONDS = 90
PICK_SECONDS = 15
RATE_SECONDS = 25
REVIEW_SECONDS = 10
MAX_SLIDES = 12               # the title slide plus 11
MIN_SLIDES_TO_FINISH = 3      # the presenter may wrap up early after this many slides
MAX_TITLE = 80
MAX_LINE = 60
PER_TITLE = 2                 # titles and lines each player writes in the prep phase
PER_LINE = 2
TALK_POINTS = 200             # presenter: times the average talk score (1-5)
SLIDE_POINTS = 120            # assistant: times the average slides score (1-5)
REACT_POINTS = 5              # presenter: per audience reaction, up to REACT_CAP reactions
REACT_CAP = 60
WRITER_POINTS = 50            # someone's title was picked, or their text slide was shown
REACT_GAP = 0.3               # seconds between counted reactions from one person
REACTIONS = ("clap", "laugh", "wow", "huh")

PROMPTS = {
    "title": "Write a talk title. Someone else will have to give this talk, with no notes.",
    "title_eg": "e.g. Why I Was Asked to Leave the Bunnings Sausage Sizzle",
    "line": "Write a text slide. It will pop up in the middle of someone's talk.",
    "line_eg": "e.g. And that's when the police arrived",
}


@by_mtime(SLIDES_TXT)
def load_bank():
    """slides.txt: [title], [line] and [chart] sections, one per line."""
    out = {"title": [], "line": [], "chart": []}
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


def clean(text, limit):
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


class WingingIt(SeatedGame):
    id = "wingit"
    name = "ACE Winging It"
    min_players = 3
    max_players = 8
    late_join = True              # sit down mid-game: you join the audience and get a talk at the end
    bots = True
    lobby_text = "Take a seat to play. Give a talk you've never seen while a friend picks your slides."
    options = {
        "time": [("90", "90 second talks"), ("60", "60 seconds"), ("120", "2 minutes"), ("150", "2 and a half minutes")],
        "talks": [("1", "Everyone presents once"), ("2", "Everyone presents twice")],
        "write": [("on", "Everyone writes titles and slides first"), ("off", "Stock titles and slides only")],
    }

    # ---- Game flow -------------------------------------------------------------------------
    def begin(self, room, s):
        bank = load_bank()
        if not bank["title"] or not bank["line"] or not bank["chart"]:
            return "The slides file is missing (party/wingit/slides.txt)."
        pics = list(load_pictures())
        if len(pics) < 3:
            return "The photos are missing (party/context/pictures.json)."
        stock = {k: list(v) for k, v in bank.items()}
        for v in stock.values():
            random.shuffle(v)
        random.shuffle(pics)
        s.update({
            "limit": int(s["options"]["time"]), "write": s["options"]["write"] == "on",
            "scores": {pid: 0 for pid in s["seats"]}, "gained": {},
            "phase": "ready", "until": time.time() + READY_SECONDS,
            "stock": stock, "pics": pics, "used": {"title": 0, "line": 0, "chart": 0, "pic": 0},
            "titles": [], "lines": [],        # players' own: {"text", "by", "used"}
            "entries": {}, "queue": [], "ti": -1, "talk": None, "talks": [], "bot_due": {}, "react_at": {},
        })
        self._log(s, "ACE Winging It: everyone gives a talk they've never seen. Your assistant picks the slides.", "go")
        return None

    def joined(self, room, s, pid):
        if self.in_game(s) and pid not in s["seats"]:
            s["seats"].append(pid)
            s["scores"].setdefault(pid, 0)
            if s["queue"]:
                s["queue"].append(pid)
            if s["phase"] == "prep":          # still writing time: they write too, and get a talk like everyone else
                s["entries"].setdefault(pid, {"titles": [], "lines": [], "safe": False})
                self._log(s, f"{room.players[pid]['name']} joined. Write your titles and slides with everyone else.")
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

    def _stock(self, s, kind):
        pool = s["stock"][kind]
        i = s["used"][kind] % len(pool)
        s["used"][kind] += 1
        if s["used"][kind] % len(pool) == 0:
            random.shuffle(pool)
        return pool[i]

    def _start_prep(self, room, s, now):
        s["entries"] = {pid: {"titles": [], "lines": [], "safe": False} for pid in self._here(room, s)}
        s["phase"] = "prep"
        s["until"] = now + PREP_SECONDS
        self._log(s, "Write two talk titles and two text slides. Someone else has to use them.", "go")

    def _end_prep(self, room, s):
        for pid, e in s["entries"].items():
            for t in e["titles"]:
                s["titles"].append({"text": t, "by": pid, "used": False})
            for t in e["lines"]:
                s["lines"].append({"text": t, "by": pid, "used": False})
        random.shuffle(s["titles"])
        random.shuffle(s["lines"])
        s["entries"] = {}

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
                self._end(room, s)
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
                     "title": None, "deck": [], "offer": [], "queued": None, "reacts": {k: 0 for k in REACTIONS},
                     "rates": {}, "start": 0, "res": None}
        s["gained"] = {}
        self._deal(room, s)
        s["phase"] = "pick"
        s["until"] = now + PICK_SECONDS
        t = s["talk"]
        self._log(s, f"Talk {s['ti'] + 1} of {len(s['queue'])}: {self._name(room, pres)} presents, "
                     f"{self._name(room, t['assistant'])} picks the slides.", "go")

    def _assistant(self, room, s, pres):
        """The next player round the table who's here (people before bots when the presenter is a person)."""
        here = self._here(room, s)
        ring = s["seats"][s["seats"].index(pres) + 1:] + s["seats"][:s["seats"].index(pres)]
        ring = [p for p in ring if p in here]
        # people take turns assisting: count how often each has done it so far
        done = {}
        for t in s["talks"]:
            done[t["assistant"]] = done.get(t["assistant"], 0) + 1
        people = [p for p in ring if not self.is_bot(room, p)]
        pool = people if people and not self.is_bot(room, pres) else ring
        least = min(done.get(p, 0) for p in pool)
        return next(p for p in pool if done.get(p, 0) == least)

    def _titles(self, room, s, pres):
        """Two titles for the presenter: players' own (not theirs) first, then stock."""
        out = []
        for t in s["titles"]:
            if not t["used"] and t["by"] != pres and len(out) < 2:
                t["used"] = True
                out.append({"text": t["text"], "by": t["by"]})
        while len(out) < 2:
            text = self._fill(room, self._stock(s, "title"), pres)
            if all(o["text"] != text for o in out):
                out.append({"text": text, "by": None})
        return out

    # ---- Slides ----------------------------------------------------------------------------
    def _line(self, room, s):
        t = s["talk"]
        for ln in s["lines"]:
            if not ln["used"] and ln["by"] != t["presenter"]:
                ln["used"] = True
                return {"k": "line", "text": ln["text"], "by": ln["by"]}
        return {"k": "line", "text": self._fill(room, self._stock(s, "line"), t["presenter"]), "by": None}

    def _photo(self, s):
        pics = s["pics"]
        pid = pics[s["used"]["pic"] % len(pics)]
        s["used"]["pic"] += 1
        return {"k": "photo", "pic": pid}

    def _chart(self, s):
        c = self._stock(s, "chart")
        return {"k": "chart", "title": c["title"], "bars": [list(b) for b in c["bars"]], "pie": c["pie"]}

    def _deal(self, room, s):
        """Three surprises for the assistant to choose the next slide from: one of each kind."""
        t = s["talk"]
        offer = [self._photo(s), self._line(room, s), self._chart(s)]
        random.shuffle(offer)
        for o in t["offer"]:                  # a text slide someone wrote that wasn't picked goes back in the pile
            if o["k"] == "line" and o.get("by"):
                for ln in s["lines"]:
                    if ln["text"] == o["text"] and ln["by"] == o["by"]:
                        ln["used"] = False
        t["offer"] = offer
        t["queued"] = None

    def _advance_slide(self, room, s):
        t = s["talk"]
        q = t["queued"]
        i = q if q is not None else random.randrange(len(t["offer"]))
        slide = dict(t["offer"].pop(i), auto=q is None)    # the rest go back (a written line can turn up again)
        t["deck"].append(slide)
        if slide["k"] == "line" and slide.get("by") and slide["by"] != t["presenter"]:
            self._add(s, slide["by"], WRITER_POINTS)
        self._deal(room, s)

    def _start_talk(self, room, s, now):
        t = s["talk"]
        if not t["title"]:
            t["title"] = random.choice(t["choices"])
        if t["title"].get("by") and t["title"]["by"] != t["presenter"]:
            self._add(s, t["title"]["by"], WRITER_POINTS)
        for c in t["choices"]:                # the title that wasn't picked can turn up for someone else
            if c is not t["title"] and c.get("by"):
                for x in s["titles"]:
                    if x["text"] == c["text"] and x["by"] == c["by"]:
                        x["used"] = False
        t["deck"] = [{"k": "title", "text": t["title"]["text"]}]
        t["start"] = now
        s["phase"] = "talk"
        s["until"] = now + s["limit"]
        self._log(s, f"{self._name(room, t['presenter'])} presents: {t['title']['text']}", "go")

    def _raters(self, room, s):
        """Who scores this talk: everyone here but the presenter and the assistant (watchers too, not spectators)."""
        t = s["talk"]
        return [pid for pid, p in room.players.items()
                if pid not in (t["presenter"], t["assistant"]) and self.present(room, pid) and not p.get("spectator")
                and (p.get("role") == "player" or not p.get("bot"))]

    def _to_rate(self, room, s, now):
        for o in s["talk"]["offer"]:          # a written text slide still on offer at the end can turn up in a later talk
            if o["k"] == "line" and o.get("by"):
                for ln in s["lines"]:
                    if ln["text"] == o["text"] and ln["by"] == o["by"]:
                        ln["used"] = False
        s["talk"]["offer"] = []
        if self._raters(room, s):
            s["phase"] = "rate"
            s["until"] = now + RATE_SECONDS
            self._log(s, "Thank you for coming to the talk. Audience: score it.")
        else:
            self._score(room, s, now)

    def _add(self, s, pid, pts):
        if pts:
            s["scores"][pid] = s["scores"].get(pid, 0) + pts
            s["gained"][pid] = s["gained"].get(pid, 0) + pts

    def _score(self, room, s, now):
        t = s["talk"]
        talk = [r["talk"] for r in t["rates"].values() if r.get("talk")]
        slides = [r["slides"] for r in t["rates"].values() if r.get("slides")]
        avg_t = round(sum(talk) / len(talk), 2) if talk else None
        avg_s = round(sum(slides) / len(slides), 2) if slides else None
        reacts = sum(t["reacts"].values())
        p_pts = round((avg_t or 0) * TALK_POINTS) + REACT_POINTS * min(reacts, REACT_CAP)
        a_pts = round((avg_s or 0) * SLIDE_POINTS)
        self._add(s, t["presenter"], p_pts)
        self._add(s, t["assistant"], a_pts)
        t["res"] = {"talk": avg_t, "slides": avg_s, "nTalk": len(talk), "nSlides": len(slides), "reacts": reacts,
                    "presenterPts": p_pts, "assistantPts": a_pts}
        s["talks"].append({"presenter": t["presenter"], "assistant": t["assistant"], "title": t["title"]["text"],
                           "slides": len(t["deck"]), "reacts": dict(t["reacts"]), "deck": list(t["deck"]),
                           "ti": s["ti"], **t["res"]})
        what = f"{avg_t:.1f}/5 for the talk" if avg_t is not None else "no marks for the talk"
        self._log(s, f"{self._name(room, t['presenter'])}: {what}, {reacts} reaction{'s' if reacts != 1 else ''}.", "good")
        s["phase"] = "review"
        s["until"] = now + REVIEW_SECONDS

    def _end(self, room, s):
        s["phase"] = "done"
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
            if s["write"]:
                self._start_prep(room, s, now)
            else:
                self._make_queue(room, s)
                self._next_talk(room, s, now)
        elif ph == "prep":
            self._end_prep(room, s)
            self._make_queue(room, s)
            self._next_talk(room, s, now)
        elif ph == "pick":
            self._start_talk(room, s, now)
        elif ph == "talk":
            self._to_rate(room, s, now)
        elif ph == "rate":
            self._score(room, s, now)
        elif ph == "review":
            self._next_talk(room, s, now)

    def _todo(self, s, pid):
        if s["phase"] == "prep":
            e = s["entries"].get(pid)
            return int(bool(e) and (len(e["titles"]) < PER_TITLE or len(e["lines"]) < PER_LINE))
        return 0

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
            done = bool(t["title"]) or not self.present(room, t["presenter"])
        elif ph == "talk":
            done = not self.present(room, t["presenter"])
        elif ph == "rate":
            raters = self._raters(room, s)
            done = bool(raters) and all(t["rates"].get(r, {}).get("talk") and t["rates"].get(r, {}).get("slides")
                                        for r in raters)
        if now >= s["until"] or done:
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
            due = s["bot_due"].get(pid)
            if not due or due[0] != key:
                s["bot_due"][pid] = [key, now + random.uniform(2, 5)]
                continue
            if now < due[1]:
                continue
            ph = s["phase"]
            again = float("inf")
            act = None
            if ph == "prep" and self._todo(s, pid):
                act = ("pick_for_me", {})
            elif ph == "pick" and t["presenter"] == pid:
                act = ("title", {"i": random.randrange(len(t["choices"]))})
            elif ph == "talk" and t["assistant"] == pid and t["queued"] is None:
                act = ("queue", {"i": random.randrange(len(t["offer"]))})
            elif ph == "talk" and t["presenter"] == pid:
                if now - t["start"] > 4:
                    act = ("finish", {}) if len(t["deck"]) >= 6 else ("next", {})
                again = now + random.uniform(4, 8)
            elif ph == "rate" and pid in self._raters(room, s):
                act = ("rate", {"talk": random.randint(2, 5), "slides": random.randint(2, 5)})
            s["bot_due"][pid] = [key, again]
            if act and self.play(room, s, pid, act[0], act[1]) is None:
                changed = True
        return changed

    # ---- Actions ---------------------------------------------------------------------------
    def play(self, room, s, pid, action, data):
        data = data if isinstance(data, dict) else {}
        ph = s["phase"]
        t = s.get("talk")
        if action in ("write", "pick_for_me"):
            if ph != "prep":
                return "Writing time is over."
            e = s["entries"].get(pid)
            if not e:
                return "You'll get a talk at the end. Sit back for now."
            if action == "pick_for_me":
                while len(e["titles"]) < PER_TITLE:
                    e["titles"].append(self._fill(room, self._stock(s, "title"), pid))
                while len(e["lines"]) < PER_LINE:
                    e["lines"].append(self._stock(s, "line"))
                e["safe"] = True
                return None
            titles, lines = data.get("titles"), data.get("lines")
            titles = [clean(x, MAX_TITLE) for x in (titles if isinstance(titles, list) else [])[:PER_TITLE] if isinstance(x, str)]
            lines = [clean(x, MAX_LINE) for x in (lines if isinstance(lines, list) else [])[:PER_LINE] if isinstance(x, str)]
            titles, lines = [x for x in titles if x], [x for x in lines if x]
            if not titles and not lines:
                return "Write something first (or press Fill the rest for me)."
            e["titles"], e["lines"] = titles, lines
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
        if action in ("next", "finish"):
            if ph != "talk" or not t or t["presenter"] != pid:
                return "It's not your talk."
            if action == "finish":
                if len(t["deck"]) < MIN_SLIDES_TO_FINISH:
                    return "Show a couple of slides first."
                s["until"] = time.time()
                return None
            if len(t["deck"]) >= MAX_SLIDES:
                return "That was the last slide. Wrap it up!"
            self._advance_slide(room, s)
            return None
        if action == "rate":
            if ph != "rate" or not t:
                return "There's nothing to score right now."
            if pid not in self._raters(room, s):
                return "You can't score a talk you were part of."
            r = t["rates"].setdefault(pid, {})
            for k in ("talk", "slides"):
                if k in data:
                    try:
                        v = int(data.get(k))
                    except (TypeError, ValueError):
                        return "Scores go from 1 to 5."
                    if not 1 <= v <= 5:
                        return "Scores go from 1 to 5."
                    r[k] = v
            return None
        return "Unknown action."

    def skip(self, room, s):
        self._advance(room, s, time.time())
        return None

    def skip_label(self, room, s):
        return {"prep": "the writing time", "pick": "the title pick", "talk": "the rest of the talk",
                "rate": "the scoring"}.get(s.get("phase"), "ahead")

    # ---- Live: reactions and page voice set-up ----------------------------------------------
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
        if kind == "react":
            s = room.state
            t = s.get("talk")
            k = data.get("k")
            if not self.in_game(s) or s.get("phase") != "talk" or not t or k not in REACTIONS or pid == t["presenter"]:
                return None
            now = time.time()
            if now - s["react_at"].get(pid, 0) < REACT_GAP:
                return None
            s["react_at"][pid] = now
            t["reacts"][k] += 1
            return {"t": "react", "k": k, "from": pid}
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
        elif k == "line":
            out = {"k": "line", "text": slide["text"], "by": self._name(room, slide["by"]) if slide.get("by") else ""}
        elif k == "chart":
            out = {"k": "chart", "title": slide["title"], "bars": slide["bars"], "pie": slide["pie"]}
        else:
            out = {"k": "title", "text": slide["text"]}
        if slide.get("auto"):
            out["auto"] = True
        return out

    def game_view(self, room, s, pid):
        out = {"prompts": PROMPTS, "perTitle": PER_TITLE, "perLine": PER_LINE, "reactions": list(REACTIONS),
               "maxSlides": MAX_SLIDES, "minFinish": MIN_SLIDES_TO_FINISH}
        if not s["started"]:
            return out
        now = time.time()
        ph = s["phase"]
        t = s.get("talk")
        board = [{
            "id": p, "name": self._name(room, p), "score": s["scores"].get(p, 0),
            "online": bool(room.players.get(p, {}).get("sids")) or self.is_bot(room, p),
            "playing": room.players.get(p, {}).get("role") == "player",
            "todo": self._todo(s, p), "gained": s["gained"].get(p) if ph in ("review", "done") else None,
            "role": ("presenter" if t and t["presenter"] == p else "assistant" if t and t["assistant"] == p else "")
            if ph in ("pick", "talk", "rate", "review") else "",
        } for p in s["seats"]]
        board.sort(key=lambda r: -r["score"])
        out.update({
            "phase": ph, "ti": s["ti"], "of": len(s["queue"]), "limit": s["limit"],
            "remaining": max(0.0, round(s["until"] - now, 2)) if ph != "done" else 0,
            "board": board, "winners": s.get("winners", []),
            "writing": sum(1 for p in s["entries"] if self._todo(s, p)) if ph == "prep" else 0,
        })
        if ph == "prep":
            e = s["entries"].get(pid)
            out["mine"] = {"titles": e["titles"], "lines": e["lines"], "safe": e["safe"]} if e else None
        if t and ph in ("pick", "talk", "rate", "review"):
            role = "presenter" if pid == t["presenter"] else "assistant" if pid == t["assistant"] else "audience"
            tv = {"presenter": t["presenter"], "presenterName": self._name(room, t["presenter"]),
                  "assistant": t["assistant"], "assistantName": self._name(room, t["assistant"]),
                  "title": t["title"]["text"] if t["title"] else None, "role": role,
                  "n": len(t["deck"]), "slide": self._slide(room, t["deck"][-1]) if t["deck"] else None}
            if ph == "pick" and role == "presenter":
                tv["choices"] = [c["text"] for c in t["choices"]]
            if role == "assistant" and ph in ("pick", "talk"):
                tv["offer"] = [self._slide(room, o) for o in t["offer"]]
                tv["queued"] = t["queued"]
            if ph == "rate":
                tv["myRate"] = t["rates"].get(pid, {})
                tv["canRate"] = pid in self._raters(room, s)
                raters = self._raters(room, s)
                tv["rated"] = sum(1 for r in raters if t["rates"].get(r, {}).get("talk") and t["rates"].get(r, {}).get("slides"))
                tv["raters"] = len(raters)
            if ph in ("rate", "review"):
                tv["deck"] = [self._slide(room, d) for d in t["deck"]]
            if ph == "review":
                tv["res"] = t["res"]
                tv["reacts"] = t["reacts"]
            out["talk"] = tv
        if ph == "done":
            out["talks"] = [{**x, "presenterName": self._name(room, x["presenter"]),
                             "assistantName": self._name(room, x["assistant"]),
                             "deck": [self._slide(room, d) for d in x.get("deck", [])]} for x in s["talks"]]
        return out
