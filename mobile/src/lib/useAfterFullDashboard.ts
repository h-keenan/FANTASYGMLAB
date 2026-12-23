"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { createAfterFullGate, type AfterFullGate } from "./afterFullDashboard.ts";

/**
 * React face of lib/afterFullDashboard.ts: `open` flips true once (when `settle()` is called, or the safety timeout runs out
 * after `arm()`), and stays true for this `resetKey` (league + lens). Pass `open` as the `enabled` flag of every below-the-fold
 * read on Today. The mobile Today screen uses this same hook.
 */
export function useAfterFullDashboard(resetKey: string): { open: boolean; arm: () => void; settle: () => void } {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const gateRef = useRef<{ key: string; gate: AfterFullGate } | null>(null);
  const ensure = useCallback((): AfterFullGate => {
    const current = gateRef.current;
    if (current && current.key === resetKey) return current.gate;
    current?.gate.dispose();
    const gate = createAfterFullGate(() => setOpenKey(resetKey));
    gateRef.current = { key: resetKey, gate };
    return gate;
  }, [resetKey]);
  useEffect(() => {
    ensure();
    return () => {
      gateRef.current?.gate.dispose();
      gateRef.current = null;
    };
  }, [ensure]);
  const arm = useCallback(() => ensure().arm(), [ensure]);
  const settle = useCallback(() => ensure().settle(), [ensure]);
  return { open: openKey === resetKey, arm, settle };
}
