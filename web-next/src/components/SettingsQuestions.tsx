"use client";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { pickedKey, segmentOptions, withPick, type SettingPicks, type SettingRow } from "@/lib/leagueSettingsCheck";

/**
 * The league settings questions: one plain question and one segmented choice each. Nothing is chosen until the person
 * (or the server's own read) says so. Used by the import step and the one-time Today card; twin of the app's SettingsQuestions.
 */
export function SettingsQuestions({
  rows,
  picks,
  onChange,
  disabled = false,
  compact = false,
}: {
  rows: SettingRow[];
  picks: SettingPicks;
  onChange: (next: SettingPicks) => void;
  disabled?: boolean;
  /** Question and choices only, without the explanations (the Today card, where the page is what people came for). */
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4" data-testid="settings-questions">
      {rows.map((row) => (
        <div key={row.key} className="flex flex-col gap-1">
          <p className="m-0 text-body-sm" style={{ fontWeight: 700, color: "var(--color-text-primary)" }}>
            {row.question?.trim() || row.label}
          </p>
          {row.help && !compact ? (
            <p className="m-0 text-caption" style={{ color: "var(--color-text-muted)" }}>
              {row.help}
            </p>
          ) : null}
          <SegmentedControl
            radio
            ariaLabel={row.question?.trim() || row.label}
            testId={`settings-question-${row.key}`}
            options={segmentOptions(row)}
            active={pickedKey(row, picks)}
            onChange={(key) => {
              if (!disabled) onChange(withPick(picks, row, key));
            }}
          />
        </div>
      ))}
    </div>
  );
}
