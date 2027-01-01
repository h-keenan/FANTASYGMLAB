"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { ExchangePair, ExchangeSide } from "@/components/TradeAssetExchange";
import { ToneBadge } from "@/components/ToneBadge";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import type { SharedCommunityTrade } from "@/lib/api";
import {
  formatCommunityTradeDate,
  sharedTradeGradeColor,
  toSharedTradeAssets,
} from "@/lib/communityTradesPresentation";
import { EmptyState } from "@/components/EmptyState";
import { ReactionRow } from "@/components/ReactionRow";
import { COMMUNITY_REACT_FAILED, COMMUNITY_REPORT_FAILED } from "@/lib/communityTrades";

/** Reaction buttons under each shared trade: the emoji to show and the tap handler (the page applies it optimistically). */
export interface SharedReactions {
  emoji: string[];
  onReact: (tradeId: string, emoji: string) => void;
}

function SharedTradeCard({
  trade,
  onDelete,
  onReport,
  failed,
  sending,
  reactions,
}: {
  trade: SharedCommunityTrade;
  onDelete: (id: string) => void | boolean | Promise<unknown>;
  onReport: (id: string) => void;
  failed: boolean;
  sending: boolean;
  reactions?: SharedReactions;
}) {
  const date = formatCommunityTradeDate(trade.created_at);
  const color = sharedTradeGradeColor(trade.grade);
  return (
    <article className="glass-surface flex flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col min-w-0">
          <h3 style={{ font: "var(--font-card-title)" }}>{trade.display_name}</h3>
          {date ? (
            <span className="text-xs mt-1" style={{ color: "var(--color-text-muted)" }}>
              {date}
            </span>
          ) : null}
        </div>
        <ToneBadge label={trade.band || trade.grade} color={color} size="xs" />
      </div>
      {trade.why ? (
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {trade.why}
        </p>
      ) : null}
      <ExchangePair>
        <ExchangeSide label="Sent" dotColor="var(--color-text-muted)" assets={toSharedTradeAssets(trade.send)} />
        <ExchangeSide label="Received" dotColor="var(--color-success)" assets={toSharedTradeAssets(trade.receive)} />
      </ExchangePair>
      {!trade.mine && failed ? (
        <p className="text-sm" role="status" style={{ color: "var(--color-text-secondary)" }}>
          {COMMUNITY_REPORT_FAILED}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-3" data-testid="shared-trade-actions">
        {reactions ? (
          <div className="min-w-0">
            <ReactionRow
              emoji={reactions.emoji}
              reactions={trade.reactions ?? {}}
              myReactions={trade.my_reactions ?? []}
              onReact={(emoji) => reactions.onReact(trade.id, emoji)}
            />
          </div>
        ) : null}
        <div className="ml-auto shrink-0">
        {trade.mine ? (
          <ConfirmInPlace
            variant="row"
            mode="ask"
            size="sm"
            label="Delete"
            prompt="Delete this shared trade?"
            confirmLabel="Delete"
            errorText="Could not delete it. Try again."
            onConfirm={async () => {
              const result = await onDelete(trade.id);
              return result === false ? false : undefined;
            }}
          />
        ) : (
          <Button variant="ghost" size="sm" disabled={sending} onClick={() => onReport(trade.id)}>
            Report
          </Button>
        )}
        </div>
      </div>
    </article>
  );
}

/**
 * Opt-in shared trades. Renders nothing when the feature is unavailable
 * (storage not set up) or there is nothing to show.
 */
export function SharedTradesFeed({
  available,
  trades,
  onDelete,
  onReport,
  reactions,
  reactError = false,
}: {
  available: boolean;
  trades: SharedCommunityTrade[];
  onDelete: (id: string) => void | boolean | Promise<unknown>;
  /** Resolves false when the server did not take the report: the trade then stays, with a notice. */
  onReport: (id: string) => void | boolean | Promise<unknown>;
  /** Omit (or pass no emoji) to show no reaction buttons. */
  reactions?: SharedReactions;
  /** A reaction did not save and was undone: say so once, plainly. */
  reactError?: boolean;
}) {
  const [reported, setReported] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  if (!available) return null;

  // Hide the trade only once the server has taken the report; a failed one stays on the card with a plain notice.
  const report = async (id: string) => {
    if (sending.has(id)) return;
    setSending((prev) => new Set(prev).add(id));
    setFailed((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    let ok = false;
    try {
      ok = (await onReport(id)) !== false;
    } catch {
      ok = false;
    }
    setSending((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    if (ok) setReported((prev) => new Set(prev).add(id));
    else setFailed((prev) => new Set(prev).add(id));
  };

  const visible = trades.filter((trade) => !reported.has(trade.id));
  return (
    <section className="desk-grid flex flex-col gap-3" aria-label="Shared trades">
      <h2 className="desk-span" style={{ font: "var(--font-card-title)" }}>Shared by users</h2>
      {reactError ? (
        <p className="desk-span text-sm" role="status" style={{ color: "var(--color-text-secondary)" }}>
          {COMMUNITY_REACT_FAILED}
        </p>
      ) : null}
      {visible.length === 0 ? (
        <div className="desk-span">
          <EmptyState compact title="Nothing shared yet." />
        </div>
      ) : (
        visible.map((trade) => (
          <SharedTradeCard
            key={trade.id}
            trade={trade}
            onDelete={onDelete}
            onReport={(id) => void report(id)}
            failed={failed.has(trade.id)}
            sending={sending.has(trade.id)}
            reactions={reactions && reactions.emoji.length > 0 ? reactions : undefined}
          />
        ))
      )}
    </section>
  );
}
