import { Crest } from "@/components/Crest";

/** A Fantasy Sim team's crest: the team shield, coloured from the team name (lib/simCrest.ts). `label=false` hides it from screen readers when the name is printed beside it. */
export function SimCrest({ name, size = 28, label = false }: { name: string; size?: number; label?: boolean }) {
  return <Crest kind="team" name={name} size={size} label={label} />;
}
