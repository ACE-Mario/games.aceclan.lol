"""Simple menus of the games for players on outside servers (Roblox, Minecraft chest menus), see bridge.py.

build(payload) takes exactly what a browser player is sent (their own view of the room) and turns it into a menu
that a Roblox ScreenGui or a Minecraft chest can draw without knowing anything about the game:

    {"title": "Ace Poker Night", "sub": "Your turn: 20 to call",     a heading and one status line
     "timer": 12.5,                                                  seconds left on the clock (count down locally)
     "wallet": 1250,                                                 casino money, when it matters
     "chips": {"key": "amount", "values": [1, 5, 25, 100]},          a chip picker; buttons with "chip": true get the
                                                                     picked chip put in act[key]
     "sections": [
        {"kind": "text", "text": "...", "tone": "go|bad|win|dim|"},
        {"kind": "cards", "label": "Your hand", "cards": [{"t": "A♠", "c": "black", "on": false, "act": {...}}],
         "pick": "held"},                                            tap toggles "on"; a button with "pick": "held"
                                                                     sends act["held"] = [on, on, ...]
        {"kind": "rows", "label": "Table", "rows": [{"t": "Bob", "r": "990", "hl": true, "dim": false}]},
        {"kind": "buttons", "label": "", "buttons": [
            {"label": "Call 20", "act": {"type": "call"}, "tone": "go",
             "ask": {"key": "to", "label": "Raise to", "kind": "number|text|choice", "min": 20, "max": 990,
                     "def": 40, "choices": [["10", "Blinds 5 / 10"]], "prefix": "n:"},   ask first, then set act[key]
                                                                     (dotted keys like "options.blinds" go inside)
             "chip": true, "off": false}]}],
     "log": [{"t": "Bob calls 20", "tone": ""}]}

Card colours: red, black, back (face down), gold, blue, green, purple, grey. Everything is plain text so it works
in a chest's item names too. A game missing from BUILDERS still gets a menu with its log (read-only).
"""
import re
import time

MENU_GAMES = ["poker", "trivia", "bigboard", "summit", "crown", "bingo",
              "holdem", "blackjack", "roulette", "wheel", "baccarat", "craps", "slots", "videopoker",
              "canasta", "dice", "snakes", "cryptic",
              "spin", "hunted", "longshot", "spotlight", "whoami", "town"]
BLURB = {
    "poker": "Texas hold'em for points with your friends.",
    "trivia": "Multiple choice against the clock.",
    "bigboard": "Buzz in on a board of clues.",
    "summit": "Climb the money ladder as a team.",
    "crown": "Roll, move and answer to win every gem.",
    "bingo": "Shared prediction bingo cards.",
    "canasta": "Two packs, melds and canastas, 2 to 4 players.",
    "dice": "Five dice, three rolls, thirteen boxes to fill.",
    "snakes": "Race to 100: climb the ladders, dodge the snakes.",
    "cryptic": "Solve a cryptic crossword together.",
    "spin": "Spin the wheel, call letters and solve the puzzle.",
    "hunted": "Build cash, then outrun the Hunter down the board.",
    "longshot": "The rarest right answer scores lowest and wins.",
    "spotlight": "Your own subject, one at a time in the chair.",
    "whoami": "Ask yes or no questions to work out your card.",
    "town": "Secret roles: find the wolves before they find you.",
}
SUITS = {"s": ("♠", "black"), "h": ("♥", "red"), "d": ("♦", "red"), "c": ("♣", "black")}
CHIPS = [1, 5, 25, 100, 500, 1000]
TONES = {"go": "go", "win": "win", "bad": "bad", "admin": "dim", "": ""}


# ---- Small helpers ------------------------------------------------------------------------------
def money(n):
    return f"${int(n or 0):,}"


def pts(n):
    return f"{int(n or 0):,}"


def card(c, act=None, on=False):
    if not c or c == "??":
        out = {"t": "?", "c": "back"}
    elif c == "free":
        out = {"t": "FREE", "c": "gold"}
    else:
        suit, colour = SUITS.get(c[1], ("", "black"))
        out = {"t": c[0].replace("T", "10") + suit, "c": colour}
    if act:
        out["act"] = act
    if on:
        out["on"] = True
    return out


def text(t, tone=""):
    return {"kind": "text", "text": str(t), "tone": tone}


def cards(label, items, pick=None):
    out = {"kind": "cards", "label": label, "cards": items}
    if pick:
        out["pick"] = pick
    return out


def rows(label, items):
    return {"kind": "rows", "label": label, "rows": items}


def row(t, r="", hl=False, dim=False):
    return {"t": str(t), "r": str(r), "hl": bool(hl), "dim": bool(dim)}


def buttons(items, label=""):
    return {"kind": "buttons", "label": label, "buttons": [b for b in items if b]}


def btn(label, act, tone="", ask=None, chip=False, off=False, pick=None):
    out = {"label": label, "act": act, "tone": tone}
    if ask:
        out["ask"] = ask
    if chip:
        out["chip"] = True
    if off:
        out["off"] = True
    if pick:
        out["pick"] = pick
    return out


def ask_num(key, label, lo=None, hi=None, default=None, prefix=None):
    out = {"key": key, "label": label, "kind": "number"}
    if lo is not None:
        out["min"] = lo
    if hi is not None:
        out["max"] = hi
    if default is not None:
        out["def"] = default
    if prefix:
        out["prefix"] = prefix
    return out


def ask_text(key, label, default=""):
    return {"key": key, "label": label, "kind": "text", "def": default}


def log_of(p, n=6):
    out = []
    for e in (p.get("log") or [])[-n:]:
        if isinstance(e, dict):
            out.append({"t": str(e.get("text", "")), "tone": TONES.get(e.get("kind", ""), "")})
        else:
            out.append({"t": str(e), "tone": ""})
    return out


def name_of(p, pid):
    for q in p.get("players") or []:
        if q.get("id") == pid:
            return q.get("name", "Someone")
    return "Someone"


def letters(i):
    return "ABCDEFGH"[i] if 0 <= i < 8 else str(i + 1)


# ---- Seated games' lobby (base.SeatedGame) ------------------------------------------------------
def lobby(p, title):
    me = next((q for q in p.get("players") or [] if q.get("id") == p.get("you")), {})
    seated = [q for q in p.get("players") or [] if q.get("role") == "player"]
    secs = []
    if p.get("over") and p.get("result"):
        secs.append(text(p["result"], "win"))
    secs.append(rows(f"Seats ({len(seated)}/{p.get('maxPlayers', '?')})",
                     [row(q["name"] + (" (bot)" if q.get("bot") else ""), "you" if q.get("id") == p.get("you") else "",
                          hl=q.get("id") == p.get("you"), dim=not q.get("online")) for q in seated]
                     or [row("Nobody has a seat yet.", dim=True)]))
    mine = []
    if p.get("spectating"):
        mine.append(text("You're watching.", "dim"))
    elif me.get("role") == "player":
        mine.append(btn("Watch instead", {"type": "seat", "play": False}))
    else:
        mine.append(btn("Take a seat", {"type": "seat", "play": True}, "go"))
    secs.append(buttons(mine))
    if p.get("isHost"):
        opts = p.get("options") or {}
        lead = []
        multi = set(p.get("multi") or [])
        for key, choices in (p.get("choices") or {}).items():
            if key in multi:                         # tick-box options (packs): each pick turns one on or off
                lead.append(_multi_btn(key, choices, opts))
                continue
            cur = str(opts.get(key, "")).split(",")[0]
            label = next((lab for v, lab in choices if v == cur), cur)
            lead.append(btn(label, {"type": "new_game", "options": dict(opts)},
                            ask={"key": "options." + key, "label": key.capitalize(), "kind": "choice",
                                 "choices": choices, "def": cur}))
        start = "Play again" if p.get("over") else "Start"
        lead.append(btn(start, {"type": "start"}, "go", off=len(seated) < p.get("minPlayers", 1)))
        if p.get("botsAllowed"):
            lead.append(btn("Fill with bots", {"type": "fill_bots"}))
        secs.append(buttons(lead, "Leader"))
    else:
        secs.append(text("Waiting for the leader to start.", "dim"))
    return {"title": title, "sub": "Game over" if p.get("over") else "Lobby", "sections": secs}


def _multi_btn(key, choices, opts):
    """A tick-box option as one choice list: each choice's value is the whole new list with that one turned on or
    off (the last one ticked stays on), so outside menus need no tick-box support."""
    on = [v for v in str(opts.get(key, "")).split(",") if v]
    names = [lab for v, lab in choices if v in on]
    label = (names[0] if names else key.capitalize()) + (f" +{len(names) - 1}" if len(names) > 1 else "")
    picks = []
    for v, lab in choices:
        new = ([x for x in on if x != v] or on) if v in on else on + [v]
        picks.append([",".join(new), ("✓ " if v in on else "") + lab])
    return btn(label, {"type": "new_game", "options": dict(opts)},
               ask={"key": "options." + key, "label": key.capitalize() + " (tap to tick or untick)", "kind": "choice",
                    "choices": picks, "def": ",".join(on)})


def seated(builder):
    """Wrap a seated game's in-game menu with the shared lobby and a late-join seat button."""
    def run(p, title):
        if not p.get("started") or p.get("over"):
            return lobby(p, title)
        m = builder(p, title)
        me = next((q for q in p.get("players") or [] if q.get("id") == p.get("you")), {})
        if p.get("lateJoin") and me.get("role") != "player" and not p.get("spectating"):
            m["sections"].append(buttons([btn("Take a seat", {"type": "seat", "play": True}, "go")]))
        return m
    return run


# ---- Ace Poker Night (poker.py) and the casino's Hold'em (casino_holdem.py) ---------------------
def _betting(me, turn_label="Your turn"):
    if not me:
        return None
    owe = me.get("owe", 0)
    b = [btn("Fold", {"type": "fold"}, "bad")]
    if me.get("canCheck"):
        b.append(btn("Check", {"type": "check"}, "go"))
    else:
        b.append(btn(f"Call {pts(me.get('callAmount', owe))}", {"type": "call"}, "go"))
    if me.get("canRaise"):
        b.append(btn("Raise", {"type": "raise"}, ask=ask_num("to", "Raise to", me.get("minTo"), me.get("maxTo"),
                                                               me.get("minTo"))))
    b.append(btn("All in", {"type": "allin"}))
    return buttons(b, turn_label)


def _poker(p, title):
    seats = p.get("seats") or []
    table = p.get("table") or []
    mine = p.get("mySeat")
    secs = [cards("Board", [card(c) for c in p.get("board") or []] or [card("??")] * 0),
            text(f"Pot {pts(p.get('pot'))}" + (f" · {p['street']}" if p.get("street") else ""))]
    if mine is not None and mine < len(table) and table[mine].get("cards"):
        secs.append(cards("Your hand", [card(c) for c in table[mine]["cards"]]))
    rs = []
    for i, t in enumerate(table):
        nm = seats[i]["name"] if i < len(seats) else "?"
        tag = " (D)" if i == p.get("dealer") else ""
        state = "folded" if t.get("folded") else "all in" if t.get("allin") else (t.get("action") or "")
        rs.append(row(f"{'▶ ' if i == p.get('turn') else ''}{nm}{tag}", f"{pts(t.get('chips'))}  {state}",
                      hl=i == mine, dim=t.get("folded") or t.get("out")))
    secs.append(rows("Table", rs))
    sub = ""
    if p.get("phase") == "betting":
        if p.get("me"):
            sub = "Your turn" + (f": {pts(p['me'].get('owe'))} to call" if p["me"].get("owe") else "")
            secs.append(_betting(p["me"]))
        elif isinstance(p.get("turn"), int) and p["turn"] < len(seats):
            sub = f"{seats[p['turn']]['name']} to act"
    elif p.get("phase") == "between":
        sub = "Next hand soon"
        if mine is not None and p.get("isHost"):
            secs.append(buttons([btn("Deal next hand", {"type": "next_hand"})]))
    return {"title": title, "sub": sub, "timer": p.get("nextIn"), "sections": secs}


def _holdem(p, title):
    seats = p.get("seats") or []
    mine = p.get("mySeat")
    secs = [text(f"Blinds {money(p.get('big', 0) // 2)} / {money(p.get('big'))} · Pot {money(p.get('pot'))}")]
    secs.append(cards("Board", [card(c) for c in p.get("board") or []]))
    if mine is not None and seats[mine] and seats[mine].get("cards"):
        secs.append(cards("Your hand", [card(c) for c in seats[mine]["cards"]]))
    rs = []
    for i, s in enumerate(seats):
        if not s:
            rs.append(row(f"Seat {i + 1}", "empty", dim=True))
            continue
        state = "folded" if s.get("folded") else "all in" if s.get("allin") else (s.get("action") or "")
        rs.append(row(f"{'▶ ' if i == p.get('turn') else ''}{s['name']}{' (D)' if i == p.get('dealer') else ''}",
                      f"{money(s.get('chips'))}  {state}", hl=i == mine, dim=s.get("folded") or s.get("away")))
    secs.append(rows("Table", rs))
    sub = ""
    if mine is None:
        free = next((i for i, s in enumerate(seats) if not s), None)
        if free is not None:
            secs.append(buttons([btn("Sit down", {"type": "sit", "seat": free}, "go",
                                     ask=ask_num("amount", "Buy in", p.get("minBuy"), p.get("maxBuy"), p.get("minBuy")))]))
        else:
            secs.append(text("Every seat is taken.", "dim"))
        sub = "Take a seat to play"
    else:
        act = p.get("act") or {}
        if act:
            sub = "Your turn" + (f": {money(act.get('owe'))} to call" if act.get("owe") else "")
            secs.append(_betting(act))
        elif p.get("phase") == "betting" and isinstance(p.get("turn"), int) and seats[p["turn"]]:
            sub = f"{seats[p['turn']]['name']} to act"
        else:
            sub = "Next hand soon" if p.get("phase") == "between" else "Waiting for players"
        extra = [btn("Stand up", {"type": "leave"}, "bad"),
                 btn("Top up", {"type": "topup"}, ask=ask_num("amount", "Add chips", 1, p.get("maxBuy")))]
        if p.get("bots", 0) < p.get("maxBots", 0):
            extra.append(btn("Add a house bot", {"type": "add_bot"}))
        if p.get("bots"):
            extra.append(btn("Remove bots", {"type": "remove_bots"}))
        secs.append(buttons(extra, "Seat"))
    return {"title": p.get("label") or title, "sub": sub, "timer": p.get("left"), "wallet": p.get("balance"),
            "sections": secs}


# ---- Casino tables ------------------------------------------------------------------------------
def _result_line(p):
    r = p.get("myResult")
    if not r:
        return None
    net = r.get("back", 0) - r.get("staked", 0)
    return text(f"You won {money(net)}!" if net > 0 else "You got your money back." if net == 0
                else f"You lost {money(-net)}.", "win" if net > 0 else "bad" if net < 0 else "")


def _round_table(p, title, keys, label_of, outcome_secs):
    phase = p.get("phase")
    secs = list(outcome_secs)
    rl = _result_line(p)
    if rl:
        secs.append(rl)
    mine = p.get("mine") or {}
    if mine:
        secs.append(rows("Your bets", [row(label_of(k), money(v)) for k, v in mine.items()]))
    betting = phase in ("open", "bets")
    if betting:
        secs.append(buttons([btn(label_of(k), {"type": "bet", "key": k}, chip=True) for k in keys], "Bet the chip on"))
        ctl = [btn("Ready", {"type": "ready"}, "go", off=not mine or p.get("ready")),
               btn("Clear", {"type": "clear"}, "bad", off=not mine),
               btn("Repeat last", {"type": "repeat"}, off=not p.get("canRepeat")),
               btn("Double", {"type": "double"}, off=not mine)]
        secs.append(buttons(ctl))
    others = [row(e["name"], money(sum(e["bets"].values())) + (" ✓" if e.get("ready") else ""))
              for e in p.get("everyone") or [] if e.get("id") != p.get("you")]
    if others:
        secs.append(rows("Others", others))
    for r in p.get("results") or []:
        pass
    sub = {"open": "Place your bets", "bets": "Betting closes soon", "spin": "No more bets",
           "result": "Results"}.get(phase, "")
    return {"title": p.get("label") or title, "sub": sub, "timer": p.get("left"), "wallet": p.get("balance"),
            "chips": {"key": "amount", "values": CHIPS}, "sections": secs}


ROULETTE_KEYS = ["red", "black", "odd", "even", "low", "high", "dozen1", "dozen2", "dozen3", "col1", "col2", "col3"]
ROULETTE_LABEL = {"red": "Red", "black": "Black", "odd": "Odd", "even": "Even", "low": "1-18", "high": "19-36",
                  "dozen1": "1st 12", "dozen2": "2nd 12", "dozen3": "3rd 12", "col1": "Column 1", "col2": "Column 2",
                  "col3": "Column 3"}


def _roulette_label(k):
    if k.startswith("n:"):
        return "Number " + k[2:].replace("-", "/")
    return ROULETTE_LABEL.get(k, k)


def _roulette(p, title):
    o = p.get("outcome") if p.get("phase") == "result" else None      # the spin plays out first
    secs = []
    if o:
        secs.append(cards("The ball", [{"t": str(o["n"]), "c": "green" if o["colour"] == "green" else o["colour"]}]))
    hist = p.get("history") or []
    if hist:
        secs.append(cards("Last spins", [{"t": str(h["n"]), "c": h["colour"]} for h in hist[:10]]))
    m = _round_table(p, title, ROULETTE_KEYS, _roulette_label, secs)
    if p.get("phase") in ("open", "bets"):
        for sec in m["sections"]:
            if sec["kind"] == "buttons" and sec["label"] == "Bet the chip on":
                sec["buttons"].insert(0, btn("A number (35 to 1)", {"type": "bet"}, chip=True,
                                             ask=ask_num("key", "Number 0 to 36", 0, 36, 17, prefix="n:")))
    return m


WHEEL_LABEL = {"1": "$1 (1 to 1)", "2": "$2 (2 to 1)", "5": "$5 (5 to 1)", "10": "$10 (10 to 1)",
               "20": "$20 (20 to 1)", "ace": "ACE (40 to 1)", "crown": "Crown (40 to 1)"}


def _wheel(p, title):
    o = p.get("outcome") if p.get("phase") == "result" else None      # the spin plays out first
    secs = []
    if o:
        secs.append(text("The wheel stops on " + WHEEL_LABEL.get(o["sym"], o["sym"]).split(" (")[0], "go"))
    if p.get("history"):
        secs.append(cards("Last spins", [{"t": WHEEL_LABEL.get(h, h).split(" (")[0], "c": "gold"}
                                         for h in p["history"][:10]]))
    return _round_table(p, title, list(WHEEL_LABEL), lambda k: WHEEL_LABEL.get(k, k), secs)


BAC_LABEL = {"player": "Player (1 to 1)", "banker": "Banker (0.95 to 1)", "tie": "Tie (8 to 1)",
             "ppair": "Player pair (11 to 1)", "bpair": "Banker pair (11 to 1)"}


def _baccarat(p, title):
    o = p.get("outcome") if p.get("phase") == "result" else None      # the spin plays out first
    secs = []
    if o:
        secs.append(cards(f"Player {o['pt']}", [card(c) for c in o["player"]]))
        secs.append(cards(f"Banker {o['bt']}", [card(c) for c in o["banker"]]))
        w = o["winner"]
        secs.append(text("It's a tie" if w == "tie" else f"{w.capitalize()} wins", "go"))
    return _round_table(p, title, list(BAC_LABEL), lambda k: BAC_LABEL.get(k, k), secs)


CRAPS_LABEL = {"pass": "Pass Line", "dontpass": "Don't Pass", "odds": "Pass Odds", "field": "Field",
               "any7": "Any 7", "anycraps": "Any Craps", "yo": "Yo 11", "hard4": "Hard 4", "hard6": "Hard 6",
               "hard8": "Hard 8", "hard10": "Hard 10"}


def _craps(p, title):
    secs = [text(f"Point: {p['point']}" if p.get("point") else "Come-out roll (no point yet)")]
    if p.get("dice"):
        d = p["dice"]
        secs.append(cards("Dice", [{"t": str(x), "c": "grey"} for x in d] if isinstance(d, list) else [{"t": str(d), "c": "grey"}]))
    r = p.get("myResult")
    if isinstance(r, dict) and not p.get("rolling"):
        if r.get("won"):
            secs.append(text("Won on " + ", ".join(r["won"]) + (f" (paid {money(r.get('back'))})" if r.get("back") else ""), "win"))
        if r.get("lost"):
            secs.append(text("Lost on " + ", ".join(r["lost"]), "bad"))
    mine = p.get("mine") or {}
    if mine:
        secs.append(rows("Your bets", [row(CRAPS_LABEL.get(k, k), money(v)) for k, v in mine.items()]))
    keys = [k for k in CRAPS_LABEL if not (p.get("point") and k in ("pass", "dontpass"))
            and not (not p.get("point") and k == "odds")]
    if not p.get("rolling"):
        secs.append(buttons([btn(CRAPS_LABEL[k], {"type": "bet", "key": k}, chip=True) for k in keys], "Bet the chip on"))
        ctl = [btn("Take bets back", {"type": "clear"}, "bad", off=not mine)]
        if p.get("iShoot") and mine:
            ctl.insert(0, btn("Roll the dice", {"type": "roll"}, "go"))
        secs.append(buttons(ctl))
    sub = "Rolling..." if p.get("rolling") else ("You're the shooter" if p.get("iShoot") and mine
                                                else f"{p['shooterName']} is shooting" if p.get("shooterName")
                                                else "Place a bet to shoot")
    return {"title": p.get("label") or title, "sub": sub, "timer": p.get("left"), "wallet": p.get("balance"),
            "chips": {"key": "amount", "values": CHIPS}, "sections": secs}


def _bj_hand(h):
    t = f"{h.get('total')}" + (" soft" if h.get("soft") and h.get("total", 0) < 21 else "")
    extra = f" · {h['result']}" if h.get("result") else ""
    return t + extra


def _blackjack(p, title):
    seats = p.get("seats") or []
    mine = p.get("mySeat")
    phase = p.get("phase")
    secs = []
    if p.get("dealer"):
        secs.append(cards(f"Dealer {p.get('dealerTotal') or ''}".strip(), [card(c) for c in p["dealer"]]))
    if mine is not None:
        for k, h in enumerate(seats[mine]["hands"]):
            turn = p.get("turn")
            secs.append(cards(f"{'▶ ' if turn and turn[0] == mine and turn[1] == k else ''}Your hand: {_bj_hand(h)}"
                              f" · bet {money(h.get('bet'))}", [card(c) for c in h["cards"]]))
    others = []
    for i, s in enumerate(seats):
        if i == mine or not s.get("id"):
            continue
        hands = " | ".join(_bj_hand(h) for h in s["hands"]) or (f"bet {money(s['bet'])}" if s.get("bet") else "")
        others.append(row(s["name"], hands, dim=s.get("away")))
    if others:
        secs.append(rows("Table", others))
    sub = {"open": "Place your bets", "bets": "Betting closes soon", "play": "Playing", "dealer": "Dealer's turn",
           "done": "Hand over"}.get(phase, "")
    if mine is None:
        free = next((i for i, s in enumerate(seats) if not s.get("id") or s.get("away")), None)
        secs.append(buttons([btn("Sit down", {"type": "sit", "seat": free}, "go")]) if free is not None
                    else text("Every seat is taken.", "dim"))
        return {"title": p.get("label") or title, "sub": "Take a seat to play", "timer": p.get("left"),
                "wallet": p.get("balance"), "sections": secs}
    me = seats[mine]
    turn = p.get("turn")
    if phase == "play" and turn and turn[0] == mine:
        can = p.get("can") or {}
        secs.append(buttons([btn("Hit", {"type": "hit"}, "go"), btn("Stand", {"type": "stand"}),
                             btn("Double", {"type": "double"}, off=not can.get("double")),
                             btn("Split", {"type": "split"}, off=not can.get("split"))], "Your turn"))
        sub = "Your turn"
    elif phase in ("open", "bets", "done"):
        if me.get("bet"):
            secs.append(text(f"Your bet: {money(me['bet'])}" + (" (ready)" if me.get("ready") else "")))
        secs.append(buttons([btn("Bet the chip", {"type": "bet"}, chip=True),
                             btn(f"Same as last ({money(p.get('lastBet'))})", {"type": "rebet"}, off=not p.get("lastBet")),
                             btn("Deal", {"type": "deal"}, "go", off=not me.get("bet") or me.get("ready")),
                             btn("Clear", {"type": "clear"}, "bad", off=not me.get("bet"))], "Bet"))
    secs.append(buttons([btn("Stand up", {"type": "leave"})]))
    return {"title": p.get("label") or title, "sub": sub, "timer": p.get("left"), "wallet": p.get("balance"),
            "chips": {"key": "amount", "values": CHIPS}, "sections": secs}


SLOT_SYM = {"J": ("J", "blue"), "Q": ("Q", "blue"), "K": ("K", "purple"), "A": ("A", "purple"),
            "gem": ("GEM", "green"), "bell": ("BELL", "gold"), "crown": ("CROWN", "gold"), "seven": ("7", "red"),
            "wild": ("ACE", "red"), "coin": ("COIN", "gold")}


def _slots(p, title):
    secs = [text(f"Jackpot {money(p.get('jackpot'))}", "win")]
    sp = p.get("spin")
    if sp:
        grid = sp["grid"]
        for r in range(3):
            secs.append(cards("" if r else f"Spin #{sp['id']}",
                              [{"t": SLOT_SYM.get(grid[c][r], (grid[c][r], "grey"))[0],
                                "c": SLOT_SYM.get(grid[c][r], ("", "grey"))[1]} for c in range(5)]))
        if sp.get("jackpot"):
            secs.append(text(f"JACKPOT! You won {money(sp['jackpot'])}!", "win"))
        elif sp.get("won"):
            secs.append(text(f"You won {money(sp['won'])} on a {money(sp['bet'])} spin.", "win"))
        else:
            secs.append(text("No win this time.", "dim"))
    secs.append(buttons([btn(f"Spin {money(b)}", {"type": "spin", "bet": b}, "go" if b == 10 else "")
                         for b in p.get("bets") or []], "Spin"))
    if p.get("recent"):
        secs.append(rows("Recent wins", [row(r["name"], money(r["won"])) for r in p["recent"][:5]]))
    return {"title": p.get("label") or title, "sub": "Ten lines, ACE is wild, 5 coins win the jackpot",
            "wallet": p.get("balance"), "sections": secs}


def _videopoker(p, title):
    h = p.get("hand")
    secs = []
    games = p.get("games") or {}
    if h:
        dealt = h["phase"] == "dealt"
        secs.append(cards("Tap the cards to hold, then Draw" if dealt else "Your hand",
                          [card(c, act={} if dealt else None, on=bool(h["held"][i]) and not dealt)
                           for i, c in enumerate(h["cards"])], pick="held" if dealt else None))
        name = {k: n for k, n, _ in games.get(h["game"], {}).get("pays", [])}.get(h.get("hand"), "")
        if dealt:
            if name:
                secs.append(text(f"You have {name}.", "go"))
            secs.append(buttons([btn("Draw", {"type": "draw"}, "go", pick="held")]))
        else:
            secs.append(text(f"{name}: you won {money(h['won'])}!" if h.get("won") else "No win.",
                             "win" if h.get("won") else "dim"))
    if not h or h["phase"] == "done":
        secs.append(buttons([btn(f"Deal {g['name']}", {"type": "deal", "game": k, "coins": 5}, "go", chip=True)
                             for k, g in games.items()], "5 coins, coin size from the chips"))
        key = h["game"] if h else "jacks"
        if key in games:
            secs.append(rows(f"{games[key]['name']} pays (per coin)",
                             [row(n, str(pay)) for _, n, pay in games[key]["pays"]]))
    return {"title": p.get("label") or title, "sub": "Video poker", "wallet": p.get("balance"),
            "chips": {"key": "denom", "values": list(p.get("denoms") or [1, 5, 25, 100])}, "sections": secs}


# ---- Clan Trivia (trivia.py) --------------------------------------------------------------------
def _trivia(p, title):
    phase = p.get("phase")
    q = p.get("question")
    secs = []
    if q:
        secs.append(text(f"Question {p.get('index', 0) + 1} of {p.get('total')}: {q['q']}"))
    if phase == "wager":
        w = p.get("wager") or {}
        secs.append(text(f"Final question! Category: {w.get('pack')}. You have {pts(w.get('have'))}."))
        if w.get("mine") is None and w.get("have"):
            secs.append(buttons([btn("Place your bet", {"type": "wager"}, "go",
                                     ask=ask_num("bet", "Bet", 0, w.get("have"), w.get("have") // 2))]))
        else:
            secs.append(text("Bet placed. Waiting for the others." if w.get("mine") is not None else "Waiting.", "dim"))
    elif q and p.get("kind") == "number":
        if phase == "question" and p.get("myGuess") is None:
            secs.append(buttons([btn("Type your guess", {"type": "answer"}, "go",
                                     ask=ask_num("value", "Your guess" + (f" ({q.get('unit')})" if q.get("unit") else "")))]))
        if p.get("answer") is not None:
            secs.append(text(f"Answer: {p['answer']} {q.get('unit', '')}", "go"))
    elif q:
        right = p.get("right")
        counts = p.get("counts")
        b = []
        for i, a in enumerate(q.get("answers") or []):
            tone = "win" if right == i else ("bad" if p.get("myChoice") == i and right is not None else "")
            label = f"{letters(i)}: {a}" + (f"  ({counts[i]})" if counts else "")
            b.append(btn(label, {"type": "answer", "choice": i}, tone,
                         off=phase != "question" or p.get("myChoice") is not None))
        secs.append(buttons(b))
        if p.get("myChoice") is not None and right is None:
            secs.append(text(f"You picked {letters(p['myChoice'])}.", "dim"))
    if p.get("myGained") and phase in ("reveal", "done"):
        secs.append(text(f"+{pts(p['myGained'])} points", "win"))
    board = p.get("board") or []
    secs.append(rows("Scores", [row(r["name"], pts(r["score"]) + (" ✓" if r.get("answered") and phase == "question" else ""),
                                    hl=r["id"] == p.get("you")) for r in board[:10]]))
    sub = {"ready": "Get ready", "question": "Answer now", "reveal": "The answer", "wager": "Final wager",
           "done": "Finished"}.get(phase, phase or "")
    return {"title": title, "sub": sub, "timer": p.get("remaining"), "sections": secs}


# ---- ACE Big Board (bigboard.py) ----------------------------------------------------------------
def _bigboard(p, title):
    phase = p.get("phase")
    me = p.get("you")
    secs = []
    clue = p.get("clue")
    scores = p.get("scores") or {}
    final = p.get("final")
    names = {c["id"]: c["name"] for c in p.get("contestants") or [] if isinstance(c, dict) and "id" in c}
    nm = lambda pid: names.get(pid) or name_of(p, pid)
    sub = ""
    if phase == "pick":
        mine = p.get("control") == me
        sub = "Pick a clue" if mine else f"{nm(p.get('control'))} is picking"
        for c, col in enumerate(p.get("board") or []):
            secs.append(cards(col["name"], [{"t": "" if cl["used"] else str(cl["value"]), "c": "grey" if cl["used"] else "blue",
                                             **({"act": {"type": "pick", "c": c, "r": r}} if mine and not cl["used"] else {})}
                                            for r, cl in enumerate(col["clues"])]))
    elif clue:
        secs.append(text(f"{clue['cat']} for {pts(clue['value'])}" + (" · DOUBLE DOWN" if clue.get("dd") else ""), "go"))
        if clue.get("q"):
            secs.append(text(clue["q"]))
        if phase == "read":
            sub = "Read the clue"
        elif phase == "buzz":
            sub = "Buzzers open!"
            if me in p.get("locked", []) or me in (p.get("buzzed") or []):
                secs.append(text("You've had your go at this one.", "dim"))
            else:
                secs.append(buttons([btn("BUZZ", {"type": "buzz"}, "go")]))
        elif phase == "answer":
            if p.get("buzzer") == me:
                sub = "You buzzed! Answer now"
                secs.append(buttons([btn("Type your answer", {"type": "respond"}, "go", ask=ask_text("text", "What is..."))]))
            else:
                sub = f"{nm(p.get('buzzer'))} is answering"
        elif phase == "dd_wager":
            if p.get("control") == me:
                sub = "Double Down! Make your bet"
                secs.append(buttons([btn("Bet", {"type": "wager"}, "go",
                                         ask=ask_num("amount", "Bet", 5, p.get("maxWager"), p.get("maxWager")))]))
            else:
                sub = f"{nm(p.get('control'))} found a Double Down"
        elif phase == "reveal":
            sub = "The answer"
            if clue.get("answer"):
                secs.append(text(clue["answer"], "win"))
    if final:
        secs.append(text(f"Final Board: {final.get('cat')}", "go"))
        if final.get("q"):
            secs.append(text(final["q"]))
        if phase == "final_wager" and me in (final.get("players") or []) and final.get("myWager") is None:
            secs.append(buttons([btn("Bet", {"type": "wager"}, "go",
                                     ask=ask_num("amount", "Bet", 0, max(0, scores.get(me, 0)), 0))]))
        if phase == "final_answer" and me in (final.get("players") or []):
            secs.append(buttons([btn("Lock in your answer", {"type": "final", "lock": True}, "go",
                                     ask=ask_text("text", "What is...", final.get("myAnswer") or ""))]))
        for sh in final.get("shown") or []:
            secs.append(text(f"{nm(sh['pid'])}: {sh['text'] or '(nothing)'} · bet {pts(sh['wager'])}",
                             "win" if sh.get("right") else "bad"))
        if final.get("answer"):
            secs.append(text(final["answer"], "win"))
        sub = sub or {"final_wager": "Final bets", "final_answer": "Final answer", "final_reveal": "Final reveal"}.get(phase, "")
    secs.append(rows("Scores", [row(nm(q), pts(v), hl=q == me) for q, v in sorted(scores.items(), key=lambda kv: -kv[1])]))
    return {"title": title, "sub": sub or phase or "", "timer": p.get("remaining"), "sections": secs}


# ---- ACE Summit (summit.py) ---------------------------------------------------------------------
def _summit(p, title):
    ph = p.get("phase")
    ladder = p.get("ladder") or []
    rung = p.get("rung", 0)
    q = p.get("question")
    secs = [text(f"Rung {rung + 1} of {len(ladder)} for {pts(ladder[rung]) if rung < len(ladder) else '?'} points"
                 f" · banked {pts(p.get('banked'))}")]
    me = p.get("you")
    sub = {"question": "Vote together", "suspense": "Locked in...", "reveal": "The answer",
           "result": "Climb over", "poll": "Ask the Camp", "radio": "Radio a Climber"}.get(ph, ph or "")
    if q:
        secs.append(text(q["q"]))
        hidden = set(p.get("hidden") or [])
        right = p.get("right")
        b = []
        for i, a in enumerate(q["answers"]):
            if i in hidden:
                continue
            voters = [c["name"] for c in p.get("climbers") or [] if c.get("vote") == i]
            tone = "win" if right == i else "go" if p.get("myVote") == i else ""
            b.append(btn(f"{letters(i)}: {a}" + (f"  ({', '.join(voters)})" if voters else ""),
                         {"type": "vote", "choice": i}, tone, off=ph != "question"))
        if ph == "question":
            b.append(btn("Walk away", {"type": "vote", "choice": p.get("walk", 4)}, "bad"))
        secs.append(buttons(b))
        ll = p.get("lifelines") or {}
        if ph == "question":
            lb = [btn("Split the Path", {"type": "lifeline", "which": "split"}, off=bool(ll.get("split"))),
                  btn("Ask the Camp", {"type": "lifeline", "which": "camp"}, off=bool(ll.get("camp")))]
            watchers = p.get("watchers") or []
            if watchers:
                lb.append(btn("Radio a Climber", {"type": "lifeline", "which": "radio"}, off=bool(ll.get("radio")),
                              ask={"key": "player", "label": "Who?", "kind": "choice",
                                   "choices": [[w["id"], w["name"]] for w in watchers]}))
            else:
                lb.append(btn("Radio Base Camp", {"type": "lifeline", "which": "radio"}, off=bool(ll.get("radio"))))
            secs.append(buttons(lb, "Lifelines"))
    poll = p.get("poll")
    if poll and poll.get("result"):
        secs.append(text("The Camp says: " + "  ".join(f"{letters(i)} {v}%" for i, v in enumerate(poll["result"]))))
    elif ph == "poll" and q and poll and poll.get("mine") is None:
        secs.append(buttons([btn(f"{letters(i)}", {"type": "camp_vote", "choice": i}) for i in range(len(q["answers"]))],
                            "Vote for the climbers"))
    radio = p.get("radio")
    if radio:
        if ph == "radio" and radio.get("pid") == me and radio.get("choice") is None and q:
            secs.append(buttons([btn(f"{letters(i)} ({conf})", {"type": "radio_reply", "choice": i, "conf": key})
                                 for i in range(len(q["answers"])) for key, conf in
                                 (("sure", "sure"), ("think", "think"))], "They radioed you! Pick an answer"))
        elif radio.get("choice") is not None:
            secs.append(text(f"{radio.get('name')}: {radio.get('confText')} it's {letters(radio['choice'])}.", "go"))
    if ph == "result":
        secs.append(text(f"The team keeps {pts(p.get('kept'))} points." if p.get("kept") is not None else "Climb over.", "win"))
    secs.append(rows("Climbers", [row(c["name"], "", hl=c["id"] == me, dim=not c.get("online"))
                                  for c in p.get("climbers") or []]))
    return {"title": title, "sub": sub, "timer": p.get("remaining"), "sections": secs}


# ---- ACE Crown Quest (crown.py) -----------------------------------------------------------------
CROWN_KIND = {"again": "Roll again", "wild": "Wild (pick a category)", "throne": "The Throne"}


def _crown(p, title):
    seats = p.get("seats") or []
    cats = {c["key"]: c for c in p.get("cats") or []}
    kinds = p.get("kinds") or []
    mine = p.get("mySeat")
    turn = p.get("turn")
    ph = p.get("phase")
    my_turn = mine is not None and mine == turn
    who = seats[turn]["name"] if isinstance(turn, int) and turn < len(seats) else "?"
    secs = []
    gems = p.get("gems") or []
    rs = []
    for i, s in enumerate(seats):
        g = gems[i] if i < len(gems) else []
        rs.append(row(("▶ " if i == turn else "") + s["name"], f"{len(g)}/6 gems " + " ".join(cats.get(k, {}).get("gem", k)[:2] for k in g),
                      hl=i == mine))
    secs.append(rows("Players", rs))
    q = p.get("question")
    sub = "Your turn" if my_turn else f"{who}'s turn"
    if ph == "roll":
        secs.append(buttons([btn("Roll the die", {"type": "roll"}, "go")]) if my_turn else text(f"{who} is rolling.", "dim"))
    elif ph == "move":
        secs.append(text(f"Rolled a {p.get('die')}."))
        if my_turn:
            b = []
            for to in p.get("moves") or []:
                k = kinds[to] if to < len(kinds) else ""
                b.append(btn(f"Square {to}: " + (cats[k]["name"] if k in cats else CROWN_KIND.get(k, k)),
                             {"type": "move", "to": to}))
            secs.append(buttons(b, "Where to?"))
    elif ph == "pick":
        if my_turn:
            secs.append(buttons([btn(c["name"], {"type": "pick", "cat": k}) for k, c in cats.items()], "Pick a category"))
        else:
            secs.append(text(f"{who} is picking a category.", "dim"))
    if q:
        c = cats.get(q["cat"], {})
        secs.append(text(("CROWN QUESTION · " if q.get("final") else "VAULT · " if q.get("vault") else "")
                         + c.get("name", q["cat"]), "go"))
        secs.append(text(q["q"]))
        right = q.get("right")
        guessed = mine is not None and mine in (p.get("guessed") or [])
        b = []
        for i, a in enumerate(q["answers"]):
            act = {"type": "answer" if my_turn else "guess", "choice": i}
            b.append(btn(f"{letters(i)}: {a}", act, "win" if right == i else "",
                         off=ph != "question" or (not my_turn and (guessed or mine is None))))
        secs.append(buttons(b, "" if my_turn else "Play along"))
        if p.get("outcome"):
            o = str(p["outcome"])
            secs.append(text({"right": "Right!", "wrong": "Wrong."}.get(o, o), "bad" if o == "wrong" else "win"))
    return {"title": title, "sub": sub, "timer": p.get("remaining"), "sections": secs}


# ---- ACE Bingo (bingo.py) -----------------------------------------------------------------------
def _bingo_tiles(p, grid):
    sq, marks = p.get("squares") or {}, p.get("marks") or {}
    out = []
    for sid in grid:
        if sid == "free":
            out.append({"t": "FREE", "c": "gold", "on": True})
            continue
        t = (sq.get(sid) or {}).get("text", "")
        on = sid in marks
        out.append({"t": (t[:38] + "…") if len(t) > 39 else (t or "(empty)"), "c": "green" if on else "grey", "on": on,
                    "act": {"type": "mark", "id": sid, "on": not on} if t else None})
    for o in out:
        if o.get("act") is None:
            o.pop("act", None)
    return out


def _bingo(p, title):
    me = p.get("you")
    goal = (p.get("goals") or {}).get(p.get("goal"), p.get("goal"))
    secs = [text(f"{p.get('title') or p.get('card', {}).get('name', 'Bingo')} · first to {goal} wins"),
            text("Tap a square when it happens to stamp it for everyone.", "dim")]
    size = p.get("size", 5)
    grid = p.get("grid") or []
    for r in range(size):
        secs.append(cards("Shared card" if r == 0 else "", _bingo_tiles(p, grid[r * size:(r + 1) * size])))
    mine = (p.get("cards") or {}).get(me)
    if mine:
        g, n = mine["grid"], mine.get("size", size)
        for r in range(n):
            secs.append(cards(f"Your card ({mine.get('lines', 0)} lines)" if r == 0 else "", _bingo_tiles(p, g[r * n:(r + 1) * n])))
    b = [btn("Deal me my own card", {"type": "deal"}, "go") if not mine else btn("Drop my card", {"type": "drop_card"}, "bad")]
    if not p.get("locked"):
        b.append(btn("Add a prediction", {"type": "add"}, ask=ask_text("text", "Prediction")))
    secs.append(buttons(b))
    places = p.get("places") or []
    if places:
        secs.append(rows("Bingo!", [row(f"{i + 1}. {(p.get('cards') or {}).get(x, {}).get('name') or (p.get('names') or {}).get(x, 'Someone')}")
                                    for i, x in enumerate(places)]))
    scores = p.get("scores") or {}
    if isinstance(scores, dict) and scores:
        secs.append(rows("Call scores", [row((p.get("names") or {}).get(k, "Someone"), pts(v))
                                         for k, v in sorted(scores.items(), key=lambda kv: -kv[1])[:8]]))
    return {"title": "ACE Bingo", "sub": "Predictions locked" if p.get("locked") else "Writing predictions",
            "sections": secs}


# ---- Canasta (canasta.py) -----------------------------------------------------------------------
# Melding needs cards picked from the hand. The menu sends the hand it showed plus the picks ("held"), and
# translate() below turns that into the groups canasta.py expects, so outside players play by the same rules.
CN_RANK = {"A": "Aces", "K": "Kings", "Q": "Queens", "J": "Jacks", "T": "10s", "3": "Black 3s"}


def _cn_rank(r):
    return CN_RANK.get(r, r + "s")


def _cn_card(c, on=False):
    c = str(c or "")
    if c.startswith("JK"):
        out = {"t": "JOKER", "c": "purple"}
    else:
        out = card(c[:2])
    if on:
        out["on"] = True
    return out


def _cn_wild(c):
    return str(c).startswith(("JK", "2"))


def _cn_meld_rows(melds, prefix=""):
    out = []
    for m in melds or []:
        cs = m.get("cards") or []
        wl = sum(1 for c in cs if _cn_wild(c))
        tag = (" · CANASTA" + (" (natural)" if not wl else "")) if len(cs) >= 7 else ""
        out.append(row(prefix + _cn_rank(m.get("rank", "?")), f"{len(cs)} cards" + (f", {wl} wild" if wl else "") + tag,
                       hl=len(cs) >= 7))
    return out


def _canasta(p, title):
    seats = p.get("seats") or []
    mine = p.get("mySeat")
    turn = p.get("turn")
    ph = p.get("phase")
    sides = p.get("sides") or []
    my_side = p.get("mySide")
    hand = list(p.get("hand") or [])
    nm = lambda i: seats[i]["name"] if isinstance(i, int) and 0 <= i < len(seats) else "?"
    side_nm = lambda sd: " & ".join(nm(i) for i in sides[sd]) if sd < len(sides) else "?"
    my_turn = mine is not None and mine == turn and ph in ("draw", "play")
    secs = []

    top = p.get("pileTop")
    pile = f"Pile: {p.get('pileSize', 0)} cards" + (" (frozen)" if p.get("frozen") else "")
    secs.append(cards(pile + " · top card", [_cn_card(top)]) if top else text("The discard pile is empty.", "dim"))
    secs.append(text(f"Hand {p.get('handNo', 1)} · {p.get('stock', 0)} cards in the stock · first to "
                     f"{pts(p.get('target'))} wins · going out needs "
                     + ("a canasta" if p.get("needCanastas", 1) == 1 else f"{p.get('needCanastas')} canastas"), "dim"))

    scores, can, red3 = p.get("scores") or [], p.get("canastas") or [], p.get("red3") or []
    rs = []
    for sd in range(len(sides)):
        extra = []
        if sd < len(can) and can[sd]:
            extra.append(f"{can[sd]} canasta{'s' if can[sd] != 1 else ''}")
        if sd < len(red3) and red3[sd]:
            extra.append(f"{len(red3[sd])} red 3{'s' if len(red3[sd]) != 1 else ''}")
        rs.append(row(("▶ " if isinstance(turn, int) and turn in sides[sd] and ph != "between" else "") + side_nm(sd),
                      pts(scores[sd] if sd < len(scores) else 0) + ("  " + ", ".join(extra) if extra else ""),
                      hl=sd == my_side))
    secs.append(rows("Scores", rs))
    counts = p.get("counts") or []
    if counts:
        secs.append(rows("Cards in hand", [row(nm(i), str(n), hl=i == mine) for i, n in enumerate(counts)]))

    melds = p.get("melds") or []
    if my_side is not None and my_side < len(melds):
        secs.append(rows("Your side's melds", _cn_meld_rows(melds[my_side]) or [row("No melds yet.", dim=True)]))
        mm = (p.get("minMeld") or [0] * len(sides))[my_side] if my_side < len(p.get("minMeld") or []) else 0
        if mm:
            secs.append(text(f"Your side's first meld must be worth {mm} points or more.", "dim"))
    for sd, ms in enumerate(melds):
        if sd != my_side and ms:
            secs.append(rows(f"{side_nm(sd)}'s melds", _cn_meld_rows(ms)))

    sub = ""
    if ph == "between":
        sub = "Hand over"
        last = p.get("last") or []
        if last:
            secs.append(rows("This hand", [row(r.get("name", "?"), f"{int(r.get('total', 0)):+,} (now {pts(r.get('score'))})")
                                           for r in last]))
        if mine is not None:
            b = [btn("Deal the next hand", {"type": "next_hand"}, "go")]
            if p.get("nextIn"):
                b.append(btn("Wait, not yet", {"type": "wait"}))
            secs.append(buttons(b))
        return {"title": title, "sub": sub, "timer": p.get("nextIn"), "sections": secs}

    if hand:
        secs.append(cards("Your hand: tap cards to pick them" if my_turn else "Your hand",
                          [_cn_card(c) for c in hand], pick="held" if my_turn else None))
    if my_turn:
        sug = p.get("suggest") or None
        b = []
        if ph == "draw":
            sub = "Your turn: draw, or take the pile"
            blocked = not top or _cn_wild(top) or str(top).startswith("3")
            b.append(btn("Draw from the stock", {"type": "draw"}, "go"))
            b.append(btn("Take the pile with the picked cards", {"type": "take", "hand": hand, "top": top},
                         off=blocked, pick="held"))
            if sug and sug.get("take") and sug.get("groups"):
                b.append(btn("Take the pile (suggested meld)", {"type": "take", "groups": sug["groups"]}))
            secs.append(buttons(b, "Your turn"))
            if blocked and top:
                secs.append(text("The pile can't be taken with a wild card or a 3 on top.", "dim"))
        else:
            sub = "Your turn: meld, then discard"
            b.append(btn("Meld the picked cards", {"type": "meld", "hand": hand}, "go", pick="held"))
            ranks = [m.get("rank") for m in (melds[my_side] if my_side is not None and my_side < len(melds) else [])]
            if ranks and any(_cn_wild(c) for c in hand):
                b.append(btn("Put the picked wild cards on a meld", {"type": "meld", "hand": hand}, pick="held",
                             ask={"key": "rank", "label": "Which meld?", "kind": "choice",
                                  "choices": [[r, _cn_rank(r)] for r in ranks]}))
            if sug and sug.get("groups"):
                b.append(btn("Play the suggested meld", {"type": "meld", "groups": sug["groups"]}))
            b.append(btn("Discard the picked card", {"type": "discard", "hand": hand}, "bad", pick="held"))
            secs.append(buttons(b, "Your turn"))
    elif isinstance(turn, int):
        sub = f"{nm(turn)}'s turn"
    return {"title": title, "sub": sub, "sections": secs}


def _canasta_move(data):
    """Picked cards from the menu -> canasta.py's move. Returns (data, error)."""
    hand, held = data.get("hand"), data.get("held")
    if data.get("groups") is not None or not isinstance(hand, list):
        return {k: v for k, v in data.items() if k not in ("hand", "held", "top")}, None
    held = held if isinstance(held, list) else []
    picked = [str(c) for c, on in zip(hand, held) if on]
    kind = data.get("type")
    if kind == "discard":
        if len(picked) != 1:
            return None, "Pick exactly one card to discard."
        return {"type": "discard", "card": picked[0]}, None
    top = str(data.get("top") or "")
    if not picked:
        return None, "Pick the cards from your hand first." if kind == "meld" else \
            "Pick the cards from your hand that meld with the top card."
    groups, wilds = {}, []
    for c in picked:
        if _cn_wild(c):
            wilds.append(c)
        else:
            groups.setdefault(c[0], []).append(c)
    if kind == "take" and top:
        groups.setdefault(top[0], []).append(top)
    if wilds:
        want = str(data.get("rank") or "")
        if want:
            groups.setdefault(want, []).extend(wilds)
        elif len(groups) == 1:
            next(iter(groups.values())).extend(wilds)
        else:
            return None, ("Wild cards on their own: use 'Put the picked wild cards on a meld'." if not groups else
                          "Pick wild cards with one rank at a time, so it's clear where they go.")
    out = []
    for r, cs in groups.items():
        g = {"cards": cs}
        if all(_cn_wild(c) for c in cs):
            g["rank"] = r
        out.append(g)
    return {"type": kind, "groups": out}, None


# ---- ACE Dice (dice.py) -------------------------------------------------------------------------
DICE_FACE = {1: "1", 2: "2", 3: "3", 4: "4", 5: "5", 6: "6"}


def _dice(p, title):
    seats = p.get("seats") or []
    mine = p.get("mySeat")
    turn = p.get("turn")
    ph = p.get("phase")
    names = {c["key"]: c["name"] for c in p.get("cats") or []}
    order = [c["key"] for c in p.get("cats") or []]
    my_turn = mine is not None and mine == turn
    who = seats[turn]["name"] if isinstance(turn, int) and turn < len(seats) else "?"
    dice = p.get("dice") or []
    held = p.get("held") or []
    left = p.get("rollsLeft", 0)
    secs = [text(f"Round {p.get('round', 1)} of 13", "dim")]
    if dice:
        hold_now = my_turn and ph == "hold"
        held = held if left > 0 else []                       # after the last roll holds don't mean anything
        secs.append(cards("Tap dice to hold them" if hold_now else ("Your dice" if my_turn else f"{who}'s dice"),
                          [{"t": DICE_FACE.get(d, str(d)), "c": "gold" if (i < len(held) and held[i]) else "grey",
                            **({"on": True} if i < len(held) and held[i] else {})} for i, d in enumerate(dice)],
                          pick="held" if hold_now else None))
    sub = "Your turn" if my_turn else f"{who}'s turn"
    if my_turn:
        b = []
        if not dice:
            b.append(btn("Roll the dice", {"type": "roll"}, "go"))
            sub = "Your turn: roll the dice"
        elif left > 0:
            b.append(btn(f"Roll the rest ({left} roll{'s' if left != 1 else ''} left)", {"type": "roll"}, "go", pick="held"))
            sub = f"Your turn: hold and roll, or score ({left} left)"
        else:
            sub = "Your turn: pick a box to score"
        if b:
            secs.append(buttons(b))
        can = p.get("can") or {}
        if dice and can:
            best = max(can.values())
            secs.append(buttons([btn(f"{names.get(k, k)}: {v}", {"type": "score", "cat": k},
                                     "win" if v == best and v else ("" if v else "dim"))
                                 for k, v in sorted(can.items(), key=lambda kv: order.index(kv[0]) if kv[0] in order else 99)],
                                "Score in" + (" (five of a kind: joker rule)" if p.get("joker") else "")))
    cards_ = p.get("cards") or []
    totals = p.get("totals") or []
    if mine is not None and mine < len(cards_):
        card_ = cards_[mine]
        t = totals[mine] if mine < len(totals) else {}
        rs = [row(names.get(k, k), "-" if card_.get(k) is None else str(card_[k]), dim=card_.get(k) is None) for k in order]
        rs.append(row(f"Top half bonus (needs {p.get('bonusAt', 63)})", f"{t.get('upper', 0)} / +{t.get('bonus', 0)}"))
        if t.get("aces"):
            rs.append(row("Extra ACEs", f"+{t['aces']}"))
        secs.append(rows("Your scorecard", rs))
    secs.append(rows("Totals", [row(("▶ " if i == turn else "") + s["name"],
                                    str((totals[i] if i < len(totals) else {}).get("total", 0)), hl=i == mine)
                                for i, s in enumerate(seats)]))
    return {"title": title, "sub": sub, "sections": secs}


# ---- Snakes & Ladders (snakes.py) ---------------------------------------------------------------
def _sl_map(m):
    out = {}
    for k, v in (m or {}).items():
        try:
            out[int(k)] = int(v)
        except (TypeError, ValueError):
            pass
    return out


def _snakes(p, title):
    seats = p.get("seats") or []
    mine = p.get("mySeat")
    turn = p.get("turn")
    pos = p.get("pos") or []
    ladders, snakes = _sl_map(p.get("ladders")), _sl_map(p.get("snakes"))
    my_turn = mine is not None and mine == turn
    who = seats[turn]["name"] if isinstance(turn, int) and turn < len(seats) else "?"
    secs = [text(f"{p.get('boardName', 'Classic')} board · first to square 100 wins", "dim")]
    last = p.get("last")
    if last:
        via = {"ladder": f", up a ladder to {last.get('to')}", "snake": f", down a snake to {last.get('to')}"}.get(last.get("via"), "")
        secs.append(text(f"{nm_seat(seats, last.get('seat'))} rolled a {last.get('die')}: square {last.get('land')}{via}",
                         {"ladder": "win", "snake": "bad"}.get(last.get("via"), "")))
    secs.append(rows("Race", [row(("▶ " if i == turn else "") + s["name"],
                                  "start" if not (pos[i] if i < len(pos) else 0) else f"square {pos[i]}", hl=i == mine)
                              for i, s in enumerate(seats)]))
    if mine is not None and mine < len(pos):
        here = pos[mine]
        ahead = []
        for n in range(here + 1, min(100, here + 6) + 1):
            if n in ladders:
                ahead.append({"t": f"{n}↑{ladders[n]}", "c": "green"})
            elif n in snakes:
                ahead.append({"t": f"{n}↓{snakes[n]}", "c": "red"})
            else:
                ahead.append({"t": str(n), "c": "gold" if n == 100 else "grey"})
        if ahead:
            secs.append(cards("The next six squares", ahead))
    sub = "Your turn" if my_turn else f"{who}'s turn"
    if my_turn:
        if p.get("phase") == "pick" and p.get("options_for"):
            b = []
            for i, o in enumerate(p["options_for"]):
                via = {"ladder": f", ladder up to {o.get('to')}", "snake": f", snake down to {o.get('to')}"}.get(o.get("via"), "")
                b.append(btn(f"Use the {o.get('die')}: square {o.get('land')}{via}", {"type": "pick", "die": i},
                             {"ladder": "win", "snake": "bad"}.get(o.get("via"), "go")))
            secs.append(buttons(b, "Pick a die"))
            sub = "Your turn: pick a die"
        else:
            secs.append(buttons([btn("Roll", {"type": "roll"}, "go")]))
            sub = "Your turn: roll"
    return {"title": title, "sub": sub, "sections": secs}


def nm_seat(seats, i):
    return seats[i]["name"] if isinstance(i, int) and 0 <= i < len(seats) else "Someone"


# ---- ACE Cryptic (cryptic.py) -------------------------------------------------------------------
# One button per clue: type the answer and translate() writes its letters into the clue's squares.
def _cr_cells(e):
    r, c = e.get("row", 0), e.get("col", 0)
    return [f"{r},{c + i}" if e.get("dir") == "a" else f"{r + i},{c}" for i in range(e.get("len", 0))]


def _cryptic(p, title):
    if p.get("phase") not in ("solving", "done"):
        return {"title": title, "sub": "", "sections": [text("Waiting for the puzzle.", "dim")]}
    fill = p.get("fill") or {}
    wrong = set(p.get("wrong") or [])
    entries = p.get("entries") or []
    solving = p.get("phase") == "solving"
    done = sum(1 for e in entries if all(fill.get(k) for k in _cr_cells(e)))
    secs = [text(f"Cryptic No. {p.get('no')} · {done} of {len(entries)} answers in"
                 + (f" · {int(p.get('elapsed', 0)) // 60} min" if p.get("elapsed") else ""), "dim")]
    if solving:
        secs.append(text("Everyone fills the same grid. Pick a clue to type its answer.", "dim"))
    for d, label in (("a", "Across"), ("d", "Down")):
        b = []
        for i, e in enumerate(entries):
            if e.get("dir") != d:
                continue
            cells = _cr_cells(e)
            pattern = "".join(fill.get(k) or "_" for k in cells)
            bad = any(k in wrong for k in cells)
            words = f"{e.get('num')}. {e.get('clue', '')} ({e.get('enum', len(cells))})"
            right = f"  {e['answer']}" if e.get("answer") else f"  {pattern}"
            tone = "win" if e.get("solved") else ("bad" if bad else ("go" if "_" not in pattern else ""))
            b.append(btn(words + right, {"type": "fill", "entry": i, "cells": cells}, tone,
                         off=not solving or bool(e.get("solved") and p.get("ticks")),
                         ask=ask_text("word", f"{e.get('num')} {label.lower()} ({e.get('enum', len(cells))})",
                                      pattern.replace("_", "") if "_" not in pattern else "")))
        if b:
            secs.append(buttons(b, label))
    allow = p.get("allow") or {}
    if solving and any(allow.values()):
        pick = [[str(i), f"{e.get('num')} {'across' if e.get('dir') == 'a' else 'down'}"] for i, e in enumerate(entries)]
        choose = lambda lab: {"key": "entry", "label": lab, "kind": "choice", "choices": pick}
        h = []
        if allow.get("check"):
            h.append(btn("Check a clue", {"type": "check"}, ask=choose("Check which clue?")))
            h.append(btn("Check the whole grid", {"type": "check", "all": True}))
        if allow.get("reveal"):
            h.append(btn("Reveal a word", {"type": "reveal"}, "bad", ask=choose("Reveal which clue?")))
        if allow.get("hint"):
            h.append(btn("Hint (underline the definition)", {"type": "hint"}, ask=choose("Hint for which clue?")))
        secs.append(buttons(h, "Help"))
    hinted = [e for e in entries if e.get("defs") and not e.get("solved")]
    if hinted:
        secs.append(rows("Definitions", [row(f"{e.get('num')} {'across' if e.get('dir') == 'a' else 'down'}",
                                             " / ".join(e["defs"])) for e in hinted]))
    if not solving and p.get("finalSecs") is not None:
        secs.append(text(f"Solved in {int(p['finalSecs']) // 60} min {int(p['finalSecs']) % 60} s!", "win"))
    return {"title": f"{title} No. {p.get('no')}", "sub": "Solving together" if solving else "Finished",
            "sections": secs}


def _cryptic_move(data):
    if data.get("type") != "fill" or "cells" not in data:
        return data, None
    cells = data.get("cells") if isinstance(data.get("cells"), list) else []
    word = re.sub(r"[^A-Za-z]", "", str(data.get("word") or "")).upper()
    if len(word) > len(cells):
        return None, f"That's {len(word)} letters. This answer has {len(cells)}."
    if not cells:
        return None, "Pick a clue."
    # a short answer fills from the start and clears the rest, an empty one clears the clue
    return {"type": "fill", "cells": [[str(k), word[i] if i < len(word) else ""] for i, k in enumerate(cells[:15])]}, None


# Menu moves that need turning into the game's own move (cards picked in a hand, a typed answer).
MOVES = {"canasta": _canasta_move, "cryptic": _cryptic_move}


def translate(game_id, data):
    """bridge.py calls this before a menu move reaches the game. Returns (move, error)."""
    fn = MOVES.get(game_id)
    if not fn or not isinstance(data, dict):
        return data, None
    return fn(data)


# ---- Game shows: Spin & Solve, Hunted, Long Shot, Spotlight, Who Am I? -----------------------
def _seat_names(p):
    return [q.get("name", "Someone") for q in p.get("seats") or []]


def _show(builder, extra=None):
    """seated() plus show-specific lobby buttons (a Spotlight subject, Who Am I?'s custom list)."""
    inner = seated(builder)

    def run(p, title):
        m = inner(p, title)
        if extra and (not p.get("started") or p.get("over")):
            m["sections"][1:1] = [s for s in extra(p) if s]
        return m
    return run


def _spin_board(mask):
    """The puzzle board as text lines: letters spaced out so blanks are easy to count."""
    from games.spin import layout
    lines = layout(mask) or [mask]
    return [text("  ".join(" ".join(w) for w in line.split(" ")), "go") for line in lines]


SPIN_VOWELS = "AEIOU"
SPIN_CONSONANTS = "BCDFGHJKLMNPQRSTVWXYZ"


def _spin_letters(label, letters, called, act_of):
    return cards(label, [{"t": c, "c": "grey"} if c in called else {"t": c, "c": "blue", "act": act_of(c)}
                         for c in letters])


def _spin(p, title):
    names = _seat_names(p)
    me = p.get("mySeat")
    ph = p.get("phase")
    turn = p.get("turn")
    who = names[turn] if isinstance(turn, int) and turn < len(names) else "?"
    mine = me is not None and me == turn
    called = set(p.get("called") or [])
    secs = [text(f"Round {p.get('round')} of {p.get('rounds')}" + (" · Toss-up" if ph == "toss" else "")
                 + (" · BONUS ROUND" if str(ph or "").startswith("bonus") else ""))]
    if p.get("cat"):
        secs.append(text(f"Category: {p['cat']}"))
    if p.get("board"):
        secs.extend(_spin_board(p["board"]))
    sub = f"{who}'s turn"
    timer = p.get("remaining")
    solve = lambda label="Solve it", tone="go": btn(label, {"type": "solve"}, tone, ask=ask_text("guess", "The answer"))
    if ph == "toss":
        t = p.get("toss") or {}
        timer = t.get("remaining")
        if t.get("done"):
            sub = "Toss-up over"
        elif t.get("buzz") is not None:
            if t["buzz"] == me:
                sub = "You buzzed! Type the answer"
                secs.append(buttons([solve()]))
            else:
                sub = f"{names[t['buzz']] if t['buzz'] < len(names) else '?'} buzzed in"
        else:
            sub = "Buzzers open! Solve the toss-up"
            if me is None:
                pass
            elif me in (t.get("out") or []):
                secs.append(text("You've had your go at this toss-up.", "dim"))
            else:
                secs.append(buttons([btn("BUZZ", {"type": "buzz"}, "go")]))
    elif ph == "turn":
        if mine:
            sub = "Your turn: spin, buy a vowel or solve"
            bank = (p.get("bank") or [0] * 8)[me]
            secs.append(buttons([btn("Spin the wheel", {"type": "spin", "power": 0.7}, "go", off=not p.get("canSpin")),
                                 solve()]))
            cost = p.get("vowelCost", 250)
            if bank >= cost:
                secs.append(_spin_letters(f"Buy a vowel ({pts(cost)})", SPIN_VOWELS, called,
                                          lambda c: {"type": "buy", "letter": c}))
            else:
                secs.append(text(f"A vowel costs {pts(cost)}. Spin to win some first.", "dim"))
    elif ph == "spinning":
        sub = f"{'You' if mine else who} spun the wheel..."
        secs.append(text("The wheel is spinning...", "dim"))
    elif ph == "call":
        sub = f"Your turn: call a consonant for {pts(p.get('wedge'))}" if mine else f"{who} is calling a letter"
        secs.append(text(f"Landed on {pts(p.get('wedge'))}.", "go"))
        if mine:
            secs.append(_spin_letters("Call a consonant", SPIN_CONSONANTS, called, lambda c: {"type": "call", "letter": c}))
    elif ph == "solving":
        if mine:
            sub = "Your turn: solve it"
            secs.append(buttons([solve(), btn("Not yet", {"type": "solve_cancel"})]))
        else:
            sub = f"{who} is solving..."
    elif ph == "roundend" and p.get("roundWin"):
        rw = p["roundWin"]
        sub = "Solved!"
        secs.append(text(f"{names[rw['seat']] if rw['seat'] < len(names) else '?'} solved it for {pts(rw['won'])}!", "win"))
    elif str(ph or "").startswith("bonus"):
        b = p.get("bonus") or {}
        bw = names[b.get("seat")] if isinstance(b.get("seat"), int) and b["seat"] < len(names) else "?"
        mine = me is not None and me == b.get("seat")
        secs.append(text(f"R S T L N E are free. {'You play' if mine else bw + ' plays'} for the golden envelope.", "dim"))
        if ph == "bonuspick":
            sub = "Your turn: pick 3 consonants and a vowel" if mine else f"{bw} is picking letters"
            if mine:
                secs.append(buttons([btn("Pick my letters", {"type": "bonus_letters"}, "go",
                                         ask=ask_text("letters", "3 consonants + 1 vowel, like DGMO"))]))
        elif ph == "bonussolve":
            sub = "Your turn: solve the bonus puzzle" if mine else f"{bw} is solving"
            if b.get("picked"):
                secs.append(text("Picked: " + " ".join(b["picked"])))
            if mine:
                secs.append(buttons([solve()]))
            for g in (b.get("guesses") or [])[-3:]:
                secs.append(text(f"Not {g}", "bad"))
        elif ph == "bonusend":
            sub = "Bonus round over"
            secs.append(text(f"The envelope held {pts(b.get('prize'))}." + (" Solved!" if b.get("won") else ""),
                             "win" if b.get("won") else "bad"))
    if p.get("lastCall") and ph not in ("toss",):
        lc = p["lastCall"]
        if not lc.get("bonus"):
            secs.append(text(f"Last letter: {lc['letter']} ({lc.get('count', 0)} on the board)", "dim"))
    if called and ph != "toss":
        secs.append(text("Called: " + " ".join(sorted(called)), "dim"))
    total, bank = p.get("total") or [], p.get("bank") or []
    secs.append(rows("Scores (total · this round)",
                     [row(("▶ " if i == turn and ph != "toss" else "") + n,
                          f"{pts(total[i] if i < len(total) else 0)} · {pts(bank[i] if i < len(bank) else 0)}", hl=i == me)
                      for i, n in enumerate(names)]))
    return {"title": title, "sub": sub, "timer": timer, "sections": secs}


def _gbp(n):
    n = int(n or 0)
    return ("-£" if n < 0 else "£") + f"{abs(n):,}"


def _hunted_q(q, act, on=True, right=None, picked=None, skip=None, extra=None):
    b = []
    for i, a in enumerate(q.get("answers") or []):
        if i == skip:
            continue
        tone = "win" if right == i else "go" if picked == i else ""
        b.append(btn(f"{letters(i)}: {a}", {**act, "choice": i, "qid": q.get("id")}, tone, off=not on))
    if extra:
        b.append(extra)
    return buttons(b)


def _hunted(p, title):
    names = _seat_names(p)
    me = p.get("mySeat")
    ph = p.get("phase")
    hunter = p.get("hunter")
    hname = p.get("hunterName") or "The Hunter"
    con = p.get("contestant")
    cname = names[con] if isinstance(con, int) and con < len(names) else "?"
    secs = [text(f"Tonight's Hunter: {hname}" + (" (you)" if hunter is not None and hunter == me else ""), "dim")]
    sub = ph or ""
    timer = p.get("remaining")
    q = p.get("q")
    if p.get("line"):
        ln = p["line"]
        secs.append(text(f"{hname}: \"{ln.get('text', ln) if isinstance(ln, dict) else ln}\"", "dim"))
    if ph in ("cash", "cash_end"):
        cb = p.get("cb") or {}
        mine = cb.get("seat") == me
        secs.append(text(f"{cname}'s Cash Builder: {cb.get('right', 0)} right = {_gbp(cb.get('right', 0) * 1000)}", "go"))
        if ph == "cash" and cb.get("q"):
            secs.append(text(cb["q"]["q"]))
            if mine:
                sub = "Answer now: Cash Builder"
                go = (cb.get("go") or 0) <= 0
                secs.append(_hunted_q(cb["q"], {"type": "answer"}, go,
                                      extra=btn("Pass", {"type": "pass", "qid": cb["q"].get("id")}, off=not go)))
            else:
                sub = f"{cname}'s Cash Builder"
        else:
            sub = "Cash Builder over"
        if cb.get("last"):
            secs.append(text(("Right: " if cb["last"].get("right") else "It was: ") + str(cb["last"].get("answer")),
                             "win" if cb["last"].get("right") else "bad"))
    elif ph in ("hunter_offer", "offer"):
        o = p.get("offers") or {}
        if ph == "hunter_offer":
            if hunter == me:
                sub = "Your turn: make the big offer"
                secs.append(buttons([btn(f"Offer {_gbp(a)}", {"type": "offer", "amount": a}, "go")
                                     for a in o.get("choices") or []], f"Tempt {cname} to step closer"))
            else:
                sub = f"{hname} is making an offer"
        else:
            mine = con == me
            sub = "Your turn: take an offer" if mine else f"{cname} is picking an offer"
            secs.append(buttons([
                btn(f"Step closer: {_gbp(o.get('high'))} (2 steps from the Hunter)", {"type": "offer", "which": "high"}, "bad", off=not mine),
                btn(f"Play for {_gbp(o.get('mid'))} (3 steps)", {"type": "offer", "which": "mid"}, "go", off=not mine),
                btn(f"Step back: {_gbp(o.get('low'))} (4 steps)", {"type": "offer", "which": "low"}, off=not mine)],
                "The offers"))
    elif ph in ("h2h", "h2h_reveal", "h2h_move", "h2h_end"):
        b = p.get("board") or {}
        c, h = b.get("c", 0), b.get("h", 0)
        home = p.get("home", 8)
        secs.append(text(f"{cname} plays for {_gbp(b.get('prize'))}", "go"))
        tiles = []
        for i in range(home):
            tile = {"t": str(i + 1), "c": "grey"}
            if i == c and i == h:
                tile = {"t": "CAUGHT", "c": "red"}
            elif i == h:
                tile = {"t": "HUNTER", "c": "red"}
            elif i == c:
                tile = {"t": cname[:10], "c": "blue"}
            tiles.append(tile)
        tiles.append({"t": "HOME", "c": "green" if c >= home else "gold"})
        secs.append(cards("The board", tiles))
        picks = p.get("picks") or {}
        playing = me is not None and (me == b.get("seat") or (hunter is not None and me == hunter))
        if q:
            secs.append(text(q["q"]))
            if ph == "h2h":
                answered = picks.get("mine") is not None
                sub = ("Answer now" if playing and not answered else
                       "Locked in" if playing else f"{cname} vs {hname}")
                secs.append(_hunted_q(q, {"type": "answer"}, playing and not answered, picked=picks.get("mine")))
                secs.append(text(f"{cname}: {'locked in' if picks.get('c') else 'thinking'} · "
                                 f"{hname}: {'locked in' if picks.get('h') else 'thinking'}", "dim"))
            else:
                sub = "The answer"
                secs.append(_hunted_q(q, {"type": "answer"}, False, right=q.get("right")))
                ans = q.get("answers") or []
                say = lambda k: ans[picks[k]] if isinstance(picks.get(k), int) and picks[k] < len(ans) else "nothing"
                secs.append(text(f"{cname} said {say('c')} · {hname} said {say('h')}", "dim"))
        if ph == "h2h_end":
            out = ((p.get("res") or {}).get(str(b.get("seat"))) or {}).get("out")
            sub = "Home!" if out == "home" else "Caught!" if out == "caught" else ""
            secs.append(text(f"{cname} got home with {_gbp(b.get('prize'))}!" if out == "home"
                             else f"{hname} caught {cname}.", "win" if out == "home" else "bad"))
    elif ph in ("final_intro", "final", "final_break", "final_hunt", "pushback", "done"):
        f = p.get("final") or {}
        team = f.get("team") or []
        in_team = me in team
        timer = f.get("clock") if ph in ("final", "final_hunt") else timer
        secs.append(text(f"The Final Hunt for {_gbp(f.get('pot'))}. Team: "
                         + (", ".join(names[i] for i in team if i < len(names)) or "nobody"), "go"))
        secs.append(text(f"Team target: {f.get('steps', 0)} steps · {hname}: {f.get('hsteps', 0)}"))
        if ph == "final" and q:
            sub = "Answer now: the Final Hunt" if in_team else "The team is answering"
            secs.append(text(q["q"]))
            if in_team:
                secs.append(_hunted_q(q, {"type": "answer"}, extra=btn("Pass", {"type": "pass", "qid": q.get("id")})))
        elif ph == "final_hunt" and q:
            mine = hunter is not None and hunter == me
            sub = "Your turn: catch the team" if mine else f"{hname} is hunting"
            secs.append(text(q["q"]))
            if mine:
                secs.append(_hunted_q(q, {"type": "answer"}, extra=btn("Pass", {"type": "pass", "qid": q.get("id")})))
        elif ph == "pushback" and q:
            sub = "Answer now: push the Hunter back" if in_team else "The team can push the Hunter back"
            secs.append(text(f"{hname} got it wrong. {q['q']}"))
            if in_team:
                secs.append(_hunted_q(q, {"type": "answer"}, skip=p.get("pushWrong")))
        elif ph == "final_intro":
            sub = "The Final Hunt"
        elif ph == "final_break":
            sub = f"{hname}'s turn next"
        if f.get("last"):
            la = f["last"]
            secs.append(text(("Right! " if la.get("right") else "Wrong. " if not la.get("pass") else "Pass. ")
                             + (f"It was {la['answer']}." if la.get("answer") else ""), "win" if la.get("right") else "bad"))
        if f.get("result"):
            secs.append(text("The team beat the Hunter!" if f["result"] == "team" else f"{hname} caught the team.",
                             "win" if f["result"] == "team" else "bad"))
    res = p.get("res") or {}
    rs = []
    for i in p.get("order") or []:
        r = res.get(str(i)) or {}
        state = {"home": "home", "caught": "caught"}.get(r.get("out"), "playing" if i == con else "waiting")
        rs.append(row(names[i] if i < len(names) else "?", (f"{_gbp(r['prize'])} · " if r.get("prize") else "") + state,
                      hl=i == me, dim=r.get("out") == "caught"))
    if rs:
        secs.append(rows("Contestants", rs))
    return {"title": title, "sub": sub, "timer": timer, "sections": secs}


def _hunted_lobby(p):
    opts = p.get("options") or {}
    me = next((q for q in p.get("players") or [] if q.get("id") == p.get("you")), {})
    if opts.get("hunter") != "player" or me.get("role") != "player":
        return []
    vol = p.get("volunteer") == p.get("you")
    return [buttons([btn("I don't want to hunt" if vol else "I want to be the Hunter", {"type": "volunteer"},
                         "" if vol else "go")])]


def _longshot(p, title):
    me = p.get("you")
    ph = p.get("phase")
    q = p.get("question")
    board = p.get("board") or []
    playing = next((r.get("playing") for r in board if r["id"] == me), False)
    secs = []
    sub = {"ready": "Get ready", "question": "Waiting for answers", "reveal": "The big column", "best": "You could have said",
           "done": "Finished"}.get(ph, "")
    jp = p.get("jp")
    if ph and ph.startswith("jp_") and jp:
        secs.append(text(f"JACKPOT: {jp.get('name')} plays for {pts(jp.get('value'))} points. Score 0 to win it.", "go"))
        mine = bool(jp.get("mine"))
        if ph == "jp_pick":
            sub = "Your turn: pick a Jackpot category" if mine else f"{jp.get('name')} is picking"
            secs.append(buttons([btn(f"{c['title']}", {"type": "jp_pick", "i": i}, "go", off=not mine)
                                 for i, c in enumerate(jp.get("cats") or [])], "Categories"))
        elif ph == "jp_answer":
            sub = "Answer now: up to 3 Long Shots" if mine else f"{jp.get('name')} is answering"
            if q:
                secs.append(text(f"{q['title']}: {q['prompt']}"))
            if mine:
                secs.append(buttons([btn("Type up to 3 answers", {"type": "jp_answer"}, "go",
                                         ask=ask_text("text", "Answers, commas between"))]))
            elif jp.get("typing"):
                secs.append(text("Typing: " + ", ".join(t for t in jp["typing"] if t), "dim"))
        elif ph == "jp_intro":
            sub = "The Jackpot"
        elif ph in ("jp_reveal", "jp_end"):
            sub = "The Jackpot answers"
            if jp.get("won") is not None and ph == "jp_end":
                secs.append(text("JACKPOT WON!" if jp["won"] else "No Jackpot this time. It rolls over.",
                                 "win" if jp["won"] else "bad"))
    elif q:
        secs.append(text(f"Question {p.get('index', 0) + 1} of {p.get('total')}: {q['title']}", "go"))
        secs.append(text(q["prompt"]))
        if ph == "question":
            if p.get("myAnswer"):
                secs.append(text(f"You said: {p['myAnswer']}", "dim"))
            elif playing:
                sub = "Answer now: the rarest right answer wins"
                secs.append(buttons([btn("Type your answer", {"type": "answer"}, "go", ask=ask_text("text", "Your answer"))]))
    groups = p.get("groups") or []
    if groups:
        names = {r["id"]: r["name"] for r in board}
        gr = []
        for g in groups:
            who = ", ".join(names.get(x, "?") for x in g.get("pids") or [])
            score = "Long Shot! 0" if g["kind"] == "right" and g["score"] == 0 else str(g["score"])
            label = g["show"] + (" (wrong)" if g["kind"] == "wrong" else "") + (f" · {who}" if who else "")
            gr.append(row(label, score, hl=me in (g.get("pids") or []), dim=g["kind"] == "wrong"))
        secs.append(rows("Answers", gr))
        if p.get("isHost") and ph in ("reveal", "best", "jp_reveal", "jp_end"):
            allow = [btn(f"Allow \"{g['show']}\"", {"type": "allow", "group": g["i"]})
                     for g in groups if g["kind"] == "wrong" and g.get("pids") is not None][:8]
            if allow:
                secs.append(buttons(allow, "Leader: count a right answer the list missed"))
    if p.get("best"):
        secs.append(rows("You could have said", [row(b["show"], b["score"]) for b in p["best"]]))
    secs.append(rows("Scores (lowest wins)",
                     [row(r["name"] + (" (bot)" if r.get("bot") else ""),
                          pts(r["total"]) + (" ✓" if r.get("locked") and ph == "question" else ""),
                          hl=r["id"] == me, dim=not r.get("online")) for r in board[:12]]))
    return {"title": title, "sub": sub, "timer": p.get("remaining") or None, "sections": secs}


def _spotlight(p, title):
    names = _seat_names(p)
    me = p.get("mySeat")
    ph = p.get("phase")
    turn = p.get("turn")
    who = names[turn] if isinstance(turn, int) and turn < len(names) else "?"
    mine = me is not None and me == turn
    board = p.get("board") or []
    rnd = "Round 1: specialist subjects" if p.get("round") == "spec" else "Round 2: general knowledge"
    secs = [text(rnd, "go")]
    subject = next((b["subject"] for b in board if b.get("seat") == turn), "") if p.get("round") == "spec" else "General knowledge"
    sub = ph or ""
    timer = p.get("remaining")
    if ph == "intro":
        sub = rnd
    elif ph == "walk":
        sub = "You're in the chair next" if mine else f"{who} takes the chair"
        secs.append(text(f"{who}. Specialist subject: {subject}." if p.get("round") == "spec" else f"{who} takes the chair."))
    elif ph in ("ask", "finish"):
        timer = p.get("clockLeft") if ph == "ask" else timer
        secs.append(text(f"{who} · {subject}" + (" · clock's out, finish this one" if ph == "finish" else ""), "dim"))
        if p.get("question"):
            secs.append(text(p["question"]))
        qn = p.get("qn")
        if mine:
            sub = "Your turn: answer now"
            secs.append(buttons([btn("Type your answer", {"type": "answer", "qn": qn}, "go", ask=ask_text("text", "Your answer")),
                                 btn("Pass", {"type": "pass", "qn": qn})]))
        else:
            sub = f"{who} is in the chair"
            along = p.get("along") or {}
            if p.get("you") and not p.get("spectating"):
                done = along.get("qn") == qn
                secs.append(buttons([btn("Play along quietly", {"type": "along", "qn": qn}, off=done,
                                         ask=ask_text("text", "Your answer"))]))
            if along.get("tried"):
                secs.append(text(f"Your play-along: {along['right']} of {along['tried']} right", "dim"))
    elif ph == "tally":
        sub = f"{who}'s score"
        sc = next((b for b in board if b.get("seat") == turn), {})
        secs.append(text(f"{who} scored {sc.get(p.get('round'), 0)} with {sc.get('passes', 0)} passes.", "win"))
    last = p.get("last")
    if last and ph in ("ask", "finish", "tally"):
        if last.get("pass"):
            secs.append(text(f"Pass. It was {last.get('a')}.", "dim"))
        else:
            secs.append(text(f"\"{last.get('given')}\": " + (f"right! ({last.get('a')})" if last.get("ok") else f"no, it was {last.get('a')}"),
                             "win" if last.get("ok") else "bad"))
        if p.get("isHost") and not last.get("pass"):
            secs.append(buttons([btn("Take that one back" if last.get("ok") else "Allow that answer",
                                     {"type": "overrule", "n": last.get("n")})], "Leader"))
    secs.append(rows("Scores", [row(f"{b['name']} · {b['subject']}", f"{b['total']} ({b['passes']} passes)",
                                    hl=b.get("seat") == me, dim=not b.get("online")) for b in board]))
    return {"title": title, "sub": sub, "timer": timer, "sections": secs}


def _spotlight_lobby(p):
    me = next((q for q in p.get("players") or [] if q.get("id") == p.get("you")), {})
    subs = p.get("subjects") or []
    if me.get("role") != "player" or not subs:
        return []
    pick = p.get("myPick")
    cur = next((s["name"] for s in subs if s["id"] == pick), None)
    picks = p.get("picks") or {}
    seated_ids = {q.get("id"): q.get("name") for q in p.get("players") or [] if q.get("role") == "player"}
    out = [buttons([btn(f"Subject: {cur}" if cur else "Pick your specialist subject", {"type": "subject"},
                        "" if cur else "go", ask={"key": "subject", "label": "Specialist subject", "kind": "choice",
                                                  "choices": [[s["id"], s["name"]] for s in subs], "def": pick or ""})])]
    names = {s["id"]: s["name"] for s in subs}
    chosen = [row(n, names.get(picks.get(pid), "not picked yet"), hl=pid == p.get("you")) for pid, n in seated_ids.items()]
    if chosen:
        out.append(rows("Subjects", chosen))
    return out


WHOAMI_ANS = (("yes", "Yes", "win"), ("no", "No", "bad"), ("maybe", "Maybe", ""))


def _whoami(p, title):
    names = _seat_names(p)
    seats = p.get("seats") or []
    me = p.get("mySeat")
    you = p.get("you")
    ph = p.get("phase")
    turn = p.get("turn")
    who = names[turn] if isinstance(turn, int) and turn < len(names) else "?"
    mine = me is not None and me == turn
    hands = p.get("hands") or []
    secs = []
    sub = f"{who}'s turn"
    if p.get("question") and ph in ("ask", "result"):
        secs.append(text(f"{'You' if mine else who} asked: {p['question']}"))
    if ph == "ask":
        answers = p.get("answers") or {}
        if mine:
            sub = "Your turn: ask a yes or no question"
            h = hands[me] if me < len(hands) else {}
            tally = {a: sum(1 for v in answers.values() if v == a) for a, _, _ in WHOAMI_ANS}
            if answers:
                secs.append(text(f"So far: {tally['yes']} yes, {tally['no']} no, {tally['maybe']} maybe", "dim"))
            secs.append(buttons([
                btn("Type your question", {"type": "question"}, "go", ask=ask_text("text", "Yes or no question")),
                btn("Go with the answers", {"type": "next"}, off=not answers),
                btn("Guess who I am", {"type": "guess"}, "go", ask=ask_text("text", "I am...")),
                btn(f"Buy a hint (-3)", {"type": "hint"}, off=not h.get("hintsLeft")),
                btn("Give up on this card", {"type": "giveup"}, "bad")]))
        elif me is not None:
            waiting = you in (p.get("waiting") or [])
            sub = f"Answer now: {who}'s question" if waiting else f"{who}'s turn"
            card = next((c for c in (hands[turn]["cards"] if turn < len(hands) else []) if c.get("current")), None)
            if card and card.get("name"):
                secs.append(text(f"{who} is {card['name']}" + (f" ({card['pack']})" if card.get("pack") else ""), "go"))
            mine_a = answers.get(you)
            secs.append(buttons([btn(lab, {"type": "answer", "a": a}, tone if mine_a == a else "", ) for a, lab, tone in WHOAMI_ANS],
                                "Your answer" + (" (tap again to take it back)" if mine_a else "")))
    elif ph == "result" and p.get("last"):
        la = p["last"]
        sub = "The answer"
        t = la.get("tally") or {}
        secs.append(text(f"{la['a'].upper()} ({t.get('yes', 0)} yes, {t.get('no', 0)} no, {t.get('maybe', 0)} maybe)",
                         "win" if la["a"] == "yes" else "bad" if la["a"] == "no" else ""))
    elif ph == "judge" and p.get("guess"):
        g = p["guess"]
        sub = "Does that guess count?" if not mine else "The table is judging your guess"
        secs.append(text(f"{who} guessed {g.get('text')}." + (f" They're {g['card']}." if g.get("card") else ""), "bad"))
        if not mine and me is not None:
            secs.append(buttons([btn(f"Count it ({p.get('counts', 0)}/{p.get('countNeed', 1)})", {"type": "count"}, "go",
                                     off=bool(p.get("iCounted")))]))
    elif ph == "solved" and p.get("guess"):
        g = p["guess"]
        sub = "Gave up" if g.get("gaveUp") else "Got it!"
        secs.append(text(f"{who} was {g.get('card') or g.get('text')}.", "bad" if g.get("gaveUp") else "win"))
    if me is not None and me < len(hands) and hands[me].get("notes"):
        secs.append(rows("What you know", [row(n.get("q", ""), "hint" if n.get("a") == "hint" else str(n.get("a", "")).capitalize())
                                           for n in hands[me]["notes"][-8:]]))
    rs = []
    for i, h in enumerate(hands):
        cur = next((c for c in h.get("cards") or [] if c.get("current")), None)
        if h.get("done"):
            card = h.get("out") or "done"
        elif cur:
            card = cur.get("name") or ("??? (" + cur["pack"] + ")" if cur.get("pack") else "???")
        else:
            card = ""
        rs.append(row(("▶ " if i == turn else "") + (names[i] if i < len(names) else "?"), f"{card} · {h.get('score', 0)} pts",
                      hl=i == me, dim=not (seats[i].get("online") if i < len(seats) else True)))
    secs.append(rows("Cards", rs))
    timer = p.get("remaining") if ph == "ask" else p.get("phaseLeft")
    return {"title": title, "sub": sub, "timer": timer, "sections": secs}


def _whoami_lobby(p):
    if not p.get("isHost") or p.get("custom") is None:
        return []
    packs = (p.get("options") or {}).get("packs", "")
    if "custom" not in str(packs).split(","):
        return []
    return [buttons([btn(f"Custom list ({p.get('customCount', 0)} names)", {"type": "custom"},
                         ask=ask_text("text", "Names, commas between", ", ".join(p.get("custom") or [])[:200]))],
                    "Leader")]


# ---- Town of ACE (town.py): secret roles, night powers, day votes, trials ---------------------------
TOWN_PHASE = {"night": "Night", "dawn": "Dawn", "day": "Day", "defence": "Trial: the defence",
              "judgement": "Trial: guilty or innocent?", "verdict": "The verdict", "hunter": "The Hunter's last shot"}
TOWN_TONE = {"town": "go", "wolves": "bad", "neutral": "win"}


def _town(p, title):
    people = p.get("people") or []
    by_seat = {q.get("seat"): q for q in people}
    nm = lambda i: (by_seat.get(i) or {}).get("name", "Someone")
    me = p.get("mySeat")
    ph = p.get("phase") or ""
    day = p.get("day") or 1
    role = p.get("role") or {}
    alive = bool(p.get("alive"))
    rnames = p.get("roleNames") or {}
    accused = p.get("accused")
    living = [q for q in people if q.get("alive")]
    secs = []
    sub = f"{TOWN_PHASE.get(ph, ph.capitalize())}" + (f" {day}" if ph in ("night", "day") else "")

    if role:
        secs.append(text(f"You are the {role.get('name', '?')}. {role.get('goal', '')}", TOWN_TONE.get(role.get("team"), "")))
        if role.get("about"):
            secs.append(text(role["about"], "dim"))
    elif me is None:
        secs.append(text("You're watching. Roles stay secret until the game ends.", "dim"))
    if me is not None and not alive:
        secs.append(text("You're dead. You can still talk with the other dead.", "bad"))
    notes = [n for n in (p.get("notes") or []) if n.get("kind") != "role" and (n.get("day") or 0) >= day - 1][-3:]
    for n in notes:
        secs.append(text(n.get("text", ""), "go" if n.get("kind") == "good" else "bad" if n.get("kind") == "bad" else ""))

    if ph == "night":
        if p.get("canAct") and role.get("verb"):
            pick = p.get("myTarget")
            verb = role["verb"]
            pack = {w.get("seat"): w.get("pick") for w in p.get("pack") or []}
            b = []
            for i in p.get("targets") or []:
                wanted = [nm(w) for w, t in pack.items() if t == i and w != me]
                b.append(btn(f"{verb} {nm(i)}" + (f" ({', '.join(wanted)})" if wanted else ""),
                             {"type": "act", "target": i}, "go" if pick == i else ""))
            if pick is not None:
                b.append(btn("Change my mind", {"type": "act", "target": None}, "dim"))
            secs.append(buttons(b, f"{verb} who tonight?" + (f" Picked: {nm(pick)}" if pick is not None else "")))
            sub = f"Your turn: {verb.lower()} someone" if pick is None else f"Night {day}: {verb.lower()} {nm(pick)}"
        elif alive:
            secs.append(text("The town is asleep. Wait for the morning.", "dim"))
    elif ph == "dawn":
        dead = p.get("lastNight") or []
        secs.append(text("Nobody died in the night." if not dead else
                         ", ".join(nm(i) for i in dead) + (" was" if len(dead) == 1 else " were") + " found dead this morning.",
                         "go" if not dead else "bad"))
    elif ph == "day":
        need = p.get("need") or 0
        my_vote = p.get("myVote")
        secs.append(text(f"Talk it over, then vote someone onto trial ({need} votes needed). "
                         f"Trials left today: {max(0, (p.get('maxTrials') or 3) - (p.get('trials') or 0))}.", "dim"))
        if alive:
            b = [btn(f"{q['name']} ({q.get('votes', 0)}/{need})", {"type": "vote", "target": q["seat"]},
                     "bad" if my_vote == q["seat"] else "")
                 for q in living if q.get("seat") != me]
            b.append(btn(f"Skip the day ({p.get('skipVotes', 0)}/{need})", {"type": "vote", "target": "skip"},
                         "go" if my_vote == "skip" else ""))
            if my_vote is not None:
                b.append(btn("Take my vote back", {"type": "vote", "target": None}, "dim"))
            secs.append(buttons(b, "Put someone on trial"))
            if my_vote is None:
                sub = f"Your turn: vote (day {day})"
            if role.get("id") == "mayor" and p.get("mayorSeat") != me:
                secs.append(buttons([btn("Reveal yourself as the Mayor", {"type": "reveal"}, "win")]))
    elif ph in ("defence", "judgement"):
        who = "You are" if accused == me else f"{nm(accused)} is"
        secs.append(text(f"{who} on trial at the gallows.", "bad"))
        if ph == "judgement" and alive and accused != me:
            j = p.get("myJudge")
            secs.append(buttons([btn("Guilty", {"type": "judge", "vote": "guilty"}, "bad" if j == "guilty" else ""),
                                 btn("Innocent", {"type": "judge", "vote": "innocent"}, "go" if j == "innocent" else ""),
                                 btn("Abstain", {"type": "judge", "vote": None}, "dim", off=j is None)],
                                f"Your verdict ({p.get('judged', 0)} voted)"))
            if j is None:
                sub = "Your turn: guilty or innocent?"
        if role.get("id") == "mayor" and alive and p.get("mayorSeat") != me:
            secs.append(buttons([btn("Reveal yourself as the Mayor", {"type": "reveal"}, "win")]))
    elif ph == "verdict" and p.get("lastJudge"):
        lj = p["lastJudge"]
        secs.append(text(f"{nm(lj.get('seat'))} was " + ("executed" if lj.get("dead") else "spared") +
                         f", {lj.get('guilty', 0)} guilty to {lj.get('innocent', 0)} innocent.", "bad" if lj.get("dead") else "go"))
    elif ph == "hunter":
        if p.get("hunter") == me and me is not None:
            secs.append(buttons([btn(f"Shoot {q['name']}", {"type": "hunt", "target": q["seat"]}, "bad")
                                 for q in living if q.get("seat") != me], "Your last shot"))
            sub = "Your turn: take someone with you"
        else:
            secs.append(text(f"{nm(p.get('hunter'))} was the Hunter and gets one last shot.", "bad"))

    def status(q):
        if not q.get("alive"):
            r = rnames.get(q.get("role"), "")
            return "dead" + (f", {r}" if r else "")
        bits = []
        if q.get("seat") == accused and ph in ("defence", "judgement"):
            bits.append("on trial")
        if q.get("role") and q.get("seat") != me:
            bits.append(rnames.get(q["role"], q["role"]))
        if q.get("mayor") and "Mayor" not in bits:
            bits.append("Mayor")
        if ph == "day" and q.get("votes"):
            bits.append(f"{q['votes']} vote{'s' if q['votes'] != 1 else ''}")
        return ", ".join(bits)
    secs.append(rows("The town", [row(f"{q.get('seat', 0) + 1}. {q.get('name', 'Someone')}" + (" (you)" if q.get("seat") == me else ""),
                                      status(q), hl=q.get("seat") == me, dim=not q.get("alive")) for q in people]))

    chans = p.get("chans") or ["town"]
    if me is not None and not alive:
        ch = "dead"
    elif ph == "night" and "wolves" in chans and alive:
        ch = "wolves"
    else:
        ch = "town"
    lines = [m for m in (p.get("chat") or []) if m.get("ch") == ch][-5:]
    if lines:
        secs.append(rows({"town": "Town talk", "wolves": "The pack", "dead": "The dead"}[ch],
                         [row((m.get("name") + ": " if m.get("name") else "") + str(m.get("text", "")), "",
                              dim=m.get("kind") == "sys") for m in lines]))
    if ch != "town" or ph != "night" or me is None:
        if me is not None:
            secs.append(buttons([btn("Say something", {"type": "chat", "ch": ch}, ask=ask_text("text", "Say"))]))
    return {"title": title, "sub": sub, "timer": p.get("remaining"), "sections": secs}



def _town_end(p):
    """After a game: who was what (the game's view shows every role once it's over)."""
    if not p.get("over"):
        return []
    names = p.get("roleNames") or {}
    people = p.get("people") or []
    if not people:
        return []
    return [rows("Who was who", [row(q.get("name", "Someone"), names.get(q.get("role"), "?") + ("" if q.get("alive") else ", dead"),
                                     hl=q.get("seat") == p.get("mySeat"), dim=not q.get("alive")) for q in people])]

BUILDERS = {
    "poker": seated(_poker), "trivia": seated(_trivia), "bigboard": seated(_bigboard), "summit": seated(_summit),
    "crown": seated(_crown), "bingo": _bingo, "holdem": _holdem, "blackjack": _blackjack, "roulette": _roulette,
    "wheel": _wheel, "baccarat": _baccarat, "craps": _craps, "slots": _slots, "videopoker": _videopoker,
    "canasta": seated(_canasta), "dice": seated(_dice), "snakes": seated(_snakes), "cryptic": seated(_cryptic),
    "spin": _show(_spin), "hunted": _show(_hunted, _hunted_lobby), "longshot": _show(_longshot),
    "spotlight": _show(_spotlight, _spotlight_lobby), "whoami": _show(_whoami, _whoami_lobby),
    "town": _show(_town, _town_end),
}
# A status line that means "it's on you now": outside servers use menu["turn"] to call the player back to the game
# (a sound and a flashing button on Roblox) when they've closed the menu to walk around.
YOUR_MOVE = re.compile(r"^(Your turn|Pick a clue|You buzzed|Buzzers open|Answer now|Place your bets|You're the shooter"
                       r"|Final wager|Final answer|Double Down! Make)", re.I)
TITLES = {"poker": "Ace Poker Night", "trivia": "Clan Trivia", "bigboard": "ACE Big Board", "summit": "ACE Summit",
          "crown": "ACE Crown Quest", "bingo": "ACE Bingo", "canasta": "Canasta", "dice": "ACE Dice",
          "snakes": "Snakes & Ladders", "cryptic": "ACE Cryptic",
          "spin": "ACE Spin & Solve", "hunted": "ACE Hunted", "longshot": "ACE Long Shot", "spotlight": "ACE Spotlight", "whoami": "ACE Who Am I?",
          "town": "Town of ACE"}


def build(p):
    gid = p.get("game")
    title = TITLES.get(gid, gid or "Game")
    fn = BUILDERS.get(gid)
    m = fn(p, title) if fn else {"title": title, "sub": "", "sections": [text("This game can't be played from here yet.", "dim")]}
    m.setdefault("sections", [])
    m["sections"] = [s for s in m["sections"] if s]
    m["log"] = log_of(p)
    m["room"] = p.get("room")
    m["leader"] = bool(p.get("isHost"))
    if m.get("timer") is not None:
        m["timer"] = round(float(m["timer"]), 1)
    m["at"] = round(time.time(), 2)
    m["turn"] = bool(YOUR_MOVE.match(str(m.get("sub") or "")))
    return m
