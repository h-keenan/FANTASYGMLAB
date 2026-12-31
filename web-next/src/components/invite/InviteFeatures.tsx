"use client";

import { PositionBadge } from "@/components/PositionBadge";
import { Surface } from "@/components/ui/kit";
import { INVITE_COPY, INVITE_FEATURES, type FeatureRow, type FeatureVisual } from "@/lib/simInvite";

const rowBox = { background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)", border: "1px solid var(--color-border)" } as const;
const toneColor = { good: "var(--color-success)", muted: "var(--color-text-muted)", plain: "var(--color-text-secondary)" } as const;

function Row({ row }: { row: FeatureRow }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-xl px-3 py-2" style={rowBox}>
      <PositionBadge position={row.pos} />
      <span className="min-w-[6rem] flex-1 break-words text-sm font-semibold">{row.label}</span>
      <span className="text-xs font-semibold" style={{ color: toneColor[row.tone] }}>{row.note}</span>
    </div>
  );
}

/** The little drawing above each card, built from the shared position badge and tokens (never a picture, never a real name). */
function Visual({ visual }: { visual: FeatureVisual }) {
  if (visual.kind === "rows") {
    return <div className="flex flex-col gap-2">{visual.rows.map((r) => <Row key={r.label} row={r} />)}</div>;
  }
  if (visual.kind === "trade") {
    return (
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          {[visual.give, visual.get].map((side) => (
            <div key={side.label} className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-xl px-3 py-2" style={rowBox}>
              <PositionBadge position={side.pos} />
              <span className="min-w-[4rem] flex-1 break-words text-sm font-semibold">{side.label}</span>
            </div>
          ))}
        </div>
        <div className="rounded-xl px-3 py-2 text-center text-sm font-semibold" style={{ color: "var(--color-success)", border: "1px solid color-mix(in srgb, var(--color-success) 45%, transparent)", background: "color-mix(in srgb, var(--color-success) 12%, transparent)" }}>
          {visual.callout}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 px-1">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="break-words text-sm font-semibold">{visual.you.label}</div>
          <div className="text-2xl font-extrabold tabular-nums">{visual.you.points}</div>
        </div>
        <div className="pb-1 text-xs" style={{ color: "var(--color-text-muted)" }}>{visual.middle}</div>
        <div className="min-w-0 text-right">
          <div className="break-words text-sm font-semibold">{visual.them.label}</div>
          <div className="text-2xl font-extrabold tabular-nums" style={{ color: "var(--color-text-secondary)" }}>{visual.them.points}</div>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full" style={{ background: "color-mix(in srgb, var(--color-text-primary) 12%, transparent)" }} aria-hidden="true">
        <div className="h-full rounded-full" style={{ width: `${visual.chance}%`, background: "var(--color-accent)" }} />
      </div>
      <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>{visual.chanceText}</div>
    </div>
  );
}

/** "What is FantasyDesk?" and its four feature cards: one column on a phone, two from 1024px. Shown in every state of the invite page. */
export function InviteFeatures() {
  return (
    <section aria-labelledby="invite-what" className="flex flex-col gap-3" data-testid="invite-features">
      <div className="flex flex-col gap-1">
        <h2 id="invite-what" className="text-xl font-extrabold">{INVITE_COPY.whatTitle}</h2>
        <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{INVITE_COPY.whatLine}</p>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {INVITE_FEATURES.map((f) => (
          <Surface key={f.key} padding="none" className="flex flex-col overflow-hidden">
            <div className="p-3" aria-hidden="true"><Visual visual={f.visual} /></div>
            <div className="flex flex-col gap-1 p-3" style={{ borderTop: "1px solid var(--color-border)" }}>
              <h3 className="text-base font-extrabold">{f.title}</h3>
              <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{f.body}</p>
            </div>
          </Surface>
        ))}
      </div>
    </section>
  );
}
