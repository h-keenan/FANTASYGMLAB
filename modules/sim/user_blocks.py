"""One person blocks another (``sim_chat_blocks``, shared with league chat). A block is private: the person blocked is never told.

What a block does today: a person blocked by a league's commissioner, or who has blocked that commissioner, cannot open or join that
commissioner's real leagues (``real_league``), and the one who blocked sees the other's team name as "Blocked member". League chat will read the
same table. Reads are one query for a pair (``between``), however many people there are.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from modules.sim.store import CONFLICT, SimStoreError

TABLE = "sim_chat_blocks"  # the ONE block list: real leagues and league chat both read and write it (league_store.CHAT_BLOCKS)
BLOCKED_NAME = "Blocked member"


class Blocks:
    def __init__(self, backend: Any) -> None:
        self.b = backend

    def _rows(self, **kw: Any) -> list[dict[str, Any]]:
        rows, err = self.b.select(TABLE, **kw)
        if err:
            raise SimStoreError(err)
        return rows

    def blocked_by(self, user_id: str) -> set[str]:
        return {str(r["blocked_id"]) for r in self._rows(filters={"blocker_id": user_id})}

    def between(self, a: str, b: str) -> bool:
        """True when either of the two has blocked the other. One read."""

        rows = self._rows(filters={"blocker_id": f"in.({a},{b})"})
        return any({str(r["blocker_id"]), str(r["blocked_id"])} == {a, b} for r in rows)

    def block(self, blocker: str, blocked: str, now: datetime | None = None) -> None:
        if blocker == blocked:
            raise ValueError("You cannot block yourself.")
        ok, err = self.b.insert(TABLE, {"blocker_id": blocker, "blocked_id": blocked, "created_at": (now or datetime.now(timezone.utc)).isoformat()})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)

    def unblock(self, blocker: str, blocked: str) -> None:
        ok, err = self.b.delete(TABLE, filters={"blocker_id": blocker, "blocked_id": blocked})
        if not ok:
            raise SimStoreError(err)


__all__ = ["Blocks", "TABLE", "BLOCKED_NAME"]
