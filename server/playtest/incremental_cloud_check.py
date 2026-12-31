"""Critical Mass cloud save checks (no browser, no clan PC): saving, the stale-base conflict that stops one device
silently replacing another's progress, loading, the revision list and bad input. Runs on a throwaway folder.

    python server/playtest/incremental_cloud_check.py
"""
import json
import logging
import os
import shutil
import sys
import tempfile

FOLDER = tempfile.mkdtemp(prefix="ace-incremental-")
os.environ["ACE_INCREMENTAL_DIR"] = FOLDER
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from flask import Flask                          # noqa: E402
import incremental_cloud                         # noqa: E402  (needs ACE_INCREMENTAL_DIR set first)

problems = []


def check(ok, what):
    if not ok:
        problems.append(what)


def post(c, path, body):
    r = c.post("/api/incremental/" + path, data=json.dumps(body), content_type="text/plain")
    return r.status_code, r.get_json()


try:
    app = Flask(__name__)
    incremental_cloud.register(app, logging.getLogger("test"))
    c = app.test_client()
    code = "0123456789abcdef0123456789abcdef"

    st, j = post(c, "save", {"code": code, "base": 0, "score": 5, "save": "first"})
    check(st == 200 and j["rev"] == 1, f"first save: {st} {j}")
    st, j = post(c, "save", {"code": code, "base": 0, "score": 2, "save": "stale"})
    check(st == 409 and j["rev"] == 1 and j["score"] == 5, f"stale base must be refused: {st} {j}")
    st, j = post(c, "save", {"code": code, "base": 1, "score": 6, "save": "second"})
    check(st == 200 and j["rev"] == 2, f"save on top: {st} {j}")
    st, j = post(c, "load", {"code": code})
    check(st == 200 and j["save"] == "second" and j["rev"] == 2, f"load gives the newest: {st} {j}")
    st, j = post(c, "revs", {"code": code})
    check(st == 200 and [r["rev"] for r in j["revs"]] == [2, 1], f"revision list: {st} {j}")
    st, j = post(c, "rev", {"code": code, "rev": 1})
    check(st == 200 and j["save"] == "first", f"old revision kept: {st} {j}")
    st, _ = post(c, "load", {"code": "f" * 32})
    check(st == 404, f"unknown code should be 404, got {st}")
    st, _ = post(c, "save", {"code": "../../etc", "save": "x"})
    check(st == 400, f"bad code should be 400, got {st}")
    st, _ = post(c, "save", {"code": code, "base": 2, "save": "x" * (300 * 1024)})
    check(st == 413, f"huge save should be 413, got {st}")
    check(not any(n.endswith(".tmp") for _, _, fs in os.walk(FOLDER) for n in fs), "no half-written files left")
finally:
    shutil.rmtree(FOLDER, ignore_errors=True)

for p in problems:
    print("FAIL " + p)
if problems:
    sys.exit(1)
print("ok: cloud save (10 checks)")
