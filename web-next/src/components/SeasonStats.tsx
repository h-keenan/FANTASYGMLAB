"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { SkeletonModule, SkeletonRegion } from "@/components/Skeleton";
import { CompactModule } from "@/components/ui/CompactModule";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { normalizeWrappedDeck, wrappedSeasonStats, wrappedShortName, type SeasonStatsView } from "@/lib/wrapped";

/** A number tile inside an expanded card ("Your points", "Best possible"). */
function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-nested flex min-w-0 flex-1 flex-col gap-1 p-3" style={{ borderRadius: "var(--radius-md)" }}>
      <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{label}</span>
      <span className="text-title-sm tabular-nums" style={{ fontWeight: "var(--font-weight-bold)" }}>{value}</span>
    </div>
  );
}

/**
 * The cards of the year-long Season stats screen. Pure: it draws a `SeasonStatsView` (lib/wrapped.ts `wrappedSeasonStats`, built from the
 * same server deck the Season Wrapped story reads). Twin: mobile/src/components/SeasonStats.tsx.
 */
export function SeasonStatsCards({ view }: { view: SeasonStatsView }) {
  const [allWeeks, setAllWeeks] = useState(false);
  const { bench, luck } = view;
  if (!bench && !luck) return <p className="text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="season-stats-empty">Nothing to show yet. Play a few more weeks.</p>;
  return (
    <div className="flex flex-col gap-3" data-testid="season-stats-cards">
      {bench ? (
        <CompactModule id="season-stats.bench" persist={false} title="Coulda-woulda lineup" parts={[{ key: "sub", text: bench.sub }]} value={bench.chip} valueTone="success" icon="bench" wrapSummary testId="season-stats-bench">
          <div className="flex flex-col gap-3">
            <p className="text-sm">{bench.summary}</p>
            {bench.yourPoints && bench.bestPossible ? (
              <div className="flex gap-2">
                <Tile label="Your points" value={bench.yourPoints} />
                <Tile label="Best possible" value={bench.bestPossible} />
              </div>
            ) : null}
            {bench.misses.length ? (
              <Surface padding="none">
                {bench.misses.map((m, i) => (
                  <ListRow
                    key={`${m.player.id}-${i}`}
                    player={{ id: m.player.id, headshotId: m.player.headshot_id, name: m.player.name, position: m.player.pos, team: m.player.team }}
                    avatar={<PlayerAvatarSlot player={{ id: m.player.id, headshotId: m.player.headshot_id, name: m.player.name, position: m.player.pos, team: m.player.team }} tier="row" />}
                    title={wrappedShortName(m.player.name)}
                    subtitle={m.line}
                    value={m.gain}
                    valueTone="money"
                    divider={i < bench.misses.length - 1}
                  />
                ))}
              </Surface>
            ) : null}
            {bench.weeks.length ? (
              <>
                <Button variant="ghost" onClick={() => setAllWeeks((v) => !v)}>{allWeeks ? "Hide weeks" : "See every week"}</Button>
                {allWeeks ? (
                  <Surface padding="none" testId="season-stats-weeks">
                    {bench.weeks.map((w, i) => (
                      <ListRow key={w.week} title={w.label} subtitle={`Scored ${w.pts}, best ${w.best}`} value={`+${w.left}`} valueTone="money" divider={i < bench.weeks.length - 1} />
                    ))}
                  </Surface>
                ) : null}
              </>
            ) : null}
          </div>
        </CompactModule>
      ) : null}
      {luck ? (
        <CompactModule id="season-stats.luck" persist={false} title="Luck index" parts={[{ key: "sub", text: luck.sub }]} value={luck.chip} valueTone={luck.chipTone === "good" ? "success" : "muted"} icon="insights" wrapSummary testId="season-stats-luck">
          <div className="flex gap-2">
            <Tile label="Actual wins" value={luck.actual} />
            <Tile label="Expected wins" value={luck.expected} />
          </div>
        </CompactModule>
      ) : null}
    </div>
  );
}

type Status = "idle" | "loading" | "ready" | "empty" | "error";

/**
 * Entry point: a quiet button next to "Your season, wrapped" that opens the Season stats sheet. `load` resolves the same /wrapped body the
 * Wrapped launcher uses, so the data hook is shared and nothing is fetched until the button is pressed.
 */
export function SeasonStatsLauncher({ load, label = "Season stats" }: { load: () => Promise<unknown>; label?: string }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [view, setView] = useState<SeasonStatsView | null>(null);
  const loadingRef = useRef(false);
  const start = useCallback(async () => {
    setOpen(true);
    // A tap while the read is running just keeps the sheet open: it does not start the read over (last answer wins otherwise).
    if (loadingRef.current) return;
    loadingRef.current = true;
    setStatus("loading");
    try {
      const deck = normalizeWrappedDeck(await load());
      const next = deck ? wrappedSeasonStats(deck) : null;
      setView(next);
      setStatus(next && (next.bench || next.luck) ? "ready" : "empty");
    } catch {
      setStatus("error");
    } finally {
      loadingRef.current = false;
    }
  }, [load]);
  const body = useMemo(() => {
    if (status === "loading") return <SkeletonRegion label="Season stats" className="flex flex-col gap-3"><SkeletonModule lines={1} /><SkeletonModule lines={1} /></SkeletonRegion>;
    if (status === "error") return <p role="status" className="text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="season-stats-error">Could not load your season stats. Try again.</p>;
    if (status === "ready" && view) return <SeasonStatsCards view={view} />;
    if (status === "empty") return <p className="text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="season-stats-empty">Nothing to show yet. Play a few more weeks.</p>;
    return null;
  }, [status, view]);
  return (
    <>
      <Button variant="ghost" onClick={start}>{label}</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Season stats" description={view ? [view.team, view.sub].filter(Boolean).join(", ") : undefined}>
        {body}
        {status === "error" ? <Button variant="secondary" onClick={start}>Try again</Button> : null}
      </Sheet>
    </>
  );
}
