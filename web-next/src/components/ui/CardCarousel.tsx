"use client";

import { Children, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { railIndex, railPosition } from "@/lib/cardRail";

/**
 * A row of big cards you swipe one at a time on a phone (a plain two-column grid from 768px). The row is as tall as the card in view, so a
 * short card never sits above a hole left by a tall one; the next card shows only its edge; "1 of 3" says how many there are.
 * App twin: components/CardCarousel.tsx.
 */
export function CardCarousel({ children, label }: { children: ReactNode; label: string }) {
  const rail = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState<number | null>(null);
  const cards = Children.toArray(children);

  const measure = useCallback(() => {
    const el = rail.current;
    if (!el) return;
    const items = Array.from(el.children) as HTMLElement[];
    const first = items[0];
    if (!first) return;
    const step = items[1] ? items[1].offsetLeft - first.offsetLeft : first.offsetWidth;
    const at = railIndex(el.scrollLeft, step, items.length, el.scrollWidth - el.clientWidth);
    setIndex(at);
    const style = getComputedStyle(el);
    setHeight(items[at]!.offsetHeight + parseFloat(style.paddingTop || "0") + parseFloat(style.paddingBottom || "0"));
  }, []);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    for (const item of Array.from(el.children)) watch.observe(item);
    return () => watch.disconnect();
  }, [measure, cards.length]);

  return (
    <div>
      <div
        ref={rail}
        role="group"
        aria-label={label}
        className="card-rail card-rail-grid card-carousel snap-x snap-mandatory gap-2"
        style={height ? ({ "--carousel-height": `${height}px` } as CSSProperties) : undefined}
        onScroll={measure}
        data-testid="card-carousel"
      >
        {cards.map((card, i) => (
          <div key={i}>{card}</div>
        ))}
      </div>
      {cards.length > 1 ? (
        <p className="pt-1 text-center text-caption font-bold tabular-nums md:hidden" style={{ color: "var(--color-text-muted)" }} data-testid="carousel-position">
          {railPosition(index, cards.length)}
        </p>
      ) : null}
    </div>
  );
}
