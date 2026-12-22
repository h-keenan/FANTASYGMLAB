"use client";

import { useEffect, useState } from "react";

import { LandingCreateLink } from "@/components/LandingCreateLink";

/** Phones only (CSS hides it at desktop width): slides up once the hero button has scrolled out of view. */
export function LandingStickyCta({ targetId, footerSelector = ".lp-footer" }: { targetId: string; footerSelector?: string }) {
  const [heroGone, setHeroGone] = useState(false);
  const [footerIn, setFooterIn] = useState(false);
  useEffect(() => {
    const el = document.getElementById(targetId);
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setHeroGone(!entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [targetId]);
  // Once the footer links scroll into view the bar steps aside so it never covers them or the "Values as of" line.
  useEffect(() => {
    const el = document.querySelector(footerSelector);
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setFooterIn(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [footerSelector]);
  const show = heroGone && !footerIn;
  return (
    <div className={`lv2-sticky${show ? " lv2-sticky--show" : ""}`} data-testid="landing-sticky-cta">
      <LandingCreateLink testId="landing-sticky-create" />
    </div>
  );
}
