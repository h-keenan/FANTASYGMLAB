"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { useEffect, useState, type ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { NavProMarker } from "@/components/NavProMarker";
import { SampleLeagueLink } from "@/components/SampleLeagueBanner";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonText } from "@/components/Skeleton";
import { StatStrip, type StatStripItem } from "@/components/StatStrip";
import { api, type TeamSnapshot } from "@/lib/api";
import { leagueHomePath } from "@/lib/leaguePlatform";
import { formatRank } from "@/lib/leagueRankingsPresentation";
import { PORTFOLIO_FREE_HEADING, PORTFOLIO_LOCKED_HEADING, PORTFOLIO_LOCKED_ROWS, portfolioRecordText } from "@/lib/portfolioFree";
import { TERMS } from "@/lib/terms";
import { useValuationLens } from "@/context/ValuationLensContext";
import { useSavedLeagues } from "@/lib/useSavedLeagues";
import { useLeagueSlots } from "@/lib/useLeagueSlots";
import { restoreButtonLabel } from "@/lib/archivedLeagues";
import { slotLeagueName, type SlotLeague } from "@/lib/leagueSlots";

const STANDING_GIVE_UP_MS = 15000;

/**
 * Portfolio's Free state: the first (only) saved league's real standing from the same Today snapshot, then the Pro part
 * locked and named, then `children` (the Pro box). A failed load shows a compact retry row instead of silently vanishing.
 * Whether the account has a league comes only from its own saved_leagues read: the Portfolio index answers a Free account
 * with an empty list whatever it has saved (that list is Pro's), so a count from it told every Free account it had none. A brand-new account with no saved league gets the connect / sample-league next step
 * (first-time-user audit 2026-11-17: it used to see only the Pro upsell and no way forward), and
 * not the Pro box: there is nothing to upgrade yet. Neither shows until that read has answered.
 */
export function PortfolioFreeStanding({ children }: { children?: ReactNode }) {
  const saved = useSavedLeagues(true);
  // Archived leagues are not in the active list but still hold the spot: an account whose only league is archived says so.
  const { slots, reload: reloadSlots } = useLeagueSlots();
  const archived = saved.status === "ready" && saved.rows.length === 0 && slots.kind !== "unknown" ? slots.leagues.filter((l) => l.archived) : [];
  const known = saved.status === "ready" || saved.status === "error";
  const none = saved.status === "ready" && saved.rows.length === 0 && archived.length === 0;
  return (
    <DeskColumns
      sideSize="half"
      main={
        <div id="standing" style={{ scrollMarginTop: "calc(var(--shell-header-height, 3.5rem) + 0.5rem)" }}>
          <Standing
            {...saved}
            archived={archived}
            onRestored={() => {
              saved.reload();
              reloadSlots();
            }}
          />
        </div>
      }
      side={known && !none && archived.length === 0 ? children : null}
    />
  );
}

function ArchivedOnly({ league, onRestored }: { league: SlotLeague; onRestored: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const restore = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const result = await api.restoreSavedLeague(league.league_id);
      if (result.ok) onRestored();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <EmptyState title={`${slotLeagueName(league)} is archived`} subtitle="It is hidden from your lists but still uses your league spot. Restore it to see your standing.">
      <div className="mt-2 flex flex-col items-start gap-1">
        <Button size="sm" loading={busy} aria-label={restoreButtonLabel(league.league_name)} onClick={() => void restore()}>
          Restore
        </Button>
        {failed ? (
          <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
            Could not restore it just now. Try again.
          </p>
        ) : null}
      </div>
    </EmptyState>
  );
}

function Standing({ rows, status, reload, archived, onRestored }: ReturnType<typeof useSavedLeagues> & { archived: SlotLeague[]; onRestored: () => void }) {
  const first = rows[0] ?? null;
  // Ranks are read under the league's own lens; an answer for another lens never shows.
  const { lens, lensReady } = useValuationLens(first?.league_id ?? "");
  const readKey = first ? `${first.league_id}|${lens}` : "";
  const [read, setRead] = useState<{ key: string; snapshot: TeamSnapshot | null } | null>(null);
  const snapshot = read && read.key === readKey ? read.snapshot : null;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!first) return;
    let cancelled = false;
    // The standing never stays a skeleton: a read that has not answered (or a lens that never settled) becomes the retry state.
    const giveUp = setTimeout(() => {
      if (!cancelled) setFailed(true);
    }, STANDING_GIVE_UP_MS);
    if (lensReady) {
      api
        .getDashboard(first.league_id, lens)
        .then((res) => {
          if (cancelled) return;
          clearTimeout(giveUp);
          setRead({ key: readKey, snapshot: res.team_snapshot ?? null });
        })
        .catch(() => {
          if (cancelled) return;
          clearTimeout(giveUp);
          setFailed(true);
        });
    }
    return () => {
      cancelled = true;
      clearTimeout(giveUp);
    };
  }, [first, lens, lensReady, readKey, attempt]);
  if (status === "error" && !first) return <ErrorState compact onRetry={reload} message="Could not load your saved leagues" />;
  if (status === "ready" && !first && archived.length > 0) return <ArchivedOnly league={archived[0]} onRestored={onRestored} />;
  if (status === "ready" && !first) {
    return (
      <EmptyState title="No saved league yet" subtitle="Connect a league to see your record and rank here, or look around a sample league first.">
        <div className="mt-2 flex flex-col items-start gap-1">
          <ButtonLink href="/connect-league" size="sm">
            Connect a league
          </ButtonLink>
          <SampleLeagueLink />
        </div>
      </EmptyState>
    );
  }
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  if (first && failed && !snapshot) return <ErrorState compact onRetry={retry} message="Could not load your standing" />;
  // The card's place is held while it loads: on a computer it is the left column, which otherwise stays an empty half page.
  if (!first || !read || read.key !== readKey) return <SkeletonText lines={5} label="your standing" className="glass-surface p-4" />;
  if (!snapshot) {
    return (
      <EmptyState title="No standing yet" subtitle={`We could not find your team in ${(first.league_name ?? "").trim() || "this league"}.`}>
        <ButtonLink href={leagueHomePath(first.league_id, (first.league_name ?? "").trim() || "League")} size="sm" variant="secondary">
          Open league
        </ButtonLink>
      </EmptyState>
    );
  }
  const items: StatStripItem[] = [
    { glyph: "record", label: "Record", value: portfolioRecordText(snapshot) },
    { glyph: "power", label: TERMS.thisSeason, value: formatRank(snapshot.power_rank, snapshot.power_rank_tied) },
    { glyph: "franchise", label: TERMS.longTerm, value: formatRank(snapshot.franchise_rank, snapshot.franchise_rank_tied) },
  ];
  return (
    <AccentCard accent="var(--color-accent)" as="section" data-testid="portfolio-free-standing">
      <SectionHeading note={first.league_name ?? undefined}>{PORTFOLIO_FREE_HEADING}</SectionHeading>
      <ButtonLink href={leagueHomePath(first.league_id, (first.league_name ?? "").trim() || "League")} size="sm" variant="secondary">
        Open league
      </ButtonLink>
      <StatStrip topic="portfolio" items={items} columns={3} />
      <div className="flex flex-col gap-1" data-testid="portfolio-locked-rows">
        <span className="flex items-center gap-2 text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
          {PORTFOLIO_LOCKED_HEADING}
          <NavProMarker />
        </span>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {PORTFOLIO_LOCKED_ROWS.map((row) => (
            <li key={row} className="flex items-center gap-2" style={{ minHeight: "var(--touch-target-min)" }}>
              <span aria-hidden="true">&#128274;</span>
              {row}
            </li>
          ))}
        </ul>
      </div>
    </AccentCard>
  );
}
