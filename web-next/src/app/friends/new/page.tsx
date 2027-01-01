"use client";

import { useEffect } from "react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { FRIEND_CREATE_WEB_PATH } from "@/lib/friendLeagues";
import { useRouter } from "@/lib/useAppRouter";

// The old "make a friends league" link. Real friends leagues are Fantasy Sim leagues, so it opens the real create page (signed out, that page
// asks for sign-in and brings the person back). The app sends fantasygmlab://friends/new to its SimLobbyCreate screen the same way.
export default function OldFriendLeagueLink() {
  const router = useRouter();
  useEffect(() => {
    router.replace(FRIEND_CREATE_WEB_PATH);
  }, [router]);
  return <LoadingScreen label="Friends leagues" layout="dashboard" />;
}
