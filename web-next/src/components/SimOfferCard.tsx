"use client";

import { Icon } from "@/components/ui/Icon";
import { SimFaceTile } from "@/components/SimHomeParts";
import { SimTeamLink, simToneColor } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { Button } from "@/components/Button";
import { Delta } from "@/components/ui/Delta";
import { TradeAssetCard, type TradeCardAsset } from "@/components/ui/TradeCompactCard";
import { simScaleAsset } from "@/lib/tradeScale";
import { PlayerBadge } from "@/components/ui/PlayerBadge";
import { simIsPick, type SimGamePlayer, type SimInboxItem, type SimTradeAsset } from "@/lib/simGame";
import { simFaceMeta, simOfferChips, simOfferExpiry } from "@/lib/simHomeView";
import type { SimLeagueRosterTeam } from "@/lib/simGame";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

/** A pick keeps the shared pick row (round pick avatar and label); players get the big face. */
function pickAsset(p: SimTradeAsset): TradeCardAsset {
  const a = simScaleAsset(p);
  return { key: a.key, player: a.player, pickLabel: a.pickLabel, detail: a.detail, pickId: a.pickLabel ? p.id : undefined };
}

function Side({ label, tone, assets, onOpenPlayer }: { label: string; tone: "muted" | "success"; assets: SimTradeAsset[]; onOpenPlayer: (p: SimGamePlayer) => void }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 p-3" style={{ borderRadius: "var(--radius-card, 12px)", background: "var(--color-surface-muted)" }}>
      <span className="text-label font-extrabold uppercase" style={{ ...EYEBROW, color: tone === "success" ? "var(--color-success)" : "var(--color-text-muted)" }}>{label}</span>
      <ul className="flex w-full flex-col items-center gap-2">
        {assets.map((a) =>
          simIsPick(a) ? (
            <li key={a.id} className="w-full">
              <TradeAssetCard asset={pickAsset(a)} mode="sim" />
            </li>
          ) : (
            <li key={a.id} className="flex min-w-0 justify-center">
              <SimFaceTile player={a as SimGamePlayer} size={56} meta={simFaceMeta(a as SimGamePlayer)} onOpen={onOpenPlayer} />
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

/**
 * One AI offer (sim-4): who is asking (crest, manager line, expiry), their note, both sides with player faces, the chips that say
 * what it does to your roster, and Accept / Decline. Replaces the collapsed text row: the face of every player moving is visible.
 */
export function SimOfferCard({
  item,
  week,
  me,
  partner,
  busy,
  canTrade,
  roomSpots = 0,
  onRespond,
  onOpenPlayer,
}: {
  item: SimInboxItem;
  week: number;
  me?: SimLeagueRosterTeam;
  partner?: SimLeagueRosterTeam;
  busy: boolean;
  canTrade: boolean;
  /** Open roster spots accepting needs and you lack (simOfferRoomSpots): warns here, before Accept, and Accept then asks who to cut. */
  roomSpots?: number;
  onRespond: (item: SimInboxItem, action: "accept" | "decline") => void;
  onOpenPlayer: (p: SimGamePlayer) => void;
}) {
  const chips = simOfferChips(item, me, partner);
  const meta = partner ? [partner.persona.label, partner.record ? `#${partner.power_rank}` : null].filter(Boolean).join(" · ") : null;
  return (
    <div className="glass-surface flex flex-col gap-3 p-4" style={{ borderLeft: "var(--border-width-semantic) solid var(--color-accent)" }} data-testid="sim-offer-card">
      <div className="flex items-center gap-3">
        <SimTeamLink teamId={item.from.team_id} name={item.from.name} size="card" hideName />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="break-words text-title-sm font-extrabold">{item.from.name}</span>
          {meta ? <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{meta}</span> : null}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <ToneBadge label={simOfferExpiry(item.expires_week, week)} color="var(--color-warning)" size="sm" />
          {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
        </span>
      </div>
      {item.message ? <p className="text-sm italic" style={{ color: "var(--color-text-secondary)" }}>{`“${item.message}”`}</p> : null}
      <div className="flex items-stretch gap-2">
        <Side label="You give" tone="muted" assets={item.you_give} onOpenPlayer={onOpenPlayer} />
        <span aria-hidden="true" className="flex items-center text-title" style={{ color: "var(--color-accent)" }}><Icon name="swap" size="lg" /></span>
        <Side label="You get" tone="success" assets={item.you_get} onOpenPlayer={onOpenPlayer} />
      </div>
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
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" fullWidth loading={busy} disabled={!canTrade} onClick={() => onRespond(item, "accept")}>Accept</Button>
        <Button size="sm" fullWidth variant="secondary" disabled={busy} onClick={() => onRespond(item, "decline")}>Decline</Button>
      </div>
      <span className="sr-only">{`Give ${item.you_give.map((a) => a.name).join(", ")}, get ${item.you_get.map((a) => a.name).join(", ")}.`}</span>
    </div>
  );
}
