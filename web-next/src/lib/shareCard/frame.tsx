/**
 * Shared share-card frame and primitives, drawn with next/og (Satori).
 * Every card kind (trade, player, the site preview) composes these, so the
 * header, glass panels, badges, rings and footer stay one definition, the
 * same "one shared primitive, the card supplies the content" rule mobile's
 * ShareCardChrome follows.
 *
 * Satori notes: every element with more than one child needs
 * display:flex; there is no backdrop-filter, so "glass" is the same
 * gradient, hairline rim and top highlight as globals.css's .glass-surface,
 * drawn without the blur.
 */

import type { CSSProperties, ReactNode } from "react";

import { BRAND_NAME } from "@/lib/brand";
import { SHARE_DOMAIN } from "@/lib/shareLinks";
import { positionBadgeLabel } from "@/lib/playerPresentation";
import { HELMET_EAR, HELMET_MASK, HELMET_RIM, HELMET_SHELL, HELMET_SHINE, HELMET_STRIPE, HELMET_VIEW, teamHelmetColors } from "@/lib/teamHelmet";

import { SHARE_TOKEN_HEX as T, mixHex, overallRatingTintHex, positionHex, shareRadius, tierHex, withAlpha } from "./tokens";

export const SHARE_FONT_FAMILY = "Inter";

/** Portrait 4:5, the size Instagram/X/iMessage show uncropped. */
export const STORY_SIZE = { width: 1080, height: 1350 } as const;
/** Open Graph / X large-summary preview. */
export const OG_SIZE = { width: 1200, height: 630 } as const;

export interface ShareBrandAssets {
  /** data: URI of the white FantasyDesk lockup (mark + wordmark). */
  lockup: string;
  /** data: URI of the canonical site QR (modules.share_card_qr's URL). */
  qr: string;
  /** data: URI of the pre-rendered ShareBackdrop for this card size. */
  backdrop?: string;
}

/** .glass-surface, in Satori terms. The inset top highlight is a brighter
 * top border rather than an inset box-shadow, and there is no drop shadow:
 * Satori rasterizes blurred shadows slowly (~0.7s per panel), and a shadow
 * on a black card is close to invisible anyway. */
export function glassStyle(radius = shareRadius("--radius-panel")): CSSProperties {
  return {
    display: "flex",
    backgroundImage: "linear-gradient(165deg, rgba(50, 54, 60, 0.72), rgba(24, 26, 30, 0.9))",
    border: "1.5px solid rgba(255, 255, 255, 0.14)",
    borderTop: "2px solid rgba(255, 255, 255, 0.26)",
    borderRadius: radius,
  };
}

/** The stadium look: dark base, a teal glow top left, a soft violet glow top right and a few thin diagonal
 * light streaks, all static. Rendered once per card size into a PNG (server.tsx's backdrop cache) and reused as
 * an image, since radial gradients are slow to rasterize. */
const STREAK_VIOLET = "#8b5cf6";
const STREAKS: readonly { x: number; alpha: number }[] = [
  { x: 0.16, alpha: 0.05 },
  { x: 0.34, alpha: 0.08 },
  { x: 0.52, alpha: 0.04 },
  { x: 0.7, alpha: 0.07 },
  { x: 0.9, alpha: 0.05 },
  { x: 1.08, alpha: 0.06 },
];

export function ShareBackdrop({ width, height }: { width: number; height: number }) {
  // Each streak runs from the top edge down and to the left, about 24 degrees off vertical.
  const run = Math.round(height * 0.45);
  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        position: "relative",
        backgroundColor: "#05070b",
        backgroundImage: [
          `radial-gradient(circle at 0% 0%, ${withAlpha(T["--color-accent-strong"], 0.3)}, rgba(0, 0, 0, 0) 55%)`,
          `radial-gradient(circle at 100% 0%, ${withAlpha(STREAK_VIOLET, 0.24)}, rgba(0, 0, 0, 0) 50%)`,
        ].join(", "),
      }}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", top: 0, left: 0 }}>
        {STREAKS.map((streak) => {
          const x = Math.round(width * streak.x);
          return <line key={streak.x} x1={x} y1={0} x2={x - run} y2={height} stroke={`rgba(255, 255, 255, ${streak.alpha})`} strokeWidth={2} />;
        })}
      </svg>
    </div>
  );
}

/** Sentence-case label: normal spacing, no capitals forced. */
export function eyebrowStyle(color: string = T["--color-text-muted"], size = 22): CSSProperties {
  return { fontSize: size, fontWeight: 700, color };
}

export function ShareFrame({
  brand,
  kind,
  width,
  height,
  children,
  footer = true,
  headerRight,
}: {
  brand: ShareBrandAssets;
  /** Top-right label, e.g. "Trade idea" or "Player card". */
  kind: string;
  width: number;
  height: number;
  children: ReactNode;
  footer?: boolean;
  /** Right side of the header row (the trade card's "Team A <-> Team B"). */
  headerRight?: ReactNode;
}) {
  const compact = height < 900;
  const pad = compact ? 48 : 64;
  return (
    <div
      style={{
        width,
        height,
        display: "flex",
        flexDirection: "column",
        padding: pad,
        gap: compact ? 24 : 32,
        position: "relative",
        backgroundColor: T["--color-bg"],
        fontFamily: SHARE_FONT_FAMILY,
        color: T["--color-text-primary"],
      }}
    >
      {brand.backdrop ? (
        // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
        <img src={brand.backdrop} width={width} height={height} style={{ position: "absolute", top: 0, left: 0 }} />
      ) : null}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: compact ? 14 : 20 }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={brand.lockup} height={compact ? 32 : 44} width={(compact ? 32 : 44) * (1102 / 160)} />
          <div style={{ display: "flex", fontSize: compact ? 20 : 26, fontWeight: 600, color: T["--color-text-muted"] }}>{kind}</div>
        </div>
        {headerRight ? (
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: compact ? 26 : 34, fontWeight: 700 }}>{headerRight}</div>
        ) : null}
      </div>
      {/* space-between spreads a short card's spare height evenly between
          its blocks instead of leaving one empty band above the footer. */}
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "space-between", gap: compact ? 20 : 28 }}>
        {children}
      </div>
      {footer ? <ShareFooter brand={brand} /> : null}
    </div>
  );
}

/** White-backed QR, the same canonical site URL the mobile chrome encodes. */
export function ShareQr({ brand, size }: { brand: ShareBrandAssets; size: number }) {
  return (
    <div style={{ display: "flex", padding: Math.round(size * 0.07), backgroundColor: "#ffffff", borderRadius: shareRadius("--radius-sm") }}>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img src={brand.qr} width={size} height={size} />
    </div>
  );
}

/** The one footer every card shares: the brand name in bold, the domain muted under it, the QR at the right on
 * white. The QR keeps its size (and what it encodes) on every card. */
export function ShareFooterRow({ brand, qrSize = 84 }: { brand: ShareBrandAssets; qrSize?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24, flexShrink: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ display: "flex", fontSize: 36, fontWeight: 800 }}>{BRAND_NAME}</div>
        <div style={{ display: "flex", fontSize: 26, fontWeight: 500, color: T["--color-text-muted"] }}>{SHARE_DOMAIN}</div>
      </div>
      <ShareQr brand={brand} size={qrSize} />
    </div>
  );
}

function ShareFooter({ brand }: { brand: ShareBrandAssets }) {
  return <ShareFooterRow brand={brand} />;
}

/** The team's own helmet (lib/teamHelmet.ts, never an NFL logo) at `width` px wide, in literal colours because
 * Satori has no CSS variables. Renders nothing for a team we do not know, so the caller lays out without it. */
export function ShareHelmet({ team, width }: { team: string | null | undefined; width: number }) {
  const c = teamHelmetColors(team);
  if (!c) return null;
  const { x, y, w, h } = HELMET_VIEW;
  return (
    <svg width={width} height={Math.round((width * h) / w)} viewBox={`${x} ${y} ${w} ${h}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {HELMET_MASK.map((d) => <path key={`rim${d}`} d={d} stroke={HELMET_RIM.dark} strokeWidth={4.6} />)}
      {HELMET_MASK.map((d) => <path key={d} d={d} stroke={c.trim} strokeWidth={3} />)}
      <path d={HELMET_SHELL} fill={c.shell} stroke={HELMET_RIM.dark} strokeWidth={1.6} />
      <path d={HELMET_STRIPE} fill={c.trim} />
      <path d={HELMET_SHINE} stroke="#ffffff" strokeOpacity={0.28} strokeWidth={2.6} />
      <circle cx={HELMET_EAR.cx} cy={HELMET_EAR.cy} r={HELMET_EAR.outer} fill={c.trim} />
      <circle cx={HELMET_EAR.cx} cy={HELMET_EAR.cy} r={HELMET_EAR.inner} fill={c.shell} />
    </svg>
  );
}

/** PositionBadge.tsx's pill, in literal hex (Satori has no color-mix):
 * 14% tint fill, 45% hue border, text pulled 30% toward text-primary; same
 * proportions as `.position-badge-sm` scaled to `size` px font. */
export function SharePositionBadge({ position, size = 22 }: { position: string | null | undefined; size?: number }) {
  if (!position) return null;
  const color = positionHex(position) ?? T["--color-text-secondary"];
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        height: Math.round(size * 1.8),
        minWidth: Math.round(size * 2.9),
        padding: `0 ${Math.round(size * 0.75)}px`,
        fontSize: size,
        fontWeight: 800,
        lineHeight: 1,
        whiteSpace: "nowrap",
        borderRadius: 9999,
        border: `${Math.max(1, Math.round(size / 11))}px solid ${withAlpha(color, 0.45)}`,
        backgroundColor: withAlpha(color, 0.14),
        color: mixHex(color, T["--color-text-primary"], 70),
      }}
    >
      {positionBadgeLabel(position)}
    </div>
  );
}

/** OvrGauge.tsx's ring (conic gradient there; an SVG arc here, since
 * Satori has no conic-gradient). Renders nothing for a null rating, same
 * "no fabricated rating" rule as OvrGauge. */
export function ShareOvrRing({ rating, size = 72 }: { rating: number | null | undefined; size?: number }) {
  if (rating === null || rating === undefined || !Number.isFinite(rating)) return null;
  const clamped = Math.max(0, Math.min(99, Math.round(rating)));
  const tint = overallRatingTintHex(clamped);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  return (
    <div style={{ display: "flex", position: "relative", width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <svg width={size} height={size} viewBox="0 0 100 100" style={{ position: "absolute", top: 0, left: 0 }}>
        <circle cx="50" cy="50" r={radius} fill={T["--color-surface-primary"]} stroke={T["--color-border"]} strokeWidth="11" />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={tint}
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${(clamped / 100) * circumference} ${circumference}`}
          transform="rotate(-90 50 50)"
        />
      </svg>
      <div style={{ display: "flex", fontSize: Math.round(size * 0.36), fontWeight: 900, color: tint, lineHeight: 1 }}>{clamped}</div>
    </div>
  );
}

/** PlayerAvatar.tsx: Sleeper headshot inside the tier-colored prestige
 * ring, or a plain ringed disc when there's no photo. */
export function ShareAvatar({
  src,
  tier,
  size,
  fallbackText = "",
}: {
  src: string | null;
  tier?: string | null;
  size: number;
  fallbackText?: string;
}) {
  const ring = tierHex(tier) ?? T["--color-border-strong"];
  const border = size >= 120 ? 7 : size >= 64 ? 4 : 3;
  // The prestige glow only on the hero-size avatar: blurred shadows are
  // slow to rasterize, and at row size the ring alone reads the same.
  const glow = tier && size >= 120 ? `0 0 ${Math.round(size * 0.18)}px ${withAlpha(ring, 0.45)}` : "none";
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: size,
    border: `${border}px solid ${ring}`,
    boxShadow: glow,
    backgroundColor: T["--color-surface-primary"],
  };
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img src={src} width={size} height={size} style={{ ...style, objectFit: "cover", objectPosition: "top" }} />;
  }
  return (
    <div
      style={{
        ...style,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: Math.round(size * 0.34),
        fontWeight: 800,
        color: T["--color-text-muted"],
      }}
    >
      {fallbackText}
    </div>
  );
}

export function initials(name: string | null | undefined): string {
  return (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** Bordered pill, the value-edge band / tier chip treatment. */
export function ShareChip({ label, color, size = 22 }: { label: string; color: string; size?: number }) {
  return (
    <div
      style={{
        display: "flex",
        padding: `${Math.round(size * 0.35)}px ${Math.round(size * 0.7)}px`,
        border: `2px solid ${color}`,
        borderRadius: 999,
        backgroundColor: withAlpha(color.startsWith("#") ? color : T["--color-text-secondary"], 0.12),
        ...eyebrowStyle(color, size),
      }}
    >
      {label}
    </div>
  );
}

export function formatValue(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return "";
  return Math.round(score).toLocaleString("en-US");
}
