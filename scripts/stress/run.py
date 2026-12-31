"""python -m scripts.stress.run s1|s2|s3|s4|s7 --size N [--window S] [--procs 4] [--delay-ms 40] [--out FILE]"""

import argparse
import asyncio


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("scenario")
    ap.add_argument("--size", type=int, default=5)
    ap.add_argument("--window", type=int, default=330)
    ap.add_argument("--procs", type=int, default=4)
    ap.add_argument("--delay-ms", type=float, default=40)
    ap.add_argument("--passes", type=int, default=8)
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    if a.scenario == "s1":
        from . import s1_drafts
        coro = s1_drafts.run(a.size, window=a.window, procs=a.procs, delay_ms=a.delay_ms)
    elif a.scenario == "s2":
        from . import s2_settle
        coro = s2_settle.run(a.size, passes=a.passes, procs=a.procs, delay_ms=a.delay_ms)
    elif a.scenario == "s3":
        from . import s3_evening
        coro = s3_evening.run(a.size, duration=a.window, procs=a.procs, delay_ms=a.delay_ms)
    elif a.scenario == "s4":
        from . import s4_races
        coro = s4_races.run(a.size, procs=a.procs, delay_ms=a.delay_ms)
    elif a.scenario == "s1b":
        from . import s1b_finish
        coro = s1b_finish.run(a.size, procs=2, delay_ms=a.delay_ms)
    elif a.scenario == "s5":
        from . import s5_gauntlet
        coro = s5_gauntlet.run(a.size, procs=2, delay_ms=a.delay_ms)
    elif a.scenario == "s7":
        from . import s7_storage
        coro = s7_storage.run(a.size, procs=a.procs, delay_ms=a.delay_ms)
    else:
        raise SystemExit("unknown scenario")
    text = asyncio.run(coro)
    if a.out:
        open(a.out, "w").write(text)
    print(text)


if __name__ == "__main__":
    main()
