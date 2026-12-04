import type { CompactPart, CompactTone } from "@/lib/compactModule";

/**
 * Summary line of the one compact Waivers header module (the team need is its value chip): "394 available · $81 FAAB". Everything the old
 * header said (explainer, stat tiles, needs sentence, helper copy) sits in the module body, one tap away.
 * Twin of mobile/src/lib/waiversHeader.ts.
 */
export function waiversHeaderParts(input: { available: number | null | undefined; faabLabel: string; faab: string; need: string; /** rosterRoomChip(): "2 open spots" / "Roster full". */ room?: { label: string; tone: CompactTone } | null }): CompactPart[] {
  const parts: CompactPart[] = [];
  if (input.available != null) parts.push({ key: "available", text: `${input.available} available` });
  if (input.faab && input.faab !== "—") parts.push({ key: "faab", text: `${input.faab} ${input.faabLabel}`.trim() });
  if (input.room) parts.push({ key: "room", text: input.room.label, tone: input.room.tone });
  return parts;
}

/** The header row's one value chip: the team need ("Need QB", amber) or "Covered" (green); null when unknown. */
export function waiversHeaderValue(need: string): { text: string; tone: CompactTone } | null {
  if (!need || need === "—") return null;
  const covered = /^covered$/i.test(need);
  return { text: covered ? "Covered" : `Need ${need}`, tone: covered ? "success" : "warning" };
}
