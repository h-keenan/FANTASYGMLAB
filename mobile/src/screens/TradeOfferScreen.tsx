import { bandColor } from '../lib/verdictToneTheme';
import GainSplit from '../components/GainSplit';
import { offerGainLines } from '../lib/computedSurface';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useLatestGate } from '../lib/useLatestGate';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import AppText from '../components/AppText';
import { SkeletonPage } from '../components/Skeleton';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import TradeCompactCard, { type TradeCardAsset } from '../components/TradeCompactCard';
import GridBackground from '../components/GridBackground';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import PremiumLock from '../components/PremiumLock';
import { usePlanVersion } from '../lib/planChange';
import ToneBadge from '../components/ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { api, type TradeTargetOffer, type TradeTargetResponse } from '../lib/api';
import { trackUse } from '../lib/analytics';
import { toUserErrorMessage } from '../lib/errorMessages';
import { useOrbClearance } from '../lib/orbLayout';
import { offerPrefillFrom } from '../lib/tradeOffer';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { usePullRefresh } from '../lib/usePullRefresh';
import { spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'TradeOffer'>;

/** A package asset as a trade-card asset (avatar fields, market value for the live meter). Same mapping as TradeIdeaCard. */
function toCardAsset(asset: TradeTargetOffer['package']['send'][number], index: number): TradeCardAsset {
  if (asset.asset_type === 'pick') {
    return { key: `pick-${index}`, pickLabel: asset.label || 'Draft pick', value: asset.score ?? null };
  }
  return {
    key: asset.player_id ?? `p-${index}`,
    player: { id: asset.player_id ?? null, name: asset.name || 'Player', position: asset.position, team: asset.team, age: asset.age, tier: asset.tier },
    detail: [asset.team, asset.age ? `Age ${asset.age}` : null].filter(Boolean).join(' · ') || null,
    value: asset.score ?? null,
    ovr: asset.overall_rating ?? null,
  };
}

/**
 * "Build an offer" (web twin: TradeOfferContent.tsx). The user picked a player
 * on ANOTHER team; GET .../trade-target (modules/trade_target_offers.py) built
 * 2-3 packages: what to send, what the other side adds back, how likely they
 * are to say yes, and why in plain English. Each card opens in Make a Trade
 * to tweak and share. Pro, gated the same way as Trade Finder.
 */
export default function TradeOfferScreen({ route, navigation }: Props) {
  const { leagueId, leagueName, playerId } = route.params;
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const headerHeight = useHeaderHeight();
  const orbClearance = useOrbClearance();
  const { lens, lensReady } = useValuationLens(leagueId);
  const [result, setResult] = useState<TradeTargetResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useScreenHeaderTitle(navigation, 'Build an Offer', leagueName);

  const gate = useLatestGate();

  const [refreshFailed, setRefreshFailed] = useState(false);
  // `quiet` is a pull or a retry of a refresh: the offers on screen (and which cards the person has open) stay put while the new read runs,
  // and a failed one keeps them under the small Retry strip. The first read (and a change of league, player or lens) starts clean.
  const read = useCallback(
    (quiet: boolean) => {
      const isCurrent = gate.begin();
      if (!quiet) {
        setResult(null);
        setError(null);
      }
      return api
        .getTradeTargetOffers(leagueId, playerId, lens)
        .then((value) => {
          if (!isCurrent()) return;
          setResult(value);
          setRefreshFailed(false);
        })
        .catch((err) => {
          if (!isCurrent()) return;
          if (quiet) setRefreshFailed(true);
          else setError(toUserErrorMessage(err, 'Could not build an offer.'));
        });
    },
    [gate, leagueId, playerId, lens],
  );
  const load = useCallback(() => void read(false), [read]);
  const pull = usePullRefresh(() => read(result !== null));

  // Wait for the league's own lens (a read with the default one would be thrown away and repeated), and count the build once.
  const trackedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!lensReady) return;
    const key = `${leagueId}:${playerId}`;
    if (trackedFor.current !== key) {
      trackedFor.current = key;
      trackUse('trade_offer_built', 'used');
    }
    load();
  }, [load, lensReady, leagueId, playerId]);

  // A purchase made anywhere re-reads the offers (the lock stays until the answer lands), so it clears without leaving the screen.
  const planVersion = usePlanVersion();
  const seenPlanVersion = useRef(planVersion);
  useEffect(() => {
    if (seenPlanVersion.current === planVersion) return;
    seenPlanVersion.current = planVersion;
    if (lensReady) void read(true);
  }, [planVersion, lensReady, read]);

  const acceptColor = (label: TradeTargetOffer['acceptance']['label']) =>
    bandColor(colors, label === 'Likely' ? 'good' : label === 'Possible' ? 'caution' : 'bad');

  const openInAnalyzer = (offer: TradeTargetOffer) => {
    trackUse('trade_offer_opened_in_analyzer', 'used');
    navigation.navigate('Trades', {
      leagueId,
      leagueName,
      initialTab: 'make',
      offerPrefill: offerPrefillFrom(offer),
    });
  };

  if (error) {
    return (
      <View style={[styles.root, { paddingTop: headerHeight + spacing.md }, styles.pad]}>
        <GridBackground />
        <EmptyState icon="alert-circle-outline" title="Could not build an offer." subtitle={error} actionLabel="Try again" onPressAction={load} />
      </View>
    );
  }
  if (!result) return <SkeletonPage label="your offers" layout="cards" topInset={headerHeight} />;

  if (result.status === 'locked') {
    return (
      <View style={[styles.root, { paddingTop: headerHeight + spacing.md }, styles.pad]}>
        <GridBackground />
        <PremiumLock
          title={result.upsell?.title ?? 'Build an offer for any player'}
          cta={result.upsell?.cta}
          description={result.upsell?.body ?? 'Pick a player on another team and Pro builds the offer for you.'}
          feature="build_an_offer"
          leagueName={leagueName}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL}
        refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.textSecondary} />}
        contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.md, paddingBottom: orbClearance + spacing.lg }]}
      >
        {refreshFailed ? <RefreshFailedStrip onRetry={pull.onRefresh} /> : null}
        {result.offers.length > 0 ? (
          <>
            <AppText style={styles.headline}>{result.headline}</AppText>
            {result.offers.map((offer) => (
              <TradeCompactCard
                key={offer.rank}
                testID="offer-card"
                defaultOpen
                title={
                  <View style={styles.titleRow}>
                    <AppText style={styles.offerTitle} numberOfLines={2}>
                      Offer {offer.rank}: {offer.title}
                    </AppText>
                    <ToneBadge label={`${offer.acceptance.label} to accept`} color={acceptColor(offer.acceptance.label)} />
                  </View>
                }
                give={offer.package.send.map(toCardAsset)}
                get={offer.package.receive.map(toCardAsset)}
                netValue={offer.receive_value - offer.send_value}
              >
                {offer.price_note ? <AppText style={styles.priceNote}>{offer.price_note}</AppText> : null}
                <GainSplit gains={offerGainLines(offer)} />
                {offer.why.map((line) => (
                  <AppText key={line} style={styles.why}>
                    {'• '}
                    {line}
                  </AppText>
                ))}
                <AppText style={styles.acceptReason}>{offer.acceptance.reason}</AppText>
                <Button label="Open in Trade Analyzer" onPress={() => openInAnalyzer(offer)} />
              </TradeCompactCard>
            ))}
          </>
        ) : (
          <EmptyState
            icon="swap-horizontal-outline"
            title="No offer to show"
            subtitle={result.headline}
            actionLabel={result.status === 'not_rostered' ? 'Go to Waivers' : result.status === 'error' ? 'Try again' : undefined}
            onPressAction={
              result.status === 'not_rostered'
                ? () => navigation.navigate('Waivers', { leagueId, leagueName, playerId })
                : result.status === 'error'
                  ? load
                  : undefined
            }
          />
        )}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    pad: { paddingHorizontal: spacing.lg },
    content: { paddingHorizontal: spacing.lg, gap: spacing.md },
    headline: { fontSize: FS.body, color: colors.textSecondary },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    offerTitle: { flex: 1, fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    priceNote: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
    why: { fontSize: FS.bodySm, lineHeight: 21, color: colors.textSecondary },
    acceptReason: { fontSize: FS.label, color: colors.textTertiary },
  });
}
