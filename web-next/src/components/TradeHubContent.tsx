import { EMPTY_COPY } from "@/lib/pageCopy";
import { FreeLimitNote } from "@/components/FreeLimitNote";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { useHeaderContext } from "@/lib/headerContext";
import Link from "next/link";
import { ButtonLink } from "@/components/Button";
import { useMemo, useState, type ReactNode } from "react";

import type { TradeHubResponse } from "@/lib/api";
import { RemoveLeagueAction } from "@/components/RemoveLeagueAction";
import { LEAGUE_DELETED_REASON } from "@/lib/notReadyMessages";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { tradeHubInfoLines } from "@/lib/beginnerScreenHelp";
import { AccentCard } from "@/components/AccentCard";
import { EmptyState } from "@/components/EmptyState";
import { TradeHubFilters } from "@/components/TradeHubFilters";
import { filterTradeIdeas } from "@/lib/tradeHubFilters";
import { TradeHubHoldCard } from "@/components/TradeHubHoldCard";
import { DeadlineCard } from "@/components/DeadlineCard";
import { TradeIdeaCardView } from "@/components/TradeIdeaCard";
import { MultiTeamIdeasSection } from "@/components/MultiTeamIdeasSection";
import { isEspnLeagueId } from "@/lib/leaguePlatform";
import { TRADE_HUB_UPGRADE_LABEL, tradeHubGateBody, tradeHubGateTitle } from "@/lib/tradeHubGate";
import { TradesTabBar } from "@/components/TradesTabBar";
import { TradeHeroCard } from "@/components/TradeHeroCard";
import { LargeTitle, SectionTitle } from "@/components/ui/TitleKit";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TRADE_HUB_COPY } from "@/lib/tradeHeroView";
import { tradeHubReasonMessage } from "@/lib/tradeHubPresentation";
import { ValueSignalsCard } from "@/components/ValueSignalsCard";
import { ValuesCredit } from "@/components/ValuesCredit";
import { PageTitle } from "@/components/PageTitle";
import { AllTradesSection } from "@/components/AllTradesSection";
import { Icon } from "@/components/ui/Icon";

/**
 * Ports modules/trade_hub_ui.py's render_trade_idea_card (the "You Send /
 * You Get" summary card, heavily reworked across tonight's PRs #1050/#1057/
 * #1058/#1063/#1066/#1068) for Revision 3. Reads from the exact same
 * GET .../trade-hub endpoint mobile's TradeHubScreen.tsx already calls —
 * no duplicated idea-generation or scoring logic here, only presentation.
 * The card itself (TradeIdeaCardView) now lives in TradeIdeaCard.tsx
 * (Revision 17 extraction) since Trade Finder's results render the exact
 * same TradeIdea wire shape.
 *
 * Deliberately NOT covered, matching the quick-view/full-detail split
 * coridian_ drew on 2026-10-13 ("quick views should show identity +
 * headline verdict, full analysis behind the tap"): Trade Analyzer (a
 * different shape, verdict-driven rather than a ranked board — see
 * TradeAnalyzerContent.tsx), the strategy/evaluation-lens selectors (Trade
 * Hub's own setup row — this page uses the same retool/Dynasty defaults
 * GET .../trade-hub itself defaults to), and the share-to-propose / Trade
 * Outcomes flow (there's no in-app trade-submission API; that's a
 * PNG-export feature, not core page parity).
 */

/** The posture sentence (server: trade_hub_engine.posture_sentence), plus the
 * beginner explanation, shown behind the "?" next to the page name. */
function TradeHubInfo({ sentence }: { sentence?: string | null }) {
  const copy = useExperienceCopy();
  const lines = tradeHubInfoLines(copy, sentence);
  return (
    <div className="flex flex-col gap-1">
      {lines.map((line, index) => (
        <p key={line} style={index > 0 || !sentence ? { color: "var(--color-text-muted)" } : undefined}>
          {line}
        </p>
      ))}
    </div>
  );
}

export function TradeHubContent({
  leagueId,
  leagueName,
  data,
  lens = "Dynasty",
  highlightPlayerId,
  refreshNotice,
}: {
  /** The "could not refresh" strip the page shows while the last good board stays on screen. */
  refreshNotice?: ReactNode;
  leagueId: string;
  leagueName: string;
  data: TradeHubResponse;
  /** The valuation lens these ideas were generated under — threaded down to
   * ShareTradeButton so its share-card fetch asks for the SAME idea the
   * board actually rendered (strategy/lens are both part of the server's
   * idea-identity cache key — see services/mobile_api_service.py's
   * GET .../trade-hub/{id}/share-card.png docstring). */
  lens?: string;
  /** Recommendation-compliance audit, Check 3 — a GM Plan/Dashboard trade
   * tile's named player (?playerId=, see gamePlanTileHref), threaded down so
   * whichever idea actually involves this player auto-expands, highlights,
   * and scrolls into view instead of leaving the user to re-find it among
   * every other idea on the board. Stale/absent ids simply match nothing. */
  highlightPlayerId?: string;
}) {
  const [filter, setFilter] = useState<{ impact: string | null; position: string | null }>({ impact: null, position: null });
  // "For You" (your own ideas) / "All Trades" (ideas across every roster in the league): the app's Trade Hub tabs.
  const [viewMode, setViewMode] = useState<"for_you" | "all_trades">("for_you");
  const visibleIdeas = useMemo(() => filterTradeIdeas(data.ideas, filter), [data.ideas, filter]);
  // The header ribbon (UI pass 7): the glanceable fact of this page.
  useHeaderContext(data.ideas.length > 0 ? [{ key: "ideas", text: `${data.ideas.length} trade ${data.ideas.length === 1 ? "idea" : "ideas"}` }] : []);
  // The hero is the top visible idea; the list below holds the rest ("More ideas").
  const heroIdea = visibleIdeas[0] ?? null;
  const ideaHighlighted = (idea: (typeof data.ideas)[number]) =>
    Boolean(highlightPlayerId && [...idea.package.send, ...idea.package.receive].some((asset) => asset.player_id === highlightPlayerId));
  const heroHighlighted = heroIdea ? ideaHighlighted(heroIdea) : false;
  const moreIdeas = visibleIdeas.slice(1);
  const notice = data.reason ? tradeHubReasonMessage(data.reason) : null;
  if (notice) {
    return (
      <main className="flex-1 flex flex-col gap-4 items-center justify-center px-4">
        <TradesTabBar leagueId={leagueId} leagueName={leagueName} active="trade_hub" />
        {data.hold ? (
          <div className="w-full max-w-3xl">
            <TradeHubHoldCard hold={data.hold} />
          </div>
        ) : (
          <div className="w-full max-w-3xl">
            <AccentCard as="section" accent="var(--color-information)" compact>
              <p className="text-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>
                {notice}
              </p>
              {data.reason === LEAGUE_DELETED_REASON ? (
                <div className="mt-3">
                  <RemoveLeagueAction leagueId={leagueId} />
                </div>
              ) : null}
            </AccentCard>
          </div>
        )}
      </main>
    );
  }

  const entitlement = data.entitlement;

  return (
    <main className="page-shell page-shell-desk">
      <TradesTabBar leagueId={leagueId} leagueName={leagueName} active="trade_hub" />
      {/* Row 1: the title, the view switch and the top idea on the left; the filters, the free-limit note and the deadline card on the right. */}
      <DeskColumns
        sideSize="wide"
        main={
      <>
      <PageTitle
        page={TRADE_HUB_COPY.title}
        leagueName={leagueName}
        info={<TradeHubInfo sentence={data.posture_sentence} />}
        hideHeading
      />
      {/* One compact header row: the title and the view switch share a line (route-overflow budget). */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
        <LargeTitle>{TRADE_HUB_COPY.title}</LargeTitle>
        <div className="max-w-full shrink-0">
          <SegmentedControl<"for_you" | "all_trades">
            ariaLabel="Trade hub view"
            options={[
              { key: "for_you", label: TRADE_HUB_COPY.forYou },
              { key: "all_trades", label: TRADE_HUB_COPY.allTrades },
            ]}
            active={viewMode}
            onChange={setViewMode}
          />
        </div>
      </div>
      {refreshNotice}
      {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} className="block text-xs" /> : null}
      {viewMode === "all_trades" ? (
        <AllTradesSection key={`${data.team_strategy}-${lens}`} leagueId={leagueId} leagueName={leagueName} strategy={data.team_strategy} lens={lens} />
      ) : heroIdea ? (
        <TradeHeroCard key={`${heroIdea.partner_team_name}-${heroIdea.recommendation_id ?? 0}`} idea={heroIdea} leagueId={leagueId} strategy={data.team_strategy} lens={lens} highlighted={heroHighlighted} />
      ) : null}
      </>
        }
        side={
      viewMode === "all_trades" ? null : (
      <>
      {data.ideas.length > 0 ? <TradeHubFilters ideas={data.ideas} filter={filter} onChange={setFilter} /> : null}


      {entitlement ? (
        <FreeLimitNote
          kind="window"
          noun="trade ideas"
          limit={entitlement.free_limit}
          total={entitlement.approved_count}
          shown={entitlement.visible_count}
          isPremium={entitlement.is_premium}
        />
      ) : null}

      <DeadlineCard window={data.trade_window} strategy={data.team_strategy} />

      {data.hold ? <TradeHubHoldCard hold={data.hold} /> : null}
      </>
      )
        }
      />
      {/* Row 2: the rest of the ideas at full width, two columns. */}
      {viewMode === "all_trades" ? null : (
        <DeskColumns
          solo="full"
          main={
      <>
      {data.ideas.length === 0 && data.hold ? (
        <Link href={`/trade-finder/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`} className="tap-link text-sm font-bold" style={{ color: "var(--color-accent)" }}>
          Build your own in Trade Finder <Icon name="arrow-right" size="sm" />
        </Link>
      ) : data.ideas.length === 0 ? (
        <EmptyState
          title={EMPTY_COPY.tradeIdeasNone}
          subtitle="Ideas appear when rosters move. Build your own in Trade Finder."
        >
          <Link href={`/trade-finder/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`} className="tap-link text-sm font-bold" style={{ color: "var(--color-accent)" }}>
            Open Trade Finder <Icon name="arrow-right" size="sm" />
          </Link>
        </EmptyState>
      ) : visibleIdeas.length === 0 ? (
        <EmptyState
          title="No ideas match these filters"
          subtitle="Clear a filter to see the rest of the board."
          actionLabel="Show all"
          onAction={() => setFilter({ impact: null, position: null })}
        />
      ) : (
        moreIdeas.length > 0 ? (
        <section className="desk-wide flex flex-col gap-3" aria-labelledby="more-ideas-heading">
        <SectionTitle id="more-ideas-heading" icon="hub" topic="trades">{TRADE_HUB_COPY.moreIdeas}</SectionTitle>
        <div className="enter-list grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {moreIdeas.map((idea, index) => {
            const highlighted = ideaHighlighted(idea);
            return (
              <TradeIdeaCardView
                key={`${idea.partner_team_name}-${idea.recommendation_id ?? index}`}
                idea={idea}
                leagueId={leagueId}
                strategy={data.team_strategy}
                lens={lens}
                highlighted={highlighted}
              />
            );
          })}
        </div>
        </section>
        ) : null
      )}

      </>
          }
        />
      )}
      {/* Row 3: 3-team ideas beside Buy low / Sell high (and the Pro note). */}
      <DeskColumns
        sideSize="half"
        main={viewMode === "all_trades" || isEspnLeagueId(leagueId) ? null : <MultiTeamIdeasSection leagueId={leagueId} leagueName={leagueName} lens={lens} />}
        side={
      <>
      {viewMode === "all_trades" ? null : (
      <>
      {entitlement && entitlement.hidden_count > 0 ? (
        <div
          className="p-4 flex flex-col gap-2 premium-glow-card"
          style={{ background: "var(--color-action-soft)", border: "var(--border-width-default) solid var(--color-premium)" }}
        >
          <p className="text-sm font-bold">{tradeHubGateTitle(entitlement.hidden_count)}</p>
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {tradeHubGateBody(entitlement.free_limit, null)}
          </p>
          <ButtonLink href="/premium" variant="primary" size="sm">
            {TRADE_HUB_UPGRADE_LABEL}
          </ButtonLink>
        </div>
      ) : null}
      </>
      )}
      <ValueSignalsCard leagueId={leagueId} />
      </>
        }
        foot={<ValuesCredit />}
      />
    </main>
  );
}
