/**
 * Player share card, on the shared stadium frame: the player's team helmet large at the upper right (running off
 * the edge is fine, it never sits under the text), the photo in its tier ring at the left, the name large, one
 * "RB, age 25" line, one plain row of big numbers (overall rank, position rank, rating, league value) and, when the
 * data has them, usage trend and season stats as plain rows. Every field comes off the server's own RankedPlayer
 * (GET .../rankings) plus the quick-view usage trend, the same data the Player Profile page renders. A missing
 * field drops its block; nothing is invented. No team or a free agent: no helmet, the layout still closes up.
 */

import type { RankedPlayer, UsageTrend } from "@/lib/api";
import { teamHelmetColors } from "@/lib/teamHelmet";
import { formatPlayersPercentile, formatPlayersStatValue } from "@/lib/playersPresentation";

import {
  ShareAvatar,
  ShareFrame,
  ShareHelmet,
  ShareOvrRing,
  ShareQr,
  type ShareBrandAssets,
  formatValue,
  initials,
} from "./frame";
import { BRAND_NAME } from "@/lib/brand";
import { SHARE_DOMAIN } from "@/lib/shareLinks";
import { SHARE_TOKEN_HEX as T, overallRatingTintHex } from "./tokens";

interface BigNumber {
  value: string;
  label: string;
  color?: string;
}

/** Usage trend read, e.g. "18% usage". A falling trend is plain gray, never red. */
export function usageSummary(trend: UsageTrend | null): { headline: string; up: boolean; color: string } | null {
  if (!trend || !Number.isFinite(trend.trend_pct)) return null;
  const pct = Math.abs(Math.round(trend.trend_pct));
  const up = trend.direction === "up";
  return { headline: `${pct}% usage`, up, color: up ? T["--color-success"] : T["--color-text-muted"] };
}

function BigNumbers({ items, size }: { items: BigNumber[]; size: number }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", columnGap: Math.round(size * 0.7), rowGap: 12 }}>
      {items.map((item) => (
        <div key={item.label} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <div style={{ display: "flex", fontSize: size, fontWeight: 900, lineHeight: 1.05, color: item.color ?? T["--color-text-primary"] }}>{item.value}</div>
          <div style={{ display: "flex", fontSize: Math.round(size * 0.36), fontWeight: 600, color: T["--color-text-muted"] }}>{item.label}</div>
        </div>
      ))}
    </div>
  );
}

function Row({ label, value, sub, first }: { label: string; value: string; sub?: string; first?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 24,
        padding: "10px 0",
        borderTop: first ? "none" : "1.5px solid rgba(255, 255, 255, 0.1)",
      }}
    >
      <div style={{ display: "flex", fontSize: 28, fontWeight: 600, color: T["--color-text-muted"] }}>{label}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 14 }}>
        {sub ? <div style={{ display: "flex", fontSize: 22, fontWeight: 600, color: T["--color-text-muted"] }}>{sub}</div> : null}
        <div style={{ display: "flex", fontSize: 34, fontWeight: 800 }}>{value}</div>
      </div>
    </div>
  );
}

function confidenceText(label: string): string {
  const base = label.replace(/ confidence$/i, "").trim();
  return `${base.charAt(0).toUpperCase()}${base.slice(1)} confidence`;
}

function nameSize(name: string, compact: boolean): number {
  if (compact) return name.length > 22 ? 44 : 56;
  return name.length > 22 ? 64 : name.length > 14 ? 80 : 96;
}

export function PlayerShareCard({
  player,
  brand,
  headshot,
  lens,
  usageTrend = null,
  width,
  height,
}: {
  player: RankedPlayer;
  brand: ShareBrandAssets;
  headshot: string | null;
  lens: string;
  usageTrend?: UsageTrend | null;
  width: number;
  height: number;
}) {
  const compact = height < 900;
  const name = player.name || `Player ${player.player_id}`;
  const value = formatValue(player.score);
  const hasRating = player.overall_rating !== null && player.overall_rating !== undefined && Number.isFinite(player.overall_rating);
  const stats = (player.stats ?? []).filter((stat) => Number.isFinite(stat.value)).slice(0, 4);
  const usage = usageSummary(usageTrend);
  const shownStats = stats.slice(0, usage ? 3 : 4);
  const helmetOn = teamHelmetColors(player.team) !== null;

  const numbers: BigNumber[] = [];
  if (player.overall_rank) numbers.push({ value: `#${player.overall_rank}`, label: "Overall" });
  if (player.position_rank) numbers.push({ value: `${player.position || ""}${player.position_rank}`, label: "Position" });
  if (hasRating) numbers.push({ value: String(Math.max(0, Math.min(99, Math.round(player.overall_rating as number)))), label: "Rating", color: overallRatingTintHex(Math.round(player.overall_rating as number)) });
  if (value) numbers.push({ value, label: `${lens} value` });

  const meta = [player.position, player.age !== null && player.age !== undefined ? `age ${Math.round(player.age)}` : null].filter(Boolean).join(", ");
  const teamLine = player.team && player.team !== "FA" ? player.team : "Free agent";
  const subLine = [meta, teamLine].filter(Boolean).join(" · ");

  // The helmet when the team is known, otherwise the rating ring fills the same upper-right spot.
  // With no usage or stat rows the hero takes the spare height instead of leaving an empty band.
  const rich = Boolean(usage) || shownStats.length > 0;
  const helmetWidth = compact ? 330 : rich ? 470 : 600;
  const mark = <ShareHelmet team={player.team} width={helmetWidth} />;

  if (compact) {
    return (
      <ShareFrame brand={brand} kind="Player card" width={width} height={height} footer={false}>
        <div style={{ display: "flex", flexGrow: 1, gap: 24, minHeight: 0 }}>
          <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, minWidth: 0, justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
              <ShareAvatar src={headshot} tier={player.tier} size={190} fallbackText={initials(name)} />
              <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 8 }}>
                <div style={{ display: "block", fontSize: nameSize(name, true), fontWeight: 900, lineHeight: 1.04 }}>{name}</div>
                <div style={{ display: "block", fontSize: 28, fontWeight: 600, color: T["--color-text-muted"] }}>{subLine}</div>
              </div>
            </div>
            {numbers.length ? <BigNumbers items={numbers} size={60} /> : null}
            {usage ? (
              <div style={{ display: "flex", alignItems: "baseline", gap: 14, fontSize: 26, fontWeight: 700 }}>
                <div style={{ display: "flex", color: T["--color-text-muted"], fontWeight: 600 }}>Usage trend</div>
                <div style={{ display: "flex", color: usage.color, fontWeight: 800 }}>{`${usage.up ? "Up" : "Down"} ${usage.headline}`}</div>
              </div>
            ) : null}
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", justifyContent: "space-between", width: 290, flexShrink: 0 }}>
            <div style={{ display: "flex", marginRight: helmetOn ? -90 : 0, marginTop: -4 }}>
              {helmetOn ? mark : hasRating ? <ShareOvrRing rating={player.overall_rating} size={150} /> : null}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                <div style={{ display: "flex", fontSize: 26, fontWeight: 800 }}>{BRAND_NAME}</div>
                <div style={{ display: "flex", fontSize: 20, fontWeight: 500, color: T["--color-text-muted"] }}>{SHARE_DOMAIN}</div>
              </div>
              <ShareQr brand={brand} size={92} />
            </div>
          </div>
        </div>
      </ShareFrame>
    );
  }

  const avatarSize = helmetOn ? (rich ? 250 : 330) : rich ? 300 : 380;
  return (
    <ShareFrame brand={brand} kind="Player card" width={width} height={height}>
      <div style={{ display: "flex", flexDirection: "column", gap: 28, flexGrow: 1, justifyContent: "center" }}>
        <div style={{ display: "flex", position: "relative", alignItems: "flex-end", justifyContent: "space-between", height: helmetOn ? (rich ? 430 : 560) : avatarSize }}>
          <ShareAvatar src={headshot} tier={player.tier} size={avatarSize} fallbackText={initials(name)} />
          {helmetOn ? (
            <div style={{ display: "flex", position: "absolute", top: 0, right: rich ? -130 : -170 }}>{mark}</div>
          ) : hasRating ? (
            <ShareOvrRing rating={player.overall_rating} size={rich ? 200 : 260} />
          ) : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "block", fontSize: nameSize(name, false), fontWeight: 900, lineHeight: 1.03 }}>{name}</div>
          <div style={{ display: "block", fontSize: 34, fontWeight: 600, color: T["--color-text-muted"] }}>{subLine}</div>
        </div>
        {numbers.length ? <BigNumbers items={numbers} size={70} /> : null}
      </div>
      {usage || shownStats.length ? (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {usage ? (
            <Row first label="Usage trend" value={`${usage.up ? "Up" : "Down"} ${usage.headline}`} sub={usageTrend?.confidence_label ? confidenceText(usageTrend.confidence_label) : undefined} />
          ) : null}
          {shownStats.map((stat, i) => (
            <Row
              key={stat.key}
              first={!usage && i === 0}
              label={stat.label}
              value={formatPlayersStatValue(stat)}
              sub={stat.percentile != null ? `${formatPlayersPercentile(stat.percentile)} pct` : undefined}
            />
          ))}
        </div>
      ) : null}
    </ShareFrame>
  );
}
