"use client";

import { PageTitle } from "@/components/PageTitle";
import { EmptyState } from "@/components/EmptyState";
import { ModuleErrorBoundary } from "@/components/ModuleErrorBoundary";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { api, type CollegeProspect, type CollegeProspectsResponse } from "@/lib/api";
import { ListEmpty, ListSummary, ShowMoreButton } from "@/components/ui/ListControls";
import { ProspectListControls } from "@/components/ProspectListControls";
import { ProspectListRow } from "@/components/ProspectListRow";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { Toast, ToastSlot } from "@/components/ui/Toast";
import { PROSPECT_MORE_FAILED, PROSPECT_OWN_LISTS_DOWN, prospectFollowFailedMessage } from "@/lib/collegeScoutingCopy";
import { PROSPECT_PAGE_SIZE, PROSPECT_SORT_OPTIONS, type ProspectSortKey } from "@/lib/prospectProfile";
import { ViewTabs } from "@/components/ui/ViewTabs";
import { PageControl } from "@/components/ui/PageControls";
import { draftFromProspect, type ReportDraft, type ReportFlash } from "@/components/ProspectReportForm";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { handOffPlayerId } from "@/lib/prospectProfile";
import { prospectFit, rankByFit, type ScoutingLens } from "@/lib/scoutingLens";
import { useSearchAnnouncement } from "@/lib/useSearchAnnouncement";

// The prospect sheet is the shared player quick view: load it on demand, not with the board.
const ProspectSheet = dynamic(() => import("@/components/ProspectSheet").then((m) => m.ProspectSheet), { ssr: false });

/**
 * Ports modules/college_scouting_ui.py's render_college_scouting_workspace /
 * mobile's CollegeProspectsScreen.tsx + ProspectScoutingDetailScreen.tsx for
 * Revision 20 — the shared, crowdsourced college prospect catalog. Reads
 * and writes the exact same GET/POST/DELETE /v1/scouting/* endpoints both
 * existing surfaces already use; no new valuation or aggregation logic
 * lives here (see modules/college_scouting.py's "NO FABRICATED DATA"
 * section — an empty catalog is the honest state, never invented rows).
 *
 * The list itself is free (2026-12-22): search, filter, sort, last-season stats and the projected score.
 * Grading a prospect and following one are Pro (`is_premium === false` hides those two actions and the
 * sheet shows a Pro note); raw PPA and usage stay Pro on the sheet.
 *
 * One combined list + inline grading form (collapsible per card), matching
 * the real Streamlit page's st.expander-per-prospect layout rather than
 * mobile's separate list/detail screens — a second route buys nothing here
 * since both the list and the detail form read/write the same single
 * CollegeProspect row.
 */

type FilterKey = "all" | "watchlist";

function Shell({ embedded, children }: { embedded: boolean; children: ReactNode }) {
  if (embedded) return <div className="flex flex-col gap-3">{children}</div>;
  return <main className="page-shell page-shell-desk">{children}</main>;
}

export function CollegeScoutingContent({
  data,
  embedded = false,
  lens = null,
}: {
  /** League overlay (needs + your pick slots). Null with no league: the base list only. */
  lens?: ScoutingLens | null;
  data: CollegeProspectsResponse;
  /** Inside the Draft Center Scouting tab: no page shell or title (the host page owns both). */
  embedded?: boolean;
}) {
  const [prospects, setProspects] = useState<CollegeProspect[]>(data.prospects);
  const [total, setTotal] = useState<number>(data.total ?? data.prospects.length);
  const isPremium = data.is_premium !== false;
  const [filter, setFilter] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [position, setPosition] = useState("All");
  const [sort, setSort] = useState<ProspectSortKey>("projected");
  const [loadingRows, setLoadingRows] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  // The person's own followed list and grades could not be read: an empty star or a blank grade then means "unknown".
  const [ownListsOk, setOwnListsOk] = useState(data.own_lists_available !== false);
  const [moreError, setMoreError] = useState(false);
  // A follow that was put back says why; nothing reverts silently.
  const [followNote, setFollowNote] = useState("");
  const watchBusy = useRef<Set<string>>(new Set());
  const firstQuery = useRef(true);
  const requestId = useRef(0);

  useEffect(() => {
    if (!followNote) return undefined;
    const timer = window.setTimeout(() => setFollowNote(""), 6000);
    return () => window.clearTimeout(timer);
  }, [followNote]);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(id);
  }, [search]);

  // Search, position, sort and Following are answered by the server (it holds all ~900 rows); the first page arrives with the tab.
  useEffect(() => {
    const isDefault = debouncedSearch.trim() === "" && position === "All" && sort === "projected" && filter === "all";
    if (firstQuery.current && isDefault && retryToken === 0) {
      firstQuery.current = false;
      return;
    }
    firstQuery.current = false;
    const mine = ++requestId.current;
    setLoadingRows(true);
    setListError(null);
    setMoreError(false);
    api
      .getCollegeProspects({ q: debouncedSearch, position, sort, watchlist: filter === "watchlist", limit: PROSPECT_PAGE_SIZE })
      .then((result) => {
        if (mine !== requestId.current) return;
        setProspects(result.prospects);
        setTotal(result.total ?? result.prospects.length);
        setOwnListsOk(result.own_lists_available !== false);
      })
      .catch(() => {
        if (mine === requestId.current) setListError("Prospects didn't load. Check your connection and try again.");
      })
      .finally(() => {
        if (mine === requestId.current) setLoadingRows(false);
      });
  }, [debouncedSearch, position, sort, filter, retryToken]);

  const showMore = () => {
    const mine = ++requestId.current;
    setLoadingRows(true);
    setMoreError(false);
    api
      .getCollegeProspects({ q: debouncedSearch, position, sort, watchlist: filter === "watchlist", limit: PROSPECT_PAGE_SIZE, offset: prospects.length })
      .then((result) => {
        if (mine !== requestId.current) return;
        setProspects((prev) => [...prev, ...result.prospects.filter((row) => !prev.some((p) => p.id === row.id))]);
        setTotal(result.total ?? total);
      })
      .catch(() => {
        // The rows already loaded stay; Try again asks for the same page.
        if (mine === requestId.current) setMoreError(true);
      })
      .finally(() => {
        if (mine === requestId.current) setLoadingRows(false);
      });
  };
  const [openId, setOpenId] = useState<string | null>(null);
  const { openPlayer } = usePlayerQuickView();
  const [drafts, setDrafts] = useState<Record<string, ReportDraft>>({});
  const [flashes, setFlashes] = useState<Record<string, ReportFlash>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const [view, setView] = useState<"base" | "league">("base");
  const visible = useMemo(() => (lens && view === "league" ? rankByFit(prospects, lens) : prospects), [prospects, lens, view]);
  // When nobody in the list has a season of stats yet, say so once instead of on every card.
  const noneHaveStats = visible.length > 0 && visible.every((row) => !row.projected_rating && !row.last_season);
  useSearchAnnouncement({ query: debouncedSearch, count: visible.length, pending: loadingRows });

  const toggleWatchlist = (prospect: CollegeProspect) => {
    // One write per prospect at a time: a second tap would send the add and the remove together and race the put-back.
    if (watchBusy.current.has(prospect.id)) return;
    watchBusy.current.add(prospect.id);
    const next = !prospect.on_watchlist;
    const setFlag = (value: boolean) => setProspects((prev) => prev.map((row) => (row.id === prospect.id ? { ...row, on_watchlist: value } : row)));
    setFlag(next);
    const putBack = (reason?: string) => {
      setFlag(!next);
      setFollowNote(prospectFollowFailedMessage(reason, !next));
    };
    const mutation = next ? api.addProspectToWatchlist(prospect.id) : api.removeProspectFromWatchlist(prospect.id);
    mutation
      .then((result) => {
        if (!result.ok) putBack(result.reason);
      })
      .catch(() => putBack())
      .finally(() => watchBusy.current.delete(prospect.id));
  };

  const openSheet = (prospect: CollegeProspect) => {
    // Drafted and mapped: the normal NFL player card, not a college sheet.
    const nflId = handOffPlayerId(prospect);
    if (nflId) {
      openPlayer({ player_id: nflId, name: prospect.name, position: prospect.position, sourceLabel: "Drafted prospect" });
      return;
    }
    setDrafts((prev) => ({ ...prev, [prospect.id]: prev[prospect.id] ?? draftFromProspect(prospect) }));
    setOpenId(prospect.id);
  };
  const openProspect = openId ? prospects.find((row) => row.id === openId) ?? null : null;

  const submitReport = (prospect: CollegeProspect) => {
    const draft = drafts[prospect.id] ?? draftFromProspect(prospect);
    if (draft.grade == null) {
      setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: "warning", message: "Choose a grade before saving." } }));
      return;
    }
    setBusyId(prospect.id);
    api
      .submitScoutingReport(prospect.id, { grade: draft.grade, round_projection: draft.roundProjection, note: draft.note.trim(), anonymous: draft.anonymous })
      .then((result) => {
        if (result.ok) {
          setProspects((prev) =>
            prev.map((row) =>
              row.id === prospect.id
                ? { ...row, my_report: { grade: draft.grade, round_projection: draft.roundProjection, note: draft.note.trim(), anonymous: draft.anonymous } }
                : row,
            ),
          );
          setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: "success", message: "Saved: thanks for scouting." } }));
        } else {
          const message = result.reason === "premium_required" ? "Grading prospects is part of Pro." : "Could not save your grade. Try again in a moment.";
          setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: "error", message } }));
        }
      })
      .catch(() => {
        setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: "error", message: "Could not save your grade. Try again in a moment." } }));
      })
      .finally(() => setBusyId(null));
  };

  const removeReport = async (prospect: CollegeProspect): Promise<boolean> => {
    setBusyId(prospect.id);
    try {
      const result = await api.deleteScoutingReport(prospect.id);
      if (!result.ok) return false;
      setProspects((prev) => prev.map((row) => (row.id === prospect.id ? { ...row, my_report: null } : row)));
      setDrafts((prev) => ({ ...prev, [prospect.id]: { grade: null, roundProjection: null, note: "", anonymous: true } }));
      setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: "success", message: "Removed your report." } }));
      return true;
    } catch {
      return false;
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Shell embedded={embedded}>
      <header className="flex flex-col gap-1">
        {embedded ? null : (
          <PageTitle
            page="College Scouting"
            info={
              <p>
                How grades are used: every signed-in user&apos;s grade on a prospect pools into one shared signal. That shared aggregate, not any single grade,
                can influence rookie draft-class strength. Your own grade and watchlist stay yours to edit any time.
              </p>
            }
          />
        )}
        {prospects.length > 0 ? <FreshnessLabel datasets={["prospects"]} className="text-xs" /> : null}
      </header>

      {data.prospects.length === 0 && prospects.length === 0 && !loadingRows && debouncedSearch === "" && position === "All" && filter === "all" ? (
        data.catalog_available ? (
          <EmptyState title="No prospects yet" subtitle="We're still adding prospects." />
        ) : (
          <EmptyState
            title="The prospect list didn't load"
            subtitle="Try again in a few minutes."
          />
        )
      ) : (
        <div className="flex flex-col gap-4">
          <ProspectListControls search={search} onSearchChange={setSearch} position={position} onPositionChange={setPosition} show={isPremium ? filter : undefined} onShowChange={isPremium ? setFilter : undefined} />
          {/* The league overlay is a view, not a filter, so it keeps its own select; Following lives in the Filters sheet. */}
          {lens ? (
            <PageControl>
              <ViewTabs
                label="Scouting view"
                className="min-w-0 flex-1"
                value={view}
                options={[
                  { value: "base", label: "Best" },
                  { value: "league", label: "My league" },
                ]}
                onChange={(value) => setView(value === "league" ? "league" : "base")}
              />
            </PageControl>
          ) : null}
          {lens && view === "league" ? (
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Prospects that fit a position you need or a round you hold are listed first and tagged. Same prospects and grades as Best available.
            </p>
          ) : null}

          {!ownListsOk && !listError ? <RefreshFailedStrip text={PROSPECT_OWN_LISTS_DOWN} onRetry={() => setRetryToken((n) => n + 1)} /> : null}
          {listError ? (
            <ErrorState bare message={listError} onRetry={() => setRetryToken((n) => n + 1)} />
          ) : (
            <>
              <ListSummary<ProspectSortKey>
                testId="prospect-showing"
                count={loadingRows && visible.length === 0 ? null : total}
                position={position}
                text={loadingRows && visible.length === 0 ? "Loading prospects and last season's stats" : undefined}
                sort={{ value: sort, options: PROSPECT_SORT_OPTIONS, onChange: setSort, label: "Sort prospects" }}
              />
              {noneHaveStats ? (
                <p className="m-0 text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="prospect-no-stats-note">
                  No stats yet. Stats appear after a prospect&apos;s first season.
                </p>
              ) : null}
              {visible.length === 0 && !loadingRows && !ownListsOk && filter === "watchlist" ? null : visible.length === 0 && !loadingRows ? (
                filter === "watchlist" && debouncedSearch === "" && position === "All" ? (
                  <EmptyState title="You don't follow any prospects" subtitle="Follow one and we track them here." actionLabel="See all prospects" actionVariant="secondary" onAction={() => setFilter("all")} />
                ) : (
                  <ListEmpty
                    query={debouncedSearch}
                    position={position}
                    filtersOn={(position === "All" ? 0 : 1) + (filter === "watchlist" ? 1 : 0)}
                    onClearSearch={() => setSearch("")}
                    onClearFilters={() => {
                      setPosition("All");
                      setFilter("all");
                    }}
                  />
                )
              ) : (
                <div className="desk-grid flex flex-col gap-3" style={{ opacity: loadingRows ? 0.6 : 1 }} aria-busy={loadingRows}>
                  {visible.map((prospect) => (
                    <ModuleErrorBoundary key={prospect.id} name="prospect_card">
                      <ProspectListRow
                        prospect={prospect}
                        canFollow={isPremium && ownListsOk}
                        onToggleWatchlist={() => toggleWatchlist(prospect)}
                        onOpen={() => openSheet(prospect)}
                        quietNoStats={noneHaveStats}
                        fit={lens && view === "league" ? prospectFit(prospect, lens) : null}
                      />
                    </ModuleErrorBoundary>
                  ))}
                </div>
              )}
              {moreError ? <RefreshFailedStrip text={PROSPECT_MORE_FAILED} onRetry={showMore} testId="prospects-more-failed" /> : null}
              {prospects.length < total && !moreError ? (
                <ShowMoreButton pageSize={PROSPECT_PAGE_SIZE} remaining={total - prospects.length} onShowMore={showMore} busy={loadingRows} />
              ) : null}
            </>
          )}
        </div>
      )}
      {openProspect ? (
        <ProspectSheet
          key={openProspect.id}
          prospect={openProspect}
          draft={drafts[openProspect.id] ?? draftFromProspect(openProspect)}
          flash={flashes[openProspect.id] ?? null}
          busy={busyId === openProspect.id}
          canScout={isPremium}
          scoutPaused={!ownListsOk}
          onDraftChange={(next) => setDrafts((prev) => ({ ...prev, [openProspect.id]: next }))}
          onSubmit={() => submitReport(openProspect)}
          onRemove={() => removeReport(openProspect)}
          onToggleWatchlist={() => toggleWatchlist(openProspect)}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      <ToastSlot show={Boolean(followNote)}>
        <Toast message={followNote} tone="error" />
      </ToastSlot>
    </Shell>
  );
}
