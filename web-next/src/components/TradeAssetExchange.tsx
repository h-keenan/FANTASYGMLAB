import type { ReactNode } from "react";

import type { TradeAsset } from "@/lib/api";
import { OvrGauge } from "@/components/OvrGauge";
import { PickRow } from "@/components/PickRow";
import { PlayerIdentity } from "@/components/PlayerRow";
import { ValueStat } from "@/components/ValueStat";
import { InjuryTimingNote } from "@/components/ui/InjuryTimingNote";
import { injuryLineFor, type InjuryLineLike } from "@/lib/dataSurface";
import { isIdpPositionFilter } from "@/lib/idpPresentation";

/**
 * Shared give/get asset row + labeled exchange-side column — extracted
 * (Revision 9 CSS-cleanup pass) from TradeHubContent.tsx's own local
 * TradeAssetRow/ExchangeSide so GM Plan's Trade Opportunities cards (which
 * render the exact same send_assets/receive_assets TradeAsset dicts
 * modules.gm_plan now carries, just one idea per card instead of Trade
 * Hub's ranked board) don't duplicate this markup a second time.
 */

function formatValue(raw: number | null | undefined): string {
  if (raw === null || raw === undefined) return "";
  return Math.round(raw).toLocaleString();
}

export function TradeAssetRow({
  asset,
  disableQuickView = false,
}: {
  asset: TradeAsset;
  /** Some callers (TradeAnalyzerContent's own add/remove pickers) already
   * wrap this row in their OWN real `<button onClick=.../>` for a
   * different action (add/remove this asset from a package). A `<button>`
   * can't legally nest inside a `<button>`, and even if it rendered, a tap
   * would ambiguously mean two different things at once — so those callers
   * pass `disableQuickView` to get the original plain, non-interactive
   * row back, same as before this modal existed. Every read-only display
   * of this row (ExchangeSide / GM Plan / Trade Hub / Live Draft Trade
   * Evaluator / Trade History) leaves this false. */
  disableQuickView?: boolean;
}) {
  if (asset.asset_type === "pick") {
    return (
      <PickRow
        dense
        round={asset.round}
        pickNo={asset.pick_no}
        label={asset.label || "Draft pick"}
        context={[asset.projected_range, asset.owner_team_name].filter(Boolean).join(" · ") || null}
      />
    );
  }

  return (
    <div className="flex items-center gap-3 py-1.5">
      <PlayerIdentity
        identity={asset.player_id ? { ...asset, player_id: asset.player_id, sourceLabel: "Trade Board" } : null}
        playerId={asset.player_id}
        name={asset.name || "Player"}
        position={asset.position}
        tier={asset.tier}
        injuryStatus={asset.injury_status}
        disableQuickView={disableQuickView}
        badgeBelow
      >
        {[asset.team, asset.age ? `Age ${asset.age}` : null].filter(Boolean).join(" · ") || null}
      </PlayerIdentity>
      {asset.score !== null && asset.score !== undefined ? (
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <OvrGauge rating={asset.overall_rating ?? null} size="sm" />
          <ValueStat value={formatValue(asset.score)} />
        </div>
      ) : isIdpPositionFilter((asset.position ?? "").toUpperCase()) ? (
        // A defender below this league's replacement level has no value: a dash, never a made-up number.
        <div className="ml-auto flex items-center gap-2 shrink-0">
          <ValueStat value="—" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The two sides of a deal one under the other, what you get first (module 7: the same order and look as the trade card's sides,
 * `.exchange-pair` in globals.css), so a side never has to share a narrow column with a photo and a name.
 */
export function ExchangePair({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`exchange-pair ${className}`.trim()}>{children}</div>;
}

export function ExchangeSide({
  label,
  dotColor,
  assets,
  total,
  injuryLines,
}: {
  label: string;
  /** Only the green "get" tone is used: the label of what you get is green, every other side is neutral (no red). */
  dotColor: string;
  assets: TradeAsset[];
  /** The verdict's injury lines: an asset with one gets its timing chip and value cost under its face. */
  injuryLines?: readonly InjuryLineLike[] | null;
  /** Optional side total shown at the right of the label row. */
  total?: { text: string; color: string };
}) {
  const labelColor = dotColor === "var(--color-success)" ? "var(--color-success)" : "var(--color-text-secondary)";
  return (
    <div className="flex flex-col min-w-0" data-side={labelColor === "var(--color-success)" ? "get" : "send"}>
      <div className="flex items-baseline justify-between gap-3" style={{ minHeight: 28 }}>
        <span className="text-body font-semibold" style={{ color: labelColor }}>
          {label}
        </span>
        {total ? (
          <span className="text-body font-semibold" style={{ color: total.color, fontVariantNumeric: "tabular-nums" }} data-testid="exchange-side-total">
            {total.text}
          </span>
        ) : null}
      </div>
      {assets.length === 0 ? (
        <span className="py-2 text-label" style={{ color: "var(--color-text-muted)" }}>
          None selected
        </span>
      ) : (
        <div className="flex flex-col divide-y" style={{ borderColor: "var(--color-border)" }}>
          {assets.map((asset, index) => {
            const injury = asset.asset_type === "pick" ? null : injuryLineFor(injuryLines, asset.player_id);
            return (
              <div key={asset.player_id || asset.label || index} className="flex flex-col">
                <TradeAssetRow asset={asset} />
                {injury ? <InjuryTimingNote line={injury} /> : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
