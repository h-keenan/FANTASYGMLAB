/** How many columns the Desk's panel grid uses: two on a normal phone, one at 320pt wide or with large text (then it scrolls). */
export function deskGridColumns(width: number, fontScale: number): 1 | 2 {
  return width < 340 || fontScale > 1.3 ? 1 : 2;
}
