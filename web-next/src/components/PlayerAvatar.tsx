"use client";

import { useCallback, useState, type CSSProperties, type ReactElement } from "react";

import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { pickAvatarSource, SLEEPER_HEADSHOT_BASE } from "@/lib/avatarFallback";
import { positionColorVar } from "@/lib/playerPresentation";
import { photoPx } from "@/lib/playerAnatomy";
import { resolvePlayerTier, tierGlowIntensity, type TierGlowIntensity } from "@/lib/playerTier";

// Same escape hatch as OvrGauge.tsx's GaugeStyle — CSS custom properties
// aren't part of React's CSSProperties typing.
type GlowStyle = CSSProperties & {
  "--glow-color"?: string;
  "--glow-min"?: string;
  "--glow-max"?: string;
  "--glow-duration"?: string;
};

// coridian_, 2026-10-19 (queued cosmetic, lowest priority): "an effect
// around the prestige ring ... kind of a glowing effect, kind of a fire
// effect ... different for different tiers. Obviously lower tiers don't
// need one." Values feed the CSS custom properties .prestige-glow reads
// (globals.css) — bigger/brighter/faster for a higher tier.
const GLOW_STYLE_BY_INTENSITY: Record<Exclude<TierGlowIntensity, null>, { min: string; max: string; duration: string }> = {
  strong: { min: "5px", max: "16px", duration: "1.8s" },
  medium: { min: "3px", max: "11px", duration: "2.3s" },
  subtle: { min: "2px", max: "7px", duration: "2.8s" },
};

// Sleeper serves every headshot as a 23-110 KB JPEG (about 350 px) whatever size it is drawn at: a 50-row ranked list pulled ~4 MB and
// starved the JS chunks of bandwidth on a phone (perf round 8). The photo is requested through Next's image optimizer instead, sized
// to the circle at up to 3x density (a 36 px row asks for 128 px WebP, a few KB). The optimizer only fetches the one allow-listed
// Sleeper path (next.config.ts images.remotePatterns); a photo Sleeper does not have still fails and falls through to the monogram.
const HEADSHOT_WIDTHS = [64, 96, 128, 256, 384];

export function optimizedHeadshotUrl(url: string, size: number): string {
  if (!url.startsWith(`${SLEEPER_HEADSHOT_BASE}/`)) return url;
  const want = Math.ceil(size * 3);
  const width = HEADSHOT_WIDTHS.find((w) => w >= want) ?? HEADSHOT_WIDTHS[HEADSHOT_WIDTHS.length - 1];
  return `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=75`;
}

// A ranked list can hold dozens of glowing avatars, each two infinite compositor animations (perf round 8: 50 running on the
// rankings page). One shared observer marks the ones scrolled out of view so their glow stops ticking (CSS: `.prestige-glow[data-offscreen]`);
// the look on screen is unchanged and an element resumes the moment it scrolls back in.
let glowObserver: IntersectionObserver | null = null;

function observeGlow(el: HTMLElement | null): (() => void) | void {
  if (!el || typeof IntersectionObserver === "undefined") return;
  glowObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) entry.target.removeAttribute("data-offscreen");
      else entry.target.setAttribute("data-offscreen", "");
    }
  });
  glowObserver.observe(el);
  return () => glowObserver?.unobserve(el);
}

/** Initials font size as a share of the circle's inner width (the old px rule was size * 0.34 of the outer box). */
export const INITIALS_FONT_CQW = 38;

/**
 * Player headshot with a tier-colored "prestige" ring — ports mobile's
 * PlayerAvatar.tsx (same public Sleeper headshot CDN, same tier-ring
 * treatment via resolvePlayerTier). coridian_: "we need player images with
 * their prestige around in a ring" (2026-10-16) — this app's player rows
 * had no photo at all before this, only the canonical OvrGauge number
 * (which stays; this is an addition alongside it, not a replacement — see
 * OvrGauge's own "ALWAYS a circular gauge sitewide" docstring).
 *
 * Many players (rookies, IDP, deep bench) have no photo on Sleeper's CDN;
 * a load failure quietly falls back to a blank ringed circle rather than a
 * broken-image icon, same as mobile.
 */
export function PlayerAvatar({
  playerId,
  tier,
  size: designSize = 32,
  fallbackLabel,
  name,
  position,
  team,
  eager = false,
}: {
  playerId: string | null | undefined;
  tier?: string | null;
  size?: number;
  /** Initials (or a team code) shown in the ring when there is no photo to load. */
  fallbackLabel?: string | null;
  /** Feeds the shared fallback chain (lib/avatarFallback): monogram initials, position colour, defense team logo. */
  name?: string | null;
  position?: string | null;
  team?: string | null;
  /** Load the photo now instead of when scrolled near. Above-the-fold rows and short ranked lists set it so no circle sits empty. */
  eager?: boolean;
}) {
  // The shared photo scale (lib/playerAnatomy PLAYER_PHOTO_SCALE) is applied here, once, to every caller's design size.
  const size = photoPx(designSize);
  // Keyed by id so a recycled row that now shows a different player retries
  // its photo instead of inheriting the previous player's failure.
  const [failed, setFailed] = useState<{ id: string | null | undefined; keys: string[] }>({ id: playerId, keys: [] });
  const failedKeys = failed.id === playerId ? failed.keys : [];
  const source = pickAvatarSource({ playerId, name, label: fallbackLabel, position, team }, failedKeys);
  // The <img> is server-rendered, so a bad URL can fail BEFORE React hydrates and attaches onError (the event is lost and the
  // browser's broken-image glyph stays). The ref callback checks `complete` at attach time to catch that case; until the photo
  // has loaded the img is invisible, so a failing one never flashes the broken glyph before the initials appear.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const imgRef = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || !img.complete || !img.getAttribute("src")) return;
      if (img.naturalWidth > 0) setLoadedKey(img.getAttribute("src"));
      else if (source.kind !== "monogram") setFailed({ id: playerId, keys: [...failedKeys, source.key] });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source.key, playerId],
  );
  const tierIdentity = resolvePlayerTier(tier);
  // Colour with meaning: the ring is the player's POSITION colour (the "who"). Tier is a separate cue (gem pips / ice ramp); it only
  // colours the ring for a player whose position is unknown.
  const ringPosVar = positionColorVar(position ?? (source.kind === "monogram" ? source.position : undefined));
  const ringColor = `var(${ringPosVar ?? tierIdentity.colorVar})`;
  // --sim-scale is set by the Fantasy Sim shell at desktop widths so photos grow with the screen; 1 everywhere else.
  const px = `calc(${size}px * var(--sim-scale, 1))`;
  // `maxWidth: none` + `flexShrink: 0`: Tailwind's preflight gives every <img> `max-width: 100%`, so in a narrow grid/flex
  // column the width was capped while the fixed height stayed, drawing a tall oval (coridian_ 2026-11-16, Sim lineup).
  // A photo is always a circle; a too-narrow column overflows instead of squashing it.
  const dimension = { width: px, height: px, borderRadius: "50%", maxWidth: "none", flexShrink: 0 };
  // coridian_, 2026-10-18: "The prestige ring is still too small around
  // player PFP's" — a flat 2px border read fine at the 24-32px sizes most
  // list rows use, but PQV's 112px hero avatar (bumped up from 88px
  // earlier today) made the same 2px ring proportionally even thinner.
  // Scales up only for the larger hero-sized avatars; small list rows stay
  // exactly as they were.
  const borderWidth = size >= 80 ? 5 : size >= 40 ? 3 : 2;
  // coridian_: the ring color's meaning is never explained anywhere — a
  // hover tooltip naming the tier is the cheapest fix that doesn't require
  // new on-page UI real estate. Only shown when a caller actually passed a
  // tier (some rows, e.g. League Recaps, render this avatar with no tier
  // concept at all, where resolvePlayerTier's "Depth / Developmental"
  // default would be a misleading tooltip, not a real classification).
  const title = tier ? tierIdentity.semanticLabel : undefined;
  // Same gate as `title`: only a caller-supplied tier can glow, never the
  // untiered DEFAULT_TIER fallback resolvePlayerTier returns for a row with
  // no tier concept at all (e.g. League Recaps).
  const glowIntensity = tier ? tierGlowIntensity(tierIdentity.tierId) : null;
  const glowStyle: GlowStyle | undefined = glowIntensity
    ? {
        // The halo is the player's value level; the ring keeps his position colour.
        "--glow-color": `var(${tierIdentity.colorVar})`,
        "--glow-min": GLOW_STYLE_BY_INTENSITY[glowIntensity].min,
        "--glow-max": GLOW_STYLE_BY_INTENSITY[glowIntensity].max,
        "--glow-duration": GLOW_STYLE_BY_INTENSITY[glowIntensity].duration,
      }
    : undefined;
  // A glowing avatar is wrapped in a box that carries the halo (globals.css `.prestige-glow`: opacity cross-fade between two
  // static shadows, compositor-only); the avatar itself is unchanged.
  const wrap = (avatar: ReactElement) =>
    glowStyle ? (
      <span className="prestige-glow" ref={observeGlow} style={{ ...dimension, ...glowStyle }}>
        {avatar}
      </span>
    ) : (
      avatar
    );

  if (source.kind === "monogram") {
    const posVar = positionColorVar(source.position);
    const posColor = posVar ? `var(${posVar})` : "var(--color-text-muted)";
    return wrap(
      <span
        className="shrink-0"
        style={{
          ...dimension,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          border: `${borderWidth}px solid ${ringColor}`,
          background: posVar ? `color-mix(in srgb, ${posColor} 18%, var(--color-surface-muted))` : "var(--color-surface-muted)",
          color: `color-mix(in srgb, ${posColor} 60%, var(--color-text-primary))`, // pulled toward the text colour so initials stay readable on the tint in both themes
          // The circle's own CSS box is the size reference, not the `size` prop: a shell (the PQV header) may resize the circle
          // with CSS (112px full, 56px peek), and a font sized from the prop overflowed the smaller circle (coridian_, "pqv still
          // opens wrong", 2026-11-14). The label is sized in container-query units of this circle (cqw = 1% of its content width).
          containerType: "inline-size",
          fontWeight: 800,
          lineHeight: 1,
        }}
        title={title}
        aria-hidden
        data-avatar-fallback=""
      >
        {designSize >= 24 ? (
          <span data-avatar-initials="" style={{ fontSize: `max(9px, ${INITIALS_FONT_CQW}cqw)`, whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden" }}>
            {source.label}
          </span>
        ) : null}
      </span>,
    );
  }

  if (source.kind === "helmet") {
    return wrap(
      <span className="shrink-0" style={{ ...dimension, display: "inline-flex", alignItems: "center", justifyContent: "center", border: `${borderWidth}px solid ${ringColor}`, background: "var(--color-surface-muted)" }} title={title} aria-hidden>
        <TeamHelmet team={source.team} size="68%" />
      </span>,
    );
  }

  const imgSrc = optimizedHeadshotUrl(source.url, size);
  return wrap(
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={imgSrc}
      width={size}
      height={size}
      // A big hero photo is usually the page's LCP element: ask for it ahead of the list photos.
      fetchPriority={eager && size >= 80 ? "high" : undefined}
      alt=""
      title={title}
      // Sleeper serves a ~350 px photo for every avatar (20-40 KB) even in a
      // 24-34 px list row; a long ranked list used to start every one of
      // them at once. Off-screen rows now wait until scrolled near, and
      // decoding stays off the main thread. Size is fixed by `dimension`,
      // so deferring the load shifts nothing.
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      style={{ ...dimension, border: `${borderWidth}px solid ${ringColor}`, objectFit: "cover", objectPosition: "top", opacity: loadedKey === imgSrc ? 1 : 0 }}
      className="shrink-0 photo-fade"
      onLoad={() => setLoadedKey(imgSrc)}
      onError={() => setFailed({ id: playerId, keys: [...failedKeys, source.key] })}
    />,
  );
}
