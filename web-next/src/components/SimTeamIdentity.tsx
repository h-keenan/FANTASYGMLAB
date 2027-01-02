import type { CSSProperties, ReactNode } from "react";

import { Crest } from "@/components/Crest";
import { SimCrest } from "@/components/SimCrest";
import { personCrestSeed } from "@/lib/simCrest";
import { SIM_TEAM_SIZES, simTeamNameFit, type SimTeamSize } from "@/lib/simTeamIdentity";

/**
 * The generated team logo at a slot from the size table (lib/simTeamIdentity.ts: inline 16 / chip 20 / row 28 / card 44 / hero 56 /
 * sheet 72). The ONLY place a sim component may mount SimCrest (guarded by lib/simTeamIdentityRule.test.ts); use it when the name is
 * printed by the surrounding layout. `label` makes the logo its own accessible image.
 */
export function SimTeamLogo({ name, seat, size = "row", label = false }: { name: string; seat?: string | number | null; size?: SimTeamSize; label?: boolean }) {
  return <SimCrest name={name} seat={seat} size={SIM_TEAM_SIZES[size]} label={label} />;
}

/**
 * A PERSON in a Sim list (a leaderboard or Daily row, a blocked person, the owner of a card): a circle, coloured from the username alone
 * (`personCrestSeed`), so one person is one colour on every page. A team in a league is never drawn with this: it takes its seat (SimTeamLogo).
 */
export function SimPersonLogo({ name, username, size = "row" }: { name: string; username?: string | null; size?: SimTeamSize }) {
  return <Crest kind="person" name={name} seed={personCrestSeed(username, name)} size={SIM_TEAM_SIZES[size]} />;
}

/** The crest at the score card's own pixel size (48, or 44 on a narrow phone): the score card fixes that size, not the slot table. */
export function SimScoreCrest({ name, seat, size }: { name: string; seat?: string | number | null; size: number }) {
  return <SimCrest name={name} seat={seat} size={size} />;
}

/**
 * THE way a Fantasy Sim team is shown: logo + name. The name is never ellipsized and never cut mid-word: it walks the fit ladder
 * (full name, wrapped to two balanced lines, one font step smaller; lib/simTeamIdentity.ts). `stacked` puts the logo above a
 * centered name (matchup / recap sides). `hideName` renders the logo alone (the name is printed beside it by the layout).
 */
export function SimTeamIdentity({
  name,
  seat,
  size = "row",
  stacked = false,
  isYou = false,
  suffix,
  bold = true,
  hideName = false,
  className = "",
  nameClassName = "",
  nameStyle,
}: {
  name: string;
  /** The team's fixed seat in its league (its Sim team id): picks the shield colour so no two teams match. */
  seat?: string | number | null;
  size?: SimTeamSize;
  stacked?: boolean;
  isYou?: boolean;
  suffix?: ReactNode;
  bold?: boolean;
  hideName?: boolean;
  className?: string;
  nameClassName?: string;
  nameStyle?: CSSProperties;
}) {
  const fit = simTeamNameFit(isYou ? `${name} (you)` : name, stacked);
  const layout = stacked ? "flex-col justify-center text-center gap-1" : "items-center gap-2";
  return (
    <span className={`inline-flex min-w-0 ${layout} ${className}`} data-testid="sim-team-identity">
      <SimTeamLogo name={name} seat={seat} size={size} />
      {hideName ? null : (
        <span
          className={`min-w-0 break-words text-sm ${bold ? "font-bold" : "font-medium"} ${nameClassName}`}
          data-fit-stage={fit.stage}
          style={{ textWrap: fit.wrap ? "balance" : undefined, whiteSpace: fit.wrap ? "normal" : "nowrap", fontSize: fit.scale === 1 ? undefined : `${fit.scale}em`, overflowWrap: "break-word", ...nameStyle }}
        >
          {name}
          {isYou ? " (you)" : ""}
        </span>
      )}
      {suffix}
    </span>
  );
}
