import { Crest } from "@/components/Crest";

/** A Fantasy Sim team's crest: the team shield, coloured from the team name (lib/simCrest.ts). `label=false` hides it from screen readers when the name is printed beside it. */
export function SimCrest({ name, seat, size = 28, label = false }: { name: string; seat?: string | number | null; size?: number; label?: boolean }) {
  return <Crest kind="team" name={name} seat={seat} size={size} label={label} />;
}
