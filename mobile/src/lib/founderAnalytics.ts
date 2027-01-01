import type { FounderAnalyticsReport } from './api';
import { countText } from './founderAnalyticsBlocks.ts';

/**
 * Founder Analytics helpers. `isFounderSession` mirrors web-next's
 * navDestinations.isFounderSession: the server-issued Supabase Auth
 * `app_metadata.founder_ops` claim. This is a UX gate only (hides the orb row
 * and bounces the screen); GET /v1/founder/analytics enforces the same claim
 * server-side and returns 403 for everyone else, so no data ever reaches a
 * non-founder. Pure (no react-native import) so it is unit-testable.
 */
export function isFounderSession(
  session: { user?: { app_metadata?: Record<string, unknown> | null } | null } | null | undefined,
): boolean {
  return session?.user?.app_metadata?.founder_ops === true;
}

export interface FounderRow {
  key: string;
  label: string;
  value: string;
}

const n = (v: number) => v.toLocaleString('en-US');
const words = (s: string) => s.replace(/_/g, ' ');

export function storageBadge(storage: FounderAnalyticsReport['storage']): { durable: boolean; title: string; detail: string } {
  const durable = storage.kind === 'supabase';
  return {
    durable,
    title: durable ? 'Durable: Supabase' : 'Host-local only',
    detail: `${storage.multi_instance} Retention ${storage.retention_days} days. Writes ${storage.writes_enabled ? 'enabled' : 'disabled'}.`,
  };
}

export function summaryTiles(r: FounderAnalyticsReport): FounderRow[] {
  return [
    { key: 'events', label: 'Events', value: n(r.event_count ?? 0) },
    { key: 'sessions', label: 'Sessions', value: n(r.sessions ?? 0) },
    { key: 'anon', label: 'Anonymous users', value: n(r.anonymous_users ?? 0) },
    { key: 'accounts', label: 'Accounts', value: n(r.hashed_accounts ?? 0) },
  ];
}

export function moduleRows(r: FounderAnalyticsReport): FounderRow[] {
  return r.product_modules.map((m) => ({
    key: m.module,
    label: words(m.module),
    value: `${n(m.views)} views · ${n(m.users)} users · ${n(m.sessions)} sessions`,
  }));
}

export function namedCountRows(items: { event: string; label: string; count: number | null; status?: string; available?: boolean }[]): FounderRow[] {
  return items.map((i) => ({ key: i.event, label: i.label, value: countText(i) }));
}

export function featureUseRows(r: FounderAnalyticsReport): FounderRow[] {
  return (r.feature_use ?? []).map((f) => ({
    key: `${f.feature}:${f.action}`,
    label: `${words(f.feature)} · ${words(f.action)}`,
    value: `${n(f.total)} · web ${f.web} / ios ${f.ios} / android ${f.android} · free ${f.free} / pro ${f.pro}`,
  }));
}

export function funnelSummary(r: FounderAnalyticsReport): string | null {
  const f = r.onboarding_funnel;
  if (!f || f.steps.length === 0) return null;
  const parts = [`${n(f.started_users)} users started`];
  if (f.completion_rate_pct !== null) parts.push(`completion ${f.completion_rate_pct}%`);
  if (f.skip_rate_pct !== null) parts.push(`skip rate ${f.skip_rate_pct}%`);
  return parts.join(' · ');
}

export function funnelRows(r: FounderAnalyticsReport): FounderRow[] {
  return (r.onboarding_funnel?.steps ?? []).map((s) => ({
    key: s.step,
    label: words(s.step),
    value:
      `${n(s.users)} users` +
      (s.drop_off_pct !== null ? ` · drop-off ${s.drop_off_pct}%` : '') +
      (s.skipped_users > 0 ? ` · skipped ${s.skipped_users}` : ''),
  }));
}

export function beginnerPathSummary(r: FounderAnalyticsReport): string | null {
  const b = r.beginner_path;
  if (!b) return null;
  if (!b.has_data) return `No data yet. ${b.note ?? ''}`.trim();
  return `${n(b.window_users)} users in this window. Each step counts people who also reached every step above it; reached counts everyone who did that step.`;
}

export function beginnerPathRows(r: FounderAnalyticsReport): FounderRow[] {
  const b = r.beginner_path;
  if (!b || !b.has_data) return [];
  return b.steps.map((s) => ({
    key: s.step,
    label: s.label,
    value:
      `${n(s.users)} users` +
      (s.from_previous_pct !== null ? ` · ${s.from_previous_pct}% of previous` : '') +
      ` · reached ${n(s.ever_reached)}`,
  }));
}

export function practiceFunnelSummary(r: FounderAnalyticsReport): string | null {
  const f = r.practice_season_funnel;
  if (!f) return null;
  if (!f.has_data) return `No data yet. ${f.note ?? ''}`.trim();
  return `${n(f.window_users)} people started a practice season in this window. Connecting a real league only counts after the start.`;
}

export function practiceFunnelRows(r: FounderAnalyticsReport): FounderRow[] {
  const f = r.practice_season_funnel;
  if (!f || !f.has_data) return [];
  const fmt = (s: { users: number; from_previous_pct: number | null }) =>
    `${n(s.users)} users` + (s.from_previous_pct !== null ? ` · ${s.from_previous_pct}% of previous` : '');
  const out: FounderRow[] = f.steps.map((s) => ({ key: s.step, label: s.label, value: fmt(s) }));
  for (const [key, part] of Object.entries(f.split)) {
    out.push(
      ...part.steps.map((s) => ({ key: `${key}_${s.step}`, label: `${part.label}: ${s.label}`, value: fmt(s) })),
    );
  }
  return out;
}

export function errorRows(r: FounderAnalyticsReport): FounderRow[] {
  return Object.entries(r.errors).map(([k, c]) => ({ key: k, label: k, value: n(c) }));
}

export function performanceRows(r: FounderAnalyticsReport): FounderRow[] {
  return Object.entries(r.performance).map(([k, s]) => ({
    key: k,
    label: words(k),
    value: `p50 ${s.p50 ?? '—'} · p90 ${s.p90 ?? '—'} · p95 ${s.p95 ?? '—'} (n=${s.n})`,
  }));
}

export function platformLine(r: FounderAnalyticsReport): string | null {
  if (!r.platforms) return null;
  const parts = Object.entries(r.platforms).map(([p, c]) => `${p} ${n(c)}`);
  return parts.length ? `Events by platform: ${parts.join(' · ')}` : null;
}

/** Authoritative Supabase Auth account counts (not event-based). Empty when the census is unavailable. */
export function accountCensusRows(r: FounderAnalyticsReport): FounderRow[] {
  const c = r.account_census;
  if (!c || !c.available || !c.windows) return [];
  const rows: FounderRow[] = [
    { key: 'total', label: 'Permanent accounts', value: n(c.total_permanent ?? 0) },
    { key: 'anon', label: 'Guest accounts', value: n(c.total_anonymous ?? 0) },
    { key: 'conv', label: 'Guest to permanent', value: n(c.total_guest_conversions ?? 0) },
  ];
  for (const key of ['1h', '24h', '7d', '30d']) {
    const w = c.windows[key];
    if (!w) continue;
    rows.push({
      key: `w${key}`,
      label: `New permanent, ${key}`,
      value: `${n(w.new_permanent)} (prev ${n(w.new_permanent_previous)}) · guests ${n(w.new_anonymous)}`,
    });
  }
  return rows;
}
