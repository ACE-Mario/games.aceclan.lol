"""ACE Senseless: 3-player co-op escape (party/senseless/ on the site; party/senseless/SPEC.md is the full spec).

One player is blind, one deaf, one mute. Levels are grids (levels/*.json). The 3D world is drawn on each player's
screen; this room keeps what matters for the puzzle and for fairness:
  - roles, the level, every thing's state (doors, plates, keypads ...), the random codes, the checkpoint;
  - positions, sent by each page ~15 times a second as quick "mv" live messages. Plates, zones, pits, beams,
    checkpoints and the exit are worked out here from them;
  - what each player may perceive. A client is never sent what its player can't sense: sign text, lights and
    gesture visuals never go to the blind seat, sound clues (speaker tunes, tones, knocks, claps) never go to the
    deaf seat (they get where a noise was, not what it was), and nobody gets typed chat.
Voice is WebRTC straight between browsers; this room only passes the set-up messages ("rtc") along.

Phases (s["phase"]): "lobby" -> "play" (a level is on) -> "done" (level clear, LEVEL_DONE_PAUSE s) -> the next
level's "play" ... -> "won" after the last level.

State, besides base.py's (seats are keyed as strings "0", "1", "2" in roles/pos/tp):
    picks           lobby role picks {pid: blind|deaf|mute|any}; roles = {seat: role} once the run starts
    names           names fixed at the start (a rename can't be used to pass words along)
    level_i, level_id, _lv   which level, and the parsed level (never sent as is: see level_view)
    things          {thing id: on/off}; codes {keypad/dial id: [symbols]}; entry {keypad id: symbols pressed so far}
    dial            {dial id: position}; crates {crate id: [col, row]}; held {button id: when it pops back}
    pos             {seat: [x, y, z, yaw]} from "mv" messages; tp {seat: {"n", "at", "why"}} teleports (respawns)
    cp              checkpoints reached; seen_notes; falls {role: count}; claps; presses
    ev, evn         the last 40 events (sounds / captions / notes), numbered so pages play each once
    t_level, t_total, done_at, splits   the level's start, the run's time, and each level's time
    sig_times       {pid: recent signal times} for the rate limit; dirty = something to send

Page -> server: pick_role / swap_role (lobby), use ({id, sym / dir}), push ({id, dir}), restart (respawn yourself),
skip_level / goto_level / restart_level (leader). Live "relay" messages: mv (position), clap, sig (signals), rtc
(voice set-up), each sent on to the others stripped of what their senses can't take.
"""
import json
import math
import os
import random
import re
import time

from .base import SeatedGame
from .paths import game_dir

ROLES = ("blind", "deaf", "mute")
ROLE_NAMES = {"blind": "Blind", "deaf": "Deaf", "mute": "Mute"}
SEES = {"blind": False, "deaf": True, "mute": True, None: True}       # None = spectator (watches like the mute)
HEARS = {"blind": True, "deaf": False, "mute": True, None: True}
CELL = 2.0
SYMBOLS = {
    "shapes": ["circle", "triangle", "square", "star", "moon", "wave"],
    "colors": ["red", "yellow", "green", "blue", "white", "purple"],
    "digits": ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
}
FLOORISH = set(".BDME~=")                 # plus any legend letter
SOLID = set("#_w")
PIT = set(" x")
INPUT_TYPES = {"plate", "button", "lever", "keypad", "dial", "zone"}
WHEN_TYPES = {"door", "bridge", "light", "speaker", "beam", "dark"}
SEE_ONLY = {"sign", "light"}
HEAR_ONLY = {"speaker"}
USE_REACH = 2.4                           # metres from a thing's spot you can press it
TAP_REACH = 2.5
SIG_RATE = 8                              # signal messages per second per player
MAX_SIG = 1500
LEVEL_DONE_PAUSE = 6.0
FALL_HEIGHT = 0.3                         # over a pit below this height (not mid-jump) = a fall
PUSH_REACH = 1.9                          # metres from the spot behind a crate you can push it from
SIG_RANGE = 40                            # a signal's point more than this far from the signaller is dropped
MAX_RTC = 12000                           # bytes in one voice set-up message
SETTLE_ROUNDS = 6                         # outputs that depend on outputs: this many passes at most
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]+|[&|!()]")


def _num(v, lo, hi, default=0.0):
    """A number from the page, clamped to lo..hi (default if it isn't a finite number)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(f):
        return default
    return max(lo, min(hi, f))


def _size(obj):
    """How big a message is as JSON (huge if it can't be written as JSON), for the size limits."""
    try:
        return len(json.dumps(obj, separators=(",", ":")))
    except (TypeError, ValueError):
        return 10 ** 9


# ---- Logic expressions: "plate1 & (lever2 | !lever3)" ---------------------------------------------------------
def parse_when(text):
    """A small parser for `when`. Returns a nested tuple, or raises ValueError."""
    toks = TOKEN_RE.findall(str(text))
    pos = [0]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else None

    def take():
        pos[0] += 1
        return toks[pos[0] - 1]

    def p_or():
        node = p_and()
        while peek() == "|":
            take()
            node = ("or", node, p_and())
        return node

    def p_and():
        node = p_not()
        while peek() == "&":
            take()
            node = ("and", node, p_not())
        return node

    def p_not():
        if peek() == "!":
            take()
            return ("not", p_not())
        if peek() == "(":
            take()
            node = p_or()
            if peek() != ")":
                raise ValueError("missing )")
            take()
            return node
        t = peek()
        if t is None or t in "&|!()":
            raise ValueError(f"expected a name in {text!r}")
        take()
        return ("id", t)

    if not toks:
        raise ValueError("empty")
    node = p_or()
    if pos[0] != len(toks):
        raise ValueError(f"unexpected {peek()!r} in {text!r}")
    return node


def eval_when(node, on):
    """Is a parsed `when` true, with `on` = {thing id: on/off}?"""
    k = node[0]
    if k == "id":
        return bool(on.get(node[1]))
    if k == "not":
        return not eval_when(node[1], on)
    if k == "and":
        return eval_when(node[1], on) and eval_when(node[2], on)
    return eval_when(node[1], on) or eval_when(node[2], on)


def when_ids(node, out=None):
    """Every thing id a parsed `when` names."""
    out = set() if out is None else out
    if node[0] == "id":
        out.add(node[1])
    else:
        for n in node[1:]:
            when_ids(n, out)
    return out


# ---- Levels -------------------------------------------------------------------------------------------------------
def levels_dir():
    """party/senseless/levels/ on the site."""
    return os.path.join(game_dir("senseless"), "levels")


def level_order():
    """The level ids in play order (levels/index.json), or just the test level if that file is missing."""
    try:
        with open(os.path.join(levels_dir(), "index.json"), encoding="utf-8") as f:
            ids = json.load(f).get("levels") or []
    except (OSError, ValueError, AttributeError):
        ids = []
    ids = [i for i in ids if isinstance(i, str) and ID_RE.match(i)]
    return ids or ["l0-test"]


_NAMES = {}


def level_names():
    """[(level id, level name)] in play order, for the lobby's "Start at" list. Names are cached per file change."""
    out = []
    for lid in level_order():
        path = os.path.join(levels_dir(), lid + ".json")
        try:
            mt = os.path.getmtime(path)
        except OSError:
            continue
        if _NAMES.get(lid, (None,))[0] != mt:
            try:
                with open(path, encoding="utf-8") as f:
                    name = str(json.load(f).get("name") or lid)[:40]
            except (OSError, ValueError, AttributeError):
                name = lid
            _NAMES[lid] = (mt, name)
        out.append((lid, _NAMES[lid][1]))
    return out


def load_level(level_id):
    """Read and check one level file (raises OSError / ValueError)."""
    with open(os.path.join(levels_dir(), level_id + ".json"), encoding="utf-8") as f:
        raw = json.load(f)
    return check_level(raw)


def at_cell(at):
    """[c, r] or [c, r, side] -> (c, r, side|None)."""
    if not isinstance(at, (list, tuple)) or len(at) < 2:
        raise ValueError(f"bad at {at!r}")
    side = at[2] if len(at) > 2 else None
    if side not in (None, "n", "s", "e", "w"):
        raise ValueError(f"bad side {side!r}")
    return int(at[0]), int(at[1]), side


def check_level(raw):
    """Check a level file and return it with its expressions parsed (things[id]["_when"]). Raises ValueError with a
    readable message if something is wrong (the bot test prints it)."""
    if not isinstance(raw, dict):
        raise ValueError("a level is a JSON object")
    lv = dict(raw)
    rows = lv.get("map")
    if not isinstance(rows, list) or not rows or not all(isinstance(r, str) for r in rows):
        raise ValueError("map must be a list of strings")
    w = max(len(r) for r in rows)
    lv["map"] = [r.ljust(w, "#") for r in rows]
    lv["w"], lv["h"] = w, len(rows)
    legend = lv.get("legend") or {}
    if not isinstance(legend, dict):
        raise ValueError("legend must be an object")
    spawns = {}
    for r, row in enumerate(lv["map"]):
        for c, ch in enumerate(row):
            if ch in "BDM":
                spawns[{"B": "blind", "D": "deaf", "M": "mute"}[ch]] = [c, r]
    for role in ROLES:
        if role not in spawns:
            raise ValueError(f"map has no spawn for {role} ({role[0].upper()})")
    lv["spawns"] = spawns
    things = {}
    for t in lv.get("things") or []:
        if not isinstance(t, dict) or not ID_RE.match(str(t.get("id", ""))):
            raise ValueError(f"thing without a good id: {t!r}")
        if t["id"] in things:
            raise ValueError(f"two things called {t['id']}")
        t = dict(t)
        c, r, side = at_cell(t.get("at"))
        if not (0 <= c < w and 0 <= r < len(rows)):
            raise ValueError(f"{t['id']} is off the map at {t.get('at')}")
        t["_cell"] = (c, r)
        t["_side"] = side
        typ = t.get("type")
        if typ not in INPUT_TYPES | WHEN_TYPES | {"sign", "crate", "exit", "note"}:
            raise ValueError(f"{t['id']}: unknown type {typ!r}")
        things[t["id"]] = t
    for t in things.values():
        if "when" in t:
            try:
                t["_when"] = parse_when(t["when"])
            except ValueError as e:
                raise ValueError(f"{t['id']}.when: {e}")
            missing = when_ids(t["_when"]) - set(things)
            if missing:
                raise ValueError(f"{t['id']}.when names things that don't exist: {', '.join(sorted(missing))}")
        typ = t["type"]
        if typ in ("keypad", "dial"):
            sym = t.get("symbols") or ("digits" if typ == "dial" else "shapes")
            if sym not in SYMBOLS:
                raise ValueError(f"{t['id']}: unknown symbols {sym!r}")
            t["symbols"] = sym
        if typ == "keypad":
            code = t.get("code", "random:4")
            if isinstance(code, str):
                m = re.match(r"^random:(\d)$", code)
                if not m or not 1 <= int(m.group(1)) <= 8:
                    raise ValueError(f"{t['id']}.code: use a list of symbols or 'random:N'")
            elif not isinstance(code, list) or not code or any(x not in SYMBOLS[t["symbols"]] for x in code):
                raise ValueError(f"{t['id']}.code: symbols must come from {t['symbols']}")
        if typ == "dial":
            t["positions"] = int(_num(t.get("positions", len(SYMBOLS[t["symbols"]])), 2, 24, 6))
        for ref_key in ("show", "play"):
            ref = t.get(ref_key)
            if ref is not None:
                parts = str(ref).split(":")
                if len(parts) not in (2, 3) or parts[0] != "code" or parts[1] not in things:
                    raise ValueError(f"{t['id']}.{ref_key}: {ref!r} isn't code:<keypad or dial id>[:n]")
        for cell in t.get("cells") or []:
            at_cell(cell)
    for cp in lv.get("checkpoints") or []:
        if not isinstance(cp, dict) or not isinstance(cp.get("at"), list) or len(cp["at"]) != 3:
            raise ValueError("a checkpoint needs at: three [col, row] spots (blind, deaf, mute)")
    lv["_things"] = things
    return lv


def cell_of(x, z):
    """The map cell (col, row) a world position is in."""
    return int(math.floor(x / CELL)), int(math.floor(z / CELL))


def centre(c, r):
    """The world position [x, z] of a cell's middle."""
    return [c * CELL + CELL / 2, r * CELL + CELL / 2]


class Senseless(SeatedGame):
    id = "senseless"
    name = "ACE Senseless"
    min_players = 1
    max_players = 3
    spectate = True
    options = {
        "mode": [("team", "Full team: blind, deaf and mute"), ("practice", "Practice: 1 or 2 players")],
        "start": [("first", "From the first level"), ("pick", "Carry on from the furthest level reached")],
    }
    lobby_text = "Three players: pick who's blind, deaf and mute, then the leader starts."

    def all_options(self):
        """The room options, plus a chapter select: one "Start at" choice per level in levels/index.json, so a team
        can replay any level (or jump to the one they got stuck on) without playing the whole run again."""
        opts = dict(super().all_options())
        opts["start"] = list(self.options["start"]) + [
            (f"lv:{lid}", f"Start at {i + 1}: {name}") for i, (lid, name) in enumerate(level_names())]
        return opts

    def __init__(self):
        self.furthest = 0                      # furthest level any team has reached since the server started

    # ---- State ------------------------------------------------------------------------------------------------
    def new_state(self, options=None, old=None):
        """base.py's state plus the run's keys (see the top). Role picks carry over to the next game."""
        s = super().new_state(options, old)
        s.update({"picks": dict((old or {}).get("picks") or {}), "roles": {}, "phase": "lobby", "level_i": 0,
                  "level_id": "", "things": {}, "codes": {}, "entry": {}, "dial": {}, "crates": {}, "pos": {},
                  "cp": 0, "tp": {}, "ev": [], "evn": 0, "dirty": False, "falls": {r: 0 for r in ROLES},
                  "claps": 0, "t_level": 0, "t_total": 0.0, "done_at": 0, "seen_notes": [], "splits": [],
                  "sig_times": {}, "presses": 0})
        return s

    def check_start(self, room, pids):
        """A full team needs exactly three; practice works with one or two."""
        if self.option(room.state, "mode") == "team":
            if len(pids) != 3:
                return "A full team is exactly three players. Pick Practice to try it with fewer."
        elif not pids:
            return "Take a seat first."
        return None

    @staticmethod
    def option(s, key):
        """One of the leader's options (None if not set)."""
        return (s.get("options") or {}).get(key)

    # ---- Lobby: role picks -------------------------------------------------------------------------------------
    def handle(self, room, pid, action, data):
        """Lobby role picks (anyone in the room); everything else goes through base.py to play()."""
        s = room.state
        if action == "pick_role":
            if self.in_game(s):
                return "Roles are set for this game."
            role = str(data.get("role", ""))
            if role not in ROLES + ("any",):
                return "Pick blind, deaf, mute or any."
            if role != "any":
                for q, r in list(s["picks"].items()):
                    if r == role and q != pid and room.players.get(q, {}).get("role") == "player":
                        return f"{room.players[q]['name']} already picked {ROLE_NAMES[role]}."
            s["picks"][pid] = role
            return None
        if action == "swap_role":                 # leader: set someone's role in the lobby
            if not room.is_host(pid):
                return "Only the leader can set other people's roles."
            if self.in_game(s):
                return "Roles are set for this game."
            target = str(data.get("player", ""))
            role = str(data.get("role", ""))
            if target not in room.players or role not in ROLES + ("any",):
                return "Pick a player and a role."
            for q, r in list(s["picks"].items()):
                if r == role and q != target:
                    s["picks"][q] = "any"
            s["picks"][target] = role
            return None
        return super().handle(room, pid, action, data)

    # ---- Starting a level -------------------------------------------------------------------------------------------
    def begin(self, room, s):
        """Hand out roles (picks first, the rest at random) and load the first level (or the furthest reached)."""
        seats = s["seats"]
        picks = {i: s["picks"].get(q, "any") for i, q in enumerate(seats)}
        roles = {}
        taken = set()
        for i, r in picks.items():
            if r in ROLES and r not in taken:
                roles[i] = r
                taken.add(r)
        free = [r for r in ROLES if r not in taken]
        random.shuffle(free)
        for i in range(len(seats)):
            if i not in roles:
                roles[i] = free.pop()
        s["roles"] = {str(i): r for i, r in roles.items()}
        # names are fixed for the run: a rename mid-game can't smuggle words to the others
        s["names"] = {q: room.players.get(q, {}).get("name", "Player") for q in seats}
        order = level_order()
        want = str(self.option(s, "start") or "first")
        if want.startswith("lv:") and want[3:] in order:
            start = order.index(want[3:])           # chapter select: straight to that level
        else:
            start = min(self.furthest, len(order) - 1) if want == "pick" else 0
        s["t_total"] = 0.0
        err = self.load(s, start)
        if err:
            return err
        names = ", ".join(f"{self.seat_name(room, s, i)} is {ROLE_NAMES[r].lower()}" for i, r in sorted(roles.items()))
        self._log(s, f"Lights out. {names}.")
        return None

    def role_of(self, s, seat):
        """The role of a seat (None for watchers)."""
        if seat is None:
            return None
        return s["roles"].get(str(seat))

    def seat_of_role(self, s, role):
        """The seat playing a role, or None (practice games leave roles empty)."""
        for k, r in s["roles"].items():
            if r == role:
                return int(k)
        return None

    def load(self, s, i):
        """Start level i: fresh thing states, new random codes, everyone at their spawn. Returns an error or None."""
        order = level_order()
        if not 0 <= i < len(order):
            return "There's no such level."
        try:
            lv = load_level(order[i])
        except (OSError, ValueError) as e:
            return f"Level {order[i]} couldn't load: {e}"
        s["level_i"], s["level_id"] = i, order[i]
        s["_lv"] = lv                     # parsed level (kept out of views; see level_view)
        s["things"] = {}
        s["codes"], s["entry"], s["dial"], s["crates"] = {}, {}, {}, {}
        for tid, t in lv["_things"].items():
            typ = t["type"]
            if typ == "lever":
                s["things"][tid] = bool(t.get("start"))
            else:
                s["things"][tid] = False
            if typ == "keypad":
                code = t.get("code", "random:4")
                if isinstance(code, str):
                    n = int(code.split(":")[1])
                    code = [random.choice(SYMBOLS[t["symbols"]]) for _ in range(n)]
                s["codes"][tid] = list(code)
                s["entry"][tid] = []
            if typ == "dial":
                n = t["positions"]
                s["dial"][tid] = int(t.get("startPos", 0)) % n
            if typ == "crate":
                s["crates"][tid] = list(t["_cell"])
        for tid, t in lv["_things"].items():           # dial targets after the keypads exist (they can point at codes)
            if t["type"] == "dial":
                s["codes"][tid] = [self._dial_target(s, t)]
        s["pos"] = {}
        old_tp = s.get("tp") or {}
        s["tp"] = {}
        for k, role in s["roles"].items():
            c, r = lv["spawns"][role]
            x, z = centre(c, r)
            s["pos"][k] = [x, 0, z, 0]
            # the count carries over from the last level, so pages always see a new number and move
            s["tp"][k] = {"n": (old_tp.get(k) or {}).get("n", 0) + 1, "at": [x, z]}
        s["cp"] = 0
        s["phase"] = "play"
        s["t_level"] = time.time()
        s["done_at"] = 0
        s["seen_notes"] = []
        s["held"] = {}
        self.furthest = max(self.furthest, i)
        self.settle(s, quiet=True)
        self.event(s, "level_start", None, sense="both")
        return None

    def _dial_target(self, s, t):
        """The symbol a dial must be turned to: a fixed position, another keypad's code ("code:id:n"), or random."""
        target = t.get("target", "random")
        syms = SYMBOLS[t["symbols"]]
        n = t["positions"]
        if isinstance(target, (int, float)) and not isinstance(target, bool):
            return syms[int(target) % n % len(syms)] if n <= len(syms) else str(int(target) % n)
        if isinstance(target, str) and target.startswith("code:"):
            val = self.code_ref(s, target)
            if val:
                return val[0]
        pos = random.randrange(1, n)                  # never the start position, or it's solved already
        return syms[pos % len(syms)] if n <= len(syms) else str(pos)

    def dial_index(self, s, t, sym):
        """The dial position a symbol is at (dials with more positions than symbols are numbered)."""
        syms = SYMBOLS[t["symbols"]]
        if sym in syms and t["positions"] <= len(syms):
            return syms.index(sym)
        try:
            return int(sym) % t["positions"]
        except (TypeError, ValueError):
            return 0

    def code_ref(self, s, ref):
        """ "code:<id>" = that keypad/dial's whole code, "code:<id>:<n>" = just its nth symbol; None if missing."""
        parts = str(ref).split(":")
        code = s["codes"].get(parts[1]) if len(parts) > 1 else None
        if code is None:
            return None
        if len(parts) == 3:
            try:
                return [code[int(parts[2])]]
            except (ValueError, IndexError):
                return None
        return list(code)

    # ---- The world's rules ----------------------------------------------------------------------------------------
    def cell_char(self, s, c, r):
        """The map letter at a cell ("#" = wall outside the map)."""
        lv = s["_lv"]
        if not (0 <= r < lv["h"] and 0 <= c < lv["w"]):
            return "#"
        return lv["map"][r][c]

    def door_at(self, s, c, r):
        """The id of the door in this cell, or None."""
        for tid, t in s["_lv"]["_things"].items():
            if t["type"] == "door" and t["_cell"] == (c, r):
                return tid
        return None

    def bridged(self, s, c, r):
        """Can you cross this pit cell: an extended bridge over it, or a crate pushed into it?"""
        for tid, t in s["_lv"]["_things"].items():
            if t["type"] == "bridge" and s["things"].get(tid):
                if [c, r] in [list(x[:2]) for x in t.get("cells") or [list(t["_cell"])]]:
                    return True
        return any(v == [c, r] for v in s["crates"].values() if self.cell_char(s, *v) in PIT)

    def is_pit(self, s, c, r):
        """A pit you'd fall into."""
        return self.cell_char(s, c, r) in PIT and not self.bridged(s, c, r)

    def walkable(self, s, c, r):
        """Not a wall and not a shut door (pits count as walkable: you can walk into them)."""
        ch = self.cell_char(s, c, r)
        if ch in SOLID:
            return False
        d = self.door_at(s, c, r)
        if d and not s["things"].get(d):
            return False
        return True

    def players_in(self, s, c, r, role=None):
        """How many players (of one role, if given) stand in this cell."""
        n = 0
        for k, p in s["pos"].items():
            if role and s["roles"].get(k) != role:
                continue
            if cell_of(p[0], p[2]) == (c, r):
                n += 1
        return n

    def settle(self, s, quiet=False):
        """Work out every thing's on/off from positions, inputs and `when`, and make the sounds of what changed."""
        lv = s["_lv"]
        before = dict(s["things"])
        now = time.time()
        for tid, t in lv["_things"].items():
            typ = t["type"]
            if typ == "plate":
                c, r = t["_cell"]
                n = self.players_in(s, c, r, t.get("role"))
                n += sum(1 for v in s["crates"].values() if tuple(v) == (c, r))
                s["things"][tid] = n >= int(_num(t.get("need", 1), 1, 3, 1))
            elif typ == "zone":
                cells = [tuple(x[:2]) for x in t.get("cells") or [list(t["_cell"])]]
                s["things"][tid] = any(self.players_in(s, c, r, t.get("role")) for c, r in cells)
            elif typ == "button" and t.get("hold") and s["things"].get(tid):
                if now >= s["held"].get(tid, 0):
                    s["things"][tid] = False
            elif typ == "dial":
                s["things"][tid] = self.dial_index(s, t, s["codes"][tid][0]) == s["dial"][tid]
        for _ in range(SETTLE_ROUNDS):                # outputs can depend on outputs: settle a few rounds
            changed = False
            for tid, t in lv["_things"].items():
                if t["type"] in WHEN_TYPES:
                    # With no `when`, doors and dark zones start off (shut / lit) and the rest start on.
                    v = eval_when(t["_when"], s["things"]) if "_when" in t else (t["type"] not in ("door", "dark"))
                    if t["type"] == "door" and t.get("stay") and before.get(tid):    # a "stay" door never shuts again
                        v = True
                    if s["things"].get(tid) != v:
                        s["things"][tid] = v
                        changed = True
            if not changed:
                break
        for tid, t in lv["_things"].items():
            was, now_on = bool(before.get(tid)), bool(s["things"].get(tid))
            if was == now_on or tid not in before or quiet:
                continue
            at = self.thing_pos(t)
            typ = t["type"]
            label = t.get("label") or {"door": "door", "bridge": "bridge", "plate": "plate"}.get(typ, typ)
            if typ == "door":
                self.event(s, "door_open" if now_on else "door_close", at, cap=f"{label} {'grinds open' if now_on else 'slams shut'}")
            elif typ == "bridge":
                self.event(s, "door_open" if now_on else "door_close", at, cap=f"{label} {'slides out' if now_on else 'retracts'}")
            elif typ == "plate":
                self.event(s, "plate_on" if now_on else "plate_off", at, cap="plate clicks")
            elif typ == "button" and not now_on:
                self.event(s, "plate_off", at, cap=f"{label} pops back")
            elif typ == "dial" and now_on:
                self.event(s, "keypad_ok", at, cap=f"{label} clunks into place")
            elif typ == "dark":
                self.event(s, "lights_on" if now_on else "lights_off", at, sense="both", cap=f"lights {'on' if now_on else 'off'}")
            elif typ == "beam":
                self.event(s, "beam_off" if not now_on else "beam_on", at, cap=f"laser {'off' if not now_on else 'on'}")
            s["dirty"] = True

    def thing_pos(self, t):
        """Where a thing is in the world [x, y, z]: its cell's middle, or on one wall of it (`side`)."""
        c, r = t["_cell"]
        x, z = centre(c, r)
        side = t.get("_side")
        off = {"n": (0, -0.9), "s": (0, 0.9), "e": (0.9, 0), "w": (-0.9, 0)}.get(side, (0, 0))
        return [round(x + off[0], 2), float(t.get("y", 1.2 if side else 0.5)), round(z + off[1], 2)]

    def event(self, s, sound, at, sense="hear", cap="", who=None, extra=None):
        """Something happened that players notice: a sound (`sense` hear: the deaf only get a ripple and `cap`),
        or both (level start). Kept as a short numbered list; pages play the ones they haven't yet."""
        s["evn"] += 1
        e = {"n": s["evn"], "s": sound, "at": at, "sense": sense, "cap": cap}
        if who is not None:
            e["who"] = who
        if extra:
            e.update(extra)
        s["ev"].append(e)
        del s["ev"][:-40]
        s["dirty"] = True

    def respawn(self, s, k, why):
        """Send seat k back to the last checkpoint (or their spawn): fell, hit a beam, or pressed Restart."""
        lv = s["_lv"]
        role = s["roles"][k]
        cps = lv.get("checkpoints") or []
        if s["cp"] > 0 and s["cp"] - 1 < len(cps):
            c, r = cps[s["cp"] - 1]["at"][ROLES.index(role)][:2]
        else:
            c, r = lv["spawns"][role]
        x, z = centre(c, r)
        s["pos"][k] = [x, 0, z, s["pos"].get(k, [0, 0, 0, 0])[3]]
        # A new teleport number: the page jumps there, and "mv" messages with the old number are ignored (see relay).
        s["tp"][k] = {"n": (s["tp"].get(k) or {}).get("n", 0) + 1, "at": [x, z], "why": why}
        s["falls"][role] = s["falls"].get(role, 0) + 1
        self.event(s, "fall" if why == "fall" else "zap", None, cap="", who=int(k), sense="both",
                   extra={"why": why, "role": role})

    def on_move(self, s, k):
        """A player moved: pits, beams, checkpoints, plates and the exit."""
        if s.get("phase") != "play":
            return
        p = s["pos"][k]
        c, r = cell_of(p[0], p[2])
        lv = s["_lv"]
        if self.is_pit(s, c, r) and p[1] < FALL_HEIGHT:
            self.respawn(s, k, "fall")
        else:
            for tid, t in lv["_things"].items():
                if t["type"] == "beam" and t["_cell"] == (c, r) and s["things"].get(tid):
                    self.respawn(s, k, "beam")
                    break
        c, r = cell_of(s["pos"][k][0], s["pos"][k][2])
        for i, cp in enumerate(lv.get("checkpoints") or [], start=1):
            cells = cp.get("cells") or cp["at"]
            if i > s["cp"] and [c, r] in [list(x[:2]) for x in cells]:
                s["cp"] = i
                self.event(s, "checkpoint", None, sense="both", cap="checkpoint")
        for tid, t in lv["_things"].items():
            if t["type"] == "note" and tid not in s["seen_notes"] and t["_cell"] == (c, r):
                if not t.get("role") or t.get("role") == s["roles"][k]:
                    s["seen_notes"].append(tid)
                    self.event(s, "note", None, sense=t.get("sense", "both"), extra={"text": str(t.get("text", ""))[:400],
                                                                               "role": t.get("role")})
        self.settle(s)
        self.check_exit(s)

    def check_exit(self, s):
        """Everyone on the exit: the level is clear."""
        if s["phase"] != "play" or not s["pos"]:
            return
        for p in s["pos"].values():
            c, r = cell_of(p[0], p[2])
            if self.cell_char(s, c, r) != "E" and not any(
                    t["type"] == "exit" and t["_cell"] == (c, r) for t in s["_lv"]["_things"].values()):
                return
        took = time.time() - s["t_level"]
        s["t_total"] += took
        s["splits"].append({"level": s["level_id"], "name": s["_lv"].get("name", s["level_id"]), "secs": round(took)})
        s["phase"] = "done"
        s["done_at"] = time.time()
        self.event(s, "level_done", None, sense="both", cap="level clear")
        self._log(s, f"{s['_lv'].get('name', 'Level')} cleared in {self.clock(took)}.", "good")

    @staticmethod
    def clock(secs):
        """Seconds as m:ss."""
        secs = int(secs)
        return f"{secs // 60}:{secs % 60:02d}"

    def tick(self, room, now):
        """Pops held buttons back when their time's up, loads the next level after a clear, and sends any changes."""
        s = room.state
        if not self.in_game(s) or "_lv" not in s:
            return False
        if s["phase"] == "play":
            if any(s["_lv"]["_things"][t]["type"] == "button" and s["things"].get(t) and now >= s["held"].get(t, 1e18)
                   for t in s["held"]):
                self.settle(s)
        elif s["phase"] == "done" and now - s["done_at"] >= LEVEL_DONE_PAUSE:
            nxt = s["level_i"] + 1
            if nxt >= len(level_order()):
                s["phase"] = "won"
                self.finish(s, None, f"You escaped the Quiet Works in {self.clock(s['t_total'])}!", "good")
                s["dirty"] = True
            else:
                err = self.load(s, nxt)
                if err:
                    self.finish(s, None, err, "bad")
        if s.get("dirty"):
            s["dirty"] = False
            return True
        return False

    def skip(self, room, s):
        """The leader's Skip turn: skip this level (the last one ends the run)."""
        if s.get("phase") != "play":
            return "The next level is already on its way."
        nxt = s["level_i"] + 1
        if nxt >= len(level_order()):
            self.finish(s, None, "The leader ended the run on the last level.", "bad")
            return None
        return self.load(s, nxt)

    def skip_label(self, room, s):
        """For the "[Admin] X skipped ..." log line."""
        return "this level"

    # ---- Moves ----------------------------------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        """A seated player's move: use a thing, push a crate, respawn, or (leader) change level."""
        k = str(seat)
        if action == "restart":
            if s["phase"] != "play":
                return "Hang on, the next level is loading."
            self.respawn(s, k, "restart")
            self.settle(s)
            return None
        if action == "skip_level" or action == "goto_level" or action == "restart_level":
            if not room.is_host(room.state["seats"][seat]):
                return "Only the leader can change level."
            if action == "restart_level":
                i = s["level_i"]
            elif action == "skip_level":
                i = s["level_i"] + 1
                if i >= len(level_order()):
                    return "This is the last level."
            else:
                i = int(_num(data.get("level"), 0, 99, 0))
            name = self.seat_name(room, s, seat)
            err = self.load(s, i)
            if not err:
                self._log(s, f"[Admin] {name} {'restarted the level' if action == 'restart_level' else 'changed level'}.", "admin")
            return err
        if s["phase"] != "play":
            return "Hang on, the next level is loading."
        if action == "use":
            return self.use(room, s, k, data)
        if action == "push":
            return self.push(s, k, data)
        return "Unknown move."

    def near(self, s, k, t, reach=USE_REACH):
        """Is seat k within reach of thing t? (Positions come from the page, so the server checks every use.)"""
        p = s["pos"].get(k)
        if not p:
            return False
        at = self.thing_pos(t)
        return math.hypot(p[0] - at[0], p[2] - at[2]) <= reach

    def use(self, room, s, k, data):
        """Press a button, pull a lever, press a keypad pad or turn a dial."""
        tid = str(data.get("id", ""))
        t = s["_lv"]["_things"].get(tid)
        if not t:
            return "There's nothing like that here."
        if not self.near(s, k, t):
            return "Too far away to reach it."
        typ = t["type"]
        at = self.thing_pos(t)
        label = t.get("label") or typ
        s["presses"] += 1
        if typ == "button":
            s["things"][tid] = True
            if t.get("hold"):
                s["held"][tid] = time.time() + _num(t.get("hold"), 0.5, 120, 5)
            self.event(s, "button", at, cap=f"{label} clicks")
        elif typ == "lever":
            s["things"][tid] = not s["things"].get(tid)
            self.event(s, "lever", at, cap=f"{label} clanks")
        elif typ == "keypad":
            if s["things"].get(tid):
                return "That keypad is already open."
            syms = SYMBOLS[t["symbols"]]
            sym = data.get("sym")
            if isinstance(sym, (int, float)) and not isinstance(sym, bool) and 0 <= int(sym) < len(syms):
                sym = syms[int(sym)]
            if sym not in syms:
                return "Press one of the pads."
            entry = s["entry"][tid]
            entry.append(sym)
            self.event(s, "tone:" + sym, at, cap=f"{label} beeps", extra={"pad": tid, "sym": sym})
            code = s["codes"][tid]
            if len(entry) >= len(code):            # a whole code's worth pressed: right opens it, wrong starts over
                if entry == code:
                    s["things"][tid] = True
                    self.event(s, "keypad_ok", at, cap=f"{label} accepts the code")
                else:
                    self.event(s, "keypad_bad", at, cap=f"{label} buzzes: wrong code")
                s["entry"][tid] = []
        elif typ == "dial":
            d = 1 if _num(data.get("dir"), -1, 1, 1) >= 0 else -1
            s["dial"][tid] = (s["dial"][tid] + d) % t["positions"]
            self.event(s, "dial_tick", at, cap=f"{label} ticks", extra={"dial": tid, "pos": s["dial"][tid]})
        else:
            return "You can't use that."
        self.settle(s)
        return None

    def push(self, s, k, data):
        """Push a crate one cell, from behind it. It stops at walls, shut doors, other crates and people."""
        tid = str(data.get("id", ""))
        if tid not in s["crates"]:
            return "There's no crate like that."
        d = str(data.get("dir", ""))
        dc, dr = {"n": (0, -1), "s": (0, 1), "e": (1, 0), "w": (-1, 0)}.get(d, (None, None))
        if dc is None:
            return "Push which way?"
        c, r = s["crates"][tid]
        p = s["pos"].get(k)
        if not p:
            return "Too far away."
        cx, cz = centre(c, r)
        behind = (cx - dc * CELL, cz - dr * CELL)
        if math.hypot(p[0] - behind[0], p[2] - behind[1]) > PUSH_REACH:
            return "Stand behind the crate to push it."
        nc, nr = c + dc, r + dr
        if not self.walkable(s, nc, nr) or any(v == [nc, nr] for v in s["crates"].values()) or self.players_in(s, nc, nr):
            self.event(s, "knock", [cx, 0.5, cz], cap="crate thuds")
            return "It won't go that way."
        s["crates"][tid] = [nc, nr]
        x, z = centre(nc, nr)
        self.event(s, "crate", [x, 0.5, z], cap="crate scrapes")
        self.settle(s)
        return None

    # ---- Quick live messages: movement, voice set-up, signals, claps -----------------------------------------------
    def relay(self, room, pid, data):
        """Quick live messages. Returns the message to pass on: to everyone, or {"_each": {pid: msg}} when each
        person gets their own version, or {"_to": pid} for one person."""
        s = room.state
        t = data.get("t")
        if t == "rtc":                            # voice set-up works in the lobby too
            return self.rtc(room, pid, data)
        if not self.in_game(s) or "_lv" not in s:
            return None
        seat = self.seat_of(s, pid)
        if seat is None:
            return None
        k = str(seat)
        role = s["roles"].get(k)
        if t == "mv":
            p = data.get("p")
            if not isinstance(p, list) or len(p) < 3:
                return None
            lv = s["_lv"]
            x = _num(p[0], 0, lv["w"] * CELL)
            z = _num(p[1], 0, lv["h"] * CELL)
            yaw = round(_num(p[2], -10, 10), 2)
            if s["phase"] == "play" and s["tp"].get(k) and data.get("n") != s["tp"][k]["n"]:
                return None                       # an old position from before a respawn
            s["pos"][k] = [round(x, 2), 0, round(z, 2), yaw]
            self.on_move(s, k)
            return {"t": "mv", "id": pid, "p": [round(x, 2), round(z, 2), yaw], "m": round(_num(data.get("m"), 0, 2), 1),
                    "q": 1 if data.get("q") else 0}
        if not self._rate_ok(s, pid):             # claps and signals: SIG_RATE a second at most
            return None
        if t == "clap":                           # the blind's echo view; the deaf only see a ripple
            p = s["pos"].get(k) or [0, 0, 0, 0]
            s["claps"] += 1
            at = [p[0], 1.3, p[2]]
            out = {}
            for q in room.players:
                if q == pid:
                    continue
                r = self.role_of(s, self.seat_of(s, q))
                out[q] = {"t": "clap", "from": pid, "at": at} if HEARS.get(r, True) else {"t": "ripple", "from": pid, "at": at, "cap": "clap"}
            return {"_each": out}
        if t == "sig":
            return self.signal(room, s, pid, k, role, data)
        return None

    def rtc(self, room, pid, data):
        """A WebRTC set-up message for one other person in the room (offer / answer / ICE)."""
        to = str(data.get("to", ""))
        if to == pid or to not in room.players or _size(data.get("d")) > MAX_RTC:
            return None
        return {"t": "rtc", "from": pid, "d": data.get("d"), "_to": to}

    def _rate_ok(self, s, pid):
        """Fewer than SIG_RATE messages from this person in the last second (then this one counts)."""
        now = time.time()
        times = [x for x in s["sig_times"].get(pid, []) if now - x < 1.0]
        if len(times) >= SIG_RATE:
            s["sig_times"][pid] = times
            return False
        times.append(now)
        s["sig_times"][pid] = times
        return True

    def signal(self, room, s, pid, k, role, data):
        """A hand signal / ping / mark / tap / knock (SPEC section 3), sent to each player with only the parts their
        senses can take: no `see` for the blind, no `hear` for the deaf (a ripple instead), `feel` only to its target
        when close enough."""
        if _size(data) > MAX_SIG:
            return None
        kind = str(data.get("kind", ""))
        if kind not in ("gesture", "ping", "mark", "tap", "knock"):
            return None
        me = s["pos"].get(k) or [0, 0, 0, 0]
        at = data.get("at")
        if isinstance(at, list) and len(at) == 3:
            at = [round(_num(v, -1000, 1000), 2) for v in at]
            if math.hypot(at[0] - me[0], at[2] - me[2]) > SIG_RANGE:
                at = None
        else:
            at = None
        base = {"t": "sig", "kind": kind, "g": str(data.get("g", ""))[:40], "at": at, "from": pid, "role": role}
        see = data.get("see") if isinstance(data.get("see"), dict) else None
        hear = data.get("hear") if isinstance(data.get("hear"), dict) else None
        feel = data.get("feel") if isinstance(data.get("feel"), dict) else None
        feel_to = None
        if feel:
            q = str(feel.get("to", ""))
            qs = self.seat_of(s, q)
            if qs is not None:
                qp = s["pos"].get(str(qs))
                if qp and math.hypot(qp[0] - me[0], qp[2] - me[2]) <= TAP_REACH:
                    feel_to = q
        out = {}
        for q in room.players:
            if q == pid:
                continue
            r = self.role_of(s, self.seat_of(s, q))
            msg = dict(base)
            parts = 0
            if see and SEES.get(r, True):
                msg["see"] = see
                parts += 1
            if hear:
                if HEARS.get(r, True):
                    msg["hear"] = hear
                else:
                    msg["hear"] = {"ripple": at or [me[0], 1.2, me[2]]}
                parts += 1
            if feel_to == q:
                msg["feel"] = {k2: v for k2, v in feel.items() if k2 != "to"}
                parts += 1
            if parts:
                out[q] = msg
        return {"_each": out} if out else None

    # ---- What each player gets ------------------------------------------------------------------------------------
    def level_view(self, s, role):
        """The level as this role may know it: geometry for everyone; sight-only things and resolved codes only for
        people who can see; sound-only things only for people who can hear."""
        lv = s["_lv"]
        sees, hears = SEES.get(role, True), HEARS.get(role, True)
        things = []
        for tid, t in lv["_things"].items():
            typ = t["type"]
            sense = t.get("sense") or ("see" if typ in SEE_ONLY else "hear" if typ in HEAR_ONLY else "both")
            if typ == "note":
                continue                                  # notes arrive as events when someone reaches them
            if sense == "see" and not sees:
                continue
            if sense == "hear" and not hears and typ == "beam":
                continue                                  # humming wire: nothing about it reaches the deaf
            out = {k2: v for k2, v in t.items() if not k2.startswith("_") and k2 not in ("when", "code", "target")}
            out["at"] = list(t["at"])
            if sense == "hear" and not hears:             # the deaf see the speaker box, never its tune
                out.pop("sound", None)
                out.pop("play", None)
                out["silent"] = True
            elif out.get("play"):
                out["playRef"] = t["play"]                # which keypad/dial it belongs to (not the code itself)
                out["play"] = self.code_ref(s, t["play"])
            if out.get("show"):
                out["showRef"] = t["show"]
                out["show"] = self.code_ref(s, t["show"]) if sees else None
            if not sees:
                out.pop("text", None)
                out.pop("icon", None)
                out.pop("symbol", None)
                out.pop("color", None)
            things.append(out)
        return {"id": lv.get("id", s["level_id"]), "name": lv.get("name", ""), "intro": lv.get("intro", ""),
                "chapter": lv.get("chapter"), "palette": lv.get("palette", "works"), "map": lv["map"],
                "w": lv["w"], "h": lv["h"], "legend": lv.get("legend") or {}, "things": things,
                "spawns": lv["spawns"]}

    def event_view(self, e, role, seat):
        """One event as this role gets it: the deaf get a ripple + caption for a sound, the blind nothing for a sight,
        and a note meant for another role is just its number (so the count stays in step)."""
        sense = e["sense"]
        sees, hears = SEES.get(role, True), HEARS.get(role, True)
        if sense == "hear" and not hears:
            return {"n": e["n"], "ripple": e.get("at"), "cap": e.get("cap", "")}
        if sense == "see" and not sees:
            return {"n": e["n"]}
        out = dict(e)
        if e["s"] == "note" and e.get("role") and e["role"] != role:
            return {"n": e["n"]}
        return out

    def game_view(self, room, s, seat):
        """Everything this seat's senses allow: the level (level_view), thing states without sight-only ones for the
        blind, keypad entries as just a count for the blind, events filtered by event_view, and everyone's position."""
        role = self.role_of(s, seat)
        roles_public = {}
        for k, r in s["roles"].items():
            i = int(k)
            if i < len(s["seats"]):
                roles_public[s["seats"][i]] = r
        out = {"picks": {q: r for q, r in s["picks"].items() if q in room.players}, "roleOf": roles_public,
               "names": dict(s.get("names") or {}),
               "myRole": role, "phase": s.get("phase"), "levelI": s.get("level_i", 0), "levels": len(level_order()),
               "furthest": self.furthest}
        if "_lv" not in s:
            return out
        sees = SEES.get(role, True)
        out.update({
            "level": self.level_view(s, role),
            "things": {tid: v for tid, v in s["things"].items()
                       if sees or s["_lv"]["_things"][tid]["type"] not in SEE_ONLY},
            "entry": {tid: (list(v) if sees else len(v)) for tid, v in s["entry"].items()},
            "codeLen": {tid: len(v) for tid, v in s["codes"].items() if s["_lv"]["_things"][tid]["type"] == "keypad"},
            "dial": dict(s["dial"]),
            "crates": dict(s["crates"]),
            "cp": s["cp"],
            "tp": s["tp"].get(str(seat)) if seat is not None else None,
            "ev": [self.event_view(e, role, seat) for e in s["ev"][-30:]],
            "pos": {s["seats"][int(k)]: [p[0], p[2], p[3]] for k, p in s["pos"].items() if int(k) < len(s["seats"])},
            "tLevel": s["t_level"], "tTotal": round(s["t_total"]), "now": time.time(),
            "falls": dict(s["falls"]), "claps": s["claps"], "splits": s["splits"][-12:],
        })
        return out

    def spectator_view(self, room, view):
        """Watchers see what an unseated player sees (role None = sees and hears everything)."""
        return view
