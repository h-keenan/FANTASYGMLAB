import Link from "next/link";
import type { ReactNode } from "react";

import { PlayerAvatar } from "@/components/PlayerAvatar";
import { Tag } from "@/components/ui/Tag";
import { PRIMITIVE_TEST_IDS, type TagTone } from "@/lib/uiPrimitives";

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
  subSecondary,
  photo,
  leading,
  trailingValue,
  trailingLabel,
  trailingMoney,
  trailingTag,
  href,
  last,
  testId = PRIMITIVE_TEST_IDS.photoRow,
}: {
  title: string;
  sub?: string | null;
  subSecondary?: string | null;
  photo?: PhotoRowPlayer;
  leading?: ReactNode;
  trailingValue?: string | null;
  trailingLabel?: string | null;
  /** Money is the only thing drawn green. Anything else is a plain white tabular number. */
  trailingMoney?: boolean;
  trailingTag?: { label: string; tone?: TagTone };
  href?: string;
  /** Suppresses the hairline under the row. */
  last?: boolean;
  testId?: string;
}) {
  const body = (
    <>
      {photo ? (
        <PlayerAvatar playerId={photo.playerId} tier={photo.tier ?? undefined} size={44} fallbackLabel={photo.name} name={photo.name} position={photo.position} team={photo.team} />
      ) : (
        leading
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body-lg font-bold" style={{ color: "var(--color-text-primary)" }}>{title}</span>
        {sub ? <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{sub}</span> : null}
        {subSecondary ? <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{subSecondary}</span> : null}
      </span>
      {trailingValue ? (
        <span className="flex shrink-0 flex-col items-end">
          <span className="text-title font-bold tabular-nums" style={{ color: trailingMoney ? "var(--color-success)" : "var(--color-text-primary)" }}>{trailingValue}</span>
          {trailingLabel ? <span className="text-label" style={{ color: "var(--color-text-secondary)" }}>{trailingLabel}</span> : null}
        </span>
      ) : trailingTag ? (
        <Tag label={trailingTag.label} tone={trailingTag.tone} />
      ) : href ? (
        <span aria-hidden="true" style={{ color: "var(--color-text-muted)" }}>{"›"}</span>
      ) : null}
    </>
  );
  const className = "flex items-center gap-3 py-3";
  const style = {
    minHeight: 60,
    borderBottom: last ? undefined : "var(--border-width-default) solid var(--color-border)",
  };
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
