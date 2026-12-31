import { watchlistFullNotice } from '../lib/watchlistFull';
import React, { useEffect, useMemo, useState } from 'react';
import { useNotice } from './NoticeToast';
import { StyleSheet, View } from 'react-native';
import { Button } from './kit';
import { leagueActionLayout, type LeagueActionKey } from '../lib/playerHeroView';
import { api, type RankedPlayer } from '../lib/api';
import { tradeShortcutsFor } from '../lib/tradeShortcuts';
import { canBuildOffer } from '../lib/tradeOffer';
import { leagueServes } from '../lib/leaguePlatform';
import { useRosterOwnership } from '../lib/useRosterOwnership';
import { navigateInOpenTab, navigationRef } from '../navigation/navigationRef';
import { spacing } from '../theme';

/**
 * The contextual league actions on Player Quick View (web twin:
 * PlayerLeagueActions.tsx): "Add to Trade" for any rostered player, "Find
 * trades" for the user's own, "Build an offer" (first, one primary button) for
 * a player on ANOTHER team, and "Add to Watchlist" (☆/★) for players not
 * on the user's roster. Roster membership comes from the same
 * useRosterOwnership hook Player Detail uses; until it answers only nothing
 * shows, never a guess. `onNavigate` lets the sheet close itself first.
 */
export default function PlayerLeagueActions({
  player,
  leagueId,
  leagueName,
  onNavigate,
  hideAddToTrade = false,
}: {
  player: RankedPlayer;
  leagueId: string;
  leagueName: string;
  /** Leaves for another page: the owner closes its pop-ups, waits for them to be gone, then runs `go` (see lib/afterOverlays.ts). */
  onNavigate: (go: () => void) => void;
  /** Quick view opened inside the Trade Analyzer itself. */
  hideAddToTrade?: boolean;
}) {
  const notify = useNotice();
  const styles = useMemo(() => createStyles(), []);
  const ownership = useRosterOwnership(leagueId);
  const shortcuts = tradeShortcutsFor(player.player_id, ownership);
  const showAddToTrade = shortcuts.canAddToTrade && !hideAddToTrade;
  // Offers and trade ideas need routes an imported league's platform cannot answer: not offered, so no button ends on an error.
  const showBuildOffer = !hideAddToTrade && canBuildOffer(player.player_id, ownership) && leagueServes(leagueId, '/trade-target');
  const onMyRoster = ownership?.myPlayerIds.has(player.player_id) ?? null;
  const [watching, setWatching] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (onMyRoster !== false) {
      setWatching(null);
      return;
    }
    let cancelled = false;
    api
      .getGmTargets(leagueId)
      .then((result) => {
        if (!cancelled) setWatching(result.targets.some((t) => t.player_id === player.player_id));
      })
      .catch(() => {
        if (!cancelled) setWatching(null);
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, player.player_id, onMyRoster]);

  const goTrades = (initialTab: 'make' | 'search') => {
    onNavigate(() => {
      if (navigationRef.isReady()) navigateInOpenTab('Trades', { leagueId, leagueName, initialTab, tradePlayer: player });
    });
  };

  const toggleWatch = async () => {
    if (watching === null || busy) return;
    setBusy(true);
    try {
      if (watching) {
        await api.removeGmTarget(leagueId, player.player_id);
        setWatching(false);
      } else {
        const result = await api.addGmTarget(leagueId, player.player_id, 'player_quick_view');
        if (result.ok) setWatching(true);
        else if (result.reason === 'at_cap') {
          const full = watchlistFullNotice(result.cap, 'adding');
          notify.alert(full.title, full.body);
        } else notify.alert('Could not update Watchlist', 'Please try again in a moment.');
      }
    } catch {
      notify.alert('Could not update Watchlist', 'Please try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  const goBuildOffer = () => {
    onNavigate(() => {
      if (navigationRef.isReady()) navigateInOpenTab('TradeOffer', { leagueId, leagueName, playerId: player.player_id });
    });
  };

  const available: LeagueActionKey[] = [
    ...(showBuildOffer ? (['build_offer'] as const) : []),
    ...(showAddToTrade ? (['add_to_trade'] as const) : []),
    ...(shortcuts.canFindTrades && leagueServes(leagueId, '/trade-finder') ? (['find_trades'] as const) : []),
    ...(watching !== null ? (['watch'] as const) : []),
  ];
  if (available.length === 0) return null;
  const { primary, secondary } = leagueActionLayout(available);
  const name = player.name ?? 'this player';
  const buttonFor = (key: LeagueActionKey) => {
    const variant = key === primary ? 'primary' : 'secondary';
    const style = key === primary ? styles.primary : styles.secondary;
    if (key === 'build_offer') {
      return <Button key={key} label="Build an offer" variant={variant} onPress={goBuildOffer} style={style} accessibilityLabel={`Build an offer for ${name}`} />;
    }
    if (key === 'add_to_trade') {
      return <Button key={key} label="Add to Trade" variant={variant} onPress={() => goTrades('make')} style={style} accessibilityLabel={`Add ${name} to a trade`} />;
    }
    if (key === 'find_trades') {
      return <Button key={key} label="Find trades" variant={variant} onPress={() => goTrades('search')} style={style} accessibilityLabel={`Find trades for ${name}`} />;
    }
    return <Button key={key} label={watching ? '★ Watching' : '☆ Add to Watchlist'} variant="secondary" onPress={toggleWatch} disabled={busy} style={style} />;
  };
  return <View style={styles.row}>{(primary ? [primary, ...secondary] : secondary).map(buttonFor)}</View>;
}

function createStyles() {
  return StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    // One primary spans the row; the secondary actions sit two to a row.
    primary: { flexBasis: '100%' },
    secondary: { flexBasis: '47%', flexGrow: 1 },
  });
}
