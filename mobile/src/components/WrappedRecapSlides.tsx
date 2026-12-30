import React, { type ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

import AppText from './AppText';
import GlassCard from './GlassCard';
import Money from './Money';
import PlayerAvatar from './PlayerAvatar';
import { SheetScrollView } from './SwipeDismissSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import { teamBlockColor } from '../lib/teamBlockColors';
import { hasTeamColor, teamColor } from '../lib/teamColors';
import { wrappedShortName, type WrappedPlayer, type WrappedTone } from '../lib/wrapped';
import { radarPath, radarPoint, radarShape, recapTrio, RECAP_COPY, type RecapAsset, type RecapDraftBody, type RecapPersonaBody, type RecapTradesBody, type RecapWaiverBody } from '../lib/wrappedRecap';

type CountedComponent = ComponentType<{ value: string; style: object }>;
type RiseComponent = ComponentType<{ i?: number; children: React.ReactNode; style?: object }>;

const toneColor = (colors: ThemeColors, tone: WrappedTone): string => (tone === 'good' ? colors.success : tone === 'warm' ? colors.warning : colors.textPrimary);

/** A round headshot on the player's team colour (a neutral surface when the team is unknown, and the shared avatar fallback when there is no photo). */
function TeamPhoto({ player, size, colors }: { player: WrappedPlayer; size: number; colors: ThemeColors }) {
  return (
    <View style={{ borderRadius: radii.pill, overflow: 'hidden', backgroundColor: teamBlockColor(player.team) ?? colors.backgroundElevated }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <PlayerAvatar playerId={player.headshot_id} name={player.name} position={player.pos} team={player.team} size={size} />
    </View>
  );
}

/** The slide's content scrolls when it is taller than the page (the largest text size), and sits centered when it fits. SheetScrollView reports its offset to the story's pull-down gesture, so swipe-down closes only from the top. */
function RecapPage({ children, styles }: { children: React.ReactNode; styles: Styles }) {
  return (
    <SheetScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
      {children}
    </SheetScrollView>
  );
}

function Stats({ tiles, styles, Rise }: { tiles: { value: string; label: string }[]; styles: Styles; Rise: RiseComponent }) {
  if (!tiles.length) return null;
  return (
    <View style={styles.pair}>
      {tiles.map((t, i) => (
        <Rise key={t.label} i={i + 3} style={{ flex: 1 }}>
          <GlassCard open padding="md" style={{ gap: 2 }}>
            <AppText style={styles.statValue}><Money>{t.value}</Money></AppText>
            <AppText style={styles.statLabel}><Money>{t.label}</Money></AppText>
          </GlassCard>
        </Rise>
      ))}
    </View>
  );
}

function Bar({ player, fraction, colors, styles }: { player: WrappedPlayer; fraction: number; colors: ThemeColors; styles: Styles }) {
  return (
    <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ height: '100%', width: `${Math.round(fraction * 100)}%`, borderRadius: 3, backgroundColor: hasTeamColor(player.team) ? teamColor(player.team) : colors.accent }} />
    </View>
  );
}

function Side({ lead, assets, colors, styles }: { lead: string; assets: RecapAsset[]; colors: ThemeColors; styles: Styles }) {
  if (!assets.length) return null;
  const shown = assets.slice(0, 3);
  const more = assets.length - shown.length;
  return (
    <View style={{ gap: spacing.sm }}>
      <AppText style={styles.lead}>{lead}</AppText>
      {shown.map((a, i) => (
        <View key={`${a.name}-${i}`} style={styles.line} accessible accessibilityLabel={[a.name, a.meta].filter(Boolean).join(', ')}>
          {a.player ? <TeamPhoto player={a.player} size={36} colors={colors} /> : null}
          <View style={styles.lineMain}>
            <AppText style={styles.name}>{a.name}</AppText>
            {a.meta ? <AppText style={styles.meta}>{a.meta}</AppText> : null}
          </View>
        </View>
      ))}
      {more > 0 ? <AppText style={styles.meta}>{`+ ${more} ${RECAP_COPY.moreSuffix}`}</AppText> : null}
    </View>
  );
}

export function RecapTradesSlide({ body, colors, styles, Counted, Rise }: { body: RecapTradesBody; colors: ThemeColors; styles: Styles; Counted: CountedComponent; Rise: RiseComponent }) {
  return (
    <RecapPage styles={styles}>
      <View style={styles.slide} testID="wrapped-recap-trades">
        {body.hero ? (
          <View style={styles.hero}>
            {body.photo ? <TeamPhoto player={body.photo} size={104} colors={colors} /> : null}
            <Counted value={body.hero} style={[styles.big, { color: toneColor(colors, body.heroTone) }]} />
            {body.caption ? <AppText style={styles.cap}>{body.caption}</AppText> : null}
          </View>
        ) : null}
        {body.got.length || body.gave.length ? (
          <Rise i={1}>
            <GlassCard open padding="md" style={{ gap: spacing.md }}>
              <Side lead={RECAP_COPY.got} assets={body.got} colors={colors} styles={styles} />
              <Side lead={RECAP_COPY.gave} assets={body.gave} colors={colors} styles={styles} />
            </GlassCard>
          </Rise>
        ) : null}
        <Stats tiles={body.tiles} styles={styles} Rise={Rise} />
        {body.note ? <AppText style={styles.foot}>{body.note}</AppText> : null}
      </View>
    </RecapPage>
  );
}

export function RecapWaiverSlide({ body, colors, styles, Rise }: { body: RecapWaiverBody; colors: ThemeColors; styles: Styles; Rise: RiseComponent }) {
  const trio = recapTrio(body.photos);
  return (
    <RecapPage styles={styles}>
      <View style={styles.slide} testID="wrapped-recap-waiver">
        <View style={styles.trio}>
          {trio.map((t, i) => (
            <View key={`${t.player.id}-${i}`} style={[styles.trioFace, t.big && trio.length > 1 ? { zIndex: 1 } : null]}>
              <TeamPhoto player={t.player} size={t.big ? (trio.length === 1 ? 104 : 84) : 64} colors={colors} />
            </View>
          ))}
        </View>
        <Rise i={1}>
          <GlassCard open padding="md" style={{ gap: spacing.md }}>
            {body.rows.map((r, i) => (
              <View key={`${r.player.id}-${i}`} style={styles.line} accessible accessibilityLabel={`${wrappedShortName(r.player.name)}, ${r.meta}, ${r.value} points`}>
                <TeamPhoto player={r.player} size={36} colors={colors} />
                <View style={styles.lineMain}>
                  <AppText style={styles.name}>{wrappedShortName(r.player.name)}</AppText>
                  {r.meta ? <AppText style={styles.meta}><Money>{r.meta}</Money></AppText> : null}
                  {r.fraction !== null ? <Bar player={r.player} fraction={r.fraction} colors={colors} styles={styles} /> : null}
                </View>
                <AppText style={styles.value}>{r.value}</AppText>
              </View>
            ))}
          </GlassCard>
        </Rise>
        <Stats tiles={body.tiles} styles={styles} Rise={Rise} />
        {body.gotAway ? <AppText style={[styles.foot, { textAlign: 'left' }]}>{body.gotAway}</AppText> : null}
      </View>
    </RecapPage>
  );
}

export function RecapDraftSlide({ body, colors, styles, Rise }: { body: RecapDraftBody; colors: ThemeColors; styles: Styles; Rise: RiseComponent }) {
  return (
    <RecapPage styles={styles}>
      <View style={styles.slide} testID="wrapped-recap-draft">
        <View style={styles.hero}>
          <TeamPhoto player={body.photo} size={104} colors={colors} />
          {body.hero ? <AppText style={styles.big}><Money>{body.hero}</Money></AppText> : null}
          {body.caption ? (
            <AppText style={styles.cap}>
              {body.caption}
              {body.grade ? <AppText style={[styles.cap, { fontWeight: '700', color: toneColor(colors, body.gradeTone) }]}>{`, grade ${body.grade}`}</AppText> : null}
            </AppText>
          ) : null}
        </View>
        {body.rows.length ? (
          <Rise i={1}>
            <GlassCard open padding="md" style={{ gap: spacing.md }}>
              {body.rows.map((r, i) => (
                <View key={`${r.player.id}-${i}`} style={styles.line} accessible accessibilityLabel={`${wrappedShortName(r.player.name)}, ${r.meta}${r.grade ? `, grade ${r.grade}` : ''}`}>
                  <TeamPhoto player={r.player} size={36} colors={colors} />
                  <View style={styles.lineMain}>
                    <AppText style={styles.name}>{wrappedShortName(r.player.name)}</AppText>
                    {r.meta ? <AppText style={styles.meta}><Money>{r.meta}</Money></AppText> : null}
                    {r.fraction !== null ? <Bar player={r.player} fraction={r.fraction} colors={colors} styles={styles} /> : null}
                  </View>
                  {r.grade ? <AppText style={[styles.grade, { color: toneColor(colors, r.gradeTone) }]}>{r.grade}</AppText> : null}
                </View>
              ))}
            </GlassCard>
          </Rise>
        ) : null}
        {body.foot ? <AppText style={styles.foot}>{body.foot}</AppText> : null}
      </View>
    </RecapPage>
  );
}

const RADAR = { size: 280, cx: 140, cy: 140, r: 92 };
// Side room so the axis names at the left and right never run off the drawing.
const RADAR_PAD = 50;
const RADAR_WIDTH = RADAR.size + RADAR_PAD * 2;

export function RecapPersonaSlide({ body, colors, styles, Rise }: { body: RecapPersonaBody; colors: ThemeColors; styles: Styles; Rise: RiseComponent }) {
  const n = body.axes.length;
  const draw = n >= 3;
  const shape = draw ? radarShape(RADAR.cx, RADAR.cy, RADAR.r, body.axes.map((a) => a.value)) : [];
  const summary = body.axes.map((a) => `${a.label} ${Math.round(a.value * 100)}`).join(', ');
  return (
    <RecapPage styles={styles}>
      <View style={styles.slide} testID="wrapped-recap-persona">
        {draw ? (
          <View style={{ alignSelf: 'center', width: '100%', maxWidth: RADAR_WIDTH, aspectRatio: RADAR_WIDTH / RADAR.size }} accessible accessibilityRole="image" accessibilityLabel={`${RECAP_COPY.radarLabel}: ${summary}`}>
            <Svg width="100%" height="100%" viewBox={`${-RADAR_PAD} 0 ${RADAR_WIDTH} ${RADAR.size}`}>
              {[0.33, 0.66, 1].map((k) => (
                <Path key={k} d={radarPath(Array.from({ length: n }, (_, i) => radarPoint(RADAR.cx, RADAR.cy, RADAR.r * k, i, n)))} fill="none" stroke={colors.border} strokeWidth={1} />
              ))}
              <Path d={radarPath(shape)} fill={colors.accentMuted} stroke={colors.accent} strokeWidth={3} strokeLinejoin="round" />
              <G>
                {shape.map((p, i) => <Circle key={body.axes[i].key} cx={p.x} cy={p.y} r={4} fill={colors.accent} />)}
              </G>
              {body.axes.map((a, i) => {
                const p = radarPoint(RADAR.cx, RADAR.cy, RADAR.r + 20, i, n);
                const anchor = Math.abs(p.x - RADAR.cx) < 4 ? 'middle' : p.x > RADAR.cx ? 'start' : 'end';
                return (
                  <SvgText key={a.key} x={p.x + (anchor === 'start' ? -4 : anchor === 'end' ? 4 : 0)} y={p.y + 5} textAnchor={anchor} fill={colors.textPrimary} fontSize={FS.label} fontWeight="600">
                    {a.label}
                  </SvgText>
                );
              })}
            </Svg>
          </View>
        ) : null}
        {body.facts.length ? (
          <Rise i={1}>
            <GlassCard open padding="md" style={{ gap: spacing.md }}>
              {body.facts.map((f) => (
                <View key={f.title} accessible accessibilityLabel={[f.title, f.sub].filter(Boolean).join(', ')}>
                  <AppText style={styles.name}>{f.title}</AppText>
                  {f.sub ? <AppText style={styles.meta}>{f.sub}</AppText> : null}
                </View>
              ))}
            </GlassCard>
          </Rise>
        ) : null}
        {body.runnerUp ? <AppText style={styles.foot}>{body.runnerUp}</AppText> : null}
        {body.note ? <AppText style={styles.foot}>{body.note}</AppText> : null}
      </View>
    </RecapPage>
  );
}

export type Styles = ReturnType<typeof createRecapStyles>;

export function createRecapStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scroll: { flex: 1 },
    scrollContent: { flexGrow: 1, justifyContent: 'center' },
    slide: { gap: spacing.md },
    hero: { alignItems: 'center', gap: spacing.xs },
    big: { fontSize: FS.hero, lineHeight: 52, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    cap: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
    foot: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
    trio: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end' },
    trioFace: { marginHorizontal: -10 },
    line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    lineMain: { flex: 1, minWidth: 0 },
    lead: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary },
    name: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: FS.caption, color: colors.textSecondary },
    value: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'], minWidth: 64, textAlign: 'right' },
    grade: { fontSize: FS.title, fontWeight: '800', minWidth: spacing.xl, textAlign: 'right' },
    bar: { height: 6, borderRadius: 3, backgroundColor: colors.border, marginTop: spacing.xs, overflow: 'hidden' },
    pair: { flexDirection: 'row', gap: spacing.sm },
    statValue: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    statLabel: { fontSize: FS.caption, color: colors.textSecondary },
  });
}
