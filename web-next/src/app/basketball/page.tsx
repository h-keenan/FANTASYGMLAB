"use client";

import { ButtonLink } from "@/components/Button";
import { BasketballContent } from "@/components/BasketballContent";
import { EmptyState } from "@/components/EmptyState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { BB_COPY } from "@/lib/basketballView";

// Basketball "My week". Behind the server's BASKETBALL_ENABLED flag (default off): the API answers its standard
// not-available body and the content shows the unavailable state, so there is nothing to see with the flag off.
export default function BasketballPage() {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label="My week" layout="list" wide />;
  if (!session) {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title={BB_COPY.signIn} centered>
          <ButtonLink href="/">Sign in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <BasketballContent />;
}
