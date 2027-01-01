"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { JoinWithCode } from "@/components/JoinWithCode";
import { LoadingScreen } from "@/components/LoadingScreen";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "@/lib/useAppRouter";

/** The sign-in gate every lobby page shares: lobbies are per account, so a signed-out visitor (for example from an invite link) signs in first. */
export function SimLobbyGate({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  if (loading) return <LoadingScreen label="Friends leagues" layout="dashboard" wide />;
  if (!session) {
    return (
      <main className="page-shell page-shell-desk flex flex-col gap-4">
        {/* A code needs no account to look at: the invite page shows the league first. */}
        {pathname === "/sim-lobby" ? <JoinWithCode onFind={(code) => router.push(`/join/${code}`)} /> : null}
        <EmptyState title="Log in to start or join a league" subtitle="Leagues with friends follow your account. We bring you back here after." centered>
          <ButtonLink className="mt-2 self-center" href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()}>Log in</ButtonLink>
        </EmptyState>
      </main>
    );
  }
  return <>{children}</>;
}
