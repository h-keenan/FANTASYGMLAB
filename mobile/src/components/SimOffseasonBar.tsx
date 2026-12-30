import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createSingleFlight } from '../lib/latestRequest';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import BottomPill from './BottomPill';
import ErrorState from './ErrorState';
import FrostedBackdrop from './FrostedBackdrop';
import Button from './Button';
import type { SimCtx } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simFooterTabs, simPillPlan, type PillContext } from '../lib/bottomNav';
import type { SimTab } from '../lib/simGameFlow';
import { usePillState } from '../lib/useBottomPillContext.ts';
import { simTabAfterStageAction, type SimStageAction } from '../lib/simScroll';
import { simOffseasonCta, simOffseasonStageLabel, simSeasonLabel, type SimOffseason, type SimOffseasonResponse } from '../lib/simGame';
import { BAR_METRICS } from '../lib/bottomBarMetrics';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one persistent primary action for every offseason tab (Offseason, Team,
 * Trades, League), mirroring web-next's SimOffseasonBar: Start rookie draft,
 * Auto-draft the rest (asks first), Start season N ("Finish cut-down",
 * disabled with the reason, only in saves from before the soft roster limit; newer saves show a compact over-the-limit note and can start over the limit). It reads the
 * offseason itself so any tab can mount it. An in-flow glass pill like
 * SimActionBar: the screen's bottom stack docks it with the game orb above it.
 */
export default function SimOffseasonBar({ ctx, onTab, orb, tab }: { ctx: SimCtx; onTab?: (tab: SimTab) => void; orb?: React.ReactNode; /** The lit page (Offseason / Team / ...). */ tab?: string }) {
  const pill = usePillState();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { gameId, call } = ctx;
  const [off, setOff] = useState<SimOffseason | null>(null);
  const [busy, setBusy] = useState(false);
  const [flight] = useState(() => createSingleFlight());
  const [confirmAuto, setConfirmAuto] = useState(false);
  // The bar (game menu, page tabs, action) always stays. A slow or failed offseason read shows inside it with a retry; it never removes the bar.
  const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getSimOffseason(gameId, '')
      .then((body) => {
        if (cancelled) return;
        if (body.offseason) {
          setOff(body.offseason);
          setLoadState('ready');
        } else {
          setLoadState((prev) => (prev === 'ready' ? prev : 'failed'));
        }
      })
      .catch(() => {
        if (!cancelled) setLoadState((prev) => (prev === 'ready' ? prev : 'failed'));
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick, retryKey]);

  const retry = useCallback(() => {
    setLoadState('loading');
    setRetryKey((n) => n + 1);
  }, []);

  const run = useCallback(
    async (fn: () => Promise<SimOffseasonResponse>, message?: (body: SimOffseasonResponse) => string, action?: SimStageAction) => {
      // One stage action at a time: a second tap in the same frame (state is stale there) must not send it twice.
      const started = flight.run(async () => {
        setBusy(true);
        try {
          return await call(fn);
        } finally {
          setBusy(false);
        }
      });
      if (!started) return;
      const body = await started;
      if (body) {
        if (body.offseason) setOff(body.offseason);
        if (body.game) ctx.setGame(body.game);
        ctx.bump();
        if (action) onTab?.(simTabAfterStageAction(action));
        const text = message?.(body);
        if (text) ctx.notify(text, 'success');
      }
    },
    [call, ctx, onTab, flight],
  );

  const cta = off ? simOffseasonCta(off) : { label: loadState === 'failed' ? 'Try again' : 'Loading', blocked: null, note: null };
  const pending = !off;

  function press() {
    if (!off) {
      if (loadState === 'failed') retry();
      return;
    }
    if (off.stage === 'review') {
      void run(() => api.startSimRookieDraft(gameId), (b) => ((b.made?.length ?? 0) > 0 ? `${b.made?.length} AI picks made. You are up.` : ''), 'start_rookie_draft');
    } else if (off.stage === 'rookie_draft') {
      setConfirmAuto(true);
    } else {
      void run(async () => (await api.startSimSeason(gameId)) as SimOffseasonResponse, () => `${off.season_label || simSeasonLabel(off.season_no + 1, off.year)} is on.`, 'start_season');
    }
  }

  // Concept A: orb | Offseason / Team (/ Trades) | the stage chip; a long label ("Start next season") yields a tab.
  const phoneSegment: PillContext | null = pill.barPresent
    ? {
        id: 'sim-offseason',
        label: 'Fantasy Sim pages',
        tabs: simFooterTabs({ offseason: true, chipLabel: cta.label }),
        activeKey: tab ?? 'home',
        onSelect: (key) => onTab?.(key as SimTab),
        primary: { key: 'stage', label: cta.label, busy: (busy && !confirmAuto) || (pending && loadState === 'loading'), disabled: Boolean(cta.blocked) || confirmAuto || (pending && loadState === 'loading'), onPress: press },
      }
    : null;

  return (
    <View style={styles.bar} testID="sim-offseason-bar">
      <FrostedBackdrop radius={28} />
      {off && off.stage === 'rookie_draft' && confirmAuto ? (
        <View style={{ gap: spacing.sm }}>
          <AppText style={styles.confirm} accessibilityRole="alert">
            Auto-draft makes every one of your remaining picks for you, best available by your needs.
          </AppText>
          <View style={styles.row}>
            <Button
              size="sm"
              label="Auto-draft the rest"
              loading={busy}
              onPress={() => {
                setConfirmAuto(false);
                void run(() => api.autoSimRookieDraft(gameId), () => 'The rookie draft is done.', 'auto_draft');
              }}
            />
            <Button size="sm" variant="ghost" label="Keep drafting" onPress={() => setConfirmAuto(false)} />
          </View>
        </View>
      ) : null}
      {pending && loadState === 'failed' ? <ErrorState compact title="The offseason did not load" onRetry={retry} /> : null}
      {cta.note ? (
        <AppText style={styles.reason} testID="offseason-over-note">
          {cta.note}
        </AppText>
      ) : null}
      {cta.blocked ? (
        <AppText style={styles.reason} accessibilityRole="alert">
          {cta.blocked}
        </AppText>
      ) : null}
      <BottomPill bare segment={phoneSegment ?? simPillPlan({ context: pill.barPresent ? pill.ctx : null, simToAvailable: false }).segment} orb={orb}>
        <View style={styles.row}>
        <View style={[styles.cta, cta.blocked ? styles.ctaBlocked : null]}>
          <Button label={cta.label} loading={(busy && !confirmAuto) || (pending && loadState === 'loading')} disabled={Boolean(cta.blocked) || confirmAuto} onPress={press} />
        </View>
        </View>
      </BottomPill>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    bar: {
      // The shared floating glass pill (BottomPill / web .action-pill): translucent glass fill, lit rim, capsule radius.
      paddingVertical: BAR_METRICS.pillPadding,
      paddingHorizontal: BAR_METRICS.pillPadding + spacing.xs,
      gap: spacing.xs,
      borderRadius: radii.sheet,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      backgroundColor: 'transparent', // FrostedBackdrop paints the fill, so page text never reads through the bar
      shadowColor: '#000',
      shadowOpacity: 0.4,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 6,
    },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    step: { flex: 1, minWidth: 0, fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    cta: { flex: 1, minWidth: 0 },
    ctaBlocked: { borderWidth: 1, borderColor: colors.borderStrong ?? colors.border, borderRadius: radii.md },
    reason: { fontSize: FS.caption, fontWeight: '700', color: colors.warning, textAlign: 'center' },
    confirm: { fontSize: FS.bodySm, color: colors.textPrimary },
  });
}
