"""Earned card styles for a person's Sim team card (ranked leagues). Looks only: a style never changes play, a rank, a result or a price.

* ONE table of styles (``STYLES``): the starter (everyone), one per rank tier, Gold foil (Pro), Daily Season champion and Gauntlet champion.
* The server alone decides what is unlocked, from stored results and the person's plan: ``facts`` -> ``unlocked_ids``. The client only ever
  sends the id it wants; a locked one is refused with a plain reason. Rank styles go by the BEST total ever reached (``fold_user``'s
  ``peak``), so the season reset never takes one away. A Daily Season champion style needs a counted Daily Season result with finish
  ``champion`` (the rows ``daily_play`` writes only for counted seasons). The Gauntlet style needs a stored Gauntlet result with finish
  ``champion``; it cannot be bought and is never granted by any other path.
* Gold foil follows the plan the person has right now. While Pro lapses the card falls back to the best style they EARNED; the saved
  choice is kept, so Gold foil returns with Pro. Other people's cards use the plan as the server last verified it (``sim_card_styles.pro``).
* AI GMs have no style: nothing here ever runs for a seat, only for a person with an account.
* With ``SIM_CARD_STYLES_ENABLED`` off nothing here runs and no answer changes. A missing table hides the feature.

See docs/supabase_sim_card_styles.sql and docs/fantasy-sim-api.md.
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Callable, Mapping, Sequence

from modules.sim import league_ranks as ranks
from modules.sim.league_store import CARD_STYLES as TABLE, GAUNTLET_RESULTS, LeagueStore, iso
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "SIM_CARD_STYLES_ENABLED"
LOOKS_ONLY = "Looks only"
PRIZE_LINE = "Champion wins a rare badge and a card style that cannot be bought."
UNAVAILABLE = "Card styles are not available yet."
FAILED = "Could not load card styles. Try again."

# id, name, how (shown once it is yours), need (shown while it is locked), tier (metal index for a rank style), order of "best earned" (low = best)
STYLES: tuple[dict[str, Any], ...] = (
    {"id": "starter", "name": "Plain", "how": "Everyone", "need": "", "kind": "starter", "best": 7},
    {"id": "bronze", "name": "Bronze", "how": "Bronze rank", "need": "Reach Bronze rank", "kind": "rank", "tier": 0, "best": 6},
    {"id": "steel", "name": "Steel", "how": "Silver rank", "need": "Reach Silver rank", "kind": "rank", "tier": 1, "best": 5},
    {"id": "gold_edge", "name": "Gold edge", "how": "Gold rank", "need": "Reach Gold rank", "kind": "rank", "tier": 2, "best": 3},
    {"id": "platinum", "name": "Platinum", "how": "Platinum rank", "need": "Reach Platinum rank", "kind": "rank", "tier": 3, "best": 2},
    {"id": "diamond", "name": "Diamond", "how": "Diamond rank", "need": "Reach Diamond rank", "kind": "rank", "tier": 4, "best": 1},
    {"id": "gold_foil", "name": "Gold foil", "how": "Pro", "need": "Pro only", "kind": "pro", "best": None},
    {"id": "daily_champion", "name": "Daily champion", "how": "Daily Season title", "need": "Win a Daily Season", "kind": "daily", "best": 4},
    {"id": "gauntlet_champion", "name": "Gauntlet champion", "how": "Gauntlet title", "need": "Win The Gauntlet", "kind": "gauntlet", "best": 0},
)
BY_ID = {s["id"]: s for s in STYLES}
STARTER = "starter"
PRO_NEED_UNKNOWN = "Could not check your plan. Try again."


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}


def missing(exc: Exception) -> bool:
    """True when the table was never created (hide the feature); False for a failed read (say so, Try again)."""

    text = str(exc)
    return "not set up" in text and "(5" not in text


# ------------------------------------------------------------------ what is unlocked


def facts(peak_points: int | None, daily_titles: int, gauntlet_titles: int, pro: bool | None) -> dict[str, Any]:
    """Everything an unlock depends on. ``peak_points`` is None for a person with no rank result at all; ``pro`` None means "could not read"."""

    return {"peak": peak_points, "daily": int(daily_titles), "gauntlet": int(gauntlet_titles), "pro": pro}


def unlocked_ids(f: Mapping[str, Any]) -> set[str]:
    out = {STARTER}
    if f["peak"] is not None:
        top = ranks.METALS.index(ranks.rank_of(int(f["peak"]))["metal"])
        out |= {s["id"] for s in STYLES if s["kind"] == "rank" and s["tier"] <= top}
    if f["daily"] > 0:
        out.add("daily_champion")
    if f["gauntlet"] > 0:
        out.add("gauntlet_champion")
    if f["pro"] is True:
        out.add("gold_foil")
    return out


def best_earned(unlocked: set[str]) -> str:
    """The best style that was EARNED (Gold foil is never the fallback: it only lasts as long as Pro does)."""

    earned = [s for s in STYLES if s["id"] in unlocked and s["best"] is not None]
    return min(earned, key=lambda s: s["best"])["id"]


def effective(saved: str | None, unlocked: set[str]) -> str:
    """The style the card wears: the saved choice while it is still unlocked, otherwise the best earned one."""

    return saved if saved in unlocked and saved in BY_ID else best_earned(unlocked)


def card_of(style_id: str) -> dict[str, str]:
    return {"id": style_id, "name": BY_ID[style_id]["name"]}


def _facts_for(board: Any, uid: str, gauntlet_titles: int, pro: bool | None) -> dict[str, Any]:
    fold = board.fold.get(uid)
    return facts(int(fold["peak"]) if fold else None, board.daily_titles(uid), gauntlet_titles, pro)


# ------------------------------------------------------------------ storage


def _select(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    rows, err = store.b.select(table, **kw)
    if err:
        raise SimStoreError(err)
    return rows


def saved_rows(store: LeagueStore, user_ids: Sequence[str]) -> dict[str, dict[str, Any]]:
    """The saved choices of these people, in batches of 40 (one read per batch, never one per person)."""

    out: dict[str, dict[str, Any]] = {}
    ids = list(user_ids)
    for i in range(0, len(ids), 40):
        for row in _select(store, TABLE, filters={"user_id": f"in.({','.join(ids[i:i + 40])})"}, limit=1000):
            out[str(row["user_id"])] = row
    return out


def gauntlet_champions(store: LeagueStore, user_ids: Sequence[str]) -> dict[str, list[dict[str, Any]]]:
    """Stored Gauntlet results with finish ``champion``, by person. A Gauntlet that was never set up simply has none."""

    out: dict[str, list[dict[str, Any]]] = {}
    ids = list(user_ids)
    try:
        for i in range(0, len(ids), 40):
            rows = _select(store, GAUNTLET_RESULTS, filters={"user_id": f"in.({','.join(ids[i:i + 40])})", "finish": "champion"}, limit=1000)
            for row in rows:
                out.setdefault(str(row["user_id"]), []).append(row)
    except SimStoreError as exc:
        if not missing(exc):
            raise
    return out


def _save(store: LeagueStore, uid: str, style_id: str, pro: bool, now: datetime, have: Mapping[str, Any] | None) -> None:
    values = {"style_id": style_id, "pro": bool(pro), "updated_at": iso(now)}
    if have is not None:
        _, err = store.b.update(TABLE, filters={"user_id": uid}, values=values)
        if err:
            raise SimStoreError(err)
        return
    ok, err = store.b.insert(TABLE, {"user_id": uid, **values})
    if ok:
        return
    if err != CONFLICT:
        raise SimStoreError(err)
    _, err = store.b.update(TABLE, filters={"user_id": uid}, values=values)  # a second device wrote first: the latest answer wins
    if err:
        raise SimStoreError(err)


def plan(is_pro: Callable[[dict[str, Any]], bool] | None, user: dict[str, Any]) -> bool | None:
    """True or False, or None when the plan could not be read (never read as Free)."""

    if is_pro is None:
        return None
    try:
        return bool(is_pro(user))
    except Exception:  # noqa: BLE001 - a plan that cannot be read is "unknown", not "Free"
        return None


# ------------------------------------------------------------------ the person's own picker


def _styles_view(unlocked: set[str], shown: str, pro: bool | None) -> list[dict[str, Any]]:
    out = []
    for s in STYLES:
        state = "chosen" if s["id"] == shown else "unlocked" if s["id"] in unlocked else "locked"
        need = s["need"] if state == "locked" else ""
        if s["kind"] == "pro" and pro is None and state == "locked":
            need = PRO_NEED_UNKNOWN
        out.append({"id": s["id"], "name": s["name"], "how": s["how"], "need": need, "state": state, "pro_only": s["kind"] == "pro"})
    return out


def owner_view(store: LeagueStore, board: Any, uid: str, pro: bool | None, now: datetime) -> dict[str, Any]:
    """The person's own picker. Their saved choice is kept as it is; the style shown is the choice while it is unlocked, else the best earned."""

    have = saved_rows(store, [uid]).get(uid)
    titles = len(gauntlet_champions(store, [uid]).get(uid, []))
    unlocked = unlocked_ids(_facts_for(board, uid, titles, pro))
    shown = effective(have["style_id"] if have else None, unlocked)
    if have is not None and pro is not None and bool(have.get("pro")) != pro:
        _save(store, uid, str(have["style_id"]), pro, now, have)  # keep what other people see in step with the plan
    return say(styles=_styles_view(unlocked, shown, pro), chosen=shown, saved=have["style_id"] if have else None, looks_only=True,
               label=LOOKS_ONLY, plan_checked=pro is not None)


def choose(store: LeagueStore, board: Any, uid: str, style_id: Any, pro: bool | None, now: datetime) -> dict[str, Any]:
    """Save a choice. Idempotent (the same choice again is the same answer). A locked or unknown style is refused with a plain reason."""

    if not isinstance(style_id, str) or style_id not in BY_ID:
        return say("unknown_style", message="That card style does not exist.")
    have = saved_rows(store, [uid]).get(uid)
    titles = len(gauntlet_champions(store, [uid]).get(uid, []))
    unlocked = unlocked_ids(_facts_for(board, uid, titles, pro))
    if style_id not in unlocked:
        if BY_ID[style_id]["kind"] == "pro" and pro is None:
            return say("plan_unverified", message=PRO_NEED_UNKNOWN)
        return say("style_locked", message=f"{BY_ID[style_id]['name']} is locked. {BY_ID[style_id]['need']}.", style_id=style_id)
    if have is None or have["style_id"] != style_id or (pro is not None and bool(have.get("pro")) != pro):
        _save(store, uid, style_id, pro if pro is not None else bool(have and have.get("pro")), now, have)
    return say(**{k: v for k, v in owner_view(store, board, uid, pro, now).items() if k not in ("ok", "reason")})


# ------------------------------------------------------------------ what other people see


def cards_for(store: LeagueStore, board: Any, user_ids: Sequence[str]) -> dict[str, dict[str, str]]:
    """The style each person's card wears, for a whole page at once (two batched reads, never one per row)."""

    ids = list(dict.fromkeys(user_ids))
    if not ids:
        return {}
    saved = saved_rows(store, ids)
    champs = gauntlet_champions(store, ids)
    out = {}
    for uid in ids:
        row = saved.get(uid)
        unlocked = unlocked_ids(_facts_for(board, uid, len(champs.get(uid, [])), bool(row and row.get("pro"))))
        out[uid] = card_of(effective(row["style_id"] if row else None, unlocked))
    return out


def gauntlet_badges(rows: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """One badge per Gauntlet won, from the stored result (so each exists exactly once and a retry cannot add one)."""

    return [{"kind": "gauntlet_champion", "label": "Gauntlet champion", "date": str(r.get("created_at") or "")[:10],
             "league": f"The Gauntlet, season {int(r['season'])}"} for r in rows]
