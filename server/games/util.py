"""Small helpers shared by many games: checks for text and numbers that come from pages, and safe file saves.

Each function here is one real behaviour that used to be copied into several files. Where two copies behaved
differently they stay different here too (a separate function, or a parameter), so moving a game over to these
never changes what it keeps.
"""
import contextlib
import json
import math
import os
import re

_CONTROL = re.compile(r"[\x00-\x1f\x7f]")     # control characters (newlines and tabs included)


def clean(text, limit):
    """Typed text on one line: runs of spaces/newlines become one space, trimmed, cut to `limit` characters."""
    return re.sub(r"\s+", " ", str(text or "")).strip()[:limit]


def clean_line(text, limit):
    """Like clean(), but other control characters (\\x00 and the like, which \\s doesn't match) become spaces first.
    For text from outside the browser pages, e.g. Minecraft / Roblox chat."""
    return clean(_CONTROL.sub(" ", str(text or "")), limit)


def live_text(value, limit):
    """Text someone is still typing: control characters become spaces and double spaces are squeezed, but it isn't
    trimmed (a trailing space is just the next word coming)."""
    text = _CONTROL.sub(" ", str(value or ""))
    return re.sub(r" {2,}", " ", text)[:limit]


def clean_name(value, limit):
    """A saved room's name (Board, Bingo card): control characters dropped, one line, trimmed, at most `limit` long."""
    return re.sub(r"\s+", " ", _CONTROL.sub("", str(value or ""))).strip()[:limit].strip()


def slug_of(name, limit):
    """A saved room's file / link name from its name: "Game Awards 2026" -> "game-awards-2026"."""
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:limit].strip("-")


def num(v, lo, hi, default=0.0, inf_ok=False):
    """A number from the page as a float clamped to lo..hi; `default` if it isn't a number or is NaN.

    Infinity gives `default` too, unless inf_ok is set: then it is clamped like any other number (to lo or hi).
    """
    try:
        f = float(v)
    except (TypeError, ValueError):
        return default
    if math.isnan(f) or (math.isinf(f) and not inf_ok):
        return default
    return max(lo, min(hi, f))


def write_atomic(path, text, lock=None):
    """Save `text` to `path` via path + ".tmp" and os.replace, so a crash never leaves half a file.

    `lock` (optional, e.g. a threading.Lock) is held for the write and the swap, so two saves of the same file at
    once can't trip over one tmp file. The folder must already exist. OSError is passed on for the caller to handle.
    """
    tmp = path + ".tmp"
    with lock if lock is not None else contextlib.nullcontext():
        with open(tmp, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, path)


def write_json(path, data, lock=None, **dump_args):
    """write_atomic() for JSON: `data` as json.dumps(data, **dump_args) (e.g. indent=1, separators=..., ensure_ascii=False)."""
    write_atomic(path, json.dumps(data, **dump_args), lock)
