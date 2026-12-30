"""Hangout build mode's undo and redo on the server (games/hangoutbuild.py), with no browser.

Every edit hands back the edit that undoes it; undo puts that on the builder's redo list and redo puts it back.
Checks: a moved group (putmany of things already there) undoes to where each one was, a pasted group (putmany of
new things) undoes by taking them away, a mixed one does both, a new edit ends what could be redone, each builder
only undoes their own edits, and Clear can be undone and redone.

    python server/playtest/hangoutbuild_undo.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from games.hangoutbuild import HangoutBuild  # noqa: E402


class Room:
    """Just enough of server.py's room for the game's relay/handle."""
    code = "TEST"

    def __init__(self, game):
        self.state = game.new_state({"name": "Test"})
        self.players = {"a": {"name": "Ann", "sids": [1]}, "b": {"name": "Bob", "sids": [2]}}

    def is_host(self, pid):
        return pid == "a"


def item(iid, x):
    return {"id": iid, "type": "furniture", "kind": "sofa", "x": x, "y": 0, "z": 0, "rot": 0}


def xs(room):
    return {i: v["x"] for i, v in room.state["items"].items()}


def check(what, got, want):
    if got != want:
        print(f"FAIL {what}: got {got}, want {want}")
        sys.exit(1)
    print(f"ok   {what}")


g = HangoutBuild()
r = Room(g)
g.relay(r, "a", {"k": "put", "item": item("sofa1", 0)})
g.relay(r, "a", {"k": "put", "item": item("sofa2", 1)})
# One group edit: two moved, one new (what pasting then dropping, or Ctrl+D, sends).
g.relay(r, "a", {"k": "putmany", "items": [item("sofa1", 3), item("sofa2", 4), item("sofa3", 5)]})
check("group edit applied", xs(r), {"sofa1": 3, "sofa2": 4, "sofa3": 5})
g.handle(r, "a", "undo", {})
check("undo puts moved things back and takes the new one away", xs(r), {"sofa1": 0, "sofa2": 1})
check("redo is offered after undo", g.view(r, "a")["canRedo"], True)
g.handle(r, "a", "redo", {})
check("redo does the group edit again", xs(r), {"sofa1": 3, "sofa2": 4, "sofa3": 5})
g.handle(r, "a", "undo", {})
g.relay(r, "a", {"k": "put", "item": item("sofa1", 9)})
check("a new edit ends redo", g.view(r, "a")["canRedo"], False)
check("redo with nothing to redo says so", g.handle(r, "a", "redo", {}), "Nothing of yours to redo.")
# Bob's edits are his own.
g.relay(r, "b", {"k": "put", "item": item("bobs1", 7)})
g.handle(r, "a", "undo", {})
check("Ann's undo leaves Bob's sofa", xs(r), {"sofa1": 0, "sofa2": 1, "bobs1": 7})
# Room settings.
g.relay(r, "a", {"k": "meta", "name": "Renamed"})
g.handle(r, "a", "undo", {})
check("undo a rename", r.state["name"], "Test")
g.handle(r, "a", "redo", {})
check("redo a rename", r.state["name"], "Renamed")
# Clear, then undo and redo it.
g.handle(r, "a", "clear", {})
check("clear empties the room", xs(r), {})
g.handle(r, "a", "undo", {})
check("undo clear brings everything back", len(xs(r)), 3)
g.handle(r, "a", "redo", {})
check("redo clear empties it again", xs(r), {})
print("Hangout build undo/redo: all good")
