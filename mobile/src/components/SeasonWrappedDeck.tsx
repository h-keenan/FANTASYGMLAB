import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Share, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { useReducedMotion } from 'react-native-reanimated';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import Icon from './Icon';
import PlayerAvatar from './PlayerAvatar';
import StoryCarousel, { type StoryPage } from './StoryCarousel';
import { CARD_WIDTH } from './ShareCardChrome';
import { createRecapStyles, RecapDraftSlide, RecapPersonaSlide, RecapTradesSlide, RecapWaiverSlide } from './WrappedRecapSlides';
import WrappedShareCard, { WRAPPED_POSTER_HEIGHT, WRAPPED_SHARE_HEIGHT, WrappedPosterShareCard } from './WrappedShareCard';
import { useThemeMode } from '../context/ThemeModeContext';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { EASE, MOTION_MS } from '../lib/motion';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import { wrappedShareModel, wrappedMoreLabel, wrappedShareText, wrappedShortName, type WrappedDeck, type WrappedPlayer, type WrappedTone } from '../lib/wrapped';
import {
  chartX,
  chartYRank,
  chartYValue,
  gaugeFraction,
  polylineLength,
  smoothPath,
  wrappedCountText,
  wrappedPosterText,
  WRAPPED_COPY,
  type ChartBox,
  type WrappedPoster,
  type WrappedSlide,
  type WrappedSlideBody,
  type WrappedTile,
} from '../lib/wrappedDeck';
import { RECAP_TINT_COLORS } from '../lib/wrappedRecap';

type Body<K extends WrappedSlideBody['kind']> = Extract<WrappedSlideBody, { kind: K }>;

const toneColor = (colors: ThemeColors, tone: WrappedTone): string => (tone === 'good' ? colors.success : tone === 'warm' ? colors.warning : colors.textPrimary);

/** 0..1 over `ms` (320ms at most, the repo's motion ceiling) after `delay`, eased out. Reduced motion: 1 at once. */
function useReveal(ms: number = MOTION_MS.emphasized, delay = 0): number {
  const reduce = useReducedMotion();
  const [p, setP] = useState(reduce ? 1 : 0);
  useEffect(() => {
    if (reduce) {
      setP(1);
      return;
    }
    let raf = 0;
    let start = 0;
    const timer = setTimeout(() => {
      const step = (now: number) => {
        if (!start) start = now;
        const t = Math.min(1, (now - start) / ms);
        setP(1 - Math.pow(1 - t, 3));
        if (t < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [reduce, ms, delay]);
  return p;
}

/** Fade and 6px rise, staggered 60ms per item (opacity/transform only). */
function Rise({ i = 0, children, style }: { i?: number; children: ReactNode; style?: object }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) return;
    Animated.timing(v, { toValue: 1, duration: MOTION_MS.slow, delay: i * 60, easing: Easing.bezier(...EASE.out), useNativeDriver: true }).start();
  }, [i, reduce, v]);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [spacing.sm, 0] }) }] }]}>{children}</Animated.View>;
}

function Counted({ value, style }: { value: string; style: object }) {
  const p = useReveal();
  return (
    <AppText style={[style, { fontVariant: ['tabular-nums'] }]} accessibilityLabel={value}>
      {wrappedCountText(value, p)}
    </AppText>
  );
}

function Face({ player, size }: { player: WrappedPlayer; size: number }) {
  return <PlayerAvatar playerId={player.headshot_id} name={player.name} position={player.pos} team={player.team} size={size} />;
}

function Tiles({ tiles, colors, styles }: { tiles: WrappedTile[]; colors: ThemeColors; styles: Styles }) {
  return (
    <View style={styles.tiles}>
      {tiles.map((t, i) => (
        <Rise key={t.label} i={i + 1} style={{ flex: 1 }}>
          <GlassCard open padding="none" style={styles.tile}>
            <AppText style={[styles.tileValue, { color: toneColor(colors, t.tone) }]}>{t.value}</AppText>
            <AppText style={styles.tileLabel}>{t.label}</AppText>
          </GlassCard>
        </Rise>
      ))}
    </View>
  );
}

function Monogram({ text, size, colors }: { text: string; size: number; colors: ThemeColors }) {
  return (
    <View style={{ width: size, height: size, borderRadius: radii.pill, backgroundColor: colors.accentMuted, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <AppText style={{ color: colors.accent, fontSize: size > 60 ? FS.title : FS.label, fontWeight: '700' }}>{text}</AppText>
    </View>
  );
}

function IntroSlide({ body, colors, styles }: { body: Body<'intro'>; colors: ThemeColors; styles: Styles }) {
  const size = 240;
  const r = 100;
  const circ = 2 * Math.PI * r;
  const p = useReveal();
  const visible = circ * body.fraction * p;
  return (
    <View style={styles.slide} testID="wrapped-intro">
      <View style={{ width: size, height: size, alignSelf: 'center' }}>
        <Svg width={size} height={size} viewBox="0 0 240 240">
          <Circle cx="120" cy="120" r={r} stroke={colors.backgroundElevated} strokeWidth={14} fill="none" />
          <Circle cx="120" cy="120" r={r} stroke={colors.accent} strokeWidth={14} fill="none" strokeLinecap="round" strokeDasharray={[visible, circ]} transform="rotate(-90 120 120)" />
        </Svg>
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: spacing.sm }]}>
          <Monogram text={body.initials} size={44} colors={colors} />
          <Counted value={body.record} style={styles.ringRecord} />
          {body.outcome ? (
            <View style={styles.chip}>
              <AppText style={styles.chipText}>{body.outcome}</AppText>
            </View>
          ) : null}
        </View>
      </View>
      <Tiles tiles={body.tiles} colors={colors} styles={styles} />
      <AppText style={styles.foot}>{body.foot}</AppText>
    </View>
  );
}

function MvpSlide({ body, colors, styles }: { body: Body<'mvp'>; colors: ThemeColors; styles: Styles }) {
  return (
    <View style={styles.slide} testID="wrapped-mvp">
      <View style={[styles.photoRing, { borderColor: colors.success }]}>
        <Face player={body.player} size={132} />
      </View>
      <View style={styles.lineRow}>
        <View style={[styles.chip, { borderColor: colors.success }]}>
          <AppText style={[styles.chipText, { color: colors.success }]}>{body.chip}</AppText>
        </View>
        <AppText style={styles.name}>{wrappedShortName(body.player.name)}</AppText>
        <AppText style={styles.muted}>{[body.player.pos, body.player.team].filter(Boolean).join(' · ')}</AppText>
      </View>
      <View style={styles.lineRow}>
        <Counted value={body.pts} style={[styles.big, { color: colors.success }]} />
        <AppText style={styles.muted}>pts</AppText>
      </View>
      {body.vsProjection ? <AppText style={styles.foot}>{body.vsProjection}</AppText> : null}
      <Tiles tiles={body.tiles} colors={colors} styles={styles} />
    </View>
  );
}

const WEEKS_BOX: ChartBox = { width: 360, height: 180, left: 12, right: 18, top: 22, bottom: 14 };

function WeeksSlide({ body, colors, styles }: { body: Body<'weeks'>; colors: ThemeColors; styles: Styles }) {
  const p = useReveal();
  const fade = useReveal(MOTION_MS.base, 240);
  const series = body.series;
  const values = series.map((s) => s.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pts = series.map((s, i) => ({ x: chartX(WEEKS_BOX, i, series.length), y: chartYValue(WEEKS_BOX, s.value, min, max) }));
  const peak = series.findIndex((s) => s.week === body.peak.week);
  const valley = series.findIndex((s) => s.week === body.valley.week);
  const line = smoothPath(pts);
  const len = polylineLength(pts) * 1.2;
  const base = WEEKS_BOX.height - WEEKS_BOX.bottom;
  return (
    <View style={styles.slide} testID="wrapped-weeks">
      {series.length ? (
        <Svg width="100%" viewBox={`0 0 ${WEEKS_BOX.width} ${WEEKS_BOX.height}`} style={{ aspectRatio: WEEKS_BOX.width / WEEKS_BOX.height }} accessibilityLabel={WRAPPED_COPY.chartCaption}>
          <Path d={`${line} L${pts[pts.length - 1].x.toFixed(1)} ${base} L${pts[0].x.toFixed(1)} ${base} Z`} fill={colors.accentMuted} opacity={fade} />
          {peak >= 0 ? <Line x1={pts[peak].x} x2={pts[peak].x} y1={pts[peak].y} y2={base} stroke={colors.border} strokeDasharray="3 4" /> : null}
          <Path d={line} fill="none" stroke={colors.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={[len * p, len]} />
          {peak >= 0 && p > 0.7 ? <Circle cx={pts[peak].x} cy={pts[peak].y} r={7} fill={colors.success} stroke={colors.background} strokeWidth={3} /> : null}
          {valley >= 0 && p > 0.9 ? <Circle cx={pts[valley].x} cy={pts[valley].y} r={7} fill={colors.background} stroke={colors.textSecondary} strokeWidth={3} /> : null}
        </Svg>
      ) : null}
      <View style={styles.split}>
        <Rise i={1} style={{ flex: 1 }}>
          <GlassCard open padding="none" style={styles.splitCell}>
            <AppText style={[styles.eyebrow, { color: colors.success }]}>{WRAPPED_COPY.best}</AppText>
            <Counted value={body.best.value} style={[styles.splitValue, { color: colors.success }]} />
            <AppText style={styles.splitNote}>{body.best.note}</AppText>
          </GlassCard>
        </Rise>
        <Rise i={2} style={{ flex: 1 }}>
          <GlassCard open padding="none" style={styles.splitCell}>
            <AppText style={styles.eyebrow}>{WRAPPED_COPY.worst}</AppText>
            <Counted value={body.worst.value} style={styles.splitValue} />
            <AppText style={styles.splitNote}>{body.worst.note}</AppText>
          </GlassCard>
        </Rise>
      </View>
    </View>
  );
}

function RivalSlide({ body, colors, styles }: { body: Body<'rival'>; colors: ThemeColors; styles: Styles }) {
  const slide = useReveal();
  const dx = spacing.xl * (1 - slide);
  return (
    <View style={styles.slide} testID="wrapped-rival">
      <View style={styles.vs}>
        <View style={[styles.vsHalf, { backgroundColor: colors.accentMuted, alignItems: 'flex-start', justifyContent: 'flex-start', opacity: slide, transform: [{ translateX: -dx }] }]}>
          <Monogram text={body.mine.initials} size={88} colors={colors} />
          <AppText style={styles.vsName}>{body.mine.name}</AppText>
          <Counted value={body.mine.pts} style={[styles.vsScore, body.mine.leads ? { color: colors.accent } : null]} />
        </View>
        <View style={[styles.vsHalf, { backgroundColor: colors.backgroundElevated, alignItems: 'flex-end', justifyContent: 'flex-end', opacity: slide, transform: [{ translateX: dx }] }]}>
          <Monogram text={body.theirs.initials} size={88} colors={colors} />
          <AppText style={[styles.vsName, { textAlign: 'right' }]}>{body.theirs.name}</AppText>
          <Counted value={body.theirs.pts} style={[styles.vsScore, body.theirs.leads ? { color: colors.accent } : null]} />
        </View>
        <View style={styles.vsBadge} pointerEvents="none">
          <AppText style={styles.vsBadgeText}>VS</AppText>
        </View>
      </View>
      <Tiles tiles={body.tiles} colors={colors} styles={styles} />
    </View>
  );
}

function MovesSlide({ body, colors, styles }: { body: Body<'moves'>; colors: ThemeColors; styles: Styles }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <View style={styles.slide} testID="wrapped-moves">
      {body.trade ? (
        <Rise i={0}>
          <GlassCard open padding="md" variant="primary" style={{ gap: spacing.sm }}>
            <View style={styles.rowBetween}>
              <AppText style={[styles.eyebrow, { color: colors.success }]}>{`${WRAPPED_COPY.movesTrade} · Wk ${body.trade.week}`}</AppText>
              <View style={[styles.chip, { borderColor: colors.success }]}>
                <AppText style={[styles.chipText, { color: colors.success }]}>{body.trade.grade}</AppText>
              </View>
            </View>
            <View style={styles.swap}>
              <View style={styles.swapSide}>
                {body.trade.got.slice(0, 2).map((pl) => (
                  <View key={pl.id} style={styles.swapPlayer}>
                    <View style={[styles.ringed, { borderColor: colors.success }]}><Face player={pl} size={64} /></View>
                    <AppText style={styles.nameSmall}>{wrappedShortName(pl.name)}</AppText>
                  </View>
                ))}
                {wrappedMoreLabel(body.trade.got.length, 2) ? <AppText style={styles.nameSmall} testID="wrapped-trade-more-got">{wrappedMoreLabel(body.trade.got.length, 2)}</AppText> : null}
                <View style={[styles.chip, { borderColor: colors.success }]}><AppText style={[styles.chipText, { color: colors.success }]}>{WRAPPED_COPY.got}</AppText></View>
              </View>
              <View style={styles.swapMid}><Icon name="swap" size="md" color={colors.accent} /></View>
              <View style={styles.swapSide}>
                {body.trade.sent.slice(0, 2).map((pl) => (
                  <View key={pl.id} style={styles.swapPlayer}>
                    <View style={[styles.ringed, { borderColor: colors.borderStrong }]}><Face player={pl} size={64} /></View>
                    <AppText style={styles.nameSmall}>{wrappedShortName(pl.name)}</AppText>
                  </View>
                ))}
                {wrappedMoreLabel(body.trade.sent.length, 2) ? <AppText style={styles.nameSmall} testID="wrapped-trade-more-sent">{wrappedMoreLabel(body.trade.sent.length, 2)}</AppText> : null}
                <View style={styles.chip}><AppText style={styles.chipText}>{WRAPPED_COPY.gave}</AppText></View>
              </View>
            </View>
            {body.tradeNet ? (
              <View style={{ alignItems: 'center' }}>
                <Counted value={body.tradeNet} style={[styles.big, { color: colors.success }]} />
                <AppText style={styles.muted}>{WRAPPED_COPY.pointsNet}</AppText>
              </View>
            ) : null}
          </GlassCard>
        </Rise>
      ) : body.tradeLocked ? (
        <Rise i={0}>
          <GlassCard open padding="md" style={{ gap: spacing.sm }}>
            <AppText style={styles.name}>{WRAPPED_COPY.tradeLocked}</AppText>
            <Button label={WRAPPED_COPY.unlock} variant="primary" onPress={() => closeOverlaysThen(() => navigation.navigate('Paywall'))} />
          </GlassCard>
        </Rise>
      ) : null}
      {body.pickup ? (
        <Rise i={1}>
          <GlassCard open padding="md">
            <View style={styles.pickup}>
              <View style={[styles.ringed, { borderColor: colors.success }]}><Face player={body.pickup.player} size={56} /></View>
              <View style={{ flex: 1 }}>
                <AppText style={styles.eyebrow}>{`${WRAPPED_COPY.movesPickup}${body.pickup.week !== null ? ` · Wk ${body.pickup.week}` : ''}`}</AppText>
                <AppText style={styles.name}>{wrappedShortName(body.pickup.player.name)}</AppText>
                {body.pickup.dropped ? <AppText style={styles.muted}>{`Dropped ${wrappedShortName(body.pickup.dropped.name)}`}</AppText> : null}
              </View>
              <Counted value={body.pickup.net} style={[styles.big, { color: colors.success }]} />
            </View>
          </GlassCard>
        </Rise>
      ) : null}
    </View>
  );
}

function BenchSlide({ body, colors, styles }: { body: Body<'bench'>; colors: ThemeColors; styles: Styles }) {
  const pct = Math.round(body.fraction * 100);
  return (
    <View style={styles.slide} testID="wrapped-bench">
      <Rise i={0}>
        <GlassCard open padding="lg" variant="primary" style={{ gap: spacing.md }}>
          <View style={styles.lineRow}>
            <Counted value={body.left} style={[styles.big, { color: colors.success }]} />
            <AppText style={styles.lineText}>pts</AppText>
          </View>
          <View style={styles.meter} accessibilityRole="progressbar" accessibilityLabel={`${pct}% of your best lineup`}>
            <View style={[styles.meterFill, { width: `${pct}%`, backgroundColor: colors.success }]} />
          </View>
        </GlassCard>
      </Rise>
      <Tiles tiles={body.tiles} colors={colors} styles={styles} />
      {body.miss ? (
        <Rise i={4}>
          <GlassCard open padding="md">
            <View style={styles.pickup}>
              <View style={[styles.ringed, { borderColor: colors.borderStrong }]}><Face player={body.miss.player} size={56} /></View>
              <View style={{ flex: 1 }}>
                <AppText style={styles.name}>{wrappedShortName(body.miss.player.name)}</AppText>
                <AppText style={styles.muted}>{[body.miss.player.pos, body.miss.player.team].filter(Boolean).join(' · ')}</AppText>
                <AppText style={styles.lineText}>{body.miss.line}</AppText>
              </View>
            </View>
          </GlassCard>
        </Rise>
      ) : null}
    </View>
  );
}

function PlayoffsSlide({ body, colors, styles }: { body: Body<'playoffs'>; colors: ThemeColors; styles: Styles }) {
  return (
    <View style={styles.slide} testID="wrapped-playoffs">
      <Rise i={0}>
        <GlassCard open padding="md" variant="primary" style={{ gap: spacing.md }}>
          <View style={styles.path}>
            {body.steps.map((st, i) => (
              <View key={`${st.label}-${i}`} style={styles.step}>
                <View style={[styles.stepMark, { borderColor: st.tone === 'good' ? colors.success : colors.borderStrong }]}>
                  <AppText style={[styles.chipText, { color: toneColor(colors, st.tone) }]}>{st.mark}</AppText>
                </View>
                <AppText style={styles.tileLabel}>{st.label}</AppText>
              </View>
            ))}
          </View>
          <View style={styles.chip}><AppText style={styles.chipText}>{body.outcome}</AppText></View>
        </GlassCard>
      </Rise>
      {body.rounds.map((r, i) => (
        <Rise key={r.title} i={i + 1}>
          <GlassCard open padding="md" style={{ gap: spacing.xs }}>
            <AppText style={styles.eyebrow}>{r.title}</AppText>
            {r.result === 'bye' ? (
              <AppText style={styles.name}>{WRAPPED_COPY.playoffsBye}</AppText>
            ) : (
              <>
                <View style={styles.rowBetween}>
                  <AppText style={[styles.nameSmall, { flex: 1 }]}>{r.opponent ? `vs ${r.opponent}` : ''}</AppText>
                  <View style={styles.lineRow}>
                    <AppText style={[styles.tileValue, { color: r.result === 'win' ? colors.success : colors.textPrimary }]}>{r.mine}</AppText>
                    <AppText style={styles.lineText}>{r.theirs}</AppText>
                  </View>
                </View>
                {r.lead ? (
                  <View style={styles.pickup}>
                    <Face player={r.lead.player} size={36} />
                    <AppText style={[styles.lineText, { flex: 1 }]}>{`${wrappedShortName(r.lead.player.name)} ${r.lead.line}`}</AppText>
                  </View>
                ) : null}
                {r.note ? <AppText style={styles.muted}>{r.note}</AppText> : null}
              </>
            )}
          </GlassCard>
        </Rise>
      ))}
    </View>
  );
}

function BestMoveSlide({ body, colors, styles }: { body: Body<'bestmove'>; colors: ThemeColors; styles: Styles }) {
  const m = body.move;
  const where = (p: WrappedPlayer) => [p.pos, p.team].filter(Boolean).join(' · ');
  return (
    <View style={styles.slide} testID="wrapped-bestmove">
      <Rise i={0}>
        <GlassCard open padding="md" variant="primary" style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <AppText style={[styles.eyebrow, { color: colors.success }]}>{m.label}</AppText>
            {m.grade ? (
              <View style={[styles.chip, { borderColor: colors.success }]}><AppText style={[styles.chipText, { color: colors.success }]}>{m.grade}</AppText></View>
            ) : null}
          </View>
          <View style={{ alignItems: 'center' }}>
            <Counted value={m.net} style={[styles.big, { color: colors.success }]} />
            <AppText style={styles.muted}>{m.unit}</AppText>
          </View>
          {m.player ? (
            <View style={styles.pickup}>
              <View style={[styles.ringed, { borderColor: colors.success }]}><Face player={m.player} size={56} /></View>
              <View style={{ flex: 1 }}>
                <AppText style={styles.name}>{wrappedShortName(m.player.name)}</AppText>
                <AppText style={styles.muted}>{where(m.player)}</AppText>
                {m.dropped ? <AppText style={styles.muted}>{`Dropped ${wrappedShortName(m.dropped.name)}`}</AppText> : null}
              </View>
            </View>
          ) : null}
          {m.got.map((pl) => (
            <View key={`g${pl.id}`} style={styles.pickup}>
              <Face player={pl} size={40} />
              <AppText style={[styles.lineText, { flex: 1 }]}>{`${wrappedShortName(pl.name)}  ${WRAPPED_COPY.got} · ${where(pl)}`}</AppText>
            </View>
          ))}
          {m.sent.map((pl) => (
            <View key={`s${pl.id}`} style={styles.pickup}>
              <Face player={pl} size={40} />
              <AppText style={[styles.lineText, { flex: 1 }]}>{`${wrappedShortName(pl.name)}  ${WRAPPED_COPY.gave} · ${where(pl)}`}</AppText>
            </View>
          ))}
        </GlassCard>
      </Rise>
      {body.runnerUp ? (
        <Rise i={1}>
          <GlassCard open padding="md">
            <View style={styles.pickup}>
              {body.runnerUp.player ? <Face player={body.runnerUp.player} size={40} /> : null}
              <View style={{ flex: 1 }}>
                <AppText style={styles.eyebrow}>{`${WRAPPED_COPY.moveRunnerUp} · ${body.runnerUp.label}`}</AppText>
                {body.runnerUp.player ? <AppText style={styles.nameSmall}>{wrappedShortName(body.runnerUp.player.name)}</AppText> : null}
              </View>
              <AppText style={[styles.nameSmall, { color: colors.success }]}>{body.runnerUp.net}</AppText>
            </View>
          </GlassCard>
        </Rise>
      ) : null}
      <AppText style={styles.foot}>{body.foot}</AppText>
    </View>
  );
}

const GAUGE = { cx: 150, cy: 150, outer: 128, inner: 92 };
const arc = (radius: number) => `M${GAUGE.cx - radius} ${GAUGE.cy} A${radius} ${radius} 0 0 1 ${GAUGE.cx + radius} ${GAUGE.cy}`;

function LuckSlide({ body, colors, styles }: { body: Body<'luck'>; colors: ThemeColors; styles: Styles }) {
  const p = useReveal();
  const p2 = useReveal(MOTION_MS.emphasized, 120);
  const half = (r: number) => Math.PI * r;
  const outer = gaugeFraction(body.expected, body.max);
  const inner = gaugeFraction(body.actual, body.max);
  return (
    <View style={styles.slide} testID="wrapped-luck">
      <View style={{ width: '100%', maxWidth: 320, alignSelf: 'center', aspectRatio: 300 / 160 }}>
        <Svg width="100%" height="100%" viewBox="0 0 300 160">
          <Path d={arc(GAUGE.outer)} stroke={colors.backgroundElevated} strokeWidth={18} fill="none" strokeLinecap="round" />
          <Path d={arc(GAUGE.outer)} stroke={colors.accent} strokeWidth={18} fill="none" strokeLinecap="round" strokeDasharray={[half(GAUGE.outer) * outer * p, half(GAUGE.outer)]} />
          <Path d={arc(GAUGE.inner)} stroke={colors.backgroundElevated} strokeWidth={10} fill="none" strokeLinecap="round" />
          <Path d={arc(GAUGE.inner)} stroke={colors.textSecondary} strokeWidth={10} fill="none" strokeLinecap="round" strokeDasharray={[half(GAUGE.inner) * inner * p2, half(GAUGE.inner)]} />
        </Svg>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' }}>
          <Counted value={body.diff} style={[styles.gaugeNum, { color: toneColor(colors, body.diffTone) }]} />
          <AppText style={styles.gaugeUnit}>{WRAPPED_COPY.luckUnit}</AppText>
        </View>
      </View>
      <View style={styles.split}>
        <Rise i={1} style={{ flex: 1 }}>
          <GlassCard open padding="none" style={styles.splitCell}>
            <AppText style={styles.eyebrow}>{WRAPPED_COPY.luckActual}</AppText>
            <AppText style={styles.splitValue}>{body.actualText}</AppText>
          </GlassCard>
        </Rise>
        <Rise i={2} style={{ flex: 1 }}>
          <GlassCard open padding="none" style={styles.splitCell}>
            <AppText style={styles.eyebrow}>{WRAPPED_COPY.luckExpected}</AppText>
            <AppText style={[styles.splitValue, { color: colors.accent }]}>{body.expectedText}</AppText>
          </GlassCard>
        </Rise>
      </View>
      <AppText style={styles.foot}>{WRAPPED_COPY.luckNote}</AppText>
    </View>
  );
}

const JOURNEY_BOX: ChartBox = { width: 340, height: 200, left: 56, right: 26, top: 22, bottom: 22 };

function JourneySlide({ body, colors, styles }: { body: Body<'journey'>; colors: ThemeColors; styles: Styles }) {
  const p = useReveal();
  const n = body.ranks.length;
  const pts = body.ranks.map((r, i) => ({ x: chartX(JOURNEY_BOX, i, n), y: chartYRank(JOURNEY_BOX, r - body.lo + 1, body.hi - body.lo + 1) }));
  const best = body.ranks.indexOf(Math.min(...body.ranks));
  const len = polylineLength(pts) * 1.2;
  const ordinal = (r: number) => (r === 1 ? '1st' : r === 2 ? '2nd' : r === 3 ? '3rd' : `${r}th`);
  return (
    <View style={styles.slide} testID="wrapped-journey">
      <Svg width="100%" viewBox={`0 0 ${JOURNEY_BOX.width} ${JOURNEY_BOX.height}`} style={{ aspectRatio: JOURNEY_BOX.width / JOURNEY_BOX.height }} accessibilityLabel="League rank after each week">
        {body.ticks.map((t) => {
          const y = chartYRank(JOURNEY_BOX, t - body.lo + 1, body.hi - body.lo + 1);
          return (
            <G key={t}>
              <Line x1={JOURNEY_BOX.left - 8} x2={JOURNEY_BOX.width - JOURNEY_BOX.right + 8} y1={y} y2={y} stroke={colors.border} strokeDasharray="3 4" />
              <SvgText x={4} y={y + 4} fill={colors.textTertiary} fontSize={FS.caption} fontWeight="600">{ordinal(t)}</SvgText>
            </G>
          );
        })}
        <Path d={smoothPath(pts)} fill="none" stroke={colors.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={[len * p, len]} />
        <Circle cx={pts[0].x} cy={pts[0].y} r={7} fill={colors.background} stroke={colors.accent} strokeWidth={3} />
        {best > 0 && best < n - 1 && p > 0.6 ? <Circle cx={pts[best].x} cy={pts[best].y} r={7} fill={colors.success} stroke={colors.background} strokeWidth={3} /> : null}
        {p > 0.95 ? <Circle cx={pts[n - 1].x} cy={pts[n - 1].y} r={7} fill={colors.accent} stroke={colors.background} strokeWidth={3} /> : null}
      </Svg>
      <Tiles tiles={body.tiles} colors={colors} styles={styles} />
    </View>
  );
}

function SubRing({ fraction, letter, colors }: { fraction: number; letter: string; colors: ThemeColors }) {
  const p = useReveal();
  const circ = 2 * Math.PI * 26;
  return (
    <Svg width={64} height={64} viewBox="0 0 64 64">
      <Circle cx="32" cy="32" r="26" stroke={colors.backgroundElevated} strokeWidth={6} fill="none" />
      <Circle cx="32" cy="32" r="26" stroke={colors.success} strokeWidth={6} fill="none" strokeLinecap="round" strokeDasharray={[circ * fraction * p, circ]} transform="rotate(-90 32 32)" />
      <SvgText x={32} y={37} fill={colors.success} fontSize={FS.label} fontWeight="700" textAnchor="middle">{letter}</SvgText>
    </Svg>
  );
}

function GradeSlide({ body, colors, styles }: { body: Body<'grade'>; colors: ThemeColors; styles: Styles }) {
  const p = useReveal();
  return (
    <View style={styles.slide} testID="wrapped-grade">
      <View style={[styles.medal, { borderColor: colors.success, transform: [{ scale: 0.85 + 0.15 * p }], opacity: p }]}>
        <AppText style={[styles.medalLetter, { color: colors.success }]}>{body.overall}</AppText>
        <AppText style={[styles.eyebrow, body.persona ? { color: colors.textPrimary } : null]}>{body.persona ?? WRAPPED_COPY.gradeOverall}</AppText>
      </View>
      {body.subs.length ? (
        <View style={styles.tiles}>
          {body.subs.map((s, i) => (
            <Rise key={s.label} i={i + 1} style={{ flex: 1 }}>
              <GlassCard open padding="none" style={[styles.tile, { gap: spacing.xs }]}>
                <SubRing fraction={s.fraction} letter={s.letter} colors={colors} />
                <AppText style={styles.tileLabel}>{s.label}</AppText>
              </GlassCard>
            </Rise>
          ))}
        </View>
      ) : null}
      {body.lines.length ? (
        <Rise i={5}>
          <GlassCard open padding="md" style={{ gap: spacing.xs }}>
            {body.lines.map((l) => <AppText key={l} style={styles.lineText}>{l}</AppText>)}
          </GlassCard>
        </Rise>
      ) : null}
    </View>
  );
}

function PosterSlide({ poster, colors, styles }: { poster: WrappedPoster; colors: ThemeColors; styles: Styles }) {
  return (
    <View style={styles.slide} testID="wrapped-share">
      <Rise>
        <GlassCard open padding="lg" variant="primary" style={{ gap: spacing.sm }}>
          <View style={styles.rowBetween}>
            <AppText style={[styles.eyebrow, { color: colors.accent }]}>{poster.eyebrow}</AppText>
            <AppText style={styles.eyebrow}>FantasyDesk</AppText>
          </View>
          <AppText style={styles.name}>{poster.teamName}</AppText>
          <Counted value={poster.record} style={styles.ringRecord} />
          {poster.outcomeLine ? <AppText style={styles.lineText}>{poster.outcomeLine}</AppText> : null}
          {poster.mvp ? (
            <View style={styles.pickup}>
              <View style={[styles.ringed, { borderColor: colors.success }]}><Face player={poster.mvp.player} size={64} /></View>
              <View>
                <View style={[styles.chip, { borderColor: colors.success, alignSelf: 'flex-start' }]}><AppText style={[styles.chipText, { color: colors.success }]}>{WRAPPED_COPY.posterMvp}</AppText></View>
                <AppText style={styles.name}>{wrappedShortName(poster.mvp.player.name)}</AppText>
                <AppText style={[styles.muted, { color: colors.success }]}>{`${poster.mvp.pts} pts`}</AppText>
              </View>
            </View>
          ) : null}
          <Tiles tiles={poster.tiles} colors={colors} styles={styles} />
          <AppText style={styles.foot}>{poster.foot}</AppText>
        </GlassCard>
      </Rise>
    </View>
  );
}

function SlideBody({ slide, colors, styles, recap }: { slide: WrappedSlide; colors: ThemeColors; styles: Styles; recap: ReturnType<typeof createRecapStyles> }) {
  const b = slide.body;
  switch (b.kind) {
    case 'intro': return <IntroSlide body={b} colors={colors} styles={styles} />;
    case 'mvp': return <MvpSlide body={b} colors={colors} styles={styles} />;
    case 'weeks': return <WeeksSlide body={b} colors={colors} styles={styles} />;
    case 'rival': return <RivalSlide body={b} colors={colors} styles={styles} />;
    case 'moves': return <MovesSlide body={b} colors={colors} styles={styles} />;
    case 'bench': return <BenchSlide body={b} colors={colors} styles={styles} />;
    case 'playoffs': return <PlayoffsSlide body={b} colors={colors} styles={styles} />;
    case 'bestmove': return <BestMoveSlide body={b} colors={colors} styles={styles} />;
    case 'luck': return <LuckSlide body={b} colors={colors} styles={styles} />;
    case 'journey': return <JourneySlide body={b} colors={colors} styles={styles} />;
    case 'grade': return <GradeSlide body={b} colors={colors} styles={styles} />;
    case 'share': return <PosterSlide poster={b.poster} colors={colors} styles={styles} />;
    case 'recapTrades': return <RecapTradesSlide body={b} colors={colors} styles={recap} Counted={Counted} Rise={Rise} />;
    case 'recapWaiver': return <RecapWaiverSlide body={b} colors={colors} styles={recap} Rise={Rise} />;
    case 'recapDraft': return <RecapDraftSlide body={b} colors={colors} styles={recap} Rise={Rise} />;
    case 'recapPersona': return <RecapPersonaSlide body={b} colors={colors} styles={recap} Rise={Rise} />;
  }
}

async function captureAndShare(ref: React.RefObject<View | null>, height: number, dialogTitle: string, fallbackText: string): Promise<void> {
  try {
    const uri = await captureRef(ref, { format: 'png', quality: 1, result: 'tmpfile', width: CARD_WIDTH * 3, height: height * 3 });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle });
      return;
    }
    throw new Error('sharing unavailable');
  } catch {
    Share.share({ message: fallbackText }).catch(() => {});
  }
}

function SeasonShareButton({ poster }: { poster: WrappedPoster }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef<View>(null);
  const onPress = async () => {
    setBusy(true);
    await captureAndShare(ref, WRAPPED_POSTER_HEIGHT, WRAPPED_COPY.shareSeason, wrappedPosterText(poster));
    setBusy(false);
  };
  return (
    <>
      <Button label={WRAPPED_COPY.shareSeason} variant="primary" onPress={onPress} loading={busy} />
      <WrappedPosterShareCard poster={poster} shareRef={ref} />
    </>
  );
}

function CardShareButton({ deck, cardId }: { deck: WrappedDeck; cardId: string }) {
  const [busy, setBusy] = useState(false);
  const ref = useRef<View>(null);
  const card = deck.cards.find((c) => c.id === cardId)!;
  const model = useMemo(() => wrappedShareModel(card, deck), [card, deck]);
  const onPress = async () => {
    setBusy(true);
    await captureAndShare(ref, WRAPPED_SHARE_HEIGHT, WRAPPED_COPY.shareCard, wrappedShareText(model));
    setBusy(false);
  };
  return (
    <>
      <Button label={WRAPPED_COPY.shareCard} variant="secondary" onPress={onPress} loading={busy} />
      <WrappedShareCard model={model} shareRef={ref} />
    </>
  );
}

/**
 * The Season Wrapped story in the shared StoryCarousel (swipe or tap, progress segments, swipe down to leave). Slides come from
 * lib/wrappedDeck.ts, shared byte for byte with the web. Every card offers "Share my season" and "Share this card".
 */
export default function SeasonWrappedDeck({ deck, slides, onClose }: { deck: WrappedDeck; slides: WrappedSlide[]; onClose: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const recapStyles = useMemo(() => createRecapStyles(colors), [colors]);
  const poster = useMemo(() => {
    const s = slides.find((x) => x.body.kind === 'share');
    return s && s.body.kind === 'share' ? s.body.poster : null;
  }, [slides]);
  const pages: StoryPage[] = slides.map((slide): StoryPage => {
    const hasCard = !!slide.cardId && deck.cards.some((c) => c.id === slide.cardId && !c.locked && c.data);
    const footer = poster ? (
      <View style={{ gap: spacing.sm }}>
        <SeasonShareButton poster={poster} />
        {slide.body.kind !== 'share' && hasCard && slide.cardId ? <CardShareButton deck={deck} cardId={slide.cardId} /> : null}
      </View>
    ) : null;
    return { key: slide.key, label: slide.label, header: { eyebrow: slide.header.eyebrow, title: slide.header.title, subtitle: slide.header.subtitle }, content: <SlideBody slide={slide} colors={colors} styles={styles} recap={recapStyles} />, footer, tint: slide.tint ? RECAP_TINT_COLORS[slide.tint] : undefined };
  });
  return <StoryCarousel title={deck.partial ? 'Season so far' : 'Season wrapped'} pages={pages} onClose={onClose} testID="season-wrapped" />;
}

type Styles = ReturnType<typeof createStyles>;

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    slide: { gap: spacing.md },
    tiles: { flexDirection: 'row', gap: spacing.sm },
    tile: { alignItems: 'center', justifyContent: 'center', gap: spacing.xs, minHeight: 72, padding: spacing.sm },
    tileValue: { fontSize: FS.title, lineHeight: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
    tileLabel: { fontSize: FS.caption, color: colors.textSecondary, textAlign: 'center' },
    eyebrow: { fontSize: FS.caption, letterSpacing: 1, fontWeight: '700', color: colors.textTertiary },
    foot: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    name: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    nameSmall: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    lineText: { fontSize: FS.bodySm, color: colors.textSecondary },
    lineRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: spacing.sm, flexWrap: 'wrap' },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    big: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', color: colors.textPrimary },
    chip: { alignSelf: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.xs, },
    chipText: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    ringRecord: { fontSize: FS.hero, lineHeight: 48, fontWeight: '700', color: colors.textPrimary },
    photoRing: { alignSelf: 'center', padding: spacing.sm },
    split: { flexDirection: 'row', gap: spacing.sm },
    splitCell: { padding: spacing.md, gap: spacing.xs },
    splitValue: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', color: colors.textPrimary },
    splitNote: { fontSize: FS.caption, color: colors.textSecondary },
    vs: { height: 300, borderRadius: radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, flexDirection: 'column' },
    vsHalf: { flex: 1, padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.xs },
    vsName: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary, maxWidth: '70%' },
    vsScore: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', color: colors.textPrimary },
    vsBadge: { position: 'absolute', left: '50%', top: '50%', marginLeft: -spacing.xl, marginTop: -spacing.xl, width: 44, height: 44, borderRadius: radii.pill, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
    vsBadgeText: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    swap: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    swapSide: { flex: 1, alignItems: 'center', gap: spacing.xs },
    swapPlayer: { alignItems: 'center', gap: spacing.xs },
    swapMid: { width: 44, height: 44, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
    ringed: { padding: spacing.xs },
    pickup: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    meter: { height: 8, borderRadius: radii.pill, backgroundColor: colors.backgroundElevated, overflow: 'hidden' },
    meterFill: { height: '100%', borderRadius: radii.pill },
    path: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.xs },
    step: { flex: 1, alignItems: 'center', gap: spacing.xs },
    stepMark: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    gaugeNum: { fontSize: FS.hero, lineHeight: 48, fontWeight: '700' },
    gaugeUnit: { fontSize: FS.label, color: colors.textSecondary },
    medal: { alignSelf: 'center', width: 176, height: 176, alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
    medalLetter: { fontSize: FS.hero, lineHeight: 48, fontWeight: '700' },
  });
}
