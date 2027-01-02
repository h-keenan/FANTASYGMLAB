/**
 * The trade share card: an OFFER to the person who receives it (lib/tradePitch.ts). It leads with the best thing they get, then
 * "You get" (green) and "You send" (neutral, never red) from THEIR side, both team names, and the supported reasons it helps them. It
 * shows no values, verdict, edge or confidence: those are the sender's own notes. The one exception is the public analyzer's link
 * preview (`kind: "value-check"`), which is a value comparison and keeps its numbers. No NFL marks: team identity is the manager's own
 * Sleeper avatar or initials.
 *
 * Two sizes: 1080x1350 (stories/posts) and 1200x630 (link unfurls).
 */

import { fitPlayerName } from "@/lib/playerNameDisplay";
import type { TradeAsset, TradeIdea } from "@/lib/api";
import { TRADE_OFFER_COPY, type TradePitch } from "@/lib/tradePitch";

import { ShareAvatar, ShareFooterRow, ShareFrame, ShareQr, type ShareBrandAssets, eyebrowStyle, formatValue, initials } from "./frame";
import { SHARE_TOKEN_HEX as T, shareRadius, withAlpha } from "./tokens";
import { BRAND_NAME } from "@/lib/brand";
import { SHARE_DOMAIN } from "@/lib/shareLinks";

export interface TradeCardImages {
  /** player_id -> headshot data URI (null when Sleeper has no photo). */
  headshots: Record<string, string | null>;
  partnerAvatar: string | null;
  myAvatar?: string | null;
}

/** Rows per panel: 4 on the story card, 2 on the short OG card. */
export function maxRowsFor(compact: boolean): number {
  return compact ? 2 : 4;
}

export function pickTitle(asset: TradeAsset): string {
  // Labels can carry the original owner in parentheses; the "via" line
  // already says that, so the title is just the season and round.
  const parts = [asset.season, asset.round ? `Round ${asset.round}` : ""].filter(Boolean);
  if (parts.length) return parts.join(" ");
  return (asset.label || "").replace(/\s*\([^)]*\)\s*$/, "") || "Draft pick";
}

function PickPlate({ asset, size }: { asset: TradeAsset; size: number }) {
  // Same plate as the in-app pick tile: accent-soft circle (same slot as a player photo), round label.
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: size,
        height: size,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: size / 2,
        border: `2px solid ${withAlpha(T["--color-accent"], 0.5)}`,
        backgroundColor: T["--color-accent-soft"],
      }}
    >
      <div style={eyebrowStyle(T["--color-accent"], Math.round(size * 0.34))}>{asset.round ? `R${asset.round}` : "Pick"}</div>
    </div>
  );
}

type Side = "send" | "get";
const SIDE_GREEN = T["--color-success"];

/** Row sizes by how many rows the longer side shows: fewer rows, bigger photos. */
function rowMetrics(rows: number, compact: boolean) {
  if (compact) return { height: 62, avatar: 50, name: 26, meta: 19, value: 28 };
  if (rows <= 1) return { height: 132, avatar: 104, name: 40, meta: 27, value: 42 };
  if (rows === 2) return { height: 104, avatar: 84, name: 36, meta: 25, value: 38 };
  if (rows === 3) return { height: 84, avatar: 66, name: 31, meta: 23, value: 33 };
  return { height: 58, avatar: 48, name: 28, meta: 21, value: 30 };
}

function AssetRow({ asset, rows, compact, showValue, headshot }: { asset: TradeAsset; rows: number; compact: boolean; showValue: boolean; headshot: string | null }) {
  const m = rowMetrics(rows, compact);
  const isPick = asset.asset_type === "pick";
  const value = showValue ? formatValue(asset.score) : null;
  const meta: string[] = [];
  if (isPick) {
    meta.push("Draft pick");
    if (asset.owner_team_name && asset.owner_team_name.length <= 10) meta.push(`via ${asset.owner_team_name}`);
  } else {
    if (asset.position) meta.push(asset.position);
    meta.push(asset.team || "FA");
    if (asset.age) meta.push(`age ${asset.age}`);
  }
  const fullName = isPick ? pickTitle(asset) : asset.name || "Unknown player";
  // The compact (link-unfurl) row is narrow and satori cannot measure text, so estimate how many characters fit and
  // show "F. Lastname" past that instead of cutting a name.
  const nameText = !isPick && compact ? fitPlayerName(fullName, Math.floor(300 / (m.name * 0.58))) : fullName;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: compact ? 14 : 18, minHeight: m.height }}>
      {isPick ? <PickPlate asset={asset} size={m.avatar} /> : <ShareAvatar src={headshot} tier={asset.tier} size={m.avatar} fallbackText={initials(asset.name)} />}
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 }}>
        <div style={{ display: "block", fontSize: m.name, fontWeight: 800, lineHeight: 1.1, lineClamp: 2 }}>{nameText}</div>
        <div style={{ display: "block", fontSize: m.meta, fontWeight: 600, color: T["--color-text-muted"] }}>{meta.join(", ")}</div>
      </div>
      {value ? <div style={{ display: "flex", flexShrink: 0, fontSize: m.value, fontWeight: 800, lineHeight: 1 }}>{value}</div> : null}
    </div>
  );
}

/** One side of the exchange: its label, then the rows; totals and values only when `total` is given. The get side is green, the send
 * side plain and muted (no red anywhere: sending is not a loss). */
function ExchangePanel({
  label,
  side,
  total,
  assets,
  maxRows,
  rows,
  headshots,
  compact,
}: {
  label: string;
  side: Side;
  total: number | null;
  assets: TradeAsset[];
  maxRows: number;
  rows: number;
  headshots: Record<string, string | null>;
  compact: boolean;
}) {
  const shown = assets.slice(0, maxRows);
  const hidden = assets.length - shown.length;
  const get = side === "get";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flexShrink: 0,
        minWidth: 0,
        gap: compact ? 6 : 8,
        padding: compact ? "12px 20px" : "14px 26px",
        borderRadius: shareRadius("--radius-panel"),
        border: `1.5px solid ${get ? withAlpha(SIDE_GREEN, 0.28) : "rgba(255, 255, 255, 0.1)"}`,
        backgroundImage: get
          ? `linear-gradient(180deg, ${withAlpha(SIDE_GREEN, 0.14)}, rgba(255, 255, 255, 0.04))`
          : "linear-gradient(180deg, rgba(255, 255, 255, 0.07), rgba(255, 255, 255, 0.03))",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", fontSize: compact ? 22 : 32, fontWeight: 800, color: get ? SIDE_GREEN : T["--color-text-muted"] }}>{label}</div>
        {total != null ? <div style={{ display: "flex", fontSize: compact ? 24 : 34, fontWeight: 800, lineHeight: 1, color: get ? SIDE_GREEN : T["--color-text-secondary"] }}>{formatValue(total) || "0"}</div> : null}
      </div>
      {shown.map((asset, index) => (
        <AssetRow
          key={`${asset.player_id || asset.label || "asset"}-${index}`}
          asset={asset}
          rows={rows}
          compact={compact}
          showValue={total != null}
          headshot={asset.player_id ? headshots[asset.player_id] ?? null : null}
        />
      ))}
      {hidden > 0 ? <div style={{ display: "flex", fontSize: compact ? 18 : 24, fontWeight: 700, color: T["--color-text-muted"] }}>{`+${hidden} more`}</div> : null}
    </div>
  );
}

/** The two swap arrows between the team names. */
function SwapArrows({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={T["--color-text-muted"]} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 17h30M30 9l8 8-8 8" />
      <path d="M40 33H10M18 25l-8 8 8 8" />
    </svg>
  );
}

/** What the card says: the offer built for the receiver, or the public analyzer's value check (its own headline, numbers shown). */
export type TradeCardPitch = TradePitch & { kind?: "offer" | "value-check" };

function TeamsLine({ images, myTeam, partnerTeam, compact }: { images: TradeCardImages; myTeam: string; partnerTeam: string; compact: boolean }) {
  const avatar = compact ? 30 : 38;
  const text = { display: "block", fontSize: compact ? 20 : 26, fontWeight: 700, color: T["--color-text-secondary"], lineHeight: 1.1 } as const;
  return (
    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: compact ? 10 : 14 }}>
      <ShareAvatar src={images.myAvatar ?? null} size={avatar} fallbackText={initials(myTeam)} />
      <div style={text}>{myTeam}</div>
      <SwapArrows size={compact ? 24 : 30} />
      <ShareAvatar src={images.partnerAvatar} size={avatar} fallbackText={initials(partnerTeam)} />
      <div style={text}>{partnerTeam}</div>
    </div>
  );
}

function ReasonBlock({ pitch, compact }: { pitch: TradeCardPitch; compact: boolean }) {
  if (!pitch.lines.length) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 4 : 10 }}>
      <div style={eyebrowStyle(T["--color-accent"], compact ? 18 : 26)}>{pitch.kind === "value-check" ? "Value check" : TRADE_OFFER_COPY.why}</div>
      {pitch.lines.slice(0, 3).map((line) => (
        <div key={line} style={{ display: "block", fontSize: compact ? 22 : 30, fontWeight: 600, lineHeight: 1.25, color: T["--color-text-primary"] }}>{line}</div>
      ))}
    </div>
  );
}

export function TradeShareCard({
  idea,
  brand,
  images,
  myTeamName,
  pitch,
  width,
  height,
}: {
  idea: TradeIdea;
  pitch: TradeCardPitch;
  brand: ShareBrandAssets;
  images: TradeCardImages;
  lens?: string;
  /** The signed-in manager's own team name; "Your team" when unknown. */
  myTeamName?: string | null;
  width: number;
  height: number;
}) {
  const compact = height < 900;
  const myTeam = (myTeamName || "").trim() || "Your team";
  const partnerTeam = idea.partner_team_name || "Partner";
  const receive = idea.package.receive ?? [];
  const send = idea.package.send ?? [];
  const maxRows = maxRowsFor(compact);
  const rows = Math.min(maxRows, Math.max(send.length, receive.length, 1));
  const valueCheck = pitch.kind === "value-check";
  const panel = (side: Side, label: string, total: number, assets: TradeAsset[]) => (
    <ExchangePanel label={label} side={side} total={valueCheck ? total : null} assets={assets} maxRows={maxRows} rows={rows} headshots={images.headshots} compact={compact} />
  );
  // An offer is read by the other manager: what I send is what THEY get. A value check has no receiver and keeps the analyzer's sides.
  const panels = valueCheck
    ? [panel("get", "I get", idea.receive_score, receive), panel("send", "I send", idea.send_score, send)]
    : [panel("get", TRADE_OFFER_COPY.get, idea.send_score, send), panel("send", TRADE_OFFER_COPY.send, idea.receive_score, receive)];
  const headline = <div style={{ display: "block", fontSize: compact ? 46 : 70, fontWeight: 900, lineHeight: 1.05, lineClamp: 3 }}>{pitch.headline}</div>;
  const kind = valueCheck ? "Trade check" : TRADE_OFFER_COPY.kind;

  if (compact) {
    return (
      <ShareFrame brand={brand} kind={kind} width={width} height={height} footer={false}>
        <div style={{ display: "flex", flexGrow: 1, gap: 32, minHeight: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 470, flexShrink: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {headline}
              <TeamsLine images={images} myTeam={myTeam} partnerTeam={partnerTeam} compact />
              <ReasonBlock pitch={pitch} compact />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <ShareQr brand={brand} size={92} />
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                <div style={{ display: "flex", fontSize: 26, fontWeight: 800 }}>{BRAND_NAME}</div>
                <div style={{ display: "flex", fontSize: 20, fontWeight: 500, color: T["--color-text-muted"] }}>{SHARE_DOMAIN}</div>
              </div>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexBasis: 0, minWidth: 0, justifyContent: "center", gap: 14 }}>
            {panels}
          </div>
        </div>
      </ShareFrame>
    );
  }

  return (
    <ShareFrame brand={brand} kind={kind} width={width} height={height} footer={false}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {headline}
        <TeamsLine images={images} myTeam={myTeam} partnerTeam={partnerTeam} compact={false} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {panels}
      </div>
      <ReasonBlock pitch={pitch} compact={false} />
      <ShareFooterRow brand={brand} />
    </ShareFrame>
  );
}
