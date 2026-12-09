"""Check longshot/questions.txt: every line parses, no answer is listed twice, and no answer's
spelling is close enough to another answer's that the typo matcher could mix them up.

    python longshot/tools/check.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "..", "server"))
from games import longshot  # noqa: E402


def main():
    path = longshot.QUESTIONS_TXT
    problems = 0
    with open(path, encoding="utf-8") as f:
        for n, line in enumerate(f, 1):
            s = line.strip()
            if not s or s.startswith(("#", "[", "?")):
                continue
            if not longshot.re.match(r"^(.+?)\s+(\d{1,3})$", s):
                print(f"line {n}: no score at the end: {s}")
                problems += 1
    packs = longshot.load_packs()
    total = 0
    for key, p in packs.items():
        for q in p["questions"]:
            total += 1
            seen = {}
            for i, a in enumerate(q["answers"]):
                for k in a["keys"]:
                    if k in seen and seen[k] != i:
                        print(f"[{key}] {q['title']}: '{k}' is listed twice")
                        problems += 1
                    seen[k] = i
            for i, a in enumerate(q["answers"]):
                for k in a["keys"]:
                    got = longshot.match(q, k)
                    if got != i:
                        other = q["answers"][got]["show"] if got is not None else "nothing"
                        print(f"[{key}] {q['title']}: '{k}' matches {other}, not {a['show']}")
                        problems += 1
            if len(q["answers"]) < 6:
                print(f"[{key}] {q['title']}: only {len(q['answers'])} answers (fine, but short)")
    print(f"{len(packs)} packs, {total} questions, {problems} problem(s).")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
