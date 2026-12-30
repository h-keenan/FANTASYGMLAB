import { leagueCapMessage } from './leagueCap.ts';

export type ConnectOutcome = 'saved' | 'at_cap' | 'failed';
export interface ConnectResult {
  name: string;
  outcome: ConnectOutcome;
}

/**
 * What connecting several leagues at once says afterwards: which were added and which were not, and why. Null when every
 * one was added (the opened league is the confirmation). The plan-limit wording is the one used everywhere else.
 */
export function connectSummary(results: readonly ConnectResult[]): string | null {
  const saved = results.filter((r) => r.outcome === 'saved');
  const capped = results.filter((r) => r.outcome === 'at_cap');
  const failed = results.filter((r) => r.outcome === 'failed');
  if (capped.length === 0 && failed.length === 0) return null;
  const parts = [`Connected ${saved.length} of ${results.length}.`];
  if (capped.length > 0) parts.push(`Not added (plan limit): ${capped.map((r) => r.name).join(', ')}. ${leagueCapMessage()}`);
  if (failed.length > 0) parts.push(`Could not save: ${failed.map((r) => r.name).join(', ')}. Try again from Add a league.`);
  return parts.join(' ');
}
