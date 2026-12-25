"""Canonical QR for FantasyDesk share cards.

One owner — every share PNG (player, waiver, trade hub, trade analyzer)
embeds this graphic. Destination is the public site only.
"""

from __future__ import annotations

from io import BytesIO

# THE one share-card destination. Every card builder (this module's QR, the renderer footer) reads it from here.
# fantasydesk.app serves the whole app (/try/*, landing); fantasygmlab.com links stay valid through redirects.
SHARE_SITE_URL = "https://fantasydesk.app"
SHARE_SITE_DOMAIN = "fantasydesk.app"
CANONICAL_SHARE_URL = SHARE_SITE_URL
# What the QR actually encodes, tagged so scans show up as utm_source=share in first-party landing analytics.
# Keep in lockstep with web-next/public/share-card/qr-site.png, web lib/shareLinks.ts and the mobile twin.
SHARE_QR_TRACKED_URL = f"{SHARE_SITE_URL}/?utm_source=share&utm_medium=qr&utm_campaign=share_card"
# Back-compat aliases (external cards used these before the default moved).
FANTASYDESK_URL = SHARE_SITE_URL
FANTASYDESK_DOMAIN = SHARE_SITE_DOMAIN
FANTASYDESK_TRACKED_URL = SHARE_QR_TRACKED_URL
# Pre-cutover destination; still accepted when a caller passes it explicitly.
LEGACY_SHARE_URL = "https://fantasygmlab.com"
LEGACY_SHARE_TRACKED_URL = f"{LEGACY_SHARE_URL}/?utm_source=share&utm_medium=qr&utm_campaign=share_card"
QR_LABEL = "Scan to try FantasyDesk"
RENDER_VERSION = 2


def canonical_share_url() -> str:
    return CANONICAL_SHARE_URL


def share_qr_png_bytes(
    *,
    box_size: int = 8,
    border: int = 4,
    url: str | None = None,
) -> bytes:
    """High-contrast QR PNG with a proper quiet zone (border modules)."""

    try:
        import qrcode
        from qrcode.constants import ERROR_CORRECT_M
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError(
            "qrcode is required for share-card QR generation. "
            "Install qrcode[pil] via requirements.txt."
        ) from exc

    target = (url or SHARE_QR_TRACKED_URL).strip()
    if target not in {SHARE_SITE_URL, SHARE_QR_TRACKED_URL, LEGACY_SHARE_URL, LEGACY_SHARE_TRACKED_URL}:
        raise ValueError("Share-card QR must encode the canonical public site URL.")

    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_M,
        box_size=max(4, int(box_size)),
        border=max(4, int(border)),
    )
    qr.add_data(target)
    qr.make(fit=True)
    image = qr.make_image(fill_color="black", back_color="white")
    buffer = BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def qr_payload_for_tests() -> str:
    """The exact string encoded into every share-card QR."""

    return SHARE_QR_TRACKED_URL
