"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { PublicPricingContent } from "@/components/PublicPricingContent";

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
  return <PublicPricingContent />;
}
