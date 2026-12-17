import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { IconTile } from './ExpandHeader';
import GlassCard from './GlassCard';
import HeroCard from './HeroCard';
import LeagueCrest from './LeagueCrest';
import PhotoRow from './PhotoRow';
import PressableScale from './PressableScale';
import Tag from './Tag';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import { biggestNeedView, myTeamHeroView, playersCountLabel, rosterRowView, startersCountLabel, tradeIdeasLabel, STARTERS_SHOWN, type RosterPlayerLike, type StrengthChip, type TeamRankingLike } from '../lib/myTeamView';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * My Team's hero and roster sections: one HeroCard (crest, outlook tag, Record / Rank / Avg age tiles, the biggest need with
 * position-strength chips, one trade button) and Starters / Bench as PhotoRows. Twin of web-next components/MyTeamRoster.tsx;
 * all copy and numbers come from lib/myTeamView.ts.
 */
export function TeamHero({
  leagueId,
  leagueName,
  ranking,
  leagueSize,
  roster,
  need,
  needPosition,
  chips,
  onTrade,
}: {
  leagueId: string;
  leagueName: string;
  ranking: TeamRankingLike | null;
  leagueSize: number;
  roster: readonly { age?: number | null }[];
  need: { value: string; note: string } | null | undefined;
  needPosition: string | null;
  chips: StrengthChip[];
  onTrade: (() => void) | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const view = myTeamHeroView({ ranking, leagueSize, roster });
  const needView = biggestNeedView(need, needPosition);
  return (
    <HeroCard
      testID="team-hero"
      kicker={view.kicker ?? undefined}
      title={view.title}
      leading={<LeagueCrest leagueId={leagueId} name={ranking?.team_name || leagueName} avatarUrl={ranking?.avatar_url} size={48} />}
      tag={view.tag ?? undefined}
      stats={view.tiles.map((t) => ({ value: t.value, label: t.label }))}
      primaryLabel={onTrade ? tradeIdeasLabel(needView ? needPosition : null) : undefined}
      onPrimary={onTrade ?? undefined}
    >
      {needView ? (
        <View style={styles.need} testID="hero-need">
          <IconTile icon="build" tone="warning" />
          <View style={styles.needText}>
            <AppText style={styles.needTitle}>{needView.title}</AppText>
            {needView.note ? <AppText style={styles.needNote}>{needView.note}</AppText> : null}
          </View>
        </View>
      ) : null}
      {chips.length > 0 ? (
        <View style={styles.chips} testID="hero-chips">
          {chips.map((chip) => (
            <Tag key={chip.key} label={chip.label} tone={chip.tone} />
          ))}
        </View>
      ) : null}
    </HeroCard>
  );
}

/** A glass list of PhotoRows under a SectionTitle; `collapsible` shows the first few and expands on tap of the count. */
export function RosterSection({
  title,
  players,
  keeperIds,
  collapsible = false,
  showValue = false,
  onOpen,
  notes,
  testID,
}: {
  title: string;
  players: readonly RosterPlayerLike[];
  keeperIds?: ReadonlySet<string>;
  collapsible?: boolean;
  /** Rows without an overall rating (IDP) show the model value instead. */
  showValue?: boolean;
  onOpen: (player: RosterPlayerLike) => void;
  notes?: React.ReactNode;
  testID: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const label = collapsible ? startersCountLabel(players.length, open) : playersCountLabel(players.length);
  const shown = collapsible && !open ? players.slice(0, STARTERS_SHOWN) : players;
  return (
    <View style={styles.section} testID={testID}>
      <SectionTitle
        right={
          label && collapsible ? (
            <PressableScale onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.countButton}>
              <AppText style={styles.count}>{label}</AppText>
            </PressableScale>
          ) : label ? (
            <AppText style={styles.count}>{label}</AppText>
          ) : null
        }
      >
        {title}
      </SectionTitle>
      {notes}
      <GlassCard padding="sm">
        {shown.map((player, i) => {
          const row = rosterRowView(player, { keeper: keeperIds?.has(player.player_id), valueFallback: showValue });
          const isDefense = (player.position ?? '').toUpperCase() === 'DEF';
          return (
            <PhotoRow
              key={player.player_id}
              title={row.title}
              sub={row.sub}
              photo={{ playerId: isDefense ? null : player.player_id, name: player.name || 'Player', position: player.position, team: player.team, tier: player.tier }}
              trailingValue={row.trailingValue}
              trailingLabel={row.trailingLabel}
              trailingTag={row.trailingTag ?? undefined}
              onPress={isDefense ? undefined : () => onOpen(player)}
              last={i === shown.length - 1}
            />
          );
        })}
      </GlassCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    need: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.md, borderRadius: radii.md, backgroundColor: `${colors.warning}1F` },
    needText: { flex: 1, minWidth: 0 },
    needTitle: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    needNote: { fontSize: FS.bodySm, color: colors.textSecondary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    section: { gap: spacing.sm },
    count: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
    countButton: { minHeight: 44, justifyContent: 'center' },
  });
}
