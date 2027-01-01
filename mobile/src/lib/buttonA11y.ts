/**
 * What a screen reader hears from the shared Button. Pure so `node --test` covers it (components/Button.tsx binds it).
 * While `loading` the label is swapped for a spinner on screen, but the button keeps its name, and reports busy and disabled.
 */
export type ButtonA11yInput = {
  label: string;
  accessibilityLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  expanded?: boolean;
};

export type ButtonA11y = {
  accessibilityLabel: string;
  accessibilityState: { disabled: boolean; busy: boolean; expanded?: boolean };
};

export function buttonA11y({ label, accessibilityLabel, loading = false, disabled = false, expanded }: ButtonA11yInput): ButtonA11y {
  return {
    accessibilityLabel: accessibilityLabel ?? label,
    accessibilityState: {
      disabled: disabled || loading,
      busy: loading,
      ...(expanded === undefined ? null : { expanded }),
    },
  };
}
