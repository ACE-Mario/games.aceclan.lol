"""Check Mic Drop's words (party/micdrop/bars.txt) and the rhyme ear, before committing new bars.

Run:  python -I party/micdrop/tools/check.py

Problems (exit code 1):
  * a section is too short for a full game, a line is in twice, or a [setup] line uses an unknown {name}
  * a [setup] line is too long to fit a bar once a long name is put in, or ends on one of its own rhyme hints
  * a [bot] line has no {r} (bots and the house must end on a rhyme)
  * the rhyme ear (micdrop.py rhymes_with / inner_rhymes / callout_words) gets a known case wrong
Notes (printed only): rhyme hints the ear wouldn't hear as a rhyme on its own. Hints always count, so this is fine,
but a lot of them on one line usually means a typo in the list.
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
sys.path.insert(0, os.path.join(ROOT, "server"))

# micdrop.py imports the kit, which imports only the standard library and paths.py, so load it on its own
# (importing the games package would pull in the whole server and Flask).
import importlib.util  # noqa: E402

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod

pkg = type(sys)("games")
pkg.__path__ = [os.path.join(ROOT, "server", "games")]
sys.modules["games"] = pkg
md = load("games.micdrop", os.path.join(ROOT, "server", "games", "micdrop.py"))

problems, notes = [], []
bank = {"matchup": [], "setup": [], "bot": []}
section = None
with open(os.path.join(ROOT, "party", "micdrop", "bars.txt"), encoding="utf-8") as f:
    for n, raw in enumerate(f, 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = re.fullmatch(r"\[(\w+)\]", line)
        if m:
            section = m.group(1)
            continue
        bank.setdefault(section, []).append((n, line))

for key, least in (("matchup", 6), ("setup", 12), ("bot", 1)):
    if len(bank[key]) < least:
        problems.append(f"[{key}] has {len(bank[key])} lines, the game needs at least {least}")
    seen = {}
    for n, line in bank[key]:
        k = line.lower().split("|")[0].strip()
        if k in seen:
            problems.append(f"line {n}: [{key}] repeats line {seen[k]}: {line[:60]}")
        seen[k] = n

for n, line in bank["matchup"]:
    if " vs " not in line:
        problems.append(f"line {n}: a matchup needs ' vs ': {line}")

LONG = {"opp": "Somebody Longname", "side": "Crunchy peanut butter", "them": "Crunchy peanut butter"}
for n, line in bank["setup"]:
    if "|" not in line:
        problems.append(f"line {n}: a setup needs 'line | rhymes': {line[:60]}")
        continue
    text, words = (x.strip() for x in line.split("|", 1))
    hints = [w.strip().lower() for w in words.split(",") if w.strip()]
    for name in re.findall(r"\{(\w+)\}", text):
        if name not in LONG:
            problems.append(f"line {n}: unknown {{{name}}} (use {{opp}}, {{side}} or {{them}})")
    filled = md.fill(text, **LONG)
    if len(filled) > 90:
        problems.append(f"line {n}: {len(filled)} characters with long names, too long for a bar: {text[:50]}")
    end = md.last_word(text)
    if end in hints:
        problems.append(f"line {n}: ends on '{end}', which is also in its own rhyme list")
    deaf = [w for w in hints if not md.rhymes_with(w, end)]
    if len(deaf) > len(hints) // 2:
        notes.append(f"line {n}: the ear doesn't hear {len(deaf)}/{len(hints)} hints as rhymes for '{end}': {', '.join(deaf[:5])}")

for n, line in bank["bot"]:
    if "{r}" not in line:
        problems.append(f"line {n}: a bot line needs {{r}}: {line}")

# ---- the rhyme ear: known answers ----
cases = [
    (md.rhymes_with("late", "great"), True, "late / great"),
    (md.rhymes_with("night", "bite"), True, "night / bite"),
    (md.rhymes_with("hat", "hate"), False, "hat / hate (short vs long a)"),
    (md.rhymes_with("cats", "hat"), True, "plural cats / hat"),
    (md.rhymes_with("great", "great"), False, "the same word twice isn't a rhyme"),
    (md.inner_rhymes("I'm late with my plate so I wait", "great"), 2, "inner rhymes capped at 2"),
    (md.inner_rhymes("nothing in here rhymes at all", "great"), 0, "no inner rhymes"),
    (bool({"bo", "bo's"} & md.callout_words("Bo", "Dogs", "Cats")), False, "2-letter names are too short to call out"),
    ("ann's" in md.callout_words("Ann", "Dogs", "Cats"), True, "a name with 's counts"),
    ("dogs" in md.callout_words("Ann", "Dogs", "Cats"), True, "their side's word counts"),
    ("pineapple" in md.callout_words("Ann", "No pineapple on pizza", "Pineapple on pizza"), False,
     "a word both sides share isn't a callout"),
]
for got, want, what in cases:
    if got != want:
        problems.append(f"rhyme ear: {what}: got {got!r}, wanted {want!r}")

for x in notes:
    print("note ", x)
for x in problems:
    print("FAIL ", x)
print(f"{len(bank['matchup'])} matchups, {len(bank['setup'])} setups, {len(bank['bot'])} bot lines: "
      f"{'OK' if not problems else str(len(problems)) + ' problem(s)'}")
sys.exit(1 if problems else 0)
