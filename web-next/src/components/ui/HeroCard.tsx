import { Button, ButtonLink } from "@/components/Button";
import type { ReactNode } from "react";

import { Tag } from "@/components/ui/Tag";
import { teamBlockColor, teamBlockInk } from "@/lib/teamBlockColors";
import { PRIMITIVE_TEST_IDS, type TagTone } from "@/lib/uiPrimitives";

export interface HeroStat {
  value: string;
  label: string;
  /** `money` draws the value green; everything else is white. */
  money?: boolean;
}

/**
 * The one focal card of a page (batch-1 primitive; twin of mobile/src/components/HeroCard.tsx, same props and test ids):
 * a flat block (the lead player's team colour when known) with a leading photo, no card or border, a sentence-case kicker and title,
 * an optional tag, a row of big-number stat tiles, free content (photo rows) and one primary button. At most one per page.
 */
export function HeroCard({
  kicker,
  title,
  subtitle,
  leading,
  tag,
  stats,
  children,
  primaryLabel,
  primaryHref,
  onPrimary,
  testId = PRIMITIVE_TEST_IDS.heroCard,
  team,
  blockColor,
}: {
  kicker?: string;
  title: string;
  /** Quiet line under the title (position, team, age). */
  subtitle?: string;
  leading?: ReactNode;
  tag?: { label: string; tone?: TagTone };
  stats?: HeroStat[];
  children?: ReactNode;
  primaryLabel?: string;
  primaryHref?: string;
  onPrimary?: () => void;
  testId?: string;
  /** The lead player's NFL team: the header then sits on that team's colour with computed readable text (lib/teamBlockColors). */
  team?: string | null;
  /** A colour for the header block when there is no real team (the labelled sample league only). */
  blockColor?: string;
}) {
  const block = blockColor ?? teamBlockColor(team);
  const ink = block ? teamBlockInk(block) : null;
  return (
    <section
      data-testid={testId}
      className="hero-story flex flex-col gap-3 overflow-hidden"
    >
      <div className="hero-story-head flex items-center gap-3" style={block && ink ? { background: block, color: ink } : undefined} data-testid={block ? "hero-team-block" : undefined}>
        {leading}
        <div className="min-w-0 flex-1">
          {kicker ? <p className="text-body-sm" style={{ color: ink ?? "var(--color-text-secondary)" }}>{kicker}</p> : null}
          <h2 className="text-title font-bold [text-wrap:balance]" style={{ color: ink ?? "var(--color-text-primary)" }}>{title}</h2>
          {subtitle ? <p className="text-body-sm" style={{ color: ink ?? "var(--color-text-secondary)" }}>{subtitle}</p> : null}
        </div>
        {tag ? <Tag label={tag.label} tone={tag.tone} /> : null}
      </div>
      {stats && stats.length > 0 ? (
        <div className="flex gap-6">
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0 flex-1">
              <p className="text-title font-bold tabular-nums" style={{ color: stat.money ? "var(--color-success)" : "var(--color-text-primary)" }}>{stat.value}</p>
              {stat.label ? <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{stat.label}</p> : null}
            </div>
          ))}
        </div>
      ) : null}
      {children ? <div className="flex flex-col gap-3">{children}</div> : null}
      {primaryLabel && primaryHref ? (
        <ButtonLink href={primaryHref} fullWidth data-testid={PRIMITIVE_TEST_IDS.heroAction}>
          {primaryLabel}
        </ButtonLink>
      ) : primaryLabel && onPrimary ? (
        <Button fullWidth data-testid={PRIMITIVE_TEST_IDS.heroAction} onClick={onPrimary}>
          {primaryLabel}
        </Button>
      ) : null}
    </section>
  );
}
