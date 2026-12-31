"use client";

import { useEffect, useState } from "react";

import { PillRow } from "@/components/PillRow";
import { SetupField } from "@/components/SimSetupParts";
import { api } from "@/lib/api";
import {
  DRAFT_CHOICE_AUTO,
  DRAFT_CHOICE_AUTO_NOTE,
  DRAFT_CHOICE_LABEL,
  DRAFT_CHOICE_LIVE,
  DRAFT_CHOICE_LIVE_NOTE,
  DRAFT_SECONDS_LABEL,
  DRAFT_START_LABEL,
  draftDayChoices,
  draftOptionsUsable,
  draftPartsOf,
  draftStartIso,
  draftStartLocalText,
  type DraftChoice,
  type DraftOptions,
  type TimeParts,
} from "@/lib/simLeagueDraft";

/** The draft options, read once. Null while loading and for ANY failure (a 404 from an older server too): the choice is simply not drawn. */
export function useDraftOptions(): DraftOptions | null {
  const [options, setOptions] = useState<DraftOptions | null>(null);
  useEffect(() => {
    let off = false;
    Promise.resolve().then(() => api.getLeagueDraftOptions()).then((res) => !off && setOptions(draftOptionsUsable(res) ? res : null)).catch(() => !off && setOptions(null));
    return () => { off = true; };
  }, []);
  return options;
}

const muted = { color: "var(--color-text-secondary)" } as const;
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = [0, 15, 30, 45] as const;

/**
 * The commissioner's draft choice: an automatic draft (the default) or a live draft with a start time and seconds a pick. The same control in
 * the create form and in the lobby's settings editor. The day and time are the person's own clock; the server turns them into Eastern text.
 * Mobile twin: mobile/src/components/SimDraftChoice.tsx. Words and rules: lib/simLeagueDraft.ts.
 */
export function DraftChoiceField({ options, choice, onChange, error }: { options: DraftOptions; choice: DraftChoice; onChange: (next: DraftChoice) => void; error?: string }) {
  const [days] = useState(() => draftDayChoices(Date.now()));
  const [parts, setParts] = useState<TimeParts>(() => draftPartsOf(choice.startAt) ?? { day: "", hour: 8, minute: 0, pm: true });
  const live = choice.type === "live";
  const setPart = (next: Partial<TimeParts>) => {
    const merged = { ...parts, ...next };
    setParts(merged);
    onChange({ ...choice, startAt: draftStartIso(merged) });
  };
  const hasLive = options.types.some((t) => t.id === "live");
  return (
    <SetupField label={DRAFT_CHOICE_LABEL}>
      <div className="flex flex-col gap-3" data-testid="draft-choice">
        <PillRow
          ariaLabel={DRAFT_CHOICE_LABEL}
          variant="fill"
          options={[{ label: DRAFT_CHOICE_AUTO, value: "auto" }, ...(hasLive ? [{ label: DRAFT_CHOICE_LIVE, value: "live" }] : [])]}
          active={choice.type}
          onSelect={(value) => onChange({ ...choice, type: value === "live" ? "live" : "auto" })}
        />
        <p className="text-sm" style={muted}>{live ? DRAFT_CHOICE_LIVE_NOTE : DRAFT_CHOICE_AUTO_NOTE}</p>
        {live ? (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">{DRAFT_START_LABEL}</span>
              <PillRow ariaLabel="Draft day" variant="scroll" options={days.map((d) => ({ label: d.label, value: d.key }))} active={parts.day} onSelect={(value) => setPart({ day: value })} />
              <PillRow ariaLabel="Draft hour" variant="scroll" options={HOURS.map((h) => ({ label: String(h), value: String(h) }))} active={String(parts.hour)} onSelect={(value) => setPart({ hour: Number(value) })} />
              <PillRow ariaLabel="Draft minute" variant="fill" options={MINUTES.map((m) => ({ label: `:${String(m).padStart(2, "0")}`, value: String(m) }))} active={String(parts.minute)} onSelect={(value) => setPart({ minute: Number(value) as TimeParts["minute"] })} />
              <PillRow ariaLabel="Morning or evening" variant="fill" options={[{ label: "AM", value: "am" }, { label: "PM", value: "pm" }]} active={parts.pm ? "pm" : "am"} onSelect={(value) => setPart({ pm: value === "pm" })} />
              {choice.startAt ? <p className="text-sm font-semibold" data-testid="draft-choice-time">{draftStartLocalText(choice.startAt)} (your time)</p> : null}
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">{DRAFT_SECONDS_LABEL}</span>
              <PillRow ariaLabel={DRAFT_SECONDS_LABEL} variant="fill" options={options.seconds.map((s) => ({ label: String(s.id), value: String(s.id) }))} active={String(choice.seconds)} onSelect={(value) => onChange({ ...choice, seconds: Number(value) })} />
            </div>
          </>
        ) : null}
        {error ? <p role="alert" className="text-sm" style={{ color: "var(--color-warning)" }}>{error}</p> : null}
      </div>
    </SetupField>
  );
}
