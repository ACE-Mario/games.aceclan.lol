"""ACE Senseless: 3-player co-op "keep the machine from blowing" game (party/senseless/ on the site).

Dec 29 rebuild (the person: "extremely hard, make it like Bombanana", "no longer the open 3D world"). Senseless is now
short timed rounds in one room, all three players around one machine (the Kettle) that is about to blow:
  - blind: the only one with hands on the machine. They see its shape (fuses, keys, switches, the valve handle) but
    no colours, symbols, lamps or displays. They hear everything and can talk.
  - deaf: sees the whole machine in full colour, but can't touch it and hears nothing: no game sound, no voices.
    They can talk.
  - mute: has the repair manual (the rules for every module) and hears everything, but can't see the machine and
    can't talk. They answer with hand signals (only the deaf can see those) and knocks (heard by the blind).
So a typical module goes: deaf reads the colours aloud -> mute looks the rule up -> mute signs the answer to the deaf
or knocks it to the blind -> the blind does it. Sound clues (chime tunes, rattles) only reach the blind and the mute.

Modules (11 kinds, Dec 30): fuses, valve, chimes (ear), lamp (eye), rattle (ear), gauges, levers, plugs, whistle
(ear, the blind tunes by ear), keypad (code panel), telegraph (ear, morse). See FIRST_ROUND for when each turns up.

Each round is a few modules, a countdown and a few mistakes allowed. Blow up and the same round starts again at once
with a new machine; clear it and the next round has one more module. Hazards from round 3: blackouts (the deaf's
view goes dark) and steam (the hearers lose the machine's sound clues for a moment).

The server keeps every secret and sends each role only what its senses allow (game_view). The manual's rules live here
too (MANUAL) and only go to the mute (and practice players / watchers).

The old walk-around 3D escape ("the Quiet Works", levels/*.json) is still in senseless_works.py, not registered.

Phases: lobby -> brief (BRIEF_SECONDS: "Round 2, 3 modules") -> play -> clear (next round) or boom (same round again)
... -> won after the last round (or never, on Endless).

Page -> server: pick_role / swap_role (lobby), act {m, a, i}. Live (relay) messages: sig (mute's hand signals, to the
deaf), knock (mute -> heard by the blind), nudge (anyone), rtc (voice set-up).
"""
import random
import time

from .base import SeatedGame
from .util import num as _num

ROLES = ("blind", "deaf", "mute")
ROLE_NAMES = {"blind": "Blind", "deaf": "Deaf", "mute": "Mute"}
# What each role can do. "all" = practice players (see, hear, read and touch everything); None = watchers.
SEES = {"blind": False, "deaf": True, "mute": False, "all": True, None: True}      # sees the machine
HEARS = {"blind": True, "deaf": False, "mute": True, "all": True, None: True}
READS = {"blind": False, "deaf": False, "mute": True, "all": True, None: True}     # has the manual
HANDS = {"blind": True, "deaf": False, "mute": False, "all": True, None: False}    # can work the controls

BRIEF_SECONDS = 5          # the round card before the clock starts
BOOM_SECONDS = 5           # the explosion card before the same round starts again
CLEAR_SECONDS = 5          # the "defused" card before the next round
RATTLE_SUBMIT = 2.5        # seconds after the last press of the rattle button before the count is checked
HAZARD_SECONDS = 7         # how long a blackout or a steam burst lasts
SIG_RATE = 8               # live messages (signals, knocks, nudges) a second, at most, per person

# Dec 30 (person): no yellow, so it never sits next to green; pink instead. Every colour also shows a letter.
COLOURS = ["red", "blue", "pink", "white", "black", "green"]            # fuse colours
SHAPES = ["circle", "triangle", "square", "star", "moon", "wave"]
VALVE_COLOURS = ["red", "blue", "pink", "green"]
LAMP_COLOURS = ["red", "green", "blue", "pink"]
GAUGE_ZONES = ["green", "blue", "red"]

# Chime tunes: name -> three notes (low / mid / high), and the keys the manual says to press for it.
TUNES = {
    "rising":  (["low", "mid", "high"], ["star", "circle", "wave"]),
    "falling": (["high", "mid", "low"], ["moon", "square", "triangle"]),
    "valley":  (["high", "low", "high"], ["circle", "moon", "star"]),
    "hill":    (["low", "high", "low"], ["triangle", "wave", "square"]),
    "stairs":  (["low", "low", "high"], ["square", "star", "moon"]),
    "drop":    (["high", "high", "low"], ["wave", "triangle", "circle"]),
}
TUNE_NAMES = {"rising": "Rising", "falling": "Falling", "valley": "Valley", "hill": "Hill", "stairs": "Stairs",
              "drop": "Drop"}

# Rattle patterns (s = short buzz, l = long buzz) -> how many times to press the big button.
RATTLES = {"sss": 1, "ssl": 4, "sls": 2, "sll": 5, "lss": 3, "lsl": 1, "lls": 4, "lll": 2}

# Plug board: which cable colour goes in a socket with this symbol.
PLUG_FOR = {"circle": "red", "triangle": "blue", "square": "green", "star": "pink", "moon": "white", "wave": "black"}

# Telegraph letters: morse (. short, - long) and the button (1-4) the manual says to press.
TELEGRAPH = {"E": (".", 1), "T": ("-", 4), "A": (".-", 2), "N": ("-.", 3), "S": ("...", 2), "O": ("---", 1),
             "R": (".-.", 4), "D": ("-..", 3)}

# Module types by the round they first turn up in (Dec 30: six more, the person wanted lots more puzzles).
FIRST_ROUND = {"fuses": 1, "valve": 1, "chimes": 2, "gauges": 2, "lamp": 3, "levers": 3, "rattle": 4, "plugs": 4,
               "whistle": 4, "keypad": 5, "telegraph": 5}
MAX_MODULES = 6
TYPE_NAMES = {"fuses": "Fuse box", "valve": "Pressure valve", "chimes": "Chime lock", "lamp": "Signal lamp",
              "rattle": "Rattle box", "gauges": "Gauges", "levers": "Lever bank", "plugs": "Plug board",
              "whistle": "Steam whistle", "keypad": "Code panel", "telegraph": "Telegraph"}
# Sound-only modules are told apart by ear, so a machine has at most one of each.
EAR_ONLY = {"chimes", "rattle", "whistle", "telegraph"}

GESTURES = ({f"num:{n}" for n in range(1, 10)} | {f"col:{c}" for c in COLOURS}
            | {f"sym:{x}" for x in SHAPES} | {"yes", "no", "up", "down", "left", "right", "wait", "again", "done",
                                               "first", "last", "middle"})


# ---- The rules (the mute's manual). Text for the page + a solver the server uses -----------------------------------
def _ordinal(n):
    return {1: "1st", 2: "2nd", 3: "3rd"}.get(n, f"{n}th")


FUSE_RULES = {
    3: [("there's no red fuse", "pull the 2nd fuse"),
        ("the last fuse is white", "pull the last fuse"),
        ("there's more than one blue fuse", "pull the last blue fuse"),
        (None, "pull the 1st fuse")],
    4: [("there's exactly one pink fuse", "pull the pink fuse"),
        ("the 1st fuse is black", "pull the 2nd fuse"),
        ("there's no green fuse", "pull the last fuse"),
        (None, "pull the 3rd fuse")],
    5: [("there's more than one red fuse", "pull the 1st red fuse"),
        ("the last fuse is blue", "pull the 4th fuse"),
        ("there's no white fuse and no black fuse", "pull the 1st fuse"),
        (None, "pull the 2nd fuse")],
    6: [("there's no pink fuse", "pull the 3rd fuse"),
        ("there's exactly one white fuse", "pull the 4th fuse"),
        ("the 1st and last fuses are the same colour", "pull the 5th fuse"),
        (None, "pull the last fuse")],
}


def solve_fuses(cols):
    """The fuse to pull (0-based) for this row of colours, by FUSE_RULES (first rule that applies wins)."""
    n = len(cols)
    c = cols.count
    if n == 3:
        if c("red") == 0:
            return 1
        if cols[-1] == "white":
            return 2
        if c("blue") > 1:
            return max(i for i, x in enumerate(cols) if x == "blue")
        return 0
    if n == 4:
        if c("pink") == 1:
            return cols.index("pink")
        if cols[0] == "black":
            return 1
        if c("green") == 0:
            return 3
        return 2
    if n == 5:
        if c("red") > 1:
            return cols.index("red")
        if cols[-1] == "blue":
            return 3
        if c("white") == 0 and c("black") == 0:
            return 0
        return 1
    if c("pink") == 0:
        return 2
    if c("white") == 1:
        return 3
    if cols[0] == cols[-1]:
        return 4
    return 5


VALVE_RULES = {
    "red": "the number, take away 1",
    "blue": "half the number, rounded up",
    "pink": "9 take away the number",
    "green": "the number; if that's 5 or more, take away 4",
}


def solve_valve(colour, number):
    """How many clicks to turn the valve to (always 1-8)."""
    if colour == "red":
        v = number - 1
    elif colour == "blue":
        v = (number + 1) // 2
    elif colour == "pink":
        v = 9 - number
    else:
        v = number - 4 if number >= 5 else number
    return max(1, min(8, v))


LAMP_RULES = [
    "Switch 1 UP if any flash is red. Otherwise down.",
    "Switch 2 UP if the first and last flashes are the same colour. Otherwise down.",
    "Switch 3 UP if there's exactly one blue flash. Otherwise down.",
    "Then press SEND.",
]


def solve_lamp(seq):
    """The three switch positions (True = up) for a flash sequence."""
    return [("red" in seq), seq[0] == seq[-1], seq.count("blue") == 1]


GAUGE_RULES = [
    "If exactly one needle is in the RED, vent that gauge.",
    "Otherwise, if two or more needles are in the GREEN, vent the green one with the highest number.",
    "Otherwise, vent the gauge with the lowest number.",
    "If two gauges tie, vent the one further left.",
]


def solve_gauges(zones, nums):
    """Which gauge to vent (0-based)."""
    reds = [i for i, z in enumerate(zones) if z == "red"]
    if len(reds) == 1:
        return reds[0]
    greens = [i for i, z in enumerate(zones) if z == "green"]
    if len(greens) >= 2:
        return max(greens, key=lambda i: (nums[i], -i))
    return min(range(len(nums)), key=lambda i: (nums[i], i))


LEVER_RULES = [
    "Add up the four numbers.",
    "Even total: pull the levers from the smallest number to the largest.",
    "Odd total: pull them from the largest to the smallest.",
    "But if a lever shows 7, pull that one first, then carry on in order.",
]


def solve_levers(nums):
    """The order to pull the levers in (0-based indexes)."""
    order = sorted(range(4), key=lambda i: nums[i], reverse=sum(nums) % 2 == 1)
    if 7 in nums:
        i = nums.index(7)
        order.remove(i)
        order.insert(0, i)
    return order


KEYPAD_RULES = [
    "Read the four digit serial number on the panel's brass plate.",
    "1st digit to enter: the smallest digit in the serial.",
    "2nd digit: the largest digit in the serial.",
    "3rd digit: how many odd digits the serial has (if none, enter 9).",
]


def solve_keypad(serial):
    odd = sum(1 for d in serial if d % 2)
    return [min(serial), max(serial), odd or 9]


MANUAL = {
    "fuses": {
        "title": "Fuse box",
        "look": "A row of 3 to 6 coloured fuses. Ask the deaf player for the colours, left to right.",
        "pages": [{"head": f"{n} fuses", "rules": [f"If {a}, {b}." if a else f"Otherwise, {b}." for a, b in FUSE_RULES[n]]}
                  for n in (3, 4, 5, 6)],
        "tip": "Count fuses from the left. Only pull one: a wrong pull is a mistake.",
    },
    "valve": {
        "title": "Pressure valve",
        "look": "A gauge with a coloured light and one number on it. Ask the deaf player for both.",
        "pages": [{"head": f"{c.title()} light", "rules": [f"Turn to {VALVE_RULES[c]}."]} for c in VALVE_COLOURS],
        "tip": "The blind player turns the handle one click at a time (they can count the clicks), then pulls the lock lever. Turns are always 1 to 8.",
    },
    "chimes": {
        "title": "Chime lock",
        "look": "Four keys, each with a shape. The machine plays a three note tune every few seconds: only the blind player and you can hear it.",
        "pages": [{"head": TUNE_NAMES[t], "notes": TUNES[t][0], "tune": t,
                   "rules": ["Press: " + ", then ".join(TUNES[t][1]) + "."], "symbols": TUNES[t][1]} for t in TUNES],
        "tip": "Press Listen to hear each tune. Sign the shapes to the deaf player: they can see which key has which shape.",
    },
    "lamp": {
        "title": "Signal lamp",
        "look": "A lamp that flashes three colours, then pauses, over and over. Three switches and a SEND button.",
        "pages": [{"head": "Setting the switches", "rules": LAMP_RULES}],
        "tip": "Switches start down. The blind player can feel which way each one is.",
    },
    "gauges": {
        "title": "Gauges",
        "look": "Three round gauges, each with a coloured zone the needle sits in and a number. A VENT button under each.",
        "pages": [{"head": "Which one to vent", "rules": GAUGE_RULES}],
        "tip": "Vent only one. Count gauges from the left.",
    },
    "levers": {
        "title": "Lever bank",
        "look": "Four levers in a row, each with a number painted on it.",
        "pages": [{"head": "Pulling order", "rules": LEVER_RULES}],
        "tip": "A lever pulled out of order is a mistake, and all four spring back up.",
    },
    "plugs": {
        "title": "Plug board",
        "look": "Three sockets, each with a shape, and three loose coloured cables.",
        "pages": [{"head": "Cable for each socket", "table": [[sym, col] for sym, col in PLUG_FOR.items()], "kind": "plugs"}],
        "tip": "The blind player clicks a cable, then the socket it goes in. Sockets count from the left.",
    },
    "whistle": {
        "title": "Steam whistle",
        "look": "A whistle with a knob and a SET button. The machine hums one note every few seconds: only the blind player and you can hear it.",
        "pages": [{"head": "Tuning", "rules": ["Turn the knob: the whistle plays its note each click.",
                                                "Stop when the whistle sounds the same as the hum.",
                                                "Whistle too high? Turn left. Too low? Turn right.", "Then press SET."]}],
        "tip": "The blind player can do this by ear. Knock once for 'that's it', twice for 'not yet'.",
    },
    "keypad": {
        "title": "Code panel",
        "look": "A 3 by 3 keypad of digits (in a jumbled order) and a brass plate with a four digit serial number.",
        "pages": [{"head": "The code", "rules": KEYPAD_RULES}],
        "tip": "The keys are jumbled every time: the deaf player has to say where each digit is.",
    },
    "telegraph": {
        "title": "Telegraph",
        "look": "A telegraph that beeps one letter in short and long beeps every few seconds, and four buttons numbered 1 to 4. Only the blind player and you can hear it.",
        "pages": [{"head": "Letters", "table": [[f"{l}", m, b] for l, (m, b) in TELEGRAPH.items()], "kind": "morse"}],
        "tip": "Knock the button number to the blind player.",
    },
    "rattle": {
        "title": "Rattle box",
        "look": "A box with one big button that buzzes three times, short or long, every few seconds. Only the blind player and you can hear it.",
        "pages": [{"head": "Buzz pattern", "table": [[p.replace("s", "short ").replace("l", "long ").strip(), n, p]
                                                     for p, n in RATTLES.items()]}],
        "tip": "Press the big button that many times, then wait. Knock the number to the blind player.",
    },
}


class Senseless(SeatedGame):
    id = "senseless"
    name = "ACE Senseless"
    min_players = 1
    max_players = 3
    spectate = True
    options = {
        "mode": [("team", "Full team: blind, deaf and mute"), ("practice", "Practice: 1 or 2 players, no senses taken")],
        "length": [("5", "A shift of 5 rounds"), ("3", "A quick shift: 3 rounds"), ("8", "A long shift: 8 rounds"),
                   ("endless", "Endless: as far as you can get")],
        "mistakes": [("3", "3 mistakes allowed a round"), ("5", "5 mistakes (relaxed)"), ("1", "1 mistake (hard)")],
        "clock": [("normal", "Normal clock"), ("relaxed", "Relaxed clock (half as much again)"),
                  ("tight", "Tight clock")],
    }
    lobby_text = "Three players: pick who's blind, deaf and mute, then the leader starts the shift."

    def __init__(self):
        self.rng = random.Random()

    # ---- State --------------------------------------------------------------------------------------------------
    def new_state(self, options=None, old=None):
        """base.py's state plus the shift's keys. Role picks carry over to the next game."""
        s = super().new_state(options, old)
        s.update({"picks": dict((old or {}).get("picks") or {}), "roles": {}, "names": {}, "phase": "lobby",
                  "round": 0, "attempt": 0, "modules": [], "strikes": 0, "t_end": 0.0, "t_phase": 0.0,
                  "ev": [], "evn": 0, "dirty": False, "dark_until": 0.0, "steam_until": 0.0, "next_hazard": 0.0,
                  "booms": 0, "best": 0, "t_total": 0.0, "splits": [], "sig_times": {}, "mid": 0})
        return s

    @staticmethod
    def option(s, key):
        return (s.get("options") or {}).get(key)

    def check_start(self, room, pids):
        """A full team needs exactly three; practice works with one or two."""
        if self.option(room.state, "mode") == "team":
            if len(pids) != 3:
                return "A full team is exactly three players. Pick Practice to try it with fewer."
        elif not pids:
            return "Take a seat first."
        return None

    def rounds(self, s):
        """How many rounds this shift has (None = endless)."""
        v = self.option(s, "length") or "5"
        return None if v == "endless" else int(v)

    def max_strikes(self, s):
        return int(self.option(s, "mistakes") or "3")

    # ---- Lobby: role picks (same as the old game) ----------------------------------------------------------------
    def handle(self, room, pid, action, data):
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
        if action == "swap_role":
            if not room.is_host(pid):
                return "Only the leader can set other people's roles."
            if self.in_game(s):
                return "Roles are set for this game."
            target, role = str(data.get("player", "")), str(data.get("role", ""))
            if target not in room.players or role not in ROLES + ("any",):
                return "Pick a player and a role."
            for q, r in list(s["picks"].items()):
                if r == role and q != target:
                    s["picks"][q] = "any"
            s["picks"][target] = role
            return None
        return super().handle(room, pid, action, data)

    def begin(self, room, s):
        """Hand out roles (picks first, the rest at random; practice = everyone gets every sense) and brief round 1."""
        seats = s["seats"]
        if self.option(s, "mode") == "practice":
            s["roles"] = {str(i): "all" for i in range(len(seats))}
        else:
            picks = {i: s["picks"].get(q, "any") for i, q in enumerate(seats)}
            roles, taken = {}, set()
            for i, r in picks.items():
                if r in ROLES and r not in taken:
                    roles[i] = r
                    taken.add(r)
            free = [r for r in ROLES if r not in taken]
            self.rng.shuffle(free)
            for i in range(len(seats)):
                if i not in roles:
                    roles[i] = free.pop()
            s["roles"] = {str(i): r for i, r in roles.items()}
        # names are fixed for the shift: a rename mid-game can't smuggle words to the others
        s["names"] = {q: room.players.get(q, {}).get("name", "Player") for q in seats}
        s["t_total"], s["booms"], s["splits"] = 0.0, 0, []
        self.brief(s, 1)
        who = ", ".join(f"{self.seat_name(room, s, int(k))} is {ROLE_NAMES.get(r, 'on everything').lower()}"
                        for k, r in sorted(s["roles"].items()))
        self._log(s, f"Shift starts. {who}.")
        return None

    def role_of(self, s, seat):
        if seat is None:
            return None
        return s["roles"].get(str(seat))

    # ---- Building a machine --------------------------------------------------------------------------------------
    def round_types(self, n):
        """The module types for round n: one more module each round (2 to MAX_MODULES). Every type that unlocks this
        round is on it; the rest is a random mix of what's unlocked (each type at most once while there's room)."""
        count = min(MAX_MODULES, n + 1)
        unlocked = [t for t, r in FIRST_ROUND.items() if r <= n]
        newest = [t for t, r in FIRST_ROUND.items() if r == n]
        types = list(newest)                                   # the new type always shows up the round it unlocks
        rest = [t for t in unlocked if t not in types]
        self.rng.shuffle(rest)
        types += rest
        # One chime lock and one rattle box at most: they're told apart by ear only, so two of a kind would leave the
        # mute guessing which one a tune came from.
        while len(types) < count:
            pool = [t for t in unlocked if t not in EAR_ONLY or t not in types]
            types.append(self.rng.choice(pool))
        types = types[:count]
        self.rng.shuffle(types)
        return types

    def clock_for(self, s, count):
        """Seconds on the clock for a machine of `count` modules."""
        secs = 60 + 70 * count
        k = {"relaxed": 1.5, "tight": 0.75}.get(self.option(s, "clock") or "normal", 1.0)
        return int(round(secs * k / 5) * 5)

    def make_module(self, s, typ):
        """A new module of this type with random settings (the secret part never leaves the server as is)."""
        s["mid"] += 1
        m = {"id": f"m{s['mid']}", "type": typ, "solved": False}
        r = self.rng
        if typ == "fuses":
            n = r.choice([3, 4, 5, 6])
            m["cols"] = [r.choice(COLOURS) for _ in range(n)]
            m["cut"] = []
            m["answer"] = solve_fuses(m["cols"])
        elif typ == "valve":
            m["colour"], m["number"] = r.choice(VALVE_COLOURS), r.randint(1, 9)
            m["pos"] = 0
            m["answer"] = solve_valve(m["colour"], m["number"])
        elif typ == "chimes":
            tune = r.choice(list(TUNES))
            need = TUNES[tune][1]
            decoy = r.choice([x for x in SHAPES if x not in need])
            keys = need + [decoy]
            r.shuffle(keys)
            m.update({"tune": tune, "keys": keys, "progress": 0})
        elif typ == "lamp":
            m["seq"] = [r.choice(LAMP_COLOURS) for _ in range(3)]
            m["switches"] = [False, False, False]
            m["answer"] = solve_lamp(m["seq"])
        elif typ == "rattle":
            m["pattern"] = r.choice(list(RATTLES))
            m["answer"] = RATTLES[m["pattern"]]
            m["presses"], m["last_press"] = 0, 0.0
        elif typ == "gauges":
            m["zones"] = [r.choice(GAUGE_ZONES) for _ in range(3)]
            m["nums"] = [r.randint(1, 9) for _ in range(3)]
            m["answer"] = solve_gauges(m["zones"], m["nums"])
            m["vented"] = []
        elif typ == "levers":
            m["nums"] = r.sample(range(1, 10), 4)
            m["answer"] = solve_levers(m["nums"])
            m["pulled"] = []
        elif typ == "plugs":
            socks = r.sample(SHAPES, 3)
            cables = [PLUG_FOR[x] for x in socks]
            r.shuffle(cables)
            m.update({"sockets": socks, "cables": cables, "plugged": {}})
        elif typ == "whistle":
            m["target"] = r.randint(1, 7)
            m["pos"] = 0
        elif typ == "keypad":
            m["serial"] = [r.randint(1, 9) for _ in range(4)]
            m["keys"] = r.sample(range(1, 10), 9)
            m["answer"] = solve_keypad(m["serial"])
            m["progress"] = 0
        elif typ == "telegraph":
            m["letter"] = r.choice(list(TELEGRAPH))
            m["morse"], m["answer"] = TELEGRAPH[m["letter"]]
        return m

    def brief(self, s, n):
        """Round n's card (BRIEF_SECONDS), with a fresh machine built now so the card can say what's on it."""
        s["round"] = n
        s["phase"] = "brief"
        s["t_phase"] = time.time()
        s["modules"] = [self.make_module(s, t) for t in self.round_types(n)]
        s["strikes"] = 0
        s["clock"] = self.clock_for(s, len(s["modules"]))
        s["t_end"] = 0.0
        s["dark_until"] = s["steam_until"] = 0.0
        s["attempt"] += 1
        self.event(s, "brief", "both", round=n)

    def start_clock(self, s):
        now = time.time()
        s["phase"] = "play"
        s["t_phase"] = now
        s["t_end"] = now + s["clock"]
        s["next_hazard"] = now + self.rng.uniform(25, 45) if s["round"] >= 3 else 0.0
        self.event(s, "go", "both")

    # ---- Events: one-shot sounds / flashes, each tagged with who may get it --------------------------------------
    def event(self, s, name, sense, **extra):
        """sense: see (never to the blind or the mute), hear (never to the deaf) or both."""
        s["evn"] += 1
        e = {"n": s["evn"], "s": name, "sense": sense}
        e.update(extra)
        s["ev"].append(e)
        del s["ev"][:-40]
        s["dirty"] = True

    def strike(self, s, m, why):
        s["strikes"] += 1
        self.event(s, "strike", "both", m=m["id"], why=why)
        if s["strikes"] >= self.max_strikes(s):
            self.boom(s, "Too many mistakes.")

    def boom(self, s, why):
        s["phase"] = "boom"
        s["t_phase"] = time.time()
        s["booms"] += 1
        s["boom_why"] = why
        self.event(s, "boom", "both", why=why)
        self._log(s, f"BOOM on round {s['round']}. {why}", "bad")

    def solved(self, s, m):
        m["solved"] = True
        self.event(s, "solved", "both", m=m["id"])
        if all(x["solved"] for x in s["modules"]):
            took = time.time() - (s["t_end"] - s["clock"])
            s["t_total"] += took
            s["splits"].append({"round": s["round"], "took": round(took), "strikes": s["strikes"]})
            s["best"] = max(s["best"], s["round"])
            s["phase"] = "clear"
            s["t_phase"] = time.time()
            self.event(s, "clear", "both", round=s["round"])
            self._log(s, f"Round {s['round']} defused with {self.clock_text(max(0, s['t_end'] - time.time()))} left.", "go")

    @staticmethod
    def clock_text(secs):
        secs = int(round(secs))
        return f"{secs // 60}:{secs % 60:02d}"

    # ---- Moves -----------------------------------------------------------------------------------------------------
    def play(self, room, s, seat, action, data):
        """act {m, a, i}: a = cut / turn (i = +1 or -1) / lock / press / flip / send / buzz."""
        if action != "act":
            return "Unknown move."
        role = self.role_of(s, seat)
        if not HANDS.get(role):
            return "Only the blind player can touch the machine." if role else "You're watching."
        if s["phase"] != "play":
            return "Hang on, the clock isn't running."
        mod = next((x for x in s["modules"] if x["id"] == str(data.get("m", ""))), None)
        if not mod:
            return "There's no such module."
        if mod["solved"]:
            return "That one's done."
        a = str(data.get("a", ""))
        i = int(_num(data.get("i"), -9, 9, 0))
        t = mod["type"]
        if t == "fuses" and a == "cut":
            if not 0 <= i < len(mod["cols"]) or i in mod["cut"]:
                return "That fuse is already out."
            mod["cut"].append(i)
            self.event(s, "cut", "both", m=mod["id"], i=i)
            if i == mod["answer"]:
                self.solved(s, mod)
            else:
                self.strike(s, mod, "wrong fuse")
        elif t == "valve" and a == "turn":
            step = 1 if i >= 0 else -1
            nxt = max(0, min(9, mod["pos"] + step))
            if nxt == mod["pos"]:
                self.event(s, "clunk", "hear", m=mod["id"])
                return None
            mod["pos"] = nxt
            self.event(s, "click", "hear", m=mod["id"], pos=nxt)
        elif t == "valve" and a == "lock":
            if mod["pos"] == mod["answer"]:
                self.event(s, "lock", "both", m=mod["id"])
                self.solved(s, mod)
            else:
                mod["pos"] = 0
                self.event(s, "spin", "both", m=mod["id"])
                self.strike(s, mod, "wrong pressure")
        elif t == "chimes" and a == "press":
            if not 0 <= i < 4:
                return "There are four keys."
            sym = mod["keys"][i]
            self.event(s, "key", "hear", m=mod["id"], i=i, sym=sym)
            self.event(s, "keylit", "see", m=mod["id"], i=i)
            need = TUNES[mod["tune"]][1]
            if sym == need[mod["progress"]]:
                mod["progress"] += 1
                if mod["progress"] >= len(need):
                    self.solved(s, mod)
            else:
                mod["progress"] = 0
                self.strike(s, mod, "wrong key")
        elif t == "lamp" and a == "flip":
            if not 0 <= i < 3:
                return "There are three switches."
            mod["switches"][i] = not mod["switches"][i]
            self.event(s, "flip", "both", m=mod["id"], i=i)
        elif t == "lamp" and a == "send":
            if mod["switches"] == mod["answer"]:
                self.solved(s, mod)
            else:
                self.strike(s, mod, "wrong switches")
        elif t == "gauges" and a == "vent":
            if not 0 <= i < 3 or i in mod["vented"]:
                return "That gauge is already vented."
            mod["vented"].append(i)
            self.event(s, "vent", "both", m=mod["id"], i=i)
            if i == mod["answer"]:
                self.solved(s, mod)
            else:
                self.strike(s, mod, "wrong gauge")
        elif t == "levers" and a == "pull":
            if not 0 <= i < 4 or i in mod["pulled"]:
                return "That lever is already down."
            want = mod["answer"][len(mod["pulled"])]
            if i == want:
                mod["pulled"].append(i)
                self.event(s, "lever", "both", m=mod["id"], i=i)
                if len(mod["pulled"]) == 4:
                    self.solved(s, mod)
            else:
                mod["pulled"] = []
                self.event(s, "spin", "both", m=mod["id"])
                self.strike(s, mod, "wrong lever")
        elif t == "plugs" and a == "plug":
            j = int(_num(data.get("j"), -1, 9, -1))
            if not 0 <= i < 3 or not 0 <= j < 3:
                return "Pick a cable and a socket."
            if str(i) in mod["plugged"] or j in mod["plugged"].values():
                return "That one's already plugged in."
            if mod["cables"][i] == PLUG_FOR[mod["sockets"][j]]:
                mod["plugged"][str(i)] = j
                self.event(s, "plug", "both", m=mod["id"], i=i, j=j)
                if len(mod["plugged"]) == 3:
                    self.solved(s, mod)
            else:
                self.event(s, "spark", "both", m=mod["id"])
                self.strike(s, mod, "wrong socket")
        elif t == "whistle" and a == "turn":
            nxt = max(0, min(7, mod["pos"] + (1 if i >= 0 else -1)))
            if nxt == mod["pos"]:
                self.event(s, "clunk", "hear", m=mod["id"])
                return None
            mod["pos"] = nxt
            self.event(s, "whistle", "hear", m=mod["id"], pos=nxt)
        elif t == "whistle" and a == "set":
            if mod["pos"] == mod["target"]:
                self.solved(s, mod)
            else:
                self.strike(s, mod, "out of tune")
        elif t == "keypad" and a == "press":
            if not 0 <= i < 9:
                return "There are nine keys."
            digit = mod["keys"][i]
            self.event(s, "beep", "both", m=mod["id"], i=i)
            if digit == mod["answer"][mod["progress"]]:
                mod["progress"] += 1
                if mod["progress"] >= 3:
                    self.solved(s, mod)
            else:
                mod["progress"] = 0
                self.strike(s, mod, "wrong code")
        elif t == "telegraph" and a == "press":
            if not 0 <= i < 4:
                return "There are four buttons."
            self.event(s, "press", "both", m=mod["id"], n=i + 1)
            if i + 1 == mod["answer"]:
                self.solved(s, mod)
            else:
                self.strike(s, mod, "wrong button")
        elif t == "rattle" and a == "buzz":
            mod["presses"] += 1
            mod["last_press"] = time.time()
            self.event(s, "press", "both", m=mod["id"], n=mod["presses"])
        else:
            return "That doesn't work on this module."
        s["dirty"] = True
        return None

    # ---- The clock -------------------------------------------------------------------------------------------------
    def tick(self, room, now):
        s = room.state
        if not self.in_game(s) or not s.get("modules"):
            return False
        ph = s["phase"]
        if ph == "brief" and now - s["t_phase"] >= BRIEF_SECONDS:
            self.start_clock(s)
        elif ph == "play":
            for m in s["modules"]:                     # a rattle count is checked once the presses stop
                if m["type"] == "rattle" and not m["solved"] and m["presses"] and now - m["last_press"] >= RATTLE_SUBMIT:
                    ok = m["presses"] == m["answer"]
                    m["presses"] = 0
                    if ok:
                        self.solved(s, m)
                    else:
                        self.strike(s, m, "wrong count")
                    if s["phase"] != "play":
                        break
            if s["phase"] == "play" and now >= s["t_end"]:
                self.boom(s, "Out of time.")
            elif s["phase"] == "play" and s["next_hazard"] and now >= s["next_hazard"]:
                kinds = ["dark"] + (["steam"] if s["round"] >= 4 else [])
                kind = self.rng.choice(kinds)
                if kind == "dark":
                    s["dark_until"] = now + HAZARD_SECONDS
                    self.event(s, "dark", "both")
                else:
                    s["steam_until"] = now + HAZARD_SECONDS
                    self.event(s, "steam", "both")
                s["next_hazard"] = now + HAZARD_SECONDS + self.rng.uniform(30, 55)
            if s["phase"] == "play" and (s["dark_until"] and now >= s["dark_until"]):
                s["dark_until"] = 0.0
                self.event(s, "light", "both")
            if s["phase"] == "play" and (s["steam_until"] and now >= s["steam_until"]):
                s["steam_until"] = 0.0
                self.event(s, "calm", "both")
        elif ph == "boom" and now - s["t_phase"] >= BOOM_SECONDS:
            self.brief(s, s["round"])                  # same round again, new machine
        elif ph == "clear" and now - s["t_phase"] >= CLEAR_SECONDS:
            last = self.rounds(s)
            if last and s["round"] >= last:
                s["phase"] = "won"
                self.finish(s, None, f"Shift done! {last} rounds defused in {self.clock_text(s['t_total'])}"
                                     f" with {s['booms']} explosion{'s' if s['booms'] != 1 else ''}.", "good")
                s["dirty"] = True
            else:
                self.brief(s, s["round"] + 1)
        if s.get("dirty"):
            s["dirty"] = False
            return True
        return False

    def skip(self, room, s):
        """Leader's Skip turn: skip this round."""
        if s["phase"] not in ("play", "brief"):
            return "The next round is already on its way."
        for m in s["modules"]:
            m["solved"] = True
        s["phase"] = "clear"
        s["t_phase"] = time.time()
        s["best"] = max(s["best"], s["round"])
        self.event(s, "clear", "both", round=s["round"], skipped=True)
        self._log(s, f"[Admin] Round {s['round']} skipped.", "admin")
        s["dirty"] = True
        return None

    # ---- Live messages: signals, knocks, nudges, voice set-up ------------------------------------------------------
    def relay(self, room, pid, data):
        s = room.state
        t = data.get("t")
        if t == "rtc":
            to = str(data.get("to", ""))
            if to == pid or to not in room.players or len(str(data.get("d"))) > 12000:
                return None
            return {"t": "rtc", "from": pid, "d": data.get("d"), "_to": to}
        if not self.in_game(s):
            return None
        seat = self.seat_of(s, pid)
        if seat is None or not self._rate_ok(s, pid):
            return None
        role = self.role_of(s, seat)
        out = {}
        if t == "sig":                      # a hand signal: only eyes get it (the deaf, practice players, watchers)
            g = str(data.get("g", ""))
            if g not in GESTURES:
                return None
            for q in room.players:
                if q != pid and SEES_PEOPLE.get(self.role_of(s, self.seat_of(s, q)), True):
                    out[q] = {"t": "sig", "from": pid, "g": g}
        elif t == "knock":                  # a knock on the bench: only ears get it
            for q in room.players:
                if q != pid and HEARS.get(self.role_of(s, self.seat_of(s, q)), True):
                    out[q] = {"t": "knock", "from": pid}
        elif t == "nudge":                  # an elbow: the deaf see the shove, the blind feel it, everyone notices
            to = str(data.get("to", ""))
            if to not in room.players or to == pid:
                return None
            for q in room.players:
                if q != pid:
                    out[q] = {"t": "nudge", "from": pid, "to": to}
        else:
            return None
        return {"_each": out} if out else None

    def _rate_ok(self, s, pid):
        now = time.time()
        times = [x for x in s["sig_times"].get(pid, []) if now - x < 1.0]
        if len(times) >= SIG_RATE:
            s["sig_times"][pid] = times
            return False
        times.append(now)
        s["sig_times"][pid] = times
        return True

    # ---- What each player gets -------------------------------------------------------------------------------------
    def module_view(self, s, m, role, now):
        """One module as this role may know it. Sight: colours, symbols, the lamp, the gauge. Shape (everyone who
        sees the machine at all, the blind included): how many fuses / keys / switches, which fuse is out, the valve
        handle, switch positions. Sound: the chime tune and the rattle pattern, only for people who hear."""
        sees = SEES.get(role, True) and not (role == "deaf" and s["dark_until"] > now)
        hears = HEARS.get(role, True) and not (s["steam_until"] > now and role != "all" and role is not None)
        # Everyone at the machine knows its shape: the blind by touch, the deaf even in a blackout (just no colours).
        if not (sees or role in ("blind", "deaf", "all", None)):
            return None                     # the mute: not at the machine
        t = m["type"]
        out = {"id": m["id"], "type": t, "name": TYPE_NAMES[t], "solved": m["solved"]}
        if t == "fuses":
            out["n"] = len(m["cols"])
            out["cut"] = list(m["cut"])
            if sees:
                out["cols"] = list(m["cols"])
        elif t == "valve":
            out["pos"] = m["pos"]
            if sees:
                out["colour"], out["number"] = m["colour"], m["number"]
        elif t == "chimes":
            out["progress"] = m["progress"]
            if sees:
                out["keys"] = list(m["keys"])
            if hears:
                out["notes"] = list(TUNES[m["tune"]][0])
        elif t == "lamp":
            out["switches"] = list(m["switches"])
            if sees:
                out["seq"] = list(m["seq"])
        elif t == "rattle":
            out["presses"] = m["presses"]
            if hears:
                out["pattern"] = m["pattern"]
        elif t == "gauges":
            out["vented"] = list(m["vented"])
            if sees:
                out["zones"], out["nums"] = list(m["zones"]), list(m["nums"])
        elif t == "levers":
            out["pulled"] = list(m["pulled"])
            if sees:
                out["nums"] = list(m["nums"])
        elif t == "plugs":
            out["plugged"] = dict(m["plugged"])
            if sees:
                out["sockets"], out["cables"] = list(m["sockets"]), list(m["cables"])
        elif t == "whistle":
            out["pos"] = m["pos"]
            if hears:
                out["hum"] = m["target"]
        elif t == "keypad":
            out["progress"] = m["progress"]
            if sees:
                out["serial"], out["keys"] = list(m["serial"]), list(m["keys"])
        elif t == "telegraph":
            if hears:
                out["morse"] = m["morse"]
        return out

    def event_view(self, e, role):
        sense = e["sense"]
        if sense == "hear" and not HEARS.get(role, True):
            return {"n": e["n"]}
        if sense == "see" and not SEES.get(role, True):
            return {"n": e["n"]}
        return dict(e)

    def game_view(self, room, s, seat):
        role = self.role_of(s, seat)
        now = time.time()
        roles_public = {s["seats"][int(k)]: r for k, r in s["roles"].items() if int(k) < len(s["seats"])}
        out = {"picks": {q: r for q, r in s["picks"].items() if q in room.players}, "roleOf": roles_public,
               "names": dict(s.get("names") or {}), "myRole": role, "phase": s.get("phase"),
               "round": s.get("round", 0), "rounds": self.rounds(s), "best": s.get("best", 0)}
        if not s.get("modules"):
            return out
        machine = SEES.get(role, True) or HANDS.get(role, False)
        sound_role = role
        out.update({
            "strikes": s["strikes"], "maxStrikes": self.max_strikes(s), "clock": s.get("clock", 0),
            "tLeft": round(max(0.0, s["t_end"] - now), 1) if s["phase"] == "play" else (s.get("clock", 0) if s["phase"] == "brief" else 0),
            "tPhase": round(now - s["t_phase"], 1), "now": now,
            "solvedCount": sum(1 for m in s["modules"] if m["solved"]), "moduleCount": len(s["modules"]),
            "dark": role == "deaf" and s["dark_until"] > now, "steam": HEARS.get(sound_role, True) and s["steam_until"] > now,
            "booms": s["booms"], "attempt": s["attempt"], "boomWhy": s.get("boom_why", ""),
            "splits": s["splits"][-12:], "tTotal": round(s["t_total"]),
            "ev": [self.event_view(e, role) for e in s["ev"][-30:]], "evn": s["evn"],
        })
        if machine:
            mods = []
            for m in s["modules"]:
                v = self.module_view(s, m, role, now)
                if v:
                    mods.append(v)
            out["modules"] = mods
        elif HEARS.get(role, True):
            # the mute can't see the machine but stands beside it: they hear its tunes and rattles
            out["sounds"] = [self.module_view(s, m, "all", now) for m in s["modules"]
                             if m["type"] in EAR_ONLY and not s["steam_until"] > now]
            out["sounds"] = [{"id": v["id"], "type": v["type"], "solved": v["solved"], "notes": v.get("notes"),
                              "pattern": v.get("pattern"), "hum": v.get("hum"), "morse": v.get("morse"),
                              "pos": v.get("pos")} for v in out["sounds"]]
        if READS.get(role, True):
            out["manual"] = MANUAL
        return out

    def spectator_view(self, room, view):
        return view


# Who can see the other players' hands (signals): everyone with eyes. The mute can see people (just not the machine).
SEES_PEOPLE = {"blind": False, "deaf": True, "mute": True, "all": True, None: True}
