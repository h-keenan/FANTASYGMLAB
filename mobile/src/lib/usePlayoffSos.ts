import { useEffect, useState } from 'react';

import { env } from './env';
import { hasUsableSos, parsePlayoffSos, type PlayoffSos } from './playoffSosView';

/**
 * The public playoff strength of schedule (GET /v1/public/playoff-sos, no auth, the same read the web page makes), fetched once
 * and reused for an hour. `sos` is null until it lands or when the schedule is not rated yet, so the module simply stays hidden.
 */
const TTL_MS = 60 * 60 * 1000;
let cached: { at: number; sos: PlayoffSos | null } | null = null;
let inflight: Promise<PlayoffSos | null> | null = null;

function loadSos(): Promise<PlayoffSos | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return Promise.resolve(cached.sos);
  if (!inflight) {
    inflight = fetch(`${env.apiBaseUrl}/v1/public/playoff-sos`)
      .then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
      .then((body) => {
        const parsed = parsePlayoffSos(body);
        return hasUsableSos(parsed) ? parsed : null;
      })
      .catch(() => null)
      .then((sos) => {
        // Only a good read is remembered, so a blip does not hide the table for an hour.
        cached = sos ? { at: Date.now(), sos } : null;
        inflight = null;
        return sos;
      });
  }
  return inflight;
}

export function usePlayoffSos(): PlayoffSos | null {
  const [sos, setSos] = useState<PlayoffSos | null>(() => (cached && Date.now() - cached.at < TTL_MS ? cached.sos : null));
  useEffect(() => {
    if (typeof fetch !== 'function') return;
    let live = true;
    void loadSos().then((next) => {
      if (live) setSos(next);
    });
    return () => {
      live = false;
    };
  }, []);
  return sos;
}
