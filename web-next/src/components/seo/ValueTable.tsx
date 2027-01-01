import Link from "next/link";

import { CompactPlayerCard } from "@/components/ui/CompactPlayerCard";
import { trendLabel } from "@/lib/seo/content";
import type { PublicPlayer } from "@/lib/seo/publicValues";
import { PLAYER_PATH } from "@/lib/seo/site";

export interface ValueRow {
  rank: number;
  player: PublicPlayer;
  /** Slug when the player has a page; otherwise rendered as plain text. */
  slug: string | null;
  /** Optional second value column (e.g. Superflex). */
  extra?: { value: number; rank: number } | null;
}

/** One glyph per trend so the meta line stays on one row at phone width; the words live in the accessible name. */
const TREND_GLYPH: Record<string, string> = { rising: "↑", stable: "→", cooling: "↓", fragile: "!", blocked: "×" };
const TREND_COLOR: Record<string, string> = {
  rising: "var(--color-success)",
  cooling: "var(--color-warning)",
  fragile: "var(--color-warning)",
  blocked: "var(--color-warning)",
};

const COL_WIDTHS = { rank: "2.5rem", value: "5.5rem", extra: "5.5rem" } as const;

function ValueRows({ rows, extraHeader }: { rows: readonly ValueRow[]; extraHeader?: string }) {
  return (
    <>
      {rows.map(({ rank, player, slug, extra }) => {
        const trend = trendLabel(player.trend);
        const meta = [player.team, player.age !== null ? `age ${player.age}` : null]
          .filter(Boolean)
          .join(" · ");
        return (
          // The id lets a link to #p-<slug> land on the row, and opens the fold it may sit in.
          <tr key={player.player_id} id={slug ? `p-${slug}` : undefined} style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }}>
            <td className="px-3 py-2 align-top font-bold">{rank}</td>
            <td className="px-2 py-2">
              {slug ? (
                <Link href={PLAYER_PATH(slug)} className="block font-bold underline" style={{ color: "var(--color-text-primary)" }} aria-label={player.name}>
                  <CompactPlayerCard player={{ id: player.player_id, name: player.name, position: player.position, team: player.team, age: player.age }} nonInteractive="inside a link to the player's public page" testId="value-table-player" />
                </Link>
              ) : (
                <CompactPlayerCard player={{ id: player.player_id, name: player.name, position: player.position, team: player.team, age: player.age }} testId="value-table-player" />
              )}
              <span className="block text-xs" style={{ color: "var(--color-text-muted)" }}>
                {meta}
                {trend ? (
                  <>
                    {" · "}
                    <span role="img" aria-label={`Workload trend: ${trend}`} title={`Trend: ${trend}`} data-trend={trend} style={{ color: TREND_COLOR[trend] ?? "inherit" }}>
                      {TREND_GLYPH[trend] ?? "•"}
                    </span>
                  </>
                ) : null}
              </span>
            </td>
            <td className="px-2 py-2 text-right align-top font-bold">{player.score.toLocaleString("en-US")}</td>
            {extraHeader ? (
              <td className="px-3 py-2 text-right align-top">
                {extra ? (
                  <>
                    <span className="font-bold">{extra.value.toLocaleString("en-US")}</span>
                    <span className="block text-xs" style={{ color: "var(--color-text-muted)" }}>
                      #{extra.rank}
                    </span>
                  </>
                ) : (
                  "—"
                )}
              </td>
            ) : null}
          </tr>
        );
      })}
    </>
  );
}

function Cols({ extraHeader }: { extraHeader?: string }) {
  return (
    <colgroup>
      <col style={{ width: COL_WIDTHS.rank }} />
      <col />
      <col style={{ width: COL_WIDTHS.value }} />
      {extraHeader ? <col style={{ width: COL_WIDTHS.extra }} /> : null}
    </colgroup>
  );
}

function HeaderRow({ valueHeader, extraHeader }: { valueHeader: string; extraHeader?: string }) {
  return (
    <tr className="text-xs text-left" style={{ color: "var(--color-text-muted)" }}>
      <th scope="col" className="px-3 py-2">
        #
      </th>
      <th scope="col" className="px-2 py-2">
        Player
      </th>
      <th scope="col" className="px-2 py-2 text-right">
        {valueHeader}
      </th>
      {extraHeader ? (
        <th scope="col" className="px-3 py-2 text-right">
          {extraHeader}
        </th>
      ) : null}
    </tr>
  );
}

/**
 * `initialRows` shows that many rows and folds the rest behind "Show all players" (a native <details>): every row is still in the
 * server HTML for search engines, the browser's find-in-page and a link to a row's #p-<slug> open the fold by themselves, and no
 * script is needed. The two tables share fixed column widths so the fold looks like one table.
 */
export function ValueTable({
  rows,
  valueHeader,
  extraHeader,
  caption,
  initialRows,
}: {
  rows: readonly ValueRow[];
  valueHeader: string;
  extraHeader?: string;
  caption: string;
  initialRows?: number;
}) {
  const folded = initialRows !== undefined && rows.length > initialRows;
  const head = folded ? rows.slice(0, initialRows) : rows;
  const rest = folded ? rows.slice(initialRows) : [];
  const tableClass = "w-full text-sm border-collapse";
  return (
    <div className="glass-surface overflow-hidden">
      <table className={tableClass} style={folded ? { tableLayout: "fixed" } : undefined}>
        <caption className="sr-only">{caption}</caption>
        {folded ? <Cols extraHeader={extraHeader} /> : null}
        <thead>
          <HeaderRow valueHeader={valueHeader} extraHeader={extraHeader} />
        </thead>
        <tbody>
          <ValueRows rows={head} extraHeader={extraHeader} />
        </tbody>
      </table>
      {folded ? (
        <details className="group" data-testid="value-table-more">
          <summary
            className="flex cursor-pointer list-none items-center justify-center gap-2 text-sm font-bold"
            style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", borderTop: "var(--border-width-default) solid var(--color-border)" }}
          >
            <span className="group-open:hidden">Show all players ({rest.length} more)</span>
            <span className="hidden group-open:inline">Show fewer players</span>
          </summary>
          <table className={tableClass} style={{ tableLayout: "fixed" }}>
            <caption className="sr-only">{caption}, continued</caption>
            <Cols extraHeader={extraHeader} />
            <thead className="sr-only">
              <HeaderRow valueHeader={valueHeader} extraHeader={extraHeader} />
            </thead>
            <tbody>
              <ValueRows rows={rest} extraHeader={extraHeader} />
            </tbody>
          </table>
        </details>
      ) : null}
    </div>
  );
}
