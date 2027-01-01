"use client";

import { useState, type ReactNode } from "react";

import { EmptyState } from "@/components/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { LargeTitle } from "@/components/ui/TitleKit";
import { FilterSheet } from "@/components/ui/FilterSheet";
import { NEWS_FILTERS, type NewsFilterKey } from "@/lib/newsDigest";
import { NEWS_COPY, newsEventLabel } from "@/lib/newsFeedView";
import { parseNewsTab, type NewsTab } from "@/lib/newsLinks";
import { PageTitle } from "@/components/PageTitle";
import type { AlertsResponse, NewsItem, NewsPlayerIdentity, NewsResponse } from "@/lib/api";
import { NewsDigest } from "@/components/NewsDigest";
import { alertsReasonMessage } from "@/lib/alertsPresentation";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { PositionBadge } from "@/components/PositionBadge";
import { eventTypeColorVar, eventTypeLabel, relativeTime } from "@/lib/alertsPresentation";
import { groupNewsByDate } from "@/lib/newsPresentation";
import { LeagueLinkStep } from "@/components/LeagueLinkStep";
import { AccentCard } from "@/components/AccentCard";
import { EventTypePill } from "@/components/EventTypeGlyph";
import { Icon } from "@/components/ui/Icon";
import { ButtonLink, Surface } from "@/components/ui/kit";

/**
 * Ports modules/general_news_ui.py / mobile's NewsScreen.tsx for
 * Revision 10 — the general, non-roster-scoped NFL feed (injury/role/
 * transaction/off-field signal only), grouped by day then clustered by
 * consecutive event type. Reads GET /v1/news, extended this revision to
 * also carry single/two-player identity (see api.ts's NewsItem docstring)
 * so this page can show the same identity chips the Streamlit page
 * recently gained (PR #1040/#1042/#1062), reusing the shared PositionBadge
 * component rather than modules.compact_fantasy_assets' Streamlit chip
 * markup.
 *
 * Deliberately a separate surface from AlertsContent.tsx's roster-scoped
 * feed (same as the Streamlit/mobile split) and from Dashboard's own
 * 3-tile news digest — neither of those changes here.
 *
 * Navigation note: Streamlit needed modules.interaction_contract.
 * TAP_DELEGATION_JS to resolve "tap the chip vs. tap the article link"
 * because its whole card (including the chip) is one block of injected
 * HTML with no native DOM event model. The identity chip (NewsIdentityRow)
 * opens the shared PlayerQuickView modal via PlayerIdentityTrigger, which
 * is a real <button> — that can't nest inside the card's own wrapping <a>
 * (hasLink case, invalid HTML), so NewsCard below uses the standard
 * "stretched link" layout instead: the card's own <a>/<div> is an
 * absolutely-positioned full-cover sibling with no z-index, and the chip
 * gets `relative z-10` so it paints above that overlay and wins its own
 * taps (PlayerIdentityTrigger's own stopPropagation keeps the card's click
 * from also firing).
 */

function NewsIdentityRow({ identity }: { identity: NewsPlayerIdentity }) {
  const row = (
    <>
      <PlayerAvatar playerId={identity.matched_player_id} name={identity.matched_player} position={identity.matched_player_position} team={identity.matched_player_team} size={36} />
      <span className="flex flex-col min-w-0">
        <span className="text-sm font-bold break-words" style={{ color: "var(--color-text-primary)" }}>
          {identity.matched_player}
        </span>
        <span className="flex items-center gap-1.5">
          <PositionBadge position={identity.matched_player_position} />
          {identity.matched_player_team ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {identity.matched_player_team}
            </span>
          ) : null}
        </span>
      </span>
    </>
  );
  if (!identity.matched_player_id) {
    return <div className="flex items-center gap-2">{row}</div>;
  }
  return (
    <PlayerIdentityTrigger
      identity={{
        player_id: identity.matched_player_id,
        name: identity.matched_player,
        position: identity.matched_player_position,
        team: identity.matched_player_team,
        sourceLabel: "News",
      }}
      className="flex items-center gap-2 relative z-10 tap-link"
    >
      {row}
    </PlayerIdentityTrigger>
  );
}

function NewsIdentity({ item }: { item: NewsItem }) {
  if (item.matched_players && item.matched_players.length === 2) {
    return (
      <div className="flex flex-col gap-1 mt-1">
        {item.matched_players.map((identity, index) => (
          <NewsIdentityRow key={identity.matched_player_id ?? index} identity={identity} />
        ))}
      </div>
    );
  }
  if (item.matched_player) {
    return (
      <div className="mt-1">
        <NewsIdentityRow
          identity={{
            matched_player: item.matched_player,
            matched_player_id: item.matched_player_id ?? null,
            matched_player_position: item.matched_player_position,
            matched_player_team: item.matched_player_team,
          }}
        />
      </div>
    );
  }
  return null;
}

/** Exported for the full profile's News tab (one card for every news list). */
export function NewsCard({
  item,
  showEventTag = false,
  hero = false,
}: {
  item: NewsItem;
  showEventTag?: boolean;
  /** The first story of a bucket: a raised accent card with a larger headline. */
  hero?: boolean;
}) {
  const time = relativeTime(item.published_ts);
  const hasLink = Boolean(item.link);

  const body = (
    <>
      <div className="flex items-center gap-2 flex-wrap">
        {time ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {time}
          </span>
        ) : null}
        {item.source ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {item.source}
          </span>
        ) : null}
        {showEventTag && item.event_type ? (
          <EventTypePill
            eventType={item.event_type}
            label={eventTypeLabel(item.event_type)}
            color={eventTypeColorVar(item.event_type)}
            testId="news-event-tag"
          />
        ) : null}
        {item.speculative ? (
          <span className="text-xs font-bold" style={{ color: "var(--color-warning)" }}>
            Unconfirmed
          </span>
        ) : null}
        <span className="flex-1" />
        {hasLink ? (
          <span style={{ color: "var(--color-text-muted)" }} aria-hidden="true">
            <Icon name="arrow-right" size="md" />
          </span>
        ) : null}
      </div>

      <NewsIdentity item={item} />

      <p className={`${hero ? "text-base" : "text-sm"} font-bold mt-1`} style={{ color: "var(--color-text-primary)" }}>
        {item.title}
      </p>

      {item.also_reported_by && item.also_reported_by.length > 0 ? (
        <p className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }} data-testid="news-also-reported">
          Also reported by {item.also_reported_by.map((other) => other.source).filter(Boolean).join(", ")}
        </p>
      ) : null}

      {item.summary ? (
        <p className="text-sm mt-1" style={{ font: "var(--type-caption-emphasis)", color: "var(--color-text-secondary)" }}>
          {item.summary}
        </p>
      ) : null}
    </>
  );

  const rowStyle = { borderBottom: "var(--border-width-default) solid var(--color-border)" } as const;

  const link = hasLink ? (
    <a
      href={item.link ?? "#"}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={item.title ?? "Open article"}
      className="absolute inset-0"
    />
  ) : null;

  if (hero) {
    return (
      <AccentCard accent={eventTypeColorVar(item.event_type)} className="relative">
        {body}
        {link}
      </AccentCard>
    );
  }

  if (hasLink) {
    return (
      <div className="relative block py-3" style={rowStyle}>
        {body}
        {link}
      </div>
    );
  }

  return (
    <div className="block py-3" style={rowStyle}>
      {body}
    </div>
  );
}

function FeedSections({ items }: { items: NewsItem[] }) {
  const sections = groupNewsByDate(items);
  return (
    <div className="flex flex-col gap-6">
      {sections.map((section) => (
        <section key={section.bucket} className="flex flex-col gap-4">
          <h2
            className=" font-bold text-xs"
            style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}
          >
            {section.bucket}
          </h2>
          {section.groups.map((group, index) => {
            const accent = eventTypeColorVar(group.eventType);
            return (
              <div key={`${group.eventType ?? "other"}-${index}`} className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <EventTypePill eventType={group.eventType} label={newsEventLabel(group.eventType)} color={accent} />
                </div>
                {index === 0 ? <NewsCard item={group.items[0]} hero /> : null}
                {group.items.length > (index === 0 ? 1 : 0) ? (
                  <Surface padding="none" className="px-3">
                    {group.items.slice(index === 0 ? 1 : 0).map((item, itemIndex) => (
                      <NewsCard key={item.link ?? `${item.title ?? "item"}-${itemIndex}`} item={item} />
                    ))}
                  </Surface>
                ) : null}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/**
 * `alerts` is the account's league alerts (the roster-matched feed): undefined while unknown or when there is no league,
 * so the page stays the league-wide feed with the roster digest on top only when real roster news exists. Without
 * `playerName` the page is the roster-first digest (components/NewsDigest.tsx); with it, the one-player list.
 */
export function NewsContent({
  data,
  playerName,
  alerts,
  tab = "nfl",
  onTabChange,
  leagueTab = null,
  allNewsHref = "/news",
  alertsFailed = false,
  onRetryAlerts,
}: {
  data: NewsResponse;
  playerName?: string | null;
  alerts?: AlertsResponse | null;
  /** News is one destination with two tabs: the NFL feed and My League (the weekly recap, formerly League Recaps). */
  tab?: NewsTab;
  onTabChange?: (tab: NewsTab) => void;
  /** The My League body (components/NewsLeagueTab.tsx); the host page owns the league and its fetch. */
  leagueTab?: ReactNode;
  /** Where "All news" goes from a one-player list: News with the league still carried. */
  allNewsHref?: string;
  /** The roster-alerts read failed (the host page owns it): the digest says so with Retry instead of an empty "no news". */
  alertsFailed?: boolean;
  onRetryAlerts?: () => void;
}) {
  const [filter, setFilter] = useState<NewsFilterKey>("all");
  const section = (
    <SegmentedControl<NewsTab>
      active={tab}
      options={[
        { key: "nfl", label: NEWS_COPY.sectionNfl },
        { key: "league", label: NEWS_COPY.sectionLeague },
      ]}
      onChange={(value) => onTabChange?.(parseNewsTab(value))}
      ariaLabel="News section"
      testId="news-section-select"
    />
  );
  const sections = groupNewsByDate(data.items);
  const emptyCopy = (
    <EmptyState
      title={playerName ? "No recent news for this player." : data.status?.state === "warming_up" ? "News is warming up." : "No news right now."}
      subtitle={data.status?.message || "Check back later for injury, role, transaction, and off-field updates."}
    />
  );

  return (
    <main className="page-shell page-shell-desk">
      <PageTitle page={playerName ? `News: ${playerName}` : "News"} hideHeading={!playerName} />
      {playerName ? (
        <header className="flex flex-col gap-1">
          <p className="text-sm font-bold">News: {playerName}</p>
          <div>
            <ButtonLink href={allNewsHref} variant="ghost" data-testid="news-all">
              All news
            </ButtonLink>
          </div>
        </header>
      ) : (
        // The same header row on both tabs (title left, NFL / My league switch right), so the switch never changes place when the tab does.
        // The News type select sits with the feed (components/NewsDigest.tsx), under the roster strip.
        <header className="flex items-center gap-3" data-testid="news-controls">
          <div className="min-w-0 flex-1">
            <LargeTitle>{NEWS_COPY.title}</LargeTitle>
          </div>
          <div className="w-[13rem] shrink-0 max-[359px]:w-[11.5rem]">{section}</div>
        </header>
      )}

      {!playerName && tab === "league" ? (
        leagueTab
      ) : playerName ? (
        sections.length === 0 ? emptyCopy : <div className="desk-prose"><FeedSections items={data.items} /></div>
      ) : (
        <NewsDigest
          alerts={(alerts?.items ?? []).filter((item) => !item.sim_screen)}
          general={data.items}
          reasonNote={alerts && alerts.items.length === 0 ? alertsReasonMessage(alerts.reason) : null}
          alertsFailed={alertsFailed}
          onRetryAlerts={onRetryAlerts}
          hideQuietNote={sections.length === 0}
          filter={filter}
          filterControl={
            <FilterSheet
              title="Show"
              groups={[{ id: "filter", label: "News type", anyValue: "all", options: NEWS_FILTERS.map((f) => ({ value: f.key, label: f.label })) }]}
              values={{ filter: filter === "all" ? [] : [filter] }}
              onApply={(next) => setFilter((next.filter?.[0] ?? "all") as NewsFilterKey)}
              showChips={false}
              testId="news-filter"
            />
          }
        />
      )}
      {playerName || tab === "league" || sections.length > 0 || (alerts?.items.length ?? 0) > 0 ? null : emptyCopy}
      {playerName || tab === "league" || (alerts?.items.length ?? 0) > 0 ? null : (
        <div className="flex flex-col gap-2" data-testid="news-next-step">
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            This is the league-wide feed. News on the players you own is in the News row on Today.
          </p>
          <div>
            <LeagueLinkStep step="alerts" label="See news on your players" pickLabel="Pick a league for your alerts" />
          </div>
        </div>
      )}
    </main>
  );
}
