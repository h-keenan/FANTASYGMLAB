"use client";

import { useEffect, useRef, useState } from "react";

import { LANDING_VISUAL_ALT, type LandingVisualKey } from "@/lib/onboardingFlow";
import { LANDING_SCREEN_SLIDES, type LandingSlide } from "@/lib/landingContent";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

export const CAROUSEL_ROTATE_MS = 5000;
export const CAROUSEL_RESUME_MS = 8000;

/**
 * Screen carousel (feature screens or Fantasy Sim). CSS scroll-snap (swipe on touch), dots follow the visible slide,
 * arrows and arrow keys on desktop. Auto-rotates one slide every 5s while at least half in view and the tab is visible;
 * pauses on press, hover or focus and resumes 8s after the last interaction; off under prefers-reduced-motion.
 * Only the track is scrolled (scrollTo), never the page.
 */
export function LandingSimCarousel({
  slides = LANDING_SCREEN_SLIDES,
  label = "Fantasy Sim screens",
  eagerFirst = false,
}: {
  slides?: readonly LandingSlide[];
  label?: string;
  eagerFirst?: boolean;
} = {}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(0);
  const targetRef = useRef(0);
  const holds = useRef({ hover: false, press: false, focus: false });
  const rotate = useRef<{ rearm: (delay?: number) => void; touch: () => void; release: () => void }>({
    rearm: () => {},
    touch: () => {},
    release: () => {},
  });

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio > 0.6) {
            const idx = Number((e.target as HTMLElement).dataset.index);
            targetRef.current = idx;
            setActive(idx);
          }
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
    targetRef.current = i;
    track.scrollTo({ left: slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2, behavior: motionSafeScrollBehavior() });
  };
  const goToRef = useRef(goTo);
  useEffect(() => {
    goToRef.current = goTo;
  });
  const count = slides.length;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || count < 2) return;
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    let inView = typeof IntersectionObserver === "undefined";
    let timer: ReturnType<typeof setTimeout> | null = null;
    let resumeAt = 0;
    const clear = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const held = () => holds.current.hover || holds.current.press || holds.current.focus;
    const arm = (delay = CAROUSEL_ROTATE_MS) => {
      clear();
      if (!inView || document.visibilityState === "hidden" || held()) return;
      const wait = Math.max(delay, resumeAt - Date.now());
      timer = setTimeout(() => {
        timer = null;
        goToRef.current((targetRef.current + 1) % count);
        arm();
      }, wait);
    };
    rotate.current = {
      rearm: arm,
      touch: () => {
        clear();
      },
      release: () => {
        resumeAt = Date.now() + CAROUSEL_RESUME_MS;
        arm(CAROUSEL_RESUME_MS);
      },
    };
    const io =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const e of entries) inView = e.isIntersecting && e.intersectionRatio >= 0.5;
              if (inView) arm();
              else clear();
            },
            { threshold: [0, 0.5, 1] },
          );
    io?.observe(wrap);
    const onVis = () => (document.visibilityState === "hidden" ? clear() : arm());
    const onUp = () => {
      if (!holds.current.press) return;
      holds.current.press = false;
      rotate.current.release();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("touchend", onUp);
    arm();
    return () => {
      clear();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("touchend", onUp);
      rotate.current = { rearm: () => {}, touch: () => {}, release: () => {} };
    };
  }, [count]);

  const hold = (k: "hover" | "press" | "focus", on: boolean) => {
    holds.current[k] = on;
    if (on) rotate.current.touch();
    else rotate.current.release();
  };

  const step = (d: number) => goTo(Math.max(0, Math.min(slides.length - 1, active + d)));

  return (
    <div
      ref={wrapRef}
      className="lv2-car-wrap"
      onPointerDown={() => hold("press", true)}
      onTouchStart={() => hold("press", true)}
      onPointerEnter={(e) => e.pointerType === "mouse" && hold("hover", true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && hold("hover", false)}
      onFocus={() => hold("focus", true)}
      onBlur={() => hold("focus", false)}
    >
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
