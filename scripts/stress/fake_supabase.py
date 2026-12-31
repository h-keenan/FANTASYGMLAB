"""A tiny local stand-in for the Supabase REST API (PostgREST), for the stress harness. Localhost only.

One process, in memory. The rules (filters, unique keys, the one-active-holder-per-seat index, conditional updates, 409 answers) are the ones of
``InMemoryLeagueBackend`` / ``InMemoryLobbyBackend`` in the product code, so the store code under test and the fake agree. Per call it can add a
delay, fail a share of calls, apply a write but lose the answer, or be "down" (503 or a dropped connection).

  python -m scripts.stress.fake_supabase --port 18800 [--delay-ms 40]
Control (JSON): POST /__ctl {"delay_ms":..,"jitter_ms":..,"fail_pct":..,"lose_answer_pct":..,"down":"off|503|drop"}
Stats: GET /__stats, POST /__reset_stats, GET /__dump/<table>
"""

from __future__ import annotations

import argparse
import json
import random
import threading
import time
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, unquote, urlparse

from modules.sim.lobby import InMemoryLobbyBackend, LOBBIES, MEMBERS as LOBBY_MEMBERS
from modules.sim.league_store import InMemoryLeagueBackend
from modules.sim.store import CONFLICT

LOBBY_TABLES = {LOBBIES, LOBBY_MEMBERS, "sim_lobby_removed"}
MEMO_TABLES = {"sim_league_snapshots"}
RESERVED = {"select", "order", "limit", "offset", "on_conflict"}
# primary keys of the per-user game tables (the twin of InMemoryBackend._PKS)
EXTRA_KEYS = {"sim_events": ("game_id", "seq"), "sim_week_checkpoints": ("game_id", "week"), "sim_games": ("id",),
              "sim_free_season_claims": ("user_id",), "sim_worlds": ("id",), "sim_results": ("id",), "sim_snapshots": ("game_id",)}


class FastLeagueBackend(InMemoryLeagueBackend):
    """The product's rules; only ``select`` differs: no deep copy (the answer is serialised under the lock at once)."""

    def __init__(self) -> None:
        super().__init__(trades=True)
        self.KEYS = {**InMemoryLeagueBackend.KEYS, **EXTRA_KEYS}

    def select(self, table, *, filters=None, order="", limit=0):
        err = self._gate(table) or self._unknown_column(table, filters)
        if err:
            return [], err
        rows = [self._shown(table, r) for r in self._hits(table, filters)]
        for part in reversed([o for o in order.split(",") if o]):
            name, _, direction = part.partition(".")
            rows.sort(key=lambda r, name=name: (r.get(name) is None, r.get(name)), reverse=direction == "desc")
        return (rows[:limit] if limit else rows), ""

    def upsert(self, table, row, on_conflict):
        cols = on_conflict.split(",")
        for r in self.tables.setdefault(table, []):
            if all(r.get(c) == row.get(c) for c in cols):
                r.update(row)
                return True, ""
        self.tables[table].append(dict(row))
        return True, ""


class State:
    def __init__(self) -> None:
        self.league = FastLeagueBackend()
        self.lobby = InMemoryLobbyBackend()
        self.lock = threading.RLock()  # one writer at a time, like a row-level commit: a call is atomic
        self.ctl = {"delay_ms": 0.0, "jitter_ms": 0.0, "fail_pct": 0.0, "lose_answer_pct": 0.0, "down": "off"}
        self.calls: Counter = Counter()
        self.codes: Counter = Counter()
        self.inflight = 0
        self.max_inflight = 0
        self.memo: dict = {}
        self.bytes: Counter = Counter()  # response bytes per table
        self.busy_s = 0.0  # seconds the lock was held (the fake's own CPU use, so the report can say the fake was not the limit)

    def reset(self) -> None:
        self.calls.clear(); self.codes.clear(); self.bytes.clear(); self.max_inflight = 0; self.busy_s = 0.0


S = State()


def clone_league(src: str, n: int, prefix: str, due_at: str, full_logs: int = 20, status: str | None = None) -> list[dict]:
    """Test seeding (not a REST call): copy a played template league ``n`` times with new ids and new people, so a minute with 1000 leagues due
    can be set up in seconds. Rows share their (never mutated) inner JSON with the template, so memory stays small. The first ``full_logs`` copies
    keep the whole event log (for the replay check); the others keep the log from the template's last checkpoint on."""
    import copy as _copy
    import uuid as _uuid
    T = S.league.tables
    with S.lock:
        row = next(r for r in T["sim_leagues"] if r["id"] == src)
        members = [r for r in T.get("sim_league_members", []) if r["league_id"] == src]
        cp = max((r for r in T.get("sim_league_checkpoints", []) if r["league_id"] == src), key=lambda r: r["week"], default=None)
        events = sorted((r for r in T.get("sim_league_events", []) if r["league_id"] == src), key=lambda r: r["seq"])
        snaps = [r for r in T.get("sim_league_snapshots", []) if r["league_id"] == src]
        small = {t: [r for r in T.get(t, []) if r.get("league_id") == src] for t in ("sim_league_trades", "sim_league_changes", "sim_league_ticks")}
        tail = [e for e in events if cp is None or e["seq"] >= cp["event_seq"]]
        out = []
        for i in range(n):
            nid = str(_uuid.uuid4())
            umap = {str(m["user_id"]): f"u-{prefix}{i:04d}u{k}" for k, m in enumerate(members)}

            def sub(obj):
                text = json.dumps(obj, default=str).replace(src, nid)
                for old, new in umap.items():
                    text = text.replace(old, new)
                return json.loads(text)

            lg = dict(row)
            lg.update(id=nid, slot_key=None, next_due_at=due_at, locked_until="1970-01-01T00:00:00Z")
            if status:
                lg["status"] = status
            lg["host_user_id"] = umap.get(str(row.get("host_user_id")), lg.get("host_user_id"))
            T["sim_leagues"].append(lg)
            for m in members:
                T.setdefault("sim_league_members", []).append({**m, "league_id": nid, "user_id": umap[str(m["user_id"])]})
            for r in snaps:
                T["sim_league_snapshots"].append({**r, "league_id": nid})
            if cp is not None:
                T.setdefault("sim_league_checkpoints", []).append({**cp, "league_id": nid})
            for e in (events if i < full_logs else tail):
                T.setdefault("sim_league_events", []).append({**e, "league_id": nid})
            for t, rows in small.items():
                for r in rows:
                    nr = sub(r)
                    if t == "sim_league_trades":
                        nr["id"] = str(_uuid.uuid4())
                    T.setdefault(t, []).append(nr)
            out.append({"lid": nid, "users": [u[2:] for u in umap.values()]})
        return out


def _filters(pairs) -> dict[str, str]:
    out = {}
    for k, v in pairs:
        if k in RESERVED:
            continue
        out[k] = v[3:] if v.startswith("eq.") else v
    return out


def _handle(method: str, parsed, body):
    table = parsed.path.rsplit("/", 1)[-1]
    pairs = parse_qsl(parsed.query, keep_blank_values=True)
    q = dict(pairs)
    eng = S.lobby if table in LOBBY_TABLES else S.league
    flt = _filters(pairs)
    S.calls[(method, table)] += 1
    t0 = time.perf_counter()
    with S.lock:
        try:
            if method == "GET":
                memo = S.memo.get((table, parsed.query)) if table in MEMO_TABLES else None
                if memo is not None:  # an insert-only table: the stored answer is shipped as it is (a database does not rebuild a jsonb value each time)
                    S.bytes[table] += len(memo)
                    return 200, memo
                rows, err = eng.select(table, filters=flt, order=q.get("order", ""), limit=int(q.get("limit") or 0))
                if err:
                    return 404, {"message": err}
                cols = q.get("select", "*")
                if cols != "*":
                    keep = {c.strip() for c in cols.split(",")}
                    rows = [{k: v for k, v in r.items() if k in keep} for r in rows]
                out = json.dumps(rows)
                if table in MEMO_TABLES and rows:
                    S.memo[(table, parsed.query)] = out
                S.bytes[table] += len(out)
                return 200, out
            if method == "POST":
                rows = body if isinstance(body, list) else [body]
                if q.get("on_conflict"):
                    for r in rows:
                        eng.upsert(table, r, q["on_conflict"]) if hasattr(eng, "upsert") else None
                    return 201, ""
                ok, err = eng.insert_many(table, rows) if hasattr(eng, "insert_many") else eng.insert(table, rows[0])
                if ok:
                    return 201, ""
                return (409, {"code": "23505", "message": "duplicate key"}) if err == CONFLICT else (400 if err == "lobby_started" else 404, {"message": err})
            if method == "PATCH":
                rows, err = eng.update(table, filters=flt, values=body)
                if err == CONFLICT:
                    return 409, {"code": "23505", "message": "duplicate key"}
                if err:
                    return 404, {"message": err}
                return 200, json.dumps(rows)
            if method == "DELETE":
                ok, err = eng.delete(table, filters=flt)
                return (204, "") if ok else (404, {"message": err})
        finally:
            S.busy_s += time.perf_counter() - t0
    return 405, {"message": "?"}


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):  # quiet
        pass

    def _send(self, code: int, payload) -> None:
        data = payload if isinstance(payload, str) else json.dumps(payload)
        raw = data.encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        if raw and code != 204:
            self.wfile.write(raw)
        S.codes[code] += 1

    def _go(self, method: str) -> None:
        parsed = urlparse(self.path)
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b""
        if parsed.path.startswith("/__"):
            return self._ctl(method, parsed, raw)
        try:
            body = json.loads(raw) if raw else None
        except ValueError:
            return self._send(400, {"message": "bad json"})
        c = S.ctl
        S.inflight += 1
        S.max_inflight = max(S.max_inflight, S.inflight)
        try:
            if c["down"] == "drop":
                S.codes["dropped"] += 1
                self.close_connection = True
                self.connection.close()
                return
            if c["down"] == "503":
                return self._send(503, {"message": "down"})
            wait = max(0.0, c["delay_ms"] + random.uniform(-c["jitter_ms"], c["jitter_ms"])) / 1000.0
            time.sleep(wait / 2)
            if random.random() * 100 < c["fail_pct"]:
                return self._send(503, {"message": "injected failure"})
            code, payload = _handle(method, parsed, body)
            time.sleep(wait / 2)
            if method != "GET" and random.random() * 100 < c["lose_answer_pct"]:  # the write happened, the answer is lost
                S.codes["lost_answer"] += 1
                self.close_connection = True
                self.connection.close()
                return
            self._send(code, payload)
        finally:
            S.inflight -= 1

    def _ctl(self, method, parsed, raw) -> None:
        p = parsed.path
        if p == "/__ctl" and method == "POST":
            S.ctl.update(json.loads(raw or b"{}"))
            S.lobby.seats_enforced = bool(S.ctl.get("seats", True))  # the database's seat rule (docs/supabase_sim_lobby_seats.sql) on or not run yet
            return self._send(200, S.ctl)
        if p == "/__stats":
            with S.lock:
                return self._send(200, {"calls": {f"{m} {t}": n for (m, t), n in sorted(S.calls.items())}, "total": sum(S.calls.values()),
                                        "codes": {str(k): v for k, v in S.codes.items()}, "bytes_out_mb": {k: round(v / 1e6, 1) for k, v in S.bytes.most_common(4)}, "max_inflight": S.max_inflight, "busy_s": round(S.busy_s, 2),
                                        "ctl": S.ctl})
        if p == "/__clone" and method == "POST":
            return self._send(200, clone_league(**json.loads(raw)))
        if p == "/__reset_stats":
            S.reset()
            return self._send(200, {"ok": True})
        if p.startswith("/__dump/"):
            t = unquote(p.rsplit("/", 1)[-1])
            with S.lock:
                eng = S.lobby if t in LOBBY_TABLES else S.league
                return self._send(200, json.dumps(eng.tables.get(t, []), default=str))
        self._send(404, {"message": "no"})

    do_GET = lambda self: self._go("GET")  # noqa: E731
    do_POST = lambda self: self._go("POST")  # noqa: E731
    do_PATCH = lambda self: self._go("PATCH")  # noqa: E731
    do_DELETE = lambda self: self._go("DELETE")  # noqa: E731


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 512


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=18800)
    ap.add_argument("--delay-ms", type=float, default=0.0)
    ap.add_argument("--jitter-ms", type=float, default=0.0)
    a = ap.parse_args()
    S.ctl.update(delay_ms=a.delay_ms, jitter_ms=a.jitter_ms)
    Server(("127.0.0.1", a.port), H).serve_forever()


if __name__ == "__main__":
    main()
