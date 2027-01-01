/**
 * Keeps a short fact such as "650.5 PA", "7-1" or "Rank 2" on one line. A line is cut at " · " only; a piece of up to
 * `maxLen` characters has its spaces made non-breaking and its hyphens joined to the next character, so a row that is
 * too narrow wraps between facts and never inside one. Longer pieces (names) still wrap as before. Mobile twin: same file.
 */
export function glueFacts(text: string, maxLen = 16): string {
  return text
    .split(" · ")
    .map((piece) => (piece.length <= maxLen ? piece.replace(/ /g, " ").replace(/-/g, "-⁠") : piece))
    .join(" · ");
}
