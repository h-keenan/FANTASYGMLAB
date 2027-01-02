"use client";

import { useId, useState, type ReactNode } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { ExpandChevron } from "@/components/ui/ExpandHeader";
import { Surface } from "@/components/ui/Surface";

import { OvrGauge } from "@/components/OvrGauge";
import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { PickTap } from "@/components/ui/PickTap";
import { PickAvatar } from "@/components/PickAvatar";
import { SkeletonTradeCard } from "@/components/Skeleton";
import { AVATAR_BASE_SIZE, type PlayerMode, type PlayerRef } from "@/lib/playerAnatomy";
import { Collapse, PresenceSwap } from "@/components/ui/Presence";
import { Button } from "@/components/Button";
import { TradeResolvedRow } from "@/components/ui/TradeResolvedRow";
import { TRADE_CARD, tradeListRowText, tradeListValue, tradeSideLabels, tradeSideTotal, tradeValueLine, tradeVerdictWords, type TradeKind, type TradeSideLabels } from "@/lib/tradeCard";

export interface TradeCardAsset {
  key: string;
  /** A player renders as a compact player card (avatar included); a pick passes `pickLabel`. */
  player?: PlayerRef;
  pickLabel?: string;
  detail?: string | null;
  /** Desk only: the asset's value, shown as the card's trailing number. */
  value?: number | null;
  /** Replaces the plain number shown for `value` (e.g. a TickNumber that counts up); the meter still reads `value`. */
  valueNode?: ReactNode;
  /** Desk only: overall rating gauge beside the value. */
  ovr?: number | null;
  /** Overrides the default tap (the shared opener: Desk PQV, or the sim's PQV inside Fantasy Sim). */
  onOpen?: () => void;
  /** A pick: its id (the sim pick sheet) and an override opener. */
  pickId?: string;
  pickDetail?: string | null;
  onOpenPick?: () => void;
  /** Opt out of the tap, with the reason (a picker row that selects). */
  nonInteractive?: string;
  /** Extra line under the card in the builder's sides (an injury timing chip). */
  footer?: ReactNode;
}

/** One asset as a compact player card (avatar included, tap opens the sheet) or a pick row with the round pick avatar. Shared by the trade card and the builder. */
export function TradeAssetCard({ asset: a, mode, stacked = false, row = false }: { asset: TradeCardAsset; mode: PlayerMode; /** The module 3 row the trade card uses: photo 44, full name, 64 high, the value at the right. */ row?: boolean; /** Narrow two-column sides: name / pick label on one line, badge or detail left and ring + value right-aligned on the next. */ stacked?: boolean }) {
  if (a.player) {
    return (
      <CompactPlayerCard
        player={a.player}
        shortName={!row}
        stacked={stacked}
        compact={!row}
        onOpen={a.onOpen}
        nonInteractive={a.nonInteractive}
        detail={a.detail}
        trailing={
          mode === "desk" && (a.value != null || (a.ovr != null && !row)) ? (
            <span className="inline-flex items-center gap-1.5">
              {a.ovr != null && !row ? <OvrGauge rating={a.ovr} size="sm" /> : null}
              {a.value != null ? (a.valueNode ?? Math.round(a.value).toLocaleString()) : null}
            </span>
          ) : undefined
        }
      />
    );
  }
  const value = mode === "desk" && a.value != null ? Math.round(a.value).toLocaleString() : null;
  if (row) {
    return (
      <PickTap label={a.pickLabel ?? ""} id={a.pickId} detail={a.pickDetail} onOpen={a.onOpenPick} nonInteractive={a.nonInteractive}>
        <div className="flex min-w-0 items-center gap-3" style={{ minHeight: TRADE_CARD.rowMin }} data-testid="trade-pick-row">
          <span className="shrink-0"><PickAvatar label={a.pickLabel} size={TRADE_CARD.photo} /></span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-body-lg font-semibold [overflow-wrap:anywhere]">{a.pickLabel}</span>
            <span className="text-label leading-4" style={{ color: "var(--color-text-secondary)" }}>{a.pickDetail || "Draft pick"}</span>
          </span>
          {value ? <span className="ml-auto shrink-0 font-bold tabular-nums" style={{ fontSize: "var(--text-title-sm)" }}>{value}</span> : null}
        </div>
      </PickTap>
    );
  }
  return (
    <PickTap label={a.pickLabel ?? ""} id={a.pickId} detail={a.pickDetail} onOpen={a.onOpenPick} nonInteractive={a.nonInteractive}>
      {stacked ? (
        <div className="flex min-w-0 flex-col gap-0.5 py-0.5 text-sm font-bold" data-testid="trade-pick-row">
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0"><PickAvatar label={a.pickLabel} size={AVATAR_BASE_SIZE.row} /></span>
            <span className="min-w-0 flex-1 whitespace-nowrap">{a.pickLabel}</span>
          </span>
          <span className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 flex-1 truncate text-xs font-normal" style={{ color: "var(--color-text-secondary)" }}>{a.pickDetail}</span>
            {value ? <span className="ml-auto shrink-0 font-extrabold tabular-nums">{value}</span> : null}
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-sm font-bold" style={{ minHeight: 44 }} data-testid="trade-pick-row">
          <span className="shrink-0"><PickAvatar label={a.pickLabel} size={AVATAR_BASE_SIZE.row} /></span>
          <span className="min-w-0 flex-1 [overflow-wrap:normal]">
            <span className="whitespace-nowrap">{a.pickLabel}</span>
            {a.pickDetail ? <span className="block truncate text-xs font-normal" style={{ color: "var(--color-text-secondary)" }}>{a.pickDetail}</span> : null}
          </span>
          {value ? <span className="tabular-nums">{value}</span> : null}
        </div>
      )}
    </PickTap>
  );
}

const VALUE_COLOR = { positive: "var(--color-success)", neutral: "var(--color-text-secondary)", muted: "var(--color-text-muted)" } as const;

/** One side of a deal: the label (green for what you get) with its total at the right, then the module 3 rows. Used by the card, and by every place that shows the two sides without a verdict. */
export function TradeSide({ label, assets, mode = "desk", tone, emptyText = "None selected" }: { label: string; assets: TradeCardAsset[]; mode?: PlayerMode; tone: "get" | "send"; emptyText?: string }) {
  const total = mode === "desk" ? tradeSideTotal(assets.map((a) => a.value)) : null;
  const color = tone === "get" ? "var(--color-success)" : "var(--color-text-secondary)";
  return (
    <div className="flex min-w-0 flex-col" data-testid={`trade-side-${label.toLowerCase().replace(/\s+/g, "-")}`} data-side={tone}>
      <div className="flex items-baseline justify-between gap-3" style={{ minHeight: 28 }}>
        <span className="text-body font-semibold" style={{ color }}>{label}</span>
        {total ? <span className="text-body font-semibold tabular-nums" style={{ color }} data-testid="trade-side-total">{total}</span> : null}
      </div>
      {assets.length === 0 ? <span className="py-2 text-label" style={{ color: "var(--color-text-muted)" }}>{emptyText}</span> : null}
      {assets.map((a, i) => (
        <div key={a.key} style={i > 0 ? { borderTop: "var(--border-width-default) solid var(--color-border)" } : undefined}>
          <TradeAssetCard asset={a} mode={mode} row />
          {a.footer ? <div className="pb-2">{a.footer}</div> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * THE trade card (twin of mobile/src/components/TradeCard.tsx; facts in lib/tradeCard.ts). Every place that draws one deal uses it: a
 * trade idea, an offer, a Fantasy Sim offer (solo and friends leagues), a counter, a past trade. Top: the other team (`partner`, the
 * caller's own tap target for the team sheet) and one muted line. Title: the verdict in words (22px, from the server's band only), under
 * it "+400 value for you" (green) or "-60 value for you" (muted, never red) or "Even value"; a missing number leaves the line out.
 * Then "You get" first with its total, "You send" under it, the plain reason, one quiet note (confidence, caution), the buttons
 * the page has (`actions`, 44px) and "Details" when the page has more to show. No bars, no scale, no colour stripe.
 * `bare` drops the glass surface for a card inside another one (an idea opened inside a list).
 */
export function TradeCard({
  partner,
  partnerLine,
  title,
  verdict,
  kind = "idea",
  net,
  get,
  send,
  labels,
  mode = "desk",
  reason,
  note,
  actions,
  children,
  defaultOpen = false,
  detailsLabel = "Details",
  testId = "trade-card",
  bare = false,
  resolved,
}: {
  partner?: ReactNode;
  /** One muted line under the team name (record and need, or when an offer ends). Only when the data exists. */
  partnerLine?: string | null;
  /** The words of the title when the page has its own ("Their counter"); otherwise the verdict band is put into words. */
  title?: string | null;
  /** The server's band or verdict label. */
  verdict?: string | null;
  kind?: TradeKind;
  /** The server's net value for the deal (positive = you win). Null or missing: no value line. */
  net?: number | null;
  get: TradeCardAsset[];
  send: TradeCardAsset[];
  /** Side labels; "You get" and "You send" unless the deal is between two other teams. */
  labels?: TradeSideLabels;
  mode?: PlayerMode;
  reason?: ReactNode;
  /** One quiet line (confidence, a caution). */
  note?: string | null;
  /** The buttons of the page (share, accept, counter). The card adds "Details" beside them when it has children. */
  actions?: ReactNode;
  /** The details shown under "Details". */
  children?: ReactNode;
  defaultOpen?: boolean;
  detailsLabel?: string;
  testId?: string;
  bare?: boolean;
  /** The card was answered (accepted / declined): it collapses into one `TradeResolvedRow`. */
  resolved?: { kind: "accepted" | "declined"; label: string } | null;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const words = title ?? tradeVerdictWords(verdict, kind);
  const value = tradeValueLine(net);
  const side = labels ?? tradeSideLabels();
  const hasBody = children != null && children !== false;
  const inner = (
    <PresenceSwap swapKey={resolved ? "resolved" : "open"} className="flex min-w-0 flex-col gap-3">
      {resolved ? <TradeResolvedRow kind={resolved.kind} label={resolved.label} /> : <>
      {partner || partnerLine ? (
        <div className="flex min-w-0 flex-col gap-0.5" data-testid="trade-card-partner">
          {partner ? <div className="min-w-0 text-body font-semibold [overflow-wrap:anywhere]">{partner}</div> : null}
          {partnerLine ? <span className="text-label" style={{ color: "var(--color-text-muted)" }} data-testid="trade-card-meta">{partnerLine}</span> : null}
        </div>
      ) : null}
      {words || value ? (
        <div className="flex min-w-0 flex-col gap-0.5">
          {words ? <h3 className="m-0 font-bold [overflow-wrap:break-word]" style={{ fontSize: TRADE_CARD.title, lineHeight: 1.2, color: "var(--color-text-primary)" }} data-testid="trade-card-title">{words}</h3> : null}
          {value ? <span className="text-body font-semibold tabular-nums" style={{ color: VALUE_COLOR[value.tone] }} data-testid="trade-card-value" data-tone={value.tone}>{value.text}</span> : null}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col gap-1">
        {/* A deal between other teams has no "yours": both labels are neutral. */}
        <TradeSide label={side.get} assets={get} mode={mode} tone={labels ? "send" : "get"} />
        <TradeSide label={side.send} assets={send} mode={mode} tone="send" />
      </div>
      {reason ? <div className="text-body" style={{ color: "var(--color-text-primary)" }} data-testid="trade-card-reason">{reason}</div> : null}
      {note ? <p className="m-0 text-label" style={{ color: "var(--color-text-muted)" }} data-testid="trade-card-note">{note}</p> : null}
      {actions || hasBody ? (
        <div className="flex flex-wrap items-center gap-2" data-testid="trade-card-actions">
          {actions}
          {hasBody ? (
            <Button variant="secondary" size="sm" className="flex-1" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((v) => !v)}>
              {open ? "Hide details" : detailsLabel}
            </Button>
          ) : null}
        </div>
      ) : null}
      {hasBody ? (
        <Collapse open={open} id={bodyId}>
          <div className="flex flex-col gap-3">{children}</div>
        </Collapse>
      ) : null}
      </>}
    </PresenceSwap>
  );
  if (bare) return <div className="min-w-0" data-testid={testId}>{inner}</div>;
  return (
    <Surface padding="lg" testId={testId} className="min-w-0">
      {inner}
    </Surface>
  );
}

export interface TradeListItem {
  key: string;
  /** The main player you get: his photo leads the row. A pick (`pickLabel`) leads with the round badge. */
  lead: PlayerRef | null;
  pickLabel?: string | null;
  get: readonly (string | null | undefined)[];
  send: readonly (string | null | undefined)[];
  /** The other team's name. */
  team?: string | null;
  net: number | null | undefined;
  /** The full card, shown in place under the row when it is tapped. */
  card: ReactNode;
  /** A note that stays visible under the row (a finder's "We added 2028 Round 3"). */
  below?: ReactNode;
  defaultOpen?: boolean;
}

function TradeListRow({ item, bordered }: { item: TradeListItem; bordered: boolean }) {
  const [open, setOpen] = useState(Boolean(item.defaultOpen));
  const bodyId = useId();
  const text = tradeListRowText(item.get, item.send);
  const value = tradeListValue(item.net);
  return (
    <li data-testid="trade-list-row" className="min-w-0" style={bordered ? { borderTop: "var(--border-width-default) solid var(--color-border)" } : undefined}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full min-w-0 items-center gap-3 py-2 text-left max-[359px]:flex-wrap max-[359px]:gap-y-0"
        style={{ minHeight: TRADE_CARD.rowMin, background: "none", border: 0, color: "inherit" }}
      >
        {item.lead ? (
          <PlayerAvatar playerId={item.lead.id ?? undefined} tier={item.lead.tier ?? undefined} name={item.lead.name} position={item.lead.position} team={item.lead.team} size={TRADE_CARD.listPhoto} />
        ) : (
          <PickAvatar label={item.pickLabel ?? undefined} size={TRADE_CARD.listPhoto} />
        )}
        <span className="flex min-w-0 flex-1 flex-col max-[359px]:min-w-[8rem]">
          {text.get ? <span className="text-body-lg font-semibold [overflow-wrap:anywhere]" data-testid="trade-list-get">{text.get}</span> : null}
          {text.send && !open ? <span className="text-label leading-4 [overflow-wrap:anywhere]" style={{ color: "var(--color-text-secondary)" }} data-testid="trade-list-send">{text.send}</span> : null}
          {item.team && !open ? <span className="text-label leading-4 [overflow-wrap:anywhere]" style={{ color: "var(--color-text-muted)" }}>{item.team}</span> : null}
        </span>
        {value ? (
          <span className="flex shrink-0 flex-col items-end leading-tight max-[359px]:ml-[60px] max-[359px]:flex-row max-[359px]:items-baseline max-[359px]:gap-1.5" data-testid="trade-list-value" data-tone={value.tone}>
            <span className="text-body-lg font-semibold tabular-nums" style={{ color: VALUE_COLOR[value.tone] }}>{value.text}</span>
            <span className="text-label" style={{ color: "var(--color-text-muted)" }}>value</span>
          </span>
        ) : null}
        <ExpandChevron open={open} />
      </button>
      {item.below ? <div className="pb-2" style={{ paddingLeft: TRADE_CARD.listPhoto + 12 }}>{item.below}</div> : null}
      <Collapse open={open} id={bodyId}>
        <div className="pb-3 pt-1">{item.card}</div>
      </Collapse>
    </li>
  );
}

/** A list of deals (More ideas, All trades, finder results) as ONE glass card of rows. A tap opens the full `TradeCard` in place under the row. */
export function TradeListCard({ items, testId = "trade-list" }: { items: TradeListItem[]; testId?: string }) {
  if (items.length === 0) return null;
  return (
    <Surface padding="md" testId={testId} className="min-w-0">
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((item, i) => (
          <TradeListRow key={item.key} item={item} bordered={i > 0} />
        ))}
      </ul>
    </Surface>
  );
}

/** The loading silhouette of a `TradeCompactCard` (title, give and get avatar rows, meter). */
export function TradeCompactCardSkeleton({ assets = 2 }: { assets?: number }) {
  return <SkeletonTradeCard assets={assets} />;
}
