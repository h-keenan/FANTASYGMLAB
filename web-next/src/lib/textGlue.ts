/**
 * Keeps a short fact such as "650.5 PA" or "Rank 2" on one line. A line is cut at " · " only; a piece of up to
 * `maxLen` characters has its spaces made non-breaking (and, with `joinHyphens`, its hyphens joined to the next
 * character, so a record such as 7-1 never splits), so a row that is too narrow wraps between facts and never inside
 * one. Longer pieces (names) still wrap as before. Mobile twin: same file.
 */
function glue(piece: string, joinHyphens: boolean): string {
  const spaced = piece.replace(/ /g, "\u00a0");
  return joinHyphens ? spaced.replace(/-/g, "-\u2060") : spaced;
}

export function glueFacts(text: string, joinHyphens = false, maxLen = 16): string {
  return text
    .split(" · ")
    .map((piece) => (piece.length <= maxLen ? glue(piece, joinHyphens) : piece))
    .join(" · ");
}
