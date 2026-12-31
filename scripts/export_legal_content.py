"""Export modules.legal_pages content to a static JSON file the mobile app bundles.

The mobile app has no server-side rendering and shouldn't need a network
request just to show Terms/Privacy/About, so this content ships baked into
the app binary. Run this script (and commit the regenerated file) whenever
modules/legal_pages.py changes — tests/test_mobile_legal_content_export.py
fails if the two drift apart.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from modules import legal_pages


OUTPUT_PATH = Path(__file__).resolve().parents[1] / "mobile" / "src" / "data" / "legalContent.json"
WEB_NEXT_OUTPUT_PATH = Path(__file__).resolve().parents[1] / "web-next" / "src" / "data" / "legalContent.json"


def _page_json(page: legal_pages.LegalPage) -> dict:
    return {
        "title": page.title,
        "kicker": page.kicker,
        "note": page.note,
        "sections": [
            {
                "title": section.title,
                "paragraphs": list(section.paragraphs),
                "bullets": list(section.bullets),
            }
            for section in page.sections
        ],
    }


def build_export() -> dict:
    """`pages` is the website's wording. `platformPages` holds, per app platform, only the pages whose wording differs from
    the web's (the iPhone app shows Apple's wording only, Android Google's only); the app overlays them on `pages`."""
    pages = {key: _page_json(page) for key, page in legal_pages.LEGAL_PAGES.items()}
    platform_pages = {
        platform: {
            key: _page_json(page)
            for key, page in legal_pages.LEGAL_PAGES_BY_PLATFORM[platform].items()
            if _page_json(page) != pages[key]
        }
        for platform in ("ios", "android")
    }
    return {"lastUpdated": legal_pages.LAST_UPDATED, "pages": pages, "platformPages": platform_pages}


def main() -> int:
    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(build_export(), indent=2) + "\n"
    OUTPUT_PATH.write_text(text, encoding="utf-8")
    # web-next ships the same file verbatim (tests/test_web_next_legal_content_export.py).
    WEB_NEXT_OUTPUT_PATH.write_text(text, encoding="utf-8")
    print(f"Wrote {OUTPUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
