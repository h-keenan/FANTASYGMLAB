import { PhotoRow } from "@/components/ui/PhotoRow";
import { PositionBadge } from "@/components/PositionBadge";
import { TeamHelmet } from "@/components/ui/TeamHelmet";
import { Tag } from "@/components/ui/Tag";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { HOW_SAMPLE, SAMPLE_LABEL, START_SAMPLE, WELCOME_SAMPLE, WELCOME_SAMPLE_LABEL, findTeam } from "@/lib/onboardingFlow";

import "./ui/ui.css";

/**
 * The made-up pictures inside the welcome steps (app twin: mobile/src/components/OnboardingSamples.tsx). Every player here is
 * invented, every picture says it is a sample, and the only marks are our own helmets. They sit on the shared glass surface.
 */

/** First card: a three-player sample lineup. */
export function WelcomeSample() {
  return (
    <section className="ob-sample" aria-label={WELCOME_SAMPLE_LABEL} data-testid="onboarding-welcome-sample">
      <p className="ob-sample-label">{WELCOME_SAMPLE_LABEL}</p>
      <div className="glass-surface ob-sample-card">
        {WELCOME_SAMPLE.map((p, i) => (
          <PhotoRow
            key={p.name}
            last={i === WELCOME_SAMPLE.length - 1}
            photo={{ playerId: null, name: p.name, position: p.position, team: p.team }}
            title={p.name}
            metaParts={[
              { key: "pos", text: p.position, position: p.position },
              { key: "team", text: p.team },
            ]}
            trailingValue={p.points}
            trailingLabel={p.status}
          />
        ))}
      </div>
    </section>
  );
}

/** "One game becomes your points": one player's Sunday and what it adds up to. */
export function HowSample({ team }: { team: string | null }) {
  const code = findTeam(team)?.code ?? HOW_SAMPLE.defaultTeam;
  return (
    <section className="ob-sample" aria-label={`${SAMPLE_LABEL}: ${HOW_SAMPLE.name}'s game`} data-testid="onboarding-how">
      <p className="ob-sample-label">{SAMPLE_LABEL}</p>
      <div className="glass-surface ob-sample-card ob-sample-pad">
        <div className="ob-sample-head">
          <PlayerAvatarSlot player={{ id: null, name: HOW_SAMPLE.name, position: HOW_SAMPLE.position, team: code }} nonInteractive="sample player" />
          <span className="ob-sample-who">
            <span className="ob-sample-name">{HOW_SAMPLE.name}</span>
            <span className="ob-sample-meta">
              <PositionBadge position={HOW_SAMPLE.position} />
              <TeamHelmet team={code} size={18} />
              <span>{code}</span>
            </span>
          </span>
          <Tag label={HOW_SAMPLE.badge} tone="accent" />
        </div>
        <p className="ob-sample-label ob-sample-day">{HOW_SAMPLE.day}</p>
        <ul className="ob-sample-lines">
          {HOW_SAMPLE.lines.map((line) => (
            <li key={line.label}>
              <span>{line.label}</span>
              <span className="ob-sample-plus">{line.points}</span>
            </li>
          ))}
        </ul>
        <div className="ob-sample-total">
          <span className="ob-sample-total-text">
            <span>{HOW_SAMPLE.totalLabel}</span>
            <span className="ob-sample-meta">{HOW_SAMPLE.totalNote}</span>
          </span>
          <span className="ob-sample-big">{HOW_SAMPLE.total}</span>
        </div>
      </div>
      <p className="ob-sample-spots">
        <span>{HOW_SAMPLE.spotsLabel}</span>
        {HOW_SAMPLE.spots.map((s) => (
          <PositionBadge key={s} position={s} />
        ))}
      </p>
    </section>
  );
}

/** "Where do you want to start?": a made-up week so the two choices below have a picture. */
export function StartSample() {
  const { yours, rival, week } = START_SAMPLE;
  return (
    <section className="ob-sample" aria-label={`${SAMPLE_LABEL} matchup`} data-testid="onboarding-start-sample">
      <div className="glass-surface ob-sample-card ob-sample-pad">
        <p className="ob-sample-label">{week}</p>
        <div className="ob-sample-vs">
          <span className="ob-sample-who">
            <span className="ob-sample-name">{yours.name}</span>
            <span className="ob-sample-meta">{yours.note}</span>
          </span>
          <span className="ob-sample-big">{yours.points}</span>
        </div>
        <div className="ob-sample-vs">
          <span className="ob-sample-name">{rival.name}</span>
          <span className="ob-sample-big ob-sample-big--quiet">{rival.points}</span>
        </div>
      </div>
    </section>
  );
}
