"use client";

import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { useMemo, useState, type ReactNode } from "react";

import { NewsFeed } from "@/components/NewsFeed";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerName } from "@/components/PlayerName";
import { CompactModule } from "@/components/ui/CompactModule";
import {
  buildNewsDigest,
  newsHeadlineChip,
  type DigestItem,
  type NewsFilterKey,
  type NewsStripPlayer,
} from "@/lib/newsDigest";
import { buildNewsFeed, type NewsFeedItem } from "@/lib/newsFeedView";

/**
 * The roster-first News digest (docs/audits/ui-pass-3/news-options.html: V1 digest + the V2 player strip). A PFP strip
 * that filters to one player, then one feed (components/NewsFeed.tsx): a hero story for a player on your roster, your
 * players' stories first, the league-wide stories after, grouped by day. Logic: lib/newsDigest.ts and lib/newsFeedView.ts.
 * Mobile twin: components/NewsDigest.tsx.
 */

/** The roster PFP strip as a collapsed module (UI audit batch H): one tap to open, so the first player row sits right under the control row. */
function RosterStrip({ players, active, onPick }: { players: NewsStripPlayer[]; active: string | null; onPick: (key: string | null) => void }) {
  const picked = players.find((p) => p.key === active);
  return (
    <CompactModule
      id="news.strip"
      title={`Your roster · ${players.length} with news`}
      label="Your roster"
      parts={[{ key: "who", text: picked ? `Showing ${picked.name}` : players.slice(0, 3).map((p) => p.name).join(", ") + (players.length > 3 ? ` +${players.length - 3}` : ""), tone: "muted" }]}
      summaryWhenCollapsed
      testId="news-strip"
    >
      <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter news by player">
        {players.map((p) => {
          const on = p.key === active;
          return (
            <button
              key={p.key}
              type="button"
              aria-pressed={on}
              aria-label={`${p.name}, ${p.count} ${p.count === 1 ? "item" : "items"}`}
              onClick={() => onPick(on ? null : p.key)}
              className="flex w-[4.25rem] shrink-0 flex-col items-center gap-1 text-center"
              style={{ minHeight: "var(--touch-target-min)" }}
            >
              <span className="relative inline-flex rounded-full" style={{ boxShadow: on ? "0 0 0 2px var(--color-accent-strong)" : undefined, transition: "box-shadow 160ms ease" }}>
                <PlayerAvatar playerId={p.id} tier={p.tier} size={44} fallbackLabel={p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2)} />
                {p.unread ? (
                  <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 rounded-full" style={{ width: 11, height: 11, background: "var(--color-accent-strong)", border: "2px solid var(--color-bg, #000)" }} />
                ) : null}
              </span>
              <PlayerName name={p.name} className="text-caption font-bold leading-tight" style={{ color: on ? "var(--color-accent)" : "var(--color-text-secondary)" }} />
            </button>
          );
        })}
      </div>
    </CompactModule>
  );
}

export function NewsDigest({
  alerts,
  general,
  reasonNote,
  filter,
  filterControl,
  alertsFailed = false,
  onRetryAlerts,
  hideQuietNote = false,
}: {
  /** Roster-matched alerts of the account's league; empty when there is none. */
  alerts: readonly DigestItem[];
  general: readonly DigestItem[];
  /** Why there is no roster news (no league linked, empty roster), shown instead of an empty list. */
  reasonNote?: string | null;
  /** The News type filter, picked in the page's title row. */
  filter: NewsFilterKey;
  /** The News type select, drawn right of the headline chip under the roster strip. */
  filterControl?: ReactNode;
  /** Reading the roster alerts failed: say so with Retry instead of "No news on your players" (a failed read is not an empty one). */
  alertsFailed?: boolean;
  onRetryAlerts?: () => void;
  /** The page already shows its own "no news" state (nothing in the general feed either): skip the plain quiet-day line. */
  hideQuietNote?: boolean;
}) {
  const [playerKey, setPlayerKey] = useState<string | null>(null);
  const digest = useMemo(() => buildNewsDigest({ alerts, general, filter, playerKey }), [alerts, general, filter, playerKey]);
  const view = useMemo(
    () => buildNewsFeed({ roster: digest.rows.map((row) => ({ item: row.item as NewsFeedItem, impact: row.impact })), league: digest.league as NewsFeedItem[] }),
    [digest],
  );
  const chip = newsHeadlineChip(digest);
  const hasRoster = alerts.length > 0;
  return (
    <div className="flex flex-col gap-3" data-testid="news-digest">
      {digest.strip.length > 0 ? <RosterStrip players={digest.strip} active={playerKey} onPick={setPlayerKey} /> : null}
      {chip || filterControl ? (
        <div className="flex items-center justify-between gap-2">
          {chip ? <p className="min-w-0 text-body-sm" style={{ color: "var(--color-text-muted)" }} data-testid="news-headline-chip">{chip}</p> : <span />}
          {filterControl}
        </div>
      ) : null}
      {alertsFailed && alerts.length === 0 ? (
        <RefreshFailedStrip text="Couldn't load news on your players." onRetry={onRetryAlerts ?? (() => undefined)} testId="news-alerts-failed" />
      ) : digest.rows.length === 0 && !(hideQuietNote && !reasonNote) ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="news-roster-empty">
          {reasonNote ?? (hasRoster ? "No news on your players for this filter." : "No news on your players right now.")}
        </p>
      ) : null}
      <NewsFeed view={view} />
    </div>
  );
}
