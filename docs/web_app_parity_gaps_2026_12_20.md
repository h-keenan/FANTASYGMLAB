# Web vs app parity gaps (2026-12-20, audit item 8)

Method: code read only. No device, simulator or browser check. Marketing, legal, pricing, support, contact, landing and founder/admin pages are excluded.

## Part 1: web routes with no full app equivalent

Most signed-in web routes have an app screen (My Team, Matchup, Waivers, Trade Hub, Trade Finder, Trade Analyzer, Trade Offer, Trade History, Players, Player Detail, Player Compare, College Scouting, Draft Center, Live Draft, Games, Commissioner, GM Plan, Fantasy Sim, GM Game, Guess the Player leaderboard, Community, News, Features, Methodology, Sample League, Account, Premium). Legacy web paths (alerts, gm-targets, team-situation, portfolio, league-recaps, live-draft, leagues) map to app redirects or tabs. League Rankings is the app's Teams screen.

| Route | What it does | App equivalent | Gap |
|---|---|---|---|
| /dynasty-rankings/[position] | Public SEO position rankings | Partial: Players screen values list (signed in, per league) | small |
| /dynasty-rookie-rankings | Public SEO rookie rankings | Partial: RookieAdpBoard and College Prospects | small |
| /dynasty-trade-value-chart | Public SEO trade value chart | Partial: Players values plus Trade Analyzer | small |
| /dynasty-tools | Public SEO tool index | none (app Features screen lists tools) | small |
| /dynasty-players/[slug] | Public SEO player page | Partial: Player Detail (needs a league) | small |
| /fantasy-playoff-strength-of-schedule | Public playoff schedule strength | Partial: Playoff Odds panel (per league, odds not a SoS table) | medium |
| /trade-analyzer (public) | No-signup analyzer | Partial: in-league Trade Analyzer | small |
| /trade-analyzer/bridge | League picker when carrying a public trade into a league | none | small |
| /try/[topic] | No-signup ad landing demos | none (acquisition pages, web only by design) | small |
| /connect-league | Connect a Sleeper or ESPN league | Partial: Login and ESPN import panels cover connect; no standalone screen | small |

No large user-facing gap was found. Recommendation for the medium one: add a schedule-strength table to the existing Playoff Odds panel using the same API field the web page reads, not a new screen.

## Part 2: Front Office plan presentation

- Front Office is not sold. `docs/competitive-audit-2026-10.md` notes it left the sellable plans (2026-10-19) and its one gate (unlimited saved leagues) now applies to Pro. Buyers on web (/premium, /pricing) and in the app (Paywall, RevenueCat) see only Pro monthly and annual.
- Web /premium has an "Other plans" section that would show Front Office to a Pro subscriber only if the billing API returns a `front_office` plan. Public /pricing filters it out. The app Paywall has no Front Office row and treats it only as "paid" via `planOf`.
- Neither platform explains what Front Office would unlock, because nothing sells it. Consistent today; if it is revived, web would show it and the app would not.
- Plan comparison, upgrade prompts and the unlock list share one source on both platforms (`proPageView.ts`, `premiumComparison.ts`, server `premium_comparison`), so they match.
- Naming difference found: the app referral card said "free month of GM Pro", web says "free month of Pro". Fixed in this PR (app now says Pro).

Follow-ups (not done):
1. If Front Office is revived, add a tier row to `PaywallScreen.tsx` fed by the same plans response as web, with one line on what it unlocks. Medium.
2. Decide whether the web "Other plans" Front Office block should be hidden while the tier is unsold. Small, needs a product decision.
