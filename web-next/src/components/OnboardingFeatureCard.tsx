import { HeroCard } from "@/components/ui/HeroCard";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { FEATURE_SAMPLES, SAMPLE_DATA_LABEL, type FeatureKey, type SampleRow } from "@/lib/onboardingFlow";

function Crest({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center text-body-sm font-bold"
      style={{ width: 44, height: 44, borderRadius: 9999, background: "var(--color-accent-soft)", color: "var(--color-accent)" }}
    >
      {label}
    </span>
  );
}

function rowProps(row: SampleRow) {
  return {
    title: row.title,
    sub: row.sub,
    trailingValue: row.value,
    trailingLabel: row.valueLabel,
    trailingMoney: row.money,
    ...(row.crest ? { leading: <Crest label={row.crest} /> } : { photo: { playerId: null, name: row.title, position: row.position } }),
  };
}

/**
 * A live example of one feature for the replay tour: the shared HeroCard and PhotoRow filled with sample data. It
 * replaces the old static screenshots, so it always matches the real components. Samples live in lib/onboardingFlow.ts.
 */
export function OnboardingFeatureCard({ featureKey }: { featureKey: FeatureKey }) {
  const sample = FEATURE_SAMPLES[featureKey];
  const { hero } = sample;
  return (
    <div className="onboarding-sample" data-testid="onboarding-sample">
      {hero ? (
        <HeroCard
          kicker={hero.kicker}
          title={hero.title}
          subtitle={hero.subtitle}
          stats={hero.stats}
        />
      ) : null}
      {sample.rows.length > 0 ? (
        <div className="onboarding-glass onboarding-sample-rows">
          {sample.rows.map((row, i) => (
            <PhotoRow key={row.title} {...rowProps(row)} last={i === sample.rows.length - 1} />
          ))}
        </div>
      ) : null}
      <p className="onboarding-sample-note">{SAMPLE_DATA_LABEL}</p>
    </div>
  );
}
