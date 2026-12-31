"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { GuessThePlayerLeaderboardContent } from "@/components/GuessThePlayerLeaderboardContent";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useRouter } from "@/lib/useAppRouter";

export default function GuessThePlayerLeaderboardPage() {
  const params = useParams<{ leagueId: string }>();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      router.replace("/");
    }
  }, [authLoading, session, router]);

  if (authLoading || !session) {
    return <LoadingScreen label="leaderboard" layout="list" />;
  }

  return <GuessThePlayerLeaderboardContent leagueId={leagueId} />;
}
