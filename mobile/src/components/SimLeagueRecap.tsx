import React, { useState } from 'react';

import GlassCard from './GlassCard';
import ListRow from './ListRow';
import ErrorState from './ErrorState';
import SimWeekRecapStory from './SimRecapStory';
import type { SimCtx } from './SimGameParts';
import { api } from '../lib/api';
import { simPlayoffRoundLabel, type SimWeekRecap } from '../lib/simGame';

/** The label of the entry: the week (or playoff round) that was just played. */
export function leagueRecapLabel(week: number, settings: Pick<SimCtx['game']['settings'], 'regular_weeks' | 'playoff_weeks'>): string {
  return week > settings.regular_weeks ? `${simPlayoffRoundLabel(week, settings)} recap` : `Week ${week} recap`;
}

/** Does this league have a last week to look back on (the entry draws, and Home's small row counts it)? */
export function leagueRecapShown(ctx: Pick<SimCtx, 'caps' | 'game'>): boolean {
  return Boolean(ctx.caps.can_recap) && ctx.game.week - 1 >= 1;
}

/**
 * The solo recap story for a shared league's last played week. A solo game is handed its recap when it advances; a league plays on its own
 * clock, so the same story is read on demand (`caps.can_recap`) from the member's own seat. The entry is one of the two small cards of Home's
 * Trades and recap row. Web twin: web-next/src/components/SimLeagueRecap.tsx.
 */
export function SimLeagueRecapEntry({ ctx, onFixLineup }: { ctx: SimCtx; onFixLineup: () => void }) {
  const [recap, setRecap] = useState<SimWeekRecap | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const week = ctx.game.week - 1;
  if (!leagueRecapShown(ctx)) return null;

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
      <GlassCard padding="none">
        <ListRow title={leagueRecapLabel(week, ctx.game.settings)} subtitle={busy ? 'Loading' : 'See how it went'} onPress={busy ? undefined : open} chevron divider={false} testID="league-recap-entry" />
      </GlassCard>
      {failed ? <ErrorState compact message="Could not load the recap. Try again." onRetry={open} /> : null}
      {recap ? <SimWeekRecapStory recap={recap} index={0} total={1} ctx={ctx} onNext={closeRecap} onClose={closeRecap} onFixLineup={() => { closeRecap(); onFixLineup(); }} /> : null}
    </>
  );
}
