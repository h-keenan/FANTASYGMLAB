from dataclasses import dataclass
from modules import brand_identity, premium_benefits

LAST_UPDATED = "December 31, 2026"

PRO = brand_identity.PRO_LABEL

# The surfaces a legal page is shown on. "web" is the website (and the default `LEGAL_PAGES`); "ios" is the iPhone app,
# which shows only Apple's wording; "android" is the Android app, which shows only Google's.
PLATFORMS = ("web", "ios", "android")


NO_AFFILIATION_TEXT = (
    f"{brand_identity.PRODUCT_NAME} is an independent fantasy football tool. It is not affiliated with, "
    "endorsed by, sponsored by, or officially connected to Sleeper, ESPN, the "
    "National Football League (NFL), the NFL Players Association (NFLPA), any NFL "
    "team, any player, or any other fantasy sports platform. All third-party names, "
    "marks, and data belong to their respective owners."
)

IMAGE_SOURCE_TEXT = (
    "Player photos and team logos are provided through Sleeper's public image service and remain the "
    "property of their owners. FantasyDesk is not affiliated with the NFL, NFLPA, any team, or any college."
)


# FantasyDesk rebrand, 2026-10-17 — moved off support@fantasygmlab.com to
# match the new product domain. The new mailbox needs to actually exist
# and receive mail before this reaches real users (see the rebrand plan's
# Stage 4), separate from the DNS/domain cutover itself.
SUPPORT_EMAIL = "support@fantasydesk.app"


# --- Part 2 legal text ------------------------------------------------
#
# Governing-law jurisdiction (Wyoming) was confirmed by the account owner on
# 2026-10-10. Counsel sign-off on the governing-law and user-generated-content
# sections is tracked outside the public copy (see the pre-ad readiness
# audit); a mandatory arbitration / class-action-waiver clause is NOT part of
# these Terms and must only be added after counsel review.


@dataclass(frozen=True)
class Variants:
    """A paragraph or bullet worded per surface. A surface left out does not show it, so the iPhone app never reads Stripe,
    Google Play or Android steps, Android never reads Apple's, and the website never reads the stores' steps."""

    web: str = ""
    ios: str = ""
    android: str = ""

    def for_platform(self, platform: str) -> str:
        return getattr(self, platform)


def _stores(text: str) -> Variants:
    """The same text on both apps (a purchase made in an app), nothing on the web."""
    return Variants(ios=text, android=text)


@dataclass(frozen=True)
class LegalSection:
    title: str
    paragraphs: tuple
    bullets: tuple = ()


@dataclass(frozen=True)
class LegalPage:
    key: str
    title: str
    kicker: str
    note: str
    sections: tuple[LegalSection, ...]


def _resolve(items: tuple, platform: str) -> tuple[str, ...]:
    out = []
    for item in items:
        text = item.for_platform(platform) if isinstance(item, Variants) else item
        if text:
            out.append(text)
    return tuple(out)


def page_for_platform(page: LegalPage, platform: str) -> LegalPage:
    """The page as one surface reads it: every `Variants` item resolved to that surface's wording (or dropped)."""
    if platform not in PLATFORMS:
        raise ValueError(f"unknown platform {platform!r}")
    return LegalPage(
        key=page.key,
        title=page.title,
        kicker=page.kicker,
        note=page.note,
        sections=tuple(
            LegalSection(section.title, _resolve(section.paragraphs, platform), _resolve(section.bullets, platform))
            for section in page.sections
        ),
    )


def pro_benefit_bullets() -> tuple[str, ...]:
    """What Pro includes today, one line per row of the shared list the apps and website paywalls also show
    (modules/premium_benefits.premium_comparison, built from the enforced limits). Never hand-kept here."""
    return tuple(f"{row['label']}: {row['pro']} (Free: {row['free']})" for row in premium_benefits.premium_comparison())


def _each_provider(receipts: str) -> str:
    return (
        f"Each provider receives only the information it needs to perform its function \u2014 for example, your email and authentication tokens with Supabase, your league and roster identifiers with Sleeper or ESPN, and purchase or receipt information with {receipts}. {brand_identity.PRODUCT_NAME} does not use any third-party advertising, analytics, or session-recording service, and does not sell your data. The one exception is optional crash and error monitoring: when enabled, technical error reports (error message, stack trace, app version, and device/OS type, without your name or email) are sent to Sentry solely to find and fix bugs."
    )


_SOURCE_PAGES: dict[str, LegalPage] = {
    "about_disclaimer": LegalPage(
        key="about_disclaimer",
        title="About / Disclaimer",
        kicker="Launch Information",
        note=(
            f"What {brand_identity.PRODUCT_NAME} is, what its recommendations mean, "
            "and where its limits are."
        ),
        sections=(
            LegalSection(
                f"About {brand_identity.PRODUCT_NAME}",
                (
                    f"{brand_identity.PRODUCT_NAME} is an independent fantasy football analysis and roster-management tool. It organizes league, roster, player, trade, waiver, draft, injury, and news context to help users make their own decisions.",
                    "For a plain-language explanation of what evaluations consider — without changing any values — see How We Evaluate.",
                ),
            ),
            LegalSection(
                "Informational use only",
                (
                    f"Fantasy advice in {brand_identity.PRODUCT_NAME} is provided for informational and entertainment purposes only. Users remain responsible for every lineup, roster, trade, waiver, and draft decision, and {brand_identity.PRODUCT_NAME} does not guarantee results.",
                    "Projections, rankings, player values, injury notes, trade ideas, waiver suggestions, draft recommendations, and other analysis may be incomplete, delayed, outdated, or wrong. Injury and news information may lag or remain uncertain. Verify important information with current primary sources before acting.",
                ),
                (
                    f"{brand_identity.PRODUCT_NAME} does not provide gambling or betting advice.",
                    f"{brand_identity.PRODUCT_NAME} does not provide financial, legal, medical, or other professional advice.",
                ),
            ),
            LegalSection(
                "Independent product",
                (NO_AFFILIATION_TEXT,),
            ),
        ),
    ),
    "terms": LegalPage(
        key="terms",
        title="Terms of Use",
        kicker="Terms",
        note=f"Plain-language conditions for using {brand_identity.PRODUCT_NAME}.",
        sections=(
            LegalSection(
                "Using the app",
                (
                    f"By using {brand_identity.PRODUCT_NAME}, you agree to use it lawfully and responsibly. The app is intended for personal fantasy football research and decision support.",
                ),
                (
                    "Do not disrupt, overload, abuse, or attempt to gain unauthorized access to the app or its data.",
                    "Do not use automated scraping, bulk extraction, or reverse engineering to copy or republish the service, except where applicable law expressly permits it.",
                    f"Do not use {brand_identity.PRODUCT_NAME} to impersonate others, violate third-party rights, or interfere with another user's access.",
                ),
            ),
            LegalSection(
                "Advice and responsibility",
                (
                    "All analysis is informational and for entertainment. You are responsible for checking league rules, player status, injuries, news, scoring settings, and transaction details before making a decision.",
                    f"{brand_identity.PRODUCT_NAME} does not guarantee the accuracy, completeness, availability, or outcome of projections, rankings, values, trades, waivers, draft recommendations, injury information, or news.",
                ),
            ),
            LegalSection(
                "Availability and changes",
                (
                    f"{brand_identity.PRODUCT_NAME} is an evolving product. Features, data sources, calculations, and availability may change, break, be limited, or be discontinued without notice.",
                    "These terms may be updated as the product changes. Continued use after an update means you accept the revised terms.",
                ),
            ),
            LegalSection(
                "Governing law and dispute resolution",
                (
                    "These Terms are governed by the laws of the State of Wyoming, without "
                    "regard to its conflict-of-laws principles, except where applicable "
                    "law (including consumer-protection law in your jurisdiction) "
                    "requires otherwise.",
                    f"Before filing a claim against {brand_identity.PRODUCT_NAME}, you agree to first "
                    f"contact us at {SUPPORT_EMAIL} and attempt in good faith to resolve the dispute "
                    "informally. Most concerns can be resolved this way without a formal proceeding.",
                ),
            ),
            LegalSection(
                "User-generated content",
                (
                    "The College Prospects feature lets any signed-in user submit a scouting "
                    "grade, optional round projection, and an optional short note on a college "
                    "prospect. These submissions are pooled into a shared aggregate and the "
                    "individual grades and notes are visible to every signed-in user — this "
                    "is a shared, crowdsourced feature, not a private one.",
                    "You retain ownership of any content you submit. By submitting a "
                    f"scouting grade, note, or other content, you grant {brand_identity.PRODUCT_NAME} "
                    "a non-exclusive, worldwide, royalty-free license to host, store, "
                    "display, and aggregate that content as part of this and similar shared "
                    "features, for as long as your account or the feature exists.",
                    f"{brand_identity.PRODUCT_NAME} may remove or hide submitted content that "
                    "violates these Terms or is abusive, illegal, harassing, or otherwise "
                    "inappropriate, without prior notice.",
                    f"To report content that violates these Terms, use the in-app Report option "
                    f"or contact {SUPPORT_EMAIL}.",
                ),
            ),
            LegalSection(
                "No affiliation",
                (NO_AFFILIATION_TEXT,),
            ),
        ),
    ),
    "privacy": LegalPage(
        key="privacy",
        title="Privacy Policy",
        kicker="Privacy",
        note=f"A practical summary of the data {brand_identity.PRODUCT_NAME} may handle.",
        sections=(
            LegalSection(
                "Data the app may handle",
                (
                    f"{brand_identity.PRODUCT_NAME} may handle or store basic information needed to run the app, including a Sleeper username, selected league and roster identifiers, league or team names, user preferences, roster roles, untouchable-player choices, feedback reports, and app or session state.",
                    "Feedback reports may include the page or recommendation being reported, related player or team identifiers, league context, confidence or reason fields, and an optional user comment.",
                    f"For signed-in accounts, this can also include college prospect scouting grades, round projections, and notes you submit and your prospect watchlist (College Prospects is a shared feature \u2014 see the User-generated content section of Terms of Use), trade outcome records you log, Decision Memory event and baseline history (a {PRO} feature), and notification read/dismiss state.",
                    f"Your account. You can sign in with an email and password, Sign in with Apple, or Google. We keep your email address and your account ID. {brand_identity.PRODUCT_NAME} asks Apple for your email only, not your name. If you choose a username, it is a public handle that other people can see and look up by typing it exactly; it is never taken from your email.",
                    f"Connections you choose to add. To read a private ESPN league you can paste your ESPN login cookies (espn_s2 and SWID), and to read a Yahoo league you sign in at Yahoo and we receive Yahoo's access tokens for your account. These are live logins for those accounts. They are encrypted before they are stored, are never sent back to the app, and are used only to read your leagues. You can remove them at any time in the app (Remove ESPN login, Disconnect Yahoo).",
                    "League chat, friends, reports and blocks. Where league chat is available in a Fantasy Sim league, we store the messages you send (up to 300 characters each), the team name shown with them, when they were sent, that you accepted the chat rules, which messages you have read, and your chat settings. If you use friends, we store your friend list, friend requests and your personal add link. If you report a message or block someone, we store the report (with the reason you pick) or the block, and the blocked person is hidden from you and you from them. A message you or a moderator deletes is hidden at once, and its text is emptied from our records 30 days later.",
                    "Notifications. If you allow notifications, we store your device's push token, the platform it runs on and its time zone, so we can send alerts and respect quiet hours, and a record of which alerts we sent you so the same one is not sent twice. We remove the token when you sign out or delete your account.",
                    "Referrals. Your invite link carries a code made from your account ID. When someone joins through your link and connects a league, their account stores which code brought them in, and your account stores the IDs of the people who joined through you, how many there are, and the free months you earned.",
                ),
            ),
            LegalSection(
                "How data is used",
                (
                    "This information is used to load the requested league, personalize analysis, preserve expected app context, diagnose problems, and improve the product.",
                    f"Some information may be stored in the browser session, local application files, caches, or other project storage used by the current product. {brand_identity.PRODUCT_NAME} does not claim that these systems provide perfect security or permanent retention.",
                ),
            ),
            LegalSection(
                "Third-party services and data",
                (
                    Variants(
                        web=f"{brand_identity.PRODUCT_NAME} uses the following third-party services to operate: Supabase (account sign-in, app data storage, and the confirmation emails it sends), the Sleeper API and ESPN Fantasy API (public league, roster, and player data from the fantasy platform you connect), Apple Sign in with Apple and Google Sign-In (optional sign-in methods), RevenueCat and, on the web app, Stripe (subscription billing), the nflverse public data project (NFL schedule and game results), and Expo's push notification service (delivering app notifications to your device, through Apple's and Google's own push services).",
                        ios=f"{brand_identity.PRODUCT_NAME} uses the following third-party services to operate: Supabase (account sign-in, app data storage, and the confirmation emails it sends), the Sleeper API and ESPN Fantasy API (public league, roster, and player data from the fantasy platform you connect), Apple Sign in with Apple and Google Sign-In (optional sign-in methods), RevenueCat (subscription billing through the App Store), the nflverse public data project (NFL schedule and game results), and Expo's push notification service (delivering app notifications to your device, through Apple's and Google's own push services).",
                        android=f"{brand_identity.PRODUCT_NAME} uses the following third-party services to operate: Supabase (account sign-in, app data storage, and the confirmation emails it sends), the Sleeper API and ESPN Fantasy API (public league, roster, and player data from the fantasy platform you connect), Google Sign-In (an optional sign-in method), RevenueCat (subscription billing through Google Play), the nflverse public data project (NFL schedule and game results), and Expo's push notification service (delivering app notifications to your device, through Apple's and Google's own push services).",
                    ),
                    Variants(web=_each_provider("RevenueCat or Stripe"), ios=_each_provider("RevenueCat"), android=_each_provider("RevenueCat")),
                    f"Third-party data may be incomplete, delayed, unavailable, or subject to separate terms. {brand_identity.PRODUCT_NAME} does not control those services.",
                ),
            ),
            LegalSection(
                "First-party product analytics",
                (
                    f"Separately from the third-party services above, {brand_identity.PRODUCT_NAME} also collects a first-party, pseudonymous analytics signal — for example, which screens or features are used and basic session timing — to diagnose problems and improve the product. If you arrive from an ad or a campaign link, we also record that link's campaign parameters (such as utm_source and utm_campaign) and any advertising click identifier in the link, so we can tell which campaigns bring people to the product.",
                    "These events are tied to a pseudonymous session identifier and a one-way hashed account identifier, never your name, email, or raw account ID, and are never shared with a third party or advertising network.",
                    "In the apps, the session identifier is a random ID created on your device and kept there. When you are signed in, events also carry the hashed account identifier. The league you are looking at is hashed before it is stored.",
                ),
            ),
            LegalSection(
                "Your privacy rights and controls",
                (
                    "You can manage your account data directly in the app, under More > Account:",
                ),
                bullets=(
                    f"Export My Data — request a copy of the account data {brand_identity.PRODUCT_NAME} stores about you.",
                    "Delete Account — permanently delete your account and the data associated with it.",
                    "Remove connections: remove your saved ESPN login or disconnect Yahoo at any time.",
                    "Report and block: report a chat message or block a person, and they are hidden from you.",
                    Variants(
                        web="Manage Subscription \u2014 if you subscribed through the mobile app, view or cancel it in Apple's or Google's own subscription settings; if you subscribed through the web app (billed via Stripe), manage or cancel it from your account settings there.",
                        ios="Manage Subscription: view or cancel your subscription in Apple's own subscription settings on your iPhone.",
                        android="Manage Subscription: view or cancel your subscription in Google Play's own subscription settings.",
                    ),
                ),
            ),
            LegalSection(
                "What happens when you delete your account",
                (
                    "Delete Account removes your account and what is tied to it: your saved leagues, watchlist, scouting reports, decision history, settings, notification settings and push tokens, your saved ESPN and Yahoo connections, your chat messages, reports, blocks and friend links, and your age answer.",
                    Variants(
                        web="If you subscribed on the web, we cancel that subscription first, so you are not billed again. We cannot cancel a subscription bought through the App Store or Google Play; cancel it in your store account.",
                        ios="We cannot cancel a subscription bought through the App Store. Cancel it in your Apple ID subscription settings, or you will keep being charged.",
                        android="We cannot cancel a subscription bought through Google Play. Cancel it in your Google Play subscriptions, or you will keep being charged.",
                    ),
                    "A few records stay, without your name or email:",
                ),
                (
                    "Payment and subscription records: the payment provider's customer and subscription IDs, plan and status. We also clear your name, email and other details from the payment provider's customer record where we can.",
                    "Analytics events and anonymous feedback: they stay, with the link to your account and the session identifiers removed.",
                    "Referral counts: if you invited friends, the count and any free months already earned stay, under a deleted-account marker instead of your ID.",
                    "Your username: if you had one, it is held back for 90 days with no link to you, so nobody can take it at once.",
                    Variants(
                        web=f"Records kept by payment providers: Stripe, and Apple, Google and RevenueCat for app purchases, keep their own records under their own policies, and {brand_identity.PRODUCT_NAME} cannot delete them.",
                        ios=f"Records kept by Apple and RevenueCat: they keep their own records of your purchases under their own policies, and {brand_identity.PRODUCT_NAME} cannot delete them.",
                        android=f"Records kept by Google and RevenueCat: they keep their own records of your purchases under their own policies, and {brand_identity.PRODUCT_NAME} cannot delete them.",
                    ),
                ),
            ),
            LegalSection(
                "Retention and security",
                (
                    "Data may be retained while the product is operated, tested, or improved. Users can clear local browser or session state where supported, but some operational or feedback records may remain in application storage.",
                    "Reasonable care is taken with application data, but no internet service or local storage method can be guaranteed completely secure.",
                ),
            ),
            LegalSection(
                "Children's privacy",
                (
                    f"{brand_identity.PRODUCT_NAME} is not directed to children and is not intended for use by anyone under 13 years old. Account creation requires confirming a date of birth showing you are at least 13 before an account can be created; that date of birth itself is never stored.",
                    "Features that put you together with other people (league chat, friends and real leagues) also ask for your birth month and year. We turn it into one answer on our server, 13 or older or under 13, and keep only that answer, the date it was given and the version of the rule used. The month and year are not stored or logged. An under-13 answer stays on that account. At sign-up, an under-13 answer is remembered on that device for 24 hours, as a time only and never a date of birth, so the date cannot just be typed again.",
                    f"{brand_identity.PRODUCT_NAME} does not knowingly collect personal information from a child under 13. If you believe a child under 13 has provided personal information, contact {SUPPORT_EMAIL} and it will be removed.",
                ),
            ),
            LegalSection(
                "No affiliation",
                (NO_AFFILIATION_TEXT,),
            ),
        ),
    ),
    "subscription_terms": LegalPage(
        key="subscription_terms",
        title="Subscription Terms",
        kicker=f"{PRO} Subscription",
        note=f"How {brand_identity.PRODUCT_NAME} {PRO} billing, renewal, and cancellation work.",
        sections=(
            LegalSection(
                "Auto-renewing subscription",
                (
                    Variants(
                        web=f"{brand_identity.PRODUCT_NAME} {PRO} is offered as an auto-renewing subscription. Payment is processed by Stripe and charged to the card you provide at checkout.",
                        ios=f"{brand_identity.PRODUCT_NAME} {PRO} is offered as an auto-renewing subscription. Payment is charged to your Apple ID at confirmation of purchase.",
                        android=f"{brand_identity.PRODUCT_NAME} {PRO} is offered as an auto-renewing subscription. Payment is charged to your Google Play account at confirmation of purchase.",
                    ),
                    Variants(
                        web="Your subscription automatically renews for the same length of time unless you cancel before the end of the current period. Canceling through your Stripe-billed account settings takes effect at the end of the current billing period.",
                        ios="Your subscription automatically renews for the same length of time unless you cancel before the end of the current period. Auto-renew must be turned off at least 24 hours before renewal and you may be charged within that 24-hour window at the price you agreed to when subscribing.",
                        android="Your subscription automatically renews for the same length of time unless you cancel before the end of the current period. Auto-renew must be turned off at least 24 hours before renewal and you may be charged within that 24-hour window at the price you agreed to when subscribing.",
                    ),
                ),
            ),
            LegalSection(
                "Managing or canceling",
                (
                    Variants(
                        web="Manage or cancel your subscription from your " f"{brand_identity.PRODUCT_NAME} account settings on the web app, or contact {SUPPORT_EMAIL} for help.",
                        ios="Manage or cancel your subscription in your device's own account settings: on iOS, under Settings > [your name] > Subscriptions.",
                        android="Manage or cancel your subscription in your device's own account settings: on Android, under the Google Play Store's Subscriptions page.",
                    ),
                ),
            ),
            LegalSection(
                "Refunds",
                (
                    Variants(
                        web="Canceling stops future renewals but does not refund the current billing period.",
                        ios="Canceling stops future renewals but does not refund the current billing period. Apple processes the payment, so a refund request goes through Apple's own refund policy, not " f"{brand_identity.PRODUCT_NAME} directly.",
                        android="Canceling stops future renewals but does not refund the current billing period. Google processes the payment, so a refund request goes through Google's own refund policy, not " f"{brand_identity.PRODUCT_NAME} directly.",
                    ),
                    Variants(
                        web=f"Current pricing and available plans (monthly, annual, or other terms) are shown on the {brand_identity.PRODUCT_NAME} {PRO} page before you subscribe, since pricing can vary by plan, region, and promotion.",
                        ios=f"Current pricing and available plans (monthly, annual, or other terms) are shown on the {brand_identity.PRODUCT_NAME} {PRO} screen before you subscribe, since pricing can vary by plan, region, and promotion.",
                        android=f"Current pricing and available plans (monthly, annual, or other terms) are shown on the {brand_identity.PRODUCT_NAME} {PRO} screen before you subscribe, since pricing can vary by plan, region, and promotion.",
                    ),
                ),
            ),
            LegalSection(
                f"What {PRO} includes",
                (
                    f"{PRO} unlocks more of the following, as of today. The list is the same one shown when you choose a plan.",
                    f"Feature availability may evolve as {brand_identity.PRODUCT_NAME} develops; material reductions to paid functionality will be communicated where required by the app store you subscribed through.",
                ),
                pro_benefit_bullets(),
            ),
            LegalSection(
                "Related terms",
                (
                    "This page covers subscription billing specifically. See Terms of Use for the "
                    "general conditions of using the app, and Privacy Policy for how account and usage "
                    "data is handled.",
                ),
            ),
        ),
    ),
    "refund": LegalPage(
        key="refund",
        title="Refunds and Cancellation",
        kicker=f"{PRO} Subscription",
        note=f"How cancellation and refunds work for {brand_identity.PRODUCT_NAME} {PRO}.",
        sections=(
            LegalSection(
                "Canceling",
                (
                    f"You can cancel at any time. Canceling stops future renewals. You keep {PRO} until the end of the billing period you already paid for.",
                    Variants(
                        web=f"Manage or cancel from your {brand_identity.PRODUCT_NAME} account settings on the web app. Canceling takes effect at the end of the current billing period. If you subscribed in one of our phone apps, cancel in that app store's subscription settings instead, and refunds go through that store too.",
                        ios="Manage or cancel in your device's own account settings. On iOS, open Settings, tap your name, then Subscriptions. Auto-renew must be turned off at least 24 hours before renewal.",
                        android="Manage or cancel in your device's own account settings. On Android, open the Subscriptions page in the Google Play Store. Auto-renew must be turned off at least 24 hours before renewal.",
                    ),
                ),
            ),
            LegalSection(
                "Refunds",
                (
                    "Canceling does not refund the current billing period.",
                    Variants(
                        web=f"For a web purchase billed through Stripe, {brand_identity.PRODUCT_NAME} has not published a separate refund window or guarantee. If you were charged in error, charged twice, or have another billing problem, contact {SUPPORT_EMAIL} and we will look into it.",
                        ios=f"Purchases in the app are charged and refunded by Apple, so a refund request goes through Apple's own refund process and policy. If you were charged in error, charged twice, or have another billing problem, contact {SUPPORT_EMAIL} and we will look into it.",
                        android=f"Purchases in the app are charged and refunded by Google, so a refund request goes through Google's own refund process and policy. If you were charged in error, charged twice, or have another billing problem, contact {SUPPORT_EMAIL} and we will look into it.",
                    ),
                ),
            ),
            LegalSection(
                "Free trials and pricing",
                (
                    Variants(
                        web=f"Current plans, prices and any free trial are shown on the {brand_identity.PRODUCT_NAME} pricing page and before you subscribe, since pricing can vary by plan, region, and promotion.",
                        ios=f"Current plans, prices and any free trial are shown on the {brand_identity.PRODUCT_NAME} {PRO} screen before you subscribe, since pricing can vary by plan, region, and promotion.",
                        android=f"Current plans, prices and any free trial are shown on the {brand_identity.PRODUCT_NAME} {PRO} screen before you subscribe, since pricing can vary by plan, region, and promotion.",
                    ),
                ),
            ),
            LegalSection(
                "Related terms",
                (
                    "See Subscription Terms for how billing and renewal work, and Terms of Use for the general conditions of using the app.",
                ),
            ),
        ),
    ),
    "no_affiliation": LegalPage(
        key="no_affiliation",
        title="No-Affiliation Disclaimer",
        kicker="Independent Product",
        note=(
            f"{brand_identity.PRODUCT_NAME} is not an official product of any league, team, "
            "player, or fantasy platform."
        ),
        sections=(
            LegalSection(
                "No endorsement or sponsorship",
                (NO_AFFILIATION_TEXT,),
            ),
            LegalSection(
                "Third-party names and data",
                (
                    "References to leagues, teams, players, platforms, logos, statistics, and other third-party material are used only to identify and analyze fantasy football information. Ownership remains with the applicable rights holders.",
                    "Availability of third-party data does not imply a partnership, endorsement, sponsorship, or official relationship.",
                    # FantasyCalc's Terms of Usage (fantasycalc.com/terms-of-usage)
                    # require attribution wherever their values or derivatives are
                    # shown; the in-app credit is ValuesCredit (web-next + mobile).
                    # nflverse data is CC BY 4.0: attribution and a licence link are required
                    # wherever advanced usage figures are shown (docs/advanced-stats-licensing-2026-11.md).
                    f"Usage statistics in {brand_identity.PRODUCT_NAME} (target share, air-yards share, red-zone looks, opportunity share) are aggregated from nflverse (nflverse.com) data, licensed CC BY 4.0 (creativecommons.org/licenses/by/4.0), and combined with Sleeper data. We compute rolling averages and role flags from those figures. nflverse does not endorse or sponsor {brand_identity.PRODUCT_NAME}.",
                    f"Player values in {brand_identity.PRODUCT_NAME} are informed by market values from FantasyCalc (fantasycalc.com), combined with our own model and league settings. FantasyCalc does not endorse or sponsor {brand_identity.PRODUCT_NAME}.",
                ),
            ),
            LegalSection(
                "Image sources and credits",
                (
                    IMAGE_SOURCE_TEXT,
                    "College football data provided by CollegeFootballData.com.",
                    "Inter typeface: SIL Open Font License 1.1.",
                    "Icons: Ionicons (MIT License) and Material Design Icons via MaterialCommunityIcons (Apache License 2.0).",
                ),
            ),
        ),
    ),
}


# What each surface reads: the website's wording is `LEGAL_PAGES` (every `Variants` item resolved to its web text);
# the apps get their own wording from `LEGAL_PAGES_BY_PLATFORM`. A page that reads the same everywhere is the same object text.
LEGAL_PAGES_BY_PLATFORM: dict[str, dict[str, LegalPage]] = {
    platform: {key: page_for_platform(page, platform) for key, page in _SOURCE_PAGES.items()} for platform in PLATFORMS
}
LEGAL_PAGES: dict[str, LegalPage] = LEGAL_PAGES_BY_PLATFORM["web"]

LEGAL_PAGE_KEYS = tuple(LEGAL_PAGES)


# The 4 standalone legal documents, consolidated behind the single "legal"
# nav entry (structural web/mobile shell-parity pass, 2026-10-11) — matches
# mobile's one parametrized LegalPage screen. About/Disclaimer is
# deliberately NOT in this list: it stays its own top-level destination,
# same as on mobile (MoreScreen still lists it as a separate LegalPage
# pageKey alongside, not folded into, the other four).
LEGAL_DOC_KEYS: tuple[str, ...] = (
    "terms",
    "privacy",
    "subscription_terms",
    "no_affiliation",
)


# (label, page_key, doc_key) — doc_key is "" for a direct top-level page
# (How We Evaluate, About/Disclaimer) and set for a consolidated-legal
# sub-document, whose link now points at `?page=legal&doc=<doc_key>`
# instead of its old standalone `?page=<doc_key>` link.
LEGAL_FOOTER_LINKS = (
    ("How We Evaluate", "methodology", ""),
    ("About / Disclaimer", "about_disclaimer", ""),
    ("Terms", "legal", "terms"),
    ("Privacy", "legal", "privacy"),
    ("Subscription Terms", "legal", "subscription_terms"),
    ("No Affiliation", "legal", "no_affiliation"),
)
