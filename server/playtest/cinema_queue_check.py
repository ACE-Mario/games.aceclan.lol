"""Cinema queue checks (no browser, no clan PC): subtitles next to a video, "Resume" spots and "Play now" pushing a
film back down the queue. Runs on a throwaway cinema folder with a fake video file.

    python server/playtest/cinema_queue_check.py
"""
import os
import shutil
import sys
import tempfile
import time

FOLDER = tempfile.mkdtemp(prefix="ace-cinema-")
os.environ["ACE_CINEMA_DIR"] = FOLDER
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

import cinema                                   # noqa: E402  (needs ACE_CINEMA_DIR set first)
from games.hangout import Hangout               # noqa: E402


class Room:
    """Just enough of server.py's room for the Hangout's screen actions."""
    def __init__(self, game):
        self.code = "hangout"
        self.state = game.new_state()
        self.players = {"p1": {"name": "Mario", "area": "cinema", "sids": [1]}}


def main():
    try:
        # A "video" (the server never decodes it) and its subtitles with a language tag
        with open(os.path.join(FOLDER, "Clan Movie.mp4"), "wb") as f:
            f.write(b"\0" * 1000)
        with open(os.path.join(FOLDER, "Clan Movie.en.srt"), "w", encoding="cp1252") as f:
            f.write("1\n00:00:01,000 --> 00:00:04,000\nCafé line\n")
        g = Hangout()
        room = Room(g)
        act = lambda op, **d: g.handle(room, "p1", "screen", {"area": "cinema", "op": op, **d})
        fresh = lambda: (cinema._scan.update(at=0), cinema.find(vid))[1]

        v = cinema.scan(force=True)[0]
        vid = v["id"]
        assert v["subs"] and "Café line" in cinema.subtitles(vid), "subtitles next to the video are found (Windows-1252 too)"

        assert act("add", kind="file", src=vid, dur=3600) is None
        sc = room.state["screens"]["cinema"]
        assert sc["queue"][0].get("subs") is True, "the queue item says it has subtitles"

        sc["at"] -= 600                                          # ten minutes in, then pause
        act("pause")
        assert 599 <= fresh()["resume"] <= 601, "pausing leaves a Resume spot"

        act("play")
        sc["at"] -= 60
        act("add", kind="yt", src="dQw4w9WgXcQ", now=True)        # Play now: the film goes back to #2...
        assert 659 <= sc["queue"][1].get("from", 0) <= 661
        act("next", n=sc["queue"][0]["n"])                       # ...and carries on from there when it comes back
        assert 659 <= sc["pos"] <= 661 and sc["playing"] and "from" not in sc["queue"][0]

        sc["at"] -= 4000                                         # played to the end: nothing to resume
        act("ended", n=sc["queue"][0]["n"])
        assert fresh()["resume"] == 0, "a finished film forgets its spot"

        act("add", kind="file", src=vid, dur=3600, pos=1234)     # the picker's Resume button
        assert sc["pos"] == 1234

        sc["at"] -= 100
        g._spot_at = 0
        g.tick(room, time.time())                                # every 30 s while playing (a restart keeps the spot)
        assert 1333 <= fresh()["resume"] <= 1335

        act("clear")
        act("add", kind="file", src=vid, dur=3600, pos=20)        # under a minute in: just starts it, no spot kept
        act("next", n=sc["queue"][0]["n"])
        assert fresh()["resume"] == 0
        print("cinema queue: subtitles, resume spots and Play now all OK")
    finally:
        shutil.rmtree(FOLDER, ignore_errors=True)


if __name__ == "__main__":
    main()
