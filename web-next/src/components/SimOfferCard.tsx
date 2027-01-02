"use client";

import { SimFaceTile } from "@/components/SimHomeParts";
import { SimTeamLink, simToneColor } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { Button } from "@/components/Button";
import { Tag } from "@/components/ui/Tag";
import { TRADES_AI_TAG } from "@/lib/simFriendTrades";
import { Delta } from "@/components/ui/Delta";
import { TradeAssetCard, TradeCard, type TradeCardAsset } from "@/components/ui/TradeCard";
import { tradeJoin } from "@/lib/tradeCard";
import { simScaleAsset } from "@/lib/tradeScale";
import { PlayerBadge } from "@/components/ui/PlayerBadge";
import { simIsPick, simPickShortLabel, simPickViaLine, type SimGamePlayer, type SimInboxItem, type SimPickAsset, type SimTradeAsset } from "@/lib/simGame";
import { simOfferButtonState } from "@/lib/simOfferButtons";
import { simFaceMeta, simOfferChips, simOfferExpiry, simOfferMessage } from "@/lib/simHomeView";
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

/** One sim player or pick as a trade card row (the face, "KC · Proj 14.2", a tap that opens the sim's player sheet). */
export function simTradeCardAsset(p: SimTradeAsset, onOpenPlayer?: (p: SimGamePlayer) => void): TradeCardAsset {
  if (simIsPick(p)) return pickAsset(p);
  const a = simScaleAsset(p);
  return { key: a.key, player: a.player, detail: a.detail, onOpen: onOpenPlayer ? () => onOpenPlayer(p as SimGamePlayer) : undefined };
}

/**
 * One offer in Fantasy Sim, solo and friends leagues (the same component serves both): the shared trade card (components/ui/TradeCard.tsx)
 * with who is asking (crest, name, when it ends), the two sides (you get first), their note and the chips that say what it does to your
 * roster, then Accept / Counter / Decline. The sim shows no hidden value, so there is no verdict and no number.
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
  /** Kept for callers that pass it; the card always shows both sides. */
  defaultOpen?: boolean;
}) {
  // An offer made in a draft ends by itself when a pick in it is used or a player in it moves: Accept and Counter stop, Decline stays to clear it.
  const ended = item.draft != null && !item.draft.open;
  const canAct = canTrade && !ended;
  const btn = { ...simOfferButtonState(busy, busyAction, canAct), ...(ended ? { declineDisabled: busy } : {}) };
  const note = ended ? item.draft?.ended_text : item.draft?.ends_text;
  const chips = simOfferChips(item, me, partner);
  const quote = simOfferMessage(item);
  // A person's team has no AI persona: only an AI team (or a solo game's team) shows one.
  const meta = partner && item.from.is_ai !== false ? [partner.persona.label, partner.record ? `#${partner.power_rank}` : null].filter(Boolean).join(" \u00b7 ") : null;
  const line = tradeJoin([item.draft ? null : simOfferExpiry(item.expires_week, week), meta], " \u00b7 ");
  return (
    <div data-testid="sim-offer-card">
      <TradeCard
        testId="sim-offer-trade"
        mode="sim"
        kind="offer"
        partner={
          <span className="flex items-center gap-3">
            <SimTeamLink teamId={item.from.team_id} name={item.from.name} size="card" hideName />
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="break-words">{item.from.name}</span>
              {item.from.is_ai ? <Tag label={TRADES_AI_TAG} /> : null}
              {item.kind === "counter" ? <Tag label="Counter offer" tone="accent" /> : null}
              {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
            </span>
          </span>
        }
        partnerLine={line}
        get={item.you_get.map((a) => simTradeCardAsset(a, onOpenPlayer))}
        send={item.you_give.map((a) => simTradeCardAsset(a, onOpenPlayer))}
        reason={
          quote || chips.length > 0 || roomSpots > 0 || (!canTrade && closedReason) || note ? (
            <span className="flex flex-col gap-2">
              {quote ? <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{`\u201c${quote}\u201d`}</span> : null}
              {chips.length > 0 ? (
                <span className="flex flex-wrap items-center gap-1.5" data-testid="sim-offer-chips">
                  {chips.map((c) =>
                    c.delta !== undefined ? <Delta key="delta" pill value={c.delta} decimals={1} label="proj / game" testId="sim-offer-delta" /> : <ToneBadge key={c.label} label={c.label} color={simToneColor(c.tone)} size="sm" />,
                  )}
                </span>
              ) : null}
              {roomSpots > 0 ? (
                <span className="text-xs font-bold" style={{ color: "var(--color-warning)" }} data-testid="sim-offer-room">
                  {roomSpots === 1 ? "Your roster is full. Accepting means cutting or moving one player." : `Accepting needs ${roomSpots} open roster spots. Cut or move ${roomSpots} players first.`}
                </span>
              ) : null}
              {!canTrade && closedReason ? <span className="text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-offer-closed">{closedReason}</span> : null}
              {note ? <span className="text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-offer-draft-note" role={ended ? "status" : undefined}>{note}</span> : null}
            </span>
          ) : null
        }
        actions={
          <div className="grid w-full grid-cols-3 gap-2">
            <Button size="sm" fullWidth loading={btn.acceptLoading} disabled={btn.acceptDisabled} onClick={() => onRespond(item, "accept")}>Accept</Button>
            <Button size="sm" fullWidth variant="secondary" disabled={btn.counterDisabled} onClick={() => onCounter(item)}>Counter</Button>
            <Button size="sm" fullWidth variant="secondary" loading={btn.declineLoading} disabled={btn.declineDisabled} onClick={() => onRespond(item, "decline")}>Decline</Button>
          </div>
        }
      />
    </div>
  );
}
