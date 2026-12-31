import React, { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

import { UsernamePopup } from '../components/UsernamePopup';
import { api } from '../lib/api';
import { createGate, createUsernameSession, type GateResult } from '../lib/simUsername';

type Require = <T>(action: () => T | Promise<T>, buttonLabel: string) => Promise<GateResult<T>>;

// Without a provider (a test) nothing is ever asked: the action just runs.
const passthrough: Require = async (action) => ({ ran: true, value: await action() });
const Ctx = createContext<Require>(passthrough);

/**
 * The one gate for multiplayer and social actions: `const requireUsername = useRequireUsername();` then
 * `requireUsername(() => join(), 'Save and join')`. Runs the action at once when no username is needed; otherwise opens the popup and, once a
 * name is saved, carries on with the action without a second tap. Closing the popup cancels the action quietly. Chat will use it too.
 * Twin: web-next/src/context/UsernameGateContext.tsx.
 */
export function UsernameGateProvider({ children }: { children: ReactNode }) {
  const [label, setLabel] = useState<string | null>(null);
  const waiting = useRef<((saved: boolean) => void) | null>(null);
  const session = useMemo(() => createUsernameSession(() => api.getMyUsername()), []);
  const ask = useCallback((buttonLabel: string) => new Promise<boolean>((resolve) => {
    if (waiting.current) return resolve(false); // one popup at a time
    waiting.current = resolve;
    setLabel(buttonLabel);
  }), []);
  const gate = useMemo(() => createGate({ needsUsername: () => session.needs(), ask }), [session, ask]);
  const done = (saved: boolean) => {
    if (saved) session.saved();
    const resolve = waiting.current;
    waiting.current = null;
    setLabel(null);
    resolve?.(saved);
  };
  return (
    <Ctx.Provider value={gate as Require}>
      {children}
      <UsernamePopup open={label !== null} buttonLabel={label ?? ''} onDone={done} />
    </Ctx.Provider>
  );
}

export function useRequireUsername(): Require {
  return useContext(Ctx);
}
