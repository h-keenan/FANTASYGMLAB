/**
 * Trade idea share card. The title is the verdict in words ("Fair trade", from the server's own value_edge_band and
 * trade_gain) with the value line under it ("+400 value for me"), then "I get" first (green) and "I send" (neutral,
 * never red), each a short list of rows: photo, name, position and team, value at the right. Below: both team names,
 * the confidence, the caution note and the plain why, or the pitch variant's headline and lines. Every field comes
 * straight off the server's TradeIdea (GET .../trade-hub); nothing here is derived beyond formatting. No NFL marks:
 * team identity is the manager's own Sleeper avatar or initials.
 *
 * Two sizes: 1080x1350 (stories/posts) and 1200x630 (link unfurls).
 */

import { fitPlayerName } from "@/lib/playerNameDisplay";
import type { TradeAsset, TradeIdea } from "@/lib/api";
import { LOW_CONFIDENCE_USER_NOTE } from "@/lib/tradeHubPresentation";

import { ShareAvatar, ShareFooterRow, ShareFrame, ShareQr, type ShareBrandAssets, eyebrowStyle, formatValue, initials } from "./frame";
import { TRADE_SHARE_COPY, plainTradeWhy, tradeValueLine, tradeVerdictTitle } from "./tradeCopy";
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

/** Confidence label -> 1..3 meter bars; null when the label isn't one the
 * meter can honestly draw. */
export function confidenceBars(label: string | null | undefined): 1 | 2 | 3 | null {
  const text = (label || "").toLowerCase();
  if (text.startsWith("high")) return 3;
  if (text.startsWith("med") || text.startsWith("mod")) return 2;
  if (text.startsWith("low")) return 1;
  return null;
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

function AssetRow({ asset, rows, compact, headshot }: { asset: TradeAsset; rows: number; compact: boolean; headshot: string | null }) {
  const m = rowMetrics(rows, compact);
  const isPick = asset.asset_type === "pick";
  const value = formatValue(asset.score);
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

/** One side of the exchange: its label and total, then the rows. "I get" is green, "I send" is plain and muted
 * (no red anywhere: sending is not a loss). */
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
  total: number;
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
        <div style={{ display: "flex", fontSize: compact ? 24 : 34, fontWeight: 800, lineHeight: 1, color: get ? SIDE_GREEN : T["--color-text-secondary"] }}>{formatValue(total) || "0"}</div>
      </div>
      {shown.map((asset, index) => (
        <AssetRow
          key={`${asset.player_id || asset.label || "asset"}-${index}`}
          asset={asset}
          rows={rows}
          compact={compact}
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

function ConfidenceMeter({ label, size }: { label: string; size: number }) {
  const bars = confidenceBars(label);
  if (!bars) return null;
  const color = bars === 3 ? T["--color-success"] : bars === 2 ? T["--color-action"] : T["--color-warning"];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: size }}>
        {[1, 2, 3].map((n) => (
          <div key={n} style={{ display: "flex", width: Math.round(size * 0.3), height: Math.round(size * (0.4 + n * 0.2)), borderRadius: 3, backgroundColor: n <= bars ? color : T["--color-border-strong"] }} />
        ))}
      </div>
      <div style={{ display: "flex", fontSize: size, fontWeight: 700, color: T["--color-text-secondary"] }}>{`${(label || "").trim()} confidence`}</div>
    </div>
  );
}

export interface TradePitch {
  headline: string;
  /** Supported facts only; may be empty (then no "why" block is drawn). */
  lines: string[];
  /** Small label above the lines; defaults to the partner pitch's "Why it works for you". */
  eyebrow?: string;
}

/** Title block: the verdict in words and the value line under it, or the pitch's own headline. */
function TitleBlock({ idea, pitch, compact }: { idea: TradeIdea; pitch?: TradePitch; compact: boolean }) {
  if (pitch) {
    return <div style={{ display: "block", fontSize: compact ? 44 : 64, fontWeight: 900, lineHeight: 1.05, lineClamp: 2 }}>{pitch.headline}</div>;
  }
  const gain = idea.trade_gain;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 6 : 8 }}>
      <div style={{ display: "block", fontSize: compact ? 52 : 72, fontWeight: 900, lineHeight: 1.02 }}>{tradeVerdictTitle(idea.value_edge_band, gain)}</div>
      <div style={{ display: "flex", fontSize: compact ? 28 : 38, fontWeight: 800, color: gain > 0 ? SIDE_GREEN : T["--color-text-muted"] }}>{tradeValueLine(gain)}</div>
    </div>
  );
}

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

/** Confidence, the caution note, the plain why (or the pitch lines) and the low-confidence note. */
function DetailBlock({ idea, pitch, why, compact }: { idea: TradeIdea; pitch?: TradePitch; why: string; compact: boolean }) {
  const lowConfidence = (idea.confidence_label || "").trim().toLowerCase() === "low";
  // A softened label never travels without its reason; the numbers are untouched.
  const cautionTag = (idea.caution_tag || "").trim();
  const body = compact ? 22 : 27;
  const small = compact ? 19 : 23;
  const warn = { display: "block", fontSize: small, fontWeight: 600, lineHeight: 1.2, color: T["--color-warning"] } as const;
  if (pitch) {
    if (!pitch.lines.length) return null;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: compact ? 4 : 8 }}>
        <div style={eyebrowStyle(T["--color-accent"], compact ? 18 : 24)}>{pitch.eyebrow ?? "Why it works for you"}</div>
        {pitch.lines.slice(0, 3).map((line) => (
          <div key={line} style={{ display: "block", fontSize: body, fontWeight: 600, lineHeight: 1.2, color: T["--color-text-secondary"] }}>{`\u2022 ${line}`}</div>
        ))}
      </div>
    );
  }
  const confidenceShown = confidenceBars(idea.confidence_label) !== null;
  if (!confidenceShown && !cautionTag && !why && !lowConfidence) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 6 : 12 }}>
      <ConfidenceMeter label={idea.confidence_label} size={compact ? 17 : 23} />
      {cautionTag ? <div style={warn}>{cautionTag}</div> : null}
      {why ? <div style={{ display: "block", fontSize: body, fontWeight: 500, lineHeight: 1.25, color: T["--color-text-primary"] }}>{why}</div> : null}
      {lowConfidence ? <div style={warn}>{LOW_CONFIDENCE_USER_NOTE}</div> : null}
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
  /** Trade Analyzer card: a pitch to the trade partner. Replaces the verdict title and the confidence block (the
   * sender is advertising the trade, not grading it). `lines` are the supported "why it works for you" facts. */
  pitch?: TradePitch;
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
  // Engine reasons rewritten to plain English, whole sentences only.
  const why = plainTradeWhy(idea.rationale, partnerTeam, compact ? 90 : undefined);
  const panel = (side: Side, label: string, total: number, assets: TradeAsset[]) => (
    <ExchangePanel label={label} side={side} total={total} assets={assets} maxRows={maxRows} rows={rows} headshots={images.headshots} compact={compact} />
  );
  // The pitch card leads with its own headline, so it says "I get" and "I send" too.
  const getLabel = pitch ? TRADE_SHARE_COPY.pitchGet : TRADE_SHARE_COPY.get;
  const sendLabel = pitch ? TRADE_SHARE_COPY.pitchSend : TRADE_SHARE_COPY.send;

  if (compact) {
    return (
      <ShareFrame brand={brand} kind="Trade idea" width={width} height={height} footer={false}>
        <div style={{ display: "flex", flexGrow: 1, gap: 32, minHeight: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 470, flexShrink: 0 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <TitleBlock idea={idea} pitch={pitch} compact />
              <TeamsLine images={images} myTeam={myTeam} partnerTeam={partnerTeam} compact />
              <DetailBlock idea={idea} pitch={pitch} why={why} compact />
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
            {panel("get", getLabel, idea.receive_score, receive)}
            {panel("send", sendLabel, idea.send_score, send)}
          </div>
        </div>
      </ShareFrame>
    );
  }

  return (
    <ShareFrame brand={brand} kind="Trade idea" width={width} height={height} footer={false}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <TitleBlock idea={idea} pitch={pitch} compact={false} />
        <TeamsLine images={images} myTeam={myTeam} partnerTeam={partnerTeam} compact={false} />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {panel("get", getLabel, idea.receive_score, receive)}
        {panel("send", sendLabel, idea.send_score, send)}
      </div>
      <DetailBlock idea={idea} pitch={pitch} why={why} compact={false} />
      <ShareFooterRow brand={brand} />
    </ShareFrame>
  );
}
