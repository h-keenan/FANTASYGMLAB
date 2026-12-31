"use client";

import { useParams } from "next/navigation";
import { useEffect } from "react";

import { useSearchParams } from "@/lib/useSearchParams";
import { useAuth } from "@/context/AuthContext";
import { GamesContent } from "@/components/GamesContent";
import { parseGamesTab } from "@/lib/pageTabs";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

export default function GamesPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  if (authLoading || !session) return <LoadingScreen label="Games" layout="cards" family="league" wide />;
  return <GamesContent leagueId={leagueId} leagueName={leagueName} initialTab={parseGamesTab(searchParams.get("tab"))} />;
}
