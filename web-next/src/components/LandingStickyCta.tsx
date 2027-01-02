"use client";

import { useEffect, useState } from "react";

import { LandingCreateLink } from "@/components/LandingCreateLink";

/**
 * Phones only (CSS hides it at desktop width). The connect card is in the hero, so the bar shows only while that card is OUT of view,
 * and takes the person back to the username field. While the card is on screen, or the footer links are, the bar is gone (and is not
 * reachable by keyboard or screen reader either), so it never sits over content or next to the form.
 */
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
    <div className={`lv2-sticky${show ? " lv2-sticky--show" : ""}`} data-testid="landing-sticky-cta" inert={!show}>
      <LandingCreateLink surface="sticky" testId="landing-sticky-create" />
    </div>
  );
}
