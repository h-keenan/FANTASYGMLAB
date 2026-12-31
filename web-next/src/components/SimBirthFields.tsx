"use client";

import { useId, useMemo, useState } from "react";

import { Select } from "@/components/Input";
import { BIRTH_MONTH_LABEL, BIRTH_NOTE, BIRTH_TITLE, BIRTH_YEAR_LABEL, birthMonthOptions, birthYearOptions, type BirthPick } from "@/lib/simBirth";

/**
 * The "When were you born?" step: month and year, nothing else. One shared piece for league chat and real NFL leagues (app twin:
 * mobile/src/components/SimBirthFields.tsx). It asks neutrally, keeps the pick only in the parent's state, and never logs it.
 */
export function SimBirthFields({ value, onChange, invalid = false }: { value: BirthPick; onChange: (next: BirthPick) => void; invalid?: boolean }) {
  const id = useId();
  const [now] = useState(() => Date.now());
  const years = useMemo(() => birthYearOptions(now), [now]);
  const months = useMemo(() => birthMonthOptions(), []);
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" data-testid="birth-fields">
      <legend className="p-0 text-sm font-bold">{BIRTH_TITLE}</legend>
      <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{BIRTH_NOTE}</p>
      <div className="flex gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-bold" htmlFor={`${id}-m`} style={{ color: "var(--color-text-muted)" }}>
          {BIRTH_MONTH_LABEL}
          <Select id={`${id}-m`} className="w-full" invalid={invalid} value={value.month ?? ""} onChange={(e) => onChange({ ...value, month: e.target.value ? Number(e.target.value) : null })} data-testid="birth-month">
            <option value="">{BIRTH_MONTH_LABEL}</option>
            {months.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-bold" htmlFor={`${id}-y`} style={{ color: "var(--color-text-muted)" }}>
          {BIRTH_YEAR_LABEL}
          <Select id={`${id}-y`} className="w-full" invalid={invalid} value={value.year ?? ""} onChange={(e) => onChange({ ...value, year: e.target.value ? Number(e.target.value) : null })} data-testid="birth-year">
            <option value="">{BIRTH_YEAR_LABEL}</option>
            {years.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </label>
      </div>
    </fieldset>
  );
}
