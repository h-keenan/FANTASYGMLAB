import type { CSSProperties, ReactNode } from "react";

import { EXPAND_ROW_MIN_HEIGHT } from "@/components/ui/ExpandHeader";
import { SlowLoadNote } from "@/components/SlowLoadNote";
import { pageTabFamily, type PageTabFamilyKey } from "@/lib/pageFamilies";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { Tile } from "@/components/ui/Tile";
import { ALSO_TODAY_KEYS, type AlsoTodayKey } from "@/lib/todayFirst";
import { avatarSize, PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER, type AvatarTier } from "@/lib/playerAnatomy";
import { BENTO_GAP, BENTO_HERO_HEIGHT, BENTO_HERO_PHONE_HEIGHT, BENTO_SLOTS } from "@/lib/todayBento";

/**
 * The shared skeleton set (web twin of mobile SkeletonBlock / SkeletonCard /
 * SkeletonRows). Every per-layout skeleton is composed from these so the
 * shimmer, radius and spacing are defined once (`.pqv-skeleton-line` in
 * globals.css; the shimmer stops under `prefers-reduced-motion`). Decorative:
 * every composite below is `aria-hidden`; a page-level skeleton (`SkeletonPage`
 * or a template's `loading` prop) adds ONE `role="status"` name.
 *
 * Content-shaped sets (docs/ui-patterns.md, "Loading identity"): avatar circle,
 * header, hero, tab strip, module, player row, trade card, whole page. The
 * shared templates (CompactModule, PlayerAccordionRow, TradeCompactCard,
 * StatusHeader, PageTabBar) take a `loading` prop and render these, so a
 * loading page keeps the exact silhouette of the loaded one. This file is the
 * only place that may draw a loading placeholder (see skeletonScan.test.ts);
 * mobile twin: mobile/src/components/Skeleton.tsx.
 */
export function SkeletonBlock({
  width = "100%",
  height = 16,
  radius,
  className = "",
  style,
  ...rest
}: {
  width?: number | string;
  height?: number | string;
  radius?: string;
  className?: string;
  style?: CSSProperties;
  "data-fgl-this-week-trade-pending"?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`pqv-skeleton-line ${className}`.trim()}
      style={{ width, height, ...(radius ? { borderRadius: radius } : {}), ...style }}
      {...rest}
    />
  );
}

/** A glass card holding `lines` text-line blocks (last one shorter). */
export function SkeletonCard({ lines = 3, className = "", style }: { lines?: number; className?: string; style?: CSSProperties }) {
  return (
    <div className={`glass-surface flex flex-col gap-3 p-4 ${className}`.trim()} style={style} aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <SkeletonBlock key={index} width={index === lines - 1 ? "60%" : "100%"} height={index === 0 ? 18 : 14} />
      ))}
    </div>
  );
}

/** Avatar-left, two-line-right list rows. */
export function SkeletonRows({ count = 5 }: { count?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center gap-3">
          <SkeletonBlock width={40} height={40} radius="var(--radius-pill)" />
          <div className="flex flex-1 flex-col gap-2">
            <SkeletonBlock width="70%" height={14} />
            <SkeletonBlock width="45%" height={11} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** The round placeholder where a player (or team) avatar will be. Sizes follow the avatar density tiers. */
export function SkeletonAvatar({ tier = "row", size }: { tier?: AvatarTier; size?: number }) {
  const px = size ?? avatarSize(tier);
  return <SkeletonBlock width={px} height={px} radius="var(--radius-pill)" style={{ flexShrink: 0 }} />;
}

/** A PlayerAccordionRow silhouette: avatar, name + meta lines, one trailing number. Same photo size and minimum height as the real row, so a list does not move when it fills in. */
export function SkeletonPlayerRow({ tier = PLAYER_ROW_TIER, trailing = true, className = "" }: { tier?: AvatarTier; trailing?: boolean; className?: string }) {
  return (
    <div className={`flex min-w-0 items-center gap-3 ${className}`.trim()} style={{ minHeight: tier === "dense" ? "var(--touch-target-min)" : PLAYER_ROW_MIN_HEIGHT, padding: "0.125rem 0.5rem" }} aria-hidden="true" data-testid="skeleton-player-row">
      <SkeletonAvatar tier={tier} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <SkeletonBlock width="55%" height={14} />
        <SkeletonBlock width="38%" height={11} />
      </div>
      {trailing ? <SkeletonBlock width={34} height={26} /> : null}
    </div>
  );
}

/** A stack of player rows with the real list's hairlines. */
export function SkeletonPlayerRows({ count = 4, tier = PLAYER_ROW_TIER }: { count?: number; tier?: AvatarTier }) {
  return (
    <div className="flex flex-col" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} style={index === 0 ? undefined : { borderTop: "1px solid color-mix(in srgb, var(--color-border) 55%, transparent)" }}>
          <SkeletonPlayerRow tier={tier} />
        </div>
      ))}
    </div>
  );
}

/** A page title + one muted subtitle line (PageTitle / Header). */
export function SkeletonHeader({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <div className="flex flex-col gap-2" aria-hidden="true" data-testid="skeleton-header">
      <SkeletonBlock width="52%" height={26} />
      {subtitle ? <SkeletonBlock width="34%" height={12} /> : null}
    </div>
  );
}

/**
 * The top tab strip (PageTabBar / PillRow glass): `count` pills in a glass bar. Hidden on phones, like the real
 * PageTabBar (its tabs live in the bottom pill there, which is derived from the route and never loads).
 */
export function SkeletonTabs({ count = 4 }: { count?: number }) {
  return (
    <div className="glass-surface flex items-center gap-2 overflow-hidden p-1.5 max-md:hidden lg:hidden" style={{ minHeight: "var(--touch-target-min)", borderRadius: "var(--radius-pill)" }} aria-hidden="true" data-testid="skeleton-tabs">
      {Array.from({ length: count }, (_, index) => (
        <SkeletonBlock key={index} height={32} radius="var(--radius-pill)" style={{ flex: 1, minWidth: 0 }} />
      ))}
    </div>
  );
}

/** The hero zone (Today / team status / player hero): a ring-or-avatar, kicker, headline and a supporting line in one glass card. */
export function SkeletonHero({ minHeight = 150 }: { minHeight?: number }) {
  return (
    <div className="glass-surface flex items-center gap-3 p-4" style={{ minHeight }} aria-hidden="true" data-testid="skeleton-hero">
      <SkeletonAvatar size={54} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <SkeletonBlock width="30%" height={10} />
        <SkeletonBlock width="80%" height={18} />
        <SkeletonBlock width="60%" height={13} />
      </div>
    </div>
  );
}

/** The Today matchup hero's silhouette: holds the loaded card's phone height (`BENTO_HERO_PHONE_HEIGHT`; desktop `BENTO_HERO_HEIGHT`). */
export function SkeletonTodayHero() {
  return (
    <div className="glass-surface flex flex-col items-center gap-3 p-4 lg:!h-[var(--hero-min-height)]" style={{ height: BENTO_HERO_PHONE_HEIGHT, "--hero-min-height": `${BENTO_HERO_HEIGHT}px` } as CSSProperties} aria-hidden="true" data-testid="skeleton-today-hero">
      <SkeletonBlock width="32%" height={10} />
      <div className="flex w-full items-center justify-between gap-3">
        <SkeletonAvatar size={52} />
        <SkeletonBlock width="38%" height={30} />
        <SkeletonAvatar size={52} />
      </div>
      <SkeletonBlock width="100%" height={6} />
      <SkeletonBlock width="70%" height={13} />
    </div>
  );
}

/**
 * Today's bento tiles while the matchup read settles: the loaded tiles' own `Tile` shell (same slots, spans and fixed heights
 * from `lib/todayBento.ts`) holding a few shimmer lines, so nothing moves when the content lands.
 */
export function SkeletonBentoGrid() {
  return (
    <div className="bento-rows grid grid-cols-2" style={{ gap: BENTO_GAP }} aria-hidden="true" data-testid="skeleton-bento">
      {BENTO_SLOTS.map((slot) => (
        <Tile key={slot.key} kicker="" span={slot.span} loading testId={`skeleton-tile-${slot.key}`} className={ALSO_TODAY_KEYS.includes(slot.key as AlsoTodayKey) ? "today-phone-folded" : ""}>
          <SkeletonBlock width={slot.span === 2 ? "46%" : "52%"} height={slot.span === 2 ? 22 : 28} />
          <SkeletonBlock width="68%" height={12} />
        </Tile>
      ))}
    </div>
  );
}

/**
 * The phone "Also today" group's silhouette (three short rows in ONE glass surface: category tile, face, a title and a sub line,
 * a chip, a chevron). Below 1024 it stands in for the lineup / waiver / trade / news tiles (those skeleton tiles fold away there, as
 * the loaded tiles do), so the page does not jump when the rows fill in. Hidden from 1024 up, like the loaded group.
 */
export function SkeletonAlsoToday() {
  return (
    <div className="flex flex-col gap-2 lg:hidden" aria-hidden="true" data-testid="skeleton-also-today">
      <SkeletonBlock width="26%" height={14} />
      <div className="glass-surface flex list-none flex-col overflow-hidden p-0">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-2" style={{ minHeight: "var(--touch-target-min)", ...(i > 0 ? { borderTop: "1px solid var(--color-border)" } : null) }}>
            <SkeletonBlock width={28} height={28} />
            <SkeletonBlock width={36} height={36} />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <SkeletonBlock width="62%" height={14} />
              <SkeletonBlock width="38%" height={11} />
            </span>
            <SkeletonBlock width={56} height={22} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A CompactModule silhouette: title line, one or two summary lines, the expand mark. */
export function SkeletonModule({ lines = 2, className = "" }: { lines?: number; className?: string }) {
  return (
    <div className={`glass-surface flex min-w-0 flex-col gap-1.5 p-3 ${className}`.trim()} style={{ minHeight: EXPAND_ROW_MIN_HEIGHT }} aria-hidden="true" data-testid="skeleton-module">
      <SkeletonBlock width="28%" height={10} />
      {Array.from({ length: Math.max(1, Math.min(2, lines)) }, (_, index) => (
        <SkeletonBlock key={index} width={index === 0 ? "88%" : "58%"} height={13} />
      ))}
    </div>
  );
}

/** One Play tile of the Fantasy Sim home (`min-h-28`: a glyph well, a name and a line). Also the held place of a tile whose switch has not answered yet. */
export function SkeletonTile() {
  return (
    <div className="glass-surface flex min-h-28 flex-col items-start gap-2 p-3" aria-hidden="true" data-testid="skeleton-tile">
      <SkeletonAvatar tier="card" size={40} />
      <SkeletonBlock width="56%" height={16} />
      <SkeletonBlock width="74%" height={12} />
    </div>
  );
}

/** The Fantasy Sim home while its switches answer: the title, the Play tiles, the list of your games, the explainer. Same wrappers as the loaded page. */
export function SkeletonSimHome() {
  return (
    <SkeletonRegion label="Fantasy Sim" className="flex flex-col gap-3">
      <SkeletonBlock width="44%" height={34} />
      <DeskColumns
        sideSize="wide"
        main={
          <div className="flex flex-col gap-2">
            <SkeletonBlock width="22%" height={14} />
            <div className="grid grid-cols-2 gap-3">
              <SkeletonTile />
              <SkeletonTile />
              <SkeletonTile />
              <SkeletonTile />
            </div>
          </div>
        }
        side={
          <>
            <div className="flex flex-col gap-2">
              <SkeletonBlock width="42%" height={14} />
              <div className="glass-surface p-2">
                <SkeletonPlayerRows count={3} tier="card" />
              </div>
            </div>
            <SkeletonModule />
          </>
        }
      />
    </SkeletonRegion>
  );
}

/** A TradeCompactCard silhouette: title, a give and a get side of avatar rows, the fairness meter. */
export function SkeletonTradeCard({ assets = 2 }: { assets?: number }) {
  return (
    <div className="glass-surface flex min-w-0 flex-col gap-2 p-3" style={{ borderRadius: "var(--radius-panel)" }} aria-hidden="true" data-testid="skeleton-trade-card">
      <SkeletonBlock width="46%" height={14} />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {[0, 1].map((side) => (
          <div key={side} className="flex min-w-0 flex-col gap-1">
            <SkeletonBlock width="24%" height={10} />
            {Array.from({ length: side === 0 ? assets : Math.max(1, assets - 1) }, (_, index) => (
              <SkeletonPlayerRow key={index} tier="card" trailing={false} />
            ))}
          </div>
        ))}
      </div>
      <SkeletonBlock height={8} radius="var(--radius-pill)" />
    </div>
  );
}

/** A StatusHeader silhouette: ring + headline, three mini stats, three player rows, the primary button. */
export function SkeletonStatusHeader({ rows = 3 }: { rows?: number }) {
  return (
    <div className="glass-surface flex flex-col gap-3 p-4" aria-hidden="true" data-testid="skeleton-status-header">
      <div className="flex items-center gap-3">
        <SkeletonAvatar size={54} />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <SkeletonBlock width="30%" height={10} />
          <SkeletonBlock width="78%" height={16} />
          <SkeletonBlock width="55%" height={12} />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((index) => (
          <SkeletonBlock key={index} height={46} radius="var(--radius-card, 12px)" />
        ))}
      </div>
      <SkeletonPlayerRows count={rows} />
      <SkeletonBlock height={44} radius="var(--radius-control)" />
    </div>
  );
}

/** One named loading region: the single `role="status"` a screen reader hears. Wrap composites in it when no template owns the name. */
export function SkeletonRegion({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={`Loading ${label}`} className={className}>
      {children}
      <SlowLoadNote />
    </div>
  );
}

function SkeletonListBody() {
  return (
    <>
      <SkeletonBlock height={44} radius="var(--radius-control)" />
      <div className="glass-surface p-2">
        <SkeletonPlayerRows count={7} />
      </div>
    </>
  );
}

/** The right column of a wide page while it loads: hidden below 1440px, where the page has no right column. */
function SkeletonRail() {
  return (
    <div className="desk-only glass-surface flex flex-col gap-3 p-4" style={{ minHeight: "14rem" }}>
      <SkeletonBlock width="50%" height={16} />
      <SkeletonBlock width="100%" height={60} />
      <SkeletonBlock width="100%" height={60} />
    </div>
  );
}

export type SkeletonLayout = "dashboard" | "list" | "detail" | "cards";

/**
 * A whole page, content-shaped: header, optional tab strip, then the body for the page's family. It is what every route
 * shows while auth or its first fetch resolves (LoadingScreen wraps it), so the page frame never flashes a splash and
 * then rebuilds. `list`: player rows (Players, Waivers, Roster); `dashboard`: status header + modules (Today, Team);
 * `cards`: trade cards (Trade Hub / Finder / History); `detail`: hero + modules (a player or league page).
 */
export function SkeletonPage({ label, layout = "dashboard", family, wide = false, app = false }: { label: string; layout?: SkeletonLayout; family?: PageTabFamilyKey; wide?: boolean; app?: boolean }) {
  const tabs = family ? pageTabFamily(family).tabs.length : 0;
  return (
    <main className={wide ? "page-shell page-shell-desk" : app ? "page-shell page-shell-app" : "page-shell"} aria-busy="true" data-testid="skeleton-page" data-layout={layout}>
      <SkeletonRegion label={label} className="flex flex-col gap-[var(--page-gap,1rem)]">
        <SkeletonHeader />
        {tabs > 0 ? <SkeletonTabs count={tabs} /> : null}
        {layout === "dashboard" ? (
          <>
            <SkeletonStatusHeader />
            <SkeletonModule />
            <SkeletonModule />
            <SkeletonModule />
          </>
        ) : null}
        {layout === "list" ? (
          wide ? (
            <DeskColumns main={<SkeletonListBody />} side={<SkeletonRail />} />
          ) : (
            <SkeletonListBody />
          )
        ) : null}
        {layout === "cards" ? (
          wide ? (
            <DeskColumns sideSize="half" main={<><SkeletonTradeCard /><SkeletonTradeCard /></>} side={<SkeletonTradeCard assets={1} />} />
          ) : (
            <>
              <SkeletonTradeCard />
              <SkeletonTradeCard />
              <SkeletonTradeCard assets={1} />
            </>
          )
        ) : null}
        {layout === "detail" ? (
          wide ? (
            <DeskColumns sideSize="wide" main={<><SkeletonHero /><SkeletonModule /></>} side={<><SkeletonModule /><SkeletonModule /></>} />
          ) : (
            <>
              <SkeletonHero />
              <SkeletonModule />
              <SkeletonModule />
              <SkeletonModule />
            </>
          )
        ) : null}
      </SkeletonRegion>
    </main>
  );
}

/** Inline text-line placeholder for a small region that is still loading (a tab body, a sheet section). Names itself once for screen readers. */
export function SkeletonText({ lines = 3, label, className = "" }: { lines?: number; label: string; className?: string }) {
  return (
    <SkeletonRegion label={label} className={`flex flex-col gap-2 ${className}`.trim()}>
      {Array.from({ length: lines }, (_, index) => (
        <SkeletonBlock key={index} width={index === lines - 1 ? "55%" : index === 0 ? "92%" : "78%"} height={13} />
      ))}
    </SkeletonRegion>
  );
}

/** Player-row skeleton with its own status name: the loading body of a list region. */
export function SkeletonList({ label, count = 4, tier = PLAYER_ROW_TIER }: { label: string; count?: number; tier?: AvatarTier }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonPlayerRows count={count} tier={tier} />
    </SkeletonRegion>
  );
}
