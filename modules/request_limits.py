"""Bounded request-body reading for endpoints that read the raw body themselves."""

from __future__ import annotations

from fastapi import HTTPException, Request

# Stripe and RevenueCat events are a few KB; 1 MiB is generous and still cheap.
WEBHOOK_MAX_BODY_BYTES = 1024 * 1024


async def read_body_limited(request: Request, max_bytes: int = WEBHOOK_MAX_BODY_BYTES) -> bytes:
    """Read the request body, refusing with 413 before buffering more than `max_bytes`.

    Checks the declared Content-Length first (cheap reject), then enforces the
    cap while streaming so a lying or chunked client cannot force a huge read.
    """

    declared = request.headers.get("content-length")
    if declared:
        try:
            if int(declared) > max_bytes:
                raise HTTPException(status_code=413, detail="Request body too large.")
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid Content-Length.") from None
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail="Request body too large.")
        chunks.append(chunk)
    return b"".join(chunks)
