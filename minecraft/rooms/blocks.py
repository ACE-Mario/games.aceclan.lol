"""Block names for Paper 26.x. Checks block states against blocks.json (from PrismarineJS minecraft-data pc/26.1) and
fixes names Minecraft renamed, because the plugin turns any block it doesn't know into white concrete.

    from blocks import fix
    fix("chain[axis=y]")  ->  ("minecraft:iron_chain[axis=y]", "chain is iron_chain now")
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
RENAMES = {                      # old name -> name in 26.x
    "chain": "iron_chain",
    "grass_path": "dirt_path",
    "grass": "short_grass",
    "sign": "oak_sign",
    "wall_sign": "oak_wall_sign",
    "chain_block": "iron_chain",
}
EXTRA = {}                       # blocks new in 26.2 that blocks.json doesn't have yet: name -> {state: [values]}
_known = None


def known():
    global _known
    if _known is None:
        with open(os.path.join(HERE, "blocks.json"), encoding="utf-8") as f:
            _known = json.load(f)
        _known.update(EXTRA)
    return _known


def split(state):
    s = str(state).strip()
    if s.startswith("minecraft:"):
        s = s[10:]
    name, _, props = s.partition("[")
    props = props.rstrip("]")
    return name, [p for p in props.split(",") if p] if props else []


def fix(state):
    """(fixed state, note or None). Renamed blocks are fixed; raises ValueError for blocks or properties 26.x lacks."""
    name, props = split(state)
    note = None
    if name in RENAMES:
        note = f"{name} is {RENAMES[name]} now"
        name = RENAMES[name]
    table = known()
    if name not in table:
        raise ValueError(f"{name!r} isn't a Minecraft 26.x block (if it's new in 26.2, add it to EXTRA in blocks.py)")
    allowed = table[name]
    for p in props:
        k, _, v = p.partition("=")
        if k not in allowed:
            raise ValueError(f"{name} has no property {k!r} (it has: {', '.join(sorted(allowed)) or 'none'})")
        if allowed[k] and v not in allowed[k]:
            raise ValueError(f"{name}[{k}={v}]: {k} can be {', '.join(allowed[k])}")
    out = "minecraft:" + name + (f"[{','.join(props)}]" if props else "")
    return out, note


def rename(state):
    """Only the renames, never raises (for the server, which pastes whatever the room file says)."""
    name, props = split(state)
    if name not in RENAMES:
        return state
    return "minecraft:" + RENAMES[name] + (f"[{','.join(props)}]" if props else "")
