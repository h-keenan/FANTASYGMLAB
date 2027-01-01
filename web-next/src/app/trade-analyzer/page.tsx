import type { Metadata } from "next";
import Link from "next/link";

import { AppCta, SeoPageShell } from "@/components/seo/SeoChrome";
import { PublicTradeAnalyzer } from "@/components/seo/PublicTradeAnalyzer";
import { faqLd, webApplicationLd, webPageLd } from "@/lib/seo/jsonld";
import { absoluteUrl, CHART_PATH, HUB_PATH, OG_IMAGE, TRADE_ANALYZER_PUBLIC_PATH } from "@/lib/seo/site";
import { parseTradeUrl, TRADE_FAQ } from "@/lib/seo/tradeAnalyzer";
import { TRY_TRADE_PRESET } from "@/lib/seo/tradeExample";
import { publicTradeOgImageUrl } from "@/lib/seo/tradeShare";

// The value data loads client-side from /api/public-trade-values, so rendering
// never depends on the value API and the page is always crawlable. Reading
// searchParams in generateMetadata (per-link OG image) makes the route render
// on request instead of at build; the HTML itself is the same shell.

const TITLE = "Is This Trade Fair? Free Fantasy Football Trade Analyzer";
const DESCRIPTION =
  "Wondering if a fantasy football trade is fair? Add the players on each side, pick 1QB or Superflex, and see who wins on value. Free, no account.";
const PAGE_URL = absoluteUrl(TRADE_ANALYZER_PUBLIC_PATH);

const BASE_METADATA: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // Shared links carry ?a=&b= state; they all canonicalize to the clean page.
  alternates: { canonical: PAGE_URL },
  openGraph: { title: TITLE, description: DESCRIPTION, url: PAGE_URL, type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function toSearch(params: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query.set(key, value);
  }
  return query.toString();
}

/**
 * A shared link (?a=&b=&f=&tep=) previews its own trade: og:image points at
 * the public per-trade card (/share-card/public-trade), drawn from public
 * values only. Anything else keeps the generic card. Canonical stays the
 * clean page so shared variants never split SEO.
 */
export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const image = publicTradeOgImageUrl(parseTradeUrl(toSearch(await searchParams)));
  if (!image) return BASE_METADATA;
  const card = { url: image, width: 1200, height: 630, alt: "A dynasty trade checked on FantasyDesk" };
  return {
    ...BASE_METADATA,
    openGraph: { ...BASE_METADATA.openGraph, images: [card] },
    twitter: { ...BASE_METADATA.twitter, images: [image] },
  };
}

const STEPS = [
  "Search for the players you would send and add them to You send.",
  "Search for the players you would get back and add them to You get.",
  "Pick 1QB or Superflex, and turn on tight end premium if your league uses it.",
  "Read the verdict: both totals, who wins on value, and how much value it would take to even it out.",
];

export default function TradeAnalyzerPublicPage() {
  return (
    <SeoPageShell
      crumbs={[
        { name: "FantasyDesk", path: "/" },
        { name: "Dynasty tools", path: HUB_PATH },
        { name: "Trade analyzer", path: TRADE_ANALYZER_PUBLIC_PATH },
      ]}
      kicker="Free tool"
      title="Fantasy Football Trade Analyzer"
      intro="Is this trade fair? Add who you give and who you get, and see who wins on value."
      jsonLd={[
        webPageLd({ name: TITLE, description: DESCRIPTION, path: TRADE_ANALYZER_PUBLIC_PATH }),
        webApplicationLd({ name: "FantasyDesk Trade Analyzer", description: DESCRIPTION, path: TRADE_ANALYZER_PUBLIC_PATH }),
        faqLd(TRADE_FAQ),
      ]}
    >
      <noscript>
        <p className="text-sm">The trade analyzer needs JavaScript to search players and total the values.</p>
      </noscript>
      <PublicTradeAnalyzer example={TRY_TRADE_PRESET} />
      <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="trade-intro-more">
        We total each side and tell you who wins on value, with no account needed. It works for 1QB and Superflex dynasty leagues.
      </p>

      {/* The tool comes first; the how-to is one collapsed module under it (native <details>: still in the HTML for crawlers and without JS). */}
      <details className="glass-surface group p-4" data-testid="trade-how-to">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3" style={{ minHeight: "var(--touch-target-min)" }}>
          <span className="flex min-w-0 flex-col">
            <h2 id="how-it-works" className="m-0" style={{ font: "var(--type-section-title)" }}>
              How to use the trade analyzer
            </h2>
            <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {STEPS.length} steps, and where the values come from
            </span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-sm font-bold transition-transform group-open:rotate-180" style={{ color: "var(--color-accent)" }}>
            &#9662;
          </span>
        </summary>
        <div className="mt-3 flex flex-col gap-2">
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            Values are FantasyDesk dynasty values for a default 12-team PPR league, refreshed daily. For the full list see
            the{" "}
            <Link href={CHART_PATH} className="underline" style={{ color: "var(--color-accent)" }}>
              dynasty trade value chart
            </Link>{" "}
            or read{" "}
            <Link href="/methodology" className="underline" style={{ color: "var(--color-accent)" }}>
              how we value players
            </Link>
            .
          </p>
        </div>
      </details>

      {/* One accordion (native <details>: the answers stay in the HTML for crawlers and work without JS). */}
      <details className="glass-surface group p-4" data-testid="trade-faq">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3" style={{ minHeight: "var(--touch-target-min)" }}>
          <span className="flex min-w-0 flex-col">
            <h2 id="faq" className="m-0" style={{ font: "var(--type-section-title)" }}>
              Trade analyzer FAQ
            </h2>
            <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
              {TRADE_FAQ.length} quick answers about this tool
            </span>
          </span>
          <span aria-hidden="true" className="shrink-0 text-sm font-bold transition-transform group-open:rotate-180" style={{ color: "var(--color-accent)" }}>
            &#9662;
          </span>
        </summary>
        <dl className="mt-3 flex flex-col gap-3">
          {TRADE_FAQ.map((item) => (
            <div key={item.q} className="flex flex-col gap-1">
              <dt className="text-sm font-bold">{item.q}</dt>
              <dd className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {item.a}
              </dd>
            </div>
          ))}
        </dl>
      </details>

      <AppCta
        title="Know if the trade works for your team"
        body="This page can only compare values. Connect your league and FantasyDesk checks your lineup, your needs and your trade partner, then suggests counter-offers."
      />
    </SeoPageShell>
  );
}
