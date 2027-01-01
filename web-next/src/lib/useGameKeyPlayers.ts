"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { GameKeyPlayers } from "@/lib/deskTypes";
import { keyPlayersPollMs } from "@/lib/gameKeyPlayers";

interface Held {
  id: string | null;
  data: GameKeyPlayers | undefined;
  error: unknown;
  settled: boolean;
}

const EMPTY: Held = { id: null, data: undefined, error: null, settled: false };

/**
 * GET /v1/nfl/games/{id}/key-players for one game, the read the app's game page makes. Its own light read (not part of the games feed):
 * it asks again at the server's pace while the game is on, right away when the game's state changes (kickoff, halftime, final), and a
 * failed refresh keeps the last good list. `keyId` is null for a game with no real server id, which reads nothing. Feed the result to
 * `keyPlayersPlan` (lib/gameKeyPlayers.ts), which also turns a 404 (an older server) into a hidden section.
 */
export function useGameKeyPlayers(keyId: string | null, gameState: string | undefined): { data: GameKeyPlayers | undefined; error: unknown; pending: boolean; retry: () => void } {
  const [held, setHeld] = useState<Held>(EMPTY);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (keyId == null) return;
    const controller = new AbortController();
    api.getGameKeyPlayers(keyId, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setHeld({ id: keyId, data, error: null, settled: true });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setHeld((cur) => ({ id: keyId, data: cur.id === keyId ? cur.data : undefined, error, settled: true }));
      },
    );
    return () => controller.abort();
  }, [keyId, tick, gameState]);

  const mine = held.id === keyId ? held : EMPTY;
  const every = keyPlayersPollMs(mine.data);
  useEffect(() => {
    if (every === false) return;
    const id = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") setTick((n) => n + 1);
    }, every);
    return () => clearInterval(id);
  }, [every]);

  const retry = useCallback(() => setTick((n) => n + 1), []);
  return { data: mine.data, error: mine.error, pending: keyId != null && !mine.settled, retry };
}
