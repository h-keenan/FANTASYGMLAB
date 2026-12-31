"use client";

import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PublicPricingContent } from "@/components/PublicPricingContent";
import { useRouter } from "@/lib/useAppRouter";

/**
 * /pricing body. Signed-out visitors (and the server render) get the same public pricing
 * /premium shows them; a signed-in visitor is sent to /premium, the real checkout surface.
 */
export function PricingEntry() {
  const { session, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading && session) router.replace("/premium");
  }, [loading, session, router]);
  // A signed-in visitor never sees the public "Create your account" page while the redirect runs (a tap on it went to "/").
  if (!loading && session) return <LoadingScreen label="Pro" layout="detail" />;
  return <PublicPricingContent />;
}
