// Which haptic a shared pressable plays (docs/ui-patterns.md "Motion", haptics). Pure: no React, no expo-haptics, so node tests
// cover it. Screens do not call this; PressableScale and Button do, so every Button, tab, pill and toggle row gets the same
// feedback without a per-screen call. Never used for scroll (haptics fire only from a press the person just made).

import type { HapticIntent } from './hapticCore';

/** Accessibility roles that are a selection / toggle: a selection tick. */
const SELECTION_ROLES = new Set(['tab', 'radio', 'switch', 'togglebutton', 'menuitem', 'checkbox']);

/** The haptic a pressable plays: an explicit prop wins (`false` = none); else a selection role plays `select`; else nothing (rows and links stay quiet). */
export function pressHaptic(opts: { explicit?: HapticIntent | false; role?: string | null }): HapticIntent | null {
  if (opts.explicit === false) return null;
  if (opts.explicit) return opts.explicit;
  return opts.role && SELECTION_ROLES.has(opts.role) ? 'select' : null;
}

/** Button variants that are a primary action (a filled or accent-outline call to action) play a light impact; quiet variants do not. */
const PRIMARY_VARIANTS = new Set(['primary', 'premium', 'danger', 'accentOutline']);
export function buttonHaptic(variant: string, explicit?: HapticIntent | false): HapticIntent | false {
  if (explicit !== undefined) return explicit;
  return PRIMARY_VARIANTS.has(variant) ? 'tap' : false;
}
