/**
 * Pure style logic for HighlightFrame. The wrapper's style is identical
 * whether or not the frame is active; the accent outline is an absolutely
 * positioned overlay drawn inside the wrapper's own bounds, so toggling it
 * never changes the card's size, scroll position, or neighbors.
 */
export type HighlightWrapperStyle = { position: 'relative' };
export type HighlightOverlayStyle = {
  position: 'absolute';
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  borderWidth: number;
  borderRadius: number;
  borderColor: string;
};

export const HIGHLIGHT_BORDER_WIDTH = 2;

export function highlightWrapperStyle(_active: boolean): HighlightWrapperStyle {
  return { position: 'relative' };
}

export function highlightOverlayStyle(active: boolean, accent: string, radius: number): HighlightOverlayStyle | null {
  if (!active) return null;
  return {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: HIGHLIGHT_BORDER_WIDTH,
    borderRadius: radius,
    borderColor: accent,
  };
}
