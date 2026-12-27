
/**
 * Retired: the 3px coloured left rail of a shared player row. Renders nothing (Apple dark). Web twin: the `pos-accent` class (globals.css).
 */
export default function PositionAccentBar({ position }: { position: string | null | undefined }) {
  // Apple dark: no coloured left rail. The position badge already says the position; this stays so callers need no change.
  void position;
  return null;
}
