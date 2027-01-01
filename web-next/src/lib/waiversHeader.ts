import type { CompactPart, CompactTone } from "@/lib/compactModule";

/**
 * Summary line of the one compact Waivers header module (the team need is its last part): "394 available · $81 FAAB · Need QB". Everything the old
 * header said (explainer, stat tiles, needs sentence, helper copy) sits in the module body, one tap away.
 * Twin of mobile/src/lib/waiversHeader.ts.
 */
export function waiversHeaderParts(input: { available: number | null | undefined; faabLabel: string; faab: string; need: string; /** rosterRoomChip(): "2 open spots" / "Roster full". */ room?: { label: string; tone: CompactTone } | null }): CompactPart[] {
  const parts: CompactPart[] = [];
  if (input.available != null) parts.push({ key: "available", text: `${input.available} available` });
  if (input.faab && input.faab !== "—") parts.push({ key: "faab", text: `${input.faab} ${input.faabLabel}`.trim() });
  // The team need is a part (second line, wraps with the rest), not a chip that crowds the title beside the Sleeper link.
  const need = waiversHeaderValue(input.need);
  if (need) parts.push({ key: "need", text: need.text, tone: need.tone, strong: true });
  if (input.room) parts.push({ key: "room", text: input.room.label, tone: input.room.tone });
  return parts;
}

/** The team need as text and tone (used as a summary part): the team need ("Need QB", amber) or "Covered" (green); null when unknown. */
export function waiversHeaderValue(need: string): { text: string; tone: CompactTone } | null {
  if (!need || need === "—") return null;
  const covered = /^covered$/i.test(need);
  return { text: covered ? "Covered" : `Need ${need}`, tone: covered ? "success" : "warning" };
}
