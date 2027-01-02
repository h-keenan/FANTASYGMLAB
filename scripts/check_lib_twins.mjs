#!/usr/bin/env node
// Drift guard for the web/mobile lib twins.
//
// web-next/src/lib and mobile/src/lib each hold hand-maintained copies of the
// same pure-TS modules (feature catalog, verdict copy, trade bands, ...).
// There is no shared package, so nothing stops one copy being edited alone.
// This check classifies EVERY same-named non-test file pair and fails when:
//
//   - a pair carrying `// SHARED BEGIN` / `// SHARED END` markers in both
//     files has different code between the markers (comments/imports/quote
//     style/whitespace ignored). This is automatic, no registry entry;
//   - a pair listed in IDENTICAL is not byte-identical;
//   - a pair listed in MIRRORED differs in code (comments, import lines,
//     quote style, whitespace and trailing commas ignored);
//   - a pair is not classified at all (a new twin must pick a bucket, so
//     drift can never start silently);
//   - a pair listed in DIVERGED has actually converged (promote it) or a
//     registry entry points at a file that no longer exists in both trees.
//
// DIVERGED is the acknowledged-debt baseline: twins that already differ in
// code (platform imports, extra helpers, real drift). Shrink it by promoting
// files to MIRRORED/SHARED, never grow it to silence a failure.
//
// Usage: node scripts/check_lib_twins.mjs   (exit 1 on any violation)
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Byte-identical in both trees (generated files and imports-free pure modules).
export const IDENTICAL = [
  "displayFormat.ts",
  "scoreCard.ts",
  "cardRail.ts",
  "tradePitch.ts",
  "tradeCard.ts",
  "versusRow.ts",
  "textGlue.ts",
  "founderAnalyticsBlocks.ts",
  "leagueSlots.ts",
  "seasonYear.ts",
  "pendingChoice.ts",
  "onboardingResume.ts",
  "autoDraft.ts",
  "tabFit.ts",
  "listControls.ts",
  "draftCenterReason.ts",
  "loadState.ts",
  "heldAssets.ts",
  "draftQueueSaver.ts",
  "simOfferButtons.ts",
  "simAlerts.ts",
  "simProjection.ts",
  "simQueuedClaims.ts",
  "simDraftBest.ts",
  "simSetupDraft.ts",
  "simErrorText.ts",
  "gradingRetry.ts",
  "transportError.ts",
  "errorMessages.ts",
  "useRefreshableLoad.ts",
  "settle.ts",
  "useSettle.ts",
  "guessThePlayerNameMatchReveal.ts",
  "ageBlock.ts",
  "notReadyMessages.ts",
  "tradeUnresolved.ts",
  "myTeamNotShown.ts",
  "deviceTimeZone.ts",
  "notReadyCopy.ts",
  "reportProblem.ts",
  "useVerdictScorecard.ts",
  "verdictScorecard.ts",
  "overallRatingBands.ts",
  "playerHeroView.ts",
  "playerQuickTop.ts",
  "uiPrimitives.ts",
  "designTokens.ts",
  "look.ts",
  "sampleMatchup.ts",
  "teamBlockColors.ts",
  "topicColors.ts",
  "teamHelmet.ts",
  "todayDay.ts",
  "teamColors.ts",
  "waiverHeroView.ts",
  "teamHealthView.ts",
  "waiverPickView.ts",
  "leagueRankingsView.ts",
  "tradeHeroView.ts",
  "todayHeroView.ts",
  "todayFirst.ts",
  "afterFullDashboard.ts",
  "newsFeedView.ts",
  "matchupView.ts",
  "myTeamView.ts",
  "leagueRowView.ts",
  "accountDeletionCopy.ts",
  "themeCopy.ts",
  "communityTrades.ts",
  "pageCopy.ts",
  "waiverBoard.ts",
  "waiverSearch.ts",
  "liveDraftRefresh.ts",
  "liveDraftStalePicks.ts",
  "collegeScoutingCopy.ts",
  "watchlistFull.ts",
  "tradeVerdictHero.ts",
  "adpPresentation.ts",
  "dataFreshness.ts",
  "dataSourcesCopy.ts",
  "prospectProfile.ts",
  "appHeader.ts",
  "headerContext.model.ts",
  "headerPlace.ts",
  "placeSwitcher.ts",
  "headerMenu.ts",
  "formDraft.ts",
  "deskTypes.ts", // the Desk wire shapes (moves, live games, game key players): the website reads the same endpoints as the app
  "deskStore.ts", // the Desk store (check-off queue, 404 means missing); the website's Moves page runs on it
  "deskView.ts", // the Desk view model (games, moves, where a move opens)
  "gameKeyPlayers.ts", // the game page's Key players plan
  "leaguesGlance.ts", // types and wording of the leagues glance (deskView uses its ordinal)
  "simSignals.ts",
  "friendsCountStore.ts",
  "simHomeView.ts",
  "simAnalytics.ts",
  "beginnerWeekly.ts",
  "beginnerWeeklyAnalytics.ts",
  "fantasyTerms.ts",
  "beginnerAnalytics.ts",
  "simAnalyticsCore.ts",
  "leagueSettingsCheck.ts",
  "simArcView.ts",
  "compactModule.ts",
  "playoffSosView.ts",
  "playerDepthInjury.ts",
  "injuryChip.ts",
  "playerTap.ts",
  "playerPage.ts",
  "swipeTabs.ts",
  "todayDismiss.ts",
  "referralCopy.ts",
  "referralRedeem.ts",
  "simLobby.ts",
  "simInvite.ts",
  "simLeagues.ts",
  "simLeagueDraft.ts",
  "simReactions.ts",
  "simLeagueRanks.ts",
  "simFriendLeague.ts",
  "simFriendFixtures.ts",
  "simFriendCommissioner.ts",
  "simFriendCommissionerFixtures.ts",
  "simFriendRules.ts",
  "simRookieTrade.ts",
  "simFriendWaivers.ts",
  "simFriendWaiversFixtures.ts",
  "simFriendTrades.ts",
  "simFriendTradesFixtures.ts",
  "simServerAnswers.ts",
  "realServerAnswers.ts",
  "simDaily.ts",
  "simDailyFixtures.ts",
  "simGauntlet.ts",
  "simGauntletFixtures.ts",
  "simChat.ts",
  "simFriends.ts",
  "simFriendsStore.ts",
  "simSocial.ts",
  "simFriendsFixtures.ts",
  "simHomePage.ts",
  "simSwitches.ts",
  "simBirth.ts",
  "simReal.ts",
  "simCardStyles.ts",
  "simCardStylesFixtures.ts",
  "simUsername.ts",
  "guestSignOutCopy.ts",
  "friendLeagues.ts",
  "beginnerLessons.ts",
  "friendGlyphs.ts",
  "pushKeepPrompt.ts",
  "seasonMomentsView.ts",
  "playoffBracket.ts",
  "commissionerLineups.ts",
  "statusHeader.ts",
  "lineupLock.ts",
  "basketball.ts",
  "basketballView.ts",
  "basketballRecap.ts",
  "myTeamCompact.ts",
  "myTeamRooms.ts",
  "connectFlow.ts",
  "connectChecking.ts",
  "privateLeagueHelp.ts",
  "yahooConnect.ts",
  "recapCard.ts",
  "recapPage.ts",
  "simTeamIdentity.ts",
  "onboardingFlow.ts",
  "pendingExperienceLevel.ts",
  "firstLeagueGuide.ts",
  "legalSections.ts",
  "beginnerBridge.ts",
  "beginnerBridgeAnalytics.ts",
  "teamSheet.ts",
  "teamTap.ts",
  "tradeHubGate.ts",
  "playerBadges.ts",
  "playerMetaFit.ts",
  "moduleTemplates.ts",
  "tradeIdeaSummary.ts",
  "gmPlanPlan.ts",
  "gmPlanHeader.ts",
  "gmPlanView.ts",
  "computedSurface.ts",
  "dataSurface.ts",
  "leagueRecapsPresentation.ts",
  "gmTargetsPresentation.ts",
  "tradeIdeaPick.ts",
  "trackRecordView.ts",
  "tradeOutcomeChips.ts",
  "teamStatusModules.ts",
  "chartSeries.ts",
  "verdictTone.ts",
  "simSummaries.ts",
  "wrapped.ts",
  "wrappedDeck.ts",
  "wrappedRecap.ts",
  "billingSource.ts",
  "simWatch.ts",
  "simMoments.ts",
  "simAchievements.ts",
  "simBadge.ts",
  "simOffseasonSummary.ts",
  "simTradeSheet.ts",
  "simSetupView.ts",
  "simMySettings.ts",
  "simAutosub.ts",
  "tradeSheetPicker.ts",
  "tradeScale.ts",
  "confirmInPlace.ts",
  "overlayStack.ts",
  "busyRetry.ts",
  "destinationAccents.generated.ts",
  "directionCheckin.ts",
  "draftSignals.ts",
  "filterSheet.ts",
  "freeLimits.ts",
  "portfolioFree.ts",
  "injuryTone.generated.ts",
  "injuryLabels.generated.ts",
  "limitWall.ts",
  "lineupSlots.ts",
  "liveFeed.ts",
  "liveScores.ts",
  "matchupPlanner.ts",
  "matchupLive.ts",
  "matchupModules.ts",
  "matchupPlayersLeft.ts",
  "money.ts",
  "playersModules.ts",
  "rosterBasis.ts",
  "leagueStandings.ts",
  "playersPresentation.ts",
  "playerAnatomy.ts",
  "avatarFallback.ts",
  "multiTeamIdeas.ts",
  "multiTeamTrade.ts",
  "insightLinks.ts",
  "navCatalog.ts",
  "navSheet.ts",
  "opponentProfile.ts",
  "pageFamilies.ts",
  "playerCard.ts",
  "playerListRow.ts",
  "playerNameDisplay.ts",
  "pqvContext.ts",
  "sampleLeague.ts",
  "lessonProgress.ts",
  "sessionTab.ts",
  "sheetTabs.ts",
  "simAsOf.ts",
  "simCrest.ts",
  "simGame.ts",
  "simPaths.ts",
  "simSource.ts",
  "simMove.ts",
  "simHistory.ts",
  "simStory.ts",
  "simScoreTier.ts",
  "simPlayerSheet.ts",
  "simHub.ts",
  "newsDigest.ts",
  "newsLinks.ts",
  "simHubPresets.ts",
  "simLeagueRosters.ts",
  "simScouting.ts",
  "simTo.ts",
  "weeklyProjection.ts",
  "simReview.ts",
  "simDraft.ts",
  "simFetchOnce.ts",
  "simTone.ts",
  "tradeIdeaTarget.ts",
  "emailSignIn.ts",
  "simSearchFocus.ts",
  "simManagerLabel.ts",
  "simGrade.ts",
  "colorMeaning.ts",
  "simGameFlow.ts",
  "simScroll.ts",
  "simRecapStory.ts",
  "simRealism.ts",
  "storyCarousel.ts",
  "motion.ts",
  "simNotifications.ts",
  "simLayout.ts",
  "simPresentation.ts",
  "startHere.ts",
  "startSitRange.ts",
  "tabIcons.ts",
  "iconNames.ts",
  "iconPaths.ts",
  "teamLabel.ts",
  "terms.ts",
  "tradeCautions.ts",
  "tradeValueBands.generated.ts",
  "verdictText.ts",
  "presence.ts",
  "accountSections.ts",
  "simErrorCopy.ts",
  "badDayCopy.ts",
  "serverReachability.ts",
  "requestTimeouts.ts",
  "latestRequest.ts",
  "accountScope.ts",
  "accountCaches.ts",
  "shareToggleFlow.ts",
  "useLatestGate.ts",
  "sessionEnded.ts",
  "sessionLookup.ts",
  "shareLinks.ts",
  "beginnerScreenHelp.ts",
];

// Same code, differing only in comments / import specifiers / quote style.
export const MIRRORED = [
  "nflGames.ts", // the week's games in three groups (imports need the .ts extension in the app)
  "useWatchedFreeAgents.ts",
  "basketballFixtures.ts", // made-up My week test data; quote style differs
  "portfolioUnreadable.ts", // imports ./leaguePlatform (mobile needs the .ts extension)
  "archivedLeagues.ts", // imports ./leaguePlatform (mobile needs the .ts extension for node strip-types tests)
  "useAfterFullDashboard.ts",
  "offlineToday.ts", // Last updated age wording + shown-at stamp (mobile import needs the .ts extension)
  "plan.ts", // the one client Pro answer (planOf)
  "usePresence.ts",
  "waiverGroups.ts", // imports ./money (mobile needs the .ts extension for node strip-types tests)
  "pickBadge.ts",
  "collegeScoutingPresentation.ts", // projected-rating label helpers + scouting presentation; only the api import path differs
  "waiversHeader.ts",
  "playerNameFit.ts",
  "bottomNav.ts",
  "simGameChrome.ts",
  "bottomPillStore.ts",
  "useBottomPillContext.ts",
  "useDataFreshness.ts",
  "bottomBarMetrics.ts",
  "dropsPresentation.ts",
  "experienceCopy.ts",
  "formatPlayerName.ts",
  "notificationControls.ts",
  "freeLeagueCap.ts",
  "glossary.ts",
  "paidPreviews.ts",
  "playerNameFixtures.ts",
  "paywallCopy.ts",
  "proPageView.ts",
  "apiDefaults.ts",
  "firstRunFlow.ts",
  "orbCoachmark.ts",
  "useFirstRunPrompt.ts",
  "premiumComparison.ts",
  "sleeperConnectErrors.ts",
  "support.ts",
  "tapForWhyContent.ts",
  "teamStatus.ts",
  "todayView.ts",
  "todayOverview.ts",
  "todayBento.ts",
  "useDelayedFlag.ts",
  "useSimLeagueRosters.ts",
  "valueHistoryPresentation.ts",
  "bestEffort.ts",
];

// Known, already-divergent twins (see header). Keep sorted.
export const DIVERGED = [
  // Platform glue that is meant to differ (storage, SDKs, env, gestures).
  "analytics.ts",
  "usePageFocused.ts", // web: a mounted page is the page on screen; app: asks the navigator, covered pages stay mounted
  "placeRoutes.ts", // route <-> Place translation (web: paths and queries; app: route names and params); the model both read is headerPlace.ts
  "useSwitcherSources.ts", // platform hook over the shared placeSwitcher reads (web: next api; app: react-native api import)
  "favoriteTeam.ts", // platform binding of the same local-only helper (web: localStorage; app: AsyncStorage, async)
  "userStorage.ts", // platform binding of accountScope.ts (web: sync localStorage + sessionStorage; app: AsyncStorage)
  "useOverlay.ts", // platform hook over the shared overlayStack (web: useId + runtime; mobile: Modal registration)
  "api.ts", // types are hand-duplicated; see docs/web-mobile-lib-twins.md
  "env.ts",
  "errorReporter.ts",
  "guessThePlayerDismissed.ts",
  "guessThePlayerNameMatchDismissed.ts",
  "onboardingAnalytics.ts",
  "sheetGesture.ts",
  "useSimSwitches.ts", // platform hook over the shared simSwitches reads (web: one module store + useSyncExternalStore; app: React Query)
  "useSavedLeagues.ts", // platform hook over the same saved_leagues read (web: useState + share; app: one React Query entry for the menu, switcher and orb)
  "useMotion.ts", // platform glue: matchMedia / IntersectionObserver vs AccessibilityInfo
  "simRookieNotice.ts",
  "supabase.ts",
  // Pure logic that has drifted or been edited on one side only. Promote to
  // MIRRORED / SHARED markers as each one is reconciled.
  "alertReadSync.ts",
  "destinationAccent.ts",
  "featureCatalog.ts",
  "gamesPresentation.ts",
  "gmPlanSnapshot.ts",
  "guillotine.ts",
  "idpPresentation.ts",
  "leaguePlatform.ts",
  "leaguePlayerSearch.ts",
  "managerTendencies.ts",
  "matchupPresentation.ts",
  "myTeamAnalysis.ts",
  "percentileExplorer.ts",
  "pickGroups.ts",
  "playerQuickViewPresentation.ts",
  "playerTier.ts",
  "portfolioLoader.ts",
  "portfolioProgress.ts",
  "roundupPresentation.ts",
  "sampleDashboard.ts",
  "scoutingLens.ts",
  "thisWeek.ts",
  "todayPlan.ts",
  "tradeOffer.ts",
  "tradeShortcuts.ts",
];

const SHARED_BEGIN = "// SHARED BEGIN";
const SHARED_END = "// SHARED END";

export function normalizeCode(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^\s*import\b[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^\s*import\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/\\'/g, "'")
    .replace(/'/g, '"')
    .replace(/\s+/g, "")
    .replace(/;/g, "")
    .replace(/,(?=[)\]}])/g, "");
}

function sharedBlock(source) {
  const start = source.indexOf(SHARED_BEGIN);
  const end = source.indexOf(SHARED_END);
  if (start < 0 || end <= start) return null;
  return source.slice(start + SHARED_BEGIN.length, end);
}

function listLib(dir) {
  return new Set(readdirSync(dir).filter((f) => f.endsWith(".ts") && !/\.test\.ts$/.test(f)));
}

export function checkTwins(root) {
  const webDir = path.join(root, "web-next/src/lib");
  const mobileDir = path.join(root, "mobile/src/lib");
  const web = listLib(webDir);
  const mobile = listLib(mobileDir);
  const twins = [...web].filter((f) => mobile.has(f)).sort();
  const errors = [];
  const registered = new Set([...IDENTICAL, ...MIRRORED, ...DIVERGED]);

  for (const name of registered) {
    if (!twins.includes(name)) {
      errors.push(`${name}: listed in the twin registry but missing from web-next/src/lib or mobile/src/lib`);
    }
  }

  for (const name of twins) {
    const w = readFileSync(path.join(webDir, name), "utf8");
    const m = readFileSync(path.join(mobileDir, name), "utf8");
    const wShared = sharedBlock(w);
    const mShared = sharedBlock(m);
    if ((wShared === null) !== (mShared === null)) {
      errors.push(`${name}: SHARED markers exist in only one of the two copies`);
      continue;
    }
    if (wShared !== null) {
      if (normalizeCode(wShared) !== normalizeCode(mShared)) {
        errors.push(`${name}: SHARED block differs between web-next and mobile; edit both together`);
      }
      continue;
    }
    if (IDENTICAL.includes(name)) {
      if (w !== m) errors.push(`${name}: must be byte-identical in web-next and mobile`);
    } else if (MIRRORED.includes(name)) {
      if (normalizeCode(w) !== normalizeCode(m)) {
        errors.push(`${name}: code drifted between web-next and mobile (only comments/imports/quotes may differ)`);
      }
    } else if (DIVERGED.includes(name)) {
      if (normalizeCode(w) === normalizeCode(m)) {
        errors.push(`${name}: the two copies now match; move it from DIVERGED to MIRRORED (or IDENTICAL)`);
      }
    } else {
      errors.push(
        `${name}: new web/mobile lib twin with no drift classification; add it to IDENTICAL, MIRRORED or DIVERGED in scripts/check_lib_twins.mjs (or add SHARED markers)`,
      );
    }
  }
  return { errors, twins };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { errors, twins } = checkTwins(root);
  if (errors.length) {
    console.error(`Lib twin drift check failed (${errors.length}):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`Lib twin drift check passed (${twins.length} twin files).`);
}
