"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { useAuth } from "@/context/AuthContext";
import { AccountFirstSheet } from "@/components/AccountFirstSheet";
import { UsernamePopup } from "@/components/UsernamePopup";
import { api } from "@/lib/api";
import { createGate, createUsernameSession, type GateResult } from "@/lib/simUsername";

type Require = <T>(action: () => T | Promise<T>, buttonLabel: string) => Promise<GateResult<T>>;

// Without a provider (a test, a page outside the app shell) nothing is ever asked: the action just runs.
const passthrough: Require = async (action) => ({ ran: true, value: await action() });
const Ctx = createContext<Require>(passthrough);

/**
 * The one gate for multiplayer and social actions: `const requireUsername = useRequireUsername();` then
 * `requireUsername(() => join(), "Save and join")`. Runs the action at once when no username is needed; otherwise opens the popup and, once a
 * name is saved, carries on with the action without a second tap. Closing the popup cancels the action quietly. Chat will use it too.
 */
export function UsernameGateProvider({ children }: { children: ReactNode }) {
  const { session, isGuest, loading } = useAuth();
  const [label, setLabel] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  // Built once: the session, the waiting action and the gate live together in state, never in a ref read during render.
  const [core] = useState(() => {
    const waiting: { resolve: ((saved: boolean) => void) | null } = { resolve: null };
    const account: { missing: boolean; resolve: ((made: boolean) => void) | null } = { missing: false, resolve: null };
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
    const askAccount = () => new Promise<boolean>((resolve) => {
      account.resolve = resolve;
      setAccountOpen(true);
    }).then((made) => {
      setAccountOpen(false);
      return made;
    });
    const settleAccount = (made: boolean) => {
      const resolve = account.resolve;
      account.resolve = null;
      resolve?.(made);
    };
    // What the last render knew about this person; the account step ends by itself once they have an account.
    const know = (missing: boolean) => {
      account.missing = missing;
      if (!missing) settleAccount(true);
    };
    return { take, session, know, settleAccount, gate: createGate({ needsAccount: () => account.missing, askAccount, needsUsername: () => session.needs(), ask }) };
  });
  // Another person on this device is asked on their own account, never judged by the last one.
  const userId = session?.user?.id ?? null;
  useEffect(() => core.session.reset(), [core, userId]);
  const accountMissing = !loading && (!session || isGuest);
  useEffect(() => core.know(accountMissing), [core, accountMissing]);
  const done = (saved: boolean) => {
    if (saved) core.session.saved();
    const resolve = core.take();
    setLabel(null);
    resolve?.(saved);
  };
  return (
    <Ctx.Provider value={core.gate as Require}>
      {children}
      <AccountFirstSheet open={accountOpen} onClose={() => core.settleAccount(false)} />
      <UsernamePopup open={label !== null} buttonLabel={label ?? ""} onDone={done} />
    </Ctx.Provider>
  );
}

export function useRequireUsername(): Require {
  return useContext(Ctx);
}
