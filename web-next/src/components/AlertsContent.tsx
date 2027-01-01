"use client";

import { useEffect, useMemo, useState } from "react";

import type { AlertItem, AlertsResponse } from "@/lib/api";
import { markAlertReadSynced, overlayPendingAlertReads, reconcileAlertReads } from "@/lib/alertReadSync";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { PositionBadge } from "@/components/PositionBadge";
import { ToneBadge } from "@/components/ToneBadge";
import { AccentCard } from "@/components/AccentCard";
import { EventTypeGlyph, EventTypePill } from "@/components/EventTypeGlyph";
import {
  ROSTER_RELATIONSHIP_LABEL,
  alertsReasonMessage,
  eventTypeColorVar,
  eventTypeLabel,
  groupAlertsByType,
  relativeTime,
  rosterRelationshipColorVar,
} from "@/lib/alertsPresentation";
import { usePlayerQuickView, type PlayerQuickViewIdentity } from "@/context/PlayerQuickViewContext";
import { trackUse } from "@/lib/analytics";
import { leagueRecapsHref } from "@/lib/newsLinks";
import { useRouter } from "@/lib/useAppRouter";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";

/**
 * Ports mobile's AlertsScreen.tsx (mobile/src/screens) for Revision 7 —
 * the notification/alert feed (now the Alerts section of Today). Reads from the
 * exact same GET .../alerts endpoint that screen already calls (see that
 * endpoint's docstring in services/mobile_api_service.py) — nothing added
 * there, every field this page uses (items, categories via `event_type`,
 * `read`, matched-player identity) was already returned.
 *
 * Deliberately NOT ported: Streamlit's richer `alerts_activity_ui.py`
 * timeline — "Needs Your Attention" / "My Players" / "Around the League"
 * tiers, the Priority/My Players/News/League/Decisions filter pills, and
 * per-row Dismiss. That surface also folds in the Dashboard-style action
 * inbox (modules/notification_center.py), which carries real
 * trade_hub/waivers/my_team/rankings page destinations — unlike this
 * roster-news feed, whose only two CTAs (source article link, matched
 * player identity) match mobile's screen exactly. Porting the tiered
 * timeline would mean a new, session-state-shaped backend surface, not a
 * thin wrapper over this one — left for a future revision rather than
 * guessed at here. Any alert destination that DID match an already-built
 * page (Dashboard/My Team/Trade Hub/Waivers/Matchup/League Rankings) would
 * route there via Next <Link>, same contract as GamePlanCard.tsx — there
 * is just no such field on this feed's items today.
 *
 * The weekly-roundup pointer card (mobile's RecapReadyCard twin) links to
 * League Recaps > Roundup. The recap-ready card itself is still not ported.
 */

// coridian_: "you need to be able to click on the players (needs to be
// compact player card)" — the whole row is also a link/button (source
// article, or mark-as-read), so this can't just nest a second <button>
// inside it (invalid HTML inside the <a> case, and would fight the row's
// own click handler either way). AlertRow below instead uses the standard
// "stretched link" layout: the row's own link/button is an absolutely-
// positioned full-cover sibling with no z-index, and this chip gets
// `relative z-10` so it paints above that overlay and intercepts its own
// taps first — tapping the chip opens the player card, tapping anywhere
// else on the row still hits the row's own link/button underneath.
/** The player an alert is about, or null when the feed matched none. */
function alertPlayer(alert: AlertItem): PlayerQuickViewIdentity | null {
  if (!alert.matched_player_id) return null;
  return {
    player_id: alert.matched_player_id,
    name: alert.matched_player,
    position: alert.matched_player_position,
    team: alert.matched_player_team,
    tier: alert.matched_player_tier,
    sourceLabel: "Alerts",
  };
}

function AlertIdentityChip({ alert }: { alert: AlertItem }) {
  const row = (
    <>
      <PlayerAvatar playerId={alert.matched_player_id} name={alert.matched_player} position={alert.matched_player_position} tier={alert.matched_player_tier} size={40} />
      <span className="flex flex-col min-w-0">
        <span className="text-sm font-bold break-words" style={{ color: "var(--color-text-primary)" }}>
          {alert.matched_player}
        </span>
        <span className="flex items-center gap-1.5">
          <PositionBadge position={alert.matched_player_position} />
          {alert.matched_player_team ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {alert.matched_player_team}
            </span>
          ) : null}
        </span>
      </span>
    </>
  );
  const player = alertPlayer(alert);
  if (!player) {
    return <div className="flex items-center gap-2 mt-1">{row}</div>;
  }
  return (
    <PlayerIdentityTrigger
      identity={player}
      className="flex items-center gap-2 mt-1 relative z-10"
    >
      {row}
    </PlayerIdentityTrigger>
  );
}

export function AlertRow({ alert, onOpen }: { alert: AlertItem; onOpen: (alert: AlertItem) => void }) {
  const { openPlayer } = usePlayerQuickView();
  const player = alertPlayer(alert);
  const relationship = alert.roster_relationship;
  const sourceBit = alert.source ? `Source: ${alert.source}` : null;
  const time = relativeTime(alert.published_ts);
  const hasLink = Boolean(alert.link);
  const accent = eventTypeColorVar(alert.event_type);

  const body = (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className="inline-flex items-center justify-center shrink-0"
          style={{
            width: "1.5rem",
            height: "1.5rem",
            borderRadius: "var(--radius-pill)",
            color: accent,
            background: `color-mix(in srgb, ${accent} 15%, transparent)`,
          }}
        >
          <EventTypeGlyph eventType={alert.event_type} size={13} />
        </span>
        {!alert.read ? (
          <span
            aria-label="Unread"
            className="inline-block"
            style={{
              width: "9px",
              height: "9px",
              borderRadius: "50%",
              background: "var(--color-accent)",
              boxShadow: "0 0 0 3px color-mix(in srgb, var(--color-accent) 25%, transparent)",
            }}
          />
        ) : null}
        {relationship ? (
          <ToneBadge label={ROSTER_RELATIONSHIP_LABEL[relationship]} color={rosterRelationshipColorVar(relationship)} />
        ) : null}
        <span className="flex-1" />
        {time ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {time}
          </span>
        ) : null}
        {hasLink || player ? (
          <span style={{ color: "var(--color-text-muted)" }} aria-hidden="true">
            <Icon name="arrow-right" size="md" />
          </span>
        ) : null}
      </div>

      {alert.matched_player ? (
        <AlertIdentityChip alert={alert} />
      ) : null}

      <p
        className={`text-sm mt-1 ${alert.read ? "font-bold" : "font-extrabold"}`}
        style={{ color: alert.read ? "var(--color-text-secondary)" : "var(--color-text-primary)" }}
      >
        {alert.title}
      </p>

      {alert.summary ? (
        <p className="text-sm mt-1" style={{ font: "var(--type-caption-emphasis)", color: "var(--color-text-secondary)" }}>
          {alert.summary}
        </p>
      ) : null}

      {alert.speculative ? (
        <p className="text-xs font-bold mt-1" style={{ color: "var(--color-warning)" }}>
          Unconfirmed / speculative
        </p>
      ) : null}

      {sourceBit ? (
        <p className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
          {sourceBit}
        </p>
      ) : null}
    </>
  );

  const rowStyle = { opacity: alert.read ? 0.65 : 1 } as const;

  if (hasLink && String(alert.link).startsWith("/")) {
    // A Fantasy Sim league alert: its link is a page of this site, opened in place (never a new tab).
    return (
      <AccentCard accent={alert.read ? "var(--color-border-strong)" : accent} compact className="relative" style={rowStyle}>
        {body}
        <Link href={alert.link as string} onClick={() => onOpen(alert)} aria-label={alert.title ?? "Open"} className="absolute inset-0" />
      </AccentCard>
    );
  }

  if (hasLink) {
    // A <button> (the identity chip) can't nest inside a real <a> — invalid
    // HTML. The link becomes an absolutely-positioned full-cover sibling
    // instead (no z-index, so the chip's own `relative z-10` paints above
    // it and wins the tap), same "stretched link" layout noted on
    // AlertIdentityChip above.
    return (
      <AccentCard accent={alert.read ? "var(--color-border-strong)" : accent} compact className="relative" style={rowStyle}>
        {body}
        <a
          href={alert.link as string}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpen(alert)}
          aria-label={alert.title ?? "Open article"}
          className="absolute inset-0"
        />
      </AccentCard>
    );
  }

  // No article to open: the row opens the player it is about (and marks it read), or only marks it read when there is no player. Same "stretched" layout as the link row: the row's own button is a
  // sibling overlay, so the player chip is not nested inside another button (invalid, and its taps / Enter would also fire the row's).
  return (
    <AccentCard accent={alert.read ? "var(--color-border-strong)" : accent} compact className="relative" style={rowStyle}>
      {body}
      <button
        type="button"
        onClick={() => {
          onOpen(alert);
          if (player) openPlayer(player);
        }}
        aria-label={player ? `${alert.title ?? "Alert"}. Open ${player.name}` : alert.read ? `${alert.title ?? "Alert"}, read` : `Mark as read: ${alert.title ?? "alert"}`}
        className="absolute inset-0 cursor-pointer"
        style={{ background: "transparent", border: 0 }}
      />
    </AccentCard>
  );
}

/**
 * The roster-news feed body (grouped by event type, unread dots, read sync). Rendered inside the Alerts section of
 * Today (components/DashboardAlerts.tsx); the standalone Alerts page is retired and redirects there.
 */
export function AlertsFeed({
  leagueId,
  leagueName,
  data,
  userId = "",
}: {
  leagueId: string;
  leagueName: string;
  data: AlertsResponse;
  /** Scopes this browser's not-yet-synced reads to the signed-in account. */
  userId?: string;
}) {
  const router = useRouter();
  // `read` comes from the server's cross-device read table (the same one
  // the mobile app writes), overlaid with any read tapped here that hasn't
  // reached the server yet — see lib/alertReadSync.ts.
  const [tappedRead, setTappedRead] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    // Side effects only: drop pending reads the server now confirms and
    // re-send the rest. Rendering below already shows them as read.
    reconcileAlertReads(userId, leagueId, data.items);
  }, [userId, leagueId, data]);
  const items = useMemo(
    () =>
      overlayPendingAlertReads(userId, leagueId, data.items).map((row) =>
        !row.read && tappedRead.has(row.alert_key) ? { ...row, read: true } : row,
      ),
    [userId, leagueId, data, tappedRead],
  );

  const notice = data.reason ? alertsReasonMessage(data.reason) : null;
  if (notice) {
    return (
      <EmptyState
        title={data.reason === "empty_roster" ? "No players to watch yet" : "Connect a league to get alerts"}
        subtitle={notice}
        actionLabel={data.reason === "empty_roster" ? undefined : "Connect a league"}
        onAction={() => router.push("/connect-league")}
      />
    );
  }

  const openAndMarkRead = (alert: AlertItem) => {
    if (!alert.read) {
      setTappedRead((prev) => new Set(prev).add(alert.alert_key));
      // Never blocks or errors the tap: the read is remembered locally and
      // retried on the next load if this POST fails or the backend answers
      // ok: false (see mark_league_alert_read's docstring).
      void markAlertReadSynced(userId, leagueId, alert.alert_key);
    }
  };

  const groups = groupAlertsByType(items);
  const unread = items.filter((row) => !row.read);

  return (
    <div className="flex flex-col gap-3">
      {data.roundup_notice ? (
        <Link
          href={leagueRecapsHref(leagueId, leagueName, { recaps: "roundup", week: data.roundup_notice.week })}
          onClick={() => trackUse("weekly_roundup", "alert_card_tapped", { leagueId })}
          data-testid="roundup-notice"
        >
          <AccentCard accent="var(--color-accent)" compact as="div">
            <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
              {data.roundup_notice.title}
            </p>
            <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {data.roundup_notice.body}
            </p>
          </AccentCard>
        </Link>
      ) : null}

      {unread.length > 1 ? (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => unread.forEach(openAndMarkRead)}>Mark all read</Button>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <EmptyState title="All quiet. No relevant news for your roster right now." />
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((group, index) => {
            const accent = eventTypeColorVar(group.eventType);
            return (
              <section key={`${group.eventType ?? "other"}-${index}`} className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <EventTypePill eventType={group.eventType} label={eventTypeLabel(group.eventType)} color={accent} />
                </div>
                <div className="flex flex-col gap-2">
                  {group.alerts.map((alert) => (
                    <AlertRow key={alert.alert_key} alert={alert} onOpen={openAndMarkRead} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
