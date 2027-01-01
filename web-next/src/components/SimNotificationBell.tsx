"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { PulseOnIncrease } from "@/components/Motion";
import type { SimCtx } from "@/components/SimGameParts";
import { SIM_ICON_BTN, SIM_ICON_STYLE } from "@/components/SimGameHeader";
import { SimGlyph } from "@/components/SimGlyph";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api";
import { userGet, userSet } from "@/lib/userStorage";
import type { SimGamePlayer, SimGlyphName } from "@/lib/simGame";
import { simNoticeStore } from "@/lib/simMoments";
import {
  simBannerAdvanceCursor,
  simBannerCursorKey,
  simNotifBadge,
  simBannerMarkKey,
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
} from "@/lib/simNotifications";

function readCursor(gameId: string): number {
  if (typeof window === "undefined") return 0;
  try {
    return simNotifParseCursor(userGet(simNotifCursorKey(gameId)));
  } catch {
    return 0;
  }
}

function writeCursor(gameId: string, value: number) {
  try {
    userSet(simNotifCursorKey(gameId), String(value));
  } catch {
    /* private window: the cursor lives only in memory this session */
  }
}

function readText(key: string): string {
  try {
    return userGet(key) ?? "";
  } catch {
    return "";
  }
}

function writeText(key: string, value: string) {
  try {
    userSet(key, value);
  } catch {
    /* private window: kept in memory this session only */
  }
}

/**
 * Waiver results on the pinned banner, once each. The bell's items already carry every claim_won / claim_lost; the banner keeps
 * its own per-game cursor (the newest seq it has shown) so opening the bell never swallows one and a reload never repeats one.
 * A game's first load starts the cursor at "now": old results are not replayed as banners.
 */
function useWaiverBanners(ctx: SimCtx, items: SimNotification[], latest: number, latestAt: string) {
  const { gameId } = ctx;
  const openPlayer = useRef(ctx.openPlayer);
  useEffect(() => {
    openPlayer.current = ctx.openPlayer;
  }, [ctx.openPlayer]);
  useEffect(() => {
    if (latest <= 0) return;
    const key = simBannerCursorKey(gameId);
    let raw: string | null = null;
    try {
      raw = userGet(key);
    } catch {
      raw = null;
    }
    let cursor = raw === null ? null : simNotifParseCursor(raw);
    // After an Undo the replayed results come back under old seq numbers: they are new, not already shown (simNotifReconcile).
    if (cursor !== null) cursor = simNotifReconcile(cursor, readText(simBannerMarkKey(gameId)), items, { seq: latest, at: latestAt });
    if (cursor !== null) {
      for (const item of simWaiverBannerItems(items, cursor)) {
        const player = item.player;
        simNoticeStore.push({ ...simWaiverNotice(item), onOpen: player ? () => openPlayer.current(player as unknown as SimGamePlayer) : undefined });
      }
    }
    try {
      userSet(key, String(simBannerAdvanceCursor(cursor ?? 0, latest)));
      if (latestAt) userSet(simBannerMarkKey(gameId), latestAt);
    } catch {
      /* private window: the banner may repeat once after a reload */
    }
  }, [items, latest, latestAt, gameId]);
}

/**
 * The bell's data: ONE request (GET /games/{id}/notifications), refetched only when the game changed
 * (simNotifKey: week, phase, inbox, lineup warnings, claims, tick), never on a timer. The read cursor is a number in
 * localStorage per game; the unread count is computed against it locally.
 */
export function useSimNotifications(ctx: SimCtx) {
  const { gameId, game } = ctx;
  const [items, setItems] = useState<SimNotification[]>([]);
  const [latest, setLatest] = useState(0);
  const [latestAt, setLatestAt] = useState("");
  // The cursor is state keyed by game (read from storage on first use per game, no effect needed).
  const [cursorState, setCursorState] = useState<{ id: string; value: number }>(() => ({ id: gameId, value: readCursor(gameId) }));
  const cursor = cursorState.id === gameId ? cursorState.value : readCursor(gameId);
  const key = simNotifKey(game, ctx.tick);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve(api.getSimNotifications?.(gameId, readCursor(gameId)))
      .then((body) => {
        if (!body) return;
        if (cancelled || body.reason) return;
        const list = body.items ?? [];
        // An Undo rewrote the log: put the cursor back to where the rewrite starts, so replayed items show as new and what was read stays read.
        const stored = readCursor(gameId);
        const fixed = simNotifReconcile(stored, readText(simNotifMarkKey(gameId)), list, { seq: body.seq ?? 0, at: body.at });
        if (fixed !== stored) {
          writeCursor(gameId, fixed);
          setCursorState({ id: gameId, value: fixed });
        }
        setItems(list);
        setLatest(body.seq ?? 0);
        setLatestAt(body.at ?? "");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameId, key]);

  useWaiverBanners(ctx, items, latest, latestAt);
  const unread = useMemo(() => simNotifUnread(items, cursor), [items, cursor]);
  const markAllRead = useCallback(() => {
    const next = simNotifMarkAllRead(cursor, latest);
    setCursorState({ id: gameId, value: next });
    writeCursor(gameId, next);
    if (latestAt) writeText(simNotifMarkKey(gameId), latestAt);
  }, [cursor, latest, latestAt, gameId]);
  return { items, unread, cursor, markAllRead };
}

/** The header bell: unread badge (pulses on a new one) and the notification sheet. Mobile twin: components/SimNotificationBell.tsx. */
export function SimNotificationBell({ notif, onOpenTab }: { notif: ReturnType<typeof useSimNotifications>; onOpenTab: (tab: SimNotifTab) => void }) {
  const { items, unread, cursor, markAllRead } = notif;
  const [open, setOpen] = useState(false);
  const groups = useMemo(() => simNotifGroups(items), [items]);
  // Opening marks everything read, but the rows keep their "new" dot for this view (cursor at open time).
  const [seenCursor, setSeenCursor] = useState(0);

  function openSheet() {
    setSeenCursor(cursor);
    setOpen(true);
    markAllRead();
  }

  function go(item: SimNotification) {
    setOpen(false);
    onOpenTab(simNotifTargetTab(item.target));
  }

  const badge = simNotifBadge(unread);
  return (
    <>
      <button
        type="button"
        className={`relative ${SIM_ICON_BTN}`}
        style={SIM_ICON_STYLE}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        onClick={openSheet}
        data-testid="sim-bell"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {badge ? (
          <span className="absolute right-0 top-0" data-testid="sim-bell-badge">
            <PulseOnIncrease value={unread}>
              <span className="inline-flex items-center justify-center text-caption font-extrabold leading-none" style={{ minWidth: 18, height: 18, padding: "0 5px", borderRadius: "var(--radius-pill)", background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
                {badge}
              </span>
            </PulseOnIncrease>
          </span>
        ) : null}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Notifications" description="What happened in your game." testId="sim-notifications">
        {items.length === 0 ? (
          <p className="py-6 text-center text-sm" style={{ color: "var(--color-text-muted)" }}>Nothing yet. Offers, claims, injuries and recaps land here.</p>
        ) : (
          <div className="flex flex-col gap-3" data-testid="sim-notification-list">
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" disabled={unread === 0 && cursor >= seenCursor} onClick={markAllRead}>Mark all read</Button>
            </div>
            {groups.map((group) => (
              <section key={group.week} aria-label={group.label} className="flex flex-col">
                <h3 className="pb-1 text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>{group.label}</h3>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="flex items-center gap-3 text-left"
                    style={{ minHeight: 56, borderTop: "1px solid color-mix(in srgb, var(--color-border) 55%, transparent)" }}
                    onClick={() => go(item)}
                    data-unread={item.seq > seenCursor ? "true" : undefined}
                  >
                    <span className="inline-grid shrink-0 place-items-center rounded-full" style={{ width: 36, height: 36, background: "var(--glass-input-bg)", color: "var(--color-accent)" }}>
                      <SimGlyph name={item.icon as SimGlyphName} size={18} />
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-semibold" style={{ fontWeight: item.seq > seenCursor ? 800 : 600 }}>{item.headline}</span>
                    <span className="shrink-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{simNotifTime(item)}</span>
                    {item.seq > seenCursor ? <span aria-label="New" className="shrink-0 rounded-full" style={{ width: 8, height: 8, background: "var(--color-accent)" }} /> : null}
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
      </Sheet>
    </>
  );
}
