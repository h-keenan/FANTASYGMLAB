import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { IconTile } from './ExpandHeader';
import GlassCard from './GlassCard';
import HeroCard from './HeroCard';
import InjuryChip from './InjuryChip';
import TeamAvatar from './TeamAvatar';
import PhotoRow from './PhotoRow';
import PressableScale from './PressableScale';
import { Collapse } from './Presence';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import { biggestNeedView, myTeamHeroView, playersCountLabel, rosterRowView, seeAllLabel, topCountLabel, type RosterPlayerLike, type TeamRankingLike } from '../lib/myTeamView';
import { subWithoutChipStatus } from '../lib/rosterSub';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { metaPartsFromLine } from '../lib/playerMetaFit';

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
  primary,
}: {
  leagueId: string;
  leagueName: string;
  ranking: TeamRankingLike | null;
  leagueSize: number;
  roster: readonly { age?: number | null }[];
  need: { value: string; note: string; framing?: "current" | "offseason" } | null | undefined;
  needPosition: string | null;
  /** The one hero button: "Find RB help" (waivers) with a named need, else trade ideas. */
  primary: { label: string; onPress: () => void } | null;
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
      // team-tap-exempt: the user's own team hero card, there is no other team sheet to open
      leading={<TeamAvatar avatarId={ranking?.avatar_url} name={ranking?.team_name || leagueName} seat={ranking?.roster_id} size={48} />}
      tag={view.tag ?? undefined}
      stats={view.tiles.map((t) => ({ value: t.value, label: t.label }))}
      primaryLabel={primary?.label}
      onPrimary={primary?.onPress}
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
    </HeroCard>
  );
}

/**
 * A glass list of PhotoRows under a SectionTitle. `collapsible` shows the top `shownCount` rows and a "See all N ..." row
 * expands the rest in place (shared Collapse, which respects Reduce Motion). Twin of web RosterSection.
 */
export function RosterSection({
  title,
  players,
  keeperIds,
  collapsible = false,
  shownCount = 3,
  noun = 'starters',
  showValue = false,
  onOpen,
  notes,
  after,
  testID,
}: {
  title: string;
  players: readonly RosterPlayerLike[];
  keeperIds?: ReadonlySet<string>;
  collapsible?: boolean;
  /** How many rows show while collapsed. */
  shownCount?: number;
  noun?: 'starters' | 'bench players';
  /** Rows without an overall rating (IDP) show the model value instead. */
  showValue?: boolean;
  onOpen: (player: RosterPlayerLike) => void;
  notes?: React.ReactNode;
  /** Sits under the list: the section's one action (Fix lineup). */
  after?: React.ReactNode;
  testID: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const label = collapsible ? topCountLabel(players.length, shownCount) : playersCountLabel(players.length);
  const canExpand = collapsible && players.length > shownCount;
  const head = canExpand ? players.slice(0, shownCount) : players;
  const rest = canExpand ? players.slice(shownCount) : [];
  const renderRow = (player: RosterPlayerLike, last: boolean) => {
    const base = rosterRowView(player, { keeper: keeperIds?.has(player.player_id), valueFallback: showValue });
    const row = { ...base, sub: subWithoutChipStatus(base.sub, Boolean(base.trailingInjury), Boolean((player.injury_label ?? '').trim())) };
    const isDefense = (player.position ?? '').toUpperCase() === 'DEF';
    return (
      <PhotoRow
        key={player.player_id}
        title={row.title}
        metaParts={metaPartsFromLine(player.position, row.sub)}
        photo={{ playerId: isDefense ? null : player.player_id, name: player.name || 'Player', position: player.position, team: player.team, tier: player.tier }}
        trailingValue={row.trailingValue}
        trailingLabel={row.trailingLabel}
        trailingNote={row.trailingNote}
        trailingTag={row.trailingTag ?? undefined}
        trailingChip={row.trailingInjury ? <InjuryChip chip={row.trailingInjury} testID="roster-injury-chip" /> : undefined}
        onPress={isDefense ? undefined : () => onOpen(player)}
        last={last}
      />
    );
  };
  return (
    <View style={styles.section} testID={testID}>
      <SectionTitle icon="roster" topic="team" right={label ? <AppText style={styles.count}>{open && canExpand ? `all ${players.length}` : label}</AppText> : null}>{title}</SectionTitle>
      {notes}
      <GlassCard padding="sm">
        {head.map((player, i) => renderRow(player, !canExpand && i === head.length - 1))}
        {canExpand ? (
          <>
            <Collapse open={open}>{rest.map((player) => renderRow(player, false))}</Collapse>
            <PressableScale
              onPress={() => setOpen(!open)}
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              accessibilityLabel={seeAllLabel(noun, players.length, shownCount, open) ?? undefined}
              style={styles.expandRow}
              testID={`${testID}-expand`}
            >
              <AppText style={styles.expandLabel}>{seeAllLabel(noun, players.length, shownCount, open)}</AppText>
              <AppText style={styles.expandCount}>{open ? '\u203A' : `${label}  \u203A`}</AppText>
            </PressableScale>
          </>
        ) : null}
      </GlassCard>
      {after}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    need: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.md, borderRadius: radii.md, backgroundColor: `${colors.warning}1F` },
    needText: { flex: 1, minWidth: 0 },
    needTitle: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    needNote: { fontSize: FS.bodySm, color: colors.textSecondary },
    section: { gap: spacing.sm },
    count: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    expandRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    expandLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
    expandCount: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
