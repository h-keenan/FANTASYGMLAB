import type { BillingPlan } from "@/lib/api";

/** "$3.99" + "per month" -> "$3.99/month". Falls back to the raw cadence text. */
export function priceWithCadence(plan: Pick<BillingPlan, "price" | "cadence">): string {
  const unit = plan.cadence.replace(/^per\s+/i, "").trim();
  return unit ? `${plan.price}/${unit}` : plan.price;
}

/** "Trial ends Oct 25", or "" when there is no future trial end. */
export function trialEndLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "";
  const end = new Date(iso);
  if (Number.isNaN(end.getTime()) || end.getTime() <= now.getTime()) return "";
  return `Trial ends ${end.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

