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
 * Sent / Received (or You send / You get) side by side whenever each side has room for a photo and a name on one line
 * (about 15rem), stacked when it does not. It is the container that decides, never the window, so a half-width card on a
 * desktop and a phone card both lay out cleanly and a side can never spill out of its tinted box (`.exchange-pair`, globals.css).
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
  dotColor: string;
  assets: TradeAsset[];
  /** The verdict's injury lines: an asset with one gets its timing chip and value cost under its face. */
  injuryLines?: readonly InjuryLineLike[] | null;
  /** Optional side total shown at the right of the label row. */
  total?: { text: string; color: string };
}) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <div className="flex items-center gap-1.5">
        <span className="inline-block" style={{ width: 6, height: 6, borderRadius: "50%", background: dotColor }} />
        <span
          className=" text-xs font-bold"
          style={{ letterSpacing: "var(--letter-spacing-badge)", color: "var(--color-text-muted)" }}
        >
          {label}
        </span>
        {total ? (
          <span className="ml-auto text-sm font-black" style={{ color: total.color, fontVariantNumeric: "tabular-nums" }}>
            {total.text}
          </span>
        ) : null}
      </div>
      {assets.length === 0 ? (
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          None selected
        </span>
      ) : (
        // coridian_, 2026-10-18: "either a background for the header of
        // this module or the footer or a background color behind the
        // players you're sending or giving" — a faint tint of the side's
        // own send/get dot color gives each side a real visual boundary
        // instead of bare rows on the card's own background. First pass
        // reused the shared -soft tokens (~15% alpha) — right for a small
        // pill/badge, but coridian_, same day, on this exact change: "the
        // red and green background I think is a little too strong" once
        // it covered a whole block instead of a chip. A plain color-mix at
        // a much lower percentage reads as a boundary, not a solid fill.
        <div
          className="flex flex-col divide-y px-2 py-1"
          style={{
            borderColor: "var(--color-border)",
            background: `color-mix(in srgb, ${dotColor} 6%, transparent)`,
          }}
        >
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
