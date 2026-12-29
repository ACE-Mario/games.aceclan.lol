"""ACE Kangaroo Court rules for live rooms.

A party courtroom for 3 to 10 people. Each case hands out roles, which turn round the table from case to case:

    judge        runs the trial: rules on objections, nods at good points, bangs the gavel, gives the verdict
    prosecution  wants the defendant (a made-up character from the case) found guilty
    defence      wants them found not guilty
    witness      everyone else gets a witness card from the case (who they are, what they saw) and a secret agenda;
                 they improvise when a lawyer calls them to the stand
    jury         anyone left over, plus everyone watching: votes before the judge decides

Both lawyers hold a hand of evidence cards (mostly absurd, a few from the case) and one blank card they can write
themselves. A trial runs: opening statements, then turns where each lawyer presents a card (it goes up on the court
screen as an exhibit) and argues for it, calling witnesses if they like; the other lawyer can shout Objection! (two
tokens each; a sustained objection strikes the exhibit and ends the turn); then closing statements, the jury vote
and the judge's verdict and sentence.

Two room options add to that:
    twists  (on by default) halfway through the evidence turns the court stops for BREAKING NEWS: a twist from the
            case (or a general one) becomes a new known fact, and both lawyers get a fresh blank card to answer it
    dock    "Put a player in the dock": the defendant takes the name of someone at the table (one of the jury or
            witnesses), everywhere in the case file, so the court tries one of your friends

Talking is by voice (the court voice on the page, a plain group call). Only bots "type": their lines pop up over
their heads. Everyone who isn't arguing has something to do too: the crowd buttons (gasp, laugh, clap, boo) play
for the whole room and count towards the Crowd favourite, the jury picks who argued best, and whoever is on the
floor or the stand can open a "Stuck?" card of lines and questions to try (from the `prompts` in cases.json).

Points: winning side's lawyer 3, each judge's nod 1, a sustained objection 1, a witness whose secret side wins 2,
each juror who called it right 1, the judge's Star of the trial 2, the judge 2 when the verdict matches the jury,
the jury's favourite 1 and the Crowd favourite (most laughs and claps on the floor) 1.

Cases, evidence, sentences, witness agendas and the bots' lines come from party/court/cases.json (format: CASES.md).
"""
import json
import math
import os
import random
import re
import time

from .base import SeatedGame
from .util import clean          # typed text on one line, trimmed to a limit
from .paths import game_dir
from .filecache import by_mtime

CASES_JSON = os.path.join(game_dir("court"), "cases.json")

HAND = 6                      # evidence cards a lawyer is dealt (case cards first, then generic ones)
BLANKS = 1                    # blank cards a lawyer can write
OBJECTIONS = 2                # objection tokens per lawyer per case
NODS_MAX = 3                  # judge's "good point" nods a lawyer can collect per case
MAX_SAY = 140
HUSH = 5.0      # seconds of silence after the judge calls Order! (court voice mutes everyone but the judge)
MAX_SIGN = 40   # a juror's sign: a few words in big marker
SIGN_GAP = 10.0 # seconds between signs from one person
SIGN_PHASES = ("opening", "turn", "closing", "objection", "twist", "deliberate", "verdict")
BOT_SIGNS = ("GUILTY!!", "FREE THEM", "Objection?!", "BOO", "10/10 argument", "I'm confused", "Show the evidence again", "Nice hat", "Lies!", "Is it lunch yet", "Wow.", "Hang on...")
# courtroom powers (all on the in-game proximity voice: a stunned person's mic goes quiet for everyone)
STUN = {"gavel": 3.0, "gavel_hard": 6.0, "baton": 4.0, "ball": 1.5}
GAPS = {"bonk": 3.0, "baton": 5.0, "cuffs": 8.0, "wand": 12.0, "throw": 2.0, "lean": 0.5}
BALLS = 3                      # paper balls each person gets per case
CUFFS = 20.0                   # seconds in cuffs: no throwing, signs, desk lights or evidence
JOEY_MAX = 75.0                # the wand wears off by itself after this, in case nobody undoes it
PRESS_PER_CASE = 1             # STOP THE PRESS! front pages a journalist may print per case
PRESS_SHOW = 9.0               # seconds the front page fills every screen
MAX_HEADLINE = 70
MAX_STROKES = 160              # per drawn panel (signs and front pages)
MAX_POINTS = 14000             # numbers per drawn panel
HANDS = ("throw", "sign", "lean", "present", "write", "press")   # what cuffs stop
BOT_HEADLINES = ("{defendant} DENIES EVERYTHING", "SHOCK NEW EVIDENCE IN {defendant} CASE", "WITNESS: \u201cI KNOW WHAT I SAW\u201d",
                 "COURT RUNS OUT OF BISCUITS", "JUDGE'S WIG: REAL OR NOT?", "{defendant} SEEN NEAR THE SCENE", "LAWYERS CAUGHT ARGUING (AGAIN)")
BOT_SAY = 220   # bot lines fill in the charge, so they may run a little longer than a typed line
MAX_TITLE = 60
MAX_NOTE = 90
SAY_GAP = 1.2                 # seconds between typed lines from one person
GAVEL_GAP = 1.5
SENTENCE_CHOICES = 3
# crowd reactions: anyone in court (gallery too) can gasp, laugh, clap or boo; every screen plays it over the
# person, and laughs + claps while a lawyer has the floor count towards that case's Crowd favourite
REACTIONS = ("gasp", "laugh", "clap", "boo")
REACT_GAP = 1.5               # seconds between reactions from one person
REACT_PHASES = ("opening", "turn", "closing", "objection", "twist", "deliberate", "verdict", "ruling")
CROWD_MIN = 3                 # laughs + claps a lawyer needs before they can be the Crowd favourite
CROWD_EACH = 3                # reactions one person can add to the tally per statement or turn (spam still plays, it just doesn't count)
CROWD_POINTS = 1
FAV_POINTS = 1                # the jury's favourite: the person most jurors picked as best in court
PROMPTS_SENT = 4              # "Stuck?" lines sent to whoever needs them (they flick through them on the page)
TWIST_SECONDS = 10            # how long the court stops for BREAKING NEWS before the trial carries on
TWIST_BLANKS = 1              # fresh blank cards each lawyer gets when a twist lands
MAX_TWIST_TITLE = 60
MAX_TWIST_TEXT = 140
# the ACE members every case is written about (CASES.md): put_in_dock also swaps a member name inside a longer
# defendant name, so "Uncle Martin" in the dock renames the plain "Martin" in his facts too
MEMBERS = ("Martin", "Clammy", "William", "Declan", "Christian", "Bilal", "Carlin", "Dante", "Daniel")

PACES = {                     # seconds for each part
    "normal": {"intro": 14, "prep": 40, "opening": 40, "turn": 60, "closing": 35, "objection": 20, "deliberate": 25,
               "verdict": 45, "ruling": 13},
    "quick": {"intro": 11, "prep": 25, "opening": 25, "turn": 40, "closing": 25, "objection": 15, "deliberate": 18,
              "verdict": 30, "ruling": 11},
    "long": {"intro": 16, "prep": 60, "opening": 60, "turn": 90, "closing": 50, "objection": 25, "deliberate": 30,
             "verdict": 60, "ruling": 14},
}
WIN_POINTS = 3
NOD_POINTS = 1
SUSTAIN_POINTS = 1
WITNESS_POINTS = 2
JUROR_POINTS = 1
STAR_POINTS = 2
JUDGE_POINTS = 2

SIDES = ("prosecution", "defence")
HATS = ("none", "cap", "beanie", "bucket", "top", "crown", "hardhat", "chef", "cowboy")
FALLBACK = {
    "cases": [{
        "id": "missing-file", "title": "The Case of the Missing Case File", "charge": "Losing every case file",
        "defendant": {"name": "The Clerk", "blurb": "Has one job.", "look": {"body": "#6b5b95"}},
        "facts": ["The cases file couldn't be read.", "Nobody admits to touching it."], "witnesses": [],
        "evidence": {"prosecution": [], "defence": []}, "sentences": [],
    }],
    "evidence": [{"title": "An empty folder", "note": "Very empty.", "icon": "file-text"}] * 12,
    "sentences": ["Write the cases file again, by hand"], "agendas": [{"text": "Tell the truth.", "side": ""}],
    "objections": ["Objection!"], "bot": {},
    "twists": [{"title": "New evidence", "text": "A surprise new witness has come forward. Nobody knows what they saw."}],
}


def _twist(t):
    """One twist from cases.json, trimmed: {"title": headline, "text": what changed}. None if it's unusable."""
    if not isinstance(t, dict):
        return None
    title, text = clean(t.get("title"), MAX_TWIST_TITLE), clean(t.get("text"), MAX_TWIST_TEXT)
    return {"title": title, "text": text} if title and text else None


def put_in_dock(case, new_name):
    """A copy of a case with the defendant renamed everywhere (title, charge, facts, witness cards, evidence, twists,
    sentences). Whole words only, so "Martin's ute" becomes "Bob's ute" but "Martini" stays a drink."""
    old = case["defendant"]["name"]
    # the full name, plus an ACE member's name inside it ("Martin" in "Uncle Martin") unless a witness shares it
    names = [old] + [m for m in MEMBERS if m != old and re.search(r"\b" + m + r"\b", old)
                     and not any(m in (w.get("name") or "") for w in case.get("witnesses") or [])]
    pat = re.compile(r"\b(?:" + "|".join(re.escape(x) for x in sorted(names, key=len, reverse=True)) + r")\b")

    def swap(v):
        if isinstance(v, str):
            return pat.sub(new_name, v)
        if isinstance(v, list):
            return [swap(x) for x in v]
        if isinstance(v, dict):
            return {k: (v[k] if k in ("id", "icon", "look") else swap(v[k])) for k in v}
        return v
    out = swap(case)
    out["defendant"] = dict(out["defendant"], name=new_name)
    return out


def _wobble(pts, amt=6):
    """A hand-drawn line: every point nudged a little."""
    return [max(0, min(1000, int(v + random.uniform(-amt, amt)))) for v in pts]


def _ring(cx, cy, r, n=18, ry=None):
    ry = r if ry is None else ry
    out = []
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        out += [cx + r * math.cos(a), cy + ry * math.sin(a)]
    return out


def bot_doodle(kind):
    """A bot journalist's front page panel: a quick felt-pen sketch (a stick figure, the scene, a shocked face)
    rather than an empty "no photo" box. Strokes in the pad's format (1000 x 750 page)."""
    ink, red, blue = "#16161c", "#c0392b", "#2e86de"
    x = random.randint(400, 600)
    if kind == 0:      # the defendant, caught: a stick figure, a speech bubble, motion lines
        out = [{"c": ink, "w": 14, "p": _wobble(_ring(x, 250, 70))},
               {"c": ink, "w": 14, "p": _wobble([x, 320, x, 520])},
               {"c": ink, "w": 14, "p": _wobble([x - 120, 400, x, 380, x + 120, 330])},
               {"c": ink, "w": 14, "p": _wobble([x - 90, 680, x, 520, x + 90, 680])},
               {"c": ink, "w": 10, "p": _wobble([x - 25, 235, x - 25, 245])}, {"c": ink, "w": 10, "p": _wobble([x + 25, 235, x + 25, 245])},
               {"c": ink, "w": 8, "p": _wobble(_ring(x - 30, 290, 18, 10, 8))}]
        out += [{"c": blue, "w": 8, "p": _wobble([x + 170 + i * 30, 300 + i * 70, x + 240 + i * 30, 300 + i * 70])} for i in range(3)]
        return out
    if kind == 1:      # our source: a figure in sunglasses behind a lamp post
        return [{"c": ink, "w": 14, "p": _wobble(_ring(x, 260, 80))},
                {"c": ink, "w": 22, "p": _wobble([x - 60, 245, x - 10, 245])}, {"c": ink, "w": 22, "p": _wobble([x + 10, 245, x + 60, 245])},
                {"c": ink, "w": 12, "p": _wobble([x - 75, 200, x + 75, 200, x + 40, 150, x - 40, 150, x - 75, 200])},
                {"c": ink, "w": 14, "p": _wobble([x - 120, 700, x - 90, 400, x + 90, 400, x + 120, 700])},
                {"c": "#555555", "w": 18, "p": _wobble([x + 220, 700, x + 220, 160], 3)},
                {"c": "#f1c40f", "w": 64, "p": [x + 220, 140]},
                {"c": ink, "w": 8, "p": _wobble([x - 30, 310, x + 30, 310])}]
    # shocking: a big face, mouth wide open, sweat and exclamation marks
    return [{"c": ink, "w": 14, "p": _wobble(_ring(x, 380, 210, 22, 230))},
            {"c": ink, "w": 12, "p": _wobble(_ring(x - 75, 320, 30, 10))}, {"c": ink, "w": 12, "p": _wobble(_ring(x + 75, 320, 30, 10))},
            {"c": ink, "w": 12, "p": _wobble([x - 120, 250, x - 40, 270])}, {"c": ink, "w": 12, "p": _wobble([x + 40, 270, x + 120, 250])},
            {"c": red, "w": 14, "p": _wobble(_ring(x, 470, 60, 14, 75))},
            {"c": blue, "w": 10, "p": _wobble([x + 200, 260, x + 215, 300, x + 200, 320, x + 185, 300, x + 200, 260], 2)},
            {"c": red, "w": 16, "p": _wobble([x - 330, 150, x - 330, 380], 3)}, {"c": red, "w": 20, "p": [x - 330, 450]},
            {"c": red, "w": 16, "p": _wobble([x + 330, 150, x + 330, 380], 3)}, {"c": red, "w": 20, "p": [x + 330, 450]}]


def drawing(strokes):
    """A pad drawing from a browser (strokes of { c, w, p } on a 1000 x 750 page), checked and trimmed; None if empty."""
    if not isinstance(strokes, list):
        return None
    out, total = [], 0
    for st in strokes[:MAX_STROKES]:
        if not isinstance(st, dict):
            continue
        c = str(st.get("c") or "")
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", c):
            continue
        p = st.get("p")
        if not isinstance(p, list) or not p or len(p) % 2:
            continue
        try:
            pts = [max(0, min(1000, int(v))) for v in p[:4000]]
            w = max(1, min(80, int(st.get("w") or 8)))
        except (TypeError, ValueError):
            continue
        total += len(pts)
        if total > MAX_POINTS:
            break
        one = {"c": c.lower(), "w": w, "p": pts}
        if st.get("fill"):
            one = {"c": c.lower(), "fill": True, "p": pts[:2]}
        out.append(one)
    return out or None


def _card(c, origin):
    if not isinstance(c, dict) or not clean(c.get("title"), MAX_TITLE):
        return None
    return {"title": clean(c.get("title"), MAX_TITLE), "note": clean(c.get("note"), MAX_NOTE),
            "icon": clean(c.get("icon"), 30) or "search", "from": origin}


@by_mtime(CASES_JSON)
def load_cases():
    """cases.json, checked and trimmed so a bad edit can't break a trial. Read-only (shared)."""
    try:
        with open(CASES_JSON, encoding="utf-8") as f:
            raw = json.load(f)
    except (OSError, ValueError):
        return FALLBACK
    out = {"cases": [], "evidence": [], "sentences": [], "agendas": [], "objections": [], "bot": {}, "twists": [], "prompts": {}}
    for c in raw.get("cases") or []:
        try:
            d = c.get("defendant") or {}
            look = d.get("look") or {}
            case = {
                "id": clean(c["id"], 40), "title": clean(c["title"], 70), "charge": clean(c["charge"], 120),
                "defendant": {"name": clean(d.get("name"), 40) or "The Defendant", "blurb": clean(d.get("blurb"), 140),
                              "look": {k: clean(look.get(k), 12) for k in ("body", "pants", "skin", "hat") if look.get(k)}},
                "facts": [clean(x, 140) for x in (c.get("facts") or []) if clean(x, 140)][:5],
                "witnesses": [{"name": clean(w.get("name"), 40), "who": clean(w.get("who"), 80), "saw": clean(w.get("saw"), 160)}
                              for w in (c.get("witnesses") or []) if isinstance(w, dict) and clean(w.get("name"), 40)][:6],
                "evidence": {side: [x for x in (_card(e, "case") for e in ((c.get("evidence") or {}).get(side) or [])) if x][:4]
                             for side in SIDES},
                "sentences": [clean(x, 100) for x in (c.get("sentences") or []) if clean(x, 100)][:3],
                "twists": [x for x in (_twist(t) for t in (c.get("twists") or [])) if x][:3],
            }
            if case["defendant"]["look"].get("hat") not in HATS:
                case["defendant"]["look"]["hat"] = "none"
            if case["id"] and case["title"] and case["charge"]:
                out["cases"].append(case)
        except (KeyError, TypeError, AttributeError):
            continue
    out["evidence"] = [x for x in (_card(e, "deck") for e in raw.get("evidence") or []) if x]
    out["sentences"] = [clean(x, 100) for x in raw.get("sentences") or [] if clean(x, 100)]
    for a in raw.get("agendas") or []:
        if isinstance(a, str):
            a = {"text": a}
        if isinstance(a, dict) and clean(a.get("text"), 160):
            side = str(a.get("side") or "")
            out["agendas"].append({"text": clean(a["text"], 160), "side": side if side in ("guilty", "not") else ""})
    out["objections"] = [clean(x, 40) for x in raw.get("objections") or [] if clean(x, 40)]
    out["twists"] = [x for x in (_twist(t) for t in raw.get("twists") or []) if x]
    bot = raw.get("bot") or {}
    out["bot"] = {k: [clean(x, MAX_SAY) for x in v if clean(x, MAX_SAY)] for k, v in bot.items() if isinstance(v, list)}
    # "Stuck?" prompts for people: questions to ask a witness, tips for the stand and the bench, ways to spin a card
    prompts = raw.get("prompts") or {}
    out["prompts"] = {k: [clean(x, MAX_SAY) for x in v if clean(x, MAX_SAY)] for k, v in prompts.items() if isinstance(v, list)}
    for k in ("cases", "evidence", "sentences", "agendas", "objections", "twists"):
        if not out[k]:
            out[k] = FALLBACK[k]
    return out


class Court(SeatedGame):
    id = "court"
    name = "ACE Kangaroo Court"
    min_players = 3
    max_players = 10
    bots = True
    bot_fill = 6
    lobby_text = "Take a seat. Roles (judge, prosecution, defence, witnesses) turn round the table each case."
    options = {
        "cases": [("all", "One case each (everyone judges once)"), ("1", "1 case"), ("2", "2 cases"), ("3", "3 cases")],
        "exchanges": [("2", "2 evidence turns each"), ("3", "3 evidence turns each"), ("1", "1 evidence turn each")],
        "pace": [("normal", "Normal pace"), ("quick", "Quick"), ("long", "Long (lots of talking)")],
        "twists": [("on", "Breaking news: a twist halfway through each trial"), ("off", "No twists")],
        "dock": [("case", "Defendants from the case file"), ("player", "Put a player in the dock")],
    }

    # ---- Small helpers ---------------------------------------------------------------------------
    def _name(self, room, s, seat):
        return self.seat_name(room, s, seat)

    def _role(self, s, seat):
        return s["roles"][seat] if seat is not None and 0 <= seat < len(s["roles"]) else None

    def _seat_with(self, s, role):
        return next((i for i, r in enumerate(s["roles"]) if r == role), None)

    def _t(self, s, part):
        return PACES.get(s["options"].get("pace"), PACES["normal"])[part]

    def _fx(self, s, kind, seat=None, **extra):
        """Something the 3D court plays once (a gavel bang, an Objection! shout, a card slammed down)."""
        s["fxn"] += 1
        s["fx"] = {"n": s["fxn"], "kind": kind, "seat": seat, **extra}

    def _say(self, room, s, seat, text, kind="say"):
        s["sayn"] += 1
        s["says"].append({"n": s["sayn"], "seat": seat, "text": text, "kind": kind, "t": round(time.time(), 2)})
        del s["says"][:-40]

    def _add(self, s, seat, pts, why):
        if seat is None or not pts:
            return
        s["scores"][seat] = s["scores"].get(seat, 0) + pts
        s["gained"].setdefault(seat, []).append([why, pts])

    def _bot_line(self, s, key, **fill):
        lines = load_cases()["bot"].get(key) or []
        if not lines:
            return ""
        recent = {x["text"] for x in s["says"][-16:]}
        options = []
        for text in lines:
            for k, v in fill.items():
                text = text.replace("{" + k + "}", str(v))
            text = re.sub(r"\{\w+\}", "", text).strip()
            if len(text) > BOT_SAY:  # cut long ones at a word, never mid-word
                text = text[:BOT_SAY - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"
            options.append(text)
        fresh = [t for t in options if t not in recent]
        return random.choice(fresh or options)

    # ---- Setting up --------------------------------------------------------------------------------
    def begin(self, room, s):
        data = load_cases()
        n = len(s["seats"])
        want = s["options"]["cases"]
        count = n if want == "all" else int(want)
        pool = list(data["cases"])
        random.shuffle(pool)
        recent = s.get("recent") or []
        pool.sort(key=lambda c: c["id"] in recent)     # cases played lately go to the back
        s.update({
            "queue": [c["id"] for c in pool[:max(1, count)]], "ci": -1, "count": max(1, count),
            "scores": {}, "gained": {}, "history": [], "phase": "intro", "until": 0, "turns": [], "step": 0,
            "fx": None, "fxn": 0, "says": [], "sayn": 0, "said": {}, "gavel_at": 0, "hush": 0, "signs": [], "signn": 0, "signed": {}, "events": [], "evn": 0, "bot_due": {},
            "recent": (recent + [c["id"] for c in pool[:max(1, count)]])[-30:],
        })
        start = random.randrange(n)
        s["rot"] = start
        self._next_case(room, s, time.time())
        return None

    def _next_case(self, room, s, now):
        s["ci"] += 1
        data = load_cases()
        if s["ci"] >= len(s["queue"]):
            self._end(room, s)
            return
        case = next((c for c in data["cases"] if c["id"] == s["queue"][s["ci"]]), data["cases"][0])
        n = len(s["seats"])
        k = (s["rot"] + s["ci"]) % n
        roles = ["jury"] * n
        roles[k] = "judge"
        roles[(k + 1) % n] = "prosecution"
        roles[(k + 2) % n] = "defence"
        wits = list(case["witnesses"])
        random.shuffle(wits)
        # one witness first, then the bailiff (5+ people) and the journalist (6+), then the other witnesses, then the jury
        extra = {4: "bailiff", 5: "journalist"} if n >= 6 else ({4: "bailiff"} if n >= 5 else {})
        for j, r in extra.items():
            roles[(k + j) % n] = r
        # "Put a player in the dock": someone from the jury/witness seats becomes the defendant, by name. The cast is
        # worked out first (who's judge and who argues), so only a seat that will sit in the jury box can be picked.
        docked = None
        if s["options"].get("dock") == "player":
            # witnesses are the first non-jury seats after the bailiff/journalist, so any seat still "jury" here
            # ends up as a witness or a juror: both are fine to put in the dock. People before bots.
            pool = [i for i in range(n) if roles[i] == "jury"]
            people = [i for i in pool if not self.is_bot(room, s["seats"][i])]
            if people or pool:
                docked = random.choice(people or pool)
                case = put_in_dock(case, self._name(room, s, docked))
                wits = list(case["witnesses"])
                random.shuffle(wits)
        agendas = list(data["agendas"])
        random.shuffle(agendas)
        witness = {}
        for j in range(3, n):
            seat = (k + j) % n
            if roles[seat] != "jury":
                continue
            if not wits:
                break
            w = wits.pop()
            a = agendas[len(witness) % len(agendas)]
            witness[seat] = {"name": w["name"], "who": w["who"], "saw": w["saw"], "agenda": a["text"], "side": a["side"]}
            roles[seat] = "witness"
        deck = list(data["evidence"])
        random.shuffle(deck)
        hands = {}
        for side in SIDES:
            seat = roles.index(side)
            mine = [dict(c) for c in case["evidence"][side]]
            while len(mine) < HAND and deck:
                mine.append(dict(deck.pop()))
            random.shuffle(mine)
            for i, c in enumerate(mine):
                c["id"] = f"{side[0]}{s['ci']}-{i}"
            hands[seat] = mine
        sent = list(case["sentences"])
        extra = [x for x in data["sentences"] if x not in sent]
        random.shuffle(extra)
        sent = (sent[:1] + extra)[:SENTENCE_CHOICES] if sent else extra[:SENTENCE_CHOICES]
        random.shuffle(sent)
        exch = int(s["options"]["exchanges"])
        turns = [("opening", "prosecution"), ("opening", "defence")]
        for _ in range(exch):
            turns += [("turn", "prosecution"), ("turn", "defence")]
        turns += [("closing", "prosecution"), ("closing", "defence")]
        s.update({
            "roles": roles, "witness": witness, "hands": hands, "blanks": {roles.index(x): BLANKS for x in SIDES},
            "exhibits": [], "stand": None, "objections": {roles.index(x): OBJECTIONS for x in SIDES},
            "nods": {roles.index(x): 0 for x in SIDES}, "nodded": False, "objection": None, "paused": 0,
            "turns": turns, "step": -1, "presented": None, "votes": {}, "verdict": None, "sentences": sent,
            "gained": {}, "phase": "intro", "until": now + self._t(s, "intro"), "turn_t": now, "bot_due": {},
            "case": dict(case, defendant=dict(case["defendant"])), "own_charge": False,
            "pow": {"stun": {}, "cuffs": {}, "joey": {}, "balls": {}, "gap": {}}, "leans": {}, "press": None, "pressed": {}, "papers": [],
            # BREAKING NEWS: the step the twist lands before (the first evidence turn of the second half, or the
            # closings when there's only one exchange), and the twist itself once it has happened
            "twist": None, "twist_at": 2 + 2 * max(1, (exch + 1) // 2) if s["options"].get("twists", "on") == "on" else -1,
            "docked": docked,
            # the crowd: reactions per lawyer while they had the floor ({seat: {"laugh": n, ...}}), the loudest single
            # part of the trial (for the court record), and each juror's pick for best in court ({pid: seat})
            "crowd": {}, "loud": None, "loud_now": None, "react_at": {}, "react_n": {}, "favs": {},
        })
        s["case"]["facts"] = list(s["case"]["facts"])   # a twist adds a fact: never touch the shared case file
        names = ", ".join(f"{self._name(room, s, i)} ({r})" for i, r in enumerate(roles) if r in ("judge",) + SIDES)
        self._log(s, f"Case {s['ci'] + 1} of {len(s['queue'])}: {case['title']}. {case['defendant']['name']} is charged "
                     f"with {case['charge'][0].lower() + case['charge'][1:]}.", "go")
        self._log(s, f"In court: {names}.")
        if docked is not None:
            self._log(s, f"{self._name(room, s, docked)} is in the dock! The court will try one of its own.", "bad")
        self._fx(s, "case")

    # ---- Moving through the trial -----------------------------------------------------------------
    def _floor(self, s):
        """The seat that has the floor (a lawyer giving a statement or a turn), or None."""
        if s["phase"] not in ("opening", "turn", "closing", "objection"):
            return None
        if not 0 <= s["step"] < len(s["turns"]):
            return None
        return self._seat_with(s, s["turns"][s["step"]][1])

    def _next_step(self, room, s, now):
        # a turn that ends without a card on the screen plays one for them, so every turn leaves an exhibit
        if s["phase"] == "turn" and s["presented"] is None:
            seat = self._floor(s)
            hand = s["hands"].get(seat) or []
            if hand:
                self._present(room, s, seat, random.choice(hand)["id"], auto=True)
        s["objection"] = None
        self._close_loud(s)
        s["step"] += 1
        s["presented"] = None
        s["nodded"] = False
        if s["step"] >= len(s["turns"]):
            self._to_deliberate(room, s, now)
            return
        if s.get("twist_at") == s["step"] and s.get("twist") is None:
            self._breaking_news(room, s, now)          # the step itself opens when the twist is over (_advance)
            return
        self._open_step(room, s, now)

    def _open_step(self, room, s, now):
        """Give the floor to whoever the current step belongs to."""
        part, side = s["turns"][s["step"]]
        s["phase"] = part
        s["until"] = now + self._t(s, part)
        s["turn_t"] = now
        seat = self._seat_with(s, side)
        label = {"opening": "opening statement", "turn": "evidence turn", "closing": "closing statement"}[part]
        if part == "closing" and s["stand"] is not None:
            s["stand"] = None
        self._log(s, f"{self._name(room, s, seat)} ({side}) has the floor: {label}.")
        self._fx(s, "floor", seat, part=part)

    def _breaking_news(self, room, s, now):
        """BREAKING NEWS: the court stops, a twist becomes a known fact, and each lawyer gets a fresh blank card."""
        case = s["case"]
        data = load_cases()
        pool = list(case.get("twists") or []) or list(data["twists"])
        t = dict(random.choice(pool))
        for k in ("title", "text"):
            t[k] = t[k].replace("{defendant}", case["defendant"]["name"])
        s["twist"] = t
        case["facts"].append(f"NEW: {t['text']}")
        for side in SIDES:
            seat = self._seat_with(s, side)
            if seat is not None:
                s["blanks"][seat] = s["blanks"].get(seat, 0) + TWIST_BLANKS
        s["stand"] = None
        s["phase"] = "twist"
        s["until"] = now + TWIST_SECONDS
        s["turn_t"] = now
        self._log(s, f"BREAKING NEWS: {t['title']}. {t['text']}", "bad")
        self._log(s, "Both lawyers get a fresh blank card to answer it.")
        self._fx(s, "twist", title=t["title"], text=t["text"])

    def _to_deliberate(self, room, s, now):
        self._close_loud(s)
        s["stand"] = None
        s["phase"] = "deliberate"
        s["until"] = now + self._t(s, "deliberate")
        self._log(s, "The jury is out. Jurors, witnesses and everyone watching: guilty or not guilty?", "go")
        self._fx(s, "deliberate")

    def _to_verdict(self, room, s, now):
        self._fill_votes(room, s)
        s["phase"] = "verdict"
        s["until"] = now + self._t(s, "verdict")
        g, ng = self._tally(s)
        self._log(s, f"The jury says {g} guilty, {ng} not guilty. Over to the judge." if g + ng else
                  "No jury votes. It's all down to the judge.")

    def _tally(self, s):
        g = sum(1 for v in s["votes"].values() if v == "guilty")
        return g, len(s["votes"]) - g

    def _fill_votes(self, room, s):
        """Jurors who lit their desk but didn't press a vote: their light counts."""
        for pid in self._jurors(room, s):
            if pid not in s["votes"] and s.get("leans", {}).get(pid):
                s["votes"][pid] = s["leans"][pid]

    def _rule(self, room, s, guilty, sentence, star, now, auto=False):
        """The judge's verdict: points, the log, and on to the ruling."""
        case = s["case"]
        judge = self._seat_with(s, "judge")
        win = self._seat_with(s, "prosecution" if guilty else "defence")
        self._add(s, win, WIN_POINTS, "Won the case")
        for seat, w in s["witness"].items():
            if w["side"] and (w["side"] == "guilty") == guilty:
                self._add(s, seat, WITNESS_POINTS, "Got the verdict you secretly wanted")
        right = 0
        for pid, v in s["votes"].items():
            ok = (v == "guilty") == guilty
            right += ok
            seat = self.seat_of(s, pid)
            if ok and seat is not None:
                self._add(s, seat, JUROR_POINTS, "Called the verdict")
        g, ng = self._tally(s)
        if g != ng and (g > ng) == guilty:
            self._add(s, judge, JUDGE_POINTS, "Agreed with the jury")
        if star is not None and star != judge:
            self._add(s, star, STAR_POINTS, "Star of the trial")
        crowd = self._crowd_favourite(s)
        if crowd is not None:
            self._add(s, crowd, CROWD_POINTS, "Crowd favourite")
        fav = self._jury_favourite(s)
        if fav is not None:
            self._add(s, fav, FAV_POINTS, "The jury's favourite")
        loud = s.get("loud")
        name = case["defendant"]["name"]
        s["verdict"] = {"guilty": guilty, "sentence": sentence if guilty else "", "star": star, "auto": auto,
                        "jury": [g, ng], "crowd": crowd, "fav": fav}
        s["history"].append({"title": case["title"], "defendant": name, "guilty": guilty,
                             "sentence": sentence if guilty else "", "judge": self._name(room, s, judge),
                             "winner": self._name(room, s, win), "star": self._name(room, s, star) if star is not None else "",
                             "charge": case.get("charge", ""), "jury": [g, ng],
                             "exhibits": [{"letter": x["letter"], "title": x["title"], "struck": x["struck"]} for x in s["exhibits"]],
                             "twist": dict(s["twist"]) if s.get("twist") else None,
                             "crowd": self._name(room, s, crowd) if crowd is not None else "",
                             "fav": self._name(room, s, fav) if fav is not None else "",
                             # the loudest part of the trial: whose statement or turn got the most reactions
                             "loudest": {"who": self._name(room, s, loud["seat"]), "part": loud["part"], "n": loud["n"],
                                         "counts": dict(loud["counts"])} if loud else None,
                             "papers": list(s.get("papers", []))})
        if guilty:
            self._log(s, f"GUILTY! {name} is sentenced to: {sentence}.", "bad")
        else:
            self._log(s, f"NOT GUILTY! {name} walks free.", "good")
        if star is not None:
            self._log(s, f"Star of the trial: {self._name(room, s, star)}.", "good")
        if fav is not None:
            self._log(s, f"The jury's favourite: {self._name(room, s, fav)}.", "good")
        if crowd is not None:
            self._log(s, f"Crowd favourite: {self._name(room, s, crowd)}.", "good")
        self._fx(s, "verdict", judge, guilty=guilty)
        s["phase"] = "ruling"
        s["until"] = now + self._t(s, "ruling")

    def _auto_verdict(self, room, s, now):
        """The judge ran out of time (or is a bot): weigh nods, sustained objections, struck exhibits and the jury."""
        p, d = self._seat_with(s, "prosecution"), self._seat_with(s, "defence")
        score = (s["nods"].get(p, 0) - s["nods"].get(d, 0)) * 1.0
        for e in s["exhibits"]:
            if e["struck"]:
                score += -0.8 if e["seat"] == p else 0.8
        g, ng = self._tally(s)
        score += (g - ng) * 0.7 + random.uniform(-1.2, 1.2)
        guilty = score > 0 if score else random.random() < 0.5
        star = self._best_in_court(s)
        self._rule(room, s, guilty, random.choice(s["sentences"]) if s["sentences"] else "Community service", star, now, auto=True)

    def _best_in_court(self, s):
        """The judge's Star of the trial when the judge doesn't pick (a bot, or the clock ran out): whoever did the
        most that the court noticed. People talk by voice, which the server never hears, so it goes on the judge's
        nods, sustained objections, the crowd's laughs and claps, and the jury's picks; lawyers break ties."""
        score = {}
        for i, r in enumerate(s["roles"]):
            if r == "judge":
                continue
            c = s.get("crowd", {}).get(i, {})
            score[i] = (2 * s["nods"].get(i, 0) + 0.5 * (c.get("laugh", 0) + c.get("clap", 0))
                        + sum(1 for v in s.get("favs", {}).values() if v == i)
                        + sum(1 for why, _ in s["gained"].get(i, []) if why == "Objection sustained")
                        + (0.3 if r in SIDES else 0) + random.uniform(0, 0.25))
        return max(score, key=score.get) if score else None

    def _crowd_favourite(self, s):
        """The lawyer whose floor time got the most laughs and claps (at least CROWD_MIN, and a clear winner)."""
        tot = sorted(((c.get("laugh", 0) + c.get("clap", 0), seat) for seat, c in s.get("crowd", {}).items()), reverse=True)
        if not tot or tot[0][0] < CROWD_MIN or (len(tot) > 1 and tot[1][0] == tot[0][0]):
            return None
        return tot[0][1]

    def _jury_favourite(self, s):
        """The person most jurors picked as best in court (a clear winner only)."""
        n = {}
        for seat in s.get("favs", {}).values():
            n[seat] = n.get(seat, 0) + 1
        top = sorted(n.items(), key=lambda kv: -kv[1])
        if not top or (len(top) > 1 and top[1][1] == top[0][1]):
            return None
        return top[0][0]

    def _close_loud(self, s):
        """A part of the trial has ended: if it got more reactions than the loudest so far, it's the new loudest."""
        cur = s.get("loud_now")
        s["loud_now"] = None
        if cur and cur["n"] >= CROWD_MIN and cur["n"] > ((s.get("loud") or {}).get("n") or 0):   # a couple of claps isn't a moment
            s["loud"] = cur

    def _react(self, room, s, pid, data):
        """A gasp, a laugh, a clap or a boo from anyone in court. Every screen plays it over the person; while a lawyer
        has the floor, laughs and claps count towards the Crowd favourite (not their own, and not their opponent's)."""
        kind = str(data.get("kind") or "")
        if kind not in REACTIONS:
            return "Gasp, laugh, clap or boo."
        if s["phase"] not in REACT_PHASES:
            return None
        now = time.time()
        if now - s["react_at"].get(pid, 0) < REACT_GAP:
            return None                                   # quietly drop spam: the button just doesn't fire again yet
        s["react_at"][pid] = now
        self._event(s, "react", by=pid, what=kind)
        floor = self._floor(s)
        me = self.seat_of(s, pid)
        counted = s.setdefault("react_n", {})
        k = f"{pid}/{s['step']}"
        if floor is not None and s["phase"] in ("opening", "turn", "closing") and me not in [self._seat_with(s, x) for x in SIDES] \
                and counted.get(k, 0) < CROWD_EACH:
            counted[k] = counted.get(k, 0) + 1
            c = s["crowd"].setdefault(floor, {})
            c[kind] = c.get(kind, 0) + 1
            cur = s.get("loud_now")
            if not cur or cur["seat"] != floor or cur["step"] != s["step"]:
                cur = s["loud_now"] = {"seat": floor, "step": s["step"], "part": s["phase"], "n": 0, "counts": {}}
            cur["n"] += 1
            cur["counts"][kind] = cur["counts"].get(kind, 0) + 1
        return None

    def _end(self, room, s):
        s["phase"] = "done"
        ranked = sorted(range(len(s["seats"])), key=lambda i: -s["scores"].get(i, 0))
        top = s["scores"].get(ranked[0], 0) if ranked else 0
        winners = [i for i in ranked if s["scores"].get(i, 0) == top]
        s["winners"] = winners
        names = " and ".join(self._name(room, s, i) for i in winners)
        self.finish(s, winners[0] if winners else None,
                    f"Court is adjourned. {names} {'win' if len(winners) > 1 else 'wins'} with {top} points!")
        self._fx(s, "adjourn")

    def _advance(self, room, s, now):
        ph = s["phase"]
        if ph == "intro":
            s["phase"] = "prep"
            s["until"] = now + self._t(s, "prep")
            self._log(s, "Prep time. Lawyers: read your evidence and write your blank card. Witnesses: read your card.")
        elif ph in ("prep", "opening", "turn", "closing"):
            self._next_step(room, s, now)
        elif ph == "twist":
            self._open_step(room, s, now)              # the news is in: on with the trial
        elif ph == "objection":
            judge = self._seat_with(s, "judge")
            self._ruling_on_objection(room, s, judge, random.random() < 0.4, now, auto=True)
        elif ph == "deliberate":
            self._to_verdict(room, s, now)
        elif ph == "verdict":
            self._auto_verdict(room, s, now)
        elif ph == "ruling":
            self._next_case(room, s, now)

    def _jurors(self, room, s):
        """Who may vote: seated witnesses and jurors, and anyone watching (online)."""
        out = []
        for pid, p in room.players.items():
            seat = self.seat_of(s, pid)
            if seat is not None:
                if self._role(s, seat) in ("witness", "jury") and self.present(room, pid):
                    out.append(pid)
            elif not p.get("bot") and p.get("sids"):
                out.append(pid)
        return out

    def tick(self, room, now):
        s = room.state
        if not self.in_game(s):
            return False
        changed = self._bots(room, s, now)
        if "pow" in s:
            changed = self._powers_tick(room, s, now) or changed
        ph = s["phase"]
        done = False
        if ph == "deliberate":
            jurors = self._jurors(room, s)
            done = not jurors or all(j in s["votes"] for j in jurors)
        elif ph in ("opening", "turn", "closing", "objection", "verdict"):
            # the person who has to act has gone: don't make everyone wait out the clock
            seat = self._seat_with(s, "judge") if ph in ("objection", "verdict") else self._floor(s)
            pid = s["seats"][seat] if seat is not None else None
            done = pid is not None and not self.present(room, pid) and now - s.get("turn_t", now) > 4
        if now >= s["until"] or done:
            self._advance(room, s, now)
            return True
        return changed

    # ---- Actions ---------------------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        s = room.state
        # people watching are the gallery: they can vote with the jury (the base class would turn them away)
        if action == "vote" and self.in_game(s) and self.seat_of(s, pid) is None:
            return self._vote(room, s, pid, data if isinstance(data, dict) else {})
        if self.in_game(s) and "pow" in s:
            why = self._blocked(s, pid, action)
            if why:
                return why
        if action == "react" and self.in_game(s) and "crowd" in s:
            if self.seat_of(s, pid) is None and not (room.players.get(pid) or {}).get("sids"):
                return None
            return self._react(room, s, pid, data if isinstance(data, dict) else {})
        if action == "fav" and self.in_game(s) and "favs" in s:
            return self._fav(room, s, pid, data if isinstance(data, dict) else {})
        if action == "sign" and self.in_game(s) and self.seat_of(s, pid) is None:
            return self._sign(room, s, pid, None, data if isinstance(data, dict) else {})
        if action in ("throw", "lean") and self.in_game(s) and "pow" in s and self.seat_of(s, pid) is None:
            if not (room.players.get(pid) or {}).get("sids"):
                return None
            data = data if isinstance(data, dict) else {}
            return self._throw(room, s, pid, data) if action == "throw" else self._lean(s, pid, data)
        return super().handle(room, pid, action, data)

    def _vote(self, room, s, pid, data):
        if s["phase"] not in ("deliberate", "verdict"):
            return "The jury votes once the closing statements are done."
        if s["phase"] == "verdict" and pid in s["votes"]:
            return "Your vote is in. The judge is deciding."
        seat = self.seat_of(s, pid)
        if seat is not None and self._role(s, seat) not in ("witness", "jury"):
            return "The judge and the lawyers don't vote."
        v = str(data.get("verdict") or "")
        if v not in ("guilty", "not"):
            return "Guilty or not guilty?"
        s["votes"][pid] = v
        return None

    def _fav(self, room, s, pid, data):
        """A juror (or someone in the gallery) picks who argued best in court: anyone seated but the judge and themselves."""
        if s["phase"] not in ("deliberate", "verdict"):
            return "Pick your favourite once the jury goes out."
        seat = self.seat_of(s, pid)
        if seat is not None and self._role(s, seat) not in ("witness", "jury"):
            return "The jury picks the favourite."
        try:
            pick = int(data.get("seat"))
        except (TypeError, ValueError):
            pick = None
        if pick is None:
            s["favs"].pop(pid, None)
            return None
        if not 0 <= pick < len(s["seats"]) or pick == seat or self._role(s, pick) == "judge":
            return "Pick someone else in court."
        s["favs"][pid] = pick
        return None

    def _sign(self, room, s, pid, seat, data):
        """A juror (or someone in the gallery) holds up a sign with a few words on it; every camera cuts to them."""
        if s["phase"] not in SIGN_PHASES:
            return "Signs go up during the trial."
        text = clean(data.get("text"), MAX_SIGN)
        draw = drawing(data.get("draw"))
        if not text and not draw:
            return "Write or draw something on your sign."
        now = time.time()
        signed = s.setdefault("signed", {})
        if now - signed.get(pid, 0) < SIGN_GAP:
            return "Your arms are tired. Give it a few seconds."
        signed[pid] = now
        s["signn"] = s.get("signn", 0) + 1
        s.setdefault("signs", []).append({"n": s["signn"], "seat": seat, "pid": pid, "text": text, "draw": draw, "t": round(now, 2)})
        del s["signs"][:-8]
        who = self._name(room, s, seat) if seat is not None else (room.players.get(pid) or {}).get("name") or "Someone in the gallery"
        self._log(s, f"{who} holds up a sign: \u201c{text}\u201d" if text else f"{who} holds up a drawing.")
        return None

    # ---- Courtroom powers ------------------------------------------------------------------------------
    def _event(self, s, kind, **extra):
        """A one-off thing every screen plays (a bonk, a paper ball, a joey): kept in a short list so none get lost."""
        s["evn"] = s.get("evn", 0) + 1
        s.setdefault("events", []).append({"n": s["evn"], "kind": kind, "t": round(time.time(), 2), **extra})
        del s["events"][:-14]

    def _until(self, s, kind, pid, now=None):
        now = now or time.time()
        t = s["pow"][kind].get(pid, 0)
        return t if t > now else 0

    def _blocked(self, s, pid, action):
        if action in ("vote", "rest", "verdict", "seat", "leave", "start", "admin", "options", "add_bot", "new_game", "react", "fav") or action.startswith("admin_"):
            return None                                  # leader tools (and a gasp from the floor) work even when stunned / cuffed
        now = time.time()
        if self._until(s, "stun", pid, now) and action not in ("say",):
            return "You're seeing stars. Give it a second."
        if self._until(s, "joey", pid, now) and action in HANDS + ("object", "call", "bonk", "baton", "cuffs", "wand", "pass", "summon", "skip"):
            return "You're a joey. Joeys can't do that. (The judge's gavel or the bailiff can turn you back.)"
        if self._until(s, "cuffs", pid, now) and action in HANDS:
            return "You're in cuffs. Hands stay on the desk for now."
        return None

    def _gap(self, s, key, pid, now):
        g = s["pow"]["gap"]
        k = f"{key}:{pid}"
        if now - g.get(k, 0) < GAPS[key]:
            return True
        g[k] = now
        return False

    def _target(self, room, s, data):
        pid = str(data.get("target") or "")
        return pid if pid in room.players and (self.seat_of(s, pid) is not None or room.players[pid].get("sids")) else None

    def _who(self, room, s, pid):
        seat = self.seat_of(s, pid)
        return self._name(room, s, seat) if seat is not None else (room.players.get(pid) or {}).get("name") or "Someone"

    def _stun(self, s, pid, secs, now):
        s["pow"]["stun"][pid] = max(s["pow"]["stun"].get(pid, 0), now + secs)

    def _unjoey(self, room, s, pid, by):
        if s["pow"]["joey"].pop(pid, None):
            self._event(s, "unjoey", target=pid, by=by)
            self._log(s, f"{self._who(room, s, pid)} is back to normal.")

    def _throw(self, room, s, pid, data):
        now = time.time()
        t = self._target(room, s, data)
        if not t or t == pid:
            return "Throw it at someone."
        left = s["pow"]["balls"].get(pid, BALLS)
        if left <= 0:
            return "You're out of paper balls this case."
        if self._gap(s, "throw", pid, now):
            return None
        s["pow"]["balls"][pid] = left - 1
        self._stun(s, t, STUN["ball"], now)
        self._event(s, "ball", by=pid, target=t)
        return None

    def _lean(self, s, pid, data):
        v = data.get("lean")
        if v not in ("guilty", "not", None, ""):
            return None
        if v:
            s["leans"][pid] = v
        else:
            s["leans"].pop(pid, None)
        return None

    def _press(self, room, s, seat, data, now):
        if s["phase"] not in ("opening", "turn", "closing", "objection"):
            return "The presses run during the trial."
        if s["pressed"].get(seat, 0) >= PRESS_PER_CASE:
            return "You've printed your front page for this case."
        head = clean(data.get("headline"), MAX_HEADLINE)
        if not head:
            return "Every front page needs a headline."
        panels = data.get("panels") if isinstance(data.get("panels"), list) else []
        panels = [drawing(x) or [] for x in panels[:3]]
        while len(panels) < 3:
            panels.append([])
        caps = data.get("captions") if isinstance(data.get("captions"), list) else []
        caps = [clean(c, 40) for c in caps[:3]] + [""] * (3 - len(caps[:3]))
        s["pressed"][seat] = s["pressed"].get(seat, 0) + 1
        s["press"] = {"n": s.get("evn", 0) + 1, "seat": seat, "headline": head, "panels": panels, "captions": caps, "t": round(now, 2)}
        s.setdefault("papers", []).append({"headline": head, "panels": panels, "captions": caps, "by": self._name(room, s, seat)})
        s["exhibits"].append({"id": f"press{s['ci']}-{s['pressed'][seat]}", "title": head, "note": "From the ACE Gazette's front page.",
                              "letter": self._letter(s), "icon": "newspaper", "seat": seat, "side": None, "origin": "press", "struck": False})
        self._event(s, "press", by=s["seats"][seat])
        self._log(s, f"STOP THE PRESS! The ACE Gazette: \u201c{head}\u201d", "go")
        return None

    def _powers_tick(self, room, s, now):
        """Wands wear off after a while."""
        for pid, t in list(s["pow"]["joey"].items()):
            if t <= now:
                self._unjoey(room, s, pid, None)
                return True
        return False

    @staticmethod
    def _letter(s):
        """The next exhibit's letter: A to Z, then numbers (27, 28...) for a very long trial."""
        n = len(s["exhibits"])
        return chr(ord("A") + n) if n < 26 else str(n + 1)

    def _present(self, room, s, seat, card_id, auto=False):
        hand = s["hands"].get(seat) or []
        card = next((c for c in hand if c["id"] == card_id), None)
        if not card:
            return "That card isn't in your hand."
        hand.remove(card)
        letter = self._letter(s)
        side = self._role(s, seat)
        ex = {"letter": letter, "seat": seat, "side": side, "title": card["title"], "note": card["note"],
              "icon": card["icon"], "custom": card.get("from") == "custom", "struck": False}
        s["exhibits"].append(ex)
        s["presented"] = len(s["exhibits"]) - 1
        self._log(s, f"{self._name(room, s, seat)} presents Exhibit {letter}: {card['title']}"
                     f"{' (played for them)' if auto else ''}.")
        self._fx(s, "exhibit", seat, letter=letter)
        return None

    def _ruling_on_objection(self, room, s, judge, sustain, now, auto=False):
        o = s["objection"]
        if not o:
            return "There's no objection to rule on."
        s["objection"] = None
        by = o["by"]
        if sustain:
            self._add(s, by, SUSTAIN_POINTS, "Objection sustained")
            s["objections"][by] = s["objections"].get(by, 0) + 1         # a sustained objection gives the token back
            struck = ""
            if s["presented"] is not None:
                ex = s["exhibits"][s["presented"]]
                ex["struck"] = True
                struck = f" Exhibit {ex['letter']} is struck from the record."
            self._log(s, f"Sustained!{struck}" + (" (the judge took too long, so it's a coin toss)" if auto else ""), "good")
            self._fx(s, "sustained", judge)
            s["phase"] = o["part"]
            if o["part"] == "turn":
                s["presented"] = s["presented"] if s["presented"] is not None else -1    # no auto card for a cut-off turn
                self._next_step(room, s, now)
            else:
                s["until"] = now + 8              # a statement gets a few seconds to wrap up
        else:
            self._log(s, "Overruled!" + (" (the judge took too long, so it's a coin toss)" if auto else ""), "bad")
            self._fx(s, "overruled", judge)
            s["phase"] = o["part"]
            s["until"] = now + max(8, s["paused"]) + 3
        return None

    def play(self, room, s, seat, action, data):
        data = data if isinstance(data, dict) else {}
        now = time.time()
        ph = s["phase"]
        role = self._role(s, seat)
        floor = self._floor(s)

        if action == "say":
            text = clean(data.get("text"), MAX_SAY)
            if not text:
                return "Say something first."
            if now - s["said"].get(str(seat), 0) < SAY_GAP:
                return "Slow down a little."
            s["said"][str(seat)] = now
            self._say(room, s, seat, text)
            return None

        me_pid = s["seats"][seat]
        if action == "throw":
            return self._throw(room, s, me_pid, data)
        if action == "lean":
            if role not in ("jury", "witness"):
                return "The desk lights are for the jury."
            return self._lean(s, me_pid, data)
        if action == "bonk":
            if role != "judge":
                return "Only the judge has a gavel."
            t = self._target(room, s, data)
            if not t or t == me_pid:
                return "Bonk someone else."
            if self._gap(s, "bonk", me_pid, now):
                return None
            hard = bool(data.get("hard"))
            if self._until(s, "joey", t, now):
                self._unjoey(room, s, t, me_pid)
            else:
                self._stun(s, t, STUN["gavel_hard" if hard else "gavel"], now)
            self._event(s, "bonk", by=me_pid, target=t, hard=hard)
            if hard:
                self._log(s, f"The judge brings the gavel down hard on {self._who(room, s, t)}!", "bad")
            return None
        if action in ("baton", "cuffs", "wand"):
            if role != "bailiff":
                return "Only the bailiff carries that."
            t = self._target(room, s, data)
            if not t or t == me_pid:
                return "Pick someone in the courtroom."
            if self._gap(s, action, me_pid, now):
                return "Easy, officer. Give it a moment."
            who = self._who(room, s, t)
            if action == "baton":
                if self._until(s, "joey", t, now):
                    self._unjoey(room, s, t, me_pid)
                else:
                    self._stun(s, t, STUN["baton"], now)
                self._event(s, "baton", by=me_pid, target=t)
            elif action == "cuffs":
                if self._until(s, "cuffs", t, now):
                    s["pow"]["cuffs"].pop(t, None)
                    self._event(s, "uncuff", by=me_pid, target=t)
                    self._log(s, f"The bailiff takes the cuffs off {who}.")
                else:
                    s["pow"]["cuffs"][t] = now + CUFFS
                    self._event(s, "cuffs", by=me_pid, target=t)
                    self._log(s, f"The bailiff cuffs {who}. Hands on the desk!", "bad")
            else:
                if self._until(s, "joey", t, now):
                    self._unjoey(room, s, t, me_pid)
                else:
                    s["pow"]["joey"][t] = now + JOEY_MAX
                    self._event(s, "joey", by=me_pid, target=t)
                    self._log(s, f"Zap! The bailiff turns {who} into a joey.", "bad")
            return None
        if action == "press":
            if role != "journalist":
                return "Only the journalist runs the presses."
            return self._press(room, s, seat, data, now)
        if action == "charge":
            if role != "prosecution":
                return "The prosecution writes the charge."
            if not (ph in ("intro", "prep") or (ph == "opening" and s["step"] == 0)):
                return "The charge is set once the prosecution's opening is over."
            name = clean(data.get("name"), 40)
            charge = clean(data.get("charge"), 120)
            if not name or not charge:
                return "Give the defendant a name and a charge."
            d = s["case"]["defendant"]
            d["name"] = name
            d["blurb"] = clean(data.get("blurb"), 140) or d.get("blurb", "")
            s["case"]["charge"] = charge[0].upper() + charge[1:]
            s["own_charge"] = True
            self._log(s, f"The prosecution rewrites the charge: {name} is charged with {charge[0].lower() + charge[1:]}.", "go")
            self._fx(s, "case")
            return None
        if action in ("pass", "summon", "skip"):
            if role != "judge":
                return "Only the judge can do that."
            if action == "pass":
                if ph not in ("opening", "turn", "closing"):
                    return "Nobody has the floor."
                self._log(s, f"The judge moves things along: {self._name(room, s, floor)}'s time is up.")
                self._next_step(room, s, now)
                return None
            if action == "summon":
                if ph != "turn":
                    return "Witnesses come up in the evidence turns."
                try:
                    w = int(data.get("witness"))
                except (TypeError, ValueError):
                    return "Pick a witness."
                if w not in s["witness"]:
                    return "Pick a witness."
                s["stand"] = w
                self._log(s, f"The judge calls {s['witness'][w]['name']} ({self._name(room, s, w)}) to the stand.")
                self._fx(s, "call", w)
                return None
            if ph not in ("turn", "closing"):
                return "Hear the opening statements first."
            self._log(s, "The judge has heard enough. Straight to the jury!", "go")
            self._to_deliberate(room, s, now)
            return None

        if action == "sign":
            if role not in ("jury", "witness") or s["stand"] == seat:
                return "Signs are for the jury, the witness bench and the gallery."
            return self._sign(room, s, s["seats"][seat], seat, data)

        if action == "gavel":
            if role != "judge":
                return "Only the judge has a gavel."
            if now - s["gavel_at"] < GAVEL_GAP:
                return None
            s["gavel_at"] = now
            self._fx(s, "gavel", seat, order=bool(data.get("order")))
            if data.get("order"):
                s["hush"] = now + HUSH   # Order!: every mic but the judge's goes quiet for a moment
                self._say(room, s, seat, "Order! Order in the court!", "order")
            return None

        if action == "write":
            if role not in SIDES:
                return "Only the lawyers have blank cards."
            if ph in ("ruling", "deliberate", "verdict"):
                return "Too late for new evidence."
            if s["blanks"].get(seat, 0) <= 0:
                return "You've used your blank card."
            title = clean(data.get("title"), MAX_TITLE)
            if not title:
                return "Write what the evidence is."
            s["blanks"][seat] -= 1
            # a running count keeps every written card's id unique (a twist hands out extra blanks mid-trial)
            s["wn"] = s.get("wn", 0) + 1
            card = {"title": title, "note": clean(data.get("note"), MAX_NOTE), "icon": clean(data.get("icon"), 30) or "sticky-note",
                    "from": "custom", "id": f"w{s['ci']}-{seat}-{s['wn']}"}
            s["hands"].setdefault(seat, []).append(card)
            return None

        if action == "vote":
            return self._vote(room, s, s["seats"][seat], data)

        if action in ("present", "call", "dismiss", "rest"):
            if seat != floor or ph == "objection":
                return "Wait for the floor." if ph != "objection" else "Wait for the judge to rule."
            if action == "rest":
                self._log(s, f"{self._name(room, s, seat)}: \"I rest my case.\"" if ph == "closing" else
                          f"{self._name(room, s, seat)} is done.")
                self._next_step(room, s, now)
                return None
            if ph != "turn":
                return "Evidence and witnesses wait for the evidence turns." if ph == "opening" else "Closing statements are talk only."
            if action == "present":
                if s["presented"] is not None:
                    return "One exhibit a turn. Make it count."
                return self._present(room, s, seat, str(data.get("card") or ""))
            if action == "call":
                try:
                    w = int(data.get("witness"))
                except (TypeError, ValueError):
                    return "Pick a witness."
                if w not in s["witness"]:
                    return "Pick a witness."
                s["stand"] = w
                wit = s["witness"][w]
                self._log(s, f"{self._name(room, s, seat)} calls {wit['name']} ({self._name(room, s, w)}) to the stand.")
                self._fx(s, "call", w)
                return None
            if action == "dismiss":
                if s["stand"] is None:
                    return "Nobody's on the stand."
                s["stand"] = None
                self._fx(s, "dismiss", seat)
                return None

        if action == "object":
            if role not in SIDES:
                return "Only the lawyers can object."
            if ph not in ("opening", "turn", "closing") or floor is None or floor == seat:
                return "You can object while the other side has the floor."
            if s["objections"].get(seat, 0) <= 0:
                return "You're out of objections."
            if now - s["turn_t"] < 3:
                return "Let them get a word out first."
            reasons = load_cases()["objections"]
            reason = clean(data.get("reason"), 40)
            if reason not in reasons:
                reason = random.choice(reasons)
            s["objections"][seat] -= 1
            s["objection"] = {"by": seat, "against": floor, "reason": reason, "part": ph}
            s["paused"] = max(0, s["until"] - now)
            s["phase"] = "objection"
            s["until"] = now + self._t(s, "objection")
            s["turn_t"] = now
            self._say(room, s, seat, f"OBJECTION! {reason}", "objection")
            self._log(s, f"{self._name(room, s, seat)}: \"Objection! {reason}\"", "bad")
            self._fx(s, "objection", seat, reason=reason)
            return None

        if action == "rule":
            if role != "judge":
                return "Only the judge rules on objections."
            if ph != "objection":
                return "There's no objection to rule on."
            return self._ruling_on_objection(room, s, seat, bool(data.get("sustain")), now)

        if action == "nod":
            if role != "judge":
                return "Only the judge can do that."
            if floor is None or ph == "objection":
                return "Nobody has the floor."
            if s["nodded"]:
                return "You've already nodded at this one."
            if s["nods"].get(floor, 0) >= NODS_MAX:
                return f"{self._name(room, s, floor)} already has {NODS_MAX} nods this case."
            s["nodded"] = True
            s["nods"][floor] = s["nods"].get(floor, 0) + 1
            self._add(s, floor, NOD_POINTS, "Judge liked that")
            self._log(s, f"The judge nods at {self._name(room, s, floor)}. Good point. (+{NOD_POINTS})", "good")
            self._fx(s, "nod", floor)
            return None

        if action == "verdict":
            if role != "judge":
                return "Only the judge gives the verdict."
            if ph not in ("deliberate", "verdict"):
                return "The verdict comes after the closing statements."
            guilty = bool(data.get("guilty"))
            sentence = clean(data.get("sentence"), 100)
            try:
                pick = int(data.get("pick"))
            except (TypeError, ValueError):
                pick = None
            if guilty and not sentence:
                if pick is None or not 0 <= pick < len(s["sentences"]):
                    return "Pick a sentence (or write your own)."
                sentence = s["sentences"][pick]
            try:
                star = int(data.get("star"))
            except (TypeError, ValueError):
                star = None
            if star is not None and (not 0 <= star < len(s["seats"]) or self._role(s, star) == "judge"):
                star = None
            self._rule(room, s, guilty, sentence, star, now)
            return None

        if action == "skip_intro":
            return "The leader can skip ahead from Leader tools."
        return "Unknown action."

    def skip(self, room, s):
        self._advance(room, s, time.time())
        return None

    def skip_label(self, room, s):
        return {"intro": "the case intro", "prep": "prep time", "opening": "the opening statement",
                "turn": "the evidence turn", "closing": "the closing statement", "objection": "the objection",
                "twist": "the breaking news", "deliberate": "the jury", "verdict": "the judge's verdict",
                "ruling": "to the next case"}.get(s.get("phase"), "ahead")

    # ---- Bots -------------------------------------------------------------------------------------------
    def _plan(self, s, key, now, lo, hi):
        """True once a bot's step `key` is due (each key fires once)."""
        due = s["bot_due"]
        if key not in due:
            due[key] = now + random.uniform(lo, hi)
            return False
        if due[key] is None or now < due[key]:
            return False
        due[key] = None
        return True

    def _bots(self, room, s, now):
        changed = False
        if s["phase"] in ("done",):
            return False
        case = s["case"]
        fill = {"defendant": case["defendant"]["name"], "charge": case["charge"][0].lower() + case["charge"][1:]}
        stepk = f"{s['ci']}/{s['step']}/{s['phase']}"
        floor = self._floor(s)
        for seat, pid in enumerate(s["seats"]):
            if not self.is_bot(room, pid):
                continue
            role = self._role(s, seat)
            ph = s["phase"]
            tag = f"{stepk}/{seat}"
            if ph in ("opening", "closing", "turn") and seat == floor:
                side = role
                if ph in ("opening", "closing") and self._plan(s, tag + "/talk", now, 2, 4):
                    self._say(room, s, seat, self._bot_line(s, f"{ph}_{side}", **fill) or "Your Honour, the facts speak for themselves.")
                    changed = True
                if ph in ("opening", "closing") and self._plan(s, tag + "/rest", now, 9, 13):
                    self.play(room, s, seat, "rest", {})
                    return True
                if ph == "turn":
                    if s["presented"] is None and self._plan(s, tag + "/present", now, 2.5, 4.5):
                        hand = s["hands"].get(seat) or []
                        if hand:
                            c = random.choice(hand)
                            self.play(room, s, seat, "present", {"card": c["id"]})
                            self._say(room, s, seat, self._bot_line(s, "present", card=c["title"], note=c["note"], **fill)
                                      or f"I present {c['title']}.")
                            changed = True
                    if s["witness"] and s["stand"] is None and self._plan(s, tag + "/call", now, 6, 9):
                        if random.random() < 0.6:
                            w = random.choice(list(s["witness"]))
                            self.play(room, s, seat, "call", {"witness": w})
                            self._say(room, s, seat, self._bot_line(s, "call", witness=s["witness"][w]["name"], **fill)
                                      or f"I call {s['witness'][w]['name']} to the stand.")
                            changed = True
                    # a witness on the stand (maybe a person, improvising): ask them something to answer
                    if s["stand"] is not None:
                        wname = s["witness"].get(s["stand"], {}).get("name", "the witness")
                        asks = (load_cases().get("prompts") or {}).get("ask") or []
                        for k in range(2):
                            if asks and self._plan(s, f"{tag}/ask{k}/{s['stand']}", now, 4 + 6 * k, 6 + 6 * k):
                                q = random.choice(asks).replace("{witness}", wname).replace("{defendant}", fill["defendant"])
                                self._say(room, s, seat, re.sub(r"\{\w+\}", "", q).strip())
                                changed = True
                    if self._plan(s, tag + "/rest", now, 17, 23):    # long enough for a question or two to the stand
                        self.play(room, s, seat, "rest", {})
                        return True
            elif ph in ("opening", "turn", "closing") and role in SIDES and floor is not None and seat != floor:
                # the other side's bot lawyer objects now and then, mostly to evidence
                if s["objections"].get(seat, 0) > 0 and self._plan(s, tag + "/object", now, 4, 9):
                    if random.random() < (0.3 if ph == "turn" and s["presented"] is not None else 0.08):
                        reason = random.choice(load_cases()["objections"])
                        if self.play(room, s, seat, "object", {"reason": reason}) is None:
                            return True
            elif ph == "objection" and role == "judge":
                if self._plan(s, tag + "/rule", now, 3, 6):
                    sustain = random.random() < 0.45
                    self._say(room, s, seat, self._bot_line(s, "judge_sustain" if sustain else "judge_overrule", **fill)
                              or ("Sustained." if sustain else "Overruled."))
                    self.play(room, s, seat, "rule", {"sustain": sustain})
                    return True
            if role == "judge" and ph in ("opening", "turn", "closing") and floor is not None:
                if not s["nodded"] and self._plan(s, tag + "/nod", now, 6, 14):
                    if random.random() < 0.35:
                        self.play(room, s, seat, "nod", {})
                        changed = True
            if role == "witness" and s["stand"] == seat and ph in ("turn", "opening", "closing"):
                for k in range(2):
                    if self._plan(s, f"{tag}/testify{k}/{s['stand']}", now, 3 + 5 * k, 5 + 6 * k):
                        self._say(room, s, seat, self._bot_line(s, "testify", **fill) or "I know what I saw.")
                        changed = True
            if ph == "deliberate" and role in ("witness", "jury") and pid not in s["votes"]:
                if self._plan(s, tag + "/vote", now, 2, 7):
                    p, d = self._seat_with(s, "prosecution"), self._seat_with(s, "defence")
                    lean = s["nods"].get(p, 0) - s["nods"].get(d, 0) + random.uniform(-1.5, 1.5)
                    w = s["witness"].get(seat)
                    if w and w["side"]:
                        lean += 1.5 if w["side"] == "guilty" else -1.5
                    s["votes"][pid] = "guilty" if lean > 0 else "not"
                    changed = True
            if "pow" in s and ph in ("opening", "turn", "closing"):
                others = [p for p in s["seats"] if p != pid]
                if others and self._plan(s, tag + "/ball", now, 20, 60) and random.random() < 0.15:
                    if self._throw(room, s, pid, {"target": random.choice(others)}) is None:
                        changed = True
                if role == "bailiff" and others and self._plan(s, tag + "/bailiff", now, 25, 50) and random.random() < 0.3:
                    tool = random.choice(("baton", "baton", "cuffs", "wand"))
                    if self.play(room, s, seat, tool, {"target": random.choice(others)}) is None:
                        changed = True
                if role == "journalist" and ph == "turn" and s["pressed"].get(seat, 0) < PRESS_PER_CASE and self._plan(s, tag + "/press", now, 8, 16):
                    head = random.choice(BOT_HEADLINES).format(defendant=case["defendant"]["name"].upper())
                    if self._press(room, s, seat, {"headline": head, "captions": ["Exclusive", "Our source", "Shocking"],
                                                   "panels": [bot_doodle(i) for i in range(3)]}, now) is None:
                        changed = True
            if role in ("jury", "witness") and ph in ("turn", "closing") and pid not in s.get("leans", {}) and self._plan(s, tag + "/lean", now, 6, 20):
                s["leans"][pid] = random.choice(("guilty", "not"))
                changed = True
            if role in ("jury", "witness") and s["stand"] != seat and ph in ("turn", "closing", "deliberate") and self._plan(s, tag + "/sign", now, 12, 30):
                recent = s.get("signs") and now - s["signs"][-1]["t"] < 20
                if not recent and random.random() < 0.25 and self._sign(room, s, pid, seat, {"text": random.choice(BOT_SIGNS)}) is None:
                    changed = True
            # the crowd: bots off the floor gasp at objections and twists, and laugh, clap or boo now and then
            if role not in SIDES and ph in ("objection", "twist") and self._plan(s, tag + "/gasp", now, 0.4, 1.6) and random.random() < 0.5:
                if self._react(room, s, pid, {"kind": "gasp"}) is None:
                    changed = True
            elif role not in SIDES and ph in ("opening", "turn", "closing") and self._plan(s, tag + "/react", now, 5, 25) and random.random() < 0.45:
                if self._react(room, s, pid, {"kind": random.choice(("laugh", "laugh", "clap", "clap", "gasp", "boo"))}) is None:
                    changed = True
            if ph == "deliberate" and role in ("witness", "jury") and pid not in s.get("favs", {}) and self._plan(s, tag + "/fav", now, 3, 9):
                lean = s["votes"].get(pid)
                side = "prosecution" if lean == "guilty" else "defence" if lean == "not" else random.choice(SIDES)
                pick = self._seat_with(s, side) if random.random() < 0.75 else random.choice([i for i, r in enumerate(s["roles"]) if r != "judge" and i != seat] or [None])
                if pick is not None and self._fav(room, s, pid, {"seat": pick}) is None:
                    changed = True
            if ph == "twist" and role in SIDES and self._plan(s, tag + "/twist", now, 2, 6):
                line = self._bot_line(s, "twist", **fill)
                if line:
                    self._say(room, s, seat, line)
                    changed = True
            if ph == "verdict" and role == "judge" and self._plan(s, tag + "/verdict", now, 4, 7):
                self._auto_verdict(room, s, now)
                s["verdict"]["auto"] = False
                return True
        return changed

    # ---- Court voice: WebRTC straight between browsers; the server only passes the set-up messages along ---------------
    def relay(self, room, pid, data):
        if data.get("t") != "rtc":
            return None
        to = str(data.get("to", ""))
        try:
            size = len(json.dumps(data.get("d")))
        except (TypeError, ValueError):
            return None
        if to == pid or to not in room.players or size > 12000:
            return None
        return {"t": "rtc", "from": pid, "d": data.get("d"), "_to": to}

    # ---- View ----------------------------------------------------------------------------------------------
    def game_view(self, room, s, seat):
        out = {"objectionReasons": load_cases()["objections"]}
        if not s["started"] or "case" not in s:
            return out
        now = time.time()
        ph = s["phase"]
        case = s["case"]
        role = self._role(s, seat)
        me_pid = s["seats"][seat] if seat is not None else None
        out.update({
            "phase": ph, "remaining": max(0.0, round(s["until"] - now, 2)) if ph != "done" else 0,
            "hush": max(0.0, round(s.get("hush", 0) - now, 2)),
            "paused": round(s["paused"], 1) if ph == "objection" else 0,
            "ci": s["ci"], "caseCount": len(s["queue"]),
            "case": {k: case[k] for k in ("id", "title", "charge", "defendant", "facts")},
            "roles": s["roles"], "myRole": role, "floor": self._floor(s),
            "turn": list(s["turns"][s["step"]]) if 0 <= s["step"] < len(s["turns"]) else None,
            "step": s["step"], "steps": len(s["turns"]),
            "witnesses": {str(k): {"name": w["name"], "who": w["who"]} for k, w in s["witness"].items()},
            "stand": s["stand"], "exhibits": s["exhibits"], "presented": s["presented"],
            "objection": s["objection"], "objectionsLeft": {str(k): v for k, v in s["objections"].items()},
            "nods": {str(k): v for k, v in s["nods"].items()}, "nodded": s["nodded"], "nodsMax": NODS_MAX,
            "handCounts": {str(k): len(v) for k, v in s["hands"].items()},
            "says": s["says"][-24:], "fx": s["fx"],
            "signs": [x if now - x["t"] < 15 else dict(x, draw=None) for x in s.get("signs", [])[-6:]],
            "events": s.get("events", [])[-14:],
            "pow": {k: {p: round(t - now, 2) for p, t in s["pow"][k].items() if t > now} for k in ("stun", "cuffs", "joey")} if "pow" in s else {},
            "leans": s.get("leans", {}),
            "press": s["press"] if s.get("press") and now - s["press"]["t"] < PRESS_SHOW + 6 else None,
            "pressLeft": max(0, PRESS_PER_CASE - s.get("pressed", {}).get(seat, 0)) if role == "journalist" else 0,
            "ownCharge": s.get("own_charge", False),
            "twist": s.get("twist"), "docked": s.get("docked"),
            "scores": [s["scores"].get(i, 0) for i in range(len(s["seats"]))],
            "gained": {str(k): v for k, v in s["gained"].items()} if ph in ("ruling", "done") else {},
            "verdict": s["verdict"], "winners": s.get("winners", []),
            # the front pages' drawings are big: only send them once the session is over (the court record)
            "history": s["history"] if ph == "done" else [{k: v for k, v in h.items() if k != "papers"} for h in s["history"]],
        })
        g, ng = self._tally(s)
        out["jury"] = {"guilty": g, "not": ng, "of": len(self._jurors(room, s))} if ph in ("deliberate", "verdict", "ruling") else None
        me_key = me_pid or None
        out["myVote"] = s["votes"].get(me_key) if me_key else None
        out["balls"] = s["pow"]["balls"].get(me_key, BALLS) if me_key and "pow" in s else 0
        out["ballsMax"] = BALLS
        if role in SIDES:
            out["hand"] = s["hands"].get(seat, [])
            out["blanks"] = s["blanks"].get(seat, 0)
        if role == "witness":
            out["myWitness"] = s["witness"].get(seat)
        if role == "judge":
            out["sentences"] = s["sentences"]
        out["myFav"] = s.get("favs", {}).get(me_key) if me_key else None
        # the crowd's laughs and claps for whoever has the floor right now (the little crowd meter)
        fl = out["floor"]
        out["crowdNow"] = dict((s.get("loud_now") or {}).get("counts") or {}) if fl is not None and (s.get("loud_now") or {}).get("seat") == fl else {}
        out["prompts"] = self._prompts(room, s, seat)
        return out

    def _prompts(self, room, s, seat):
        """"Stuck?" lines for whoever has to talk right now: the lawyer on the floor (a line for their statement, a
        way to spin the card they just played, questions for the witness on the stand), the witness on the stand
        (ways to play it) and the judge (things to do from the bench). Picked the same way for the whole step so
        the list doesn't jump about on every update: {"kind": what they are, "lines": [...]}, or None."""
        if seat is None or s["phase"] not in ("opening", "turn", "closing"):
            return None
        role = self._role(s, seat)
        data = load_cases()
        pr, bot = data.get("prompts") or {}, data.get("bot") or {}
        case = s["case"]
        fill = {"defendant": case["defendant"]["name"], "charge": case["charge"][0].lower() + case["charge"][1:],
                "floor": self._name(room, s, self._floor(s)) if self._floor(s) is not None else "the lawyer"}
        kind, pool = None, []
        if role in SIDES and seat == self._floor(s):
            if s["stand"] is not None and s["phase"] == "turn":
                kind, pool = "ask", pr.get("ask") or []
                fill["witness"] = s["witness"].get(s["stand"], {}).get("name", "the witness")
            elif s["phase"] == "turn" and s["presented"] is not None and s["presented"] >= 0:
                kind, pool = "spin", pr.get("spin_" + role) or []
                fill["card"] = s["exhibits"][s["presented"]]["title"]
            elif s["phase"] in ("opening", "closing"):
                kind, pool = s["phase"], bot.get(f"{s['phase']}_{role}") or []
        elif role == "witness" and s["stand"] == seat:
            kind, pool = "stand", pr.get("stand") or []
        elif role == "judge" and self._floor(s) is not None:
            kind, pool = "judge", pr.get("judge") or []
        if not pool:
            return None
        rng = random.Random(f"{s['ci']}/{s['step']}/{kind}/{seat}/{s.get('stand')}")
        lines = []
        for text in rng.sample(pool, min(PROMPTS_SENT, len(pool))):
            for k, v in fill.items():
                text = text.replace("{" + k + "}", str(v))
            lines.append(re.sub(r"\{\w+\}", "", text).strip())
        return {"kind": kind, "lines": lines}

    def view(self, room, pid):
        out = super().view(room, pid)
        s = room.state
        if s["started"] and "case" in s and self.seat_of(s, pid) is None:
            out["myVote"] = s["votes"].get(pid)          # watchers vote with the jury
            out["balls"] = s["pow"]["balls"].get(pid, BALLS) if "pow" in s else 0
        return out
