"use client";

import type { ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { LEAGUES_TITLE } from "@/lib/simLeagues";

/** Ranked leagues are per account: a signed-out visitor signs in first and comes back here. */
export function SimLeaguesGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label={LEAGUES_TITLE} layout="dashboard" />;
  if (!session) {
    return (
      <main className="page-shell">
        <EmptyState title="Sign in to play ranked leagues" subtitle="Your seat and lineup follow your account." centered>
          <ButtonLink href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()}>Sign in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <>{children}</>;
}
