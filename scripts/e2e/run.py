"""Run the league end-to-end scenarios.

    PYTHONPATH=. FANTASYDESK_RANDOM_LEAGUES=1 python -m scripts.e2e.run friends --seeds 1 2 3
    PYTHONPATH=. FANTASYDESK_RANDOM_LEAGUES=1 python -m scripts.e2e.run friends --seeds 4 --teams 12 --draft live -v

The scenario code lives in tests/test_sim_end_to_end_kit.py, _friends.py, _real.py and _solo.py (the isolation guard lets only tests/test_sim_*.py
files read the Sim code; this runner only calls them). Exit code 1 when any finding was recorded. Nothing here calls the network or the real player database.
"""

from __future__ import annotations

import argparse
import collections
import json
import sys
import time


_CLIENT_TEXT: dict[str, str] = {}


def client_has(reason: str, folder: str) -> bool:
    """Does any client source file mention this reason code (its table of words for it)?"""

    import pathlib

    if folder not in _CLIENT_TEXT:
        root = pathlib.Path(__file__).resolve().parents[2] / folder
        chunks = []
        for f in root.rglob("*"):
            if f.suffix in (".ts", ".tsx") and ".test." not in f.name and "node_modules" not in f.parts:
                try:
                    chunks.append(f.read_text(errors="ignore"))
                except OSError:
                    pass
        _CLIENT_TEXT[folder] = "\n".join(chunks)
    return reason in _CLIENT_TEXT[folder]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("scenario", choices=["friends", "real", "solo"])
    ap.add_argument("--seeds", type=int, nargs="+", default=[1])
    ap.add_argument("--teams", type=int)
    ap.add_argument("--humans", type=int)
    ap.add_argument("--draft", choices=["auto", "live"])
    ap.add_argument("--refusals", action="store_true", help="also print every refusal reason that was answered")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args(argv)
    bad = 0
    refusals: collections.Counter = collections.Counter()
    nomsg: collections.Counter = collections.Counter()
    for seed in args.seeds:
        t0 = time.time()
        if args.scenario == "friends":
            from tests import test_sim_end_to_end_friends as mod

            out, rec = mod.play(seed, teams=args.teams, humans=args.humans, draft=args.draft, verbose=args.verbose)
        elif args.scenario == "real":
            from tests import test_sim_end_to_end_real as mod

            out, rec = mod.play(seed, teams=args.teams, verbose=args.verbose)
        else:
            from tests import test_sim_end_to_end_solo as mod

            out, rec = mod.play(seed, verbose=args.verbose)
        refusals.update(rec.refusals)
        nomsg.update(rec.no_message)
        for tag, body, msg in rec.unprocessable[:3]:
            print('  422', tag, json.dumps(body)[:200], msg)
        findings = out.pop("findings")
        print(json.dumps({**out, "seconds": round(time.time() - t0, 1), "findings": len(findings)}))
        for f in findings:
            print("  FINDING", f)
        bad += len(findings)
    if nomsg:
        print("refusals with no message of their own, and whether the website and the app carry words for the reason:")
        for reason in sorted({why for (_, why) in nomsg if isinstance(why, str)}):
            print(f"  {reason:28s} web {'yes' if client_has(reason, 'web-next/src') else 'NO '}  app {'yes' if client_has(reason, 'mobile/src') else 'NO '}")
    if args.refusals:
        print("refusals answered (route, reason, times):")
        for (route, why), n in sorted(refusals.items(), key=lambda kv: (kv[0][0], str(kv[0][1]))):
            print(f"  {n:4d} {route} -> {why}" + ("   [no message]" if (route, why) in nomsg else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
