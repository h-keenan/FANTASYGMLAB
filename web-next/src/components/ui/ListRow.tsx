"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui/Icon";
import { TapScopeContext, usePlayerOpener } from "@/components/ui/PlayerOpenContext";
import type { PlayerRef } from "@/lib/playerAnatomy";
import type { MetaPart } from "@/lib/playerMetaFit";
import { PlayerMetaLine } from "@/components/ui/PlayerMetaLine";
import { canOpenPlayer, playerOpenLabel } from "@/lib/playerTap";
import { PRIMITIVE_TEST_IDS } from "@/lib/uiPrimitives";
import { Facts } from "@/components/ui/Facts";

import "./ui.css";

/** A value this short ("4-1", "+3.0", "$12") never breaks over two lines; a longer one may wrap. Same number in the app's row. */
const SHORT_VALUE = 10;

/**
 * THE list row (kit foundation; twin of mobile/src/components/ListRow.tsx, same props). Avatar slot, title, subtitle, a
 * trailing value (with a small label under it) or any trailing node such as a Tag or InjuryChip, an optional chevron, 44px
 * minimum height, and a hairline divider.
 *
 * Usage: put the rows of one list inside ONE `<Surface padding="none">`. Every row but the last keeps its divider
 * (`:last-child` hides the last one; pass `divider={false}` to drop it yourself). Give a row `onPress` (button) or `href`
 * (link) to make it tappable; a tappable row shows the chevron unless `chevron={false}`. `valueTone="money"` is the one
 * green (bids, salary, FAAB). Player rows keep using `PlayerRow` (web) / `PlayerListRow` (app), which carry the player
 * anatomy; ListRow is for everything else and takes a player avatar through `avatar` when a list only needs a face.
 */
export interface ListRowProps {
  /** Crest, avatar or icon (40px box). Decorative: the title names the row. */
  avatar?: ReactNode;
  /** The avatar is itself a button or link (a player photo that opens the player): it stays in the accessibility tree instead of being hidden. */
  avatarInteractive?: boolean;
  title: string;
  /** A small node right after the title, such as a position pill. */
  titleExtra?: ReactNode;
  subtitle?: string;
  /** A player row's one meta line (position in its colour, team, ...): replaces `subtitle` (module 3). */
  metaParts?: readonly MetaPart[];
  /** A status line under the meta line ("Questionable"), in the tone the shared injury map gives it. */
  statusNote?: { text: string; tone: "danger" | "warning" | "muted" } | null;
  /** Trailing value ("91", "$9"). Ignored when `trailing` is given. */
  value?: string;
  /** Small caption under the value ("OVR", "bid"). */
  valueLabel?: string;
  valueTone?: "default" | "money";
  /** Replaces the value: a chip, tag or any short node. */
  trailing?: ReactNode;
  chevron?: boolean;
  /**
   * The row is about one player: the whole row (photo, name, line) opens that player, one tap target and one tab stop, like the
   * avatar does. A photo in `avatar` inside it draws plain. Ignored when the row has its own `onPress` or `href`, or no player id.
   */
  player?: PlayerRef;
  onPress?: () => void;
  href?: string;
  /** Hairline below the row. Default true; the last row of a list hides it on web. */
  divider?: boolean;
  /** One spoken label for the whole tappable row. */
  ariaLabel?: string;
  testId?: string;
}

export function ListRow({
  avatar,
  avatarInteractive = false,
  title,
  titleExtra,
  subtitle,
  metaParts,
  statusNote,
  value,
  valueLabel,
  valueTone = "default",
  trailing,
  chevron,
  player,
  onPress,
  href,
  divider = true,
  ariaLabel,
  testId = PRIMITIVE_TEST_IDS.listRow,
}: ListRowProps) {
  const openPlayer = usePlayerOpener();
  const playerTap = Boolean(player && !onPress && !href && canOpenPlayer(player));
  const press = playerTap && player ? () => openPlayer?.(player) : onPress;
  const tappable = Boolean(press || href);
  const showChevron = chevron ?? (tappable && !playerTap);
  const body = (
    <>
      {avatar ? (
        <span aria-hidden={avatarInteractive ? undefined : "true"} className="flex shrink-0 items-center justify-center" style={{ minWidth: 40, minHeight: 40 }}>
          {avatar}
        </span>
      ) : null}
      <span className="kit-row-main">
        <span className="kit-row-title">{title}{titleExtra ? <span className="kit-row-title-extra">{titleExtra}</span> : null}</span>
        {metaParts && metaParts.length > 0 ? <PlayerMetaLine parts={metaParts} /> : subtitle ? <span className="kit-row-subtitle"><Facts text={subtitle} /></span> : null}
        {statusNote ? <span className="kit-row-subtitle" style={{ color: statusNote.tone === "danger" ? "var(--color-danger)" : statusNote.tone === "warning" ? "var(--color-warning)" : "var(--color-text-muted)" }} data-testid="row-status-note">{statusNote.text}</span> : null}
      </span>
      {trailing || value ? (
        <span className="kit-row-trailing">
          {trailing ?? (
            <>
              <span className="kit-row-value" data-tone={valueTone} data-short={(value?.length ?? 0) <= SHORT_VALUE || undefined}>
                {value}
              </span>
              {valueLabel ? <span className="kit-row-value-label">{valueLabel}</span> : null}
            </>
          )}
        </span>
      ) : null}
      {showChevron ? (
        <span className="kit-row-chevron" aria-hidden="true">
          <Icon name="chevron-right" size="sm" />
        </span>
      ) : null}
    </>
  );
  const label = ariaLabel ?? (playerTap && player ? playerOpenLabel(player.name) : undefined);
  const common = { "data-testid": testId, className: "kit-row", "data-divider": divider ? "auto" : "false" } as const;
  if (href) {
    return (
      <Link href={href} aria-label={label} {...common}>
        {body}
      </Link>
    );
  }
  if (press) {
    return (
      <button type="button" aria-label={label} onClick={press} {...(playerTap ? { "data-player-tap": "true" } : {})} {...common}>
        {playerTap ? <TapScopeContext.Provider value>{body}</TapScopeContext.Provider> : body}
      </button>
    );
  }
  return <div {...common}>{body}</div>;
}
