"use client";

import { useEffect } from "react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { useRouter } from "@/lib/useAppRouter";

// The old friend-leagues backend does not exist (the server answers friend_leagues_unavailable), so an old or shared link here lands on Social.
// Real friends leagues live under /sim-leagues.
export default function OldFriendLeagueLink() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/friends");
  }, [router]);
  return <LoadingScreen label="Social" layout="list" />;
}
