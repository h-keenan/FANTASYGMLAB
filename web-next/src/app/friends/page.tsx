"use client";

import { FriendsSignedOut } from "@/components/friends/FriendAddPage";
import { SocialPage } from "@/components/friends/SocialPage";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";

export default function FriendsRoute() {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label="Social" layout="list" wide />;
  if (!session) return <FriendsSignedOut body="Sign in or make an account to find and add friends." />;
  return <SocialPage />;
}
