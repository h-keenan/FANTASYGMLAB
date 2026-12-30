import { HELMET_EAR, HELMET_MASK, HELMET_SHELL, HELMET_SHINE, HELMET_STRIPE, HELMET_VIEW, teamHelmetColors } from "@/lib/teamHelmet";

/**
 * A team's mark: our own plain helmet in its colours (lib/teamHelmet.ts), never an NFL logo. Decorative: the team code or name beside it
 * is what is read out. Renders nothing for a team we do not know. `size` is the width; the rim colour follows the theme
 * (`--helmet-rim`, globals.css). Twin: mobile/src/components/TeamHelmet.tsx.
 */
export function TeamHelmet({ team, size = 22, className }: { team: string | null | undefined; size?: number | string; className?: string }) {
  const c = teamHelmetColors(team);
  if (!c) return null;
  const { x, y, w, h } = HELMET_VIEW;
  return (
    <svg aria-hidden="true" data-testid="team-helmet" data-team={c.code} className={className} viewBox={`${x} ${y} ${w} ${h}`} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ width: size, height: "auto", aspectRatio: `${w} / ${h}`, flexShrink: 0 }}>
      {HELMET_MASK.map((d) => <path key={`rim${d}`} d={d} style={{ stroke: "var(--helmet-rim)" }} strokeWidth={4.6} />)}
      {HELMET_MASK.map((d) => <path key={d} d={d} stroke={c.trim} strokeWidth={3} />)}
      <path d={HELMET_SHELL} fill={c.shell} style={{ stroke: "var(--helmet-rim)" }} strokeWidth={1.6} />
      <path d={HELMET_STRIPE} fill={c.trim} />
      <path d={HELMET_SHINE} stroke="#ffffff" strokeOpacity={0.28} strokeWidth={2.6} />
      <circle cx={HELMET_EAR.cx} cy={HELMET_EAR.cy} r={HELMET_EAR.outer} fill={c.trim} />
      <circle cx={HELMET_EAR.cx} cy={HELMET_EAR.cy} r={HELMET_EAR.inner} fill={c.shell} />
    </svg>
  );
}
