import React from 'react';

import HeaderActions from './HeaderActions';

/** Header actions on pages that have no league of their own (Leagues, Moves, Play, a game): search, and the menu when no bottom bar shows. */
export default function MenuHeaderButton() {
  return <HeaderActions />;
}
