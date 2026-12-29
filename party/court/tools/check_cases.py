"""Check party/court/cases.json: run  python -I party/court/tools/check_cases.py  (exit 1 on a problem).

Checks the shape (see party/court/CASES.md), lengths, ids, icons that exist in icons.js, unique titles, and the
house rules (no socks)."""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
HATS = {"none", "cap", "beanie", "bucket", "top", "crown", "hardhat", "chef", "cowboy"}


def main():
    with open(os.path.join(ROOT, "cases.json"), encoding="utf-8") as f:
        data = json.load(f)
    with open(os.path.join(ROOT, "icons.js"), encoding="utf-8") as f:
        icons = set(json.loads(re.search(r"var ICONS = (\{.*?\});", f.read(), re.S).group(1)))
    bad = []

    def card(c, where):
        if not isinstance(c, dict) or not c.get("title"):
            bad.append(f"{where}: a card needs a title")
            return
        if len(c["title"]) > 60:
            bad.append(f"{where}: title over 60 characters: {c['title']}")
        if len(c.get("note", "")) > 90:
            bad.append(f"{where}: note over 90 characters: {c['note']}")
        if c.get("icon") not in icons:
            bad.append(f"{where}: unknown icon {c.get('icon')!r} ({c['title']})")

    def twist(lst, where, most):
        """BREAKING NEWS twists: a headline (60) and what changed (140); court.py cuts anything longer."""
        if not isinstance(lst, list) or len(lst) > most:
            bad.append(f"{where}: twists must be a list of at most {most}")
            return
        for t in lst:
            if not isinstance(t, dict) or not t.get("title") or not t.get("text"):
                bad.append(f"{where}: a twist needs a title and a text")
            elif len(t["title"]) > 60 or len(t["text"]) > 140:
                bad.append(f"{where}: twist over 60 (title) or 140 (text) characters: {t['title']}")

    ids = set()
    for i, c in enumerate(data.get("cases", [])):
        w = f"case {c.get('id', i)}"
        if not re.fullmatch(r"[a-z0-9-]{2,40}", c.get("id", "")):
            bad.append(f"{w}: id must be a-z, 0-9 and dashes")
        if c.get("id") in ids:
            bad.append(f"{w}: id used twice")
        ids.add(c.get("id"))
        for k in ("title", "charge"):
            if not c.get(k):
                bad.append(f"{w}: needs a {k}")
        # court.py cuts anything longer than these when it loads the file
        for k, n in (("title", 70), ("charge", 120)):
            if len(c.get(k) or "") > n:
                bad.append(f"{w}: {k} over {n} characters")
        if len((c.get("defendant") or {}).get("blurb") or "") > 140:
            bad.append(f"{w}: defendant blurb over 140 characters")
        for x in c.get("facts", []):
            if len(x) > 140:
                bad.append(f"{w}: fact over 140 characters: {x}")
        for x in c.get("sentences", []):
            if len(x) > 100:
                bad.append(f"{w}: sentence over 100 characters: {x}")
        d = c.get("defendant") or {}
        if not d.get("name"):
            bad.append(f"{w}: defendant needs a name")
        if (d.get("look") or {}).get("hat", "none") not in HATS:
            bad.append(f"{w}: hat must be one of {sorted(HATS)}")
        if not 2 <= len(c.get("facts", [])) <= 5:
            bad.append(f"{w}: 2-5 facts")
        if not 2 <= len(c.get("witnesses", [])) <= 6:
            bad.append(f"{w}: 2-6 witnesses")
        for x in c.get("witnesses", []):
            if not (x.get("name") and x.get("who") and x.get("saw")):
                bad.append(f"{w}: a witness needs name, who and saw")
            elif len(x["who"]) > 80 or len(x["saw"]) > 160:
                bad.append(f"{w}: witness {x['name']}: who over 80 or saw over 160 characters")
        twist(c.get("twists") or [], w, 3)
        for side in ("prosecution", "defence"):
            cards = (c.get("evidence") or {}).get(side) or []
            if not 1 <= len(cards) <= 4:
                bad.append(f"{w}: 1-4 {side} cards")
            for x in cards:
                card(x, f"{w} {side}")
    titles = set()
    for x in data.get("evidence", []):
        card(x, "evidence")
        if x.get("title") in titles:
            bad.append(f"evidence: title used twice: {x.get('title')}")
        titles.add(x.get("title"))
    if len(data.get("evidence", [])) < 30:
        bad.append("evidence: at least 30 generic cards (two hands of six, with room to spare)")
    for k, n in (("sentences", 6), ("agendas", 6), ("objections", 4)):
        if len(data.get(k, [])) < n:
            bad.append(f"{k}: at least {n}")
    twist(data.get("twists", []), "twists", 200)
    if len(data.get("twists", [])) < 6:
        bad.append("twists: at least 6 general ones (used by cases without their own)")
    for a in data.get("agendas", []):
        if isinstance(a, dict) and a.get("side", "") not in ("", "guilty", "not"):
            bad.append(f"agenda side must be '', 'guilty' or 'not': {a}")
    # the "Stuck?" card (court.py _prompts): each list at least 4 lines (four are shown at a time), each at most 140
    prompts = data.get("prompts") or {}
    for k in ("ask", "stand", "judge", "spin_prosecution", "spin_defence"):
        lst = prompts.get(k)
        if not isinstance(lst, list) or len(lst) < 4:
            bad.append(f"prompts.{k}: at least 4 lines")
            continue
        for x in lst:
            if not isinstance(x, str) or not x.strip() or len(x) > 140:
                bad.append(f"prompts.{k}: each line 1-140 characters: {x!r}")
            elif re.search(r"\{(?!(defendant|charge|witness|card|floor)\})\w+\}", x):
                bad.append(f"prompts.{k}: unknown {{placeholder}} in: {x}")
    if re.search(r"\bsocks?\b", json.dumps(data), re.I):
        bad.append("no socks anywhere (another courtroom game's theme)")
    for b in bad:
        print("PROBLEM:", b)
    print(f"{len(data.get('cases', []))} cases, {len(data.get('evidence', []))} evidence cards, "
          f"{len(data.get('sentences', []))} sentences, {len(data.get('agendas', []))} agendas, "
          f"{len(data.get('twists', []))} general twists + {sum(len(c.get('twists') or []) for c in data.get('cases', []))} case twists")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
