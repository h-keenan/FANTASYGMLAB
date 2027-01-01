"use client";

import { DeskGrid } from "@/components/ui/DeskColumns";
import { PageTitle } from "@/components/PageTitle";
import { EmptyState } from "@/components/EmptyState";
import { ModuleErrorBoundary } from "@/components/ModuleErrorBoundary";
import { LeagueLinkStep } from "@/components/LeagueLinkStep";
import { useState } from "react";

import type { CommunityTradeItem } from "@/lib/api";
import { ExchangeSide } from "@/components/TradeAssetExchange";
import { VerdictCallout } from "@/components/VerdictCallout";
import {
  COMMUNITY_EDGE_LEFT,
  COMMUNITY_EDGE_RIGHT,
  COMMUNITY_EMPTY_SUBTITLE,
  COMMUNITY_EMPTY_TITLE,
  COMMUNITY_FEED_INFO,
  COMMUNITY_REACT_FAILED,
  COMMUNITY_SIDE_RECEIVED,
  COMMUNITY_SIDE_SENT,
  COMMUNITY_TRADE_HEADLINE,
} from "@/lib/communityTrades";
import { toCommunityTradeAssets, formatCommunityTradeDate } from "@/lib/communityTradesPresentation";
import { verdictDetailText, verdictToneColorVar } from "@/lib/tradeHistoryPresentation";
import { ValuesCredit } from "@/components/ValuesCredit";
import { ReactionRow } from "@/components/ReactionRow";
import { SharedTradesFeed, type SharedReactions } from "@/components/SharedTradesFeed";
import type { SharedCommunityTrade } from "@/lib/api";
import { Toggle } from "@/components/Toggle";
import { AccentCard } from "@/components/AccentCard";
import { AnonymousTeamPair, NetEdgeBar } from "@/components/TradeOutcomeHeader";
import { CHANGE_NOT_SAVED } from "@/lib/changeNotSaved";

/**
 * Social/community layer (docs/roadmap.md), coridian_ 2026-10-19: an
 * anonymized feed of real confirmed trades pulled across ALL users' real
 * leagues — never real team/user identity, always "Team A"/"Team B". See
 * modules/community_trades.py's module docstring for the full
 * anonymization design this renders; this component never receives
 * anything identity-adjacent in the first place (no user_id/league_id/
 * partner_team_name field exists anywhere on CommunityTradeItem).
 *
 * "Interesting" reuses modules.trade_outcome_results' existing verdict/
 * confidence computation (worked_out/didnt_pan_out at "high" confidence) —
 * the exact same badge/detail-text presentation Trade History
 * (TradeHistoryContent.tsx) already uses, imported directly rather than
 * duplicated.
 *
 * Reactions are emoji-only, a fixed small set, no comments/replies —
 * deliberately so this feature needs no moderation layer. No existing
 * emoji-reaction UI precedent existed when this was built, so ReactionRow
 * is a minimal "tap to react, see a count" row; SharedTradesFeed reuses it.
 */

function CommunityTradeCard({
  item,
  reactionEmoji,
  onReact,
}: {
  item: CommunityTradeItem;
  reactionEmoji: string[];
  onReact: (outcomeId: string, emoji: string, active: boolean) => void;
}) {
  const date = formatCommunityTradeDate(item.occurred_at);
  const detailText = verdictDetailText({
    status: "ready",
    reason: "",
    verdict: item.verdict,
    verdict_label: item.verdict_label,
    confidence: item.confidence,
    days_since_trade: null,
    production: item.production,
    value: item.value,
  });

  const accent = "var(--color-text-secondary)"; // one calm stripe: the verdict lives on a chip, never red
  const netPct = item.value?.net_delta_pct ?? null;

  return (
    <AccentCard accent={accent} className="gap-2">
      <div className="flex items-start gap-3">
        <AnonymousTeamPair color={accent} />
        <div className="flex flex-col min-w-0">
          <h3 style={{ font: "var(--font-card-title)" }}>{COMMUNITY_TRADE_HEADLINE}</h3>
          {date ? (
            <span className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
              {date}
            </span>
          ) : null}
        </div>
      </div>

      <VerdictCallout color={accent} label={item.verdict_label} detail={detailText} />
      {netPct !== null ? (
        <NetEdgeBar
          netPct={netPct}
          label={
            <>
              <span>{COMMUNITY_EDGE_LEFT}</span>
              <span>{COMMUNITY_EDGE_RIGHT}</span>
            </>
          }
        />
      ) : null}

      <div className="desk-stack grid grid-cols-1 sm:grid-cols-2 gap-4 mt-1">
        <ExchangeSide label={COMMUNITY_SIDE_SENT} dotColor="var(--color-text-muted)" assets={toCommunityTradeAssets(item.send)} />
        <ExchangeSide
          label={COMMUNITY_SIDE_RECEIVED}
          dotColor="var(--color-success)"
          assets={toCommunityTradeAssets(item.receive)}
        />
      </div>

      <div className="pt-1">
        <ReactionRow
          emoji={reactionEmoji}
          reactions={item.reactions}
          myReactions={item.my_reactions}
          onReact={(emoji, active) => onReact(item.id, emoji, active)}
        />
      </div>
    </AccentCard>
  );
}

export function CommunityTradesContent({
  trades,
  reactionEmoji,
  optedOut,
  onReact,
  onToggleOptOut,
  shared,
  reactError = false,
  embedded = false,
}: {
  /** Inside the Social page: no page shell of its own and no second heading. */
  embedded?: boolean;
  trades: CommunityTradeItem[];
  reactionEmoji: string[];
  optedOut: boolean;
  onReact: (outcomeId: string, emoji: string, active: boolean) => void;
  /** A reaction on this feed did not save and was undone: said once, plainly. */
  reactError?: boolean;
  /** Rejects when the change could not be saved (the switch is then already back); the row says so. */
  onToggleOptOut: (nextOptedOut: boolean) => void | Promise<unknown>;
  /** Opt-in shared trades; omitted or available=false hides the section. */
  shared?: {
    available: boolean;
    trades: SharedCommunityTrade[];
    onDelete: (id: string) => void | boolean | Promise<unknown>;
    onReport: (id: string) => void | boolean | Promise<unknown>;
    /** Reaction buttons under each shared trade; omitted until the server says reactions are available. */
    reactions?: SharedReactions;
    reactError?: boolean;
  };
}) {
  const [togglingOptOut, setTogglingOptOut] = useState(false);
  const [optOutNotSaved, setOptOutNotSaved] = useState(false);

  const Shell = embedded ? "div" : "main";
  return (
    <Shell className={embedded ? "flex flex-col gap-4" : "page-shell page-shell-desk"}>
      <header className="flex flex-col gap-2">
        <PageTitle
          page="Community"
          hideHeading={embedded}
          info={
            <p>{COMMUNITY_FEED_INFO}</p>
          }
        />
        <AccentCard accent="var(--color-information)" compact className="mt-1">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 text-xs" style={{ color: "var(--color-text-secondary)" }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0" style={{ color: "var(--color-information)" }}>
              <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
              <path d="M5.5 7V5a2.5 2.5 0 015 0v2" />
            </svg>
            Show my trades in this feed
          </span>
          <Toggle
            label="Show my trades in this feed"
            checked={!optedOut}
            disabled={togglingOptOut}
            stateLabel={optedOut ? "Off" : "On"}
            onChange={(show) => {
              setTogglingOptOut(true);
              setOptOutNotSaved(false);
              Promise.resolve(onToggleOptOut(!show))
                .catch(() => setOptOutNotSaved(true))
                .finally(() => setTogglingOptOut(false));
            }}
          />
        </div>
        {optOutNotSaved ? (
          <p role="status" className="mt-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
            {CHANGE_NOT_SAVED}
          </p>
        ) : null}
        </AccentCard>
      </header>

      {trades.length === 0 ? (
        <EmptyState title={COMMUNITY_EMPTY_TITLE} subtitle={COMMUNITY_EMPTY_SUBTITLE}>
          <div className="mt-2">
            <LeagueLinkStep step="trade-analyzer" label="Analyze a trade of your own" pickLabel="Pick a league to analyze a trade" />
          </div>
        </EmptyState>
      ) : (
        <DeskGrid className="gap-4">
          {trades.map((item) => (
            <ModuleErrorBoundary key={item.id} name="community_trade">
              <CommunityTradeCard item={item} reactionEmoji={reactionEmoji} onReact={onReact} />
            </ModuleErrorBoundary>
          ))}
        </DeskGrid>
      )}
      {reactError ? (
        <p role="status" className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {COMMUNITY_REACT_FAILED}
        </p>
      ) : null}
      {shared ? <SharedTradesFeed {...shared} /> : null}
      <ValuesCredit />
    </Shell>
  );
}
