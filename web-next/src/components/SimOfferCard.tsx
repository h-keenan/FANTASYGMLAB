"use client";

import { Icon } from "@/components/ui/Icon";
import { SimFaceTile } from "@/components/SimHomeParts";
import { SimTeamLink, simToneColor } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { Button } from "@/components/Button";
import { Tag } from "@/components/ui/Tag";
import { TRADES_AI_TAG } from "@/lib/simFriendTrades";
import { Delta } from "@/components/ui/Delta";
import { TradeAssetCard, type TradeCardAsset } from "@/components/ui/TradeCompactCard";
import { PlayerBadge } from "@/components/ui/PlayerBadge";
import { useId, useState } from "react";
import { Collapse } from "@/components/ui/Presence";
import { ExpandChevron } from "@/components/ui/ExpandHeader";
import { simIsPick, simPickShortLabel, simPickViaLine, type SimGamePlayer, type SimInboxItem, type SimPickAsset, type SimTradeAsset } from "@/lib/simGame";
import { simOfferButtonState } from "@/lib/simOfferButtons";
import { simFaceMeta, simOfferChips, simOfferExpiry, simOfferSideLine } from "@/lib/simHomeView";
import type { SimLeagueRosterTeam } from "@/lib/simGame";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

/** A pick keeps the shared pick row (round pick avatar and label). The label is the short "2027 Round 1 · Early" so it never clips; "via" goes on the detail line. */
function pickAsset(p: SimTradeAsset): TradeCardAsset {
  const pick = p as SimPickAsset;
  return { key: pick.id, pickLabel: simPickShortLabel(pick), pickDetail: simPickViaLine(pick), pickId: pick.id };
}

/** One side of the expanded offer: sized to its content (no stretch), full width so a pick label never clips. */
export function SimOfferSide({ label, tone, assets, onOpenPlayer }: { label: string; tone: "muted" | "success"; assets: SimTradeAsset[]; onOpenPlayer: (p: SimGamePlayer) => void }) {
  const players = assets.filter((a) => !simIsPick(a));
  const picks = assets.filter((a) => simIsPick(a));
  return (
    <div className="flex min-w-0 flex-col gap-2 p-3" style={{ borderRadius: "var(--radius-card, 12px)", background: "var(--color-surface-muted)" }} data-testid={`sim-offer-side-${tone === "success" ? "get" : "give"}`}>
      <span className="text-label font-extrabold " style={{ ...EYEBROW, color: tone === "success" ? "var(--color-success)" : "var(--color-text-muted)" }}>{label}</span>
      {players.length > 0 ? (
        <ul className="flex flex-wrap items-start gap-3">
          {players.map((a) => (
            <li key={a.id} className="flex min-w-0 justify-center">
              <SimFaceTile player={a as SimGamePlayer} size={56} meta={simFaceMeta(a as SimGamePlayer)} onOpen={onOpenPlayer} />
            </li>
          ))}
        </ul>
      ) : null}
      {picks.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {picks.map((a) => (
            <li key={a.id}>
              <TradeAssetCard asset={pickAsset(a)} mode="sim" />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * One AI offer (sim-4): who is asking (crest, manager line, expiry), their note, both sides with player faces, the chips that say
 * what it does to your roster, and Accept / Counter / Decline. Compact by default (one line per side), tap to expand the faces and picks. Replaces the collapsed text row: the face of every player moving is visible.
 */
export function SimOfferCard({
  item,
  week,
  me,
  partner,
  busy,
  busyAction = null,
  canTrade,
  closedReason = null,
  roomSpots = 0,
  onRespond,
  onCounter,
  onOpenPlayer,
  defaultOpen = false,
}: {
  item: SimInboxItem;
  week: number;
  me?: SimLeagueRosterTeam;
  partner?: SimLeagueRosterTeam;
  busy: boolean;
  /** Which button was tapped, so only that one spins; every button is blocked while `busy`. */
  busyAction?: "accept" | "decline" | null;
  canTrade: boolean;
  /** Why trades are closed, shown above the buttons when Accept is disabled for that reason. Leave empty where the page already says it. */
  closedReason?: string | null;
  /** Open roster spots accepting needs and you lack (simOfferRoomSpots): warns here, before Accept, and Accept then asks who to cut. */
  roomSpots?: number;
  onRespond: (item: SimInboxItem, action: "accept" | "decline") => void;
  /** Opens the trade builder pre-filled with this offer (the sim's "Make an offer" tab). */
  onCounter: (item: SimInboxItem) => void;
  onOpenPlayer: (p: SimGamePlayer) => void;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const btn = simOfferButtonState(busy, busyAction, canTrade);
  const chips = simOfferChips(item, me, partner);
  // A person's team has no AI persona: only an AI team (or a solo game's team) shows one.
  const meta = partner && item.from.is_ai !== false ? [partner.persona.label, partner.record ? `#${partner.power_rank}` : null].filter(Boolean).join(" · ") : null;
  return (
    <div className="glass-surface flex flex-col gap-3 p-4" style={{ borderLeft: "var(--border-width-semantic) solid var(--color-accent)" }} data-testid="sim-offer-card">
      <div className="flex items-center gap-3">
        <SimTeamLink teamId={item.from.team_id} name={item.from.name} size="card" hideName />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="break-words text-title-sm font-extrabold">{item.from.name}</span>
            {item.from.is_ai ? <Tag label={TRADES_AI_TAG} /> : null}
            {item.kind === "counter" ? <Tag label="Counter offer" tone="accent" /> : null}
          </span>
          {meta ? <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{meta}</span> : null}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <ToneBadge label={simOfferExpiry(item.expires_week, week)} color="var(--color-warning)" size="sm" />
          {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
        </span>
      </div>
      {item.message ? <p className="text-sm italic" style={{ color: "var(--color-text-secondary)" }}>{`“${item.message}”`}</p> : null}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 text-left"
        style={{ minHeight: "var(--touch-target-min)", borderRadius: "var(--radius-card, 12px)", background: "var(--color-surface-muted)", padding: "var(--space-3, 12px)" }}
        data-testid="sim-offer-toggle"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1 text-body-sm">
          <span data-testid="sim-offer-give-line"><span className="font-bold" style={{ color: "var(--color-text-muted)" }}>Give </span>{simOfferSideLine(item.you_give)}</span>
          <span data-testid="sim-offer-get-line"><span className="font-bold" style={{ color: "var(--color-success)" }}>Get </span>{simOfferSideLine(item.you_get)}</span>
        </span>
        <ExpandChevron open={open} />
      </button>
      <Collapse open={open} id={bodyId} testId="sim-offer-details">
        <div className="flex flex-col gap-2">
          <SimOfferSide label="You give" tone="muted" assets={item.you_give} onOpenPlayer={onOpenPlayer} />
          <span aria-hidden="true" className="flex justify-center text-title" style={{ color: "var(--color-accent)" }}><Icon name="swap" size="lg" /></span>
          <SimOfferSide label="You get" tone="success" assets={item.you_get} onOpenPlayer={onOpenPlayer} />
        </div>
      </Collapse>
      {chips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" data-testid="sim-offer-chips">
          {chips.map((c) =>
            c.delta !== undefined ? <Delta key="delta" pill value={c.delta} decimals={1} label="proj / game" testId="sim-offer-delta" /> : <ToneBadge key={c.label} label={c.label} color={simToneColor(c.tone)} size="sm" />,
          )}
        </div>
      ) : null}
      {roomSpots > 0 ? (
        <p className="text-xs font-bold" style={{ color: "var(--color-warning)" }} data-testid="sim-offer-room">
          {roomSpots === 1 ? "Your roster is full. Accepting means cutting or moving one player." : `Accepting needs ${roomSpots} open roster spots. Cut or move ${roomSpots} players first.`}
        </p>
      ) : null}
      {!canTrade && closedReason ? (
        <p className="text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-offer-closed">{closedReason}</p>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        <Button size="sm" fullWidth loading={btn.acceptLoading} disabled={btn.acceptDisabled} onClick={() => onRespond(item, "accept")}>Accept</Button>
        <Button size="sm" fullWidth variant="secondary" disabled={btn.counterDisabled} onClick={() => onCounter(item)}>Counter</Button>
        <Button size="sm" fullWidth variant="secondary" loading={btn.declineLoading} disabled={btn.declineDisabled} onClick={() => onRespond(item, "decline")}>Decline</Button>
      </div>
      <span className="sr-only">{`Give ${item.you_give.map((a) => a.name).join(", ")}, get ${item.you_get.map((a) => a.name).join(", ")}.`}</span>
    </div>
  );
}
