"use client";

import { ButtonLink } from "@/components/Button";
import { BasketballRecap } from "@/components/BasketballRecap";
import { EmptyState } from "@/components/EmptyState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { BB_RECAP_COPY } from "@/lib/basketballRecap";

// Basketball week recap. Same flag as My week: with BASKETBALL_ENABLED off the API answers not-available and the
// content shows the unavailable state, so there is nothing to see.
export default function BasketballRecapPage() {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label={BB_RECAP_COPY.title} layout="list" wide />;
  if (!session) {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title={BB_RECAP_COPY.signIn} centered>
          <ButtonLink href="/">Sign in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <BasketballRecap />;
}
