"""Check party/case/cases.json before committing a new or edited case.

Run:  python -I party/case/tools/check_cases.py

What it checks (anything under "problems" makes it exit with 1, "notes" are only printed):
  * case and card ids are unique, every case has the fields the game reads, and its number (`no`) isn't taken
  * the answer is one of the who / how / why choices, and each list has at least 4 choices
  * every card has the fields its type needs, and its table-like parts have the right shape
    (a log row has one cell per column, a text message is [who, time, text], report fields and receipt lines are pairs),
    because a wrong shape draws a broken card on the table
  * every step only points at real cards, and every suspect is named somewhere in the evidence
    (a suspect nobody mentions can't be ruled out)
  * key cards are never public (key cards are dealt to players; public cards start on the board)
  * notes: a key card no step uses, or a case with very few or very many key cards
"""
import json
import os
import re
import sys

# The folder above tools/, i.e. party/case/
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Card types the page knows how to draw, and the fields each one needs (case.js draws one layout per type).
NEEDS = {
    "doc": ["text"],
    "statement": ["who", "text"],
    "cctv": ["cam", "time", "text"],
    "receipt": ["shop", "lines"],
    "texts": ["between", "msgs"],
    "log": ["cols", "rows"],
    "report": ["fields"],
    "note": ["text"],
    "email": ["from", "to", "subject", "text"],
    "photo": ["caption", "text"],
}
TYPES = set(NEEDS)

# Fields every case needs before the server will put it on the shelf.
CASE_FIELDS = ("no", "title", "tagline", "intro", "question", "suspects", "how", "why", "answer", "cards", "steps", "story")


def card_text(card):
    """All the words on a card, flattened into one string (used to see who a card mentions)."""
    out = []

    def walk(value):
        if isinstance(value, str):
            out.append(value)
        elif isinstance(value, (list, tuple)):
            for v in value:
                walk(v)
        elif isinstance(value, dict):
            for k, v in value.items():
                if k not in ("id", "type", "key", "public"):
                    walk(v)

    walk(card)
    return " ".join(out)


def shape_problems(tag, card):
    """Problems with the table-like parts of one card (rows, messages, fields, receipt lines)."""
    bad = []
    cid = f"{tag}/{card.get('id')}"
    kind = card.get("type")
    if kind == "log":
        width = len(card.get("cols", []))
        for i, row in enumerate(card.get("rows", [])):
            if not isinstance(row, list) or len(row) != width:
                bad.append(f"{cid}: log row {i + 1} has {len(row) if isinstance(row, list) else '?'} cells, the log has {width} columns")
    elif kind == "texts":
        for i, msg in enumerate(card.get("msgs", [])):
            if not isinstance(msg, list) or len(msg) != 3:
                bad.append(f"{cid}: message {i + 1} should be [who, time, text]")
    elif kind in ("report", "receipt"):
        part = "fields" if kind == "report" else "lines"
        for i, pair in enumerate(card.get(part, [])):
            if not isinstance(pair, list) or len(pair) != 2:
                bad.append(f"{cid}: {part} entry {i + 1} should be a [label, value] pair")
    return bad


def check_case(c, seen_case, seen_no, seen_card):
    """Check one case. Returns (problems, notes, summary line)."""
    bad, notes = [], []
    tag = c.get("id", "?")

    # ---- The case itself -------------------------------------------------------------------------------
    if tag in seen_case:
        bad.append(f"{tag}: case id used twice")
    seen_case.add(tag)
    if not re.fullmatch(r"[a-z0-9-]+", str(tag)):
        bad.append(f"{tag}: case id should be lower-case letters, numbers and dashes")
    for k in CASE_FIELDS:
        if k not in c:
            bad.append(f"{tag}: missing {k}")
    if c.get("no") in seen_no:
        bad.append(f"{tag}: case number {c.get('no')} is already used by {seen_no[c.get('no')]}")
    seen_no[c.get("no")] = tag
    if c.get("difficulty", 2) not in (1, 2, 3):
        bad.append(f"{tag}: difficulty should be 1, 2 or 3")
    if "colour" in c and not re.fullmatch(r"#[0-9a-fA-F]{6}", c["colour"]):
        bad.append(f"{tag}: colour should look like #aabbcc")
    if any(k not in c for k in ("suspects", "how", "why", "answer", "cards", "steps")):
        return bad, notes, f"{tag}: not checked further"

    # ---- The answer is one of the choices ---------------------------------------------------------------
    choices = {"who": {s["id"] for s in c["suspects"]}, "how": {h["id"] for h in c["how"]}, "why": {w["id"] for w in c["why"]}}
    for part, ids in choices.items():
        if c["answer"].get(part) not in ids:
            bad.append(f"{tag}: answer {part} isn't a choice")
        if len(ids) < 4:
            bad.append(f"{tag}: only {len(ids)} {part} choices")

    # ---- Every card (and every lead's card) -------------------------------------------------------------
    leads = c.get("leads", [])
    cards = list(c["cards"]) + [lead["card"] for lead in leads]
    for card in cards:
        cid = card.get("id")
        if cid in seen_card:
            bad.append(f"{tag}: card id {cid} used twice")
        seen_card.add(cid)
        if card.get("type") not in TYPES:
            bad.append(f"{tag}/{cid}: unknown type {card.get('type')}")
        for k in ["title"] + NEEDS.get(card.get("type"), []):
            if not card.get(k):
                bad.append(f"{tag}/{cid}: missing {k}")
        bad += shape_problems(tag, card)
        if card.get("key") and card.get("public"):
            bad.append(f"{tag}/{cid}: a card can't be both key (dealt) and public (on the board)")
    lead_ids = [lead.get("id") for lead in leads]
    if len(set(lead_ids)) != len(lead_ids):
        bad.append(f"{tag}: two leads share an id")

    # ---- Steps only point at real cards (leads are optional, so steps never need them) ------------------
    ids = {card["id"] for card in c["cards"]}
    for i, step in enumerate(c["steps"]):
        if not step.get("cards"):
            bad.append(f"{tag}: step {i + 1} points at no cards")
        for cid in step.get("cards", []):
            if cid not in ids:
                bad.append(f"{tag}: step {i + 1} points at unknown card {cid}")

    # ---- Every suspect is named in the evidence, so the team can rule them in or out --------------------
    words = " ".join(card_text(card) for card in c["cards"])
    for s in c["suspects"]:
        first = s["name"].split()[0]
        if s["name"] not in words and first not in words:
            bad.append(f"{tag}: suspect {s['name']} isn't mentioned on any card")

    # ---- Notes: things that are allowed but worth a second look -----------------------------------------
    private = [x for x in c["cards"] if not x.get("public")]
    keys = [x for x in private if x.get("key")]
    stepped = {cid for st in c["steps"] for cid in st.get("cards", [])}
    for k in keys:
        if k["id"] not in stepped:
            notes.append(f"note: {tag}/{k['id']} is a key card but no step uses it")
    if private and not 0.25 <= len(keys) / len(private) <= 0.7:
        notes.append(f"note: {tag} has {len(keys)} key cards out of {len(private)} dealt ones (usually about half)")

    public = sum(1 for x in c["cards"] if x.get("public"))
    return bad, notes, f"{tag}: {len(private)} dealt cards ({len(keys)} key), {public} public, {len(leads)} leads"


def main():
    data = json.load(open(os.path.join(HERE, "cases.json"), encoding="utf-8"))
    problems = []
    seen_case, seen_no, seen_card = set(), {}, set()
    for c in data["cases"]:
        bad, notes, line = check_case(c, seen_case, seen_no, seen_card)
        print(line)
        for n in notes:
            print("  " + n)
        problems += bad
    if problems:
        print("\nProblems:\n" + "\n".join(problems))
        sys.exit(1)
    print(f"All {len(data['cases'])} cases look fine.")


if __name__ == "__main__":
    main()
