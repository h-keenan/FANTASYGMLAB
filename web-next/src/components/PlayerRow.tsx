import type { ReactNode } from "react";

import type { PlayerQuickViewIdentity } from "@/context/PlayerQuickViewContext";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { PlayerInjuryBadge } from "@/components/PlayerInjuryBadge";
import { PlayerName } from "@/components/PlayerName";
import { PlayerMetaLine } from "@/components/ui/PlayerMetaLine";
import { AVATAR_BASE_SIZE, PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER } from "@/lib/playerAnatomy";
import { positionBadgeLabel } from "@/lib/playerPresentation";
import { positionLeadParts, type MetaPart } from "@/lib/playerMetaFit";

/**
 * The standard left half of every player row (module 3): the 44 photo, the 16 semibold name, then ONE 13px meta line that starts with
 * the position in its colour ("QB · MIA · Age 23"), and the injury chip on its own line under it. No position pill. Replaces
 * the ten local copies that each restated this markup with slightly
 * different gaps. Wraps itself in `PlayerIdentityTrigger` (opens Player
 * Quick View) when `identity` is given; pass `disableQuickView` when the
 * row already sits inside its own button.
 */
export function PlayerIdentity({
  identity,
  playerId,
  name,
  position,
  tier,
  injuryStatus,
  muted = false,
  disableQuickView = false,
  avatarSize = AVATAR_BASE_SIZE[PLAYER_ROW_TIER],
  fallbackLabel,
  leading,
  after,
  className = "min-w-0",
  shortName = false,
  badgeBelow: _badgeBelow = false,
  slotLabel,
  children,
}: {
  /** Quick View payload. Omit for a non-interactive identity. */
  identity?: PlayerQuickViewIdentity | null;
  playerId?: string | null;
  name: string;
  position?: string | null;
  tier?: string | null;
  injuryStatus?: string | null;
  /** Bench / secondary rows render the name in the secondary color. */
  muted?: boolean;
  disableQuickView?: boolean;
  avatarSize?: number;
  /** Initials shown in the avatar ring when the player has no photo. */
  fallbackLabel?: string | null;
  /** Node before the badge (e.g. an overall-rank number). */
  leading?: ReactNode;
  /** Extra line under the subline (e.g. a trending tag). */
  after?: ReactNode;
  /** Wrapper classes; pass "flex-1 min-w-0" to make the identity fill the row. */
  className?: string;
  /** Always the short form ("J. Surname"), the shared PlayerName `short` prop. */
  shortName?: boolean;
  /** Narrow columns (a trade side beside another): the position pill moves from before the photo to the subline, so the name keeps the width and reads on one line. */
  badgeBelow?: boolean;
  /** Subline content ("MIA · Age 23"). */
  children?: ReactNode;
  /** A lineup slot label ("FLEX"): kept readable before the position on the meta line. */
  slotLabel?: string | null;
}) {
  const lead: MetaPart[] = positionLeadParts(position, position ? positionBadgeLabel(position) : null, slotLabel);
  const childText = typeof children === "string" && children ? children : null;
  const childNode = childText ? null : children;
  const metaParts: MetaPart[] = [...lead, ...(childText ? [{ key: "detail", text: childText }] : [])];
  const body = (
    <>
      {leading}
      <PlayerAvatar playerId={playerId ?? undefined} tier={tier ?? undefined} size={avatarSize} name={name} position={position} fallbackLabel={fallbackLabel} />
      <div className="flex flex-col gap-0.5 min-w-0">
        <PlayerName
          name={name}
          short={shortName}
          className="text-body-lg font-semibold"
          style={{ color: muted ? "var(--color-text-secondary)" : "var(--color-text-primary)" }}
        />
        {metaParts.length > 0 ? <PlayerMetaLine parts={metaParts} /> : null}
        {childNode ? <span className="text-label leading-4" style={{ color: "var(--color-text-secondary)" }}>{childNode}</span> : null}
        {injuryStatus ? <span className="flex"><PlayerInjuryBadge status={injuryStatus} /></span> : null}
        {after}
      </div>
    </>
  );
  if (identity && !disableQuickView) {
    return (
      <PlayerIdentityTrigger identity={identity} className={`flex items-center gap-3 ${className}`}>
        {body}
      </PlayerIdentityTrigger>
    );
  }
  return <div className={`flex items-center gap-3 ${className}`}>{body}</div>;
}

/**
 * A full player row: `PlayerIdentity` on the left, a trailing slot on the
 * right (gauges, `ValueStat`, actions). `bordered` adds the hairline divider
 * list rows use.
 */
export function PlayerRow({
  trailing,
  bordered = false,
  className = "",
  ...identityProps
}: Parameters<typeof PlayerIdentity>[0] & {
  trailing?: ReactNode;
  bordered?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 py-2 ${className}`.trim()}
      style={{ minHeight: PLAYER_ROW_MIN_HEIGHT, ...(bordered ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : null) }}
    >
      <PlayerIdentity {...identityProps} />
      {trailing ? <div className="flex items-center gap-2 shrink-0">{trailing}</div> : null}
    </div>
  );
}
