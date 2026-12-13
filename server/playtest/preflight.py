"""Before the games server restarts onto new code, bots play a quick round of every game on that code.

The PC's auto deploy (G:\\AceClan\\tools\\auto_deploy.py) runs this before it restarts the games server. A game that
crashes or gets stuck holds the restart, and what broke goes to Jerry's Errors tab. Run it by hand the same way:

    python server/playtest/preflight.py                      # test the committed code (HEAD)
    python server/playtest/preflight.py --worktree           # test the files as they are now, uncommitted edits too
    python server/playtest/preflight.py --games poker,town   # only some games
    python server/playtest/preflight.py --baseline abc1234   # failures that abc1234 has too don't count (see below)

It never touches the live server or its saved data: the code is copied to a temporary folder first (git archive of
the commit), and round_bots.py runs there with its own empty server/saved/ folder, no network and a fake clock.
A full run takes under a minute.

--baseline: the commit that's running now. If a game fails, it's tried again on that commit with the same random
seed. A game that fails there too was already broken before this merge: it's reported, but doesn't hold the
restart (holding it would keep a fix for something else from going live).

--report: send what failed to Jerry's Errors tab (http://127.0.0.1:5000/errors/report). Never a Discord message.

Exit code: 0 = fine to restart, 1 = something new broke (hold the restart), 2 = the test couldn't run.
"""
import argparse
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
RUNNER = os.path.join("server", "playtest", "round_bots.py")
JERRY = os.environ.get("ACE_JERRY_ERRORS", "http://127.0.0.1:5000/errors/report")
NO_WINDOW = 0x08000000 if os.name == "nt" else 0       # CREATE_NO_WINDOW: auto deploy runs hidden


def git(repo, *args, binary=False):
    out = subprocess.run(["git", "-C", repo, *args], capture_output=True, creationflags=NO_WINDOW, timeout=120)
    if out.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {out.stderr.decode('utf-8', 'replace').strip()}")
    return out.stdout if binary else out.stdout.decode("utf-8", "replace").strip()


def copy_commit(repo, ref, dest):
    """The code exactly as committed (what auto deploy would restart onto)."""
    data = git(repo, "archive", "--format=zip", ref, binary=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        z.extractall(dest)


def copy_worktree(repo, dest):
    """The files as they are now: tracked and new ones, not ignored ones (so not server/saved/)."""
    names = git(repo, "ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0")
    for name in filter(None, names):
        src = os.path.join(repo, name)
        if not os.path.isfile(src):
            continue                                   # deleted but not committed yet
        out = os.path.join(dest, name)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        shutil.copy2(src, out)


def run_tests(tree, seed, games, timeout, runner=None):
    """Run round_bots.py inside a copied tree (runner: use this copy of it instead of the tree's own). Returns its report."""
    report_file = os.path.join(tree, "preflight-report.json")
    if runner:                                         # it tests the server it sits next to, so put it in the tree
        os.makedirs(os.path.dirname(os.path.join(tree, RUNNER)), exist_ok=True)
        shutil.copy2(runner, os.path.join(tree, RUNNER))
    runner = os.path.join(tree, RUNNER)
    if not os.path.isfile(runner):
        return {"ok": False, "error": "round_bots.py isn't in this commit", "games": []}
    env = dict(os.environ)
    env.update({
        "ACE_JERRY_ERRORS": "http://127.0.0.1:9/errors/report",   # the copy's own crash reports go nowhere
        "ACE_CINEMA_DIR": os.path.join(tree, "_cinema"),
        "ACE_ROOM_EMPTY_SECONDS": "60",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONIOENCODING": "utf-8",
    })
    cmd = [sys.executable, runner, "--seed", str(seed), "--json", report_file]
    if games:
        cmd += ["--games", ",".join(games)]
    try:
        out = subprocess.run(cmd, cwd=os.path.join(tree, "server"), env=env, capture_output=True,
                             timeout=timeout, creationflags=NO_WINDOW)
        text = out.stdout.decode("utf-8", "replace") + out.stderr.decode("utf-8", "replace")
    except subprocess.TimeoutExpired as e:
        text = (e.stdout or b"").decode("utf-8", "replace")
        return {"ok": False, "error": f"the test took over {timeout} s and was stopped", "output": text[-4000:], "games": []}
    try:
        with open(report_file, encoding="utf-8") as f:
            report = json.load(f)
    except (OSError, ValueError):
        return {"ok": False, "error": "the test stopped without a report", "output": text[-4000:], "games": []}
    report["output"] = text[-20000:]
    return report


def seed_for(sha):
    """Same commit, same moves: a failure can be run again exactly. A new commit tries new random moves."""
    return int(hashlib.sha1(sha.encode()).hexdigest()[:6], 16)


def first_line(text):
    return (text or "").strip().splitlines()[0][:300] if (text or "").strip() else ""


def report_to_jerry(result):
    """One entry per broken game in Jerry's Errors tab (grouped there, so a repeat just counts up)."""
    items = []
    short = result.get("commit", "")[:7]
    held = set(result.get("new_failures", []))
    if result.get("import_error"):
        items.append({"source": "games-server", "kind": "preflight", "where": "server.py",
                      "message": "Restart held: the games server doesn't start on the new code",
                      "stack": result["import_error"][-6000:], "version": short})
    if result.get("error") and not result.get("games"):
        items.append({"source": "games-server", "kind": "preflight", "where": "preflight",
                      "message": f"Bot test couldn't run: {result['error']}",
                      "stack": result.get("output", "")[-6000:], "version": short})
    for g in result.get("games", []):
        if g.get("ok"):
            continue
        new = g["game"] in held
        msg = (f"Restart held: {g['name']} failed the bot test" if new
               else f"{g['name']} fails the bot test (already broken before this merge)")
        items.append({"source": "games-server", "kind": "preflight", "where": g["game"],
                      "message": msg + ": " + first_line(g["problems"][0] if g.get("problems") else ""),
                      "stack": "\n\n".join(g.get("problems", []))[-6000:], "version": short,
                      "extra": {"seed": result.get("seed"), "commit": result.get("commit")}})
    if not items:
        return 0
    req = urllib.request.Request(JERRY, data=json.dumps(items[:20]).encode("utf-8"),
                                 headers={"Content-Type": "application/json"}, method="POST")
    try:
        urllib.request.urlopen(req, timeout=5).read()
    except Exception as e:
        print(f"(Couldn't reach Jerry's Errors tab: {e})")
    return len(items)


def main():
    ap = argparse.ArgumentParser(description="Bots play every game on new code before the games server restarts.")
    ap.add_argument("--repo", default=REPO, help="the games.aceclan.lol checkout (default: this one)")
    ap.add_argument("--ref", default="HEAD", help="the commit to test (default HEAD)")
    ap.add_argument("--worktree", action="store_true", help="test the files as they are, uncommitted edits too")
    ap.add_argument("--baseline", help="the commit running now: games that fail there too don't hold the restart")
    ap.add_argument("--games", help="only these game ids, comma-separated")
    ap.add_argument("--seed", type=int, help="random seed (default: from the commit, so a rerun repeats exactly)")
    ap.add_argument("--timeout", type=int, default=600, help="seconds before the test counts as hung (default 600)")
    ap.add_argument("--json", help="write the result here")
    ap.add_argument("--report", action="store_true", help="send failures to Jerry's Errors tab")
    ap.add_argument("--keep", action="store_true", help="keep the temporary copy (to look at a failure)")
    args = ap.parse_args()

    t0 = time.time()
    games = [g for g in (args.games or "").split(",") if g]
    try:
        sha = git(args.repo, "rev-parse", args.ref)
    except Exception as e:
        print(f"Couldn't read the commit: {e}")
        return 2
    seed = args.seed if args.seed is not None else seed_for(sha + ("+worktree" if args.worktree else ""))
    tmp = tempfile.mkdtemp(prefix="ace-preflight-")
    result = {"commit": sha, "worktree": args.worktree, "seed": seed, "started": int(t0)}
    code = 2
    try:
        tree = os.path.join(tmp, "new")
        os.makedirs(tree)
        (copy_worktree(args.repo, tree) if args.worktree else copy_commit(args.repo, sha, tree))
        what = "the working files" if args.worktree else f"commit {sha[:7]}"
        print(f"Bots are playing every game on {what} (seed {seed})...", flush=True)
        report = run_tests(tree, seed, games, args.timeout)
        result.update(report)
        print(report.get("output", "").rstrip())
        failed = [g["game"] for g in report.get("games", []) if not g.get("ok")]
        new_failures = list(failed)
        if failed and args.baseline:                   # were these broken before the merge too?
            try:
                base_sha = git(args.repo, "rev-parse", args.baseline)
                base = os.path.join(tmp, "base")
                os.makedirs(base)
                copy_commit(args.repo, base_sha, base)
                print(f"\nTrying {', '.join(failed)} on the running commit {base_sha[:7]} with the same seed...", flush=True)
                # the new commit's test, run on the old code: same checks on both sides
                before = run_tests(base, seed, failed, args.timeout, runner=os.path.join(tree, RUNNER))
                old_bad = {g["game"] for g in before.get("games", []) if not g.get("ok")}
                if before.get("import_error") or (before.get("error") and not before.get("games")):
                    old_bad = set()                    # couldn't test the old code: count everything as new
                new_failures = [g for g in failed if g not in old_bad]
                result["baseline"] = {"commit": base_sha, "also_failed": sorted(old_bad)}
                if old_bad:
                    print(f"Already broken on {base_sha[:7]} too (reported, not holding the restart): {', '.join(sorted(old_bad))}")
            except Exception as e:
                print(f"(Couldn't test the running commit: {e})")
        result["new_failures"] = new_failures
        if report.get("import_error") or (report.get("error") and not report.get("games")):
            result["new_failures"] = result["new_failures"] or ["(server)"]
            if report.get("error"):
                print(f"\nFAILED: {report['error']}")
                print(report.get("output", "")[-3000:])
            code = 1
        else:
            code = 1 if new_failures else 0
    except Exception as e:
        result.update(ok=False, error=f"{e!r}")
        print(f"The bot test couldn't run: {e!r}")
        code = 2
    finally:
        result["seconds"] = round(time.time() - t0, 1)
        result["hold"] = code == 1
        if args.keep:
            print(f"Copy kept in {tmp}")
        else:
            shutil.rmtree(tmp, ignore_errors=True)
    broke = ["the games server itself (it doesn't start)" if g == "(server)" else g for g in result.get("new_failures", [])]
    verdict = {0: "OK to restart.", 1: "HOLD the restart: " + ", ".join(broke) + " broke.",
               2: "The test couldn't run."}[code]
    print(f"\n{verdict} ({result['seconds']} s)")
    if args.json:
        slim = dict(result)
        slim["output"] = slim.get("output", "")[-8000:]
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(slim, f, indent=1)
    if args.report and (code != 0 or any(not g.get("ok") for g in result.get("games", []))):
        report_to_jerry(result)
    return code


if __name__ == "__main__":
    sys.exit(main())
