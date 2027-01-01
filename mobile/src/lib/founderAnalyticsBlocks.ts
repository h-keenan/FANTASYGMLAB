/* eslint-disable @typescript-eslint/no-explicit-any */
// Pure presenter for the corrected Founder Analytics blocks (audience, funnel, sign-ups, imports by provider, data
// freshness, per-platform split). Identical in web-next/src/lib and mobile/src/lib. It only formats what
// GET /v1/founder/analytics returns; nothing is recomputed. A number the server could not read is "Not available", never 0,
// and an event no build sends is "Not tracked".

export interface FounderBlockRow {
  key: string;
  label: string;
  value: string;
}

export interface FounderBlock {
  key: string;
  title: string;
  note?: string;
  rows: FounderBlockRow[];
}

type Loose = Record<string, any> | null | undefined;

export const NOT_AVAILABLE = "Not available";
export const NOT_TRACKED = "Not tracked";

export function num(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString("en-US") : NOT_AVAILABLE;
}

function pct(value: unknown): string {
  return typeof value === "number" ? ` (${value}%)` : "";
}

const words = (s: string) => s.replace(/_/g, " ");

/** Value text for one named count row: a real count, "Not tracked", or "Not available". */
export function countText(item: { count?: number | null; status?: string; available?: boolean }): string {
  if (item.status === "not_tracked") return NOT_TRACKED;
  if (item.available === false || typeof item.count !== "number") return NOT_AVAILABLE;
  return item.count.toLocaleString("en-US");
}

export function isReportAvailable(report: Loose): boolean {
  return !report || report.available !== false;
}

export function unavailableNote(report: Loose): string {
  return String(report?.partial_notes?.[0] ?? `${NOT_AVAILABLE}: the event log could not be read. Try again.`);
}

function ageText(seconds: unknown): string {
  if (typeof seconds !== "number") return "No event in this window";
  if (seconds < 90) return `${seconds}s ago`;
  if (seconds < 5400) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 172800) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

export function founderBlocks(report: Loose): FounderBlock[] {
  if (!report || report.available === false) return [];
  const blocks: FounderBlock[] = [];
  const conv: Loose = report.onboarding_conversion;
  const convOk = !!conv && conv.available !== false;
  const aud: Loose = report.audience;
  const w: Loose = aud?.windows;

  if (aud && aud.available !== false && w) {
    blocks.push({
      key: "audience",
      title: "Audience",
      note: "Distinct people (guest and account stitched), UTC days, bots and test rows removed.",
      rows: [
        { key: "visitors", label: "Visitors (today / 7 days / 30 days)", value: `${num(w.dau?.unique_visitors)} / ${num(w.wau?.unique_visitors)} / ${num(w.mau?.unique_visitors)}` },
        { key: "registered", label: "Signed in (30 days)", value: num(w.mau?.registered_users) },
        { key: "guests", label: "Guests (30 days)", value: num(w.mau?.guest_users) },
        { key: "engaged", label: "Engaged (30 days)", value: num(w.mau?.engaged_users) },
        { key: "sessions", label: "Sessions (30 days)", value: num(w.mau?.sessions) },
      ],
    });
  }

  if (convOk) {
    const steps: Record<string, any>[] = Array.isArray(conv!.steps) ? conv!.steps : [];
    const chain = steps.filter((s) => s.in_chain !== false);
    const side = steps.filter((s) => s.in_chain === false);
    const rows: FounderBlockRow[] = chain.map((s) => ({
      key: String(s.step),
      label: String(s.label),
      value: `${num(s.persons)}${s.pct_of_previous != null ? ` · ${s.pct_of_previous}% of previous` : ""}`,
    }));
    for (const s of side) rows.push({ key: `${s.step}_own`, label: `${s.label} (measured on its own)`, value: num(s.persons) });
    const lv: Loose = conv!.league_views;
    if (lv) {
      const bp = lv.by_platform ?? {};
      rows.push({
        key: "league_views",
        label: "Viewed a league, any order (web / iOS / Android)",
        value: `${num(lv.persons)} (${num(bp.web)} / ${num(bp.ios)} / ${num(bp.android)})`,
      });
    }
    blocks.push({
      key: "funnel",
      title: "Funnel",
      note: "Visit, import started, import completed, viewed a league. People who viewed a league without importing in this window are in the any-order row.",
      rows,
    });

    const au: Loose = conv!.auth_signups;
    const so: Loose = conv!.signups_any_order;
    const signRows: FounderBlockRow[] = [
      {
        key: "accounts",
        label: "New accounts (Supabase Auth)",
        value: au?.available ? num(au.new_permanent_accounts) : NOT_AVAILABLE,
      },
    ];
    if (so) {
      signRows.push(
        { key: "events", label: "Signed up (events, any order)", value: num(so.persons_total) },
        { key: "before", label: "Before importing", value: num(so.signed_up_before_import) },
        { key: "after", label: "After importing", value: num(so.signed_up_after_import) },
        { key: "never", label: "Never imported", value: num(so.signed_up_never_imported) },
      );
    }
    blocks.push({ key: "signups", title: "Sign-ups", note: au && !au.available ? String(au.reason ?? "") : undefined, rows: signRows });

    const byProvider: Record<string, any> = conv!.imports?.by_provider ?? {};
    const provRows = Object.entries(byProvider).map(([name, p]) => ({
      key: name,
      label: name === "unknown" ? "Unknown (older events)" : name,
      value: `started ${num(p.started_persons)} · completed ${num(p.completed_persons)}${pct(p.completion_pct_of_attempted)} · failed ${num(p.failed_persons)} · stranded ${num(p.stranded_persons)}`,
    }));
    blocks.push({
      key: "imports",
      title: "Imports by provider",
      rows: provRows.length ? provRows : [{ key: "none", label: "No imports in this window", value: "0" }],
    });

    const plat: Record<string, any> = conv!.platforms ?? {};
    blocks.push({
      key: "platforms",
      title: "By platform",
      rows: Object.entries(plat).map(([name, p]) => ({
        key: name,
        label: name === "ios" ? "iOS" : name === "android" ? "Android" : "Web",
        value: p.events ? `${num(p.persons)} people · ${num(p.events)} events` : "No events in this window",
      })),
    });
  } else if (conv) {
    blocks.push({ key: "funnel", title: "Funnel", note: String(conv.reason ?? NOT_AVAILABLE), rows: [{ key: "na", label: "Funnel", value: NOT_AVAILABLE }] });
  }

  const fresh: Loose = report.data_freshness;
  if (fresh && fresh.available !== false) {
    const groups: Record<string, any> = fresh.groups ?? {};
    blocks.push({
      key: "freshness",
      title: "Data freshness",
      note: fresh.event_saving_enabled === false ? "Event saving is off on the server." : undefined,
      rows: [
        { key: "source", label: "Read from", value: fresh.read_source === "supabase" ? "Durable log (all users)" : "This server's file only" },
        { key: "overall", label: "Newest event", value: ageText(fresh.overall?.age_seconds) },
        ...Object.entries(groups).map(([name, g]) => ({ key: name, label: words(name), value: ageText((g as Loose)?.age_seconds) })),
      ],
    });
  }
  return blocks;
}
