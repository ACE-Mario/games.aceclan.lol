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
              "holdem", "blackjack", "roulette", "wheel", "baccarat", "craps", "slots", "videopoker"]
BLURB = {
    "poker": "Texas hold'em for points with your friends.",
    "trivia": "Multiple choice against the clock.",
    "bigboard": "Buzz in on a board of clues.",
    "summit": "Climb the money ladder as a team.",
    "crown": "Roll, move and answer to win every gem.",
    "bingo": "Shared prediction bingo cards.",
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
        for key, choices in (p.get("choices") or {}).items():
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


BUILDERS = {
    "poker": seated(_poker), "trivia": seated(_trivia), "bigboard": seated(_bigboard), "summit": seated(_summit),
    "crown": seated(_crown), "bingo": _bingo, "holdem": _holdem, "blackjack": _blackjack, "roulette": _roulette,
    "wheel": _wheel, "baccarat": _baccarat, "craps": _craps, "slots": _slots, "videopoker": _videopoker,
}
# A status line that means "it's on you now": outside servers use menu["turn"] to call the player back to the game
# (a sound and a flashing button on Roblox) when they've closed the menu to walk around.
YOUR_MOVE = re.compile(r"^(Your turn|Pick a clue|You buzzed|Buzzers open|Answer now|Place your bets|You're the shooter"
                       r"|Final wager|Final answer|Double Down! Make)", re.I)
TITLES = {"poker": "Ace Poker Night", "trivia": "Clan Trivia", "bigboard": "ACE Big Board", "summit": "ACE Summit",
          "crown": "ACE Crown Quest", "bingo": "ACE Bingo"}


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
