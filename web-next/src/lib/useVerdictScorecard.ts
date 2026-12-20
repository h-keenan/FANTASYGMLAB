import { useEffect, useState } from "react";

import { env } from "./env";
import type { VerdictScorecard } from "./verdictScorecard";

/**
 * The public verdict scorecard (GET /v1/public/verdict-scorecard, no auth), fetched once and reused for 10 minutes by every
 * scorecard on screen. `failed` is true when the read failed, so the module can say so instead of vanishing.
 * Twin file of the same name under mobile/src/lib and web-next/src/lib.
 */
const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; card: VerdictScorecard | null } | null = null;
let inflight: Promise<VerdictScorecard | null> | null = null;

/** A malformed body counts as a failed read, so a partial response can never blank the page. */
function isScorecard(body: unknown): body is VerdictScorecard {
  const card = body as Partial<VerdictScorecard> | null;
  return !!card && typeof card === "object" && !!card.overall && typeof card.overall === "object" && Array.isArray(card.types);
}

function loadScorecard(): Promise<VerdictScorecard | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return Promise.resolve(cached.card);
  if (!inflight) {
    inflight = fetch(`${env.apiBaseUrl}/v1/public/verdict-scorecard`)
      .then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
      .then((body) => (isScorecard(body) ? body : null))
      .catch(() => null)
      .then((card) => {
        // Only a good read is remembered, so a blip does not hide the scorecard for ten minutes.
        cached = card ? { at: Date.now(), card } : null;
        inflight = null;
        return card;
      });
  }
  return inflight;
}

export function useVerdictScorecard(): { card: VerdictScorecard | null; failed: boolean } {
  const [state, setState] = useState<{ card: VerdictScorecard | null; failed: boolean; done: boolean }>(() =>
    cached && Date.now() - cached.at < TTL_MS ? { card: cached.card, failed: false, done: true } : { card: null, failed: false, done: false },
  );
  useEffect(() => {
    if (typeof fetch !== "function") return;
    let live = true;
    void loadScorecard().then((card) => {
      if (live) setState({ card, failed: card === null, done: true });
    });
    return () => {
      live = false;
    };
  }, []);
  return { card: state.card, failed: state.failed };
}
