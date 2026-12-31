"use client";

import { FriendsPage } from "@/components/friends/FriendsPage";
import { FriendsSignedOut } from "@/components/friends/FriendAddPage";
import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";

export default function FriendsRoute() {
  const { session, loading } = useAuth();
  if (loading) return <LoadingScreen label="Friends" layout="list" />;
  if (!session) return <FriendsSignedOut body="Sign in or make an account to find and add friends." />;
  return <FriendsPage />;
}
