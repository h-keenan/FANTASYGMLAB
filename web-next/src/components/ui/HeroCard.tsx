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
 * a glass layer with an accent rim and a soft accent wash, a leading photo or crest, a sentence-case kicker and title,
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
}) {
  const block = teamBlockColor(team);
  const ink = block ? teamBlockInk(block) : null;
  return (
    <section
      data-testid={testId}
      className="enter-hero glass-surface glass-surface--primary flex flex-col gap-3 overflow-hidden p-4"
    >
      <div className="flex items-center gap-3" style={block && ink ? { background: block, color: ink, margin: "calc(-1 * var(--space-md, 16px))", marginBottom: 0, padding: "var(--space-md, 16px)" } : undefined} data-testid={block ? "hero-team-block" : undefined}>
        {leading}
        <div className="min-w-0 flex-1">
          {kicker ? <p className="text-body-sm font-semibold" style={{ color: ink ?? "var(--color-accent)" }}>{kicker}</p> : null}
          <h2 className="text-title font-bold" style={{ color: ink ?? "var(--color-text-primary)" }}>{title}</h2>
          {subtitle ? <p className="text-body-sm" style={{ color: ink ?? "var(--color-text-secondary)" }}>{subtitle}</p> : null}
        </div>
        {tag ? <Tag label={tag.label} tone={tag.tone} /> : null}
      </div>
      {stats && stats.length > 0 ? (
        <div className="flex gap-2">
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0 flex-1 p-3" style={{ borderRadius: "var(--radius-md, 14px)", background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)" }}>
              <p className="text-title font-bold tabular-nums" style={{ color: stat.money ? "var(--color-success)" : "var(--color-text-primary)" }}>{stat.value}</p>
              <p className="text-label" style={{ color: "var(--color-text-secondary)" }}>{stat.label}</p>
            </div>
          ))}
        </div>
      ) : null}
      {children}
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
