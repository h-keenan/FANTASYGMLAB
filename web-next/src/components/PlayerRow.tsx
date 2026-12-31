import type { ReactNode } from "react";

import type { PlayerQuickViewIdentity } from "@/context/PlayerQuickViewContext";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { PlayerMetaLine } from "@/components/PlayerInjuryBadge";
import { PositionBadge } from "@/components/PositionBadge";
import { PlayerName } from "@/components/PlayerName";
import { posAccentStyle } from "@/lib/playerPresentation";

/**
 * The standard left half of every player row: position badge, 40px avatar,
 * bold name, then a muted subline with the injury pill beside it. Replaces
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
  avatarSize = 40,
  fallbackLabel,
  leading,
  after,
  className = "min-w-0",
  shortName = false,
  badgeBelow = false,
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
}) {
  const body = (
    <>
      {leading}
      {badgeBelow ? null : <PositionBadge position={position} />}
      <PlayerAvatar playerId={playerId ?? undefined} tier={tier ?? undefined} size={avatarSize} name={name} position={position} fallbackLabel={fallbackLabel} />
      <div className="flex flex-col gap-0.5 min-w-0">
        <PlayerName
          name={name}
          short={shortName}

          className="text-sm font-bold"
          style={{ color: muted ? "var(--color-text-secondary)" : "var(--color-text-primary)" }}
        />
        <PlayerMetaLine injuryStatus={injuryStatus}>
          {badgeBelow && position ? (
            <span className="inline-flex flex-wrap items-center gap-x-1.5">
              <PositionBadge position={position} />
              {children}
            </span>
          ) : (
            children
          )}
        </PlayerMetaLine>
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
      className={`pos-accent flex items-center justify-between gap-3 py-2 ${className}`.trim()}
      style={{ ...posAccentStyle(identityProps.position), ...(bordered ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : null) }}
    >
      <PlayerIdentity {...identityProps} />
      {trailing ? <div className="flex items-center gap-2 shrink-0">{trailing}</div> : null}
    </div>
  );
}
