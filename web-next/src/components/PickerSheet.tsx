"use client";

import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { useRadioGroup } from "@/lib/useRadioGroup";

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  /** What picking it does, in one plain line. */
  hint?: string;
}

/**
 * THE drop-down sheet: the shared Sheet holding one Surface of options, the picked one checked. Twin of the app's PickerSheet
 * (same props). Picking an option answers and closes the sheet.
 */
export function PickerSheet<T extends string>({
  open,
  onClose,
  title,
  description,
  options,
  value,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  options: ReadonlyArray<PickerOption<T>>;
  /** Null: nothing picked yet. */
  value: T | null;
  onPick: (next: T) => void;
}) {
  const radios = useRadioGroup(options.findIndex((o) => o.value === value), { selectOnMove: false });
  return (
    <Sheet open={open} onClose={onClose} title={title} description={description} size="sm">
      <Surface padding="none">
        <div {...radios.group} aria-label={title}>
          {options.map((option, i) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                {...radios.item(i)}
                onClick={() => {
                  onPick(option.value);
                  onClose();
                }}
                className="flex w-full items-center gap-3 px-4 py-2 text-left"
                style={{
                  minHeight: "var(--button-height)", // a choice is at least 52px tall
                  borderTop: i > 0 ? "var(--border-width-default) solid var(--color-border)" : undefined,
                  color: "var(--color-text-primary)",
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-body-lg" style={{ fontWeight: active ? 700 : 600, color: active ? "var(--color-accent)" : undefined }}>
                    {option.label}
                  </span>
                  {option.hint ? (
                    <span className="block text-caption" style={{ color: "var(--color-text-muted)" }}>
                      {option.hint}
                    </span>
                  ) : null}
                </span>
                {active ? <Icon name="check" size="md" /> : null}
              </button>
            );
          })}
        </div>
      </Surface>
    </Sheet>
  );
}
