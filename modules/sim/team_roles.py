"""Team-level role coupling for the GM game (player-model-3 and later).

Every player's projection ("mean") is a per-game number *if he plays his usual role*. A backup's number is
usually inflated by past starts (McKee started three games while the starter was out), so two backups of the
same injured starter would otherwise both carry starter-level means and, summed, double count a team's
volume. This module resolves, for one NFL team and position group in one week, WHO actually plays which
role, and returns a mean multiplier per player. It is pure (stdlib only) and deterministic: no random
draws, a function of the group's depth order and who is available that week.

Rules (see ``docs/fantasy-sim-player-model.md`` section 8):

* Depth order: ``depth_chart_order`` when present, else projection. A star who starts the season injured
  (the highest-market player of his group) keeps his place at the top: live depth charts drop an injured
  starter below his fill-in, but he starts again when he returns.
* The first ``STARTER_SLOTS[pos]`` of the order are the group's depth starters (QB 1, RB 2, WR 3, TE 1).
* Each depth starter who is out/bye that week vacates a slot. Exactly ONE next-in-line healthy non-starter
  inherits each vacated slot, in depth order. Everyone else stays at baseline.
* QB: the one who plays gets ``backup_share x own mean + ABSORB x the starter's mean`` (a single-role
  position, full uplift); every other healthy QB behind the playing QB is a bench QB at ``BACKUP_QB_SHARE``
  of his if-he-starts mean (about nothing).
* RB / WR / TE: committees. The inheritor gets his own mean plus the calibrated first-backup share
  (``ABSORB x FIRST_BACKUP_SHARE``) of the vacated starter's mean; the other backups are unchanged.
* K and team defense are exempt (multiplier 1).

player-model-9 ("lead" scheme, ``scheme="lead"``): who inherits a vacated role changes. The inheritor is the next healthy player in the depth order
BEHIND the vacated starter, whether or not he holds a depth starter slot himself, so when the lead back is out the second back takes the lead role (under
the slot scheme he stayed a plain starter and a third back got a small uplift). One inheritor per vacated starter, nobody else moves, and his role never
projects above the starter's level (``add`` is capped at the starter's level less the inheritor's own scale). The shares are ``LEAD_ABSORB`` and
``LEAD_FIRST_SHARE`` (measured on the real 2021-25 panel: the group keeps ``LEAD_RETENTION`` of its normal points when its top player misses).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Iterable, Mapping, Sequence

STARTER_SLOTS = {"QB": 1, "RB": 2, "WR": 3, "TE": 1}
# Share of an injured starter's PPG absorbed by his backups: the calibrated ``InSeasonParams.absorb`` values
# of player-model-2/3 (a test pins equality), the first backup taking FIRST_BACKUP_SHARE of it (4 : 1 split).
ABSORB = {"QB": 0.6, "RB": 0.33, "WR": 0.23, "TE": 0.10}
FIRST_BACKUP_SHARE = 0.8
# The "lead" scheme (player-model-9). Share of the vacated starter's level the ONE inheritor gets as added points (QB: on top of BACKUP_QB_SHARE x his own).
LEAD_ABSORB = {"QB": 0.75, "RB": 0.40, "WR": 0.30, "TE": 0.35}
LEAD_FIRST_SHARE = 1.0
# player-model-11 ("lead2"): the same scheme with the running back's share raised. Real 2021-25 panel: the back behind a lead back who missed the game scored 12.3 points
# against 6.8 when the lead back played (x1.81; receivers 1.35, tight ends 1.9); the "lead" scheme gave 11.0 against 6.5 (x1.69), so the inheritor's share moves up until the
# ratio matches. Receivers, tight ends and quarterbacks already match, so they keep the "lead" values.
LEAD2_ABSORB = {**LEAD_ABSORB, "RB": 0.48}
LEAD_SCHEMES = ("lead", "lead2")
# ... and the committee share: the next healthy player behind the inheritor gets this share of the INHERITOR's added points (no role, no label: he
# simply sees more of the work), so he never passes the inheritor. QB has none (one quarterback plays).
LEAD_SECOND = {"QB": 0.0, "RB": 0.8, "WR": 0.6, "TE": 0.8}
# A healthy QB behind the QB who is playing: share of his if-he-starts mean. Same prior (and value) as the real
# projection's ``player_projections.BACKUP_QB_PLAY_SHARE``, so the sim and the real app agree on what a QB2 is.
BACKUP_QB_SHARE = 0.2
MAX_MULT = 20.0
# player-model-4 projections (what the UI and the AI see). Copies of the model's ceilings, frozen here on purpose: the
# displayed expected points are bounded like the engine's own means, and a later model must not move a v4 game's AI.
PROJ_CEIL = {"QB": 31.0, "RB": 30.0, "WR": 30.0, "TE": 23.0, "K": 15.5}
CEIL_SHARPNESS = 6.0
LEVEL_PRIOR_GAMES = 6.0   # credibility: the projection counts as this many games of evidence
LEVEL_WIN_MULT = 3.0      # one game counts at most this many x max(projection, LEVEL_WIN_FLOOR) points toward his level
LEVEL_WIN_FLOOR = 3.0
MIN_ROLE_WEIGHT = 0.2


def soft_ceiling(m: float, ceil: float | None, k: float = CEIL_SHARPNESS) -> float:
    if ceil is None or m <= 0.0:
        return m
    return m / (1.0 + (m / ceil) ** k) ** (1.0 / k)
NO_ORDER = 99
ROLE_POSITIONS = tuple(STARTER_SLOTS)


@dataclass(frozen=True)
class Member:
    pid: str
    pos: str
    team: str
    mean: float            # projection, "if he plays his role"
    market: float = 0.0
    order: int = NO_ORDER  # Sleeper depth_chart_order (1 = first); NO_ORDER when unknown
    starts_out: bool = False  # injured at the start of the season


@dataclass(frozen=True)
class Role:
    kind: str              # starter | fill_in | backup | bench | out | exempt
    mult: float = 1.0      # multiplier on the player's own mean for this week (player-model-4: the own-mean scale)
    covering: str = ""     # pid of the starter he replaces (fill_in only)
    add: float = 0.0       # player-model-4: points per game added on top (a share of the vacated starter's level)


def depth_order(members: Iterable[Member]) -> tuple[Member, ...]:
    """The group's depth order (best first), deterministic."""

    ms = list(members)
    top = max((m.market for m in ms), default=0.0)
    def key(m: Member):
        returner = m.starts_out and top > 0 and m.market >= top
        return (0 if returner else 1, m.order, -m.mean, m.pid)
    return tuple(sorted(ms, key=key))


def lead_inheritors(ordered: Sequence[Member], available: Callable[[str], bool]) -> dict[str, Member]:
    """{inheritor pid: the vacated starter he replaces}, the "lead" scheme: each vacated depth starter (in depth order) is replaced by the first healthy
    player BEHIND him who has not already inherited another vacated role, starter-slot holder or not."""

    k = STARTER_SLOTS.get(ordered[0].pos, 0) if ordered else 0
    taken: dict[str, Member] = {}
    for i, vac in enumerate(ordered[:k]):
        if available(vac.pid):
            continue
        for cand in ordered[i + 1:]:
            if available(cand.pid) and cand.pid not in taken:
                taken[cand.pid] = vac
                break
    return taken


def lead_secondaries(ordered: Sequence[Member], available: Callable[[str], bool], inheritors: Mapping[str, Member]) -> dict[str, Member]:
    """{pid: the vacated starter whose work he shares}: the first healthy player behind each inheritor who is not an inheritor himself (the committee)."""

    out: dict[str, Member] = {}
    for i, m in enumerate(ordered):
        if m.pid not in inheritors:
            continue
        for cand in ordered[i + 1:]:
            if available(cand.pid) and cand.pid not in inheritors and cand.pid not in out:
                out[cand.pid] = inheritors[m.pid]
                break
    return out


def resolve_group(ordered: Sequence[Member], available: Callable[[str], bool], scheme: str = "") -> dict[str, Role]:
    """Roles for one (team, position) group in one week. ``available(pid)``: healthy and not on a bye. ``scheme`` "lead": see the module docstring."""

    if not ordered:
        return {}
    pos = ordered[0].pos
    k = STARTER_SLOTS.get(pos)
    if k is None:  # K, DEF
        return {m.pid: Role("exempt") for m in ordered}
    starters, rest = ordered[:k], ordered[k:]
    vacated = [m for m in starters if not available(m.pid)]
    candidates = [m for m in rest if available(m.pid)]
    out: dict[str, Role] = {}
    for m in starters:
        out[m.pid] = Role("starter") if available(m.pid) else Role("out")
    inheritors: dict[str, Member] = {}
    if scheme in LEAD_SCHEMES:
        inheritors = lead_inheritors(ordered, available)
        for m in starters:
            if m.pid in inheritors:
                out[m.pid] = Role("fill_in", 1.0, inheritors[m.pid].pid)
    else:
        for vac, cand in zip(vacated, candidates):
            inheritors[cand.pid] = vac
    for m in rest:
        if not available(m.pid):
            out[m.pid] = Role("out")
        elif m.pid in inheritors:
            vac = inheritors[m.pid]
            share = ABSORB[pos] * (1.0 if pos == "QB" else FIRST_BACKUP_SHARE)
            base = m.mean * (BACKUP_QB_SHARE if pos == "QB" else 1.0)
            role_mean = base + share * vac.mean
            mult = min(MAX_MULT, role_mean / m.mean) if m.mean > 0 else 1.0
            out[m.pid] = Role("fill_in", round(mult, 4), vac.pid)
        elif pos == "QB":
            out[m.pid] = Role("backup", BACKUP_QB_SHARE)
        else:
            out[m.pid] = Role("bench")
    return out


def resolve_group_additive(
    ordered: Sequence[Member], available: Callable[[str], bool], level: Callable[[str], float], scheme: str = "",
) -> dict[str, Role]:
    """player-model-4 roles. Same who-plays rules as ``resolve_group`` (depth order, one inheritor per vacated starter
    slot), but the uplift is ADDITIVE points from the vacated starter's current level, not a multiplier on the
    inheritor's own mean: a 0.6 ppg backup who inherits a 25 ppg WR gets ``0.6 + 0.8 x 0.23 x 25`` points, not
    ``0.6 x (that / 0.6)`` amplified by whatever his hidden season turns out to be. QB: the playing QB gets
    ``BACKUP_QB_SHARE x own + 0.6 x starter``; healthy QBs behind him are bench QBs at ``BACKUP_QB_SHARE x own``.
    An inheritor never projects above the starter he replaces. ``level(pid)`` is a player's own per-game level.
    ``scheme`` "lead" (player-model-9): see the module docstring; the player behind the inheritor also sees a committee share (``LEAD_SECOND``)."""

    base = resolve_group(ordered, available, scheme)
    pos = ordered[0].pos if ordered else ""
    if pos not in STARTER_SLOTS:
        return base
    out: dict[str, Role] = {}
    for m in ordered:
        r = base[m.pid]
        if r.kind != "fill_in":
            out[m.pid] = r
            continue
        vac = level(r.covering)
        own = level(m.pid)
        scale = BACKUP_QB_SHARE if pos == "QB" else 1.0
        if scheme in LEAD_SCHEMES:
            share = (LEAD2_ABSORB if scheme == "lead2" else LEAD_ABSORB)[pos] * LEAD_FIRST_SHARE
        else:
            share = ABSORB[pos] * (1.0 if pos == "QB" else FIRST_BACKUP_SHARE)
        add = max(0.0, min(share * vac, vac - scale * own))
        out[m.pid] = Role("fill_in", scale, r.covering, round(add, 4))
    if scheme in LEAD_SCHEMES and LEAD_SECOND.get(pos, 0.0) > 0.0:
        fills = {p: r for p, r in out.items() if r.kind == "fill_in"}
        by_pid = {m.pid: m for m in ordered}
        for pid, vac_m in lead_secondaries(ordered, available, {p: by_pid[r.covering] for p, r in fills.items()}).items():
            r = out[pid]
            if r.kind not in ("starter", "bench"):
                continue
            inh = next(fills[p] for p in fills if by_pid[fills[p].covering] is vac_m)
            add = max(0.0, min(LEAD_SECOND[pos] * inh.add, level(vac_m.pid) - level(pid)))
            out[pid] = Role(r.kind, 1.0, "", round(add, 4))
    return out


class RoleBook:
    """Depth order of every (team, position) group of a player pool, built once per snapshot."""

    def __init__(self, players: Mapping[str, object], scheme: str = "") -> None:
        self.scheme = scheme  # "" (player-model-3 to 8), "lead" (player-model-9, 10) or "lead2" (player-model-11)
        groups: dict[tuple[str, str], list[Member]] = {}
        for pid, p in players.items():
            pos = getattr(p, "pos", "")
            team = str(getattr(p, "nfl_team", "") or "")
            if pos not in STARTER_SLOTS or not team:
                continue
            extra = getattr(p, "extra", {}) or {}
            try:
                order = int(float(extra.get("depth_chart_order"))) if extra.get("depth_chart_order") is not None else NO_ORDER
            except (TypeError, ValueError):
                order = NO_ORDER
            if order <= 0:
                order = NO_ORDER
            groups.setdefault((team, pos), []).append(Member(
                pid=str(pid), pos=pos, team=team, mean=float(getattr(p, "mean", 0.0) or 0.0),
                market=float(getattr(p, "market", 0.0) or 0.0), order=order,
                starts_out=int(getattr(p, "injury_weeks", 0) or 0) > 0,
            ))
        self.groups = {key: depth_order(ms) for key, ms in groups.items()}
        self.group_of = {m.pid: key for key, ms in self.groups.items() for m in ms}

    def key(self, pid: str) -> tuple[str, str] | None:
        return self.group_of.get(pid)

    def roles(
        self, key: tuple[str, str], available: Callable[[str], bool], level: Callable[[str], float] | None = None,
    ) -> dict[str, Role]:
        if level is not None:
            return resolve_group_additive(self.groups[key], available, level, self.scheme)
        return resolve_group(self.groups[key], available, self.scheme)


def week_one_roles(players: Mapping[str, object], additive: bool = True, scheme: str = "") -> dict[str, Role]:
    """Roles in week 1 from the pool alone (signed-out browse): a player with ``injury_weeks`` > 0 is out. ``additive``:
    player-model-4 roles (``Role.mult`` is the own-mean scale, ``Role.add`` the added points); else the multiplicative v3 roles."""

    book = RoleBook(players, scheme)
    level = (lambda pid: float(getattr(players[pid], "mean", 0.0) or 0.0)) if additive else None
    out: dict[str, Role] = {}
    for key in book.groups:
        out.update(book.roles(key, lambda pid: int(getattr(players[pid], "injury_weeks", 0) or 0) <= 0, level))
    return out


__all__ = [
    "week_one_roles",
    "ABSORB", "BACKUP_QB_SHARE", "FIRST_BACKUP_SHARE", "Member", "Role", "RoleBook", "STARTER_SLOTS",
    "depth_order", "lead_inheritors", "lead_secondaries", "LEAD_SECOND", "resolve_group", "resolve_group_additive", "LEAD_ABSORB", "soft_ceiling", "PROJ_CEIL",
]
