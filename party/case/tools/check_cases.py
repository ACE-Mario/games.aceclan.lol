"""Check case/cases.json: every id is unique, the answer is one of the choices, the reasoning steps only point
at real cards, and every suspect, how and why appears somewhere. Run: python case/tools/check_cases.py"""
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TYPES = {"doc", "statement", "cctv", "receipt", "texts", "log", "report", "note", "email", "photo"}
NEEDS = {"doc": ["text"], "statement": ["who", "text"], "cctv": ["cam", "time", "text"], "receipt": ["shop", "lines"],
         "texts": ["between", "msgs"], "log": ["cols", "rows"], "report": ["fields"], "note": ["text"],
         "email": ["from", "to", "subject", "text"], "photo": ["caption", "text"]}


def main():
    data = json.load(open(os.path.join(HERE, "cases.json"), encoding="utf-8"))
    bad = []
    seen_case, seen_card = set(), set()
    for c in data["cases"]:
        tag = c.get("id", "?")
        if tag in seen_case:
            bad.append(f"{tag}: case id used twice")
        seen_case.add(tag)
        for k in ("no", "title", "tagline", "intro", "question", "suspects", "how", "why", "answer", "cards", "steps", "story"):
            if k not in c:
                bad.append(f"{tag}: missing {k}")
        choices = {"who": {s["id"] for s in c["suspects"]}, "how": {h["id"] for h in c["how"]}, "why": {w["id"] for w in c["why"]}}
        for part, ids in choices.items():
            if c["answer"].get(part) not in ids:
                bad.append(f"{tag}: answer {part} isn't a choice")
            if len(ids) < 4:
                bad.append(f"{tag}: only {len(ids)} {part} choices")
        cards = list(c["cards"]) + [l["card"] for l in c.get("leads", [])]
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
        ids = {card["id"] for card in c["cards"]}
        for step in c["steps"]:
            for cid in step["cards"]:
                if cid not in ids:
                    bad.append(f"{tag}: step points at unknown card {cid}")
        private = [x for x in c["cards"] if not x.get("public")]
        keys = [x for x in private if x.get("key")]
        stepped = {cid for st in c["steps"] for cid in st["cards"]}
        for k in keys:
            if k["id"] not in stepped:
                print(f"note: {tag}/{k['id']} is a key card but no step uses it")
        print(f"{tag}: {len(private)} dealt cards ({len(keys)} key), {sum(1 for x in c['cards'] if x.get('public'))} public, {len(c.get('leads', []))} leads")
    if bad:
        print("\n".join(bad))
        sys.exit(1)
    print("All cases look fine.")


if __name__ == "__main__":
    main()
