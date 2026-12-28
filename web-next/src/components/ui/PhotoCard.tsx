import type { ReactNode } from "react";

import { avatarChain, isRealHeadshotId } from "@/lib/avatarFallback";
import { teamBlockColor } from "@/lib/teamBlockColors";

export type PhotoCardPlayer = { id?: string | null; name?: string | null; team?: string | null; position?: string | null };

/**
 * The approved photo card (founders' picture, 2026-12-28): words on the left, the player's cut-out photo standing on his team's colour
 * on the right. Web twin of mobile/src/components/desk/PhotoCard.tsx. The card is a plain container; `children` is the words'
 * action slot (a button or link). The colour wash starts right of the words so text keeps its contrast. No photo: the team logo;
 * no player at all: the card is just words on the glass (never a made-up face).
 */
export function PhotoCard({ title, sub, detail, player, tall, children, testId = "photo-card" }: { title: string; sub?: string | null; detail?: string | null; player?: PhotoCardPlayer | null; tall?: boolean; children?: ReactNode; testId?: string }) {
  const source = player ? avatarChain({ playerId: player.id, name: player.name, team: player.team, position: player.position }).find((s) => s.kind !== "monogram") : undefined;
  const logo = !source && player?.team ? avatarChain({ playerId: player.team, team: player.team, position: "DEF" }).find((s) => s.kind === "teamLogo") : undefined;
  const art = (source ?? logo) as { url: string; kind: string } | undefined;
  const cutout = art?.kind === "headshot" && isRealHeadshotId(player?.id);
  const block = teamBlockColor(player?.team);
  const artWidth = tall ? 156 : 128;
  return (
    <div className="glass-surface" data-testid={testId} style={{ position: "relative", overflow: "hidden", minHeight: tall ? 132 : 108, display: "flex", alignItems: "stretch" }}>
      {block ? <span aria-hidden="true" style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: artWidth * 1.6, background: `linear-gradient(90deg, color-mix(in srgb, ${block} 0%, transparent), color-mix(in srgb, ${block} 85%, transparent))` }} /> : null}
      {art ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={art.url} alt="" aria-hidden="true" loading="lazy" style={cutout ? { position: "absolute", right: 0, bottom: 0, width: artWidth, height: tall ? 124 : 104, objectFit: "contain", objectPosition: "bottom" } : { position: "absolute", right: "var(--space-lg)", top: "50%", width: 48, height: 48, marginTop: -24, objectFit: "contain" }} />
      ) : null}
      <div style={{ position: "relative", flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2, padding: "var(--space-md) var(--space-lg)", paddingRight: art ? artWidth - 20 : "var(--space-lg)", justifyContent: "center" }}>
        <span style={{ fontSize: tall ? "var(--text-title)" : "var(--text-body-lg)", fontWeight: 700, lineHeight: 1.25, color: "var(--color-text-primary)" }}>{title}</span>
        {sub ? <span style={{ fontSize: "var(--text-body)", fontWeight: 600, color: "var(--color-accent)" }}>{sub}</span> : null}
        {detail ? <span style={{ fontSize: "var(--text-body)", color: "var(--color-text-secondary)" }}>{detail}</span> : null}
        {children}
      </div>
    </div>
  );
}
