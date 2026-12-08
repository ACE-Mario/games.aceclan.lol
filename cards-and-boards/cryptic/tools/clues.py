"""Read and check the cryptic clue bank (cryptic/clues/*.txt).

Each line is   ANSWER | clue with the [definition] in square brackets | how it works
for example    SPARE  | [Extra] small trim | S{small} + PARE{trim}

The answer can have spaces or hyphens (TAKE OFF, X-RAY); the grid uses the letters and the
game shows the (4,3) style length after the clue. The "how it works" part is a little formula
that this script checks letter by letter, so a clue's wordplay really does make its answer:

    A + B          one piece after another
    WORD{gloss}    letters, with what in the clue gave them (the gloss is shown to players)
    anag(X)        the letters of X, mixed up
    rev(X)         X backwards
    ins(X, Y)      X put inside Y
    del(X, Y)      X with the letters Y taken out
    hid            the answer is hidden in the clue as written; hidrev: hidden backwards
    dd             double definition (two [definitions], no wordplay to check)
    cd             cryptic definition (the whole clue is the [definition])
    hom(X)         sounds like X (anything after hom is a note, not checked)

Run it to check every clue:   python cryptic/tools/clues.py
"""
import glob
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CLUE_DIR = os.path.join(os.path.dirname(HERE), "clues")


# ---- Formula parsing ----------------------------------------------------------------------
class Bad(Exception):
    pass


def tokenize(text):
    out, i = [], 0
    while i < len(text):
        ch = text[i]
        if ch.isspace():
            i += 1
        elif ch in "+(),":
            out.append(ch)
            i += 1
        elif ch == "{":
            j = text.index("}", i)
            out.append(("gloss", text[i + 1:j]))
            i = j + 1
        elif ch.isalpha():
            j = i
            while j < len(text) and (text[j].isalpha()):
                j += 1
            out.append(text[i:j])
            i = j
        else:
            raise Bad(f"odd character {ch!r} in the formula")
    return out


FUNCS = {"anag": 1, "rev": 1, "ins": 2, "del": 2}


def parse(tokens):
    pos = 0

    def peek():
        return tokens[pos] if pos < len(tokens) else None

    def expr():
        nonlocal pos
        parts = [term()]
        while peek() == "+":
            pos += 1
            parts.append(term())
        return parts[0] if len(parts) == 1 else ("cat", parts)

    def term():
        nonlocal pos
        tok = peek()
        if not isinstance(tok, str) or not tok.isalpha():
            raise Bad(f"expected letters or a function, got {tok!r}")
        pos += 1
        if tok in FUNCS:
            if peek() != "(":
                raise Bad(f"{tok} needs brackets")
            pos += 1
            args = [expr()]
            while peek() == ",":
                pos += 1
                args.append(expr())
            if peek() != ")":
                raise Bad(f"{tok}( is missing its )")
            pos += 1
            if len(args) != FUNCS[tok]:
                raise Bad(f"{tok} takes {FUNCS[tok]} part(s)")
            node = (tok, args)
        else:
            if not tok.isupper():
                raise Bad(f"letters must be in capitals: {tok}")
            node = ("lit", tok)
        if isinstance(peek(), tuple):            # {gloss}
            node = ("g", node, peek()[1])
            pos += 1
        return node

    node = expr()
    if pos != len(tokens):
        raise Bad(f"left over in the formula: {tokens[pos:]}")
    return node


def fixed(node):
    """The letters a node always gives (for anag and del), or None if it can vary."""
    if node[0] == "g":
        return fixed(node[1])
    kind, val = node
    if kind == "lit":
        return val
    if kind == "cat":
        parts = [fixed(p) for p in val]
        return None if None in parts else "".join(parts)
    if kind == "rev":
        f = fixed(val[0])
        return f[::-1] if f is not None else None
    return None


def outcomes(node):
    """Every string a node can give, where that's a small set (del can remove any one run)."""
    if node[0] == "g":
        return outcomes(node[1])
    kind, val = node
    if kind == "del":
        whole, take = fixed(val[0]), fixed(val[1])
        if whole is None or take is None:
            raise Bad("del() needs plain letters")
        outs = {whole[:i] + whole[i + len(take):] for i in range(len(whole)) if whole.startswith(take, i)}
        if not outs:
            raise Bad(f"{take} isn't in {whole}")
        return outs
    f = fixed(node)
    return {f} if f is not None else None


def match(node, target):
    if node[0] == "g":
        return match(node[1], target)
    kind, val = node
    if kind == "lit":
        return val == target
    if kind == "cat":
        return match_seq(val, target)
    if kind == "rev":
        return match(val[0], target[::-1])
    if kind == "anag":
        f = fixed(val[0])
        if f is None:
            outs = outcomes(val[0])
            if outs is None:
                raise Bad("anag() needs plain letters inside")
            return any(sorted(o) == sorted(target) for o in outs)
        return sorted(f) == sorted(target)
    if kind == "del":
        return target in outcomes(node)
    if kind == "ins":
        inner, outer = val
        n = len(target)
        for i in range(1, n):
            for j in range(i + 1, n):
                if match(inner, target[i:j]) and match(outer, target[:i] + target[j:]):
                    return True
        return False
    raise Bad(f"unknown part {kind}")


def match_seq(parts, target):
    if not parts:
        return target == ""
    first, rest = parts[0], parts[1:]
    for k in range(1, len(target) - len(rest) + 1):
        if match(first, target[:k]) and match_seq(rest, target[k:]):
            return True
    return False


# ---- Explanation text for players ---------------------------------------------------------
def render(node, top=True):
    """Readable wordplay, e.g. 'H (hospital) inside TREAT', 'anagram of ROPE ENDS IT'."""
    if node[0] == "g":
        return f"{render(node[1], False)} ({node[2]})"
    kind, val = node
    if kind == "lit":
        return val
    if kind == "cat":
        return " + ".join(render(p, False) for p in val)
    if kind == "anag":
        inner = val[0]
        parts = inner[1] if inner[0] == "cat" else [inner]
        return "anagram of " + " ".join(render(p, False) for p in parts)
    if kind == "rev":
        return render(val[0], False) + " reversed"
    if kind == "ins":
        return f"{render(val[0], False)} inside {render(val[1], False)}"
    if kind == "del":
        return f"{render(val[0], False)} without {render(val[1], False)}"
    return "?"


def explain(formula):
    """Turn the formula into a readable line for players."""
    f = formula.strip()
    if f == "dd":
        return "Double definition."
    if f == "cd":
        return "Cryptic definition."
    if f == "hid":
        return "Hidden in the clue."
    if f == "hidrev":
        return "Hidden backwards in the clue."
    if f.startswith("hom"):
        return "Sounds like " + f[3:].strip(" ()") + "."
    node = parse(tokenize(f))
    out = render(node)
    if node[0] == "cat":                      # a charade: wrap anagrams/containers in brackets for clarity
        out = " + ".join(f"[{render(p, False)}]" if p[0] in ("anag", "ins", "rev", "del") or (p[0] == "g" and p[1][0] in ("anag", "ins", "rev", "del"))
                         else render(p, False) for p in node[1])
    return out[0].upper() + out[1:] + "."


def show_hidden(clue, word, backwards=False):
    """'Hidden in micRO BINoculars.': the words that hold the answer, with it in capitals."""
    shown = clue.replace("[", "").replace("]", "")
    target = word[::-1] if backwards else word
    idx = [i for i, ch in enumerate(shown) if ch.isalpha()]
    letters = "".join(shown[i] for i in idx).upper()
    k = letters.find(target)
    if k < 0:
        return None
    a, b = idx[k], idx[k + len(target) - 1]
    start = shown.rfind(" ", 0, a) + 1
    end = shown.find(" ", b)
    end = len(shown) if end < 0 else end
    out = "".join(ch.upper() if a <= i <= b and ch.isalpha() else ch.lower() for i, ch in enumerate(shown[start:end], start))
    return f"Hidden {'backwards ' if backwards else ''}in {out.strip(' ,.?!')}."


# ---- The bank -----------------------------------------------------------------------------
def enumeration(answer):
    groups = re.split(r"([ -])", answer)
    out = ""
    for g in groups:
        out += "," if g == " " else "-" if g == "-" else str(len(g))
    return out


def letters_only(text):
    return re.sub(r"[^A-Z]", "", text.upper())


def check_line(answer, clue, formula):
    if not re.fullmatch(r"[A-Z]+(?:[ -][A-Z]+)*", answer):
        raise Bad("answer must be capitals, with single spaces or hyphens")
    word = letters_only(answer)
    defs = re.findall(r"\[([^\]]+)\]", clue)
    if not defs:
        raise Bad("no [definition] marked")
    if clue.count("[") != clue.count("]"):
        raise Bad("unbalanced [ ]")
    shown = clue.replace("[", "").replace("]", "")
    f = formula.strip()
    if f == "dd":
        if len(defs) < 2:
            raise Bad("a double definition needs two [definitions]")
        return
    if f == "cd":
        if shown.strip(" ?!.") != defs[0].strip(" ?!."):
            raise Bad("a cryptic definition marks the whole clue")
        return
    if f.startswith("hom"):
        return
    if f in ("hid", "hidrev"):
        target = word if f == "hid" else word[::-1]
        if target not in letters_only(shown):
            raise Bad("the answer isn't hidden in the clue")
        return
    node = parse(tokenize(f))
    if not match(node, word):
        raise Bad(f"the wordplay doesn't make {word}")


def load(strict=True):
    """All clues: [{"answer", "word", "clue", "enum", "how", "file", "line"}]."""
    bank, problems, seen = [], [], {}
    for path in sorted(glob.glob(os.path.join(CLUE_DIR, "*.txt"))):
        with open(path, encoding="utf-8") as fh:
            for n, raw in enumerate(fh, 1):
                line = raw.strip()
                if not line or line.startswith("#"):
                    continue
                parts = [p.strip() for p in line.split("|")]
                where = f"{os.path.basename(path)}:{n}"
                if len(parts) != 3:
                    problems.append(f"{where}: needs 3 parts split by |")
                    continue
                answer, clue, formula = parts
                try:
                    check_line(answer, clue, formula)
                except Bad as e:
                    problems.append(f"{where}: {answer}: {e}")
                    continue
                word = letters_only(answer)
                if word in seen:
                    problems.append(f"{where}: {answer} is already in {seen[word]}")
                    continue
                seen[word] = where
                how = explain(formula)
                if formula.strip() in ("hid", "hidrev"):
                    how = show_hidden(clue, word, formula.strip() == "hidrev") or how
                bank.append({"answer": answer, "word": word, "clue": clue, "enum": enumeration(answer),
                             "how": how, "file": where})
    if problems and strict:
        print("\n".join(problems))
    return bank, problems


if __name__ == "__main__":
    bank, problems = load()
    lengths = {}
    for c in bank:
        lengths[len(c["word"])] = lengths.get(len(c["word"]), 0) + 1
    print(f"{len(bank)} clues OK, {len(problems)} problems. Lengths: {dict(sorted(lengths.items()))}")
    sys.exit(1 if problems else 0)
