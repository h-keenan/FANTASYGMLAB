"""Run report: plain markdown, small."""

from __future__ import annotations

from collections import defaultdict

from .core import GEN, Infra, Meter, pct


def server_rows(app_stats: list[dict]) -> list[tuple]:
    agg: dict[str, list] = defaultdict(list)
    for s in app_stats:
        for k, recs in s["routes"].items():
            agg[k].extend(recs)
    out = []
    for k, recs in sorted(agg.items(), key=lambda kv: -len(kv[1])):
        secs = [r[0] for r in recs]
        out.append((k, len(recs), round(sum(r[2] for r in recs) / len(recs), 1), round(pct(secs, .5) * 1000), round(pct(secs, .95) * 1000)))
    return out


def render(title: str, meter: Meter, infra: Infra, *, seconds: float, people: int, invariants: list[str], extra: list[str] | None = None, top: int = 14) -> str:
    n, p50, p95, p99 = meter.overall()
    apps = infra.app_stats()
    fk = infra.fake_stats()
    L = [f"### {title}", ""]
    perp = n / max(1, people) / max(seconds / 60, 1e-9)
    L.append(f"- {n} requests in {seconds:.0f} s ({n / max(seconds, 1):.0f}/s), {people} people, {perp:.1f} requests per person per minute; all routes p50/p95/p99 = {p50}/{p95}/{p99} ms")
    kinds = ", ".join(f"{k} {v}" for k, v in meter.kinds.most_common())
    L.append(f"- answers by kind: {kinds}; `sim_busy` (503): {meter.kinds.get('busy', 0)}")
    import time as _t
    lg = sorted(GEN["lag"])
    if lg:
        L.append(f"- load generator loop lateness p50/p95/max: {lg[len(lg) // 2]:.0f}/{lg[int(len(lg) * .95)]:.0f}/{lg[-1]:.0f} ms, cpu {_t.process_time():.0f} s in this process, {GEN.get('child_cpu', 0):.0f} s in the shard processes (whole run)")
    from .core import PARTS
    if PARTS["server"]:
        L.append("- where a request's time went (client side, p50/p95 ms): " + ", ".join(f"{k} {pct(v, .5) * 1000:.0f}/{pct(v, .95) * 1000:.0f}" for k, v in PARTS.items()))
    srv = server_rows(apps)
    tot_req = sum(r[1] for r in srv)
    tot_calls = sum(r[1] * r[2] for r in srv)
    L.append(f"- store calls: {fk['total']} total ({fk['total'] / max(seconds, 1):.0f}/s; the fake was busy {fk['busy_s']} s, max {fk['max_inflight']} in flight); "
             f"per API request {tot_calls / max(tot_req, 1):.1f} (counted in the API processes)")
    top_calls = sorted(fk["calls"].items(), key=lambda kv: -kv[1])[:8]
    L.append("- store calls by kind: " + ", ".join(f"{k} {v}" for k, v in top_calls))
    L.append(f"- fake store process: cpu {fk.get('cpu_s', '?')} s of {seconds:.0f} s wall (if near the wall time the harness store, not the product, is the limit); bytes sent by table (MB): {fk.get('bytes_out_mb')}")
    L.append("- as the app saw it, per process: store call p50/p95/p99 ms " + " | ".join(str(s.get("store_ms")) for s in apps) + "; event loop lateness p50/p95/p99/max ms " + " | ".join(str(s.get("loop_lag_ms")) for s in apps))
    L.append("- thread limiter per process (max threads in use of 40, max waiting, mean waiting): " + " | ".join(str(s.get("thread_limiter")) for s in apps))
    L.append("- processes: " + "; ".join(f"#{s['idx']} pid {s['pid']} rss now {s['rss_now']} MB, peak {s['rss_mb_peak']} MB, cpu {s['cpu_s']} s" for s in apps))
    if infra.passes:
        L.append("- timer passes: " + "; ".join(f"{p.get('wall_s')} s" + f" (cpu {p.get('cpu_s')} s, rss {p.get('rss_mb')} MB)" + (" KILLED at 300 s" if p.get("killed_by_timeout") else "") + (f" (errors {len(p['errors'])})" if p.get("errors") else "") for p in infra.passes[-12:])
                 + f"; {len(infra.passes)} passes, longest {max(p.get('wall_s', 0) for p in infra.passes)} s (fits a 60 s minute: {'yes' if max(p.get('wall_s', 0) for p in infra.passes) < 60 else 'NO'})")
    for e in extra or []:
        L.append(f"- {e}")
    L += ["", "| route (client) | n | p50 ms | p95 ms | p99 ms | not ok |", "|---|---|---|---|---|---|"]
    for r in meter.rows()[:top]:
        L.append("| " + " | ".join(str(x) for x in r) + " |")
    L += ["", "| route (server side) | n | store calls each | p50 ms | p95 ms |", "|---|---|---|---|---|"]
    for r in srv[:top]:
        L.append("| " + " | ".join(str(x) for x in r) + " |")
    L += ["", "Invariants:"] + [f"- {i}" for i in invariants]
    return "\n".join(L) + "\n"
