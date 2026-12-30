"""Test of the Game Kit itself: makes a game from every template in a throwaway copy of the repo, then checks it.

    python tools/gamekit/test_gamekit.py

For each template (tools/gamekit/templates/*):
  1. "gamekit.py new" makes a game from it in a temporary copy of the repo (the real repo is never touched)
  2. "gamekit.py check" finds it wired up everywhere with no warnings, runs its starter rule tests
     (server/playtest/<id>_rules.py), and bots play it through the real server code (preflight)
  3. "gamekit.py sim --strict" plays 100 bot games straight through the rules: every game must finish, with no
     crash, no refused bot move and nothing one seat's page shouldn't see
  4. "gamekit.py remove --yes" takes it out again, and every shared file is exactly as it was before
Before that it runs test_kit_helpers.py (the kit's own helpers on tiny made-up games).

Run it after changing server/games/kit.py, shared/kit.js, gamekit.py or a template. Takes about 20 seconds.
Exit code 0 = all fine.
"""
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
NO_WINDOW = 0x08000000 if os.name == "nt" else 0
SHARED = ["server/games/__init__.py", "shared/paths.js", "index.html", "hidden.json", "OVERVIEW.md",
          "hangout/rooms/arcade.js"]


def copy_repo(dest):
    """Tracked + new files (not ignored ones), as a git repo, so preflight's --worktree can list them."""
    names = subprocess.run(["git", "-C", REPO, "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                           capture_output=True, check=True, creationflags=NO_WINDOW).stdout.decode().split("\0")
    for name in filter(None, names):
        src = os.path.join(REPO, name)
        if os.path.isfile(src):
            out = os.path.join(dest, name)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            shutil.copy2(src, out)
    # A commit too: preflight.py asks git which commit it's testing.
    for cmd in (["init", "-q"], ["add", "-A"],
                ["-c", "user.name=gamekit test", "-c", "user.email=test@localhost", "commit", "-qm", "test copy"]):
        subprocess.run(["git", "-C", dest, *cmd], check=True, capture_output=True, creationflags=NO_WINDOW)


def run(tree, *args):
    out = subprocess.run([sys.executable, os.path.join(tree, "tools", "gamekit", "gamekit.py"), *args], cwd=tree,
                         capture_output=True, text=True, creationflags=NO_WINDOW)
    return out.returncode, out.stdout + out.stderr


def main():
    templates = sorted(d for d in os.listdir(os.path.join(HERE, "templates")))
    problems = []
    helpers = subprocess.run([sys.executable, os.path.join(HERE, "test_kit_helpers.py")], capture_output=True,
                             text=True, creationflags=NO_WINDOW)
    print(("ok  " if helpers.returncode == 0 else "FAIL") + " kit helpers  " + helpers.stdout.strip().splitlines()[-1])
    if helpers.returncode:
        problems.append("test_kit_helpers.py:\n" + helpers.stdout[-3000:] + helpers.stderr[-3000:])
    with tempfile.TemporaryDirectory(prefix="gamekit-test-") as tree:
        copy_repo(tree)
        before = {f: open(os.path.join(tree, f), encoding="utf-8").read() for f in SHARED}
        for tpl in templates:
            gid = "kittest" + tpl[:6]
            steps = [("new", ["new", gid, f"ACE Kit Test {tpl.title()}", "--template", tpl]),
                     ("check", ["check", gid]),
                     ("sim", ["sim", gid, "--games", "100", "--strict"]),
                     ("remove", ["remove", gid, "--yes"])]
            for label, args in steps:
                code, text = run(tree, *args)
                bad = (code != 0 or (label == "sim" and ("NOT FINISHED" in text or "BOT REFUSED" in text))
                       or (label == "check" and "  check    " in text))          # a lint warning on a fresh game
                print(f"{'ok  ' if not bad else 'FAIL'} {tpl:8} {label:7} {text.strip().splitlines()[-1] if text.strip() else ''}")
                if bad:
                    problems.append(f"{tpl} {label}:\n{text[-3000:]}")
                    break
        for f in SHARED:
            if open(os.path.join(tree, f), encoding="utf-8").read() != before[f]:
                problems.append(f"remove didn't put {f} back exactly as it was")
        for tpl in templates:
            left = os.path.join(tree, "server", "playtest", "kittest" + tpl[:6] + "_rules.py")
            if os.path.exists(left):
                problems.append(f"remove left {os.path.relpath(left, tree)} behind")
    for p in problems:
        print("\n" + p)
    print("\nGame Kit test: " + ("all fine." if not problems else f"{len(problems)} problem(s)."))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
