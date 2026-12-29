"""Split the Python suite over several CI machines.

``PYTEST_SHARD=2/4`` keeps the tests whose id hashes to shard 2 of 4. The hash is stable (crc32, not ``hash()``), so every
test lands on exactly one shard on every machine. Unset means no split: a local run always runs everything.
"""

from __future__ import annotations

from zlib import crc32


def parse_shard(value: str | None) -> tuple[int, int] | None:
    text = (value or "").strip()
    if not text:
        return None
    index_text, _, total_text = text.partition("/")
    if not (index_text.isdigit() and total_text.isdigit()):
        raise ValueError(f"PYTEST_SHARD must look like 2/4, got {text!r}")
    index, total = int(index_text), int(total_text)
    if not 1 <= index <= total:
        raise ValueError(f"PYTEST_SHARD is out of range: {text!r}")
    return index, total


def in_shard(nodeid: str, index: int, total: int) -> bool:
    return crc32(nodeid.encode("utf-8")) % total == index - 1
