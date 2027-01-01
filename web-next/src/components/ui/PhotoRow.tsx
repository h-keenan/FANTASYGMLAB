import Link from "next/link";
import type { ReactNode } from "react";

import { AVATAR_BASE_SIZE, PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER } from "@/lib/playerAnatomy";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Tag } from "@/components/ui/Tag";
import { PlayerMetaLine } from "@/components/ui/PlayerMetaLine";
import type { MetaPart } from "@/lib/playerMetaFit";
import { PRIMITIVE_TEST_IDS, type TagTone } from "@/lib/uiPrimitives";
import { Icon } from "@/components/ui/Icon";

export interface PhotoRowPlayer {
  playerId: string | null | undefined;
  name: string;
  position?: string | null;
  team?: string | null;
  tier?: string | null;
}

/**
 * Photo + title + one or two lines of sub text + optional trailing value or tag (batch-1 primitive; twin of
 * mobile/src/components/PhotoRow.tsx, same props and test id). The sub text is shown IN FULL: it wraps, it is never
 * clamped, and the title (a player name such as "J. Surname") is never ellipsized. `photo` uses the shared
 * PlayerAvatar; `leading` takes any node (league crest, icon tile). `href` makes the row a link.
 */
export function PhotoRow({
  title,
  sub,
  metaParts,
  subSecondary,
  photo,
  leading,
  trailingValue,
  trailingLabel,
  trailingNote,
  trailingMoney,
  trailingTag,
  trailingChip,
  tags,
  extraPhoto,
  href,
  onPress,
  external,
  last,
  testId = PRIMITIVE_TEST_IDS.photoRow,
}: {
  title: string;
  sub?: string | null;
  /** A player row's one meta line (position in its colour, team, ...): drawn instead of `sub` (module 3). */
  metaParts?: readonly MetaPart[];
  subSecondary?: string | null;
  photo?: PhotoRowPlayer;
  leading?: ReactNode;
  trailingValue?: string | null;
  trailingLabel?: string | null;
  /** A quiet muted line under the label ("21.4 last wk"). */
  trailingNote?: string | null;
  /** Money is the only thing drawn green. Anything else is a plain white tabular number. */
  trailingMoney?: boolean;
  trailingTag?: { label: string; tone?: TagTone };
  /** A ready-made chip in the trailing slot (the roster's injury chip); wins over trailingTag. */
  trailingChip?: ReactNode;
  /** Small tags above the title (event type, Unconfirmed). Two at most. */
  tags?: Array<{ label: string; tone?: TagTone }>;
  /** A second photo drawn overlapped on the first (a two-player story). */
  extraPhoto?: PhotoRowPlayer;
  href?: string;
  /** The row opens something in place (the player quick view) instead of navigating. */
  onPress?: () => void;
  /** `href` is an outside article: a plain anchor that opens in a new tab. */
  external?: boolean;
  /** Suppresses the hairline under the row. */
  last?: boolean;
  testId?: string;
}) {
  const body = (
    <>
      {photo ? (
        <span className="flex shrink-0 items-center">
          <PlayerAvatar playerId={photo.playerId} tier={photo.tier ?? undefined} size={AVATAR_BASE_SIZE[PLAYER_ROW_TIER]} fallbackLabel={photo.name} name={photo.name} position={photo.position} team={photo.team} />
          {extraPhoto ? (
            <span className="-ml-3 flex">
              <PlayerAvatar playerId={extraPhoto.playerId} tier={extraPhoto.tier ?? undefined} size={AVATAR_BASE_SIZE[PLAYER_ROW_TIER]} fallbackLabel={extraPhoto.name} name={extraPhoto.name} position={extraPhoto.position} team={extraPhoto.team} />
            </span>
          ) : null}
        </span>
      ) : (
        leading
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {tags && tags.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            {tags.map((tag) => (
              <Tag key={tag.label} label={tag.label} tone={tag.tone} />
            ))}
          </span>
        ) : null}
        <span className="text-body-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>{title}</span>
        {metaParts && metaParts.length > 0 ? <PlayerMetaLine parts={metaParts} /> : sub ? <span className="text-label" style={{ color: "var(--color-text-secondary)" }}>{sub}</span> : null}
        {subSecondary ? <span className="text-label" style={{ color: "var(--color-text-secondary)" }}>{subSecondary}</span> : null}
      </span>
      {trailingValue ? (
        <span className="flex shrink-0 flex-col items-end">
          <span className="font-bold tabular-nums" style={{ fontSize: "var(--text-title-sm)", color: trailingMoney ? "var(--color-success)" : "var(--color-text-primary)" }}>{trailingValue}</span>
          {trailingLabel ? <span className="text-caption" style={{ color: "var(--color-text-muted)" }}>{trailingLabel}</span> : null}
          {trailingNote ? <span className="text-caption tabular-nums" style={{ color: "var(--color-text-muted)" }} data-testid="row-trailing-note">{trailingNote}</span> : null}
        </span>
      ) : trailingChip ? (
        <span className="flex shrink-0 items-center">{trailingChip}</span>
      ) : trailingTag ? (
        <Tag label={trailingTag.label} tone={trailingTag.tone} style={{ alignSelf: "center" }} />
      ) : href ? (
        <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
      ) : null}
    </>
  );
  const className = "flex items-center gap-3 py-3";
  const style = {
    minHeight: photo ? PLAYER_ROW_MIN_HEIGHT : 60,
    borderBottom: last ? undefined : "var(--border-width-default) solid var(--color-border)",
  };
  if (href && external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" data-testid={testId} className={className} style={style}>
        {body}
      </a>
    );
  }
  if (onPress && !href) {
    return (
      <button type="button" onClick={onPress} data-testid={testId} className={`${className} w-full text-left`} style={{ ...style, background: "none", color: "inherit", cursor: "pointer", borderLeft: 0, borderRight: 0, borderTop: 0 }}>
        {body}
      </button>
    );
  }
  return href ? (
    <Link href={href} data-testid={testId} className={className} style={style}>
      {body}
    </Link>
  ) : (
    <div data-testid={testId} className={className} style={style}>
      {body}
    </div>
  );
}
