"use client";

import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { readLastLeague } from "@/lib/lastLeagueHint";
import type { ShellCurrentLeague } from "@/lib/shellNav";

/**
 * The league Team, Trades and Players act on when the path has none (the Desk, More, Learn): the one this device
 * opened last. Read after mount so the server and first client render agree. Null with no league yet (those tabs then
 * open the connect state).
 */
export function useCurrentLeague(): ShellCurrentLeague {
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const [current, setCurrent] = useState<ShellCurrentLeague>(null);
  useEffect(() => {
    const last = readLastLeague(userId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrating from localStorage (an external store) after mount
    setCurrent(last ? { id: last.id, name: last.name } : null);
  }, [userId]);
  return current;
}
