"""python -m scripts.stress.run s1 --size 5 [--window 330] [--procs 4] [--delay-ms 40] [--out FILE]"""

import argparse
import asyncio
import sys

from . import s1_drafts


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("scenario")
    ap.add_argument("--size", type=int, default=5)
    ap.add_argument("--window", type=int, default=330)
    ap.add_argument("--procs", type=int, default=4)
    ap.add_argument("--delay-ms", type=float, default=40)
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    mods = {"s1": lambda: s1_drafts.run(a.size, window=a.window, procs=a.procs, delay_ms=a.delay_ms)}
    text = asyncio.run(mods[a.scenario]())
    if a.out:
        open(a.out, "w").write(text)
    print(text)


if __name__ == "__main__":
    main()
