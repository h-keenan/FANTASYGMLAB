"use client";

import type { ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { useAuth } from "@/context/AuthContext";

/** The sign-in gate every lobby page shares: lobbies are per account, so a signed-out visitor (for example from an invite link) signs in first. */
export function SimLobbyGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label="Friend leagues" layout="dashboard" wide />;
  if (!session) {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title="Sign in to join a league" subtitle="Friend leagues follow your account. Sign in, then open your invite link again if you are not brought back." centered>
          <ButtonLink className="mt-2 self-center" href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()}>Sign in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <>{children}</>;
}
