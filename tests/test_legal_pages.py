from unittest.mock import Mock, patch

from modules import legal_pages
from modules.ui_architecture import current_platform_destinations


class _Column:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


def test_no_affiliation_language_names_required_organizations():
    text = legal_pages.NO_AFFILIATION_TEXT

    assert "not affiliated with" in text
    assert "Sleeper" in text
    assert "ESPN" in text
    assert "National Football League (NFL)" in text
    assert "NFL Players Association (NFLPA)" in text
    assert "any NFL team" in text
    assert "any player" in text
    assert "any other fantasy sports platform" in text


def test_legal_pages_include_terms_privacy_and_disclaimer_content():
    assert set(legal_pages.LEGAL_PAGE_KEYS) == {
        "about_disclaimer",
        "terms",
        "privacy",
        "subscription_terms",
        "refund",
        "no_affiliation",
    }

    terms_text = " ".join(
        paragraph
        for section in legal_pages.LEGAL_PAGES["terms"].sections
        for paragraph in section.paragraphs + section.bullets
    )
    privacy_text = " ".join(
        paragraph
        for section in legal_pages.LEGAL_PAGES["privacy"].sections
        for paragraph in section.paragraphs + section.bullets
    )

    assert "automated scraping" in terms_text
    assert "reverse engineering" in terms_text
    assert "may change, break" in terms_text
    assert "Sleeper username" in privacy_text
    assert "selected league and roster identifiers" in privacy_text
    assert "feedback reports" in privacy_text
    assert "Third-party" in privacy_text


def test_legal_destinations_are_available_in_platform_registry():
    destination_keys = {
        destination.key
        for destination in current_platform_destinations(startup_mode=False)
    }

    assert set(legal_pages.LEGAL_PAGE_KEYS).issubset(destination_keys)


# --- Per-surface wording and the Pro benefit list -------------------------------------------------


def _text(platform: str) -> str:
    from modules import legal_pages

    pages = legal_pages.LEGAL_PAGES_BY_PLATFORM[platform].values()
    return "\n".join(
        [page.kicker + "\n" + page.note for page in pages]
        + [x for page in pages for s in page.sections for x in (s.title, *s.paragraphs, *s.bullets)]
    )


def test_iphone_app_reads_apple_wording_only():
    text = _text("ios")
    for word in ("Stripe", "Google Play", "Android", "web app", "Premium"):
        assert word not in text, word
    assert "Apple ID" in text


def test_android_app_reads_google_wording_only():
    text = _text("android")
    for word in ("Stripe", "Apple ID", "Settings > [your name]", "web app", "Premium"):
        assert word not in text, word
    assert "Google Play" in text


def test_web_reads_web_wording_only():
    text = _text("web")
    assert "Stripe" in text
    for word in ("Apple ID", "Google Play Store", "Android", "Premium"):
        assert word not in text, word


def test_legal_pages_is_the_web_wording():
    from modules import legal_pages

    assert legal_pages.LEGAL_PAGES is legal_pages.LEGAL_PAGES_BY_PLATFORM["web"]


def test_pro_benefits_come_from_the_one_shared_list_on_every_surface():
    from modules import legal_pages, premium_benefits

    expected = tuple(f"{r['label']}: {r['pro']} (Free: {r['free']})" for r in premium_benefits.premium_comparison())
    assert len(expected) >= 5
    for platform in legal_pages.PLATFORMS:
        section = next(s for s in legal_pages.LEGAL_PAGES_BY_PLATFORM[platform]["subscription_terms"].sections if s.title == "What Pro includes")
        assert section.bullets == expected


def test_terms_promises_do_not_change_with_the_surface():
    from modules import legal_pages

    for platform in legal_pages.PLATFORMS:
        pages = legal_pages.LEGAL_PAGES_BY_PLATFORM[platform]
        for key in ("subscription_terms", "refund"):
            blob = " ".join(x for s in pages[key].sections for x in (*s.paragraphs, *s.bullets))
            assert "does not refund the current billing period" in blob
            assert "Pro" in pages[key].kicker
    ios = _text("ios")
    assert "at least 24 hours before renewal" in ios


# --- Privacy policy: what the code really does ---------------------------------------------------


def _privacy_text(platform: str = "web") -> str:
    from modules import legal_pages

    page = legal_pages.LEGAL_PAGES_BY_PLATFORM[platform]["privacy"]
    return "\n".join(x for s in page.sections for x in (s.title, *s.paragraphs, *s.bullets))


def test_privacy_policy_names_what_the_app_stores_and_who_processes_it():
    text = _privacy_text()
    for needle in (
        "espn_s2 and SWID",  # ESPN login cookies
        "Yahoo's access tokens",
        "are encrypted before they are stored",
        "League chat, friends, reports and blocks",
        "emptied from our records 30 days later",
        "push token",
        "time zone",
        "Referrals.",
        "random ID created on your device",
        "birth month and year",
        "What happens when you delete your account",
        "held back for 90 days",
        "Supabase",
        "RevenueCat",
        "Expo",
        "Sentry",
    ):
        assert needle in text, needle


def test_privacy_policy_says_only_email_is_asked_of_apple_and_no_birthday_is_kept():
    text = _privacy_text()
    assert "asks Apple for your email only, not your name" in text
    assert "The month and year are not stored or logged" in text


def test_privacy_policy_keeps_each_surface_to_its_own_store():
    for platform, forbidden in (("ios", ("Stripe", "Google Play", "Android")), ("android", ("Stripe", "Apple ID", "App Store"))):
        text = _privacy_text(platform)
        for word in forbidden:
            assert word not in text, (platform, word)
    assert "App Store" in _privacy_text("ios")
    assert "Google Play" in _privacy_text("android")


def test_legal_copy_has_no_em_dash_in_new_sections():
    text = _privacy_text()
    start = text.index("What happens when you delete your account")
    assert chr(0x2014) not in text[start : text.index("Retention and security")]
