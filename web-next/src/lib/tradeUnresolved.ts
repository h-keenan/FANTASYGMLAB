/**
 * Which players or picks the Trade Analyzer could not find (the server's `assets.unresolved_ids`), named from what the page already holds.
 * Twin of mobile/src/lib/tradeUnresolved.ts (identical). An id the page no longer holds is not listed: removing the row makes it go.
 */
export type HeldAsset = { id: string; name: string; side: "send" | "receive"; kind: "player" | "pick" };

export type UnresolvedAsset = HeldAsset;

export function unresolvedHeld(unresolvedIds: readonly string[] | null | undefined, held: readonly HeldAsset[]): UnresolvedAsset[] {
  const wanted = new Set((unresolvedIds ?? []).map(String));
  if (wanted.size === 0) return [];
  return held.filter((asset) => wanted.has(asset.id));
}

/** The name shown for a row, with a plain fallback so a row is never blank. */
export function unresolvedName(asset: UnresolvedAsset): string {
  const name = asset.name.trim();
  if (name) return name;
  return asset.kind === "pick" ? "A draft pick" : "A player";
}

export function unresolvedSideLabel(side: "send" | "receive"): string {
  return side === "send" ? "You give" : "You get";
}
