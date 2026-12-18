"""Fail when a PR changes shared UI/lib code on only one platform.

Compares web-next/src and mobile/src for the shared areas below. Routing and
screen shells (web `app/`, mobile `screens/` and `navigation/`), tests, docs and
config are platform-only by nature and ignored. Opt out with the `platform-only`
PR label or a `Platform-only: <reason>` line in the PR body. Pass --warn to
report without failing (local use).
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys

SHARED_AREAS = ("components/", "lib/", "context/")
TEST_RE = re.compile(r"(\.test\.|\.spec\.|/__tests__/|\.stories\.|\.md$)")
OPT_OUT_RE = re.compile(r"^\s*platform-only:\s*\S", re.IGNORECASE | re.MULTILINE)


def side(path: str) -> str | None:
    """Return 'web' or 'mobile' when path is a countable shared-area file."""
    for prefix, name in (("web-next/src/", "web"), ("mobile/src/", "mobile")):
        if path.startswith(prefix):
            rest = path[len(prefix):]
            if rest.startswith(SHARED_AREAS) and not TEST_RE.search(path):
                return name
    return None


def decide(paths, labels=(), body: str = "") -> tuple[str, list[str]]:
    """Return (status, missing_side_files): status is ok, skipped or warn."""
    if "platform-only" in {l.lower() for l in labels} or OPT_OUT_RE.search(body or ""):
        return "skipped", []
    web = [p for p in paths if side(p) == "web"]
    mobile = [p for p in paths if side(p) == "mobile"]
    if web and not mobile:
        return "warn", web
    if mobile and not web:
        return "warn", mobile
    return "ok", []


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--head", default="HEAD")
    ap.add_argument("--warn", action="store_true", help="report only; never exit non-zero")
    args = ap.parse_args()
    out = subprocess.run(
        ["git", "diff", "--name-only", f"{args.base}...{args.head}"],
        check=True, capture_output=True, text=True,
    ).stdout.split()
    labels = [l for l in os.environ.get("PR_LABELS", "").split(",") if l]
    status, files = decide(out, labels, os.environ.get("PR_BODY", ""))
    lines = []
    if status == "warn":
        which = "web-next/src" if side(files[0]) == "web" else "mobile/src"
        other = "mobile/src" if which == "web-next/src" else "web-next/src"
        print(f"::error::Platform parity: {which} changed with no matching {other} change")
        lines = [
            "### FAILED: platform parity",
            f"These {which} UI/lib files changed, but nothing under {other} did, "
            "so they have no twin on the other platform:",
            *[f"- `{f}`" for f in files[:20]],
            "",
            f"Web and app ship together. Either make the matching change under {other}, "
            "or opt out in one of two ways:",
            "1. Add the `platform-only` label to the PR.",
            "2. Add a line `Platform-only: <reason>` to the PR body.",
            "Re-running happens automatically when the label or body is edited.",
        ]
    elif status == "skipped":
        lines = ["Platform parity check skipped: marked platform-only."]
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    text = "\n".join(lines) or "Platform parity OK."
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write(text + "\n")
    print(text)
    if status == "warn" and not args.warn:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
