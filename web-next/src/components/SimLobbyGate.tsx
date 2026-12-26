"use client";

import type { ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";

/** The sign-in gate every lobby page shares: lobbies are per account, so a signed-out visitor (for example from an invite link) signs in first. */
export function SimLobbyGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label="Friend leagues" layout="dashboard" />;
  if (!session) {
    return (
      <main className="page-shell">
        <EmptyState title="Sign in to join a league" subtitle="Friend leagues follow your account. Sign in, then open your invite link again." centered>
          <ButtonLink href="/">Sign in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <>{children}</>;
}
