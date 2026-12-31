import { accentFor, type AccentToken } from "@/lib/destinationAccents.generated";
import { TOPIC_FOR_PAGE, topicToken, type Topic } from "@/lib/topicColors";

/**
 * A destination's semantic accent as its CSS token, from the one shared map
 * (modules/destination_accents.py, generated into destinationAccents.generated.ts
 * for web and the app). Nav / GM orb rows pass their label, the feature catalog
 * its id; `fallback` covers destinations with no entry (Home, Account, ...).
 */
export function accentVar(idOrLabel: string, fallback: AccentToken = "accent"): string {
  return `var(--color-${accentFor(idOrLabel, fallback)})`;
}

/** A topic's colour as its CSS token, from the one topic map (lib/topicColors.ts). Same topic, same colour everywhere. */
export function topicVar(topic: Topic): string {
  return `var(--color-${topicToken(topic)})`;
}

/** A nav catalog page key as its topic colour (the side menu and orb rows), or `fallback` for a page with no topic. */
export function pageTopicVar(pageKey: string, fallback: Topic = "account"): string {
  return topicVar(TOPIC_FOR_PAGE[pageKey] ?? fallback);
}
