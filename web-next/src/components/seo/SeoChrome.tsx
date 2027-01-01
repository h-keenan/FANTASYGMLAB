import Link from "next/link";
import type { ReactNode } from "react";

import { NavDestinationGlyph, type NavGlyphName } from "@/components/NavDestinationGlyph";
import { TrackedCtaLink, TrackedTextLink } from "@/components/TrackedCtaLink";
import { LANDING_CONNECT_PATH } from "@/lib/landingEntry";
import { ValuesCredit } from "@/components/ValuesCredit";
import {
  FANTASY_SIM_QUICKSTART_PATH,
  playoffSosInSeason,
  PLAYOFF_SOS_PATH,
  ROOKIE_RANKINGS_PATH,
  rookieContentInSeason,
  SAMPLE_LEAGUE_PATH,
  seasonMoment,
  withUtm,
} from "@/lib/seasonalLanding";
import { breadcrumbLd, serializeLd, type Crumb } from "@/lib/seo/jsonld";
import { CHART_PATH, HUB_PATH, POSITION_NAMES, RANKINGS_PATH, SEO_POSITIONS, TRADE_ANALYZER_PUBLIC_PATH } from "@/lib/seo/site";

/** Server-rendered JSON-LD script(s). */
export function JsonLd({ data }: { data: readonly unknown[] }) {
  return (
    <>
      {data.map((entry, index) => (
        <script key={index} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeLd(entry) }} />
      ))}
    </>
  );
}

export function Breadcrumbs({ crumbs }: { crumbs: readonly Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs" style={{ color: "var(--color-text-muted)" }}>
      <ol className="flex flex-wrap items-center gap-1">
        {crumbs.map((crumb, index) => (
          <li key={crumb.path} className="flex items-center gap-1">
            {index > 0 ? <span aria-hidden="true">/</span> : null}
            {index === crumbs.length - 1 ? (
              <span aria-current="page">{crumb.name}</span>
            ) : (
              <Link href={crumb.path} className="underline">
                {crumb.name}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * An offseason page with nothing to rank: says so once, then where to look instead (real pages, each a 44px link).
 */
export function NothingToRank({ text, links }: { text: string; links: readonly { href: string; label: string }[] }) {
  return (
    <section className="glass-surface flex flex-col gap-2 p-4" data-testid="seo-nothing-to-rank">
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {text}
      </p>
      <ul className="flex flex-col">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="tap-link text-sm font-bold underline" style={{ color: "var(--color-accent)" }}>
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Links to every spoke; rendered at the bottom of each SEO page. */
export function SpokeNav({ className = "" }: { className?: string }) {
  const moment = seasonMoment();
  const links = [
    // Season-gated pages are linked only while they are timely (and have data).
    ...(playoffSosInSeason(moment) ? [{ href: PLAYOFF_SOS_PATH, label: "Fantasy playoff strength of schedule", glyph: "playoffOdds" as NavGlyphName }] : []),
    ...(rookieContentInSeason(moment) ? [{ href: ROOKIE_RANKINGS_PATH, label: "Dynasty rookie rankings", glyph: "collegeScouting" as NavGlyphName }] : []),
    ...SEO_POSITIONS.map((p) => ({ href: RANKINGS_PATH(p), label: `Dynasty ${POSITION_NAMES[p].upper} rankings`, glyph: "leagueRankings" as NavGlyphName })),
    { href: TRADE_ANALYZER_PUBLIC_PATH, label: "Fantasy football trade analyzer", glyph: "tradeAnalyzer" as NavGlyphName },
    { href: CHART_PATH, label: "Dynasty trade value chart", glyph: "tradeHub" as NavGlyphName },
    { href: HUB_PATH, label: "All dynasty tools", glyph: "dashboard" as NavGlyphName },
    { href: "/methodology", label: "How we value players", glyph: "news" as NavGlyphName },
  ];
  return (
    <nav aria-label="More dynasty tools" className={`flex flex-col gap-2 ${className}`.trim()}>
      <h2 style={{ font: "var(--type-section-title)" }}>More dynasty tools</h2>
      <ul className="seo-tool-grid" data-testid="seo-tool-grid">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="glass-surface seo-tool-chip">
              <span className="seo-tool-chip-icon">
                <NavDestinationGlyph name={link.glyph} size={18} />
              </span>
              <span className="seo-tool-chip-label">{link.label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The landing's connect entry with this page's campaign tags (the UTM query goes before the #get-started hash). */
export function connectHref(campaign: string, content?: string): string {
  const [path, hash = ""] = LANDING_CONNECT_PATH.split("#");
  return `${withUtm(path, "seo", campaign, content)}#${hash}`;
}

/**
 * One slim line high on a public SEO page: what connecting a league gives on THIS page, and one button into the connect entry
 * (the same place the landing's main button goes). Free, no card: the landing says the same. Clicks count as `seo_cta_clicked`
 * with destination `connect_league`. The bottom AppCta keeps the fuller pitch.
 */
export function ConnectNudge({
  text,
  campaign = "seo_page",
  content,
  className = "",
}: {
  text: string;
  campaign?: string;
  content?: string;
  className?: string;
}) {
  return (
    <aside aria-label="Connect your league" className={`glass-surface flex items-center justify-between gap-3 px-3 py-2 ${className}`.trim()} data-testid="seo-connect-nudge">
      <p className="min-w-0 flex-1 text-sm font-semibold">{text}</p>
      <TrackedCtaLink href={connectHref(campaign, content)} surface={`${campaign}_top`} destination="connect_league" variant="primary" size="sm" className="shrink-0 whitespace-nowrap">
        Connect free
      </TrackedCtaLink>
    </aside>
  );
}

/**
 * Conversion block at the bottom of every public SEO page: ONE primary action (connect your league, free) and two quiet text links
 * (the no-account sample league, the Fantasy Sim quickstart). Links carry UTM tags (utm_medium=site_cta, utm_campaign=`campaign`,
 * utm_content=`content`) and clicks are counted as `seo_cta_clicked`; site_cta tags never override a real acquisition touch
 * (lib/attribution.ts).
 */
export function AppCta({
  title,
  body,
  campaign = "seo_page",
  content,
}: {
  title: string;
  body: string;
  campaign?: string;
  content?: string;
}) {
  const link = (href: string) => withUtm(href, "seo", campaign, content);
  return (
    <section className="glass-surface flex flex-col gap-3 p-4" aria-label="Open FantasyDesk">
      <h2 style={{ font: "var(--type-section-title)" }}>{title}</h2>
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {body}
      </p>
      <TrackedCtaLink href={connectHref(campaign, content)} surface={campaign} destination="connect_league" variant="primary" fullWidth>
        Connect my league, free
      </TrackedCtaLink>
      <div className="flex flex-wrap items-center gap-x-4">
        <TrackedTextLink href={link(SAMPLE_LEAGUE_PATH)} surface={campaign} destination="sample_league">
          Try a sample league
        </TrackedTextLink>
        <TrackedTextLink href={link(FANTASY_SIM_QUICKSTART_PATH)} surface={campaign} destination="fantasy_sim_quickstart">
          Play a quick Fantasy Sim game
        </TrackedTextLink>
      </div>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Connecting is free and needs no card. The sample league and Fantasy Sim need no account.
      </p>
    </section>
  );
}

/** Shared page frame: breadcrumbs, H1, intro, last-updated line, optional connect line, body, footer links, credit. */
export function SeoPageShell({
  crumbs,
  kicker,
  title,
  intro,
  updated,
  jsonLd,
  children,
  headless = false,
  wide = false,
  nudge,
}: {
  crumbs: readonly Crumb[];
  kicker: string;
  title: string;
  intro: string;
  updated?: string;
  jsonLd: readonly unknown[];
  children: ReactNode;
  /** Skip the kicker / h1 / intro block: the page body carries its own h1 (the player page hero). Breadcrumbs and the updated line stay. */
  headless?: boolean;
  /** App-width frame instead of the prose width (pages with a two-column desktop layout). */
  wide?: boolean;
  /** The slim connect line right under the title block (ConnectNudge): what connecting gives on this page. */
  nudge?: { text: string; campaign: string; content?: string };
}) {
  return (
    <main className={`page-shell page-shell-prose${wide ? " pp-wide" : ""}`}>
      <JsonLd data={[breadcrumbLd(crumbs), ...jsonLd]} />
      <div className="flex flex-col gap-2">
        <Breadcrumbs crumbs={crumbs} />
        {headless ? null : (
          <>
            <p className="text-xs font-bold " style={{ color: "var(--color-accent)", letterSpacing: "0.03em" }}>
              {kicker}
            </p>
            <h1 style={{ font: "var(--font-page-title)" }}>{title}</h1>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {intro}
            </p>
          </>
        )}
        {updated ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Last updated <time dateTime={updated}>{updated}</time>
          </p>
        ) : null}
      </div>
      {nudge ? <ConnectNudge {...nudge} /> : null}
      {children}
      <SpokeNav />
      {/* FantasyCalc Terms of Usage: visible credit linking to fantasycalc.com on every page showing
          values derived from their data, in the initial no-JS HTML. */}
      <ValuesCredit />
    </main>
  );
}
