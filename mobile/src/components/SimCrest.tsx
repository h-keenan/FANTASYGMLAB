import React from 'react';

import Crest from './Crest';

/** A Fantasy Sim team's crest: the team shield, coloured from the team name (lib/simCrest.ts). Mirrors web-next's SimCrest. */
export default function SimCrest({ name, size = 28, label = false }: { name: string; size?: number; label?: boolean }) {
  return <Crest kind="team" name={name} size={size} label={label} />;
}
