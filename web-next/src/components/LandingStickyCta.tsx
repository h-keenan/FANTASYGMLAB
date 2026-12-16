"use client";

import { useEffect, useState } from "react";

import { LandingCreateLink } from "@/components/LandingCreateLink";

/** Phones only (CSS hides it at desktop width): slides up once the hero button has scrolled out of view. */
export function LandingStickyCta({ targetId }: { targetId: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.getElementById(targetId);
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setShow(!entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [targetId]);
  return (
    <div className={`lv2-sticky${show ? " lv2-sticky--show" : ""}`} data-testid="landing-sticky-cta">
      <LandingCreateLink testId="landing-sticky-create" />
    </div>
  );
}
