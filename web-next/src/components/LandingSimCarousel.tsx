"use client";

import { useEffect, useRef, useState } from "react";

import { LANDING_VISUAL_ALT, type LandingVisualKey } from "@/lib/onboardingFlow";
import { LANDING_SIM_SLIDES, type LandingSlide } from "@/lib/landingContent";

/** Screen carousel (feature screens or Fantasy Sim). CSS scroll-snap (swipe on touch), dots follow the visible slide, arrows and arrow keys on desktop. */
export function LandingSimCarousel({
  slides = LANDING_SIM_SLIDES,
  label = "Fantasy Sim screens",
  eagerFirst = false,
}: {
  slides?: readonly LandingSlide[];
  label?: string;
  eagerFirst?: boolean;
} = {}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio > 0.6) setActive(Number((e.target as HTMLElement).dataset.index));
        }
      },
      { root: track, threshold: [0.6] },
    );
    track.querySelectorAll("[data-index]").forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, []);

  const goTo = (i: number) => {
    const track = trackRef.current;
    const slide = track?.querySelector<HTMLElement>(`[data-index="${i}"]`);
    if (!track || !slide) return;
    track.scrollTo({ left: slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2, behavior: "smooth" });
  };
  const step = (d: number) => goTo(Math.max(0, Math.min(slides.length - 1, active + d)));

  return (
    <div className="lv2-car-wrap">
      <div
        ref={trackRef}
        className="lv2-car"
        role="region"
        aria-label={label}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
      >
        {slides.map((s, i) => (
          <figure key={s.key} className="lv2-slide" data-index={i}>
            <div className="lv2-phone" style={{ "--lv2-crop": `780 / ${s.crop}` } as React.CSSProperties}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/landing/${s.key}.webp`} alt={LANDING_VISUAL_ALT[s.key as LandingVisualKey]} width={390} height={800} loading={eagerFirst && i === 0 ? "eager" : "lazy"} />
            </div>
            <figcaption>
              <b>{s.title}</b>
              <span>{s.body}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="lv2-car-nav">
        <button type="button" className="lv2-arrow" aria-label="Previous screen" onClick={() => step(-1)} disabled={active === 0}>
          &#8249;
        </button>
        <div className="lv2-dots" aria-hidden="true">
          {slides.map((s, i) => (
            <i key={s.key} className={i === active ? "on" : ""} data-testid="carousel-dot" />
          ))}
        </div>
        <button type="button" className="lv2-arrow" aria-label="Next screen" onClick={() => step(1)} disabled={active === slides.length - 1}>
          &#8250;
        </button>
      </div>
    </div>
  );
}
