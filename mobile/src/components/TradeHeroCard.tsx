import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
import { StyleSheet, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from './AppText';
import Button from './Button';
import HeroCard from './HeroCard';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PlayerName from './PlayerName';
import Tag from './Tag';
import { Collapse } from './Presence';
import TradeIdeaCard, { ideaToShareVerdict, shareAssetsToPlayers } from './TradeIdeaCard';
import TradeSharePreviewModal from './TradeSharePreviewModal';
import { useDensity } from '../context/DensityContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import type { PresentationAsset, TradeIdea } from '../lib/api';
import { pickCompactLabel } from '../lib/tradeIdeaPick';
import {
  TRADE_HUB_COPY,
  tradeAssetSub,
  tradeBandTag,
  tradeEdgeText,
  tradeEdgeTone,
  tradeFullRationale,
  tradePartnerTag,
} from '../lib/tradeHeroView';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { spacing, type ThemeColors, FS } from '../theme';

function HeroSide({ label, assets, testID }: { label: string; assets: PresentationAsset[]; testID: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.side} testID={testID}>
      <AppText style={styles.sideLabel}>{label}</AppText>
      {/* The players sit centered in the room under the label, so a 2-for-1 is two even sides, not a hole under the lone player. */}
      <View style={styles.assets}>
      {assets.map((asset, index) =>
        asset.asset_type === 'pick' ? (
          <View key={`pick-${index}`} style={styles.asset}>
            <AppText style={styles.assetName}>{pickCompactLabel(asset.label, asset.season, asset.round)}</AppText>
            {asset.projected_range ? <AppText style={styles.assetSub}>{asset.projected_range}</AppText> : null}
          </View>
        ) : (
          <View key={asset.player_id ?? `p-${index}`} style={styles.asset} testID="trade-hero-player">
            {/* Photo, name and sub-line are one tap target that opens the player. */}
            <PlayerTap player={{ id: asset.player_id ?? null, name: asset.name || 'Player', position: asset.position, team: asset.team, age: asset.age, tier: asset.tier }} style={styles.assetTap}>
            <PlayerAvatarSlot
              player={{ id: asset.player_id ?? null, name: asset.name || 'Player', position: asset.position, team: asset.team, age: asset.age, tier: asset.tier }}
              tier={index === 0 ? 'sheet' : 'card'}
            />
            <PlayerName name={asset.name} short style={styles.assetName} />
            <AppText style={styles.assetSub}>{tradeAssetSub(asset)}</AppText>
            </PlayerTap>
          </View>
        ),
      )}
      </View>
    </View>
  );
}

/**
 * The Trade hub hero (twin of web-next components/TradeHeroCard.tsx): the top idea as two photo sides (you send, you
 * get), the value edge (green when it favours you, amber when it does not, never red), the rationale in full and two
 * actions. "Details" opens the full idea card in place.
 */
export default function TradeHeroCard({
  idea,
  leagueId,
  leagueName,
  navigation,
  highlighted = false,
}: {
  idea: TradeIdea;
  leagueId: string;
  leagueName: string;
  navigation: NativeStackNavigationProp<RootStackParamList>;
  /** Opened from a GM Plan idea about this hero: show its details open. */
  highlighted?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showExplanations } = useDensity();
  const { lens } = useValuationLens(leagueId);
  const [open, setOpen] = useState(highlighted);
  useEffect(() => {
    if (highlighted) setOpen(true);
  }, [highlighted]);
  const [shareOpen, setShareOpen] = useState(false);
  const tone = tradeEdgeTone(idea.trade_gain, idea.value_edge_band);
  const edgeColor = tone === 'positive' ? colors.successText : tone === 'caution' ? colors.warning : colors.textPrimary;
  const partner = tradePartnerTag(idea);
  const why = tradeFullRationale(idea);
  return (
    <View style={styles.wrap} testID="trade-hub-hero">
      <HeroCard
        enterScope="trade-hub"
        kicker={TRADE_HUB_COPY.heroKicker}
        title={idea.partner_team_name}
        teamLink={{ leagueId, leagueName, rosterId: idea.partner_roster_id }}
        tag={tradeBandTag(idea.value_edge_band) ?? undefined}
        testID="trade-hero-card"
      >
        <View style={styles.sides}>
          <HeroSide label={TRADE_HUB_COPY.youSend} assets={idea.package.send} testID="trade-hero-give" />
          <View style={styles.swap}><Icon name="swap" size="md" color={colors.textTertiary} /></View>
          <HeroSide label={TRADE_HUB_COPY.youGet} assets={idea.package.receive} testID="trade-hero-get" />
        </View>
        <View style={styles.edgeRow}>
          <View style={styles.edgeText}>
            <AppText style={styles.edgeLabel}>{TRADE_HUB_COPY.valueEdge}</AppText>
            <AppText style={[styles.edgeValue, { color: edgeColor }]} testID="trade-hero-edge">
              {tradeEdgeText(idea.trade_gain)}
            </AppText>
          </View>
          {partner ? <Tag label={partner.label} tone={partner.tone} /> : null}
        </View>
        {showExplanations && why ? (
          <AppText style={styles.why} testID="trade-hero-why">
            {why}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          <Button label="Share trade" trailingIcon="share" onPress={() => setShareOpen(true)} />
          <Button label={TRADE_HUB_COPY.details} variant="secondary" onPress={() => setOpen((value) => !value)} />
        </View>
      </HeroCard>
      <Collapse open={open}>
        <TradeIdeaCard idea={idea} leagueId={leagueId} leagueName={leagueName} navigation={navigation} />
      </Collapse>
      <TradeSharePreviewModal
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        leagueId={leagueId}
        leagueName={leagueName}
        partnerTeamName={idea.partner_team_name}
        partnerTeamAvatarUrl={idea.partner_team_avatar_url}
        sendTotal={idea.send_score}
        receiveTotal={idea.receive_score}
        verdict={ideaToShareVerdict(idea)}
        sendPlayers={shareAssetsToPlayers(idea.package.send)}
        receivePlayers={shareAssetsToPlayers(idea.package.receive)}
        valuationLens={lens}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.md, marginBottom: spacing.md },
    sides: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
    side: { flex: 1, minWidth: 0, alignItems: 'center', gap: spacing.sm },
    assets: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.sm },
    asset: { alignItems: 'center', gap: 4 },
    assetTap: { alignItems: 'center', gap: 4 },
    assetName: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    assetSub: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
    sideLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    swap: { alignSelf: 'center', fontSize: FS.title, color: colors.textTertiary },
    edgeRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md },
    edgeText: { flexShrink: 1 },
    edgeLabel: { fontSize: FS.bodySm, color: colors.textSecondary },
    edgeValue: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', fontVariant: ['tabular-nums'] },
    why: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
    actions: { gap: spacing.sm },
  });
}
