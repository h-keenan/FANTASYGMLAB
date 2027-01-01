"use client";

import type { ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { MY_LEAGUES_TITLE } from "@/lib/simLeagues";

/** Leagues are per account (and whether Ranked is open is not known until you are in): a signed-out visitor signs in first and comes back here. */
export function SimLeaguesGate({ children, label = MY_LEAGUES_TITLE, heading = "Sign in to see your leagues", note = "Your seat and lineup follow your account." }: { children: ReactNode; label?: string; heading?: string; note?: string }) {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label={label} layout="dashboard" wide />;
  if (!session) {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title={heading} subtitle={note} centered>
          <ButtonLink href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()}>Sign in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <>{children}</>;
}
