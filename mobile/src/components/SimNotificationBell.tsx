import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { userStorage } from '../lib/userStorage';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import Button from './Button';
import { PulseOnIncrease } from './Motion';
import { Sheet } from './Sheet';
import SimGlyph from './SimGlyph';
import type { SimCtx } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import type { SimGamePlayer, SimGlyphName } from '../lib/simGame';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { simNoticeStore } from '../lib/simMoments';
import {
  simBannerAdvanceCursor,
  simBannerCursorKey,
  simBannerMarkKey,
  simNotifBadge,
  simNotifCursorKey,
  simNotifMarkKey,
  simNotifGroups,
  simNotifKey,
  simNotifMarkAllRead,
  simNotifParseCursor,
  simNotifReconcile,
  simNotifTargetTab,
  simNotifTime,
  simNotifUnread,
  simWaiverBannerItems,
  simWaiverNotice,
  type SimNotifTab,
  type SimNotification,
} from '../lib/simNotifications';
import { spacing, FS } from '../theme';

/**
 * Waiver results on the pinned banner, once each (twin of web-next's useWaiverBanners): the bell's items already carry every
 * claim_won / claim_lost; the banner keeps its own per-game cursor (the newest seq it showed) apart from the bell's read cursor,
 * so opening the bell never swallows one and a reload never repeats one. A game's first load starts the cursor at "now".
 */
function useWaiverBanners(ctx: SimCtx, items: SimNotification[], latest: number, latestAt: string) {
  const { gameId } = ctx;
  const openPlayer = useRef(ctx.openPlayer);
  useEffect(() => {
    openPlayer.current = ctx.openPlayer;
  }, [ctx.openPlayer]);
  useEffect(() => {
    if (latest <= 0) return undefined;
    let cancelled = false;
    (async () => {
      const key = simBannerCursorKey(gameId);
      let raw: string | null = null;
      try {
        raw = await userStorage.get(key);
      } catch {
        raw = null;
      }
      if (cancelled) return;
      let cursor = raw === null || raw === undefined ? null : simNotifParseCursor(raw);
      if (cursor !== null) {
        // After an Undo the replayed results come back under old seq numbers: they are new, not already shown (simNotifReconcile).
        const bannerAt = (await userStorage.get(simBannerMarkKey(gameId)).catch(() => null)) ?? '';
        if (cancelled) return;
        cursor = simNotifReconcile(cursor, bannerAt, items, { seq: latest, at: latestAt });
      }
      if (cursor !== null) {
        for (const item of simWaiverBannerItems(items, cursor)) {
          const player = item.player;
          simNoticeStore.push({ ...simWaiverNotice(item), onOpen: player ? () => openPlayer.current(player as unknown as SimGamePlayer) : undefined });
        }
      }
      userStorage.set(key, String(simBannerAdvanceCursor(cursor ?? 0, latest))).catch(() => {});
      if (latestAt) userStorage.set(simBannerMarkKey(gameId), latestAt).catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [items, latest, latestAt, gameId]);
}

/**
 * The bell's data (twin of web-next's useSimNotifications): ONE request, refetched only when the game changed
 * (simNotifKey), never on a timer; the read cursor is a number in AsyncStorage per game.
 */
export function useSimNotifications(ctx: SimCtx) {
  const { gameId, game } = ctx;
  const [items, setItems] = useState<SimNotification[]>([]);
  const [latest, setLatest] = useState(0);
  const [latestAt, setLatestAt] = useState('');
  const [cursor, setCursor] = useState(0);
  const key = simNotifKey(game, ctx.tick);

  useEffect(() => {
    let active = true;
    userStorage.get(simNotifCursorKey(gameId))
      .then((raw) => {
        if (active) setCursor(simNotifParseCursor(raw));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [gameId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let since = 0;
      try {
        since = simNotifParseCursor(await userStorage.get(simNotifCursorKey(gameId)));
      } catch {
        since = 0;
      }
      try {
        const body = await api.getSimNotifications(gameId, since);
        if (cancelled || body.reason) return;
        const list = body.items ?? [];
        // An Undo rewrote the log: put the cursor back to where the rewrite starts, so replayed items show as new and what was read stays read.
        const markAt = (await userStorage.get(simNotifMarkKey(gameId)).catch(() => null)) ?? '';
        const fixed = simNotifReconcile(since, markAt, list, { seq: body.seq ?? 0, at: body.at });
        if (cancelled) return;
        if (fixed !== since) {
          setCursor(fixed);
          userStorage.set(simNotifCursorKey(gameId), String(fixed)).catch(() => {});
        }
        setItems(list);
        setLatest(body.seq ?? 0);
        setLatestAt(body.at ?? '');
      } catch {
        /* the bell is a convenience: a failed fetch just keeps the last list */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gameId, key]);

  useWaiverBanners(ctx, items, latest, latestAt);
  const unread = useMemo(() => simNotifUnread(items, cursor), [items, cursor]);
  const markAllRead = useCallback(() => {
    const next = simNotifMarkAllRead(cursor, latest);
    setCursor(next);
    userStorage.set(simNotifCursorKey(gameId), String(next)).catch(() => {});
    if (latestAt) userStorage.set(simNotifMarkKey(gameId), latestAt).catch(() => {});
  }, [cursor, latest, latestAt, gameId]);
  return { items, unread, cursor, markAllRead };
}

/** The header bell: unread badge (pulses on a new one) and the notification sheet. Web twin: components/SimNotificationBell.tsx. */
export function SimNotificationBell({ notif, onOpenTab }: { notif: ReturnType<typeof useSimNotifications>; onOpenTab: (tab: SimNotifTab) => void }) {
  const { colors } = useThemeMode();
  const { items, unread, cursor, markAllRead } = notif;
  const [open, setOpen] = useState(false);
  const [seenCursor, setSeenCursor] = useState(0);
  const groups = useMemo(() => simNotifGroups(items), [items]);
  const badge = simNotifBadge(unread);

  function openSheet() {
    setSeenCursor(cursor);
    setOpen(true);
    markAllRead();
  }

  return (
    <>
      <Pressable onPress={openSheet} accessibilityRole="button" accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'} style={styles.icon} testID="sim-bell">
        <Ionicons name="notifications-outline" size={20} color={colors.textSecondary} />
        {badge ? (
          <View style={styles.badgeWrap} testID="sim-bell-badge">
            <PulseOnIncrease value={unread}>
              <View style={[styles.badge, { backgroundColor: colors.accent }]}>
                <AppText style={[styles.badgeText, { color: colors.onAccent }]}>{badge}</AppText>
              </View>
            </PulseOnIncrease>
          </View>
        ) : null}
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title="Notifications" description="What happened in your game.">
        {items.length === 0 ? (
          <AppText style={{ color: colors.textTertiary, textAlign: 'center', paddingVertical: spacing.lg }}>Nothing yet. Offers, claims, injuries and recaps land here.</AppText>
        ) : (
          <View style={{ gap: spacing.md }}>
            <View style={{ alignItems: 'flex-end' }}>
              <Button size="sm" variant="ghost" label="Mark all read" disabled={unread === 0 && cursor >= seenCursor} onPress={markAllRead} />
            </View>
            {groups.map((group) => (
              <View key={group.week} accessibilityLabel={group.label}>
                <AppText style={[styles.groupLabel, { color: colors.textTertiary }]}>{group.label}</AppText>
                {group.items.map((item) => {
                  const isNew = item.seq > seenCursor;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => {
                        setOpen(false);
                        closeOverlaysThen(() => onOpenTab(simNotifTargetTab(item.target)));
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.headline}. ${simNotifTime(item)}`}
                      style={[styles.row, { borderTopColor: colors.border }]}
                    >
                      <View style={[styles.iconWrap, { backgroundColor: colors.backgroundElevated ?? 'transparent' }]}>
                        <SimGlyph name={item.icon as SimGlyphName} color={colors.accent} size={18} />
                      </View>
                      <AppText style={[styles.headline, { color: colors.textPrimary, fontWeight: isNew ? '800' : '600' }]}>{item.headline}</AppText>
                      <AppText style={{ color: colors.textTertiary, fontSize: FS.caption }}>{simNotifTime(item)}</AppText>
                      {isNew ? <View style={[styles.dot, { backgroundColor: colors.accent }]} accessibilityLabel="New" /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  badgeWrap: { position: 'absolute', top: 2, right: 0 },
  badge: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: FS.caption, fontWeight: '800', lineHeight: 14 },
  groupLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, paddingBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth },
  iconWrap: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headline: { flex: 1, fontSize: FS.bodySm },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
