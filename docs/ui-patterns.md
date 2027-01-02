# UI patterns (Wave 0 shared components)

The shared building blocks from `docs/audits/2026-11-convolution-audit.md` section 2. Each one is built
once for web (`web-next/src/components/ui/`) and once for mobile (`mobile/src/components/`) with the
same prop names, and the pure logic lives in a **lib twin** (`web-next/src/lib/x.ts` and
`mobile/src/lib/x.ts`, kept identical by `node scripts/check_lib_twins.mjs`).

Ground rules for every pattern here:

- Keep the Apple dark look (next section): existing tokens only (`--color-*`, `--radius-*`, `--space-*`), the
  one blue accent, solid `glass-surface` style cards. Nothing here introduces a new colour. Older sections below that
  mention glass, glow, cyan or gold describe the retired look; the section "The look" wins.
- 44px minimum tap target (padding or an expanded hit area, never a bigger visual). The WHOLE row / pill is the target, never a tiny inner control alone; a removable pill (Trade picker chips) is a non-tappable body plus its own 44 X, and its name shrinks to "J. Surname" before the X ever leaves the screen. `scripts/check_tap_targets.mjs` (ratchet, baseline `scripts/tap_targets_baseline.json`) flags fixed sizes under 44 on a Pressable (app) or button / link (web); grow the hit area (`hitSlop`, expanded `::after`) or add `tap-ok: reason`.
- `prefers-reduced-motion` is honoured (web CSS media query; mobile has no decorative motion).
- Web and app ship together. Where a prop differs on mobile the difference is listed.
- Screenshots below are 390px wide, dark theme. "Before" is `origin/main`, "after" is this branch.

| Pattern | Web | Mobile | Lib twin | Status |
|---|---|---|---|---|
| `Sheet` | `ui/Sheet.tsx` | `Sheet.tsx` | `sheetStack.ts` | built; first users are TapForWhy, StructuredRow, FilterSheet |
| `ConfirmInPlace` | `ui/ConfirmInPlace.tsx` | `ConfirmInPlace.tsx` | `confirmInPlace.ts` | built and applied (see below) |
| `StoryCarousel` | `ui/StoryCarousel.tsx` | `StoryCarousel.tsx` | `storyCarousel.ts` | built; first user: Fantasy Sim weekly recap |
| `InsightLink` | `ui/InsightLink.tsx` (+ `StatStrip` `insight`/`league`) | `MetricCard` `onPress` via `lib/insightNav.ts` | `insightLinks.ts` | built; every stat about your league/team must resolve here, see `docs/audits/2026-11-navigation-audit.md` |
| `UndoToast` | `ui/UndoToast.tsx` | `UndoToast.tsx` | `confirmInPlace.ts` (timing) | built; used by GM targets |
| `PlayerBadge` | `ui/PlayerBadge.tsx` | `PlayerBadge.tsx` | `playerBadges.ts` | built; every player row tag, PQV header and Sim roster/draft list routes through it |
| Player anatomy (`PlayerAccordionRow`, `CompactPlayerCard`, `TradeCompactCard`, `RankRow`, `PlayerAvatarSlot`) | `ui/PlayerAccordionRow.tsx` etc. | same names in `components/` | `playerAnatomy.ts` | built; see "Player anatomy" |
| `LetterGrade` / `GradeBar` / `GradeLegendSheet` | `ui/LetterGrade.tsx` | `LetterGrade.tsx` | `simGrade.ts` | built; the Fantasy Sim's overall (replaces the OVR gauge there only), see "Fantasy Sim letter grades" |
| `CompactModule` | `ui/CompactModule.tsx` | `CompactModule.tsx` | `compactModule.ts` (+ `simSummaries.ts`, `simDraft.ts`) | built (Phase 1 of `docs/audits/2026-11-information-architecture.md`); Sim home folds and the Sim draft room use it; `Collapsible` is now a thin alias of it. **Row anatomy (2026-11-28, owner-approved)**: icon tile (`icon`, a `tabIcons` registry name; defaults from the id/title keywords via `moduleIconFor`; `iconNode` for custom glyphs) + regular-weight title + ONE truncated summary line (`parts`) + ONE value chip (`value`/`valueTone`) + chevron, 58px minimum height everywhere (`ExpandHeader.tsx`: `ExpandHeaderFace`, `IconTile`, `ValueChip`, `ExpandPanel`), expanded content in a tinted panel. The chip is part of the button's accessible name. Never put the chip's number in the summary too |
| `ExpandRow` / `ExpandRowGroup` | `ui/ExpandRow.tsx` | `ExpandRow.tsx` | `todayView.ts` (`todayActionRow`) | built (2026-11 Today redesign): one-line row (avatar, short line, one button, chevron) whose tap opens the detail; rows share one grouped surface. Used by Today's Do this now and More |
| `WhyLine` | `ui/WhyLine.tsx` | `WhyLine.tsx` | `gmPlanHeader.ts` (header chips twin) | built (GM Plan declutter): one short line plus a "Why" toggle that opens the longer reason; replaces a stacked explanatory paragraph. Used by GM Plan's stance line |
| `WaiverBoardSection` / `WaiverExploreTable` | `WaiverBoard.tsx` | `WaiverBoard.tsx` | `waiverBoard.ts` (identical twin: types, hero/tile copy, evidence rows, Explore sort) | built (Waiver Board): hero, "Best move today" with evidence rows and "N of 6 signals agree", top-2 category cards + see more, "Not shown today" reasons, sortable Explore all. Payload `waiver_board` from `modules/waiver_board.py`, additive to Priority Adds. Basic usage (snap %, volume) is free; last-4 trend and role flags stay Pro |
| `Skeleton` set | `components/Skeleton.tsx` (+ `LoadingScreen`) | `components/Skeleton.tsx` (+ `screens/LoadingScreen.tsx`) | none (visual only) | built; see "Loading identity" |

## Accessibility (website)

Shared pieces, web only (no mobile twin; mobile has its own `accessibilityLiveRegion` and roles). Use these, never a one-off.

- **One announcer.** `LiveAnnouncer` (root layout) holds one polite and one assertive region, always mounted. `announce(message, priority)`
  (`lib/announcer.ts`) speaks a message once: the same text inside 1.2 s is dropped. Call it from an effect or a handler, never from render,
  and never per tick. `useAnnounceChange(text)` speaks only changes and skips what was on screen at first render. `Toast` and `UndoToast`
  speak through it (they mount already filled, and a live region that appears with its text is often skipped), so the toast node itself is not a
  live region. Do not put `aria-live` on a value that ticks (clocks, "Updated 5s ago"): announce the real change instead.
- **Draft rooms.** `useDraftAnnouncements` (`lib/draftAnnouncements.ts`): "You are on the clock" once, each pick once (quick AI picks are
  one message), "30 seconds left" and "10 seconds left" on your own clock only. The visible clock is not a live region.
- **Undo toast.** The countdown pauses while the pointer is over the toast or focus is inside it (it restarts with at least 3 s), Control or
  Command+Z presses Undo outside a text field, and the announcement says so. Leaving the page still commits the removal.
- **Radio groups.** `useRadioGroup(checkedIndex, { selectOnMove })` (`lib/useRadioGroup.ts`): one tab stop, Arrow, Home and End. Use
  `selectOnMove: false` when choosing has a consequence (saves, submits, closes a sheet).
- **Field errors.** `useFieldError(message)` (`lib/fieldError.ts`): spread `field` on the input (`aria-invalid`, `aria-describedby`) and
  `error` on the message element. Nothing changes visually.
- **Search.** `useSearchAnnouncement({ query, count, pending })` says "12 results." or "No results." once typing settles.
- **Toggle buttons.** Either one fixed name with `aria-pressed`, or a changing label without it, never both. A note that only lives in
  `title=` on something that cannot take focus is also put in visually hidden text (`sr-only`) or an `aria-label`.
- **Titles.** Every route has its own title: a `layout.tsx` with `pageMetadata(segment)` or `titleMetadata("...")` (`lib/pageMetadata.ts`).
- **The guard.** `node scripts/check_web_a11y.mjs` (also run by `web-next/src/lib/webA11yGuard.test.ts`) fails a route without its own
  title, a `role="radio"` without `useRadioGroup`, and `aria-pressed` on a button whose name changes. Optional deeper scan:
  `AXE_STATES=sheet` on `scripts/sim_layout_playwright/module_scan.mjs` runs axe again with the search sheet open.

## The look: Apple dark (web + app, founder decision 2026-12-27)

The previous glass, glow and gradient style read as machine-made. The look is now plain black and grey like Apple's own apps,
with a matching light version that follows the device (Account > Theme: Night, Day, Auto; Auto, following the device, is the default for
anyone who never chose, founder 2026-12-27, and the default is never stored or uploaded as a choice). Source drawing: `scratchpad/new_look/A_native_dark.png`. One palette, identical meaning on web (`globals.css`) and app
(`theme.ts`, `lib/glass.ts`), pinned by `mobile/src/lib/webTokenSync.test.ts`.

| Token (web / app) | Dark | Light |
|---|---|---|
| page `--color-bg` / `background` | `#000000` | `#f2f2f7` (Apple grouped grey) |
| card `--color-surface-primary` / `surface` | `#1c1c1e` | `#ffffff` |
| nested tile `--color-surface-raised` / `backgroundElevated` (light: `--color-surface-muted`) | `#2c2c2e` | `#e5e5ea` |
| separator `--color-border`, stronger `--color-border-strong` | `#38383a`, `#545458` | `#d1d1d6`, `#8e8e93` |
| text primary / secondary / tertiary (`--color-text-muted`) | `#ffffff`, `#aeaeb2`, `#98989f` | `#000000`, `#48484a`, `#5a5a5e` |
| the one blue: text / filled button | `#4da3ff` / `#0071e3` (white ink) | `#005fc2` / `#005fc2` (white ink) |
| green: positive and money | `#30d158` | `#1b7f37` |
| red: Delete and injuries only (`--color-danger`, `--color-injury`) | `#ff6961` | `#d70015` |
| yellow: Questionable (`--color-injury-q`) and the mid tone (`--color-action`) | `#ffd60a` | `#7a5200` |
| radius | 8 (chips, thumbs), 10 (buttons, inputs, tiles), 12 (cards, sheets); a full circle only for avatars and dots | same |
| type | the system font (`system-ui` / the platform font) and the one type ramp (Type scale section); two weights, 600 and 700 | same |

Rules:

- **Contrast is a test, not a promise.** `web-next/src/lib/contrast.test.ts` (over `globals.css`) and `mobile/src/lib/contrast.test.ts`
  (over `theme.ts`) compute WCAG ratios and fail below 4.5:1 for body text on the page, card and nested tile, and for blue, green, red
  and yellow text on the page and card, in both modes. Change a value, rerun them.
- **Gold is gone** (premium, "action" gold highlights, the Pro rim, glow rings). `--color-premium`, `premiumFill` and `onPremium` are the
  blue accent. Gold survives only where it carries meaning: the rating mid tone and player prestige tiers.
- **Cyan, violet and teal are gone as accents.** `--color-diagnostic`, `violet`, `--color-opportunity` alias the blue or the green.
  Position, tier, grade, delta and category colours keep their meaning (Colour with meaning).
- **Surfaces are solid.** `Surface` / `GlassCard`, `.glass-surface`, `.glass-nested`, `.glass-input`, sheets, the tab bar and the pill are
  flat greys with a hairline rim, no blur, no shadow, no gradient, no glow. A nested tile is the next grey step, not a second card.
- **Section headings are normal case.** No small uppercase labels (`scripts/check_caps_copy.mjs`).
- **The two switches.** Frosted glass and the animated background may come back, so each is controlled in exactly one place and
  nowhere else paints them: `lib/look.ts` (`LOOK.background`, `LOOK.surface`, a byte-identical web/app twin),
  web `--frost` in `globals.css` (the only `backdrop-filter` value any rule may use; `none` is solid) plus
  `components/AppBackground.tsx`, and the app's `lib/glass.ts`, `GlassEdges`, `GlassPanel`, `HeaderBackdrop`, `AppBackground`.
  To bring a look back, change `lib/look.ts` and those files; never a screen.
- **The guard.** `node scripts/check_look.mjs` (CI step "Apple dark look") fails any new glass (blur, backdrop-filter, BlurView), glow or
  coloured shadow (drop-shadow, a zero-offset halo, a non-black native shadow, a `glow` identifier) and gradient (CSS gradients,
  `LinearGradient`) outside the allowed files. Sites on screens not converted yet are a per-file ratchet in
  `scripts/guardrails/look_allowlist.json`: it can only go down, and in CI it is compared with the base commit so a PR cannot raise or
  add an entry. Convert the screen, then lower the number (`node scripts/check_look.mjs --write-baseline` lowers; it refuses to raise).
- **App light mode.** Every app screen and component reads `colors` from `useThemeMode()` and builds styles from it, so Day and Auto
  work everywhere. `scripts/check_app_theme.mjs` fails any new import of the static dark `colors`; the only exceptions are the ten share
  cards, which render an image to share and stay dark like web's share-card PNGs.
- **First run (group 2, redrawn 2027-01).** The first screen is a made-up "Sample lineup" (`OnboardingSamples`: Cole Hart, Miles Dorsey,
  Tate Brennan, our own helmets, labelled as a sample), one headline, one line, "Get started" and a plain "I already have an account"
  link. A beginner then sees level, team (`TeamPicker`, the same picker as Settings > Favorite team), "One game becomes your points",
  plans, then "Where do you want to start?" (Connect my league opens the existing connect card, a sub-step that is not counted in the
  progress bar; Start a practice season). An advanced person goes level, plans, connect and picks a favorite team later in Settings.
  Steps live in `lib/onboardingFlow.ts`; a place saved by an older build maps through `resumeStepAlias`. Login: Apple and Google in their
  own official button styles (`OAuthButton`, app `GoogleButton`), one title per screen, the email shown with "Change", and the age check
  still before any account is made. Nothing traps a user: Skip is on every step.
- **Today (group 2b).** Order: score strip (`TodayScoreStrip`), your matchup in large numbers (`TodayMatchupCard`, `todayBigNumbers`: live
  points with the projection under them, or the projection labelled "projected" before kickoff), one lead story (`HeroCard` with `team`: the
  header sits on the lead player's team colour from `lib/teamBlockColors.ts`, text colour computed, and `lib/teamBlockColors.test.ts`
  proves 4.5:1 for all 32 teams), then the plain lineup list (`TodayLineupList`). The strip and lineup come from `lib/todayDay.ts`, built
  only from the matchup read Today already makes (the API has no league-independent NFL slate), so no matchup, no games or a bye week means
  the slot is left out. Nothing is estimated. Names are "J. Surname", never cut with an ellipsis.
- **Team, Matchup, Lineup, Waivers (group 5a).** The shared small pieces are now plain on both platforms: `ToneBadge`, `Tag`, `PositionBadge` and `InjuryChip` are bold text in their colour (no pill, fill or border; the injury chip keeps its glyph and red or yellow), `IconTile` is a bare glyph, `ValueChip` is plain text, `ExpandPanel` has no tint, and `AccentCard` is an open block under a hairline (no card, coloured rail or glow; the `accent` and `glow` props are accepted and ignored). `.open-section` is the web class for the same hairline block. The Matchup hero is an open section with the two scores in the display size; Waivers snapshot and stash lists are one grouped list of avatar rows. Room strength bars are flat position colours.
- **Player card (group 5b).** The player page hero (`PlayerHeroPanel`) and the Quick View top (`PlayerQuickTop`, design A) show the photo, full name, "WR · helmet DET · 24", the injury chip and the rating ring; under it the three numbers (Value and rank, next game, Projected; the Fantasy Sim shows this week, rest of season, ADP), one advice sentence (one faded line at half height, whole when pulled up) and one action row (main action, Compare, "..." menu). Usage trend, tier, role, owner and tags live at the top of Overview (`PlayerQuickOverviewHead`, "+N" opens the rest). `TradePickerSheet` now runs on the shared `Sheet` (Escape closes its filter panel first). `PlayerQuickView` still uses its own shell because of its peek and full snap; moving it needs the Sheet to learn snap points first.
- **Still the old look.** The Account "OLED black" switch has no effect (the page is already black in Night). Screens and modules that
  hard-code their own gradients, glows or gold are the allowlist; later screen jobs convert them.

### Cards and number tiles (module 5, web + app)

One look, made in the shared components so every page follows:

- **Cards.** `AccentCard`, `Surface` / `GlassCard`, `CompactModule` and `ExpandHeader` are plain frosted glass, radius 20, the same rim on every side. There is NO coloured left bar any more (`AccentCard`'s `accent` is kept for old callers and only written as `data-accent`). A state the bar used to carry lives in the icon tile tint (`CompactModule` `tone`), a tag or words: the Veto calculator's hurt side now has a "Hurt most" tag, the trade verdict and the deadline card keep their coloured chip and the unread alert keeps its dot. The icon tile is 36px, radius 11 (`TILE_SIZE`, `TILE_RADIUS` in the `topicColors` twin), a tinted fill and no outline (`TILE_BORDER` is gone). Title 17px semibold (`text-title-sm`), the line under it 14px secondary at normal weight (`text-body-sm`), the chevron on the right. The one glow card per page is unchanged.
- **Number tiles.** `SnapshotTile` / `StatStrip` (web) and `MetricCard` / `DashboardStatRow` / `StatTiles` (app): the number first, 22px bold (`TILE_NUMBER_SIZE`, tight tracking, tabular figures), the 13px muted label under it in normal case, left aligned, a nested tint with no outline. A 4px bar under the number only where the caller already passes an honest `fill`. A long value shrinks (`compactValueFontSize` on web, `adjustsFontSizeToFit` in the app) and is never cut with "...". The tile glyph is no longer drawn; a risk or positive tone still colours the value.
- **Status rows on Today.** A run of quiet wide overview tiles (Waiver add, Trades, News, Lineup when it has nothing to draw) is ONE glass card (`.tile-group` web, `tileGroup` app) of rows at least 64px tall (`TILE_ROW_MIN_HEIGHT`): 36px icon tile, 17px title with its help mark, 14px line. From 768 on web the wrapper is `display: contents` and each row is its own glass tile on the bento grid again.
- **Section titles.** One style on both platforms: 20px bold, primary ink, the registry icon in the page colour on the left, an optional `count` (15px muted) on the right. `SectionHeading` and `SectionTitle` (web), `SectionHeading` and `SectionTitle` (app) all draw it; the `sentenceCase` flag is ignored. Siblings on a page share the icon rule: "Needs" on My Team, and "Your lineup", "Also today" and "More" on Today have one.

### Score cards and player rows (module 6, web + app)

ONE score card draws every fantasy matchup, web `components/ui/ScoreCard.tsx`, app `components/ScoreCard.tsx`, facts in the byte-identical twin `lib/scoreCard.ts` (`scoreCardView`, `scoreLeader`, `winBarPercent`, `scoreCardSizes`, `leadHeadline`). It is content, not a container: the page puts it in its own glass card (one glow card per page) and adds what belongs to that page under it. Used by Today's matchup card (`TodayMatchupCard`, input from `todayScoreCardInput`), the Matchup page hero before and after kickoff (`MatchupSummaryHero`, `MatchupHeroCard`), the Fantasy Sim home week card (`SimThisWeekCard`, solo and friends leagues alike) and the Fantasy Sim matchup sheet (`MatchupHeroCard`). Do not hand-build a fifth copy. `WeeklyMatchupCard` (app, League Overview) is a season-value edge, not a score, and `MatchupTicker` is the one-line stack form; neither draws the card.

- **Top line.** The week left (15px semibold), the caller's own status or time right (14px muted: "Plays 8:00 PM", "Live", "Final", "Before kickoff"). Today has no title that says who leads, so its status also carries "Leading by 5.0" / "Trailing by 5.0" (muted, never amber or red).
- **Halves.** Crest 48px at each outer edge (44 under 360), the score 34px bold tabular toward the middle (28 under 360): the leader in primary text, the other side muted, equal scores both primary. The team name (15px semibold, wraps to two lines, never cut, shrunk or covered) and the record (13px muted) sit under the crest. Crest and name are both the team-sheet tap target (`TeamNameLink` with `avatarOnly` for the crest; Sim uses `SimCrestTap` / `SimNameTap`). Width is capped (`SCORE_CARD.maxWidth`) so at 1440 the scores stay near their teams.
- **Bar and win line.** An 8px bar split at the win chance (accent for you, neutral for them), then "57% to win" in accent and, right, what the scores are ("Projected", "Live", "Final"). An undecided game shows 1 to 99, a finished one may show 0 or 100. No win chance: no bar and no number (Today says "Win chance not modeled"). With `onToggle` the bottom line is one button with a chevron (Today's details). Red is never used for losing.
- **Matchup page top.** `ScoreHeadline`: "You lead by 8.6" (22px bold; "You trail by", "Even") and the rest of the old sentence on its own 15px line ("One swap adds 8.3 projected points."). The Week and Live tags left the title row: the week and the state are the score card's top line.
- **Player by player.** `VersusRow` (web `components/ui/VersusRow.tsx`, app `components/VersusRow.tsx`, facts in `lib/versusRow.ts`): rows in ONE list with thin lines, at least 68px, avatar 40, the score 17px bold with the name 13px under it, the position (plain coloured glyph) centred, mirrored on the other side. The higher side is primary text, the lower one muted. Live or final shows the real points big and "proj 15.7" in the small line, beside the status mark. "Close" (amber) sits under the position only on rows the matchup logic marks as deciding (Sim: within one point of each other with projections on). The centre opens the row (chevron) onto the two full player cards; the face and name open the player. The legend lists only the marks that are on screen. Used by the Matchup "Lineup comparison" (every width now, the tall side-by-side cards are gone) and the Fantasy Sim matchup sheet.
- **Lineup comparison header.** The totals, win chance and per-slot bars that repeated the score card are gone. ONE quiet line stays: the margin on these lineups ("Even now"), the projected finals while games are still to play, "You lead 0 slots, trail 0" and how fresh the data is. On the web the help marks share the row with the "Suggested lineup" control, so there is no empty row above it.

### Shared pop-ups and lists (Apple dark)

One component per job, web and app twins with the same props. Do not hand-build a second one.

| Job | Web (`web-next/src/components/ui/`) | App (`mobile/src/components/`) |
| --- | --- | --- |
| Sheet (bottom sheet, centred dialog on wide screens) | `Sheet`, `PopupShell` for a hand-built shell | `Sheet` |
| Confirm dialog | `ConfirmDialog` (on `Sheet`), or `ConfirmInPlace` when the control can confirm where it stands | `useDialog().confirm({ title, message, actions })` from `DialogHost` (replaces `Alert.alert`) |
| Menu (2 to 7 actions, destructive last) | `Menu` | `Menu` (opens in the `Sheet`) |
|  | A 20px-radius list. Each item has an optional leading 20px icon from the shared set (every current menu has them), no lines between items, at least 44px tall. A destructive item goes last with ONE divider above it in the danger colour. Do not add items to add icons. | same |
| Tooltip (one or two lines) | `Tooltip` (hover, focus, tap) | `Tooltip` (tap) |
| Toast | `Toast` inside `ToastSlot`; `UndoToast` for undo | `useNotice()` (`NoticeToast`); `UndoToast` |
| Grouped settings list | `GroupedList` | `GroupedList` |

`GroupedList` rows are a label with a value, a chevron or a control (switch) on the right; a destructive row is always sorted last, centred and red.
Section headings are normal case. Avatars have a plain neutral edge (position colour lives in the monogram tint, tier colour in the prestige glow).
The `/design` page has a live "Shared pop-ups" example of each. The OLED black setting is gone (the page is already pure black).

### Segmented control, bottom bar, trade cards (Apple dark)

- **Tabs are one Apple-style segmented control**: `PillRow` and `SegmentedControl` (web), `SegmentedTabBar` and `SegmentedControl` (app). Track `--segment-track`, selected fill `--segment-selected` (app `colors.segmentTrack`, `segmentSelected`), radius `--radius-segment` 10 and `--radius-segment-inner` 8 (app `radii.segment`, `segmentInner`), neutral fill, no coloured outline. One tab row per page: a second row of choices (Waivers All/Add/Stash/Watch) is a filter `Menu` (web, `selected` marks the chosen item) or `FilterDropdownButton` (app).
- **The bottom bar is edge to edge** with a top hairline and no radius or margin (`.bottom-tab-bar`, `AppFooter`); the FD orb, its behaviour and the destinations are unchanged.
- **A trade reads You send / You get**: `TradeCompactCard` is an open section with two columns and ONE plain verdict line (the fairness label, green when it favours you, then the short facts). No fairness bar, no red verdict (a deal that favours them is grey). The analyzer verdict hero, impact figures and fact rows are open sections too.
- **Lists carry no coloured left rail**; names are `J. Surname` (`shortName`), the labels are sentence case ("Value"), the position badge is a plain coloured glyph.

Hand-built pop-ups still on the shared overlay stack but not yet moved onto `Sheet`/`PopupShell`: `PlayerQuickView` (peek and full snap), `SeasonWrapped`,
`SimGameParts` dialog, `StoryCarousel`, `AlertsDropdown` (an anchored popover), and the
account menu in `AppHeader` (its Sign out confirms in place). Move one only together with its tests.

## One look (app follows the website, branch feat/app-one-look)

The app has one system, copied from the website and built into the shared parts, not screen by screen.

- **Background.** `components/AppBackground.tsx` draws the website's own backdrop as ONE static vector picture: the base colour, six soft
  aurora ellipses and two sets of leaning field lines (recipe in `lib/appBackdrop.ts`, dark and light; worst-case text contrast is checked
  in `appBackground.test.ts`). No photo, no blur, no animation, so it costs nothing while a list scrolls and Reduce Motion has nothing to
  turn off. The website's slow drift and light sweep are left out on purpose.
- **Spacing (`theme.ts` `layout`).** Screen margin 16, gap between sections 16, padding inside a card 16, gap inside a card 12, list row at
  least 56, stat tile at least 84, button 52 (compact 44), touch target 44. `TITLE_BLOCK_GAP` (16) is the one space under a page title and its control.
- **Type.** Six roles from the one ramp (`FS`): `caption` 12, `bodySm` 14, `bodyLg` 16, `title` 20, `headline` 24 (values), `display` 34 (page titles); the other ramp steps (label 13, body 15, titleSm 17, hero 44) stay for existing uses. Weights 600 and 700.
  Numbers that line up use `tabular-nums`. Never `adjustsFontSizeToFit` in a tile or row: on iOS it can shrink text to a few points and
  moves one tile's baseline.
- **One of each.** Card = `GlassCard` (`cardSurface()` is its surface; `AnimatedCard` is only a pressable wrapper). Stat tile = `StatTiles` /
  `StatTile` / `StatTileFrame` (equal width, fixed value and label heights, so value and label sit on the same lines in a row whatever is
  inside; `statTileAlignment.test.ts`). Tag = `Tag` (the website's tinted pill, 16% of the tone, one line). Position tag = `PositionBadge`.
  Buttons = `Button` primary (filled) and secondary (outlined). Tabs = `SegmentedControl` / `SegmentedTabBar`: the selected segment is an
  accent outline with accent text, like the website. Section header = `SectionHeading`. List row = `ListRow`.
- **Team colour.** On a card header (`HeroCard`) the team colour is a block and everything on it is the ink proven against it (white or
  black, at least 4.5:1 on all 32 teams, `teamHeaderContrast.test.ts`). The player header (`PlayerHero`) is the shared card with a faint
  team-colour wash; it never puts text on the colour.
- **Player header.** Photo with ring, name, position tag, team and age, three small tiles (Player score, Value, Usage trend), then rank,
  depth chart and role as one group. Help mark and close sit inside the card on the name row. The full player page uses the same component.
- **Units.** An amount and its unit never split across lines, and a separator never starts or ends a line (`keepUnits`, `CompactModule`).
- **Guard.** `lib/oneLookGuard.test.ts` counts raw font sizes, radii above 3, paddings and margins above 2 and rival card surfaces. Files on
  its CONVERTED list must have none; every other file counts against `lib/oneLookBaseline.json`, which can only go down (the test fails when
  a count falls below the baseline: lower it with `node --experimental-strip-types src/lib/oneLookGuard.test.ts --write`).
- **Lists.** Photo, name, detail and value in fixed columns, numbers right-aligned, one hairline between rows, rows with stable props and a
  fixed minimum height so they can go into a virtualized list.

## Season Wrapped deck (web + app)

`SeasonWrappedDeck` (web `components/SeasonWrappedDeck.tsx`, app `components/SeasonWrappedDeck.tsx`) is the swipeable Season Wrapped story on the shared `StoryCarousel`. Every word and number comes from ONE shared module, `lib/wrappedDeck.ts` (`wrappedSlides(deck)`, byte-identical twin, plus `lib/wrapped.ts`); `scripts/check_wrapped_copy.mjs` fails CI if the two copies differ or any deck copy carries an em-dash. Slides: intro win ring, MVP (real Sleeper headshot through `PlayerAvatar`), best and worst weeks, rival head to head, best trade and pickup, luck gauge, rank journey, grade medal, season poster. A slide is built only when the server card and its numbers exist, so a real league (no trade, grade or playoff-path data stored) shows intro, MVP, weeks, rival, luck, journey and the poster. The deck is `Share my season` (one poster image, standard QR footer) plus `Share this card`. Motion: every duration at or under 320ms (`--motion-emphasized`), the intro ring is one 320ms draw (the mock chained 900ms), no looping glow or rotation, reduced motion shows the end state. A deck with no intro card (Draft and Watch) keeps the plain card list.

## Share cards (web + app, 2026-12-31)

The pictures people send to friends (player, trade, multi-team trade, season review, Wrapped, basketball recap on web; player, trade, compare, portfolio, recap, multi-team, sim review, Wrapped on the app) all inherit one frame: `web-next/src/lib/shareCard/frame.tsx` (`ShareFrame`, `ShareBackdrop`, `ShareFooterRow`) and `mobile/src/components/ShareCardChrome.tsx`.

- **Look.** Stadium backdrop: dark base, a teal glow top left, a soft violet glow top right and a few thin diagonal light streaks, all static. The web backdrop is rendered once per size and cached (`server.tsx`); the app draws it with `react-native-svg`. A plain small header: the lockup and a sentence-case kind label (no capitals, no wide letter spacing anywhere in a share card).
- **Footer.** "FantasyDesk" bold, "fantasydesk.app" muted under it (`BRAND_NAME`, `SHARE_DOMAIN`), the QR at the right on white. The QR keeps what it encodes and its size (84 on web story cards, 52 in the app).
- **Player card.** Team helmet upper right (`ShareHelmet` / `TeamHelmet`, never an NFL logo), partly off the edge and never under the text; photo in its tier ring at the left; name large and wrapping; "RB, age 25"; one plain row of big numbers (overall, position, rating in the usual rating colour, league value). Usage trend and season stats are plain rows. An unknown team or a free agent draws no helmet and the hero takes the spare height.
- **Trade card.** An OFFER to the person who receives it, never the sender's own grade. The title leads with the best thing they get ("Get Sam Rivers and Ty Boone"). "You get" (what the sender gives) comes first in green, "You send" is neutral and muted, and "Why it helps you" lists up to three facts that are true for them (a need the server named, an upgrade, value only when they gain it, picks). No values, verdict, edge, confidence or caution: those stay on the sender's screen. The text that travels with the picture says the same. Up to 4 rows a side then "+N more". One builder for both, the identical twins `lib/tradePitch.ts`. The public Trade Analyzer's link preview is a value check, not an offer, and keeps its numbers.
- The web cards stay under Satori's limits (every element with more than one child is `display: flex`, no `color-mix`, conic gradients or CSS filters, no blurred shadows).

## Design tokens (spacing, radius, type size, motion)

`web-next/src/lib/designTokens.ts` (byte-identical twin in `mobile/src/lib`) is the source of truth for the 4-pt spacing scale, corner radii and type sizes; durations and easings are `lib/motion.ts` (`MOTION_MS`, `EASE`). Web mirrors them in `globals.css`, the app in `theme.ts`. `scripts/check_design_tokens.mjs` fails on drift between the three and only WARNS (prints a baseline) on off-scale literals: spacing off the 4-pt grid, radii off 10/14/20/pill, durations not in `MOTION_MS`. Button has four variants (see "Buttons" below).

## UI kit (foundations, 2026-12-23): new screens use these

Apple-style cleanup, PR 1. Web `web-next/src/components/ui/kit.ts` and app `mobile/src/components/kit.ts` export the same names from one place. **New screens and new modules are built from these primitives; do not add a per-feature card, row, chip or tab control.** Existing screens migrate one at a time in later PRs, not in bulk.

| Primitive | Web | App | Notes |
| --- | --- | --- | --- |
| `Surface` | `ui/Surface` | `GlassCard` | glass fill, radius 20; `variant` (`default`, `primary` = the one glow module), `padding` (`none`, `sm`, `md`, `lg`), `onPress` (one 44 button). The app's legacy `compact` / `primary` / `radius` props still work. |
| `ListRow` | `ui/ListRow` | `ListRow` | avatar slot, title, subtitle, value (+ label) or a trailing chip, chevron, 44 min height, hairline divider. Put a list's rows in ONE `Surface padding="none"`. Player rows keep `PlayerRow` / `PlayerListRow`; `ListRow` is for everything else. `valueTone="money"` is the one green. |
| `Chip` | `ui/Chip` | `Chip` | filter chip, 44 target, selected (`aria-pressed`), disabled, focus ring. |
| `SegmentedControl` | `ui/SegmentedControl` | `SegmentedControl` | THE preferred tab control for two to four options. `Tabs` (lazy panels) and `PillRow` / `SegmentedTabBar` (long scrolling strips) stay for their own jobs; the kit re-exports `SegmentedControl` and `Tabs`. |
| `Button` | `Button` | `Button` | four plain variants, one height and radius (see "Buttons" below). |

**Waivers (PR 2, first screen on the kit)**: "More on the wire" rows are one `ListRow` (avatar, "J. Surname", position and team, the suggested bid in money green) that opens the existing `Sheet` for value, why, the cut and the actions (one primary: Add now in Sleeper for a free agent, else Player details). Explore filters by position with the `Chip` row; disclosure toggles are ghost `Button`s (mobile `Button` takes `expanded` and `testID`). Copy and helpers live in the `waiverHeroView.ts` twin.

**Player card (PR 3)**: the Quick View and Profile actions are kit `Button`s with ONE primary (the first trade action that applies: Build an offer, else Add to Trade, else Find trades; the Watchlist toggle, Open Full Profile, Compare and Share are secondary). Bio is one `Surface` of `ListRow`s on both platforms (the old tile grid and chips are gone). `Tabs` stays for the sheet because its panels render lazily and the sim adds up to six. Helpers (`bioRows`, `leagueActionLayout`) live in the `playerHeroView.ts` twin.

**Today (PR 4, on the kit)**: "Also today" rows are one `ListRow` group in one `Surface` (avatar, sentence title, kind tag and reason, whole row is the link), the "All clear" rows are plain `ListRow`s, the matchup card is a default `Surface` (the "Do this first" hero stays the one primary module), and "Open matchup" is a ghost `Button`. Swipe-left dismiss, the injury chip, the smart footer and the GM orb are untouched. Copy helpers live in the `todayHeroView.ts` twin.

**News (PR 5, on the kit)**: each day's story list is ONE `Surface` (padding none) of `PhotoRow`s on both platforms (the story row keeps its tags above the headline and its two-face avatar, which `ListRow` does not carry), the player-news list on web and the app's player filter use the same `Surface`, and "All news" on the player-filtered page is a ghost `ButtonLink`. Headlines and summaries wrap in full. The roster strip, the injury tag, the News type filter, the NFL / My league switch, the smart footer and the GM orb are untouched.

**More / Account (PR 6, on the kit)**: every settings group is ONE `Surface` (padding none) of `ListRow`s on both platforms (web `AccountContent`, app `MoreScreen`; the app's `SettingsRow` and web's `SettingsRow` are thin adapters over `ListRow`), the profile header is a default `Surface`, and the whole row is the tap target: Replay the tour, Report a problem, Help & feedback, Export my data, See everything and each Legal page are full-width rows (no bordered mini buttons or small underlined links). Switches stay the one `Toggle` as the row's trailing control, billing buttons (Manage Billing / Upgrade to Pro) stay trailing `Button`s. The theme (Night / Day / Auto), density and experience pickers, the push-category list, delete-account confirmation, smart footer and GM orb are unchanged. The app's Delete account row keeps its red trash icon; the red title was dropped because `ListRow` has no danger tone. Platform-only: Haptics, Reduced effects and Privacy mode are app-only; the web College football switch lives under Display.

**Fantasy Sim home (PR 7, on the kit)**: on both platforms the Playoff picture rows, the Trade inbox offers, the "What to do this week" steps and the dynasty strip are `ListRow`s (team crest avatar, rank and streak or give/get as the subtitle, record or expiry as the value; the whole row is the tap target), inside their existing fold. The dynasty strip is a `Surface` of one row. "Full standings", "Browse every free agent", "Open the waiver wire", "See the full feed" and Hide / Show lineups are ghost `Button`s (no small text links). Copy helpers (`simStandingRowView`, `simOfferRowView`, `simChecklistChipLabel`) live in the `simHomeView.ts` twin.

**Fantasy Sim home lower modules + Team tab (PR 8, on the kit)**: Waiver targets, Bye-week cover, Injury report, Hot and cold, the Around the league trade spotlight and the league feed lines (`SimFeedRow`) and the Season arc line are `ListRow`s on both platforms: player photo avatar (`SimFace`), "J. Surname" title, position and team plus the reason as the subtitle, the gain or last-week points as the value, the whole row opens the player. Rows with an action (a claim) add ONE `Button` under the row ("Claim J. Chase"), never a button inside the row. Hot and cold is three short lists (3 each, "See more") instead of swipeable strips. Injury chips are red (danger). Copy helpers (`simWaiverRowView`, `simByeRowView`, `simCoverRowView`, `simInjuryRowView`, `simTrendRowView`, `simSpotlightRowView`, `simFeedRowView`) live in the `simHomeView.ts` twin. Team tab: Auto-manage is a `ListRow` with the Toggle trailing, an empty lineup slot is a tappable `ListRow`, Auto-set is a `Button`. Roster player rows keep the shared accordion player row (its Move strip needs it). Still on the old rows: the hero, this-week and milestone cards, and the League and Recap tabs.

**Leagues (PR 9, on the kit)**: web `/leagues` (`PortfolioContent`), the web `LeagueSwitcherSheet`, the app My leagues screen (`HomeScreen`, `LeaguesGlanceSection`) and the app `LeagueSwitcherHeaderButton`. Each league card is ONE `Surface` (padding none) whose header is a `ListRow` (team avatar or league crest, "Team in League", record and Roster Power as the subtitle, rank chip trailing, the whole row opens the dashboard); the archive menu is its own 44px control beside the row, never inside it, and "Open X Dashboard" and "+ Add a league" are ghost `Button`s. Drafting and ESPN notes are a `Surface` of `ListRow` links. The app glance card is one `GlassCard` of full-width `ListRow`s (league, trade idea, need, news and injuries; the waiver add keeps `PhotoRow` for the player photo); the 2-up grid is gone. Both switcher sheets are one `Surface` of `ListRow`s (current league has a check and "Current league"; Connect, Fantasy Sim and the sample league are rows). Copy helper `leagueNewsRow` lives in the `leagueRowView.ts` twin. Unchanged: the Continue in hero, the Leagues / Exposure control, the evaluation lens, the archived section, the app "Your leagues" list rows (rename pencil and archive menu stay on that row), the smart footer and the GM orb.

Tokens: two font weights, `--font-weight-semibold` (600) and `--font-weight-bold` (700) on web, `fontWeights.semibold|bold` (`theme.ts`) in the app, both mirrored by `FONT_WEIGHT` in `lib/designTokens.ts` (the check fails on drift). The type floor is 12 (`TYPE_FLOOR`, equal to `caption`); new text is never smaller. Existing 600/700/800/900 literals and the remaining 9-11px sizes are migrated per screen. `scripts/check_design_tokens.mjs` also WARNS (never fails) when the count of off-scale motion durations rises above `MOTION_BASELINE`: use `var(--motion-*)` / `MOTION_MS`.

## Type scale (one ramp, web + app, design plan step 4, 2026-12-03)

ONE semantic ramp. Web reads `--text-*` in `globals.css` (`@theme static`, which also generates the Tailwind utilities); the app reads `TYPE_RAMP` / `FS` in `mobile/src/theme.ts`. The two are identical and `scripts/check_type_scale.mjs` fails on drift. **12 is the floor everywhere.**

| Step | Size / line | Web utility | App | Role |
| --- | --- | --- | --- | --- |
| caption | 12 / 16 | `text-caption` | `FS.caption` | meta, timestamps, chip and badge text |
| label | 13 / 16 | `text-label` | `FS.label` | caps eyebrows (add `uppercase tracking-[0.08em]`), tab and pill text |
| body-sm | 14 / 20 | `text-body-sm` | `FS.bodySm` | secondary body, row text |
| body | 15 / 22 | `text-body` | `FS.body` | default body |
| body-lg | 16 / 24 | `text-body-lg` | `FS.bodyLg` | reading body, inputs |
| title-sm | 17 / 22 | `text-title-sm` | `FS.titleSm` | card and row titles, section headings |
| title | 20 / 26 | `text-title` | `FS.title` | section titles |
| headline | 24 / 30 | `text-headline` | `FS.headline` | page titles |
| display | 34 / 40 | `text-display` | `FS.display` | big numerals |
| hero | 44 / 48 | `text-hero`, `.hero-numeral` (44 from 1280, the #2290 step-up) | `FS.hero` | hero numerals |

Rules: write the token, never a number (`text-[11px]`, `font-size: 0.8rem`, `fontSize: 13.5` are all blocked). Migrating a literal means the nearest step BY ROLE, never below 12 (11px and 0.6875rem became caption 12). The legacy `--font-size-*` and `--type-*-size` tokens are aliases of the ramp. The app's `typography` roles (AppText `variant`) are built from the same numbers. Remaining literals are allowlisted per file with a max count in `mobile/src/lib/typographyMinimums.test.ts` (fixed-canvas share cards, the design gallery, the progress-ring value, four 48-56pt celebration numerals); the allowlist only shrinks. Web allowlist: share-card image renderers, `global-error.tsx`, the radar-chart SVG tick. Anything wider after the 12/13 bump (chips, pills, tiles at 390) is fixed by wrapping or by trimming copy, not by shrinking type.

## Copy casing and shared copy (web + app, 2026-11-17)

- **Sentence case** for section and module headings, buttons and labels: capitalize the first word and proper nouns only
  ("Choose your plan", "What you want back"). Named product surfaces and glossary terms keep their own capitalization
  ("Playoff Odds", "Roster Power"). The uppercase look of a section title is CSS/`textTransform`, never typed into the string.
- **Copy that both clients show lives in a lib twin** and is imported by both, so it cannot drift: `simErrorCopy.ts` (Fantasy Sim load
  errors), `leagueStandings.ts` (Standings title, note, summary), `accountSections.ts` (Account section titles and order),
  `adpPresentation.ts` (rookie board title and summary chips), `rosterBasis.ts` (My Team roster order and best-ball roster).
- **Guard**: `scripts/check_copy_casing.mjs` fails when the same heading appears in web and app differing only by case. It also runs in the
  mobile test job (`mobile/src/lib/copyCasing.test.ts`). Add a lowercased name to its `ALLOW` set only for a named surface.

## Bad days (web + app, 2026-11-17)

- **Shared copy and logic**: `lib/badDayCopy.ts` (identical twin): offline, slow-load, session-ended, league-gone and 5xx sentences, `classifyErrorMessage`, `friendlyStatusMessage`, `staleNote`. Never show a bare status code.
- **One offline banner**: web `OfflineBanner` (navigator.onLine), app `OfflineBanner` (`lib/connectivity.ts`, request-inferred until NetInfo is installed). Content underneath stays usable.
- **No frozen skeleton**: `SlowLoadNote` sits inside `SkeletonRegion`: note at 8s, retry at 15s, request gives up at 30s into the shared `ErrorState`.
- **Shared ErrorState** also owns "Your session ended / Sign in again" and "This league is not available / Choose another league".
- **Stale content**: app `StaleNote` ("As of 3:42 PM") from the query cache. **No em-dashes** in UI copy (`copyDashes.test.ts`). Audit: `docs/audits/2026-11-bad-day-and-words.md`.

## Desktop width (web only, `DeskColumns`)

A page opts in with `page-shell page-shell-desk` (the app width from 1440px; below that the page is the reading width it was, because beside the sidebar there is no room to split) and wraps its content in `DeskColumns` (`web-next/src/components/ui/DeskColumns.tsx`): `main` first, `side` after it, optional `foot` row. Below 1440px the wrappers are `display: contents`, so the DOM order, spacing and size are exactly the phone layout. From 1440px they are a grid: `side="rail"` is a sticky right rail capped to the window height, `wide` a broader non-sticky column, `half` two equal columns. An empty side collapses and the main column returns to the reading width, centred. `solo="full"` lets a data table (class `desk-wide`) keep the whole width. `DeskGrid` is the same idea for cards that read in rows. The side column is always later in the DOM than the main one, so tab order equals visual order. Loading skeletons take `wide` and use the same wrappers. Pages: Waivers, Trade Hub, Trade Finder, Trade Analyzer, Trade History, Players.

Batch 2 (League Rankings, League Recaps, Portfolio, News, GM Plan, Draft Center, Player Compare, Community, Games) reuses the same helper: `DeskColumns` for main plus side (Rankings: hero and list left, Playoff Odds and the rank boards right; Games and Player Compare: result left, odds or extra stats right) and `DeskGrid` or a `desk-grid` container with `desk-span` children for card lists (Portfolio, Community, Roundup, History). A tab that is a plain list of rows (GM Plan Protected core, Draft Picks) stays one centred reading column (`desk-prose mx-auto w-full`) rather than stretching.

Batch 3 (Trade Offer, multi-team trade, Live draft room, Sim lobby, Friends league pages, Leagues states, Commissioner, Account, Prospects, Fantasy Sim forecast, Founder analytics, Basketball, Social) uses the same helpers plus two classes.

- **`desk-rows`** (on a `Surface padding="none"` that holds `ListRow`s): the rows read in two columns from 1440px, one hairline per column (a lobby list, a chat list). Use it for a long list of rows of equal height.
- **`desk-masonry`** (on a flex-column container): from 1440px the children flow in two gapless columns, top to bottom then left to right, so DOM order is reading order. A child with `desk-span` takes the full width. Use it for cards of different heights where the order is only loosely a ranking (offers, founder sections).
- **Columns, not rows, when heights differ.** A row grid (`DeskGrid`) makes every card in a row as tall as the tallest, so a short card leaves a hole under it. When the cards differ in height (a short "Who can join" next to a tall "Your league"), split them into two `DeskColumns` (`sideSize="half"`) that each stack with no gap, and keep the DOM order the phone has (first cards in `main`, the rest in `side`). Use `DeskGrid` only for cards of about the same height (trade cards, league cards, prospect rows).
- A page's loading, empty and error states use the same shell class (`page-shell-desk`) and the `LoadingScreen` `wide` (or `app`) flag, so nothing jumps.
- `EmptyState centered` centres its button and children too (a `Button` has `self-start`, which beats the column's centring).

## Loading identity

Every loading state is a content-shaped skeleton from ONE set, never a splash, a spinner on an empty screen or a "Loading..." line.
Web `components/Skeleton.tsx`, app `components/Skeleton.tsx` (same names, same silhouettes). Shimmer is the glass-token gradient
(`.pqv-skeleton-line`, app: opacity pulse), stopped under `prefers-reduced-motion` / OS Reduce Motion.

- **Primitives**: `SkeletonBlock`, `SkeletonAvatar` (density tier sizes), `SkeletonHeader`, `SkeletonHero`, `SkeletonTabs`, `SkeletonModule`,
  `SkeletonPlayerRow(s)`, `SkeletonTradeCard`, `SkeletonStatusHeader`; plus `SkeletonText` / `SkeletonList` (a small region that names
  itself once) and `SkeletonPage` (`layout`: `dashboard` | `list` | `cards` | `detail`, `family` for the tab strip).
- **Templates own their loading state**: `CompactModule loading`, `PlayerAccordionRowSkeleton`, `TradeCompactCardSkeleton`,
  `StatusHeaderSkeleton`, `PageTabBarSkeleton` (app: `SegmentedTabBarSkeleton`). A page that is loading shows the silhouette of the page
  it will become, so nothing jumps when the data lands. The family tab strip skeleton is hidden on phones, like the real strip (its tabs live in the bottom pill).
- **Pages**: `LoadingScreen label layout family` (web and app) replaces the old branded splash and `BrandedSpinner`. `label` is the page name and
  becomes the single screen-reader status ("Loading Players"). Inline regions use `SkeletonText` / `SkeletonList`.
- **Allowed spinners**: only inline busy states of an action (a button, a row's trailing control). The guard
  `scripts/check_skeleton_identity.mjs` (run by both `npm test`s) fails on visible "Loading..."-style text, a bare app `ActivityIndicator`
  outside its allowlist, `BrandedSpinner` and `<LoadingScreen status=...>`. Add to its allowlist only with a reason.
- **Sample league** (`/sample-league`, app `SampleLeagueScreen`) uses the shipped stack: Roster is a `CompactModule` of `PlayerAccordionRow`s, Top moves a
  `StatusHeader` + `CompactModule`s, Trade a `TradeCompactCard`; every player has the shared avatar slot (fictional players show initials).

## Sheet

Open height (2026-11-14): every bottom sheet on a phone opens between 56% and 80% of the screen (web `.pqv-modal` in the 480px query, app `sheetHeight` in `mobile/src/theme.ts`), so it never opens up under the page header and does not jump while content loads. Tags in dense list rows live in the open tile (they wrap), never ellipsized (see "Never ellipsize, never clip").

Pop-up chrome (module 4, 2027-01): the title is 20px bold (`--text-title` / `FS.title`), the description under it 15px in the secondary text
colour (`--color-text-secondary` / `colors.textSecondary`), and the round 44px X is level with the title line (the title line is 44px tall
and centred) and never over the words. Choices in a picker list (`PickerSheet`) are at least 52px tall. The player pop-up header (v3) keeps
its own layout; only its X lines up with the same chrome. One `SheetHeader` draws all of this for `Sheet`, `FilterSheet` and `PickerSheet`.

One bottom sheet on a phone and a centred dialog from 768px up. Replaces the hand-rolled copies of
`.pqv-backdrop` + `.pqv-modal` + `SheetHandle` + `useSheetDragDismiss`.

```tsx
import { Sheet } from "@/components/ui/Sheet";

<Sheet open={open} onClose={() => setOpen(false)} title="Filters" description="Optional one line" footer={<Button>Apply</Button>}>
  {/* body scrolls; footer is sticky and clears the home indicator */}
</Sheet>
```

Behaviour (web): portaled to `<body>`, `role="dialog" aria-modal aria-labelledby`, focus moves in on
open and **returns to the trigger on close**, Tab is trapped, Escape and a backdrop press close, body
scroll is locked (reference counted), safe-area aware, swipe-down to dismiss on touch (reuses
`useSheetDragDismiss`), `size` is `sm | md | lg` (desktop width only), near-opaque glass so dense
screens underneath never bleed through, rise animation off under reduced motion. The sheet stops
key events so a dialog underneath it (the Player Quick View) never reacts to them.

**Overlay rule (superseded detail below: see "Overlays"): sheets never stack.** Opening a second sheet hides the first (it stays mounted, so
its state survives) and closing the second brings the first back. The rule lives in
`lib/sheetStack.ts` and is shared with mobile. On mobile a hidden sheet's children are unmounted by
React Native's `Modal`, so keep anything that must survive in the caller's state.

Mobile: `<Sheet open onClose title ... />` wraps the existing `SheetModal` / `SwipeDismissCard` /
`SheetScrollView` (which own the gesture), so the swipe thresholds are unchanged.

Swipe-to-dismiss: see "Gestures" below (one shared state machine, web hook + app hook). Every web pop-up shell
(`Sheet`, `PlayerQuickView`, `SimSheet`, `ManagerProfileSheet`, Matchup `SwapSheet`, `TradePickerSheet`,
`PercentileExplorerSheet`, `AlertsDropdown`, checkout, `PopupShell`, GM orb) and the weekly recap `StoryCarousel` use
`useSheetDragDismiss`; every app pop-up uses `SwipeDismissCard` / `useSheetDismissGesture`. New shells must use the
hook (a handle without the hook is the bug this rule exists for). The PQV has bespoke chrome, so it stays a
hand-rolled shell around the same hook until a design pass decides what becomes a `Sheet` prop.

## Gestures (swipe down to dismiss, snap points)

ONE implementation of drag-to-dismiss on both platforms. The pure rules and a state machine live in the twin
`lib/sheetGesture.ts` (web `web-next/src/lib`, app `mobile/src/lib`, the app copy only adds the `'worklet'`
directive; both run the same `sheetGesture.test.ts` cases, including simulated touch sequences). The web hook
`lib/useSheetDragDismiss.ts` and the app `useSheetDismissGesture` (`SwipeDismissSheet.tsx`) only wire events to it.

- **Start zones**: the handle always drags. Anywhere else a drag starts only when the pull is downward AND every
  scroll area under the finger was at its top when the touch BEGAN (1px tolerance for fractional scroll offsets).
  Scrolling content back up to the top and carrying on never turns into a dismiss.
- **Axis lock**: past an 8px slop a clearly vertical pull (1.25x the horizontal travel) claims the gesture;
  horizontal swipes (tab strips, chip rows, carousels) and diagonals that never resolve (24px) stay with the page.
- **Follow + resistance**: the surface follows the finger 1:1 (from where the drag was claimed, no jump), then
  rubber-bands past the dismiss distance and when pulled above its top. Web writes `transform` straight to the
  element: no React render per touchmove (re-rendering the PQV 60 times a second was the stutter).
- **Release**: dismiss when pulled past a quarter of the sheet (80-160px) OR flicked down at >= 0.55px/ms and >= 40px.
  Velocity is averaged over the last 100ms (one jittery sample used to close a sheet pulled 24px), is 0 after a 100ms
  rest, and a release moving back up never dismisses. Otherwise it springs back / settles on a snap point.
- **Snap points** (the peek sheet): `useSheetDragDismiss({ snapPoints: [0.5, 1], snap, onSnapChange })` (fractions of
  the sheet that stay visible; `snapTo(f)` from code). The sheet is laid out full height and translated to its rest
  offset. Down from the lowest point dismisses; a flick from full lands on the peek first; below full a pull up from
  anywhere expands (the content is not scrollable until full). Pure side: `sheetStops`, `resolveSheetRelease`.
- **Profiles (2026-11-14)**: every threshold above is one named bundle, `SheetGestureProfile` in `lib/sheetGesture.ts`, passed as
  `profile` (web `useSheetDragDismiss({ profile })`, app `useSheetDismissGesture({ profile })`; default `SHEET_PROFILE` = exactly the rules above, so
  nothing else changed). `STORY_PROFILE` is the forgiving one the full-screen recap story uses: **12px slop**, no diagonal dead zone
  (a pull at least as vertical as horizontal is claimed; more sideways stays a page swipe), release at **12% of the height clamped to
  56-100px** (counted from where the pull was claimed, so ~110px of finger travel on a phone), flick **>= 0.4px/ms over >= 32px**, and 0.15px/ms of upward
  jitter at lift-off still counts as rest (a real pull back up still cancels). Why a profile and not looser global constants: a sheet shares its
  surface with scroll areas, tab strips and chip rows, where a loose lock steals scrolls; the story has no scrolling content, so it can afford to be
  forgiving. Tests: `lib/storyGesture.test.ts` (both trees) runs seeded noisy trials: sloppy slow pulls with diagonal drift and jitter and quick flicks
  must dismiss; jitter, short pulls, pulls brought back up, horizontal swipes and upward pulls must not.
- **Story effect**: `effect: "story"` (full-screen card): translate + scale to 0.9 + fade to 0.45 with the pull. Web adds `touch-action: none` and
  `overscroll-behavior: contain` on `.ui-story` (the whole card is the drag surface; horizontal page swipes and tap zones run on pointer events, which
  keep firing under `touch-action: none`).
- **Dismissal path**: `onDismiss` must close like the X. The story passes `overlay.closeAll` so the overlay stack pops
  its history entry. Under reduced motion it still follows the finger and closes, with no slide-out or spring.
- Opt a region out with `data-sheet-no-drag`. Touch only (mouse/keyboard keep X, Esc, backdrop).
- Check: `scripts/sim_layout_playwright/sheet_drag.mjs` (sheets, real CDP touches) and `story_swipe.mjs` (the weekly recap story at 390px with 3 queued
  recaps: a sloppy diagonal pull and a flick close the whole flow, 14px of jitter and a sideways swipe do not, "Next round" advances, the X and a swipe on the
  second recap close everything). `presence_toast.mjs` shows the notice entering, auto-dismissing and leaving.

## StoryCarousel

A full-screen, story-style carousel for "moments": one glanceable page at a time, the way a story or a
recap reads. Web `components/ui/StoryCarousel.tsx`, app `components/StoryCarousel.tsx`; the pure logic
(page index, tap zones, swipes, keys) is the byte-identical twin `lib/storyCarousel.ts`.

```tsx
import { StoryCarousel, type StoryPage } from "@/components/ui/StoryCarousel";

const pages: StoryPage[] = [
  { key: "result", label: "Result", content: <Hero .../> },
  { key: "next", label: "Next week", content: <Next .../>, footer: <Button onClick={done}>Back to your team</Button> },
];
<StoryCarousel title="Week 4 recap" pages={pages} onClose={done} />
```

- **A page is glanceable**: a hero number plus at most three supporting items, no scrolling. Put the
  selection logic (which pages exist, what goes on each) in a pure `lib/` module with tests, like
  `lib/simRecapStory.ts` (`STORY_ITEMS = 3`). Pages with nothing to say are dropped, not shown empty.
- **Navigation**: swipe, tap the left 30% (back) or the rest (forward), arrow keys / PageUp / PageDown,
  the page-progress segments (tap one to jump), desktop arrow buttons. Taps on a button, link or
  anything marked `data-story-interactive` never flip the page. The last page has no forward action:
  its `footer` is the finish CTA.
- **Close vs advance (never the same handler)**: `onClose` is DISMISS only: the X, a swipe down, Escape / Back (web and app). It must always leave the
  whole story and, for the weekly recap, the whole queued flow. Advancing to the next queued recap belongs to the page's own `footer` button ("Next round").
  `SimWeekRecapStory` gets both from `simRecapStoryActions(last, { onNext, onClose })` (`lib/simRecapStory.ts`, tested on both platforms): `dismiss` is always
  `onClose`, `finish` is `onNext` until the last recap. (Before 2026-11-14 the carousel got `last ? onClose : onNext`, so every swipe-down just showed the
  next recap.) The carousel uses `STORY_PROFILE` (see "Gestures").
- **Close and the overlay rule**: it registers with THE overlay stack (`useOverlay` on web, `overlayStack` in the
  app; see "Overlays"), so only one pop-up is ever on screen: a player card (PQV) opened from a page REPLACES the
  story (it stays mounted/hidden with its page) and its "‹ Back to ..." returns to the same page. The X (top right)
  closes everything; Escape and the phone/browser Back go back one step. The stack owns the scroll lock, history and
  z-index: the carousel sets none of them. Swiping down out of it works like every sheet (see "Gestures"): the whole
  card follows the finger, shrinks and fades, and closes via `overlay.closeAll` (same as the X); horizontal swipes and tap
  zones are unchanged.
- **Look and motion**: glass over the page background, safe-area padding on all sides, a 240ms slide
  between pages that is off under `prefers-reduced-motion` (app: `useReducedMotion`), no horizontal
  overflow (every column is `min-w-0`).
- **Reuse**: a story is `{ title, pages[], onClose }`. First user: the Fantasy Sim weekly recap
  (`SimRecapStory`: Result, Matchup breakdown, Injuries and lineup, Around the league, Season complete (final week only), Next week; a
  "Full details" button opens the classic recap).
- **Recap page anatomy** (web `ui-recap*` classes in `ui.css`, app `HeroZone`): a hero zone that fills the top of the screen (min 34dvh, centered, a
  one-shot accent glow `HERO_GLOW`, never looping), then at most three supporting rows. Result: team avatars both sides, score with `CountUp`, tone glow,
  best/worst as `SimPlayerLine` rows (avatar, position badge, OVR gauge). Playoffs and the championship: trophy mark (`TrophyIcon`), headline from
  `simRecapOutcome` (Advancing / Eliminated / Playoff bye / Runner-up / Champions), `Confetti` only for the title and never under reduced motion.
  Matchup: efficiency ring, position-coloured chips (`positionColorVar`), top starters with OVR. Injuries: ONE marker per player (the OUT chip; the trailing text is
  only the duration). Season: champion crowned, your finish, awards the standings can back up. All variant logic is pure and tested in `lib/simRecapStory.ts`. Meant for the season recap, draft recap and offseason
  review next; those are not built yet.
## Page settles together

A page shows ONE skeleton of its own shape until every source that draws the top of it has answered, then everything appears at once with one fade. Modules never arrive one at a time and push each other around (measured layout shift on a phone before: Account .65, Fantasy Sim home .35 to .41, League Rankings .29, Draft .16, Your leagues .25; now under .05 on every page at 390 and 1440).

- **The piece**: web `components/SettleGate.tsx` (`SettleGate`, `SettleSlot`) over `lib/settle.ts` + `lib/useSettle.ts` (byte-identical twins with the app); app `components/SettleGate.tsx` (`SettleGate`, `SettleReveal`, `SettleSlot`). `skeleton` is the page's own silhouette from `Skeleton.tsx` (it carries the one screen-reader status); `children` are mounted behind it (display none, no remount on reveal) so they fetch and report.
- **Sources**: `ownAnswered` for the reads the page owns; a module that fetches for itself calls `useSettleSource(answered)` (data, empty and failed all count as answered; a failed module keeps its own Try again). Screens whose reads are all hooks (React Query in the app) call `useSettleGate(answered)` and wrap the result in `SettleReveal`.
- **Deadline**: `SETTLE_DEADLINE_MS` = 2000. Between the 1.5 s "slow" and 2.5 s "broken" lines: a normal connection answers every source inside it, and one slow source never holds a page that is otherwise ready. What is still out keeps a reserved slot (`SettleSlot`, or a held tile / hero of the right height) so nothing under it moves when it lands.
- **Presence decided before the reveal**: a module that turns out empty is decided before the page shows, so it cannot collapse something already on screen. A thing only found out last (a league that failed to load) sits below the list.
- **Motion**: one `.content-reveal` fade (180 ms, opacity only; app: `MOTION_MS.fast`), none under reduced motion, none when the page was ready before the first paint. Going back to a page: the web request layer already serves the four league tabs stale-while-revalidate (`lib/requestCache.ts`) and the app's persisted React Query cache has the last content at once, so a revisit is ready at the first render and shows without a skeleton or fade. Nothing new is stored.
- **First frame**: a browser with a saved sign-in carries `<html data-session-hint>` (boot script, `lib/sessionHint.ts`), so the side-menu room, the phone header height, the bottom-bar tab handover and a page-owned header are right from the first paint instead of changing when the session answers.
- **Guard**: `scripts/check_settled_pages.mjs` (run by both `npm test`s) fails when a settled page loses its gate, a waited-for module stops reporting, or the rules are re-implemented outside `lib/settle.ts`. Add a page to its `SETTLED` list when it gets a gate.

## Motion

One motion vocabulary for web and app (coridian_: "I do like the animations, more of that wherever it's fitting"):
pure tokens and rules in `lib/motion.ts` (byte-identical twin), web CSS variables + classes in `globals.css`
("Motion library"), hooks in `lib/useMotion.ts`, components in `components/Motion.tsx` (app: `lib/useMotion.ts`,
`components/Motion.tsx` on Animated/native driver).

- **Durations**: `instant` 120, `fast` 180, `base` 240, `slow` 300ms (`MOTION_MS`, `--motion-*`). A count-up is the one
  deliberate longer one (450ms). Easings: `--ease-out` (entrances), `--ease-in-out` (sweeps), `--ease-in` (exits).
- **Rules**: opacity and transform only (the one exception is the hero OVR ring fill: a single custom property on md/lg
  rings, never in lists); no layout shift (a block waits invisible but in place); nothing animates a list over 24
  rows (`shouldAnimateList`, `MAX_ANIMATED_ROWS`); staggers add at most 240ms in total however many items
  (`staggerDelay`); entrances play when a block scrolls into view (`useInView`, an IntersectionObserver that disconnects),
  not all at page load.
- **Reduced motion is one switch**: `useReducedMotion()` (web: `prefers-reduced-motion`, live; app: OS Reduce Motion,
  live) plus a CSS `@media (prefers-reduced-motion: reduce)` block for every class. Under it nothing moves: content is
  simply there, counts show their final value, the score flash stays as a shorter colour change, confetti is not rendered.
- **Pieces**: `MotionIn` (entrance + stagger), `CountUp` (number counts up the first time it appears), `TickNumber`
  (follows changes: green flash up, red down), `PulseOnIncrease` (badge/bell pulse when a count goes up),
  `.motion-sweep` (advance-week light band across a block), `Confetti` (title only), `.enter-rise` / `.enter-pop` /
  `.sim-row-drafted` (existing: results landing, a drafted/claimed row sliding away), skeleton shimmer, Tabs slide, toast.
- **Where it is applied**: Scores cards (stagger, count-up, week sweep), recap hero score (count-up) and title confetti, trade
  offers (capped stagger in, verdict pop), tab count badges (pulse), hero OVR rings (fill), TickNumber everywhere it is used.
- **The ONE press feedback**: `PRESS` in `lib/motion.ts` (3% shrink, slight fade, 120ms; reduced motion keeps only the fade). Web: a single
  zero-specificity rule in `globals.css` ("Press feedback") covers every `button`, `[role=button|tab|menuitem]`, `summary`, `a[href]` and `[data-press]`;
  opt out with `data-no-press` only where a control animates itself. App: `components/PressableScale` is THE tappable (drop-in for
  `TouchableOpacity`; do not use `activeOpacity` or a hand-rolled `pressed` style). `AnimatedCard` already matches (.97 spring).
- **Transitions by surface**: `TRANSITION_MS` (page 240, sheet 300, tab 180, toast 240, list 180, press 120). **Success pulse**: `.motion-success` /
  `SUCCESS_PULSE` for a saved/added/claimed confirmation, `PulseOnIncrease` for counts. **Count-up**: `CountUp`. **Hero glow**: `HERO_GLOW`.
- **Appear / disappear**: `Presence` (see "Presence"): the one exception to "opacity and transform only" is its `collapse` variant's measured height.
- **Tokens (design audit step 2)**: durations `--motion-instant` 120 / `--motion-standard` 180 / `--motion-base` 240 / `--motion-emphasized` 320, easings `--ease-standard` (between two on-screen states), `--ease-out` (entrances, the sheet and tab curve), `--ease-emphasized` (hero landings), `--ease-exit`; `--motion-rise` 6px. Same numbers in `lib/motion.ts` (`MOTION_MS`, `EASE`).
- **Sheet (web)**: `ui/Sheet` keeps itself mounted through a 180ms exit (`usePresence`), so it slides/fades out instead of vanishing: bottom sheet on a phone, centred dialog 768-1023, side sheet docked right from 1024; the scrim fades on its own layer. Scroll lock and history are released the moment it starts closing (they live in `OverlayRuntime`), a swipe-dismiss skips the exit. Tab / route content rises 6px and fades (`.route-fade`, `PresenceSwap`, `.content-in`); `CompactModule` / `Collapse` animate a measured height; a loaded `CompactModule` fades in over its skeleton (`.content-reveal`); tappable cards and rows (`data-press="card"`) press to .98 with a highlight; the Today hero scores and win % tween with `TickNumber`.
- **Haptics (app)**: through the shared components, never per screen and never on scroll. `PressableScale` plays a selection tick for tab / radio / switch / toggle roles (`lib/pressHaptics.ts`) and takes a `haptic` prop; `Button` plays a light impact on primary and danger, override with `haptic`; `SuccessCheck` plays success; `CompactModule` / `ExpandRow` toggles play a selection tick. All go through `lib/haptic.ts`, which honors Settings > Haptics (default on).
- **Adding motion**: use a class/hook above, never a new keyframe with its own duration; check the reduced-motion test
  (`components/Motion.test.tsx`) still describes your component's behaviour, and keep it off long lists.

## Motion spec

The rules every animation follows (web and app). The numbers live in `lib/motion.ts` (byte-identical twin); this is the contract, the audit behind it is `docs/audits/2026-11-motion-audit.md`.

- **Roles and durations** (`MOTION_ROLE`, no new numbers): **micro** 120ms (press, hover, a chip appearing), **standard** 180ms (a state change, a tab, a row sliding), **emphasized** 300ms (an entrance, a progress fill, a landing). `base` 240ms stays for page/sheet/toast surfaces (`TRANSITION_MS`). A count-up is the one longer exception (450ms). Nothing above 300ms except count-up, one-shot hero glows (600ms) and the ambient loops listed under "Where NOT to animate".
- **Easing**: entrances `ease-out` (`--ease-out`), exits `ease-in`, moving between two on-screen states `ease-in-out`. Never `linear` for movement (only for opacity-only fades and shimmer). **App springs** (`SPRING`, Animated.spring on the native driver): `press` (tight, no overshoot worth seeing), `settle` (a check or card landing), `sheet` (the softer drop). Web does not spring.
- **Allowed properties**: `transform` and `opacity` only, so every animation runs on the compositor. Layout properties (`width`, `height`, `top`, `left`, margins, `max-height`) are never transitioned: a progress bar is `ProgressFill` (`scaleX`), a reorder is `useFlipList` / `ReorderRow` (FLIP translate), a moving marker is `translate`. The one sanctioned exception is `Presence`'s measured-height collapse and the PQV sheet snap. `scripts/check_motion_usage.mjs` fails on a new layout-property `transition` or an app `useNativeDriver: false` outside its reasoned allowlist.
- **Stagger**: `staggerDelay` (40ms step, 240ms total cap, however many items); lists over 24 rows (`MAX_ANIMATED_ROWS`) do not animate rows at all.
- **Reduced motion** (`useReducedMotion`; CSS `@media (prefers-reduced-motion: reduce)` for every class): nothing moves. State changes still happen instantly; counts show the final value; a progress fill is its final width; a rank chip appears without sliding; the success check is drawn; FLIP does nothing; a colour/opacity flash may stay as a shorter colour change. Never gate information behind an animation.
- **Performance rules**: compositor-only; at most `MAX_CONCURRENT_TWEENS` (12) JS-driven per-frame tweens at once (`acquireTween`; past the cap the value just changes); at most `MAX_FLIP_ROWS` (24) rows reorder; `will-change` only on a progress fill, never on lists; no animation inside a virtualised/long list; entrances run on scroll-into-view, not all at page load; no `backdrop-filter` animating. Measure with `scripts/perf/phone_perf.mjs` (4x CPU) before and after a change that adds a loop or a per-frame tween.
- **Where NOT to animate**: dense data tables and lists over 24 rows; anything the user is mid-gesture on (a dragged sheet follows the finger, no easing); content that must be read the instant it appears (errors, the one primary action's label); first render of a number (it just shows); background refreshes that change nothing visible; the ambient loops are limited to the page background field, the prestige glow and the skeleton shimmer (all compositor-only, all stopped under reduced motion).
- **Primitives (use these, do not hand-roll)**: `MotionIn` (entrance), `Presence`/`Collapse`/`PresenceList`/`PresenceSwap` (appear/disappear/swap), `CountUp` (first appearance) and `TickNumber` (follows changes, flashes up/down), `PulseOnIncrease` (badge), `ProgressFill` (bars), `RankChip` + `useFlipList` / `ReorderRow` (standings and any reordered list), `SuccessCheck` (a claim/trade/save landed; `SimNotice` uses it for every success notice), press feedback (`PRESS`), skeletons ("Loading identity").

## Presence (appear / disappear / collapse: one primitive)

Nothing pops. Anything that appears or disappears (a toast, a banner, an expander body, a list row, a pill layer, a swapped body) goes through ONE
primitive instead of `cond && <X />` (coridian_: smooth, universal, web + app). Pure rules in the byte-identical twin `lib/presence.ts` (durations clamped to
120-300ms, defaults enter 240 / exit 180, reduced motion = 0, the `exited / entering / entered / exiting` phase machine, frames per variant, the keep-while-leaving
merge for list rows); the hook `lib/usePresence.ts` (mirrored twin); web `components/ui/Presence.tsx`, app `components/Presence.tsx`.

```tsx
<Presence show={!!notice} variant="rise">{notice ? <Banner .../> : null}</Presence>   // mounts, enters; on hide exits, THEN unmounts
<Collapse open={open} id={bodyId}>{body}</Collapse>                                  // expander body: measured height + opacity
<PresenceList items={rows} getKey={(r) => r.id} render={(r) => <Row {...r} />} />    // rows added / removed
<PresenceSwap swapKey={tab}>{tabBody}</PresenceSwap>                                  // sheet / stepper body swap: old out, new in
const p = usePresence(show)                                                           // the hook, when the element carries its own layout (the pill layer)
```

- **Variants**: `fade`, `rise` (+ 8px lift: toasts, banners), `pop` (+ scale .94), `collapse` (measured height + opacity: written as inline px by the
  component, `auto` at rest so popovers and focus rings are never clipped). Opacity, transform and that one measured height only.
- **Keeps the last children while leaving**, so the caller can render `null` the moment the state flips; `onExited` fires once after unmount.
  Re-showing mid-exit reverses without a remount. Present on first render = simply there unless `appear`; rows added later enter.
- **Lists** past 24 rows (`MAX_PRESENCE_ROWS`) do not animate: a removed row is gone at once.
- **Reduced motion**: both durations are 0, so it appears / disappears at once (no phase, no timer). Web also has the `prefers-reduced-motion` CSS block;
  app reads `useReducedMotion`.
- **Short messages (module 4):** a rounded pill (999px) with a check for success (an error keeps its own info glyph and never a check), the
  action (Undo) in the accent colour on the right. Long text wraps and the toast then takes a 20px radius instead of a bulging capsule
  (`useToastWrapped` on web, `onTextLayout` in the app). Timings, hover/focus pause and screen-reader announcements are unchanged.
- **Toasts**: `ToastSlot` (`ui/UndoToast`, app twin) is the fixed, centred slot every toast rises into; the toast inside is plain. A transformed
  wrapper becomes the containing block of `position: fixed` children, so the fixed class lives on the slot itself.
  `SimNotice` is always mounted with an empty message as its hidden state: "Trade completed" grows in, auto-dismisses after ~4s (`noticeDismissMs`), and
  collapses away.
- **Migrated** (web + app twins): `UndoToast` (`ToastSlot`) and `SimNotice`; the SimRealism and free-preview banners (dismissed / Pro = collapse away);
  expander bodies in `CompactModule`, `PlayerAccordionRow`, `Collapsible`, `RecapCard`, `TradeCompactCard`, the `ModuleTemplates` stat strip, `PlayerCardKit`
  detail, `SuggestedDrop` (3), the waiver recommendation, pick groups, commissioner evidence, the live-draft evaluator and score breakdown, the live feed,
  multi-team result rows, portfolio exposure, trade offer rows, achievements, matchup slot rows, career season rows and My Team analysis rows; list rows
  that are added / removed (`TradeScale` assets, GM Plan "Watching" targets via `PresenceList`, with the undo toast); the pill's page layer
  (`usePillContextLayer` + `PillContextLayer` web, `BottomPill` app: the segment slides out while the global tabs return); and the Fantasy Sim League
  view swap (`PresenceSwap`). Sheet tab panels (`Tabs`) already slide the incoming panel in with a minimum height, so they were left as they are.
  Not migrated on purpose (allowlist, with reasons, in `scripts/check_presence_usage.mjs`): popovers and dropdowns anchored to a trigger (a transformed
  wrapper would re-anchor them), sheet / modal mounts (the shell animates itself), and `ConfirmInPlace` (its own panel).
- **Guard**: `scripts/check_presence_usage.mjs` (run by `lib/presenceScan.test.ts` in web-next and the app's `lib/presenceScan.test.ts`) fails on a NEW
  hand-rolled expander body (`{open ? (`, `{expanded && <`, `{showWhy ? <` ...) or a stray `LayoutAnimation.configureNext` outside its allowlist; new
  expanders use `Collapse`. The allowlist only shrinks.
- Old one-offs (`.row-expand`, `.module-expand`, the app's LayoutAnimation toggles in `PlayerAccordionRow` / `CompactModule`) are gone;
  `animateRowExpand` stays for the Move strip, the fairness meter and the trade tweak toggle. `.scale-collapse` (trade scale "+" tile) is the same idea
  with its own CSS and stays until that tile is moved.
- Tests: `lib/presence.test.ts` (both trees: durations clamped 120-300, reduced motion, phase machine, frames, list merge), `ui/Presence.test.tsx`
  (enter / exit-then-unmount, appear, reversal, reduced motion, measured collapse height, list add / remove, swap), `ui/CompactModule.test.tsx`
  ("Trade completed" auto-dismisses at ~4s then exits and unmounts).

## ConfirmInPlace

A destructive control that confirms **where it stands**. First tap morphs it in place (same
footprint, nothing below moves), second tap acts.

```tsx
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";

// Quick, low-regret: the label changes to "Tap again to confirm"; reverts after 4 s.
<ConfirmInPlace label="Sign out" buttonVariant="secondary" onConfirm={signOut} />

// Loses data: the control is replaced in place by "Delete this game? [Delete] [Keep]".
<ConfirmInPlace variant="button" mode="ask" label="Delete game" prompt="Delete this game?" confirmLabel="Delete" onConfirm={deleteGame} />

// Icon-only trash in a list row; the panel covers the whole row at the row's own height.
<div className="relative flex items-stretch gap-2">
  <Card className="flex-1" />
  <ConfirmInPlace variant="icon" overlay="parent" label={`Delete ${name}`} prompt="Delete this game? It can't be undone." confirmLabel="Delete" onConfirm={() => remove(id)} />
</div>
```

Props: `variant` (`button | icon | row`), `mode` (`tap-again | ask | sheet`, default tap-again for `button`,
ask for `icon`/`row`), `label`, `prompt`, `confirmLabel`, `keepLabel`, `onConfirm`, `errorText`,
`disabled`, `buttonVariant`, `size`, `icon`, `overlay` (`self | parent`, web), `plain` +
`triggerClassName`/`triggerStyle`/`triggerRole` (web: keep a text link or menu-item look).

- **States:** idle, armed, busy (the confirm button shows the spinner, Keep is disabled, the
  request is never cancelled), error ("That did not work. Try again." with Retry / Cancel).
  `onConfirm` may return a promise; throw, reject or return `false` to show the error state.
  The state machine and the announcement copy are the lib twin `lib/confirmInPlace.ts`.
- **Same footprint:** tap-again keeps both labels in one grid cell (the width is the wider of the
  two); ask mode hides the trigger with `visibility` and paints the panel over it. A `self` panel
  grows toward whichever side has room, so a control near a screen edge never pushes its question
  off-screen. A thin countdown bar shows the 4 s revert (hidden under reduced motion).
- **a11y:** the trigger carries `aria-expanded` while armed; a polite live region announces the
  question, "Working" and errors; focus lands on the safe choice (Keep) in ask mode and returns to
  the trigger on cancel; Escape and a press outside cancel; the destructive button is never the first
  focus target.
- **Sheet mode (`mode="sheet"`, module 4):** for big, permanent actions. The control opens a bottom pop-up on the shared `Sheet` (a centred
  dialog from 1024px on web): the prompt's question is the title, the rest of the prompt is the one plain sentence of consequence (the
  copy is cut from the existing `prompt` at the first `?`, `splitConfirmPrompt`, so no words change), then a full-width destructive button
  (`confirmLabel`) and a full-width quiet Keep button (`keepLabel`, "Keep it" or "Stay"). `details` puts extra content (notes, a link) between the
  sentence and the buttons. Focus lands on the safe button and returns to the opener; Escape, Back and the scrim cancel; a second tap in the
  same frame never runs the action twice; busy shows on the destructive button and disables Keep; an error keeps the pop-up open with the
  words, "Try again" and "Cancel". No timer reverts it. Opened from inside another `Sheet` it is the newer pop-up (web: "Back to <first>",
  the first keeps its state; app: a layer of the host Modal, `lib/nestedLayers.ts`). It works with `variant="icon"` and `renderTrigger` (a row menu's Delete).
  Used for: delete a league, leave a league (friends league, lobby, Gauntlet, ranked), remove a saved league, delete the account, block a person,
  delete a Sim game. Small reversible confirms (sign out, reset lineup or week, undo a sim, drop from a list, take back a draft pick, cancel a claim,
  cut, remove a friend, new friend link) stay in place.
- **Mobile differences:** React Native cannot paint over siblings, so a list row hands its own
  content in as `rowContent` and the panel replaces the whole row at the height the row had. Announcements go
  through `AccessibilityInfo`. There is no animation to reduce.

Before and after, Fantasy Sim saved-game delete (390px). Before: the trash opened a second card and
pushed everything below it down. After: the row itself becomes the question.

| Before idle | Before armed (layout jump) | After armed (same row) |
|---|---|---|
| ![](ui-patterns/sim-hub-1-idle-before.jpg) | ![](ui-patterns/sim-hub-2-confirm-before.jpg) | ![](ui-patterns/sim-hub-2-confirm-after.jpg) |

The other variants (tap-again, row ask, an inline link that asks, the error state):

| Tap again | Row ask | Inline ask | Error |
|---|---|---|---|
| ![](ui-patterns/confirm-2-tap-again.jpg) | ![](ui-patterns/confirm-3-row-ask.jpg) | ![](ui-patterns/confirm-4-inline-ask.jpg) | ![](ui-patterns/confirm-5-error.jpg) |

### Where it is applied

| Action | Web | Mobile | Pattern |
|---|---|---|---|
| Delete a Fantasy Sim saved game (hub) | `SimHub.tsx` | `SimHub.tsx` | row menu Delete, **sheet** |
| Delete a league, leave a league (friends league, lobby, Gauntlet, ranked), remove a saved league, delete the account, block a person | `SimLobbyContent.tsx`, `SimFriendLeagueParts.tsx`, `SimGauntlet.tsx`, `SimLeaguesContent.tsx`, `RemoveLeagueAction.tsx`, `PortfolioContent.tsx`, `AccountContent.tsx`, `friends/PersonCardSheet.tsx` | the matching views in `mobile/src` (`MoreScreen.tsx` for the account) | **sheet** |
| Delete game / Reset week (game More tab) | `SimGameContent.tsx` | `GmGameScreen.tsx` | **sheet** / tap-again |
| Sign out (header menu, Account) | `AppHeader.tsx`, `AccountContent.tsx` | `HomeScreen.tsx` | tap-again |
| Remove a failed league (Portfolio) | `PortfolioContent.tsx` | not in the app (Account uses a native alert, which the audit accepts) | ask |
| Remove ESPN login | `EspnLoginPanel.tsx` | `EspnLoginPanel.tsx` | ask |
| Remove my scouting report | `CollegeScoutingContent.tsx` | `ProspectScoutingDetailScreen.tsx` | ask |
| Delete a shared trade | `SharedTradesFeed.tsx`, `app/community/page.tsx` | `SharedTradesFeed.tsx`, `CommunityScreen.tsx` | ask; a failed delete now shows an error instead of being swallowed |
| Reset lineup to suggested | `MatchupPlanner.tsx` | `MatchupPlanner.tsx` | tap-again |
| Remove a team (with assets) from a multi-team trade | `MultiTeamTradeContent.tsx` | `MultiTeamTradePanel.tsx` | ask |
| Remove a GM target | `GmPlanContent.tsx` | `GmPlanScreen.tsx` | **UndoToast** (see below) |

Also applied after #1801 merged: **removing a team from a multi-team trade** (web `MultiTeamTradeContent.tsx`,
mobile `MultiTeamTradePanel.tsx`). Dropping a team takes every asset routed to or from it, so a team that
holds assets asks first ("Remove Team 3 and its assets?"); an empty team is removed straight away.

**Left alone on purpose:** removing a single asset from a trade side. After #1801 that is a chip with an x in
the side summary, and the asset is one tap away in the picker, so a confirm would only add friction. If it
ever needs a safety net it should use `useUndoableRemoval`, not a confirm.

### UndoToast

The low-stakes alternative: remove at once, show "Removed X. Undo" for 6 seconds, and only commit the
removal when the toast expires. A newer removal commits the previous one immediately and leaving the
page flushes it, so an undo window never loses a removal.

```tsx
const { schedule, toast } = useUndoableRemoval<Target>({
  message: (t) => `Removed ${t.name} from your targets.`,
  commit: (t) => api.removeGmTarget(leagueId, t.id),   // runs when the toast expires
  restore: (t) => setTargets((rows) => [t, ...rows]),   // runs on Undo or if commit fails
});
// onRemove: setTargets(filtered); schedule(target);   ...   {toast}
```

## TapForWhy

The first thing someone does to learn more about a number is tap it. `TapForWhy` wraps any number,
chip, badge, rank or grade and opens a small `Sheet` with its "why". It replaces always-visible
explainer paragraphs, `BeginnerHelp` "?" icons, hover `title=` tooltips (which never show on a phone)
and sections that only re-explain a number shown elsewhere on the same screen.

```tsx
import { TapForWhy } from "@/components/ui/TapForWhy";

// A tile: the button takes the tile's own class, so the layout does not change.
<TapForWhy metric="value" variant="tile" className="pqv-stat-tile" spoken={`Value ${score}`} chart={<ValueHistory playerId={id} bare />}>
  <span className="pqv-stat-tile-value">{score}</span>
  <span className="pqv-stat-tile-caption">Value</span>
</TapForWhy>

// An inline number or a chip
<TapForWhy metric="win_probability" spoken="Win probability 62%">62%</TapForWhy>
```

- Renders a real `<button aria-haspopup="dialog">` labelled "Why: Value 2,133" (`spoken`, or the
  registry title). The 44px target is an expanded `::after`, so the visible size does not change.
- Affordance is quiet: a dotted underline (`inline`) or a faint accent ring (`chip`, `tile`) on hover
  and keyboard focus, plus a pressed state. Nothing is added to the resting look. On mobile the
  pressed state is the whole affordance.
- The sheet has one structure: title, 1 to 3 plain sentences, an optional `chart` slot (rendered only
  while the sheet is open, so a heavy chart costs nothing until asked for), and a "learn more" link when
  the registry entry has one. Instance-specific lines go in `extra`.
- Fires a `why_<metric>` usage event (`trackUse`), so we can see which numbers people actually ask
  about.
- **Copy lives in one registry**, `lib/tapForWhyContent.ts` (lib twin): `value, ovr, rank, tier, grade,
  win_probability, playoff_odds, faab, balance, confidence, usage_trend, projection, age`. Entries reuse
  `BEGINNER_HELP`, so captions, the glossary and the popover can never disagree. Add a metric by adding
  an entry; a test fails if an entry has no title or more than three sentences.
- Mobile: `<TapForWhy metric spoken chart extra onLearnMore />`. The learn-more link only shows when the
  caller passes `onLearnMore` (the caller owns navigation so it can close its own modal first).

### Applied: Player Quick View (web + mobile)

Owner direction: consolidate. The standalone **Value history** and **Model** sections are gone; the
Value tile opens the value history chart and the Player score (OVR) tile opens the Model radar. The
Usage tile opens its explanation plus the engine's own detail line. `PlayerValueHistory` and
`SubRatingRow` gained a `bare` prop so the same components render inside the popover without a second
heading. The Player Profile page keeps its own Model tab; its tiles open the copy-only popover.

| Before: top | Before: two sections at the bottom | After: top (same layout) |
|---|---|---|
| ![](ui-patterns/pqv-1-top-before.jpg) | ![](ui-patterns/pqv-2-bottom-before.jpg) | ![](ui-patterns/pqv-1-top-after.jpg) |

| Tap the value | Tap the player score | Tap the usage trend |
|---|---|---|
| ![](ui-patterns/pqv-3-tap-value-after.jpg) | ![](ui-patterns/pqv-4-tap-ovr-after.jpg) | ![](ui-patterns/pqv-5-tap-usage-after.jpg) |

Follow-ups (60+ call sites per the audit; each is a one-line wrap now that the component exists):
`ToneBadge` (`onWhy`), `ValueStat`, `SnapshotTile`, win probability and playoff odds on Matchup and
Dashboard, FAAB on Waivers, trade balance and confidence on the verdict card, `projection` and `age`
wherever they appear. The registry already has copy for all of them.

## InfoMark (the one "?", UI audit batch A, 2026-11-16)

coridian_: the "?" buttons "are adding too much space in many different places and creating conflicts where they're creating their own rows." Five variants (header "?", tile-corner `WhyCorner`, own-row `InfoTip`/`ScreenInfoNote` "ⓘ", own-row `BeginnerHelp`, always-visible app help paragraphs) are replaced by ONE component: `ui/InfoMark.tsx` (web) / `components/InfoMark.tsx` (app).

- **Placement.** Inline directly after the label or heading it explains (`SectionHeading help`, a card or tile label, `MetricCard labelAccessory`, `PageTitle info` for the page-level explainer). Never its own row, never absolutely positioned over text, never at a row's far edge.
- **Size.** 18px (pt) glyph box, 13px glyph (12pt+ font floor on the app), no ring or fill; 44px/pt hit area from an expanded `::after` (web) or `hitSlop` (app), so it adds no height.
- **One per module.** A module that explains several terms passes them all (`lines`, `metrics` from `lib/tapForWhyContent.ts`, `glossary` from `lib/glossary.ts`, `legend`) and gets one sheet. Tile grids get one "?" on the section title; per-tile why stays on tapping the number (`TapForWhy`).
- **Beginner-only copy** is gated with `beginnerOnly` (still an InfoMark, never a paragraph).
- **Retired and deleted:** `WhyCorner`, `.ui-why-corner*`, `.ui-why-host`, web `BeginnerHelp` / `InfoTip` / `GlossaryNote`, app `BeginnerHelp` / `ScreenInfoNote` / `GlossaryNote`.
- **Guards.** `scripts/check_info_mark_usage.mjs` (CI `lib-twins` job) fails on any retired variant or an absolutely-positioned InfoMark; `scripts/sim_layout_playwright/module_scan.mjs` records every rendered "?" and fails when one sits alone on its row or overlaps text.

## PageStatusLine and the top gap (UI audit batch B, 2026-11-16)

One compact sub-line under the shell header: context on the left ("Week 10", a Live badge), freshness plus a refresh icon on the right, about 32px tall. It replaces the separate title/week row and the separate "Updated 3m ago . Refresh" row (Matchup was ~112px of chrome before its first card). Rules: the status line owns the week, so the first card does not repeat it (`matchupCardModel({ omitWeek: true })`); the "?" stays inline in the header slot (InfoMark); one standard gap, `--page-top-gap` (12px, mobile `PAGE_TOP_GAP`), sits between the sticky chrome and the first module, applied by `.page-shell` padding-top. Players folds its controls into two rows (search + Filters, position pills + Sort). Web `components/ui/PageStatusLine.tsx`, app `components/PageStatusLine.tsx`. CI: `scripts/sim_layout_playwright/module_scan.mjs` fails a page whose first card/row starts more than 110px below the nav at 390px (pages with a control stack above their first row are ratcheted at their current value in `TOP_BUDGET_OVERRIDES`: lower them, never raise them).

## StructuredRow

The replacement for delimiter-joined strings and generated sentences. One row is **crest/avatar + name
(one line, truncated) + status chip + two or three metric pills + one short reason + chevron**, 64px
tall at most, and tapping it opens a detail `Sheet`. Every part is its own field, so nothing repeats
and nothing is parsed back out of text.

```tsx
import { StructuredRow, StructuredRowList } from "@/components/ui/StructuredRow";

<StructuredRowList
  items={rows}                       // top 3, then "See all (n)" expands the rest in place
  renderRow={(row) => (
    <StructuredRow
      lead={<TeamAvatar avatarUrl={row.avatar_url} name={row.team_name} size={36} />}
      title={row.team_name}
      chip={{ label: row.strategy_display, color: "var(--color-warning)" }}
      pills={signalPills(row)}       // "Picks #10", or "Draft #8" + "Future #6"
      reason={row.reason_short}      // <= 60 characters
      highlight={row.team_id === myRosterId}   // gold outline for the user's own team
      detailTitle={row.team_name}
      detail={<p>{row.reason_long}</p>}        // the long sentence lives only here
    />
  )}
/>
```

Without `detail` or `onOpen` a row is a plain, non-tappable row with no chevron. The pure helpers
(`signalPills`, `strategyTone`, `visibleSignalRows`, `seeAllLabel`, `cardRows`) are the lib twin
`lib/draftSignals.ts`. Mobile: `StructuredRow` and `StructuredRowList` take the same props (`testID`
instead of `testId`).

### API: Draft Center card schema 2 (backend, web, mobile)

`modules/draft_center_cards.py` used to return `items: ["Team | Retool | Draft #10 | Future #10 |
sentence", ...]`. Cards now also carry `schema: 2` and `rows` with these fields:

```json
{ "team_id": "2", "team_name": "...", "avatar_url": null, "strategy": "retool", "strategy_display": "Retool",
  "draft_rank": 10, "draft_rank_tied": false, "future_rank": 10, "future_rank_tied": false, "firsts": 0,
  "reason_code": "too_few_picks", "reason_short": "Too few picks for a retool",
  "reason_long": "Draft rank #10 leaves too little flexibility for a retool build.",
  "evidence": [{ "key": "draft_rank", "label": "Draft capital rank", "value": "#10" }] }
```

- **The legacy `items` strings are still sent, unchanged, for one release.** The iOS build in App Store
  review and older Android builds render them; a response without `rows` renders exactly as before.
  Delete `items` (and `_draft_workspace_team_lines`) once those builds are gone.
- `reason_long` is produced by the same function as the legacy string's sentence, so the two cannot
  drift. `reason_short` never repeats the rank numbers that the pills already show.
- `rows` keeps up to 6 teams per card (`CARD_ROW_POOL`); `items` stays at the top 3. Clients show 3 and
  offer "See all (n)".
- A team name that contains the old delimiter (`|`) is now safe, because nothing is split any more.
- Tests: `tests/test_draft_center_ui.py` (fields, 60-character cap, legacy/row alignment, delimiter in a
  name, partner cards) and `tests/test_mobile_api_service.py` (served schema).

### Applied: Draft Center "League Draft Decision Signals" and "Draft Partner Discovery"

| Before: one joined string per team | After: rows, top 3 + See all, own team outlined | After: tap a row |
|---|---|---|
| ![](ui-patterns/draft-1-signals-before.jpg) | ![](ui-patterns/draft-1-signals-after.jpg) | ![](ui-patterns/draft-2-detail-after.jpg) |

Also fixed on the way: `TeamAvatar` built its initials from UTF-16 units, so a team name ending in an
emoji produced half a surrogate pair (a broken glyph, and a server/client HTML mismatch that failed
hydration). It now uses the code-point-safe initials of `lib/simCrest.ts` (`crestInitials`; lib twin), on web and mobile.

Not done in this pass (the audit's full Draft Center redesign, section 6.4): merging the five cards into a
Buyers / Sellers / Pivot / Pick-rich segmented control, deleting the all-caps label bars, merging Partner
Discovery into the same control, and the detail sheet's "Open trade finder with this team" and "View team"
actions (the Draft Center page does not have the league id wired into the card component yet). The rows
and the API are the foundation for all of those.

## FilterSheet

One **Filters** button (with a count badge) that opens a `Sheet` of grouped chips, committed with
Apply. Replaces a row of native `<select>`s and pill rows. Active filters show as removable chips next
to the button.

```tsx
import { FilterSheet } from "@/components/ui/FilterSheet";
import { singleValue, valuesFromSingles, type FilterGroup } from "@/lib/filterSheet";

const groups: FilterGroup[] = [
  { id: "position", label: "Position", anyValue: "ALL", options: [{ value: "ALL", label: "Any" }, { value: "QB", label: "QB" }] },
  { id: "tags", label: "Tags", multi: true, options: [...] },
];

<FilterSheet
  groups={groups}
  values={valuesFromSingles(groups, { position })}      // what the page is filtering by now
  resultCount={(draft) => countMatches(draft)}          // optional: "Show 24 results" / "No results"
  onApply={(next) => setPosition(singleValue(groups[0], next))}
/>
```

- The sheet edits a **draft**. Nothing on the page changes until Apply, and closing (Escape, backdrop,
  swipe) discards. Reset clears the draft. Apply is disabled when the draft would match nothing.
- Single-select groups behave like radios (tap a chip to choose, tap it again or "Any" to clear);
  multi-select groups toggle. A group can be `hidden` (for example Roster when ownership is unknown).
- a11y: the sheet is a form (a `fieldset` and `legend` per group); single groups are `radiogroup` /
  `radio` with `aria-checked`, multi groups are toggle buttons with `aria-pressed`; the trigger's
  accessible name carries the count ("Filters, 2 active"); the footer count is a polite live region;
  each active chip has its own "Remove Position filter: RB" button.
- The model (`toggleFilterValue`, `activeFilterCount`, `activeFilterChips`, `applyButtonLabel`, ...) is the
  lib twin `lib/filterSheet.ts`. Mobile: `<FilterSheet groups values onApply resultCount />` is the
  multi-group version of `FilterDropdownButton` (which stays for one-group pills elsewhere).

### Applied: Players and Waivers (web + mobile)

- **Players:** the five selects become a one-tap position pill row plus one Filters button (age, status, health, roster). Sort by
  stays a select (it is a sort, not a filter). The live count uses the same filter function as the page
  (including the IDP pool switch), so Apply reads "Show 1 result".
- **Waivers:** the All Free Agents position select is a one-group FilterSheet, so the same control, count
  badge and chips appear everywhere. The Add / Stash / Watch pill row is a segmented control (4 options,
  one level) and stays.

| Before: five selects | After: one button | The sheet | Applied: badge and chips |
|---|---|---|---|
| ![](ui-patterns/players-1-bar-before.jpg) | ![](ui-patterns/players-1-bar-after.jpg) | ![](ui-patterns/players-2-sheet-after.jpg) | ![](ui-patterns/players-3-applied-after.jpg) |

Position is the filter people use most, so it is not behind Apply: a pill row (All / QB / RB / WR / TE / K, plus the
defender positions in IDP leagues) sits above the Filters button and applies on one tap. Filters keeps the rest
(age, status, health, roster) with the count badge.

### Not done: TradePickerSheet extraction

The trade picker (`TradePickerSheet`, merged in #1801) already has the same panel: a Filters button with a
count, position and condition chips, committed with Apply. It renders that panel **inline inside its own
sheet**, on purpose, because opening a `FilterSheet` from there would hide the picker (sheets never stack).
So the extraction is not "swap in the component"; it is a small follow-up that adds an `inline` rendering mode
to `FilterSheet` (same groups, same draft model from `lib/filterSheet.ts`, panel instead of a sheet) and moves
the picker onto it, then swaps the picker's shell for `Sheet`. The model already supports both groups
(`position`, `condition`). Left for its own PR so the just-merged picker is not edited alongside this work.
Other planned users: Trade Hub filters, News, Alerts, College Scouting, League Recaps, Live Draft.
## Phone game shell (Fantasy Sim) and BottomTabBar

Phase A of `docs/mobile-ux-plan-2026-11.md`. In the game on phones (`/gm-game`, below 768px):

- The global header and the global GM orb button step aside (`pathOwnsPhoneChrome` in `lib/bottomNav.ts`; the orb's sheet stays mounted so search still opens).
- `SimGameHeader`: one sticky glass line. Back arrow, `Wk 3/14 S1/5`, the team as a tappable chip (opens the team sheet), search, and the overflow menu (rules, reset week, delete). The pre-advance notes are `SimStatusChips`, tappable and scrolling with the content.
- `SimGameOrb`: the game's own navigator, replacing the global orb inside the game. Brand mark plus the current page name and a badge for trade offers. One tap opens Home, Team, Players, Trades, League, More with the current page lit, plus search, All games and a way home.
- The footer is the orb plus Advance (`SimActionBar` / `SimOffseasonBar`, `.action-pill`; Sim to or a page action sits between; see the smart footer rules). Auto-set lives on Home, "What to do this week".
- The six top tabs and the "This week | League" strip are gone on phones (`max-md:hidden`); the league cards are a collapsed "League" section on Home.

Layout rule (immune to iOS Safari fixed-position drift): nothing here is `position: fixed` or JS-positioned. The game is a `min-height: 100dvh` flex column and the footer is a `position: sticky; bottom: 0` `.bottom-stack` at the end of it with `env(safe-area-inset-bottom)` padding. The orb is `position: absolute` inside that stack (`.game-orb-dock`), so it can never disagree with the pill.

`BottomTabBar` (`components/ui/BottomTabBar.tsx`, lib twin `lib/bottomNav.ts`) is the site shell's footer (Phase B); it lives inside the same `.bottom-stack`. It is not used in the game.

### The smart floating pill (approved: option B base + variant V2, `docs/audits/2026-11-footer-options.html`, `2026-11-smart-pill-options.html`)

- **Sheets never crop, the footer orb never clips (2026-11-14, coridian_ "opens too small", footer + sheet audit).** (1) `--kb-inset` (OverlayRuntime) is the keyboard height and is now 0 unless a text field is focused (`isEditableFocus`) and never above 60% of the screen (`keyboardInset`): iOS leaves `visualViewport` stale-small after a keyboard/toolbar goes away, and with the old unconditional reading every `.ui-sheet` / `.pqv-modal` (`max-height: 88dvh - var(--kb-inset)`, `margin-bottom: var(--kb-inset)`) was lifted off the bottom and crushed to ~43% with the page and footer showing under it. The PQV peek measures `innerHeight - --kb-inset`, never raw `visualViewport.height`. App: the shared `Sheet` wraps its card in a `KeyboardAvoidingView` (iOS). (2) The game orb in the Sim bar is the brand mark only (as in the app): a 9px-caps page name ("TRADES") is wider than the 48px circle and clipped on its rim; the accessible name still carries the page and the badge count. (3) Sim to / orb / Advance stretch to the row (48px) so all three are >= 44px and share one centre line (`Button` is `self-start` by default and sat 2px high). (4) PQV peek is 65-75% of the screen (`PEEK_MIN_FRAC` / `PEEK_MAX_FRAC`) with a whole first content block (`PEEK_FIRST_LINE_PX` 150) under the tab row. Guards: `scripts/sim_layout_playwright/footer_sheet_audit.mjs` (real Sim bar row + SimGameOrb + Sheet + OverlayRuntime at 430x932, 390x844, 360x640, 320x568, with huge text and a stale visual viewport) and `pqv_peek_geometry.mjs` (peek 65-75% at 390x844, 430x932, 360x640, also under a stale viewport).
- **Look**: a detached glass capsule 12px off the screen edges and above the safe-area inset (`--bar-side-inset`, `--bar-pill-bottom-gap` + `env(safe-area-inset-bottom)`), frosted glass tokens only (translucent surface, blur, lit top hairline, soft shadow). The Fantasy Sim bar (`.action-pill`, `SimActionBar` / `SimOffseasonBar`) uses the same glass and capsule radius so the two chromes match; the orb badge hugs the orb.
- **No page context**: the global tabs. The lit tab expands to icon + label in the cyan glass capsule (gold hairline), the rest are icon-only with `aria-label`s, 44px+ targets.
- **With page context** (V2): ONE row. **ONE orb is the only navigation / menu control (2026-11-14, coridian_: "the orb and the ellipsis just needs to be the orb")**: brand mark + a count badge (new trade offers), `components/ui/PillOrb.tsx` (app twin: the Sim orb in `SimGameOrb.tsx`). There is no "..." button and no separate section-glyph button anywhere. Shell: the orb leads the segment and unfolds the global row (Today / Team / Trades / League / More; More opens the shared sheet) in the same pill; picking a tab, Escape or tapping outside folds it back (`aria-expanded`). Fantasy Sim: the orb is persistent (never remounts) and opens the game's page menu (pages, More, Sim to, search, All games, FantasyDesk home); `PillMorph` / `BottomPill` no longer have a fold/unfold button, so `PillMode` "menu" is shell-only. The page segment (page tabs as a `tablist`, one primary chip) takes the rest. The lit page tab is one capsule that slides between tabs.
- **API**: a page calls `useBottomPillContext({ id, label, tabs, activeKey, onSelect, primary })` (`lib/useBottomPillContext.ts`, store `lib/bottomPillStore.ts`, types and `normalizePillContext` in the `lib/bottomNav.ts` twin) and drops its own page-tab row only when the hook returns true (the pill is on screen and showing that context). Consolidate, never remove: desktop, the flag off and signed-out pages keep the in-page tabs. At most `PILL_MAX_TABS` (5) tabs; one primary; the tab strip scrolls inside the pill if it must. **Tab overflow rule (2026-11-14, Trade Finder "History" cut off by the New trade chip): the page segment never clips a label.** Tabs use their `short` label where defined (`History` -> "Hist.", full label stays the accessible name; `pillTabText`), 4+ tabs use the dense type, and share the row equally when they fit (4 tabs fit at 390). When they cannot (5 tabs, 360) the strip scrolls with an edge fade only on the side that has more, and the lit tab is scrolled fully into view (`pillScrollTarget`). The primary chip collapses to a 44px icon-only button in its own slot with 4+ tabs or when a text chip would not fit (`pillPrimaryCompact`; a chip without a glyph keeps its text). Web `BottomTabBar`, app `BottomPill` (twin helpers in `lib/bottomNav.ts`). Guard: `scripts/sim_layout_playwright/pill_geometry.mjs` (label rect inside the segment, clear of the chip, exactly ONE orb and no "..." / section / icon button, legible unclipped labels, 44px targets, equal left/right insets, no glyph chip on Trades, at 430, 390, 360 and 320 for Team, Trades, League, sim draft 4 and 5 tabs, sim plain, sim Team).
- **Motion** (lib/motion.ts tokens, opacity/transform only): entering a page slides the segment in; the menu cross-fades the layers and fans the global tabs out; the primary chip pulses once on mount. Reduced motion: crossfade only (no slide, scale, fan or pulse).
- **Floating footer, round 3 (2026-11-14, coridian_ iPhone PWA: pill ~58% down while scrolling My Team, content visible under it).** Not reproducible in WebKit (Playwright, iPhone viewport, scroll at 9 offsets, viewport resized 844/664/760/664 mid-scroll: the fixed portaled dock sat at gap 0 every time), so the structure was already right (body-level portal, `position: fixed; bottom: 0`, no ancestor transform/overflow, html/body not scroll containers). The screenshot shows the scroll indicator mid-gesture and the pill bottom at ~537 of 874 css px, i.e. a layer parked at a stale layout-viewport bottom (about a keyboard's height short), which only iOS WebKit does (after a keyboard/toolbar change, bfcache restore, orientation). Two changes: (1) the dock no longer forces its own compositor layer (`translateZ(0)` + `will-change: transform` were added for toolbar resizes and are the one thing that pins an iOS fixed layer to a stale rect); it carries `transform: translateY(var(--dock-shift, 0px))` instead; (2) `useFixedBottomAnchor` (`lib/fixedAnchor.ts`) re-measures on scroll / resize / visualViewport / orientation / pageshow / focusout (rAF + 150ms + 600ms settle) and writes ONLY `--dock-shift` when the dock's bottom disagrees with the visible bottom (largest of innerHeight, clientHeight, visualViewport bottom; skipped while a field is focused or pinch-zoomed). Healthy state: shift stays 0, no JS positioning. Guard: `footer_pin.mjs` (WebKit; also parks the dock 220px up and asserts it is pulled back) and `lib/fixedAnchor.test.ts`. If it still floats on a device, the next step is a real-device `visualViewport` / `innerHeight` / `getBoundingClientRect` log from the floating state.
- **Selection mode, hide on scroll, reselect (2026-11-17).** A pick-from-a-list + submit screen carries its submit IN the footer: `selectionPrimary` (`lib/bottomNav.ts`) makes the primary "3 selected · Find trades" (enabled, busy while submitting, reverts when cleared; the page tabs step aside while it shows). Never a second sticky bar: the app (site shell) uses `SelectionActionBar` below the list, clear of the orb. Guard: `scripts/check_selection_submit.mjs`. The web footer hides on scroll down and returns on scroll up (`useFooterHideOnScroll`, threshold `FOOTER_HIDE_THRESHOLD_PX`, state only under Reduce Motion) and stays while a selection exists; tapping the lit tab scrolls to top. The More tab badge sums waiver results, new roster injuries and Sim week ready from the Sim notifications already loaded (`shellBadgeStore`). App only: tab long-press shortcuts (`PillContextTab.shortcut`) and haptics.
- **Smart footer rules (2026-11-14): what the pill shows per page and state.** Encoded once, not per page: `simPillPlan` / `pillOrbBadge` (`lib/bottomNav.ts`, byte-identical app twin, tests `bottomNav.smart.test.ts`), `familyPillContext` / `routeFamilyPillContext` (`lib/pageFamilyPill.ts`) for the shell, hosts `BottomTabBar` / `PillMorph` (web) and `BottomPill` (app). The orb is on every footer except the plain global tab row, where the five tabs ARE the unfolded orb menu. A page action that is disabled and not busy does not apply and is hidden, not shown dead. Segments swap through the shared `usePresence` (slide + fade, crossfade under Reduce Motion). Targets are >= 44px (the icon-only primary chip is 44px), labels >= 11.5px, nothing clips at 320-430px (`pill_geometry.mjs`, `footer_sheet_audit.mjs`).

  | Surface / page | State | Pill segments (left to right) |
  |---|---|---|
  | Shell, Home / Portfolio / News / Today and other pages with no context | any | global tab row (Today/Home, Team, Trades, League, More; lit tab = icon + label; count badge) |
  | Shell, Team (Roster, Players, Waivers, Matchup) | any | orb, 4 page tabs (no primary) |
  | Shell, Trades (Hub, Finder, Analyzer, History) | any | orb, 4 page tabs (no primary; the lone "New trade" glyph chip was a duplicate) |
  | Shell, League (Rankings, Recaps, Games) | any | orb, 3 page tabs |
  | Shell, orb tapped | any | global row (all sections + More), folds on pick / Escape / outside tap |
  | Sim draft room | loading | orb alone |
  | Sim draft room | ready | orb, Players / Queue / Roster / Picks tabs, Auto-pick (icon-only chip when 4+ tabs); no Advance, no Sim to. On the clock with a suggested pick: orb, Players / Queue / Picks, "Draft T. Okafor" (Roster stays in the header strip) |
  | Sim Home / Team / Players / Trades / League / More | in season (concept A, 2026-11-18) | phones: orb, Home / Team / Players / Trades tabs (lit = current page), ONE chip "Play Wk N ▸" ("Play round ▸" in the playoffs); League / More / Sim to are in the orb menu, the trade count rides on the orb badge. Desktop keeps the in-page tabs + Advance row |
  | Sim, in season | starters will score 0 (injured / bye / empty slot) | the chip turns amber "⚠ 1 · Set lineup" (warning token, never red) and the strip yields to three tabs; tapping opens the "Set your lineup first?" sheet: Fix now (Auto-set) / Play anyway (the same guard as the desktop "Advance anyway") |
  | Sim, in season | a page registers a selection submit | orb + "3 selected · Claim" (tabs step aside) |
  | Sim, any | paywalled | orb, Go Pro to continue (no Sim to, no Advance) |
  | Sim offseason | any stage | orb, Offseason / Team (/ Trades when the chip is short) tabs, the one stage chip (Start rookie draft / Auto-draft the rest / Start next season / Finish cut-down) |
  | Sim | weekly recap, sim-to result, final, draft recap | no footer |

  The Sim orb menu always lists Sim to... while the game can sim ahead, so folding the button away never removes the feature. Not built (follow-ups): Today "top decision", Trades Send/Review, Waivers Claim as shell page actions, and a long-press on Advance for Sim to; the family contexts take a `primary` today and nothing registers one on those pages yet.
- **One sticky mechanism**: both layers share one grid cell, so the pill is one row tall in every mode and the stack height is the content clearance. Never `position: fixed`. Guards: `lib/bottomChrome.test.ts`, `lib/bottomBarMetrics.test.ts`, `components/ui/BottomTabBar.test.tsx`, `scripts/sim_layout_playwright/footer_pin.mjs`.
- **Wired contexts**: `PageTabBar` (every Team / Trades / League page: Team = Roster | Players | Waivers | Matchup, Trades = Hub | Finder | Analyzer | History, no primary chip (the old lone-glyph "New trade" chip only linked to the Analyzer tab, so it was dropped; the segment is text-only, scroll-snapped, with an edge fade when it overflows), League = Rankings | Recaps | Games) registers its family as `family:<key>`; each tab is a route (`PillContextTab.href`, rendered as a link) and the strip steps aside only while the pill is on screen. Fantasy Sim: the draft room (`sim-draft`: Players | Queue | Roster | Picks + Auto-pick / Draft chip); Sim Team no longer registers Auto-set (the Lineup module has it) because the in-season chip is Play Wk N on every page (`simFooterTabs`, `simAdvanceChip`, `lib/bottomNav.ts`). In the game `SimPillHost` marks the pill present and `PillMorph` (in `SimActionBar` / `SimOffseasonBar`) swaps the action row for the page segment next to the persistent orb; with no bar mounted (the draft) `PillContextOnly` shows orb + segment (an orb-only pill while the room loads). A page swap keeps the context for `PILL_CLEAR_DELAY_MS` so the global tabs never flash between two pages of one family. Not moved yet: the Waivers filter sheet (it owns its own open state), real-league Roster has no auto-set action to promote.
- **App**: the smart footer is mounted once at the root (`components/AppFooter.tsx`, owner-approved 2026-12-22; it supersedes the earlier "no tab bar" rule, mobile/UI_MAGNA_CARTA.md s7/s8). It is `components/BottomPill.tsx` with the GM orb inside, driven by the navigation ref's current route (`lib/appFooter.ts`). State A: the orb (More: the where-to-go sheet, via `OPEN_ORB_MENU_EVENT`) then icon tabs, the lit one showing icon + label in a cyan capsule; in a league Today / Team / Trades / League, outside Home / Fantasy Sim / News. State B: `PageFamilyTabs` registers its family through `useBottomPillContext` and the page tabs replace the global tabs (the in-page row steps aside only while the pill owns it). Slides and fades with `lib/motion` tokens (crossfade only under Reduce Motion), `haptic('select')`, hides scrolling down and returns scrolling up (`lib/footerScroll.ts` on the screens' scrollers, `lib/footerScrollStore.ts`, the same `nextFooterScroll` machine as web; instant under Reduce Motion), hidden while the keyboard is open. Not drawn on the Fantasy Sim (its own bar and orb), the first-run flow or modals. An iPad has the same bar as a phone, centred with a maximum width (`FOOTER_PILL_MAX_WIDTH`), in both orientations and split view; main pages sit in one centred column (`lib/pageColumn.ts`, applied once by `withScreenBackground` in `navigation/screens.tsx`). Content clearance is the pill stack (`footerClearance`, through `useOrbClearance`). The Sim bars use the same glass. `lib/bottomPillStore.ts` / `useBottomPillContext.ts` are mirrored twins.

## Phone site shell (Phase B, flagged)

Below 768px, for signed-in users with the flag on, the floating GM orb and the crowded header are replaced by:

- `AppShellBar` (`components/AppShellBar.tsx`): in-flow sticky `.bottom-stack` at the end of the app column (no `position: fixed`, no JS placement, `env(safe-area-inset-bottom)`). Inside a league: Today / Team / Trades / League / More. Outside: Your leagues / Fantasy Sim / News / More (Portfolio is retired; it is the Standing section of Home). More opens the one shared navigation sheet (see "Navigation sheet" below).
- `ShellActionSlot` (`<ShellAction>`): a page renders its primary action into the slot above the tab bar (page-aware action strip). Renders nothing where the slot is absent.
- `ShellHeader`: one standard header: back labelled with the parent page ("< Players"), title, league chip, search, alerts bell (only exists inside a league). Search stays the orb sheet's search.
- Fantasy Sim keeps its own header and game orb (`pathOwnsPhoneChrome`); the sign-in/onboarding root `/` keeps the orb where no bar can render.
- Route to tab mapping lives in `lib/shellNav.ts` (`shellActiveTab`), covered by tests.

Flag (`lib/shellNav.ts`, `lib/useShellNav.ts`): `NEXT_PUBLIC_BOTTOM_NAV` = `on` (default since 2026-11-14, UI pass 5 D4: every signed-in phone user gets the shell header + pill), `founder` (the old staged rollout: founder/owner account only), `off` (kill switch for everyone, nothing overrides it). `?nav=bottom` turns it on and `?nav=off` turns it off for that browser (remembered in localStorage `fgl:nav`). Naming: "Dashboard" is **Today** everywhere user-facing (route and code names keep `dashboard`); **Fantasy Sim** is the game; **Season Outlook** is the forecast (GM Plan and Games tab; "Season Sim" is a retired term).

## Navigation sheet ("Where to go": More, Search and the GM orb are one sheet)

Owner, 2026-11-17: "the search menu looks different than the More menu... I don't understand why there isn't a consistency." They were two lists built separately. Now:

- **One registry**: `lib/navCatalog.ts` (pages, order, labels, subtitles, Pro flags, tabs) plus `lib/navSheet.ts` (groups and copy), both byte-identical web/app twins. Rows add the platform's own path/route, glyph and accent.
- **One grouping**: `<league name>` (Today, My Team, Matchup, Waivers, League Rankings, Players; league only) / `GM Tools` (Trade Hub, GM Plan, Draft, Commissioner; league only) / `General` (Your leagues, Fantasy Sim, News, Community) / `Account` (Pro or Manage subscription, Account, Founder Analytics for founders). The bar's own tabs are not split out into a "Sections" group: More and Search show the same full list.
- **One component per platform**: web `components/NavSheet.tsx` (built on the shared `Sheet` glass variant with `eyebrow`; dialog role, focus trap, Escape, labelled search field), app: the GM orb sheet in `GmOrb.tsx`. The bar's More button opens it without focus; the header Search icon opens it with the search field focused; the orb opens it without focus.
- **Guard**: `scripts/check_nav_sheet.mjs` (CI + `lib/navSheetScan.test.ts`) fails when a destination list is built or rendered outside the shared sheet. The desktop sidebar is the one allowlisted other reader of the registry.

## Overlays (one pop-up at a time)

Rule (coridian_, approved): ONE pop-up on screen at a time.

- Opening a pop-up from inside another one REPLACES it on screen. The first stays mounted but hidden (`hidden` /
  `display:none`; on mobile its Modal is not visible), so its scroll, typed text and selections survive.
- The newer pop-up shows **‹ Back to <previous title>** (`OverlayBack`). The phone back gesture / browser Back (web;
  Android back on mobile) goes back one step. The **X closes everything** and returns to the page. Tapping the scrim
  equals the X; Escape equals Back.
- Small confirms happen in place inside the pop-up (`ConfirmInPlace`). A big, permanent one (`mode="sheet"`: delete, leave, block) opens the newer
  pop-up above it with the Back row, as this rule describes. Toasts are not pop-ups and
  sit above everything. A real dialog (`kind: "dialog"`, e.g. sign out) sits ON TOP of the visible sheet without hiding
  it, and closing it returns to the sheet underneath.
- Layers (one place, `OVERLAY_Z` / `--z-overlay-*`): sheets 70, dialogs 90, toasts 100. No pop-up picks its own z-index.
  This is what fixes "quick view opens behind a picker": there is no longer a second visible layer to be behind.

Pieces (web; mobile uses the same stack):

| Piece | File |
|---|---|
| Pure stack: entries, hidden / top / previous sheet, back, close-all, history plan | `lib/overlayStack.ts` (byte-identical twin in mobile) |
| Hook every pop-up shell calls once (`useOverlay({ title, onClose })` -> `hidden`, `backTitle`, `back`, `closeAll`, `zIndex`) | `lib/useOverlay.ts` |
| Browser-history sync (one entry per open overlay; Back dismisses the newest; X pops its entries once; route change forgets them) | `lib/overlayHistory.ts` |
| One runtime: body scroll lock, history, close-all on route change | `components/OverlayRuntime.tsx` (mounted in `app/layout.tsx`) |
| Back button | `components/OverlayBack.tsx` (mobile: inside `Sheet.tsx`) |
| Swipe down to dismiss (per pop-up, unchanged) | `lib/useSheetDragDismiss.ts` |

A shell does: `const overlay = useOverlay({ title, onClose })`; renders its backdrop with `hidden={overlay.hidden}`;
renders `<OverlayBack overlay={overlay} />` at the top; wires the X and scrim to `overlay.closeAll` and Escape to
`overlay.back`; and focuses itself when `!overlay.hidden`. It must NOT lock body scroll, push history or set a
z-index itself. Hand-rolled `.pqv-backdrop` shells keep their markup and only gain those lines.

Migrated (all of them): web `Sheet` (and everything built on it: TapForWhy, FilterSheet, StructuredRow, the game
navigator), `PlayerQuickView`, `SimSheet` (claim, team and every Fantasy Sim sheet), `TradePickerSheet`, and through
`PopupShell` (the shell for hand-built `.pqv-backdrop` pop-ups) `ManagerProfileSheet`, Matchup `SwapSheet`,
`PercentileExplorerSheet` and the multi-team "Send to" sheet; `AlertsDropdown`, the GM orb menu and
`EmbeddedCheckoutModal` call `useOverlay` directly. `PasswordRecoveryGate` is a blocking gate (not dismissible, so not on
the stack) but takes its layer from `--z-overlay-dialog`. Mobile: `Sheet`, and every `SheetModal` registers itself
(`lib/useOverlay.ts`), so all ~30 Modal-based pop-ups replace each other instead of fighting (RN cannot present two
Modals reliably); `Sheet` also draws the Back row.

Not overlays (left as they are): header and sidebar dropdown menus (`role="menu"`), the privacy-mode pill, the Beginner
Help popover, in-picker filter panels and in-place confirms (`ConfirmInPlace`), toasts.

New pop-ups: use `ui/Sheet`, or `PopupShell` for a hand-built layout. Never hand-roll a backdrop, set a z-index, lock
body scroll or push history.

Tests: `lib/overlayStack.test.ts`, `lib/overlayHistory.test.ts`, `components/OverlayManager.test.tsx` (replace, Back,
selection survives, X), `components/OverlayRuntime.test.tsx` (the one scroll lock). Real-browser check:
`scripts/sim_layout_playwright/overlay_back.mjs` (browser Back closes a pop-up without leaving the page; a card opened
from the trade picker replaces it and Back returns with the selection intact; the X closes everything).

## CompactModule (the one compact / expandable module)

One card for every dense block, so a page is a short stack of these instead of a wall of cards. It is **never an empty
header when collapsed**: line 1 is a small title, line 2 (at most two lines) is a dense summary of the key numbers and
status, and an optional single trailing `action` (a button such as "Draft Gibbs") works without expanding.

```tsx
<CompactModule
  id="draft.clock" title="Draft clock" tone="action" persist={false}
  parts={simDraftSummaryParts(draft, teams, needs)}   // "R1 P2 · You pick now · need RB/WR · 1/192"
  action={<Button size="sm">Draft Gibbs</Button>}
>
  {/* expanded body: needs, best available, auto-pick */}
</CompactModule>
```

- `parts` is `CompactPart[]` (`{ key, text, tone?, strong? }`), composed by pure helpers in the lib twin
  (`compactModule.ts` for the primitives; `simSummaries.ts` for the Sim home modules; `simDraft.ts` for the draft).
  Empty parts are dropped and the line is capped at six, so a summary stays a summary. Every module that can be
  collapsed MUST pass `parts` (or the test for its page fails the "not an empty header" rule); `summary` (a node) is the
  legacy right-aligned fallback only.
- `expandIn="inline"` (default) opens the body under the header; `expandIn="sheet"` opens it in the shared `Sheet` for long
  bodies. The open state is remembered per `id` (`persist={false}` for live state such as the draft clock).
- Header is one 44px-minimum button with `aria-expanded` and a name of "title: summary. Expand/Collapse"; the action is a
  sibling button so it never nests inside it. 44px targets, tokens only, no new colour.
- Mobile twin: same props (`testID` instead of `testId`); tone colours come from the theme.

Not-yet-migrated pages keep working; migrate one page per PR (the plan's later phases). `SimFold` already renders it.

## PlayerBadge (symbols, not words)

coridian_ (phone, 2026-11-14): *"why is there only one rookie tag on one player, even though this is a fully rookie draft... I don't
think a rookie draft should even have a rookie tag because it's obvious; if they do need tags we need some sort of symbol like Sleeper
has (a purple R). We need symbols so we can stop using full words that take up all the space."*

Every status a player can carry is ONE glyph on a 20px tinted circle (capsule for two characters), never a word chip. Web
`ui/PlayerBadge.tsx` (`PlayerBadge`, `PlayerBadges`, `BadgeLegendSheet`, `BadgeLegendButton`), app `components/PlayerBadge.tsx`, rules and
registry in the byte-identical twin `lib/playerBadges.ts`.

| Glyph | Kind | Tone | Glyph | Kind | Tone |
|---|---|---|---|---|---|
| O | Out | danger | FA | Free agent | success |
| IR | Injured reserve | danger | $ | On the trade block | action |
| D | Doubtful | danger | ◎ | Trade target | accent |
| Q | Questionable | warning | C | Captain | action |
| T | Taxi squad | warning | ★ | Your player | accent |
| By | On bye | muted | S / F | Starter / Fill-in | success / accent |
| R | Rookie | accent | BN / BU | Bench / Backup | muted |
| N | New | action | | | |

- **Tones are the six existing tokens** (success, danger, warning, muted, accent, action). Same tint recipe as `ToneBadge`; no new colour.
- **Accessible name**: each badge is `role="img"` with `aria-label` and `title` (the long-press / hover tooltip) = the full word
  ("Out: 2 wks"). The visible glyph is `aria-hidden`. Weeks and other detail show **only** in the quick view header
  (`showDetail`) or the tooltip, never in a list row.
- **Legend**: `BadgeLegendSheet` lists every symbol and what it means. A strip that is not inside a tappable row takes
  `onLegend` (the PQV header: 44px tap target); list headers can place a `BadgeLegendButton` ("ⓘ Key").
- **Context suppression** (`contextSuppressed`, `simSuppressedBadges`): a kind that EVERY row of the list carries (3+ rows) is not
  drawn. A rookie draft board shows no Rookie badge, a free-agent board no FA, the IR group no IR. Health badges (Out, D, Q) are
  never suppressed. A mixed list (a startup draft with vets and rookies) still tags rookies.
- **Cap**: at most `BADGE_MAX` (3) per row in severity order (health, reserve, bye, rookie/new, ownership, role), the rest as "+n"
  (named in the strip's aria-label). The quick view header allows 6.
- **One strip**: `PlayerListRow` merges its `chip`, its status-like `tags` (Free agent, On block, Your team, fill-in, IR...) and its
  `badges` into one strip after the name; only non-status tags (an AI team's name, "Hot streak") remain text pills on line 3.
  `badgeFromTag` is the bridge, so existing callers did not change.
- **Routed through it**: `PlayerListRow` (all of FantasyDesk and Sim lists), `SimDraftRow` / `SimPlayerLine` / `SimRosterLine`,
  Sim roster, IR/taxi groups and move sheet (`SimPlayerChips`), the Sim Players / draft / rookie-draft lists, the Player Quick View
  header tags and Health chip, the hero ROOKIE badge, the Sim trade "Your block" mark, and web `PlayerInjuryBadge`.
- **Not yet routed** (follow-ups, listed so they are not forgotten): app `PlayerIdentityRow` injury pill and `PlayerCard` injury
  dot (already short-code pills, solid when ruled out), `WeatherReasonChip`, trade-asset rows, waiver/briefing chips that use `PlayerInjuryBadge` on the real side (web done, app not).

## Visual identity

Not a new look: the liquid-glass style we already have, written down so every page reads as one product. Apply it page by page
(first: the Fantasy Sim offseason). A page that cannot name its hero or its modules is not done.

1. **Rhythm: one hero, then dense modules.** Each page has exactly one hero (the thing the user came for: a draft clock, a score,
   the stepper) and below it a short stack of `CompactModule`s (`gap-2`, 8px, on a phone). No stand-alone prose cards. A module
   is informative collapsed (summary line of counts and status) and may carry one icon action.
2. **Glass surfaces with a subtle accent**: `AccentCard` / `glass-surface` only, the 3px left rail carries the module's tone (or the
   position colour on a player). Surfaces never get a second border style or a new fill.
3. **Section headers carry an icon**: 14px line glyph + small uppercase title (the `CompactModule` title). A page's step names are
   never repeated as module titles (the stepper says "Draft", the module says "On the clock").
4. **Symbols over words** for status (PlayerBadge); counts over sentences in summaries (`14/12 spots · cut 2 · QB2 RB5`).
5. **Avatar and OVR are one thing everywhere**: `PlayerAvatar` + `OvrGauge` (`PlayerListRow` stat), same size per density; a player
   never gets a second rating number.
6. **Spacing scale** (`--space-*`, mobile `spacing`): 4 / 8 / 12 / 16 / 24. 8 between modules, 12 inside a card, 16 page gutter. No dead
   space: a card with one line of text becomes a module summary.
### Vertical rhythm (spacing audit, 2026-12-24)

One scale for the gap between things, web and app. Source of truth `lib/designTokens.ts` `RHYTHM` (byte-identical twin); web `--stack-gap`, `--section-gap`, `--heading-gap`, `--title-gap` (globals.css); app `rhythm` (theme.ts). `check_design_tokens.mjs` fails when the three disagree.

| Token | px | Where |
|---|---|---|
| `stack` | 16 | card to card, module to module on a page (Today's content container; web `.today-shell` gap). One owner: the PARENT's gap. A card never carries its own outer margin. |
| `section` | 24 | before a headed group ("Also today", "This week"): `stack` plus a 8px lead (`.today-overview` margin-top, app `sectionLead`). |
| `heading` | 8 | a section heading to its content. |
| `title` | 4 | the page title to the freshness / status line under it, and between the clean lines of a reason. The title and its freshness lines are one head group (`data-testid="today-head"`, both platforms). |
| inside a card | 16 hero, 12 compact | `Surface padding="lg"` / `"md"`. |

Rules found by the audit: the app Today scroll content had no gap at all (each child hoped for a neighbour's margin, so the "Your 3 things" card touched the matchup card and the freshness line sat flush under the title); the fix is a `gap` on the container, never a margin on the child. A card must not carry a `minHeight` that outgrows its content on a phone (the Today matchup card left a dead block under its win bar): size to content, keep the floor for desktop alignment only, and give the skeleton the phone height (`BENTO_HERO_PHONE_HEIGHT`). A server reason joined with semicolons is shown as one clean line per clause (`reasonToLines`). Tailwind half steps (`gap-1.5` = 6px, `gap-2.5` = 10px, `p-3.5` = 14px) are off the grid: use the next scale step. Guard: `check_design_tokens.mjs` counts off-grid spacing and radius literals (including half steps) and WARNS when a count passes its baseline (`SPACING_BASELINE`, `RADIUS_BASELINE`); lower the baselines as screens migrate, never raise them.

7. **Actions**: the obvious ones are 44px icon buttons with an `aria-label` (trade, open team, draft), words only where the action
   is not guessable ("Cut"). One primary action per module.
8. **Motion** is the existing vocabulary only (`lib/motion.ts`): rise on entrance, count-up on numbers, nothing on lists over 24 rows.

### Applied: Fantasy Sim offseason (`SimGameOffseason`, app twin)

Before: a flat header card (kicker, three word chips REVIEW / ROOKIE DRAFT / ROSTER CHECK, a sentence), then full-height cards of prose,
IR / ROOKIE / OUT chips on every row and two text buttons. After: one hero (heading + 3-node icon stepper with a connector, done steps
get a check, the current step is ringed), then modules with a header icon and a counts summary: `2026 season` (9-5 · 3rd · Semifinal),
`Retirements` (2 retired · 1 yours), `Aging` (3 up · 2 down), `Your picks`, `On the clock` (R2 P5 · You pick now · 38 left, glows on
your turn), `Draft log`, `Roster` (14/12 spots · cut 2 · QB2 RB5, with a trade icon action), `Future picks`. The rookie board has no
Rookie badge (context suppression). The summary builders are the lib twin `simOffseasonSummary.ts`; `SimCollapse` is now a thin
adapter over `CompactModule`, so the Team tab and dynasty screens got the same module for free.
## Module templates (the catalog every page is built from)

Direction (coridian_): the data points exist; the problem is how they are represented. Every page is a short stack of a
small set of templates, and the Fantasy Sim uses the same templates through thin adapters. No module may be an empty
header when collapsed. The catalog lives in code, `lib/moduleTemplates.ts` (byte-identical web + app twin, listed in
`IDENTICAL` in `scripts/check_lib_twins.mjs`): `MODULE_TEMPLATES` (purpose, required props, collapsed-form rule, density
tier, min/max height, web and app component) and `SIM_TEMPLATE_ADAPTERS`.

| Template | Web | App | Collapsed form must show | Tier / height |
|---|---|---|---|---|
| Hero | `ui/ModuleTemplates#Hero` | `ModuleTemplates#Hero` | always open: big value + one context line + signed trend (sparkline from 2+ points, none otherwise) | T2, 88-120 |
| CompactModule / CompactSummary (the base) | `ui/CompactModule` | `CompactModule` | title + 1-2 line summary (`parts`), optional one action | T0, 56-96 |
| StatStrip | `StatStrip` inside `ui/ModuleTemplates#StatStripModule` | `DashboardStatRow` inside `StatStripModule` | "Power #3 · Starters #5 · Age 26.1" built by `statStripParts` | T3 |
| LinkModule (a CompactSummary that navigates) | `ui/ModuleTemplates#LinkModule` | `LinkModule` | same summary, arrow instead of +/- | T0 |
| Row (player / team / pick / trade asset) | `PlayerListRow`, `PickRow`, `StructuredRow` | `PlayerListRow`, `DraftPickAssetRow` | name + chip line; right edge = one action or number | T1, 56-72 |
| Section header | `SectionHeading` | `SectionHeading` | title + count/context; never alone | T0 |
| ActionBar | `SimActionBar`, `.bottom-stack` | `QuickActionsGrid` | max 3 labelled 44px actions; hidden if none | T0 |
| List + FilterRow | `PillRow` + `ui/FilterSheet` | `FilterSheet` | ONE 44px control row; the rest behind Filters | T0 |
| TabPage shell | `PageTabBar` | `SegmentedTabBar` | one tab row, 2-5 tabs, never a second | T0 |
| Empty / Error / Loading | `EmptyState`, `ErrorState`, `Skeleton` | `EmptyState`, `ErrorState` | title + reason + one next step | T1 |
| TrendChart usage | `ui/TrendChart` | `TrendChart` | `variant="compact"` sparkline beside a number | T2 |
| InsightLink | `ui/InsightLink` | `InsightRow` | the stat itself, tappable | T0 |

Pure builders in the lib twin keep the two platforms identical: `statStripParts`, `listSummaryParts` ("3 alerts · Gibbs out"),
`trendModel` (delta, direction, tone; `higherIsBetter=false` for ranks), `heroParts`, `collapsedVerdict`.

**The collapsed-form rule (lint-style, enforced).** A collapsed module renders at least `MIN_COLLAPSED_CHARS` (12) characters of
real data; placeholders ("—", "Loading…") do not count and a title never counts. Enforced three ways:
`collapsedVerdict` (lib), `collapsedModuleProblems(container)` in `ui/assertCompactInformative.ts` (page tests assert
`expect(collapsedModuleProblems(container)).toEqual([])` on Today and My Team), and a source scan in
`ui/ModuleTemplates.test.tsx` that fails if any `<CompactModule>` in `web-next/src` or `mobile/src` lacks `parts`/`summary`.

**Fantasy Sim adapters** (no template of their own): SimFold (CompactModule + `simSummaries`), SimDraftHero (Hero + bar),
SimDraftRow / SimPlayerLine / SimRosterLine (Row), SimDraftBoard filters (List + FilterRow), SimActionBar (ActionBar),
SimNotice (state), SimGameHome modules (CompactModule via `simInboxParts` etc.), SimGameTeamSheet / SimPlayerSheet (Sheet tabs).

**Row rule for repeated facts.** A fact every row of a list repeats (the same drop candidate, the same "of $81 remaining") is said once
for the group (`lib/waiverGroups.ts`: `sharedDropCandidate`, `sharedBidNote`), and a row only states it when it differs. A row whose whole
surface is tappable has no chevron.

**Phone-only chrome.** `md:hidden` is guarded globally in `globals.css` (an unlayered `display` rule used to beat the Tailwind utility and showed
the phone header on desktop, stacked above the real one).

**Trade ideas** (Trade Hub, Trade Finder, GM Plan) are `CompactModule`s: the partner is the title, the summary is
`lib/tradeIdeaSummary.ts` ("+450 · J. Gibbs for C. Olave +2 · Fair · High confidence", names already `J. Surname`), and the
former card (tags, posture, package, odds, meters, share) is the expanded body. Trade History rows, Trade Analyzer's secondary
verdict blocks, Games league odds / what-if / leaderboard, Draft Center posture / picks / signals and the Live Draft sections follow
the same rule.

Rollout status per page: `docs/audits/2026-11-module-templates-rollout.md`.

## Player anatomy (2026-11-14: row, compact card, trade card, bar row, peek sheet)

coridian_ picked these from `docs/audits/2026-11-module-variant-sheets.md` (sheets 1 and 3). One set of templates serves
FantasyDesk (`mode="desk"`) and Fantasy Sim (`mode="sim"`); the logic is the byte-identical lib twin `lib/playerAnatomy.ts`
(`playerRowModel`, `fairnessMeter`, `barFractions`, `nextOpenId`, `nextSheetSnap`, `orderPlayerSheetTabs`, `AVATAR_SIZE`).

| Template | Web (`components/ui/`) | App (`components/`) | Where it is used |
|---|---|---|---|
| `PlayerAvatarSlot` | `PlayerAvatarSlot.tsx` | `PlayerAvatarSlot.tsx` | inside every template below; never placed by hand |
| `PlayerAccordionRow` + `usePlayerAccordion` | `PlayerAccordionRow.tsx` | `PlayerAccordionRow.tsx` | Players, My Team roster (web + app) |
| `CompactPlayerCard` | `CompactPlayerCard.tsx` | `CompactPlayerCard.tsx` | trade sides, bar rows |
| `TradeCompactCard` | `TradeCompactCard.tsx` | `TradeCompactCard.tsx` | Trade Hub, Trade Finder, GM Plan ideas (`TradeIdeaCardView` web, `TradeIdeaCard` app) |
| `RankRow` (bar row) | `RankRow.tsx` | `RankRow.tsx` | Waivers add rows (web bar), standings next |
| Peek sheet (PQV) | `PlayerQuickView` + `SheetHandle snap/onSnap` | `PlayerQuickViewSheet` grip | every player sheet |

- **Player row (module 3, 2027-01-01; replaces the old compact row)**: ONE row everywhere a player is a list item. Photo at the `card` tier
  (`PLAYER_ROW_TIER`, 44 design px, drawn 53 with `photoPx`; same drawn size on every page, no per-page `avatarSize`). Name 16 semibold
  (`--text-body-lg` / `FS.bodyLg`), never cut (`PlayerName` ladder, or it wraps). Under it ONE 13px secondary meta line
  (`PlayerMetaLine`, `--text-label` / `FS.label`) that starts with the position word, bold in its position colour, then team, age or the page's
  facts ("QB · DET · Age 24"): built by `positionLeadParts` (`lib/playerMetaFit.ts`), never a pill. A row that stands for a lineup slot keeps the
  slot readable before it ("FLEX · RB · MIN"). Injury: colour text or the existing injury chip on its own line under the meta line. Right side:
  ONE plain number (`RowValue`: 17 bold `--text-title-sm` / `FS.titleSm`, normal text colour, no teal) with a 12 muted sentence-case label under
  it ("Value", "Overall", "Projected"); only existing meaning colours stay (green money and gains, red injury, yellow Questionable). No `.pos-accent`
  side bar on rows, a hairline between rows, 64 minimum height (`PLAYER_ROW_MIN_HEIGHT`), rows live in the normal glass card. Badges, role chips,
  grade tiles, headline, note, actions, checkbox and expand-in-place are unchanged (photo and name open the pop-up, the rest expands). The meta
  joint is non-breaking spaces: a plain trailing space inside a flex item was collapsed and drew "DET ·Age 24" (a real web bug, fixed).
  Exceptions that keep the small card with pill and bar: trade cards and two-sided matchup cards (`CompactPlayerCard compact` / `stacked`),
  avatars that are not in a row, dense multi-column tables, the grid layout of the app's `PlayerIdentityRow`.
- **Expanded (V2 tile)**: the tapped row swells in place into a glass tile (cyan border for the selection, no gold) with PROJ / VALUE / TREND /
  OVR / page facts, then actions. Gold only on the single primary action (`primaryAction`); the secondary is "Open profile" (the PQV). **One open at a time**
  (`usePlayerAccordion`, `nextOpenId`). Never remove information: anything the old row showed (OVR, position rank, sorted stat, IDP basis, compare link)
  is in the tile.
- **Sim**: `mode="sim"` shows GRADE / ADP / PROJ only. The sim branch of `playerRowModel` has no path to a numeric OVR or the trade value (unit-tested), and
  trade cards use plain words (`fairnessMeter(..., "sim")`: "A better deal for you").
- **Trade card**: title (partner + balance), a compact player card per asset on a give and a get side (avatar included, tap opens the sheet), a fairness
  meter row (marker on a centre-anchored track, label from the server band or the meter), details ("Show details") expand in place.
- **Bar rows**: `barFractions` turns bids / points-for into 0..1 shares of the largest, drawn as a mini bar under the row; one trailing number.
- **Peek sheet (1b)**: the player sheet opens at about two thirds height (`SHEET_SNAP_PCT.peek` 66%; coridian_ 2026-11-14 "opens too small") with the header and the pill row; dragging the handle up
  (or tapping it) goes full (92%); a fixed height means switching pills never moves the sheet. Pills are the one `Tabs` row in the order Overview, Stats,
  Outlook, History, Scouting (then Profile) via `orderPlayerSheetTabs`; sim hides Scouting when it has none. Sticky tabs and the min-height rule of
  "Sheet tabs" are unchanged; drag-down from peek is still the dismiss gesture.
  **Peek is compact (coridian_ "PQV glitch", 2026-11-14: the pill row sat clipped under a hero-sized header).** At the peek snap the header is
  compact: 56px avatar, name, position / team / age pills, ONE summary line standing in for the three tiles ("Score 64 · Value 60 · ▼ 22%"),
  the signal chips on one line; the archetype pill, tiles, rank line, depth-chart / mismatch notes and the "what do Value, Overall and Tier
  mean" row belong to the full snap. Moving between snaps animates (web: height / avatar size / opacity transitions, off under reduced
  motion; app: `LayoutAnimation`), nothing jumps. The peek HEIGHT is computed from the content, not a fixed 56%: `peekSheetHeight` (lib twin
  `playerAnatomy.ts`) = pill-row bottom + one content block (`PEEK_FIRST_LINE_PX` 150) + bottom inset, clamped to 65-75% of the screen. Web
  measures the pill row into `--pqv-peek-h` (CSS keeps 65dvh as first-paint fallback); app measures the sticky strip's `onLayout`. Guard:
  `scripts/sim_layout_playwright/pqv_peek_geometry.mjs` (real `PlayerQuickView` at 390x844 and 360x640: every tab inside the sheet's visible
  area and tappable, 56px avatar at peek, 112px at full, an in-between size observed while expanding). The avatar resizes on ONE node (`.pqv-avatar-glow` width/height; the headshot fills it at 100% and is never scaled): Tailwind preflight's `img { max-width: 100% }` once squeezed a scaled 112px photo into a 28x56 oval at peek (coridian_ 2026-11-14), so the guard asserts wrapper and image are the same square at peek, full and every mid-transition frame, with a photo and with initials, under preflight rules plus `playerAnatomy` unit tests.

**The avatar is REQUIRED (coridian_: "properly implemented, not a band-aid").** A template takes a `player` (`PlayerRef`) and draws the avatar itself in
`PlayerAvatarSlot`: always the first, leading slot, sized by tier (`AVATAR_SIZE`: dense 28, row 36, card 44, sheet 56), tier ring, and initials when
there is no photo or it fails to load (generated Fantasy Sim players have none). No module may render `<PlayerName>` outside a template that provides the
avatar. Enforced by `lib/playerAvatarRule.test.ts` (source scan of web and app: a file that renders `PlayerName` must reference an avatar template, or be
on the explicit allowlist; an allowlist entry that now has an avatar fails so the list only shrinks) and `ui/PlayerTemplates.test.tsx` (each template renders the slot).
Allowlist kinds: TEXT (a sentence, headline or tooltip where a picture makes no sense) and TODO (not yet on the templates).

Not yet on the templates (the TODO allowlist is now empty; these are pages the source scan cannot see): Waivers app add rows and web Explore tiles, Live Draft rows, News, Trade Analyzer pickers (`TradePickerSheet`),
Draft Center, League Recaps, Matchup lineup, Standings (RankRow exists, page not yet moved), Sim roster / draft board / inbox (`SimDraftRow`, `SimPlayerLine`, `SimRosterLine`
should become `PlayerAccordionRow mode="sim"`, and the Sim trade inbox `TradeCompactCard mode="sim"`). Done in the avatar sweep: Manager/Opponent profile, Sim team card / history / draft grid / retirements, sample league, public trade analyzer.

## Every player and pick is tappable (2026-11-14, coridian_: "why can't I tap on the player")

Standing rule: a player (name, avatar, row) or a pick shown **anywhere** opens the shared quick view on tap: the Player Quick
View peek sheet for a player (Fantasy Sim opens the sim PQV by the sim player id, FantasyDesk the real one) and the pick
detail for a pick (Fantasy Sim: `SimPickSheet`). It is built into the templates, so a screen cannot forget it.

- **Default, not opt-in.** `CompactPlayerCard`, `PlayerAvatarSlot`, `TradeAssetCard` (a `TradeCardAsset` player or pick),
  `PlayerAccordionRow` and `SimPlayerChip` are tappable out of the box: a real button (role button, 44px / 44pt minimum, the
  shared press feedback: the global button rule on web, `PressableScale` on the app) labelled "Open <name>". Web:
  `components/ui/PlayerOpenContext.tsx` (`PlayerTap`, `PickTap`); app: `components/PlayerOpenContext.tsx`; pure rule in the
  `lib/playerTap.ts` twin (`canOpenPlayer`, `playerOpenLabel`, `isValidNonInteractiveReason`).
- **Who opens what.** `usePlayerOpener()` resolves, in order: an explicit `onOpen` on the call, the nearest `PlayerOpenContext`
  provider, then the real Desk PQV. The Fantasy Sim game screen provides `PlayerOpenContext` (maps the ref to the sim sheet) and
  `PickOpenContext` (the pick sheet), so every shared template inside the game opens the sim views with no per-call wiring.
  A player with no id (generated rookies, sample rows, prospects) stays plain text. Desk picks have no detail screen on web and
  stay plain.
- **Opt out only with a reason.** `nonInteractive="the row button around it already opens the player"` (a real sentence, 12+
  characters) is for a template inside another tap target that already does something (a picker row that selects, a card that is
  one button, a link to the player's public page). A nested tap target inside another is a bug: `TapScopeContext` makes a nested
  `PlayerTap` render plain, and the source scan fails a template placed inside a `<button>` / `<Link>` / `<Pressable>` without
  `nonInteractive`.
- **A row that both expands and links** (`PlayerAccordionRow`, the waiver recommendation row): the **avatar and the name line open
  the PQV**, **everything else in the row (stats line, trailing figure, padding) expands it in place.** On web the expand control
  is a full-row button underneath the content (`pointer-events-none` content, `pointer-events-auto` on the avatar and name); on
  the app the avatar / name `Pressable`s sit inside the row `Pressable` and win the touch. Never put a second tap target in the
  trailing slot; use `trailingAction`.
- **Guard.** `scripts/check_player_tap.mjs` (CI job `lib-twins`, also run by `web-next/src/lib/playerTap.test.ts` and
  `mobile/src/lib/playerTap.test.ts`) fails on a `nonInteractive` without a reason, a template nested in another tap target, a
  template file that stopped routing through `PlayerTap` / `PickTap`, and any **new file that draws a bare `<PlayerAvatar>` or
  `<PlayerName>`** outside the `RAW_ALLOWLIST` (each entry says why that file is exempt or wires its own tap). Use a template
  instead. Unit tests: `ui/PlayerTap.test.tsx`; browser checks: `scripts/sim_layout_playwright/player_tap.mjs`.

## Player row anatomy (shared by FantasyDesk and the Fantasy Sim)

`PlayerListRow` is THE row: line 1 name (+ the one status chip), line 2 muted meta (TEAM, age, bye), line 3 the **chips
under the name**: labeled stat chips (PROJ / OVR / ADP / EDGE; in the Fantasy Sim the OVR slot is a LetterGrade and there is no EDGE) then page tags (max 2 plus "+N"), then optional
`chipsExtra` (small inline controls such as a Queue toggle). The chip line is indented to the name, **wraps instead of
clipping**, and nothing sits at the far right except **one trailing action** (`actions`). The Sim reuses it through
`SimDraftRow`, `SimPlayerLine` and `SimRosterLine`; do not build another row.

## Fantasy Sim: no internal rating, ever

The model's trade value is the sim's own rating, so it is never shown: no "Value"/"Trade value" label, chip or tile, no numeric OVR, no
overall / position rank and never a sort by it. coridian_ (2026-11-14): a numeric OVR is a tell ("I just draft the highest value players
and it works"), so the sim shows **letter grades** like Madden / 2K. Trades describe a deal in plain words (`simDealWords`), never numbers.

### Fantasy Sim letter grades (web + app)

- **`LetterGrade`** (`ui/LetterGrade.tsx`, app `components/LetterGrade.tsx`, rules in the byte-identical twin `lib/simGrade.ts`): 12 bands
  A+ .. F in a tinted capsule (same recipe as `PlayerBadge`). The ramp is five existing tokens: **green** (`success`, A), **cyan**
  (`accent`, B), **gold** (`action` / app `premium`, C), **orange** (`warning`, D), **red** (`danger`, F); +/- share the tone. The letter
  keeps the primary text colour (lightly mixed with the tone) so contrast holds in both themes. A "?" marks a scouting estimate (rookies);
  `size="lg"` also prints the range ("B-/B+"). The accessible name is the full read: "Grade B plus, strong starter. Scouts are unsure: B to
  A minus." No grade renders an invisible placeholder with the same footprint so list columns align.
- **Sim rows** (`SimPlayerLine` / `SimRosterLine` / `SimDraftRow`) are `PlayerAccordionRow mode="sim"` (see "Sim roster rows: one Move
  button" below). The grade is `LetterGrade size="xs"`: a small rounded tile at the END OF THE STATS LINE ("LAR · Age 31 · Bye 11 · PROJ 17.7
  [A-]"), no "GRADE" word, the scouting "?" a dim superscript ("B+" with a small "?"), never "A-?" in a capsule. Chosen over a corner badge on
  the avatar (it covers the photo and is hard to scan) in the 2026-11 mockup (`grade-variants.png`: right-edge tile vs avatar corner; the right
  edge itself is now the Move button's slot). `PlayerListRow`'s `grade` stat (capsule) remains for the lists that still use it. The real
  FantasyDesk keeps `OvrGauge` and its numbers.
- **`GradeBar`**: one position attribute (label, coarse bar tinted by the grade tone, letter), in the sim quick view's "Attributes" section
  with the line "From usage and history. Graded on their own: they do not add up to the overall grade."
- **`GradeLegendSheet` / `GradeLegendButton`**: every band and what it means, what "?" means, what the attributes are. The hero `GradeTile`
  opens it.
- **Player Quick View in the sim**: `simSections.heroGrade` replaces the Player score ring; the Value tile, the overall / position rank line
  and the model radar do not show (`PlayerQuickTop` `ring` slot, `GradeTile`). The Overview tile reads "Grade".
- Where it shows: draft room and board, Players / waivers, rosters and team sheets, league rosters, trades and the block, recap
  players, carousel rows, the draft hint, team cards (top assets), the quick view hero.
- Tests: `lib/simGrade.test.ts` (web vitest + app node:test), `ui/LetterGrade.test.tsx`, `SimPhoneLayout.test.tsx`, `SimPlayerSheet.test.tsx`;
  server: `tests/test_sim_grades.py` (including "no API response contains the raw overall"). Calibration: `docs/audits/2026-11-sim-letter-grades.md`.

### Sim roster rows: one Move button (web + app, 2026-11)

coridian_: "there should not be 3 buttons next to the player. It should be one button, and if we need more buttons, it should expand."

- A roster row (lineup starter, bench, IR, taxi, offseason cut-down) has ONE always-visible trailing control: the Move button (`SimMoveButton`,
  an icon, `aria-expanded`). The whole row is also a tap target. Both toggle the same in-place expansion (the shared accordion state:
  `SimRowAccordion` wraps the game screen, so ONE row is open at a time). No "+", no swap arrows, no "Cut" text link beside the player.
- The open row shows the facts (GRADE, ADP, PROJ) and the inline **strip** (`SimMoveStrip`, `lib/simMove.ts` decides the actions): only
  what is possible now, one primary (Swap in / Activate / Promote / To IR / To taxi, first that applies), then Block, Profile, and Cut last
  (danger, asks "Cut Surname?" with Cut / Keep). Swap in reveals slot chips ("WR2 for Smith", "FLEX empty"); a starter gets "Change WR1"
  (opens the slot's candidate sheet, since choosing a player needs a list). A full taxi squad offers "Swap onto taxi" with the taxi players
  as chips. A move the rules forbid is NOT drawn as a disabled button. Activate / Promote is never forbidden (hurt or not): on a full
  roster it opens the "Make room for Name" sheet (the active roster as shared roster rows, Cut / To IR / To taxi per row) and the server
  does both in one call (`make_room`). A move the server refuses shows its message under the strip.
- Expansion and collapse animate height + opacity through the shared `Collapse` (see "Presence"; measured height, none under reduced motion, web and app).
- Rows whose trailing slot is not a move keep exactly one control: Draft (draft board / queue; the queue's up / down / remove moved into
  the open tile), Start (slot picker), Block / Remove (trade block). Draft-board Queue and the "simulated player" note live in the open tile.
- `extra` info (owner on league lists, "Starting elsewhere") and non-status tags are in the open tile, so every row stays two lines.
- Tests: `lib/simMove.test.ts`, `SimMoveRow.test.tsx` (exactly one trailing control, strip lists only possible actions),
  `SimGameDynasty.test.tsx` (IR / taxi via the strip).

## Notice toast (auto-dismiss)

`SimNotice` is the shared notice. A confirmation the player caused ("Trade completed") removes itself after ~4s, a warning
after ~7s, an error never (`noticeDismissMs` in `lib/compactModule.ts`, same on web and app). A new message restarts the timer.

## One tab row, one filter row

A page has ONE tab row. `PillRow variant="scroll"` shares a short row's width equally (no empty bordered box after the
last tab) and scrolls only when its labels overflow; the app's `SegmentedTabBar scrollable` does the same. Filters and sort
share one compact row (`draft-filters`: position pills plus a sort control), never one strip each.

**One tab row, one control row (2026-11 pass 3).** When a page already shows its family strip, the page's own views
(Waivers: Recommended / Explore / Watchlist; Games: Season Outlook / Pick'em; Recaps: Recaps / Roundup / History / Storylines)
are a `ui/ViewSelect` (a 44px native select) in ONE compact control row together with that view's filters (Waivers: the
All/Add/Stash/Watch select, or search + Filters), never a second tab row. App twin: `FilterDropdownButton` labelled "View"
(+ "Show" / `FilterSheet`) in a `controlRow`. Pages with no family strip (Draft Center, GM Plan) keep their one `PillRow`.

**One control row (UI audit batch H, 2026-11-17).** `ui/PageControls.tsx` (`PageControlsRow` + `PageControl`, a portal into the row's slot) puts a page's view switch and filters on ONE 44px line, then `--page-top-gap` to the first module: Players = view select (Players / Prospects) + search + one Filters button (position, age, status, health, roster, sort, stat view all live in the sheet); Prospects = view select + Show + Scouting view selects; News = NFL / My League select + (NFL) News type filter or (My League) recap view + week selects; Games = view select, with the odds sentence as a note under the card instead of a heading block. The News roster PFP strip is a collapsed compact module. Pages render `<PageTitle>` directly (no empty `<header>` that adds a 16px gap). `module_scan.mjs` budgets are 110px at 390px; Sim Home is now scanned too (Sim Team / League / Players need the bottom-pill navigation and are not reachable by the scan yet).

**One control row, app (UI audit batch H, 2026-11-17).** `components/PageControlRow.tsx` (`PageControlRow`, `ViewSelect`, `WeekSelect`; twin of web `ui/PageControls.tsx`) is ONE 44pt line of `FilterDropdownButton select` controls and one `FilterSheet`, with `PAGE_TOP_GAP` (12) below it. `PAGE_TOP_GAP` is the single source of spacing under the header chrome: `PageFamilyTabs` ends with it, so the row (or first module) sits exactly that far below. Players = view select + search + Filters (position, age, status, health, layout in the sheet); Prospects (and the standalone CollegeProspects route) = view select + Show + Scouting view, no description paragraph in the base view; News = section select + News type (NFL; the roster PFP strip is a collapsed CompactModule) or recap view + week select (My League, replacing the week strip); Games = view select with the odds sentence as a note under the card. Not in the app: Players sort / roster / stat-view filters and the History / Storylines recap views (no native screens yet).

## Page tab families and glass chrome (2026-11)

Related pages are tabs of one page family (`lib/pageFamilies.ts`: Trades, Team, League), rendered by `PageTabBar` over
`PillRow glass` (sticky, scroll-snap, cyan glass active pill). Each tab keeps its route. App: `components/PageFamilyTabs`
(SegmentedTabBar scrollable over the same `lib/pageFamilies.ts`; `lib/pageFamilyRoutes.ts` maps a tab to its screen, imported
leagues only get the tabs they can open) on MyTeam, Players, Waivers, Matchup, Trades (Hub/Finder/Analyzer switch in place,
History opens its screen), Teams, Recap and Games. The phone footer
(`BottomTabBar`) uses the same glass tokens. Plan: `docs/audits/2026-11-menu-consolidation.md`.

## Sheet tabs (quick views that would otherwise scroll long)

Rule: a pop-up that scrolls past about one and a half screens groups its content under the shared `Tabs`
(`components/Tabs.tsx`, app `components/Tabs.tsx`), never one long page. The pop-up shell is unchanged (it still goes
through `useOverlay` / `PopupShell` / `Sheet`, so the one-pop-up-at-a-time, Back and X rules in "Overlays" hold).

- **Plans live in a lib twin**: `lib/sheetTabs.ts` (byte-identical web + app, listed in `IDENTICAL` in
  `scripts/check_lib_twins.mjs`) decides which tabs a real-league sheet has, so both platforms group the same content
  under the same names. A tab with nothing to show is dropped; the first tab always exists and carries loading /
  upsell / empty states. Tests: `lib/sheetTabs.test.ts` (both trees), `Tabs.test.tsx`,
  `ManagerProfileSheetTrades.test.tsx`, `PercentileExplorerSheet.test.tsx`.
- **Sticky strip**: web `Tabs` wraps the strip in `.tabs-sticky` (position sticky, top 0, frosted glass, so content slides
  under it). Opt out with `sticky={false}`. App: `useTabs()` returns `{ bar, panel }`; a sheet makes the bar a direct
  child of its `SheetScrollView` and pins it with `stickyHeaderIndices` (Player Quick View: index 2 = top bar, hero,
  strip), or puts the bar above its ScrollView (Manager profile) so only the panel scrolls. `<Tabs>` is the unpinned
  stack of the same two pieces.
- **Docking (bug fix 2026-11)**: a sticky `top` is measured from the scroll container's CONTENT edge, so `top: 0` in a
  padded sheet floated the strip a padding-height below the header with scrolled content showing in the gap. `Tabs`
  now measures the real scroll container (`stickyTabsOffset` in `lib/sheetTabs.ts`: `top = dock - paddingTop`) and the
  sheet may set `--tabs-dock` on that container for chrome floating over it (PQV: the close X, via `chromeDock`).
  The backing is opaque and `::before` extends it up to the container edge. Geometry guard:
  `scripts/sim_layout_playwright/sheet_tabs_dock.mjs` (strip top == chrome bottom within 1px, no content above it, at
  peek and full heights; fails on the old `top: 0`) plus `tabsStickyCss.test.ts`. On the app, RN pins sticky headers
  to the ScrollView edge (no padding offset) and the strip backing is already opaque.
- **No layout jump**: the panel keeps the tallest height it has shown as its minimum (`nextPanelMinHeight`), so a short
  tab after a long one never pulls the sheet or the strip.
- **State**: the open tab is remembered per surface id for the session (`lib/sessionTab.ts`); anything that must survive a
  tab switch (search text, scrubbed bucket, selection) lives in the sheet's own state, not inside a panel, because panels
  are lazy and unmount when hidden. The slide between panels is off under reduced motion (CSS media query / OS setting).
  Swipe-to-dismiss is untouched (a drag still starts from the handle, or the body only at scroll top); tabs are tapped,
  not swiped, so they never fight it.
- **Fantasy Sim isolation**: sim sheets (SimPlayerSheet, SimGameTeamSheet, sim sections of the PQV) keep their own plans;
  `sheetTabs.ts` knows nothing about the sim and the sim tabs never render real news.

| Sheet | Tabs | Web | App |
|---|---|---|---|
| Player Quick View (real) | Overview, Outlook, Stats, Profile | yes | yes (sticky strip) |
| Player Quick View (sim) | Overview, Outlook, Scouting, History, plus Stats/Profile for real-backed | yes | yes |
| Sim team sheet | Overview and more | yes | yes |
| Manager profile | Overview, Tendencies, Trades | yes | yes (strip pinned above the scroll) |
| Percentile explorer | chart + comparison stay on top; tabs In this bucket, Find a player, My roster | yes | yes |

Left as they are (short or already segmented): trade picker (Players / Picks segmented control), Matchup swap sheet,
share previews, filter sheets, alerts dropdown.

## Charts: one module (web `ui/TrendChart` + mobile `TrendChart` + `lib/chartSeries.ts` twin)

Every line / area chart goes through `TrendChart`; never hand-roll an SVG path or add a charting library for a trend.
Data rules live in `lib/chartSeries.ts` (byte-identical twin, tested in `chartSeries.test.ts`):
- A bye / missed / injured week is a gap row (`y: null`, optional `gap`): the line breaks, a dashed bridge crosses it and a
  muted hollow marker sits on it (tap for "Bye week"). Never a blank hole.
- One played point renders a labelled stat with a mini bar ("Not enough weeks yet for a trend"), not a lone dot; no data
  renders a short sentence. 2-3 points get value labels and bigger dots.
- Axes: nice ticks, optional zero baseline, `clamp` (ratings 0-99), exact `yDomain` + `invertY` for ranks; monotone smoothing.
- `variant="compact"` is the axis-free sparkline for compact modules. Tap / hover / focus a point for the tooltip.
- Draw-in animation only under `prefers-reduced-motion: no-preference`. Tokens only.
Adapters: `WeeklyPointsChart` (weekly points, optional projection band), `RatingHistoryChart`, the season-review rank journey.
Not trend charts (left as is): `ModelRadarChart` (radar), `CircularProgressRing`, progress bars.

## Bottom chrome: one sticky mechanism

Everything pinned to the bottom of a phone screen (tab bar + action strip, Fantasy Sim bar + orb, GM orb) is an in-flow
`position: sticky; bottom: 0` element: `.bottom-stack` (full-width) or `.bottom-rail` (zero-height rail, orb absolute in it).
Never `position: fixed`, never JS-placed. Sticky is clamped to its parent's box, so the parent must span the whole document:
html/body never get a fixed height (body is `min-height: 100dvh`), and the column chain uses `flex-auto`, not `flex-1`/`min-h-0`.
`lib/bottomChrome.test.ts` guards this; `scripts/sim_layout_playwright/footer_pin.mjs` checks it in a browser.

## Fantasy Sim UI pass (2026-11-14)

Audit and status: `docs/audits/2026-11-sim-ui-pass.md`. New shared pieces: `SimProgressBar` (web + app `SimGameParts`), `lib/simHub.ts`
(saved-game rows), `reviewSectionParts` (every Season in Review section is a `CompactModule`, never a bare header), `simHeroTiles` /
`simOutlookTiles` / `simProfileRead` (the sim player sheet: the hero shows This week + ADP, never Value or Usage; Outlook tiles + an
always-drawn projection chart; a "Scouting read" for players without a generated scouting report), `simLineupParts` / `simBenchParts` /
`simStandingHero` / `simMenuHero` / `simRulesParts` (Team tab, Standings hero, Game menu), and `SimTeamCard dense` for pickers.

## Players-first stacks (2026-11-14, coridian_ picks from the variant sheets)

Picks: `docs/audits/2026-11-module-variant-sheets.md`. Shared by FantasyDesk and Fantasy Sim, web + app via lib twins
(`statusHeader.ts`, `recapCard.ts`, and additions to `matchupModules.ts`, `simDraft.ts`). Cyan is the one primary action
colour in these modules (`Button` primary); gold is premium meaning only. The sim never shows a numeric rating or Value:
projection, ADP and letter grades only. Every player render uses the shared `PlayerAvatar`.

### StatusHeader (hero + module stack, V2 "players-first")
`ui/StatusHeader` / app `StatusHeader`: status ring (`StatusRing`: pct + centre text), up to **3** mini stats, "Needs your
attention" list of up to **3** player rows (`PlayerRow` + avatar; a row with `detail` expands inline with an Open link; the
right edge is one figure or one letter grade), then the one primary action, then `children` (CompactModules). The page
passes a `StatusHeaderModel` from the pure builders in `lib/statusHeader.ts`:

| Page | Builder | Ring | Rows |
|---|---|---|---|
| Today (`TeamStatusHero`) | `buildTodayStatusHeader` | win chance | `splitTodayAttention`: lineup holes (`lineupAttentionItems`) + single-player Needs-attention items |
| My Team | `buildTeamStatusHeader` | team value percentile | `rosterAttentionItems` (starters out / bye / injured) |
| Sim Home | `buildSimStatusHeader` | this week's win chance | `simHomeAttentionItems` (starters out, uncovered byes, best waiver target) |

Nothing is dropped: an entry leaves the plain "Needs attention" card only when a player row now says the same thing;
the Lineup / Standing / Position rooms modules stay under the header. Rows reuse the existing `PlayerRow`; when the compact
V1/V2 `PlayerRow` lands, swap it inside `AttentionRow` only.

**My Team Fix lineup (Apple polish):** when a starter is flagged, `Fix lineup` is ONE full-width primary (cyan) button directly under the Starters list (`RosterSection` `after` slot, web and app), not a small secondary button above it. The open-slots and basis notes stay above the list.

### This week overview (Today, 2026-11-28, owner: "a quick overview of your team ... at quick glance")
Today lists problems only, so a fine week was nearly empty. Today now shows the approved **bento**: a matchup hero, then the **This week** tiles.
The model is unchanged: ALWAYS the same six rows, built by ONE model (`lib/todayOverview.ts` `buildTodayOverview`, byte-identical web /
app twin); the model's order stays Lineup, Waiver adds, Trades, News, Next week, Playoffs, the display order is `BENTO_SLOTS`
(`lib/todayBento.ts`, also a twin). Phone / 2 columns (2026-12-09, owner: the square Lineup tile "looks forced"): wide **Lineup** (the swap
as OUT face -> IN face, names, "+1.5 pts", Fix on one row; several issues add "2 to fix" + "see all"; fine = "6/6 starters active", Set, a
face stack), wide **Waiver add**, wide **Trade**, **Playoffs + Next week** (halves), wide **News** (face, 1-2 line headline, age). Desktop
>= 1280 (12 columns, waiver and trade live in the rail): two full 6+6 rows, lineup + news then playoffs + next week (`desktopSystemCss.test.ts`). Web `components/TodayOverview.tsx` + `components/TodayMatchupCard.tsx`, app twins of the same names.
- **Phone structure (2026-12-22, owner-approved "Do this first")**: below 1024 (and in the app) Today reads: the ranked **Do this first** hero
  (`lib/todayFirst.ts` `buildDoThisFirst`, `queue.all[0]`, one primary button), the matchup card, then **Also today**: the overview rows with
  something to do (`alsoToday`: waiver add with a money-green Bid chip, trade with a value Delta chip, news, and the lineup row only when more
  swaps sit behind the hero) as short rows in ONE grouped glass surface (category tile, faces, one-line title with `PlayerName`, chip, chevron;
  a tap opens the row's panel), then **Playoffs + Next week** halves, "N more in GM Plan", All clear. The folded tiles (lineup / waivers / trades /
  news with something to do) are hidden below 1024 (`.today-phone-folded`) and not drawn in the app; handled rows keep their quiet tiles. The
  desktop cockpit and Top-moves rail are unchanged.
  **More (2026-12-26 polish)**: below 1024 and in the app, Playoffs and Next week are one grouped "More" list (`moreToday` in the `todayFirst.ts` twin: category tile, status line, a chip from the row's own data (playoff odds, the next week number), chevron, tap opens the row's panel) instead of two half tiles; the tiles stay on desktop. `todayFirst.ts` is an IDENTICAL web / app twin; nothing is estimated.
- **Hero** (`TodayMatchupCard`): "WK 12 · LIVE", both teams (shared `TeamNameLink` avatar + name + record, taps open the team sheet),
  the two big scores, a "13% to win" chip, a thin win bar and the one "Best move" line (muted "No better lineup move right now" when
  there is none). The trailing / leading chip and the win chip are amber / green / cyan, **never red** (`todayMatchupRing` maps the sim
  band's "danger" to amber; trailing is amber).
- **`Tile`** (web `components/ui/Tile.tsx`, app `components/Tile.tsx`): THE glass tile: category icon tile + kicker, content, optional chip.
  ONE status signal per tile (the chip / figure): a categorised tile draws NO coloured dot (screen-reader name only). Tiles are never a fixed
  height: they size to their content above a per-span minimum (`BENTO_HALF_MIN_HEIGHT` / `BENTO_WIDE_MIN_HEIGHT`) and the grid row stretches
  half tiles to equal height (a fixed 168 / 156 clipped the Lineup faces + Fix on a real phone). Only the hero is fixed (`BENTO_HERO_HEIGHT`).
- **Loading**: `SkeletonTodayHero` + `SkeletonBentoGrid` (`Skeleton.tsx`) render the same `Tile` shell from the same `BENTO_SLOTS` and
  minimum heights, so nothing jumps (pinned by `TodayOverview.test.tsx`).
- **Tile content** (the model's `big` / `caption` / `ring` / `chip` / `reason` / `faces` / `give` / `get` / `partner`; nothing is
  estimated, a field with no data is simply not drawn and the tile says why in muted text): Lineup `9/9 starters active` + face stack, or
  the issue told ONCE (the swap, "Start Vele over Williams \u00B7 +1.5", or "2 to fix" + the first swap) + Fix (never a count + caption + chip repeating it); Playoffs odds ring + standing + record + the server's own playoff-status line when it has one (no "need N wins" note: no data for one); Waiver face, name, pos / team,
  `-> drop` face + name, bid chip, one-line reason, Claim (no roster % : no data); Trade give / get face stacks, partner, value chip,
  deadline, View; News face + age + "N new", headline (2 lines, cut at a word boundary by `wordClamp`); Next week the bye count. Names and lines truncate (one line, two for
  a headline); never three.
- **Detail panel**: a tap on a tile opens a full-width panel under its grid row with the lines the old rows had behind their tap (each lineup
  fix with its own Swap, the add / send / get lists, the power rank, projected record) and, for the tiles with no room for a button (Playoffs
  My Team, News Swap / Lineup / Read, Next week Plan), the action; the News panel holds the full feed (`#alerts` opens it).
- **Waiver stability**: the waiver tile used to flip between "Add X" and "No adds worth it" from one load to the next. Cause: the server files
  the waiver tile as `top_priority` only when it is the primary recommendation, and as `waiver_opportunity` when another tile outranks it
  (the full Dashboard pass adds the trade tile after the first pass). The client read only `top_priority`. `decisionQueue.isWaiverAddItem`
  now accepts both, used by `waiverLeadId` (the waivers read's key) and the waiver decision, so the add, its cut and bid agree on every load.

| Row | Handled (green) | Act (amber) | Source |
|---|---|---|---|
| Lineup | All starters active | "N lineup issues" + Fix (planner), each fix as a detail line with its own Swap | matchup `suggested_moves` (server lock rule `modules/lineup_lock.py`: locked moves are never offered) and open slots; `lib/lineupLock.ts` `isActionableLineupIssue` when a starter list is given |
| Waiver adds | No adds worth it | top add avatar, add -> drop pair, bid / priority, Claim | waiver decision from the Dashboard items; cut and bid from the waivers read (`waiverCutFor`, `waiverBidLine`) |
| Trades | Nothing worth sending (+ deadline note) | best idea title, value gain, partner, deadline, View | Dashboard trade ideas (`bestTradeIdea`, never value-losing), `trade_window`; "Trade deadline passed" is muted with no button |
| News | No news on your players | newest item about YOUR rostered players, avatar, age, Swap / Lineup / Read | alerts feed (`todayAlertRows` button rules); full feed + watchlist + recap / roundup behind the row's tap, `#alerts` opens it |
| Next week | No byes to cover | starters on bye next week + Plan | "Bye Week Cover" items (`modules/bye_cover.py`, `byeEntries`); muted in the offseason. Tough matchups are not shown: no starter-level matchup data in any endpoint yet |
| Playoffs | 50%+ odds or Clinched | standing, record, odds under 50% | `buildTeamStatusStanding` + season odds; My Team shortcut; "Out" is neutral grey |

What the six rows do not cover (injury, draft, live draft, other briefing decisions) is counted behind "See all (N)" -> GM Plan.
Feature parity vs the retired Today modules (no capability lost):

| Before | Now |
|---|---|
| "Do this now" lineup swap rows (one per problem, Swap) | Lineup row (count + Fix); tap lists every fix with its own Swap; the matchup card keeps the best-move line |
| "Do this now" waiver row (add -> drop) | Waiver adds row (add -> drop, bid, Claim) |
| "Do this now" best trade row (Send offer) | Trades row (View -> Trade Hub), plus deadline status (old deadline decision) |
| Deadline / draft / injury / other item rows | "See all (N)" -> GM Plan (deadline also in the Trades row) |
| "See all (N)" / "Full GM Plan" link, "N more on Pro", Free limit note | kept under the overview, unchanged |
| Empty state ("Nothing needs you", "No better lineup swaps", next game) | all-green rows; next game is on the matchup card; server not-ready reason is the muted row text |
| Slim standing line (Standing / Playoffs / Rank, link to My Team) | Playoffs row (standing, record, odds, clinch / out note; power rank and projected record in its tap; My Team button) |
| Alerts section (up to 3 action rows, unread badge, All alerts + watchlist, recap / roundup cards, `#alerts`) | News row (newest item, age, "N new", one action); its tap opens the full feed + watchlist + cards; `#alerts` opens it |
| Beginner "?" on Do this now (help, nothing urgent, trade explainer) | "?" on This week (same three lines) |

Retired: `components/DecisionQueue.tsx` (web, app), `todayActions` / `todayActionRow` / `TODAY_ACTION_CAP`, `todayStandingLine` /
`TodayStandingLine`.

### Decision Queue (Today, 2026-11-14, UI pass 3 sheet 1 topic 1 V1)
Today leads with ONE next action (the `StatusHeader` headline + primary button are the top decision) and a **Decision Queue**
of at most **3** ranked decisions, each a `CompactModule` (kicker, title + one-line reason collapsed, one cyan primary action,
the first decision player as a shared `CompactPlayerCard` with avatar in `preview`); "See all (N)" opens the rest in place
(`MotionIn` rows) and "Show top 3" folds them back. Web `components/DecisionQueue.tsx`, app `components/DecisionQueue.tsx`;
the logic is the byte-identical twin `lib/decisionQueue.ts` (`buildDecisionQueue`).

- **Actionable Today (2026-11-22, owner: "mostly info, nothing actionable")**: every Today row is something to do. The
  matchup card carries ONE best-move line (`todayMatchupMove`, taps into the lineup planner on that swap). "Do this now" is
  `todayActions` (`lib/todayView.ts`, byte-identical twin): each lineup fix (out / bye / injured starter, empty slot) is its own
  row, then waivers, deadline, draft, injury items and the best trade (`Send offer`, never a value-losing one), ranked by
  urgency, capped at 5 (`TODAY_ACTION_CAP`) with "See all (N)" to GM Plan. Each row = avatar + one short reason + ONE button.
  Alerts are rostered-player news only (`todayAlertRows`: Swap / Lineup for a starter, Read for a bench player); league-wide
  headlines never appear; "All alerts" opens the full roster feed + watchlist. Standing / Playoffs / Rank is one slim line
  (`todayStandingLine`). League activity and Guess the Player moved to the League tab (`LeagueMore`); League type is on My Team.
  Not wired (no data in any endpoint yet): pending trade offers awaiting the user, expiring waiver claims.
- **Decision types and urgency** (`DECISION_URGENCY`): live draft 100, lineup holes (bye / out starters, open slots) 90, trade
  deadline this week 88 or next week 78 (carries the trade-idea count), injury item 76, waivers 74 on Tue/Wed else 62, draft
  prep 58, other top-priority item 52. Order: urgency desc, impact desc (summed swap gain, item score), kind order, key.
- **Dedupe (the lineup issue appears once)**: moves, the lineup risk row, open slots, and injury alerts about a lineup-hole
  player are one lineup decision; the waiver row plus waiver briefing items are one waiver decision; the same alert title never
  repeats. Plain trade ideas stay in the Trade ideas module (they enter the queue only inside the deadline decision).
- **Nothing is removed**: the expanded row carries the reasons, every player, and (for item decisions) the full `GamePlanCard`;
  what the queue does not take (lineup-is-set row, later-this-week rows, trade-pending space) stays in the "This week" module;
  Standing, Position rooms, Trade ideas, My Team, Watchlist & Alerts and More are unchanged collapsed modules below.
- **Empty**: `queue.empty` = "Nothing needs you this week" + "Next up: Week N vs Opponent" (only what is known), shown with the
  shared `EmptyState`; the hero keeps its normal headline then.
- **Free vs Pro** is unchanged: the server still caps the items; `proUpsell` ("N more moves on Pro", premium colour) appears
  when `hiddenCount > 0` for a Free account, otherwise the same `FreeLimitNote`.
- Reuse: Sim Home "Do next" can take the same `Decision` shape (not wired yet).

### Stat strip (V1 compact + V2 expanded)
`StatStripModule` (web `ui/ModuleTemplates`, app `ModuleTemplates`): compact = one row of small glass tiles always visible,
each an `InsightLink` to what explains it; "Rank bars" expands the same stats into labelled `FillBar` rows (`fill` 0..1 from
`rankFill` / win share; items with no honest scale list their value). The old collapsed-summary header is gone; the tiles
are the informative collapsed form (the aria group name keeps the "Power #3 · Starters #5" sentence).

### Matchup hero and ticker (6)
`ui/MatchupModule`: `MatchupHeroCard` (week + LIVE/FINAL, win chip, both scores, win bar, "Proj final ... · N players left",
two swing players with avatars = widest projection range still to play on each side, tap opens the player peek, one cyan
"Open lineup") and `MatchupTicker` ("WK 7 · You 112.4 - 98.1 Mike · 71%", links to the Matchup page). Model: `matchupCardModel`
(`matchupSwingPlayers`, `matchupTickerParts`, sim adapter `simMatchupCardModel` using floor/ceiling). Used on the Matchup page and the
Sim Home matchup card; the ticker is the form to use wherever matchup is one module in a stack.

### Sim draft clock bar (7a)
`CompactModule` gained `preview` (always-visible line under the header, outside the toggle button). `SimDraftBar` is the
clock's preview: best-available avatar, name, position and letter grade (ADP when the game has no grade), tap opens the
player; expanding shows the existing on-the-clock module. `simDraftBarModel` in `lib/simDraft.ts`. The grade is read from
the player's `grade` once the letter-grades change lands.

### Recap card (7b V2)
`ui/RecapCard` + `lib/recapCard.ts`: kicker, optional grade/finish badge, three label/value rows, extra rows behind "More".
Used on the StoryCarousel Around the league / Season complete / Next week pages and as the Season in Review stats cards.
Player-line pages (Result, Matchup, Injuries) keep their avatar rows.

### Recap page header (bigger titles, 2026-11-14)
Every StoryCarousel page can carry `header: {eyebrow, title, subtitle}` (web `ui/StoryCarousel`, app `StoryCarousel`): a small eyebrow
("Week 2 recap"), a ~30px heavy title that wraps to two lines and is never ellipsized, and an optional one-line subtitle ("You lost by 7.3
to Snap Crackle Pop"). It sits in the same fixed top zone under the progress bars on every page, replaces the old small kicker, enters
with the short `motion-fast` fade and leaves the swipe-down area free. Titles come from ONE lib twin: `simRecapPageTitle(pageKey, recap,
{roundLabel})` in `lib/simRecapStory.ts` (Matchup Result / How You Scored / Injuries & Lineup / Around the League / Standings / Next Week /
Season Complete; playoffs use the round name, "Playoff Bye" for a bye).

### Recap Standings page (key `standings`)
After League, before Season/Next, regular-season recaps only. Hero = your rank, "Seed 3, up 2" and a green ▲n / red ▼n / – movement
(spots moved since last week). Rows (`simRecapStandingsModel`): rank, team identity, record, PF, movement; a dashed "Playoff cut" line after
seed N (`settings.playoff_teams`); teams inside the cut get a green edge, the last seed and first team out are marked "Bubble", the rest are
dimmed, you are highlighted. Compact = top 6 + you + the cut neighbours; "Full standings" opens the whole league (web: sim sheet; app:
in-place scroll). Movement is server data (`standings[].rank_prev` / `rank_delta`, `modules/sim/game_engine.annotate_rank_movement`;
old saves derive it from the stored previous week in `ensure_rank_movement`); null (week 1) shows no chip. Clinched / eliminated badges
are not shown (needs per-setting tiebreaker math). The Season in Review "Standings journey" note states the net spots gained or lost.

## Achievements (Fantasy Sim, web + app)

One pure lib twin, `lib/simAchievements.ts` (byte-identical web/app, `check_lib_twins` IDENTICAL), presents the server's
`achievements` payload (`docs/fantasy-sim-api.md`, "Achievements and milestones"): the client never derives a badge, it renders.
- **Recap**: `simAttachAchievements` gives each badge to its week's recap and the milestone banners to the first one; when a recap has
  either, `simRecapPageKeys` adds an `achievements` page right after Result (the existing `StoryCarousel`, `TrophyIcon`, `Confetti`,
  `MotionIn`). `simRecapAchievementModel` picks the hero (Perfect Season > Three-peat > Back-to-Back > Champion > Undefeated ...). Confetti
  only for perfect / undefeated / title-run badges and never under reduced motion; a winless season is sympathetic ("Winless... the #1
  pick is yours": danger tone, no confetti, no trophy); "WIN #10, still perfect" is a milestone banner, not a stored badge.
- **Module**: `SimAchievementsModule` (web `SimAchievements.tsx`, app `SimAchievements.tsx`) is a `SimFold` (CompactModule) on Home, the
  offseason review and the final Season in Review: collapsed `parts` ("4 unlocked · 1 epic · next: Perfect Season (11-0, 3 games left)"),
  groups This season / Earlier seasons / Career / Still to earn, tap a row to open its detail, locked rows show a progress bar.
- **Badge**: a round rarity ring around a `SimGlyph` (`trophy` joined the glyph set; `simAchievementGlyph` maps the server icon keys). Dates
  are the shared season label plus week ("S3 2028 · Wk 14").
- **Rarity colours** (`simAchievementColor`, semantic tokens only): epic good = `--color-premium` (gold is for epic only), rare / neutral =
  accent, common good = success, any bad-luck badge = danger, locked = muted.
- **Notifications**: the bell shows `Achievement unlocked: <name> (S3 2028)` (icon `trophy`, opens Home).
- **Team and player pages**: the team History tab opens with a champion trophy row (`SimTrophyRow`, gold) and, on your own team, the
  latest badges (`SimBadgeChips`); a player's History tab shows the badges that name him (League MVP, Rookie of the Year, the trade or
  claim that landed him).

## Team identity (Fantasy Sim)
A sim team is its generated logo (`SimCrest`, the team shield in one palette colour hashed from the name, `lib/simCrest.ts`) plus its name, rendered ONLY
through `components/SimTeamIdentity.tsx` (web + app): `SimTeamIdentity` = logo + name (`stacked`, `hideName`, `isYou`), `SimTeamLogo` = the
logo alone for layouts that print the name themselves, `SimTeamLink` (in SimGameParts) = the tappable identity that opens the team sheet.
Never `TeamAvatar` (that is the real-league picture, with the same team shield when it has none) and never `<SimCrest>` directly.

| Size slot | px | Use |
| --- | --- | --- |
| `inline` | 16 | in a sentence, "via Team" labels, offseason pick team |
| `chip` | 20 | header chip, feed lines, trade partner line |
| `row` | 28 | standings, schedule, league, draft board, team card |
| `card` | 44 | recap hero side logos, trade partner cards |
| `hero` | 56 | recap result sides, team sheet header |
| `sheet` | 72 | reserved for large team headers |

Names are never ellipsized: `simTeamNameFit` (`lib/simTeamIdentity.ts`) walks full name on one line, then two balanced lines, then one font
step smaller and wrapped (stacked/narrow layouts switch earlier). `lib/simTeamIdentityRule.test.ts` fails when a sim component imports
`TeamAvatar`, mounts `SimCrest` directly, passes a raw pixel `size`, wraps a team name in a truncating element, or prints a team name in a
file that never uses the template (explicit `TEXT_ONLY` allowlist).

### Recap rows never show a blank Grade
Recap player briefs (`game_engine._brief(snap, pid, season)`) carry the shown letter grade (`grade`, `grade_range`, `grade_uncertain`; presentation
only). The client adds the Grade stat only when a grade exists (`gradeStat` in `SimRecapStory`); recaps saved before the field omit the chip.

## Avatar glow, fairness meter, pick avatar, waivers header (2026-11-14, coridian_ five-bug pass)

- **Avatar glow is a soft halo, never an edge.** Web: blurred `box-shadow` only (`.prestige-glow`, `.pqv-avatar-glow`; no border,
  outline, background or zero-blur spread ring on the glow). App: `PrestigeGlow` is a stack of faint concentric discs
  (`lib/avatarGlow.ts`), not one solid disc (which read as a second ring), and the PQV hero wrapper has no border and no Android
  `elevation` (rectangular shadow box). Tests: `avatarGlowCss.test.ts`, `avatarGlow.test.ts`.
- **Fairness meter** (`fairnessMeter` in `lib/playerAnatomy.ts`, both platforms): centre is even, the marker sits on a +-25% band
  (`METER_BAND`) of the trade size, a fill runs from the centre to the marker in `success` (you win) / `danger` (you lose) /
  muted (within 3%). Labels: "Even", "Slight edge to you/them", "You win/lose by ~N%". `netValue` (the server's `trade_gain`)
  overrides the asset sums, because pick values are often missing from them. `mode="sim"`: plain words, three coarse steps each
  way, no percentage, `edge` is 0. Accessible description comes from `meter.description`.
- **Pick avatar**: `PickAvatar` (web `components/PickAvatar.tsx`, app `components/PickAvatar.tsx`, text from `lib/pickBadge.ts`) is a
  round "R1" badge (pick number small below) in the circular player-photo slot. `PickPlate`/`PickRow`/`DraftPickAssetRow`, the
  trade card pick rows and the share card all render it; never an illustration or a square plate.
- **Waivers header** is ONE `CompactModule` ("Waivers": "394 available · $81 FAAB · Need QB", Sleeper link as its action). The
  stat tiles, ranking explainer, needs sentence + badges, breakdown, limited-data note, beginner help and claim disclosure are
  its body (`lib/waiversHeader.ts`). The tab strip and filter row stay visible above the list.

## One-field connect (2026-11-14, UI pass 3 sheet 1 topic 2 V1)
By default (`connect`; `NEXT_PUBLIC_LANDING_FRONT_DOOR=email` switches back, see `lib/landingFrontDoor.ts`) the landing hero for a signed-out visitor IS the connect form: a Sleeper username, one **Connect** button, one trust line
("Read-only. We never ask for your Sleeper password or change your lineup."), then the instant league list. Copy, defaults and
save rules are the byte-identical twin `lib/connectFlow.ts`.

- **League list**: newest season first, each row a shared `TeamAvatar` (league avatar from the additive `avatar_url` on
  `/v1/sleeper/leagues`, initials fallback), name + "2026 · 12 teams", and a checkbox. The newest season's first league is
  preselected so one tap on Connect finishes; "Connect N leagues" saves the checked ones newest first, opens the first that
  saved, and a plan-cap refusal never blocks the one that did save (Pro card plus "Continue to ..."). Exactly one league
  connects immediately, as before.
- **More ways to connect** (collapsed row): ESPN / Fleaflicker / MFL (same `EspnImportForm`), Sign in or create an account
  (`SignInForm`, web landing only), and Try the sample league. "What is Sleeper?" holds the longer explanation and the
  sleeper.com link. Nothing was removed.
- **No account first**: Connect creates a disposable guest session (as the old "Try without an account" path did) and the form
  stays mounted (no carousel, no saved-league redirect) until the league opens; the account can be created later from More ways
  or the Account page. A returning guest with saved leagues is still redirected.
- **States**: lookup shows `SkeletonRows` (never "Loading..."), a network failure is the shared `ErrorState` with Try again,
  user-not-found / no-leagues are `EmptyState` with the sample link. Mobile twin: the Add a league sheet in `HomeScreen`.

### Front page hero (2027-01-01)
The signed-out front page puts this form in the hero: `SleeperImportForm variant="hero"`, drawn by `LandingHeroCard.tsx` (title "See it with your own league", the
field with a real label, `CONNECT_USERNAME_HELP` under it, "Show me my team", "Free. No account or password needed."). ESPN, Yahoo, MFL and Fleaflicker
are links under the card that open that platform's existing step in the same place (Back returns to the field); "Practice for free" and "see a sample" keep their routes;
"Sign in or create an account" opens the Log in pop-up. Results and errors appear inside the card. The welcome tour no longer opens before connecting (signed-in
people without a league still get it). The server draws the same card as the Suspense fallback and while sign-in state loads, so nothing moves when the real form takes over
and text typed early is carried across (`lib/landingHeroField.ts`). Lookup wording is the twin `lib/connectChecking.ts` ("Checking Sleeper…" at once, a second line after 6 s,
polite status region on both platforms). The mobile sticky button shows only while the card is out of view and takes the person back to the field.
The not-found and error pages share `StatusPage.tsx`. The link preview is `public/og-image.png`, regenerated by `scripts/generate_og_image.mjs`.

## Trade builder "two-column scale" and the draft room's pinned clock (2026-11-14, ui-pass-3 topics 3 and 4, coridian_ picks V1)

Audit: `docs/audits/2026-11-ui-pass-3.md` findings 3 and 7; sheet: `docs/audits/ui-pass-3/sheet-2-trade-draft.html`. Logic is the byte-identical lib twins
`lib/tradeScale.ts` (new) and `lib/simDraft.ts`; every piece below has a web and an app twin.

**Trade builder (`ui/TradeScale`, app `TradeScale`).** Give and Get sit side by side (two columns even at phone width) as `TradeAssetCard`s (the
`CompactPlayerCard` with its required avatar, or a pick row with `PickAvatar`; tap a card = the PQV peek). Under them a glass card holds the
`FairnessMeterRow` (the one meter, shared with `TradeCompactCard`; marker and fill glide between values, reduced motion snaps) and a footer line
(roster after the trade). A dashed cyan "+" tile at the end of each column opens the existing `TradePickerSheet`; it hides at the per-side cap. The
phase comes from `tradeScalePhase`: `empty` / `building` (meter says what is missing: "Add something you get"), `review` (both sides filled: the "+" tiles
collapse away and the verdict plus **Send / Tweak** take their place), `tweak` (tiles and remove buttons return, "Review" goes back).
- **Sim** (`SimGameTrades` Builder, web + app): `mode="sim"`, the meter is `simAcceptanceMeter(verdict.decision)` = the AI manager's public answer in three coarse
  plain-word steps ("They would decline / counter / accept", "Checking their answer" while the preview loads). No value, no percentage, no number; the verdict
  card under it is only the reason, chips and the counter ("Take their counter"). Send shows only when they would accept.
- **Trade Analyzer** (`TradeAnalyzerContent`, `TradeAnalyzerScreen`): the same scale with the live market-value meter (`fairnessMeter`, values from the assets);
  Analyze is the scale's primary action (`buildingAction` for a one-sided "what is this worth" check, Send-style button in review). Analyze failures use the shared
  `ErrorState` with Try again. Notes, league settings, picks, saved trades, share and Send to Sleeper stay in the verdict/expanders below it.
- **Build an offer** (`OfferCard` / `TradeOfferScreen`): each built offer is a `TradeCompactCard` (open) with `netValue` from the server's send/receive values.
- Not changed: the 3-team `MultiTeamTradeContent` (three sides do not fit two columns; it already uses the shared picker) and the Sim inbox offer cards (still a
  collapsed summary plus `SimPlayerChip` lists; next: `TradeCompactCard mode="sim"`).

**Sim draft room: pinned clock + list (V1) with the recent picks.** The clock `CompactModule`'s always-visible `preview` is now three lines: best available
(`SimDraftBar`), the **Just drafted strip** (`SimRecentStrip`: the last 6 picks as cards with pick number, the picking team's logo through `SimTeamIdentity`
(`hideName`), avatar, `J. Surname`, position and letter grade; yours is cyan-outlined; a card opens the player; "Full board" opens the whole grid sheet via
`SimFullBoardSheet`, which the page owns) and the **survival line** (`SimSurvivalLine`). The mini board stays its own module under the clock. The rookie draft
uses the same strip (`simRookieRecentCards`; the rookie order carries no team or grade, so those parts are absent). Models: `simRecentPickCards`, `simRookieRecentCards`.
- **Who survives to your pick** (`simDraftSurvival`): public information only. Factors: your next pick and how many picks come before it, each target's public ADP against
  that line (gone / could go either way / still there), a position **run** in the last six picks (3+ of one position pulls its players about three picks earlier), and your
  open starter needs (needs first). Targets are your queue first, then the best-ADP available players the board has loaded. Silent when you are on the clock, the draft is
  over, you have no later pick, or no target has an ADP. It never reads the model's value or rating. Not modelled: other teams' needs (the client has no AI roster needs, only
  their picks so far); the run signal is the public proxy.
- The player list (`SimDraftBoard` -> `SimDraftRow` -> `SimPlayerLine`) was already `PlayerAccordionRow mode="sim"`; the Full board grid (`SimDraftGrid`) stays a dense grid of
  position-tinted pick cells (a board, not a list).

## UI pass 5 picks (coridian_, 2026-11-14; `docs/audits/ui-pass-5/`, guard `lib/uiPass5Guard.test.ts`)

- **D1 pill track**: every inline segmented control (`PillRow` default, about 70 uses) is one rounded glass track (`--radius-segment`) with a cyan glass pill on the active segment, the same shape as the app's `SegmentedTabBar`. No sliding underline on the track; `glass` (page tabs) and `slim` (in-sheet) keep their looks.
- **D2 one section title**: `SectionHeading` is 18px / 800 uppercase (`--type-app-section-title`); the `size` prop is gone. Public SEO pages keep `--type-section-title` for their own h2s.
- **D5 gold = premium + the one primary action**: the lens name in the header is muted, rank/"best" tiles, posture and stance chips, Draft Capital, Sell High, waiver tones and protect/untouchable toggles are cyan (`--color-accent`). `--color-premium` remains for Pro markers, upgrade prompts, trophies/champion and Fantasy Sim prestige.
- **D6 one trailing control**: a `CompactModule` that expands shows one rotating chevron (web SVG, app Ionicons); a module that navigates is a `LinkModule` (whole row taps, trailing arrow). No `+` / `-` glyphs and no "Open ->" / "All ->" / "View all" in the header next to a chevron: the destination of an expandable module is `ModuleMore` (web `ui/ModuleMore.tsx`, app `ModuleMore.tsx`) at the end of its expanded body.


## Weekly recap page (League > Recaps)

Rebuilt 2026-11-14 from the shared templates (coridian_: "this page is also very weak and those tabs don't look consistent"). Web
`components/RecapWeekView.tsx`, app `screens/RecapScreen.tsx`; the model is the byte-identical twin `lib/recapPage.ts`.

- **One week control**: the shared `PillRow variant="scroll" snap` (app: `SegmentedTabBar scrollable snap`) with every completed week as a
  chip, newest first, the active week centred. No "More weeks" select. `snap` is new on both primitives (scroll-snap centre + auto-centre).
  Root-cause fix in `PillRow`: scroll-variant tabs were `flex-1` (basis 0) with an explicit min-width, so once the strip overflowed every
  tab collapsed to 44px and the labels spilled over each other ("S WEEK W9EEK 8"); they are now `flex-auto`.
- **View switch** (Recaps / Roundup / History / Storylines) is a `PillRow`, not a dropdown (app: `SegmentedTabBar`).
- **StatusHeader** states the week once: kicker "Week 9 recap", headline from the recorded scoring leader, an optional "you" line when a
  story names the signed-in roster (`GET .../recap?me=true` adds `my_roster_id`), three mini stats (top, low, closest), and the scoring leader
  as the ONE gold highlight (gold crest ring). App adds "Share recap" as the primary action.
- **CompactModules** per story kind (Scoring, Matchups, Waivers, Trades, League activity): collapsed they show the key numbers, expanded
  they hold team rows (shared `TeamAvatar` crest, full name, "You" chip, tap opens the manager profile), matchup scorelines, waiver pickups
  as `PlayerAccordionRow` with `PlayerAvatar` and green FAAB, and the trade as `TradeCompactCard` (3+ team trades stack each side). Every
  story's title, summary, editorial label and history deep link stay reachable inside.
- **Data**: nothing invented. Backend additions (additive): matchup stories carry `winner_points` / `loser_points`, waiver stories carry
  `player_assets` (player_id, position, team). Standings movement and playoff odds are NOT in the recap payload (`movement` is never passed
  to the builder), so they are not shown here; they live on League > Rankings.
- **Loading**: week switches show a `SkeletonStatusHeader` + `SkeletonModule`s; the body swaps with `PresenceSwap`.
- **Scan**: `module_scan.mjs` (`ONLY=recaps`) runs the page at 320/360/390/430 with a fixture, expands every module, and fails on horizontal
  overflow or any ellipsized / clipped name inside the recap.

## UI pass 5 (C): shell for everyone, in-app notice on the app

- **D4**: the phone shell (header + bottom pill) is the default for every signed-in phone user. `NEXT_PUBLIC_BOTTOM_NAV=off` is the kill switch (everyone, nothing overrides it); `=founder` restores the staged rollout; `?nav=off` opts one browser out (remembered). The legacy header + orb are reachable only through those switches.
- **D7**: the app reports failed saves and short confirmations with `NoticeProvider` / `useNotice()` (`mobile/src/components/NoticeToast.tsx`, pure rules in `lib/notice.ts`): `notify.alert(title, detail)` is the drop-in for the old two-argument `Alert.alert`, `notify(message, 'error' | 'success' | 'info')` the direct form. It rises above the pill through `ToastSlot` / `Presence`, clears itself (errors 5s, info 3.5s, success 3s) and a newer notice replaces it. Decisions that need a button (delete account, confirms) stay dialogs. The old `Alert.alert('Could not ...')` pattern is guarded by `uiPass5CGuard.test.ts`.

## Header system (UI pass 7; coridian_ picked V2, the context ribbon; docs/audits/2026-11-header-rewrite.md)

- **Rule: a label appears once.** The bottom pill (and its family strip) names a tab page, so its header does not: `lib/appHeader.ts` (`headerShowsTitle`, `TAB_PAGE_SEGMENTS`, twin on the app) decides, `headerGuard.test.ts` enforces. Hero kickers never repeat the page ("THIS WEEK", "YOUR TEAM"); module titles never repeat the page ("Free agents", not "Waivers").
- **Root template** (`ShellHeader`, web phone shell): league identity (crest, the league name wrapping, lens) opening the **league switcher sheet**, search, bell, and a **context ribbon** of at most four glanceable chips the page registers with `useHeaderContext(chips)` (`lib/headerContext.ts`; `StatusHeader` registers its ring and stats, Trades and League Rankings register theirs). The ribbon folds after 24px of scroll (`ribbonCollapsed`, hysteresis, off under reduced motion). **Detail template**: back, title, "?" slot, small crest button, search, bell.
- **League switcher** (`LeagueSwitcherSheet`, on the shared `Sheet`: Escape, phone Back, outside tap and swipe close through the overlay manager): league cards with crest, full name (wraps, never ellipsized), current league marked, search from 6 leagues (`SWITCHER_SEARCH_FROM`), Connect a league, Fantasy Sim games, the sample league, the lens as a segmented control, and a clear "Couldn't load" state with Try again (`useSavedLeagues`). App: `LeagueSwitcherHeaderButton` (same rows, crest, search, sample league, error + retry).
- **Crest family** (`Crest`, `lib/simCrest.ts` twin, web and app): the shape says what it is (a team is a shield, a league a rounded square, a person a circle), one solid colour from one restrained palette (stable hash of the key, all hold white initials at 4.5:1, no red), a faint inner rim, two white initials (one at 20px and below, always one for a person). `SimCrest` / `SimTeamLogo` and `TeamAvatar` (no picture) draw the team shield, `LeagueCrest` the league square (its avatar when a caller has one), `FriendCrest` and `Crest kind="person"` the circle. A real picture stays a round picture. Never use `LeagueCrest` for a team or a person. **A team's look comes from its seat, not its name:** pass `seat` (Sleeper `roster_id`, Sim team id, 1-based) to `TeamAvatar`, `SimTeamLogo`, `SimTeamIdentity`, `SimScoreCrest` or `Crest`, and `crestSlotLook` gives palette colour `(seat-1)*5 mod 12`, so any 12 seats have 12 different colours; seats 13 to 36 add a flat darker mark (a split, then a chevron). `TeamNameLink` and `SimTeamLink` pass it for you. Every place that draws a league team must pass its seat, because a name-only crest uses the name hash and will not match the seat crest on another page; tints around a team use `crestTeamColor(name, seat)`. Where only names are at hand (recap story) use `crestSeatByName`, which answers only when one team has that name. **One colour per team, everywhere (server decides once):** a Fantasy Sim friends team's slot is decided when the person joins the lobby (lowest free slot, `modules/sim/crest_slots.py`, stored in the lobby's `rules.crest`, no column) and kept through a leave, a join, a rename, the start and the whole season, where the slot IS the team id (the draft position drawn by lot is the team's separate `draft_slot`). The lobby, the invite preview, the hub rows, Your turn, the place switcher, the header button and the chat header all pass that seat (`crest_slot`, `team_id`); a solo game uses its own `settings.user_slot`. A league already running keeps its team ids, so its colours never change. A **person** (leaderboard, Daily, blocked people, friends, a card's owner) is a circle from `SimPersonLogo` / `FriendCrest`, coloured by `personCrestSeed(username)` so one person is one colour on every page; never a team shield. `lib/crestSeatGuard.test.ts` fails when a web or app team crest is mounted without a `seat`; its short allowlist names the reason for each exception (today: the `MatchupModule` fallback when a caller passes no `sides`). Not knowable, so still name-coloured: a ranked league before it starts (seats are dealt in sign-up order at the start), a signed-out friend invite (first name only), a solo game's team letters (the list does not carry the team name), and the own-team avatar on a trade share card for an idea with no `source_roster_id`. The palette is checked for colour-blind distance (`simCrest.test.ts`: closest pair under deuteranopia and protanopia) and white text at 4.5:1. Achievement badges (`simBadge.ts`): symbol 64% of the badge, stroke never under 1.7 device px, number text sized by length (`badgeNumberPx`: "5", "W12" fit at 28 and 36px).
- **Plan status (all seven phases shipped, 2026-11-17)**: 1 foundations (#1961), 2 league switcher sheet, 3 root template, 4 sheet/popup chrome (#2065), 5 Sim game header on one row (#1963), 6 immersive variant, 7 legacy header retired + one title source (#2066 and the retire/immersive PR). Detail pages are the shell's detail template (web) and the native header title (app); sheets and popups are phase 4.
- **Sheet / popup chrome (phase 4)**: `ui/SheetChrome.tsx` (app `components/SheetChrome.tsx`): `SheetCloseButton` (the one round glass X: `corner` on hero-style sheets, `inline` in a row) and `SheetHeader` (leading, title, subtitle, actions, close). `Sheet`, `PopupShell` (team / manager / player popups, the Sim player card), PQV (its close button only), the trade picker, the Sim claim sheet and, on the app, the percentile explorer and manager profile all use them. `headerGuard.test.ts` fails on a bespoke `pqv-close` / `ui-sheet-close`.
- **Immersive pages (phase 6)**: landing / sign-in, onboarding, paywall, connect-a-league and the live draft room (`IMMERSIVE_SEGMENTS`, `headerSlotsFor("immersive")` in `lib/appHeader.ts`): minimal chrome, back + title + the page's "?" only; no league identity, ribbon, crest, search or bell, on the phone shell and on the wide bar (brand + account). The Sim game keeps its own one-row header.
- **Legacy header retired (phase 7)**: web `Header.tsx` is `AppHeader.tsx` (phone: `ShellHeader`; wide / signed-out: one bar on the same `LeagueIdentity` + `LeagueSwitcherSheet`; the old `LeagueSwitcherButton` / `LeagueLensPicker` / `EvaluationLensButton` dropdowns are gone). App `BrandHeaderBar` (a second header stacked under the native one) is gone; `useScreenHeaderTitle` is the one title, Today's Alerts bell moved into its native `headerRight`. Its Watchlist star and More shortcuts are not repeated (Watchlist is GM Plan, More is the pill). `scripts/check_legacy_header.mjs` (CI) fails if either file returns or is imported.
- **One title source**: `headerTitleFor` (`lib/appHeader.ts`, twin) resolves "" for any title a pill / family tab already names; web root headers and the app native header both use it (running-findings row 9).
- **Sim game header (phase 5)**: one 52px row (back, your team as a crest chip whose name wraps, bell, search, game menu) plus the same folding ribbon (week, season, record); 89px expanded and 52px collapsed at 320 to 430 (was 97px at every width). App: same row with a static ribbon. Status chips (lineup issue, offers expiring) stay below.
- **D8 Waivers top target**: the Top Waiver Target is a cyan-rail card (kicker, who, reasons, Value and bid) with one primary "Review add" button; why, usage, the roster move, confidence and the explainers live in one collapsed `CompactModule` "Why and roster move" under it. No gold border, star or chip.



## Never ellipsize, never clip (2026-11-14, coridian_: "clipping", "the information under the player name is truncated")

One rule for every player / team row, web and app:

- **The sub-line under a name** (TEAM · Age · Bye · PROJ, any caller stat) is `ui/PlayerMetaLine.tsx` / `components/PlayerMetaLine.tsx`, fitted by `lib/playerMetaFit.ts` (twin, identical). When the width is short, whole parts leave in a fixed order: **Age, then team, then a bye that is not soon**. PROJ, status, a bye that is soon (warning tone) and caller stats never leave; if only those remain and still do not fit, the line **wraps** (each part is nowrap). The grade tile sits beside the parts and is reserved first. No ellipsis, `numberOfLines`, line-clamp or `truncate` on it.
- **Team names, stat lines and sub-lines elsewhere** (matchup header, draft grid, recap rows, trade picker labels, suggested-drop reasons, lineup team lines on the app) wrap with `break-words` / no `numberOfLines`.
- **The row's three-dot control** is `SimMoveButton`: one 44px glass target (`--touch-target-min`, `--glass-input-*`), fixed width, the only trailing control, so it cannot push the stats off the card.
- The ban is a test: `web-next/src/lib/ellipsisBan.test.ts` (strict files hold no truncation; no `numberOfLines` on a team / meta / context / subline style anywhere in the app; fixed share canvases excepted) next to `playerNameTruncation.test.ts` (person names).

### Layout guard (the page-level twin)

`scripts/sim_layout_playwright/guard_checks.mjs` is one in-page check: no sideways scroll, no element past the viewport or past the edge of its card / clipping container, no ellipsis or line-clamp actually cutting text, no silently clipped text, every interactive control >= 44px (inline prose links and `[data-guard-ok]` excepted). Two drivers share it:

- `layout_guard.mjs`: every Fantasy Sim state (hub, Home, Team incl. an open row and the Move strip, Players, Trades tabs, League tabs, More, Draft, Recap, Offseason, Complete) at 320, 360, 390 and 430px, normal and 125% text.
- `module_scan.mjs` with `GUARD=1`: every Desk page (Today, Team, Trades, League, Matchup, Waivers, Players, Trade Finder / Analyzer, GM Plan, Games, Recaps, Draft Center, sample league) and its first opened player row, same widths (`LARGE=1` for large text).

Run both with `npm run guard:layout` from `web-next/` (or `scripts/run_layout_guard.sh`: starts the dev server on a free port with dummy env, runs the three passes, stops it; needs Playwright via `PW_CORE`, and `BROWSER=chromium CHROME=<path>` picks the browser; each driver also runs alone against a dev server, see its header). Exit code 1 on any violation, with every violation listed (kind, element, text, where), so it can sit in CI next to the unit tests.

## UI pass 5 (D): page help in the header, Trade Finder on the player row

- **D3**: a page's explainer is one "?" in the header (`PageTitle info`), built with `usePageHelp(lines)` (`components/PageHelpLines.tsx`, respects the account's help level). The labelled inline `BeginnerHelp` rows on My Team, Matchup, League Rankings and Waivers ("? this matchup page", "? playoff odds", "? waiver value" ...) are gone; their lines are in the popover. App: it never had the labelled orphan rows (its `BeginnerHelp` is plain explanatory text), so no app change.
- **D9**: the Trade Finder roster row is `PlayerAccordionRow` in selection mode (`selected` prop: leading check, `aria-pressed`, the whole row toggles, `nonInteractive`), showing TEAM · OVR in the meta line and Value at the right. App: `PlayerAccordionRow` inside the existing checkbox `SelectableRow`.

## Colour with meaning (owner-approved 2026-12-04, web + app)

Every colour answers ONE question and is never alone (a label, glyph or shape always says the same thing):

| Question | Colour | Tokens (web `--color-*` / app `theme.ts`) | Non-colour cue |
| --- | --- | --- | --- |
| Who | Position (QB lime, RB green, WR blue, TE orange, ...) | `position-*`; shared chip, avatar ring (`PlayerAvatar`, ring is position, tier only as a fallback), 3px row bar (`pos-accent` / `PositionAccentBar` on `CompactPlayerCard`, `PlayerRow`, `PlayerAccordionRow`, `PlayerListRow`) | the position letters are always printed |
| Where | NFL team (decoration only: hero edge / corner glow, crest ring) | `lib/teamColors.ts` (desaturated; KC ARI ATL TB SF WAS all map to rose-mauve `hsl(338 26% 58%)`) | the team code is printed; never text, never status |
| How good | Tier: one ice hue ramp, mint (Generational) to slate (Depth). Grade: green (A) to slate (F) | `tier-*`, `grade-a..f`; no magenta, orange, lime or red | tier = gem pips (`TierGems`, `tierGemCount`), grade = the letter |
| Which way | Delta: green up, amber down, slate flat | `delta-up/down/flat`; the ONE `Delta` component (`ui/Delta.tsx`, `components/Delta.tsx`) | arrow + signed number |
| Which module | Category tint on the icon tile only (no header dot): lineup blue, waivers teal, trades violet, news orchid, playoffs ice-silver, next week indigo | `cat-*` (`Tile` `category` prop) | icon + title; status is a small chip ("\u2713 Set", "\u25BC Bye") |

Gold stays premium-only; cyan stays interactive. There is no red verdict anywhere: a decline is amber, a low grade is slate. A `Delta` renders nothing when its value is missing (never fabricate one). Every token has explicit dark AND light values; `scripts/check_verdict_colors.mjs` fails on a red tier / grade / team / delta-down token and on a tier or grade mapped to `danger`.

## Verdict colours

One shared map, `lib/verdictTone.ts` (byte-identical web/app twin; web wraps it in `verdictToneCss.ts`, the app in `verdictToneTheme.ts`), turns a probability, win %, odds figure or verdict word into a band: good (green), neutral (secondary text), caution (amber), bad (red). Probability cuts: 60% and up good, 40-60% neutral, 20-40% caution, under 20% bad.

- A verdict sentence ("Your opponent is on track to win") is neutral text. Its card has no semantic border.
- Semantic colour appears only on small chips, badges, pills and numbers (a "3% WIN" chip, ACCEPT / DECLINE).
- Negative deltas are muted with a down arrow, never red. Green only for positive.
- `node scripts/check_verdict_colors.mjs` (CI, lib-twins job) fails on a hard-coded semantic colour or threshold ladder on a win / odds / probability / verdict line. Use the map instead.

## One owner per fact (2026-11, UI audit B4)

A fact is stated by exactly one module on a page. Every other module drops it, or links to the owner. The map lives in code as
`PAGE_FACT_OWNERS` in `lib/statusHeader.ts` (web + app twin); `duplicatedFacts` plus `lib/pageFactOwnership.test.ts` fail when two
modules of one page emit the same fact.

| Page | Fact | Owner module | Everywhere else |
|---|---|---|---|
| My Team | Record (7-1) | Team Snapshot ("Record" tile, links to League) | removed from the hero stats |
| My Team | Holes, Injured | Status hero (mini stats, "Fix lineup") | not repeated in Snapshot or Analysis |
| My Team | Power / Long term / Starters / Bench / Avg age | Team Snapshot | not in the hero |
| My Team | Biggest need, room status | Team Analysis | hero only shows lineup holes |
| Today | Week, opponent, score, win chance | Matchup card (`TodayMatchupCard`) | the old "Today's strip" is gone; nothing else restates it |
| Today | Standing, playoff odds, trade ideas | This week overview (Playoffs / Trades rows) | not in the Matchup card |
| Today | This season / Long term / Starters / Bench / Age | "My Team" module | tiles carry standing (record rank), not power rank |

To add a fact, add it to `PAGE_FACT_OWNERS` under its owner; a second owner makes the test fail.

## New-user smoke (CI job `new-user-smoke`)

`scripts/sim_layout_playwright/new_user_smoke.mjs` walks the first-run journey at 390px against the production build with every API mocked (no Sleeper, Supabase or Stripe, no secrets): signed-out landing and sample league, connect a Sleeper username -> `/dashboard/<id>` Today, a stubbed signed-in account through onboarding, the free no-league state ("No saved league yet", Connect + Sample), bare `/dashboard` redirects, and Pro vs Free through `planOf()` (GM Plan module vs paywall, Account plan label). Every step fails on console errors, "Something went wrong", sideways scroll, or a first module past 110px (app pages; landing/onboarding/sample are exempt like `TOP_EXEMPT` in `module_scan.mjs`). Waits are on selectors; the run takes about 10s plus the build. The mobile half is `mobile/src/lib/newUserJourney.test.ts` (no headless RN render exists, so it walks the shared first-run state machine and checks the screens stay wired to it).

Run locally: build and `npx next start -p 3232` in `web-next/` with `NEXT_PUBLIC_SUPABASE_URL=https://dummy.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=x NEXT_PUBLIC_API_BASE_URL=http://localhost:8000`, then `PW_CORE=.../playwright-core/index.mjs BASE=http://localhost:3232 node scripts/sim_layout_playwright/new_user_smoke.mjs` (`CHROME=<path>` to use a specific browser; screenshots land in `OUT`).

Updating fixtures:
- All payloads live in `new_user_fixtures.mjs`. League endpoints (`FIX`) are copied from `module_scan.mjs`; when an endpoint's response shape changes, change both.
- `/v1/me` (`me(entitlement)`) must keep `profile_status: "ok"`, or `planOf()` reports "unknown" and the page shows "Unavailable".
- The mocked API answers unknown paths with `{}`; the smoke logs them as `unmocked API paths`. If a new Today module crashes on `{}`, add its endpoint to the fixtures (or the handler in `new_user_smoke.mjs`) rather than loosening a check.
- Changed onboarding copy or test ids: update the selectors at the top of each scenario, not the assertions.

## Tabs, not dropdowns (2026-11-17)

A view switch with **four or fewer** options is the shared compact segmented tabs: web `ui/ViewTabs` (`PillRow variant="compact"`, about 40px, the height of the select it replaced), app `ViewTabs` in `components/PageControlRow.tsx` (`SegmentedTabBar`). Games (Season Outlook / Pick'em), Players (Players / Prospects), News (NFL / My League), Waivers, League Recaps and the Prospects Show / Scouting view are tabs. A dropdown (`ViewSelect`) is only for **five or more** options (seasons, weeks, long lists) and must say so with `// view-select-ok: reason` when its options are computed. `scripts/check_view_select.mjs` (CI) fails a `ViewSelect` with four or fewer options. "One tab row per page" still holds: the page's own view tabs are the single in-page row; the footer pill's page tabs do not count as an in-page row. The control row keeps the 110px top budget at 390px (`module_scan.mjs`).
## One weekly chart (2026-11-17)

Every weekly-points chart is `WeeklyPointsChart` / `WeeklyPointsPanel` (a thin adapter) over `TrendChart` and `lib/chartSeries.ts`, web and app: Desk PQV, Player Compare and the Sim player card. Callers feed the same series shape: actual weeks, the projection band, and the gap kinds (`byeWeeks`, `injuredWeeks`, `inactiveWeeks`, `throughWeek`) so bye / injured / inactive weeks are dashed and a week with no data is a break. The Sim player card builds that shape with `simWeeklySeries` (`lib/simPlayerSheet.ts`, twin in the app); there is no Sim-specific chart component. `scripts/check_weekly_chart.mjs` (CI) fails a charting-library import, a runtime `chartSeries` import outside the shared chart files, or a second `*Chart` component.
## Trade History row (2026-11-17)

Trade History uses `ui/TradeSummaryRow` (web) / `components/TradeSummaryRow.tsx` (app): one glass card, an overlapped `PlayerAvatar` stack per side (draft picks as pick chips, `isPickAsset`), "A for B" on one line, a verdict `ToneBadge` (`tradeVerdictBadge`: only "worked out" is green), the value delta number (`tradeValueDelta`, "+12%", a loss is muted), small chips from `lib/tradeOutcomeChips.ts` ("You gained +34" green; "Down 12" muted, never red) and the date muted; the verdict read and the full exchange open under "Show details". No verdict accent stripe. `scripts/check_verdict_colors.mjs` now also fails a trade / track-record file that colours a negative value `danger`, any `accent = verdict...(` stripe, and `netPts`-style delta names (the original rules missed this row because the delta was called `netPts` and the stripe came from a mapped helper). The Trades footer tab says "History" in full (no "Hist." short form).

## Search in a crowded control row, and the footer pill glass (2026-11-17)

A search field that shares a control row with tabs and Filters is `ExpandingSearch` (web `ui/ExpandingSearch.tsx`, app `components/ExpandingSearch.tsx`): a 44px icon collapsed, the full-row field plus Close when tapped (the other controls hide meanwhile), never a squeezed "Sear". The layout guard (`guard_checks.mjs`) now fails a `placeholder-clip`: a text input whose placeholder does not fit. The footer pills (`.bottom-tab-bar`, `.action-pill`) share `--pill-glass-bg` / `--pill-glass-blur` in `ui/ui.css` (96%+ opaque, 28px blur; guarded by `ui/pillGlass.test.ts`) so list text never reads through the labels; the app pill uses the solid elevated surface. The hide-on-scroll state is a slide (transform + visibility), never an opacity fade, so there is no half-transparent mid-state.

Sheet glass (same pass): `--sheet-glass-bg` / `--sheet-glass-blur` (`ui/ui.css`, 99.5% opaque) are the one fill for `Sheet`, the `glass` variant (NavSheet) and confirm sheets, so row text never reads through a title or button; the footer pill token is 98%+.

## Every team is tappable

A league team name or avatar opens the shared team sheet (web `ManagerProfileSheet`, app `ManagerProfileModal`, the one the trade card "View ... team sheet" button opens) through the one `TeamNameLink` component (logic in the twin lib `teamTap.ts`). It is a real button with an "Open NAME team sheet" label and a 44px minimum. It renders plain when there is no league or roster id, or when `current` is set because the screen is already that team page (a tap would be a no-op). Your own team elsewhere IS a link. Do not nest it inside another button or link: make the row the single target instead. Guard: `scripts/check_team_tap.mjs` (ratchet allowlist; stale entries fail).

## Liquid glass tune (2026-12-03, owner-approved mockups)

Shared tokens only (`web-next/src/app/globals.css` `--glass-*`, `mobile/src/lib/glass.ts`). Dark glass fill 0.55/0.78 -> 0.56/0.68 over a lighter cooler base, a top-edge catch-light as the first background layer, `--glass-nested-*` for rows inside glass (no blur of their own), `--glass-glow-*` for the ONE primary module (`.glass-surface--primary`, native `GlassCard primary`). The fixed app background gains cyan/indigo aurora layers (`.app-background-aurora--top|mid|low`, transform-only, off under reduced motion). Footer pill and sheet glass stay >= 85% opaque (pillGlass.test.ts): list text behind them must never read through. A disabled primary Button uses `--glass-input-bg`, not an opaque slab.

## Player page (2026-12-03, structural redesign: hero, value trend, tiles, compact rows)

One layout for the public SEO page (`/dynasty-players/[slug]`), the in-app profile (`PlayerProfileContent`) and the app's Player Detail, built from shared parts (web `components/player/`, app `components/Player*.tsx`, logic in the identical lib twin `lib/playerPage.ts`):

- **Hero** (`PlayerHeroPanel` / app `PlayerHero`): a large real headshot (initials fallback), the name as the heading (h1 on the public page, with "Dynasty Value: WR3, #5 Overall" kept in the heading), position / team / age chips, then the big numbers: a rating ring (`ValueRing size="xl"`, accent tint, never red) and the positional rank ("WR3", "#5 overall") with the dynasty value.
- **Value trend** (`PlayerTrendCard`): the player's 0-99 rating from the REAL stored daily snapshots (in-app `GET /v1/players/{id}/rating-history?days=365`; public `GET /v1/public/players/{id}/rating-history`, anonymous, same payload, cached an hour) through the one `TrendChart`, with 30D / 90D / 1Y ranges and the first-to-last delta ("+9 over 63 days": the real span, never the range label). With fewer than two stored days it shows the current rating and "History starts <date>"; if storage is unreachable it says so. Nothing is padded or estimated (`trendCaption`, tested).
- **Stat tiles** (`PlayerStatTiles`, models from `ppgTile` / `usageTile` / `last4Tile` / `nextGameTile`): this season's PPR PPG with his percentile among the position, the usage number that matters for the position, last four weeks, the next game (or bye). A missing input drops its tile. The public page has no season stats feed, so its tiles are the data it has: Superflex value, age and experience, workload trend, tier.
- **Compact rows** (`PlayerSectionRows` on `CompactModule`): scouting read, news (in-app only), contract and age curve, trade value context, each a one-line summary and one value chip with the detail on tap. The public page opens the scouting read and "Nearby players" by default so the model facts are in the server HTML; `playerFactEntries` tags each fact with its row.
- **Actions**: the existing flows (watch / add to trade / build an offer, share, compare) in the rail card; the public page's rail carries the sample-league CTA with its UTM tags.
- **Desktop (from 1024)**: hero + trend + rows span 8/12, tiles + actions rail 4/12 (`.pp-layout`, `.pp-main`, `.pp-rows`, `.pp-rail`); phone is one column in the order hero, trend, tiles, actions, rows. The in-app tabs (Stats, Trends, Schedule, Career, Model, News) and Awards / Bio stay below the rows.

## Surfaced computed fields (data-surfacing pass, 2026-12-04, web + app)

Fields the API already sent but no page drew. All pure logic lives in `lib/computedSurface.ts` (byte-identical twin, IDENTICAL in `check_lib_twins.mjs`); every formatter returns null / [] for a missing field, so the UI hides instead of inventing a value. Shared UI: `SurfaceChips` (`SurfaceChipPill`, `SurfaceChipRow`: at most 2 chips on a face row plus "+N", the rest on expand), `CaveatChip` (amber, the server note one tap away) and `WeatherNoteLine`, `GainSplit`.

| Page | Now shown | Field |
|---|---|---|
| Waivers row | "Handcuff: X", "Covers: X", "Fills RB need", "Waivers clear Wed", schedule note (2 on the face, rest on expand; never repeats a reason chip) | `handcuff_of`, `injury_cover_for`, `fills_need`, `acquisition_until`, `schedule_note` |
| Waivers header | "2 open spots" / "Roster full" | `roster_state` |
| Waivers drop | Delta pts/wk and "Starts 12% of weeks" | `DropEffect.lineup_points_per_week`, `DropPlayer.start_share` |
| Waivers bid | low `data_confidence` draws the range 25% wider (capped at what is left) plus a hint | `faab.data_confidence` |
| Matchup | "Win % assumes N projected starters" chip (replaces the plain note line), weather reason (+ points moved), starters compared per position, lineup basis | `imputed_starters`, `weather_reason`, `points_before`, `opponent_count`, `unmodeled`, `lineup_basis_label` |
| Build an offer / Trade Finder | "You gain" (lineup pts Delta + the server's words) and "They gain"; value-gap Delta; "Checked N partners" | `you_gain`, `they_gain`, `lineup_points`, `value_gap`, `partners_checked` |
| GM Plan, Today | season-phase chip; Today's one-line quiet reason when no tile needs you | `season_phase_label`, `quiet_reason` |
| Portfolio | "Roster value #3", top asset face (web + app), total value tile | `roster_value_rank`, `top_asset`, `total_value` |
| Roundup | "62% of your lost points were foreseeable" hero with the weekly average as a Delta | `foreseeable_share`, `avg_left_on_bench` |
| Usage | "Why this flag" expander (last 4 vs season, games of data, totals, percentile caveat) | `evidence_metrics`, `season_total`, `last4_total`, `games_with_data`, `percentile_note` |

### Second pass (trade, picks, needs; 2026-12-04, web + app)

Pure logic in `lib/dataSurface.ts` (byte-identical twin, tests on both sides). Same rules: hide on null, never fabricate, never red, two chips on a row and the rest on expand.

| Page | Now shown | Field |
|---|---|---|
| Trade Analyzer asset face | amber "OUT ~4-8 wk" chip + a down `Delta` for the priced-in value; tap opens "priced at 1,100 after injury, 1,450 if healthy" (`InjuryTimingNote`) | `verdict.injury_lines` (new, additive: `modules/trade_offer_analyzer.OfferVerdict`) |
| Trade Analyzer lineup | "-14 ±5 lineup pts" (spread on the big number), "Weakest spot after: TE" chip, pts/wk `Delta`, "Waiver pickup X recovers" `Delta`, win-now vs future `Delta` pair (`LineupModelSurface`) | `lineup_model.uncertainty.sigma_points`, `worst_position`, `points.per_week_delta`, `pickup`, `win_now_delta`, `future_delta` |
| Pick rows (web Draft Center / Players) | tap-to-expand early / mid / late bar, slot percentile, confidence, "Value 1,240 = base 1,500 x 0.83 future discount ..." (`PickValuationBreakdown`); the app's Pick Detail is the twin | `DraftPickAsset` valuation fields |
| My Team position tiles, GM Plan | tile expansion: weakest-slot league rank, "Short N deep", "N aging starters", "Future gap", every slot's rank; header "No glaring needs" / "Weakest: TE"; GM Plan "Roster needs" module (`NeedsRoomsModule`) | `my-team-needs.needs_model` (new, additive; same dict Waivers returns) |

| Live draft rows (web + app) | "Value" / "Reach" chip + riser / faller `Delta` (ADP going earlier is green) on the face; consensus rank, draft count and Est. SF gap on expand (`AdpFaceSignals`, `AdpDetailLine`); "You pick 4th" chip; team rows expand to the top player's face and "Starters 7,420 · Total 9,850"; the trade evaluator shows each side's total | `adp_verdict`, `adp_trend`, `adp_drafts`, `adp_est_sf_delta`, `canonical_*_rank`, `my_slot`, `top_player_id` (new, additive), `starter_value`, `total_value`, `send_total`, `receive_total` |
| League Recaps > History and Storylines (app) | the app's News > My League now has all four views: History (filter + season select, per-side assets, letter grades with "why" on tap) and Storylines (season award cards; biggest trade / FAAB open History) | `GET .../history`, `GET .../storylines` (`lib/leagueHistoryView.ts`) |

There is no per-week series in the lineup model payload, so the per-week figure is a chip, not a sparkline.

`they_gain` / `you_gain` are plain-words reasons from the server, not numbers, so the only number beside them is `lineup_points`. `team_stance_label` is the declared stance the Stance tile already shows, so the GM Plan chip row adds only the phase.

## Fantasy Sim identity home (phase 1, 2026-12-04)

Owner-approved overhaul of the Sim pages (mockups sim-0, 1, 3, 4). One view-model twin, `lib/simHomeView.ts` (byte-identical web and app, tests in `web-next/src/lib/simHomeView.test.ts`), feeds the components below; all of it is derived from data the sim engine already sends, and anything it does not send is left out (never faked).

| Piece | Web | App | Notes |
|---|---|---|---|
| Identity hero (crest, season/week, record, streak `Delta`, rank, playoff chip) | `SimHomeParts.tsx` `SimHomeHero` | same name | replaces the status header; streak shows from 2 in a row; the playoff chip is amber when out, never red |
| This week game card | `SimThisWeekCard` | same | both crests, win chance (shared verdict map), top 4 projected starters as faces, Set lineup, Matchup (opens the head to head in a sheet) |
| Around the league / league Feed | `SimFeedPreview`, `SimLeagueFeed.tsx` | same | upsets (from played scores + standings gap), trades, waivers, your injuries, win streaks |
| Season arc | `SimArcCard` | same | current rank, spots moved (`rank_delta`), margin over the cut. No rank-by-week chart: Home has no per-week rank history |
| Milestone | `SimMilestoneCard` | same | newest unlocked badge, nearest locked one as "Next" |
| Team identity (Team tab) | `SimTeamProfileHero.tsx` | same | record, point diff, playoff cut, rivals (next opponent, spots above/below, who beat you), core scorers |
| Trades | `SimOfferCard.tsx`, `SimTradeMarket.tsx` | same | offer faces + chips (projection change, need filled, depth thinned), who is shopping, best fits |

## Fantasy Sim phase 2: game day, season arc, delight (2026-12-04)

Twin view model `lib/simArcView.ts` (byte-identical, tests in `web-next/src/lib/simArcView.test.ts`). Data: `GET /home` now carries `arc` (`modules/sim/game_arc.py`), the recap carries `your_game.win_prob` and `awards`.

| Piece | Web | App | Notes |
|---|---|---|---|
| Game day (result page of the weekly recap story) | `SimGameDay.tsx` `SimGameDayRows` | same | win chance going in (stored per week), top 3 performers with faces and points vs projection (`Delta`), "Top performance of the week" (the engine stores weekly player lines, not plays, and the card says so), Share (the Season-in-Review card filled with the week) |
| Weekly awards page | `SimArcParts.tsx` `SimAwardsList` | same | player of the week, best manager, biggest upset, hard luck; each a fact of that week; gold is the award colour |
| Season arc | `SimRaceChart`, `SimPictureList`, `SimPathBlock`, `SimSeasonArcBody` (Home arc card opens it in a sheet) | same | rank by week from the standings the recaps already store, playoff cut dashed, picture with bye / over cut / on the line / back / clinched (clinch and elimination only when certain), the engine's playoff-odds estimate labelled as an estimate, path difficulty by the opponent's rank thirds |
| Rivalry | `SimRivalryCard` | same | needs two meetings; the head-to-head is recorded going forward and always says "since Season N, Week W" |
| Colour | | | injuries, a decline and a trailing margin are amber, never red; crest palettes have no red field (`scripts/check_verdict_colors.mjs` guards `simCrest.ts`) |

New persisted state (all display history, outside the state digest, absent in older saves): `state.awards`, `state.h2h_user`, `state.h2h_since`.

### Fantasy Sim: no red results, recap layout (2026-12-04)

A sim result is never red. A loss, an elimination, missing the playoffs, a losing streak, a long shot, a declined offer, a dropped or given player and a falling value are slate (`muted`, `--color-text-secondary`) or amber (`warning`); the recap result page headline and the user's score are slate on a loss (recap tone `muted`, `toneVar` in `SimRecapStory`). Sim code uses `bandSimNoRedTone` (verdictTone.ts), never `bandSimTone`. Injuries and error notices keep their alert tone. `scripts/check_verdict_colors.mjs` rule 12 fails a sim file (`Sim*.tsx`, `sim*.ts`) that maps a loss / elimination / streak / drop / give to a red token, returns `danger` from a `case "loss" | "out" | "eliminated" | "missed" | "drop" | "give"`, or calls `bandSimTone`.

Recap pages (`.ui-recap` in `ui.css`): the hero never shrinks below its content (a tall hero pushes the rows down, nothing overlaps) and centres with `safe center`, so the headline can never be pushed behind the page title; a headline-only hero (the awards page) uses `HeroZone compact` and hugs its content. The versus header has equal side columns, the centred score at one size for both sides, crests aligned on one line, and names that wrap at spaces only (no mid-word breaks). A standings row's Bubble badge wraps under a long name instead of overlapping it.

## Buttons

One `Button` (web `components/Button.tsx`, app `components/Button.tsx`), four plain looks. Decided with the founders after a tester said the buttons "look like AI slop, just have normal buttons".

| Variant | Look | Use |
|---|---|---|
| `primary` | solid cyan, dark ink | the ONE main action of a card or screen (at most one per card or screen) |
| `secondary` | plain outline, light ink | every other action |
| `ghost` | text only, cyan | quiet links such as Skip, Restore purchases, Sign out |
| `danger` | solid red, dark ink | Delete and other destructive confirmations only. Red is also reserved for injuries |

- Every call to action is the shared `Button` / `ButtonLink` (web) or `Button` (app). No page-local button classes (the landing `lv2-btn` glow button is gone) and no `<button>`/`<a>` painting its own solid accent, success or danger fill; `uiConsistencyGuard.test.ts` rule 6 fails the build on that. Filter chips, tabs, toggles and icon buttons are not CTAs and keep their own shape.
- One capsule family: 52 tall (token `--button-height`, app `layout.buttonHeight`), fully round (`--radius-button`, app `radii.pill`), 17px semi-bold. `size="sm"` is the compact 44 (`--button-height-compact`), the same capsule, for rows and cards; nothing is shorter than the 44pt touch target.
- The main (primary) button has a soft top-to-bottom gradient (`--btn-main-from` to `--btn-main-to`), a light top edge (`--btn-main-edge`) and a quiet glow (`--btn-main-glow`), in both themes; the ink keeps at least 4.5:1 at both gradient ends (tested in `Button.plain.test.tsx`). Secondary, ghost and danger use the same capsule but stay flat and quiet; red is for destructive only. No pulse.
- States: pressed = slight scale and dim (no layout jump, none under reduced motion); working = the label stays in the layout under a centred spinner (`aria-busy`, disabled, no second submit); disabled = muted fill with a hairline and the `disabledReason`; keyboard focus keeps the focus ring.
- Shared pieces beside the button: `RoundButton` (44 round icon button: close X, story arrows, Back), `ActionPills` (one row of 44 icon + label pills), `FloatingFooter` (the main button over a soft fade, safe-area and keyboard aware, above the bottom bar; only the player pop-up, the welcome steps and the friends league lobby), `StepProgress` (the thin bar in the welcome steps). Web `components/ui/`, app `components/`.
- Removed: `premium`, `premiumOutline`, `accentOutline`, `dangerOutline` and the `outline` / `accent` props, and the app's `PremiumGlow`. Pro actions use the same variants as everything else; gold stays on badges and the locked-card border. A selected chip uses `primary` against `secondary` for the rest.
- Labels wrap to two lines instead of clipping; rows of buttons use `flex-wrap` (web) or stack (app) so nothing clips at 320pt.
- Apple's own "Sign in with Apple" button stays the native `AppleAuthenticationButton` in the app (LoginScreen) and is never restyled to match. The web "Continue with Apple" is still a plain `Button` (unchanged by this pass).

## Topic colours (glyph icons)

One map, `lib/topicColors.ts` (byte-identical web/app twin, `scripts/check_lib_twins.mjs`), gives every topic its glyph colour from the
existing tokens. A destination topic has exactly the colour its side menu row has (`modules/destination_accents.py`, generated into
`destinationAccents.generated.ts`), so the icons inside a page match its menu row; `topicColors.test.ts` (web and app) fails if any
destination drifts. The menu, the orb and the features list are unchanged: they still read the generated accents. Web resolves a topic
with `topicVar(topic)`, the app with `topicColor(colors, topic)` (`lib/destinationAccent.ts`).

| Colour | Topics |
| --- | --- |
| accent | today, trades, leagues, account, display, legal, football |
| information (same hue as accent) | news |
| success | team, plan, scouting, privacy |
| opportunity (teal) | waivers, games, notifications, export |
| diagnostic (violet) | players, tradeHistory, commissioner, help, session, sim (Fantasy Sim, so it is not confused with football's accent) |
| danger (the menu's coral) | matchup, draft, liveDraft |
| premium (the menu's gold) | rankings, portfolio, social, pro |
| warning (amber) | alerts, basketball (only once a basketball league exists) |

Product tile (`ProductTile`, web and app): the header button, the menu's product cards and the solo game's header draw the product's icon
(football, basketball, or the controller for every Fantasy Sim place) in the one icon tile look (`TILE_SIZE`, `TILE_RADIUS`, `TILE_TINT`, no
outline), coloured by the product topic. The short line under the name names the product first in that colour ("Football · Dynasty",
"Fantasy Sim · Friends"); the menu's two product cards (`productCards` in `lib/headerMenu.ts`) replace the FantasyDesk / Fantasy Sim switch.

Rules:
- A topic glyph may wear the menu's coral or gold as its identity colour. Red and yellow chips, badges and text still mean injuries,
  delete or Pro only; Questionable stays yellow. A glyph that carries a state (selected, warning, success, delete, injury) keeps its
  state colour; the topic only colours a neutral glyph.
- Settings topics (display, notifications, privacy, help, legal, export, session) are not destinations. They are spread over accent,
  success, opportunity and diagnostic, never red or gold, so a settings list is not one colour.
- Set the colour in the shared component with a `topic` prop, never with a one-off colour on a page: `IconTile`, `ExpandHeaderFace`,
  `CompactModule`, `Collapsible`, `ExpandRow`, `EmptyState`, `SnapshotTile` and `StatStrip` (web), `MetricCard` and `DashboardStatRow`
  (app), `SectionHeading` (`iconColor`), the settings rows (web `Glyph` in `AccountContent`, app `SettingsRow` in `MoreScreen`) and the
  Sim setup `GlyphChip`. A `tone` (a state) wins over a `topic`. With neither, a registry glyph takes the topic of its own name
  (`TOPIC_FOR_ICON`, for example `trades`, `picks`, `addDrop`).
- In a page where every module would get the same glyph (the live draft room matched "live" and showed the football on every module),
  give each module its own fitting existing glyph and topic through `icon` and `topic`.
- **One icon tile** (`IconTileFrame`, web `ui/ExpandHeader.tsx`, app `ExpandHeader.tsx`): a rounded square of `TILE_SIZE` 32 with the glyph at
  `TILE_GLYPH` 20, filled with `TILE_TINT` 24% of the colour and edged with a thin `TILE_BORDER` 40% line (`lib/topicColors.ts`; the grey tone keeps
  the softer `TILE_TINT_NEUTRAL` 16% so its glyph still reaches 3:1). `IconTile`, the Account rows, the app More rows and the Sim setup chip all
  draw through it: never a per-page size, tint or circle. It is no taller than the 40pt row slot or 52/58 expand rows, so rows do not grow;
  at 320pt the 40pt slot plus 12pt gap leave 236pt for the text, as before.
- **Headings carry a topic glyph** through the shared heading components (`SectionHeading`, `SectionTitle`: `icon` + `topic`, 20px, coloured
  by topic, no tile). Only on a title that stands alone or heads a card: never on a small grey field label and never on a title beside a
  player photo. Existing registry glyphs only.
- **Tab strips** (`PillRow`, `SegmentedTabBar`; `topic` on the strip or an option): the glyph takes its topic colour selected or not, the
  label keeps its own colours. Without a `topic` a glyph takes the topic of its own name. Page-family strips pass their family's topic.
- Contrast: `topicColors.test.ts` (web, over `globals.css`) and `mobile/src/lib/topicColors.test.ts` (over `theme.ts`) check every topic
  reaches 3:1 as a glyph, bare and under its own tile tint (`TILE_TINT`), on every surface in dark and light; the state tones a tile can carry
  are checked the same way.
- The Account menu row keeps its neutral grey (its menu look is unchanged); the settings glyphs inside the page use the account topic.

## Autosub (Fantasy Sim, web + app)

A starter who does not play is replaced by a bench player who did. Solo games and friends leagues share the same screens; the server decides, the client words it
(`lib/simAutosub.ts`, byte-identical web/mobile). Every helper answers "nothing" when the field is missing (older game, ranked, real NFL league), so no line, no gap, no error.

- **Lineup row.** Only a row that matters grows one line, through the shared `note` slot of `PlayerAccordionRow` (passed by `SimPlayerLine` / `SimRosterLine`): "Sub: A. Keller Jr." in green with a 20px
  avatar, "Backup: E. Stone" in secondary text, "No sub available" (no avatar, secondary). A healthy row keeps its height. Lines come from the server's `sub` and `backup`; the client never computes a sub.
- **Header.** The Lineup module adds a part after "1 out": "sub in" (green), "2 subs in", "No sub available" (yellow, never red).
- **Row details.** One Backup line in the open tile ("Auto: <name>", the chosen name, or "Auto") with a single 44px Change link. It opens the existing `SimSheet` picker with the bench players the slot accepts
  (`simSlotAccepts`) plus an "Automatic" row that sends null. No new button on rows.
- **Switches.** Solo: an "Autosub" row right under "Auto-manage my lineup" (only when the response has `autosub`). Friends: a fourth row in My team settings (`simMySettings.ts`), disabled with "The Commissioner turned
  this off for the whole league." when `by_commissioner`. Commissioner rules and lobby setup draw it through the existing switch list (`RULE_SWITCH_KEYS`); the server never sends it for a real league.
- **Recap and box score.** The sub's row gets a green "Sub" `SimToneBadge` and "In for M. Ross, out (ankle)" (`SimRecapSubNote`); a row nobody could replace says "No sub available". The "Your starters" heading counts
  "1 autosub". The recap story adds one line per sub ("Autosub put A. Keller Jr. in for M. Ross.") on the lineup page, which also opens for a week whose only lineup event was a sub.
- **Colour.** Green for the sub, yellow for Questionable and "No sub available", red only for injuries. Names always have an avatar where a player is named. Real NFL leagues never show any of it.

## Trade cards (module 7, web + app)

One `TradeCard` per platform (`web-next/src/components/ui/TradeCard.tsx`, `mobile/src/components/TradeCard.tsx`) and one twin lib for the facts (`lib/tradeCard.ts`, byte-identical, in `scripts/check_lib_twins.mjs`). Every place that draws ONE deal uses it: the Trade hub top idea, an idea opened from a list, a Fantasy Sim offer (solo and friends leagues, the same component), a sim counter, Build an offer, recap trades and the sample league.

- **Top to bottom.** The other team (its own tap target for the team sheet) with one muted line only when the data exists; the title (22) in words; "+400 value for you" (green) / "-60 value for you" (muted gray, never red) / "Even value"; **You get first** with its total (green label), then **You send** with its total (neutral); the plain reason; one quiet note (confidence and any caution); the page's buttons (44) plus "Details" when there is more. No bars, no "You win by" scale, no "Value edge" block, no colour stripe. The win percent stays inside Details (`LeanBarMeter`).
- **Words come only from the server's band** (`tradeVerdictWords`): Favorable, Smash Accept and Accept read as good, Fair as "Fair trade", Slight Overpay and Counter as "You pay a bit extra" ("They offer a bit less" for an offer), Major Overpay, Decline and Hard Decline as "You pay too much" ("They offer much less"). An unknown label gives no title. A missing number leaves its line out; a side total shows only when every asset has a value.
- **Rows** are the module 3 row (`TradeAssetCard row`): photo 44, full name, meta line, value at the right, min 64; a pick is the same row with the round badge. Names and numbers are never cut.
- **Lists of ideas** (More ideas, All trades, finder results) are one glass card of rows (`TradeListCard`; on the app a FlatList gives each row its `place`): main player photo 48, "Get X", "Send Y, Z", team, value, chevron. A tap opens the full card in place. A finder's note ("We added ...") stays under its row.
- **Sim** shows no hidden value: no verdict, no value line, no totals; Accept / Counter / Decline sit under the card with every existing disabled state, warning and confirm step.
- **Past deals** (history, shared, community, recap, GM Plan, briefing): `ExchangeSide` / `ExchangePair` use the same side look, what you get first, one column. A deal between two other teams names the teams (`tradeSideLabels`, "Harbor Foxes got") with neutral labels.
- **Not the card:** three or more team deals (`MultiTeam*`) keep their layout and only reuse the rows; the Trade Analyzer and the sim builder (`TradeScale`) stay builders; the share pictures are separate.


**Sim badges** (`SimAchievementBadge`, `lib/simBadge.ts` twin): one line-drawn symbol per achievement key of `modules/sim/game_achievements.py` (a number where the number is the point: win or loss streak, 2x, 3x). Epic is gold with a dark symbol, rare teal with white, common and every bad badge neutral (never red or green), locked the same symbol in a muted outline. The rarity word stays in the row. An unknown key draws a trophy. `lib/simBadge.test.ts` reads the Python file, so a new key fails until it has a symbol.
