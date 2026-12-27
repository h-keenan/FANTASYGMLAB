"use client";

/**
 * A labelled single-choice list: each option is a full-width row with a
 * title, a one-line description and an On/Off state tag. The visual twin of
 * the Account page's "Dynasty experience" picker, for instant (synchronous)
 * settings like density and theme.
 */
export function OptionRadioGroup<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  options: Array<{ value: T; label: string; description: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="text-sm font-semibold">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="plain-list">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                if (!selected) onChange(option.value);
              }}
              className="flex w-full items-center gap-3 py-3 text-left"
              style={{ minHeight: "var(--touch-target-min)", background: "transparent" }}
            >
              <span
                aria-hidden="true"
                className="flex shrink-0 items-center justify-center"
                style={{ width: 22, height: 22, borderRadius: 9999, border: `2px solid ${selected ? "var(--color-accent)" : "var(--color-text-muted)"}` }}
              >
                {selected ? <span style={{ width: 10, height: 10, borderRadius: 9999, background: "var(--color-accent)" }} /> : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-semibold">{option.label}</span>
                <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  {option.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
