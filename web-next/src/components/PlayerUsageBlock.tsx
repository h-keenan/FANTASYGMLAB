"use client";

import { StatRowsCard } from "@/components/StatRows";
import { useState } from "react";
import { Collapse } from "@/components/ui/Presence";
import { usageWhy, type UsageWhy } from "@/lib/computedSurface";
import { UsageProTeaser } from "@/components/UsageProTeaser";
import type { UsageProfile } from "@/lib/api";
import { poolCaption, usageRows } from "@/lib/statRowsPresentation";
import { hasUsageContent, usageDataNote } from "@/lib/usageProfilePresentation";

/** "Why this flag": the numbers behind a role flag (last 4 vs season, games of data, raw totals, percentile caveat), one tap away. */
function WhyThisFlag({ why }: { why: UsageWhy | undefined }) {
  const [open, setOpen] = useState(false);
  if (!why) return null;
  return (
    <div data-testid="usage-why">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="text-xs font-semibold" style={{ background: "none", border: "none", padding: 0, color: "var(--color-accent)", cursor: "pointer", minHeight: "var(--touch-target-min)" }}>
        {open ? "Hide why" : "Why this flag"}
      </button>
      <Collapse open={open}>
        <ul className="flex flex-col gap-1 m-0 p-0 list-none text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="usage-why-rows">
          {why.rows.map((row) => (
            <li key={row.key}>
              <span className="font-bold">{row.label}: </span>
              {row.text}
            </li>
          ))}
          {why.sample ? (
            <li style={{ color: "var(--color-text-muted)" }} data-testid="usage-why-sample">
              {why.sample}
            </li>
          ) : null}
        </ul>
      </Collapse>
    </div>
  );
}

/** Usage card shared by Player Quick View and the full profile: the role flag in
 * plain English, then the five usage numbers as the same percentile rows every
 * other stat uses (tap for the Percentile Explorer), each with its last-4 trend.
 * Everything is decided server-side (modules/usage_trends.py); mobile renders the
 * same payload in UsageBlock.tsx. */
export function PlayerUsageBlock({
  profile,
  position,
  playerId,
}: {
  profile: UsageProfile | null | undefined;
  position?: string | null;
  playerId?: string;
}) {
  if (!hasUsageContent(profile)) return null;
  const rows = usageRows(profile, position);
  const why = usageWhy(profile);
  const showNote = !profile.gated && (profile.status === "ok" || profile.status === "building_sample" || profile.status === "low_usage");
  const note = showNote ? usageDataNote(profile) : null;
  return (
    <div data-testid="usage-block">
      <StatRowsCard title="Usage" caption={rows.some((row) => row.percentile != null) && poolCaption(position, profile.season) ? `Percentile ${poolCaption(position, profile.season)}` : null} rows={rows} playerId={playerId} collapseAfter={5}>
        {profile.status === "unavailable" ? (
          <p className="sr-note" role="status">
            Usage trends could not be calculated right now.
          </p>
        ) : null}
        {profile.flags.map((flag) => (
          <div key={flag.key} className={`sr-flag sr-flag--${flag.tone}`}>
            <span className={flag.tone === "neutral" ? "pqv-chip" : `pqv-chip pqv-chip--${flag.tone === "positive" ? "positive" : "warning"}`}>{flag.label}</span>
            <p>{flag.explanation}</p>
            <WhyThisFlag why={why.find((w) => w.flagKey === flag.key)} />
          </div>
        ))}
        {profile.flags.length === 0 && profile.status_note ? <p className="sr-note">{profile.status_note}</p> : null}
      </StatRowsCard>
      {note ? <p className="sr-note sr-note--out">{note}</p> : null}
      {profile.gated && profile.gating ? <UsageProTeaser gate={profile.gating} /> : null}
      {!profile.gated && profile.not_available?.length ? (
        <p className="sr-note sr-note--out">
          Not shown: {profile.not_available.map((item) => item.label).join(", ")}. No free data source we can use in a paid app
          publishes it.
        </p>
      ) : null}
      {profile.attribution ? (
        <p className="sr-credit" data-testid="usage-credit">
          <a href={profile.attribution.url} target="_blank" rel="noopener noreferrer">
            {profile.attribution.text}
          </a>
        </p>
      ) : null}
    </div>
  );
}
