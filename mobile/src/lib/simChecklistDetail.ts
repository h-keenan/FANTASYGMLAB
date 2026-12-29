/**
 * A checklist item's detail line with the count agreeing with its verb: the server sends "1 starter slot need attention (...)",
 * so a single slot reads "needs". `short` drops the trailing parenthetical (the collapsed summary is one line; the full reason is in the body).
 */
export function simChecklistDetail(detail: string | null | undefined, short = false): string {
  const fixed = (detail ?? '').replace(/\b(1 [a-z ]*?\bslot) need attention/i, (_m, head: string) => `${head} needs attention`);
  return short ? fixed.replace(/\s*\([^)]*\)\.?$/, '.').replace(/\.\.$/, '.') : fixed;
}
