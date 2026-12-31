import React, { useState } from 'react';

import Button from './Button';
import ErrorState from './ErrorState';
import SimWeekRecapStory from './SimRecapStory';
import type { SimCtx } from './SimGameParts';
import { api } from '../lib/api';
import { simPlayoffRoundLabel, type SimWeekRecap } from '../lib/simGame';

/** The label of the entry: the week (or playoff round) that was just played. */
export function leagueRecapLabel(week: number, settings: Pick<SimCtx['game']['settings'], 'regular_weeks' | 'playoff_weeks'>): string {
  return week > settings.regular_weeks ? `${simPlayoffRoundLabel(week, settings)} recap` : `Week ${week} recap`;
}

/**
 * The solo recap story for a shared league's last played week. A solo game is handed its recap when it advances; a league plays on its own
 * clock, so the same story is read on demand (`caps.can_recap`) from the member's own seat. Web twin: web-next/src/components/SimLeagueRecap.tsx.
 */
export function SimLeagueRecapEntry({ ctx, onFixLineup }: { ctx: SimCtx; onFixLineup: () => void }) {
  const [recap, setRecap] = useState<SimWeekRecap | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const week = ctx.game.week - 1;
  if (!ctx.caps.can_recap || week < 1) return null;

  const open = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const body = await api.getSimGameRecap(ctx.gameId, week);
      if (body.recap) setRecap(body.recap);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const closeRecap = () => setRecap(null);

  return (
    <>
      <Button label={leagueRecapLabel(week, ctx.game.settings)} variant="secondary" loading={busy} onPress={open} style={{ alignSelf: 'stretch' }} />
      {failed ? <ErrorState compact message="Could not load the recap. Try again." onRetry={open} /> : null}
      {recap ? <SimWeekRecapStory recap={recap} index={0} total={1} ctx={ctx} onNext={closeRecap} onClose={closeRecap} onFixLineup={() => { closeRecap(); onFixLineup(); }} /> : null}
    </>
  );
}
