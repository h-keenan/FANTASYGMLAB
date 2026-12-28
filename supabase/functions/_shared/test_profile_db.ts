// In-memory profiles row that enforces the real PostgREST filters the billing functions send
// (is.null / lt / eq / neq / not.in, and/or). Shared by the lifecycle and sandbox tests. Test-only.

import { BillingStore, ProfilePayload } from "./stripe_events.ts";

export type Row = Record<string, string | null>;

// ---- tiny PostgREST filter evaluator (is.null / lt / eq / neq / not.in, and/or) ----
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function evalExpr(expr: string, row: Row): boolean {
  const group = /^(and|or)\((.*)\)$/s.exec(expr);
  if (group) {
    const parts = splitTop(group[2]).map((p) => evalExpr(p, row));
    return group[1] === "and" ? parts.every(Boolean) : parts.some(Boolean);
  }
  const m = /^([a-z_]+)\.(is\.null|lt|eq|neq|not\.in)\.?(.*)$/s.exec(expr);
  if (!m) throw new Error(`unsupported filter ${expr}`);
  const v = row[m[1]] ?? null;
  const arg = m[3];
  switch (m[2]) {
    case "is.null": return v === null;
    case "lt": return v !== null && v < arg;
    case "eq": return v !== null && v === arg;
    case "neq": return v !== null && v !== arg;
    default: return v !== null && !splitTop(arg.slice(1, -1)).includes(v);
  }
}

export class ProfileDb implements BillingStore {
  row: Row = { entitlement: "free" };
  seen = new Set<string>();
  patches = 0;
  outcomes: string[] = [];
  eventSeen(p: string, id: string) {
    return Promise.resolve(this.seen.has(`${p}:${id}`));
  }
  recordEvent(r: Record<string, unknown>) {
    this.seen.add(`${r.provider}:${r.event_id}`);
    this.outcomes.push(String(r.outcome ?? ""));
    return Promise.resolve();
  }
  updateProfile(_u: string, payload: ProfilePayload, ordering: Record<string, string>) {
    // PostgREST filter params: the key is the operator, the value its parenthesised list.
    const allowed = Object.entries(ordering).every(([k, v]) => evalExpr(`${k}${v}`, this.row));
    if (allowed) {
      this.patches++;
      Object.assign(this.row, payload);
    }
    return Promise.resolve({ ok: true, error: "" });
  }
}

