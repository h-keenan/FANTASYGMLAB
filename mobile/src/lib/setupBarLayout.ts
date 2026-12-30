/**
 * The setup bar holds Back, "Next: <step>" and the start button in one row. On a very narrow phone or with large text that row
 * cannot fit them without clipping, so the start button takes its own row. Normal widths and text sizes keep the single row.
 */
export const SETUP_BAR_STACK_WIDTH = 360;
export const SETUP_BAR_STACK_FONT_SCALE = 1.15;

export function setupBarStacks(windowWidth: number, fontScale: number): boolean {
  return windowWidth < SETUP_BAR_STACK_WIDTH || fontScale >= SETUP_BAR_STACK_FONT_SCALE;
}
