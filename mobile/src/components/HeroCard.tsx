import React, { useMemo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import GlassCard from './GlassCard';
import StatTiles, { StatTile } from './StatTiles';
import AppText from './AppText';
import Button from './Button';
import Tag from './Tag';
import { PlayerTap } from './PlayerOpenContext';
import TeamNameLink from './TeamNameLink';
import type { PlayerRef } from '../lib/playerAnatomy';
import { HeroEnter } from './Enter';
import { useThemeMode } from '../context/ThemeModeContext';
import { teamBlockColor, teamBlockInk } from '../lib/teamBlockColors';
import { PRIMITIVE_TEST_IDS, type TagTone } from '../lib/uiPrimitives';
import { fontWeights, layout, radii, spacing, type ThemeColors, FS } from '../theme';

export interface HeroStat {
  value: string;
  label: string;
  /** `money` draws the value green; everything else is white. */
  money?: boolean;
}

/**
 * The one focal card of a screen (batch-1 primitive; twin of web-next components/ui/HeroCard.tsx, same props and
 * test ids): a glass layer with an accent rim and a soft accent wash, a leading photo or crest, a sentence-case
 * kicker and title, an optional tag, a row of big-number stat tiles, free content (photo rows) and one primary
 * button. Use at most one per screen.
 */
export default function HeroCard({
  kicker,
  title,
  subtitle,
  leading,
  tag,
  stats,
  children,
  primaryLabel,
  onPrimary,
  testID = PRIMITIVE_TEST_IDS.heroCard,
  enterScope,
  team,
  blockColor,
  player,
  teamLink,
}: {
  kicker?: string;
  title: string;
  /** Quiet line under the title (position, team, age). */
  subtitle?: string;
  leading?: React.ReactNode;
  tag?: { label: string; tone?: TagTone };
  stats?: HeroStat[];
  children?: React.ReactNode;
  primaryLabel?: string;
  onPrimary?: () => void;
  testID?: string;
  /** Plays the screen entrance once per session for this screen (see Enter.tsx). Defaults to the testID. */
  enterScope?: string;
  /** The lead player's NFL team: the header then sits on that team's colour with computed readable text (lib/teamBlockColors). */
  team?: string | null;
  /** A fixed header colour (the labelled sample league's made-up team); wins over `team`. */
  blockColor?: string | null;
  /** The player this card is about: the photo, kicker, name and sub-line together open his quick view (the tag stays separate). */
  player?: PlayerRef;
  /** The fantasy team the title names (a trade partner): the title opens its team sheet. Plain when no roster id is known. */
  teamLink?: { leagueId: string; leagueName: string; rosterId?: string | null; avatarId?: string | null };
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Under 360pt the tag goes on its own line, so the name keeps its width (web max-[359px]).
  const narrow = useWindowDimensions().width < 360;
  const block = blockColor ?? teamBlockColor(team);
  const ink = block ? teamBlockInk(block) : null;
  const identity = (
    <>
      {leading}
      <View style={styles.headerText}>
        {kicker ? <AppText style={[styles.kicker, ink ? { color: ink } : null]}>{kicker}</AppText> : null}
        {teamLink?.rosterId ? (
          <TeamNameLink leagueId={teamLink.leagueId} leagueName={teamLink.leagueName} rosterId={teamLink.rosterId} name={title} avatarId={teamLink.avatarId} textStyle={[styles.title, ink ? { color: ink } : null]} />
        ) : (
          <AppText style={[styles.title, ink ? { color: ink } : null]}>{title}</AppText>
        )}
        {subtitle ? <AppText style={[styles.subtitle, ink ? { color: ink } : null]}>{subtitle}</AppText> : null}
      </View>
    </>
  );
  const tags = tag ? (
    <Tag label={tag.label} tone={tag.tone} />
  ) : null;
  return (
    <HeroEnter scope={enterScope ?? testID}>
      <GlassCard variant="primary" testID={testID}>
        <View style={styles.inner}>
          <View style={[styles.header, narrow ? styles.headerNarrow : null, block ? { backgroundColor: block, padding: layout.cardPadding, marginTop: -layout.cardPadding, marginHorizontal: -layout.cardPadding, borderTopLeftRadius: radii.lg - 1, borderTopRightRadius: radii.lg - 1 } : null]} testID={block ? 'hero-team-block' : undefined}>
            {player ? <PlayerTap player={player} style={styles.identity}>{identity}</PlayerTap> : narrow ? <View style={styles.identityNarrow}>{identity}</View> : identity}
            {tags}
          </View>
          {stats && stats.length > 0 ? (
            <StatTiles>
              {stats.map((stat) => (
                <StatTile key={stat.label} value={stat.value} label={stat.label} color={stat.money ? colors.success : undefined} />
              ))}
            </StatTiles>
          ) : null}
          {children}
          {primaryLabel && onPrimary ? (
            <View testID={PRIMITIVE_TEST_IDS.heroAction}>
              <Button label={primaryLabel} onPress={onPrimary} variant="primary" />
            </View>
          ) : null}
        </View>
      </GlassCard>
    </HeroEnter>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    inner: { gap: layout.innerGap },
    header: { flexDirection: 'row', alignItems: 'center', gap: layout.innerGap },
    headerNarrow: { flexWrap: 'wrap' },
    headerText: { flex: 1, minWidth: 0 },
    identityNarrow: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: layout.innerGap },
    identity: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: layout.innerGap },
    kicker: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textSecondary },
    title: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold, color: colors.textPrimary },
    subtitle: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
