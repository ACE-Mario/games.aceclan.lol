"""Pen strokes from a drawing pad, checked before they're kept: shared by Sketch & Guess and ACE Relay.

Both games' pages send the same live drawing messages ("live" event, see each game's relay()):
    {"k": "start", "c": "#rrggbb", "w": width, "x", "y"}    pen down: a new freehand line
    {"k": "pts", "p": [x, y, x, y, ...]}                     more points for the line being drawn
    {"k": "shape", "c", "w", "sh": one of SHAPES, "p": [x1, y1, x2, y2]}   a line / box / oval corner to corner
    {"k": "fill", "c", "x", "y"}                             paint bucket at one point
    {"k": "undo"}, {"k": "clear"}

A drawing is a list of strokes: {"c", "w", "p"} (freehand), {"c", "w", "sh", "p"} (shape) or {"c", "fill": True, "p"}.
Everything from the page is checked: colours must be #rrggbb, numbers are clamped to the 0..CANVAS square, and a
drawing can't grow past MAX_STROKES strokes / MAX_POINTS numbers.

Kangaroo Court's pad (court.py `drawing`) checks a whole finished drawing at once, on a different page size and
with smaller limits, so it keeps its own check.
"""
import re

MAX_POINTS = 40000            # numbers kept per drawing (x and y each count; a huge scribble stops adding after this)
MAX_STROKES = 600             # strokes per drawing
SHAPES = ("line", "rect", "ellipse", "frect", "fellipse")
COLOURS = re.compile(r"^#[0-9a-f]{6}$")
CANVAS = 1000                 # drawings use a 0..1000 square; the page scales it
MAX_WIDTH = 60                # thickest pen
MAX_BATCH = 400               # numbers in one "pts" message (200 points)


def coords(values):
    """Numbers from the page as whole canvas coordinates, clamped to 0..CANVAS (raises on junk)."""
    return [max(0, min(CANVAS, int(v))) for v in values]


def width(data):
    """The pen width from a drawing message, 1..MAX_WIDTH (default 6). Raises on junk."""
    return max(1, min(MAX_WIDTH, int(data.get("w", 6))))


def apply(strokes, data):
    """Add one live drawing message to `strokes` (changed in place).

    Returns the cleaned-up message (what to pass on to anyone watching the drawing live), or None when the message
    was bad, too big, or changed nothing (an undo with nothing left to undo, an unknown kind). Bad numbers never
    raise out of here: the message is just dropped, and `strokes` is left as it was.
    """
    kind = data.get("k")
    try:
        if kind == "start":
            c = str(data.get("c", "#000000")).lower()
            if not COLOURS.match(c) or len(strokes) >= MAX_STROKES:
                return None
            w = width(data)
            x, y = coords([data.get("x"), data.get("y")])
            strokes.append({"c": c, "w": w, "p": [x, y]})
            return {"k": "start", "c": c, "w": w, "x": x, "y": y}
        if kind == "pts":
            pts = data.get("p")
            if not strokes or not isinstance(pts, list) or len(pts) > MAX_BATCH or len(pts) % 2:
                return None
            if sum(len(st["p"]) for st in strokes) + len(pts) > MAX_POINTS:
                return None
            pts = coords(pts)
            strokes[-1]["p"] += pts
            return {"k": "pts", "p": pts}
        if kind == "shape":
            c, sh, pts = str(data.get("c", "")).lower(), str(data.get("sh", "")), data.get("p")
            if not COLOURS.match(c) or sh not in SHAPES or len(strokes) >= MAX_STROKES \
                    or not isinstance(pts, list) or len(pts) != 4:
                return None
            w = width(data)
            pts = coords(pts)
            strokes.append({"c": c, "w": w, "sh": sh, "p": pts})
            return {"k": "shape", "c": c, "w": w, "sh": sh, "p": pts}
        if kind == "fill":
            c = str(data.get("c", "")).lower()
            if not COLOURS.match(c) or len(strokes) >= MAX_STROKES:
                return None
            x, y = coords([data.get("x"), data.get("y")])
            strokes.append({"c": c, "fill": True, "p": [x, y]})
            return {"k": "fill", "c": c, "x": x, "y": y}
        if kind == "undo":
            if not strokes:
                return None
            strokes.pop()
            return {"k": "undo"}
        if kind == "clear":
            strokes.clear()
            return {"k": "clear"}
    except (TypeError, ValueError):
        return None
    return None
