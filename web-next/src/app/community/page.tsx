"use client";

import { useEffect } from "react";

import { LoadingScreen } from "@/components/LoadingScreen";
import { useAuth } from "@/context/AuthContext";
import { socialTabPath } from "@/lib/simSocial";
import { useRouter } from "@/lib/useAppRouter";

// Community is now the third tab of the Social page. Old links keep working: signed in, this opens that tab; signed out it goes home, as before.
export default function CommunityPage() {
  const router = useRouter();
  const { session, loading } = useAuth();
  useEffect(() => {
    if (loading) return;
    router.replace(session ? socialTabPath("community") : "/");
  }, [loading, session, router]);
  return <LoadingScreen label="Social" layout="list" wide />;
}
