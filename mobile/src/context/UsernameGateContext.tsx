import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { useAuth } from './AuthContext';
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
  // Built once: the session, the waiting action and the gate live together in state, never in a ref read during render.
  const [core] = useState(() => {
    const waiting: { resolve: ((saved: boolean) => void) | null } = { resolve: null };
    const session = createUsernameSession(() => api.getMyUsername());
    const ask = (buttonLabel: string) => new Promise<boolean>((resolve) => {
      if (waiting.resolve) return resolve(false); // one popup at a time
      waiting.resolve = resolve;
      setLabel(buttonLabel);
    });
    const take = () => {
      const resolve = waiting.resolve;
      waiting.resolve = null;
      return resolve;
    };
    return { take, session, gate: createGate({ needsUsername: () => session.needs(), ask }) };
  });
  // Another person on this device is asked on their own account, never judged by the last one.
  const userId = useAuth().session?.user?.id ?? null;
  useEffect(() => core.session.reset(), [core, userId]);
  const done = (saved: boolean) => {
    if (saved) core.session.saved();
    const resolve = core.take();
    setLabel(null);
    resolve?.(saved);
  };
  return (
    <Ctx.Provider value={core.gate as Require}>
      {children}
      <UsernamePopup open={label !== null} buttonLabel={label ?? ''} onDone={done} />
    </Ctx.Provider>
  );
}

export function useRequireUsername(): Require {
  return useContext(Ctx);
}
