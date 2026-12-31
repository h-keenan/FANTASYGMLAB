"use client";

import { useEffect, useMemo, useState } from "react";

import { SimFace } from "@/components/SimHomeParts";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SimTeamLink, simToneColor, type SimCtx } from "@/components/SimGameParts";
import { ToneBadge } from "@/components/ToneBadge";
import { api } from "@/lib/api";
import { REFRESH_FAILED_TEXT } from "@/lib/loadState";
import type { SimLeagueRosterTeam, SimTeamBlock } from "@/lib/simGame";
import { simBestFits, simShoppers } from "@/lib/simHomeView";

const EYEBROW = { letterSpacing: "var(--letter-spacing-badge)" } as const;

/**
 * Under the inbox (and in place of the empty screen when there are no offers): who is shopping this week (each AI team's
 * block stance and the position it needs or sells) and the best-fit offers the rosters suggest. Tap a team to open the builder with it.
 */
export function SimTradeMarket({ ctx, teams, onOffer }: { ctx: SimCtx; teams: SimLeagueRosterTeam[] | undefined; onOffer: (partner: string, get?: string, give?: string) => void }) {
  const [blocks, setBlocks] = useState<SimTeamBlock[]>([]);
  const [blockFailed, setBlockFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hasBlock = (ctx.game.settings.block_v ?? 0) >= 1 && ctx.caps.block;
  const { gameId, tick } = ctx;
  useEffect(() => {
    if (!hasBlock) return;
    let cancelled = false;
    Promise.resolve(api.getSimBlock(gameId))
      .then((body) => {
        if (cancelled) return;
        if (body && !body.reason) {
          setBlocks(body.league ?? []);
          setBlockFailed(false);
        } else {
          setBlockFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setBlockFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, tick, hasBlock, attempt]);
  // Without a trade block (an older game) the rosters still say who needs what: their needs stand in for the block.
  const shoppers = useMemo(() => {
    const fromBlock = simShoppers(blocks);
    if (fromBlock.length > 0) return fromBlock;
    const synthetic: SimTeamBlock[] = (teams ?? [])
      .filter((t) => !t.is_you && t.needs.length > 0)
      .map((t) => ({ team_id: t.team_id, name: t.name, stance: "balanced" as const, looking_for: null, needs: t.needs, items: [] }));
    return simShoppers(synthetic);
  }, [blocks, teams]);
  const fits = useMemo(() => simBestFits(teams), [teams]);
  if (shoppers.length === 0 && fits.length === 0 && !blockFailed) return null;
  // Say only what is true: a block read earlier stays up, roster needs stand in for one never read, or there is nothing to show.
  const blockFailedText = blocks.length > 0 ? REFRESH_FAILED_TEXT : shoppers.length > 0 ? "Couldn't read the trade block. These chips come from the rosters." : "Couldn't read the trade block.";
  return (
    <div className="flex flex-col gap-3" data-testid="sim-trade-market">
      {blockFailed ? <RefreshFailedStrip text={blockFailedText} onRetry={() => { setBlockFailed(false); setAttempt((n) => n + 1); }} testId="sim-block-read-failed" /> : null}
      {shoppers.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Who is shopping">
          <span className="text-label font-extrabold " style={{ ...EYEBROW, color: "var(--color-text-muted)" }}>Who is shopping</span>
          <ul className="grid grid-cols-3 gap-2">
            {shoppers.map((s) => (
              <li key={s.teamId} className="glass-surface flex flex-col items-center gap-1 p-3 text-center">
                <SimTeamLink teamId={s.teamId} name={s.name} size="card" hideName />
                <span className="break-words text-xs font-extrabold leading-tight">{s.name}</span>
                <button type="button" className="tap-link" style={{ minHeight: "var(--touch-target-min)" }} onClick={() => onOffer(s.teamId)}>
                  <ToneBadge label={s.chip.label} color={simToneColor(s.chip.tone)} size="sm" />
                  <span className="sr-only">{`. Make an offer to ${s.name}`}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {fits.length > 0 ? (
        <section className="glass-surface flex flex-col gap-2 p-4" aria-label="Best fits">
          <span className="text-label font-extrabold " style={{ ...EYEBROW, color: "var(--color-accent)" }}>Make an offer {"·"} best fits</span>
          <ul className="flex flex-col gap-2">
            {fits.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 p-2 text-left"
                  style={{ minHeight: "var(--touch-target-min)", borderRadius: "var(--radius-card, 12px)", background: "var(--color-surface-muted)" }}
                  onClick={() => (f.direction === "give" ? onOffer(f.teamId, undefined, f.player.id) : onOffer(f.teamId, f.player.id))}
                >
                  <SimTeamLink teamId={null} name={f.teamName} size="card" hideName />
                  <span className="min-w-0 flex-1 text-sm leading-snug">
                    <span className="font-bold">{f.lead} </span>
                    <span style={{ color: "var(--color-text-secondary)" }}>{f.text}</span>
                  </span>
                  <SimFace player={f.player} size={44} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
