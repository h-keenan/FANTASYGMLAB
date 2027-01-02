"use client";

import { PulseOnIncrease } from "@/components/Motion";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { slimTabInset } from "@/lib/sheetTabs";
import { TAB_FONT_MAX, tabFontSize } from "@/lib/tabFit";
import type { TabIconName } from "@/lib/tabIcons";

import { TabGlyph } from "./TabGlyph";
import { topicVar } from "@/lib/destinationAccent";
import { topicForIcon, type Topic } from "@/lib/topicColors";

/**
 * The one segmented control / tab bar. Every tab strip in the app is this
 * component; sizing comes from the `--segmented-*` tokens in globals.css.
 *
 * Variants:
 *  - "fill"    equal-width segments across the full row (primary tabs).
 *  - "compact" segments hug their content, no empty bordered area (year /
 *              short toggles). Default.
 *  - "scroll"  full-width single-row strip: segments share the row equally when they fit (never an empty bordered
 *              box after the last one) and scroll horizontally with edge fades when they do not (never wraps).
 * Any variant falls back to horizontal scrolling instead of wrapping when
 * its labels overflow. `fullWidth` is kept as an alias for variant="fill".
 *
 * Icons: an option may carry `glyph` (a name from lib/tabIcons.ts, the
 * registry shared with mobile) or a raw `icon` node. With icons, phones stack
 * the glyph over the label (equal-width segments, so six tabs fit 390px with
 * no clipped last tab); from sm up they sit side by side. The active tab is
 * marked by a cyan glass pill plus a sliding underline (~180ms, off under
 * prefers-reduced-motion).
 *
 * Accessibility: role="tablist", role="tab" + aria-selected, roving tabindex,
 * Arrow/Home/End keys move focus (and select, for button tabs). Options with
 * an `href` render as links so route tabs (Trades) use the same control.
 */
export type PillRowVariant = "fill" | "compact" | "scroll";

export function PillRow({
  options,
  active,
  onSelect,
  fullWidth = false,
  variant,
  ariaLabel,
  sticky = false,
  slim = false,
  glass = false,
  tabIdPrefix,
  className: extraClass,
  snap = false,
  topic,
}: {
  /** `icon` is an optional glyph slot rendered before the label (tab icons are added in this one place). */
  options: { label: string; value: string; href?: string; icon?: ReactNode; glyph?: TabIconName; count?: number; /** The topic that colours this tab's glyph; defaults to the strip's `topic`, then to the glyph's own topic. */ topic?: Topic }[];
  /** The page topic (lib/topicColors.ts) that colours every glyph in the strip, selected or not. The label keeps its own colours. */
  topic?: Topic;
  active: string;
  onSelect?: (value: string) => void;
  fullWidth?: boolean;
  variant?: PillRowVariant;
  ariaLabel?: string;
  /** Pin the strip under the top of the viewport and use the compact height. For page-level tab bars. */
  sticky?: boolean;
  /**
   * The sleek in-sheet look (shared Tabs): no outer box, a hairline under the strip, the active tab marked by
   * its text weight and the sliding underline only. Same control, same keys and indicator; just quieter chrome.
   */
  slim?: boolean;
  /**
   * The page-level top-tab look (consolidated pages: Trades / Team / League): a frosted-glass strip that sticks under
   * the header, scroll-snaps its tabs and lights the active one as a cyan glass pill (styles: `.pill-row-glass`).
   */
  glass?: boolean;
  /** Gives every tab an id and aria-controls (`${prefix}-tab-${value}` / `${prefix}-panel-${value}`) so a tabpanel can point back. */
  tabIdPrefix?: string;
  /** Extra classes on the root (e.g. `max-md:hidden` when a bottom bar replaces the strip on phones). */
  className?: string;
  /** Scroll variant: tabs snap to the strip's centre and the active tab is centred when it changes (long, growing lists such as weeks). */
  snap?: boolean;
}) {
  const mode: PillRowVariant = variant ?? (fullWidth ? "fill" : "compact");
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = useState(false);
  // One label size for the row (lib/tabFit.ts): 15, a little less when the labels crowd the row, never under 13; past that the row scrolls.
  const [fontPx, setFontPx] = useState<number>(TAB_FONT_MAX);
  const labelsKey = options.map((option) => option.label).join("\u0001");

  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const fit = mode === "compact" ? TAB_FONT_MAX : tabFontSize(el.clientWidth, labelsKey.split("\u0001"));
    setFontPx((prev) => (prev === fit ? prev : fit));
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setFade((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, [mode, labelsKey]);

  // Keep the selected tab in view (scrolls only the strip, never the page).
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const selected = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (selected && el.scrollWidth > el.clientWidth) {
      // Scroll the minimum needed so the selected tab is fully visible (centred for a snap strip).
      const left = selected.offsetLeft;
      const right = left + selected.offsetWidth;
      if (snap) el.scrollLeft = Math.max(0, left - (el.clientWidth - selected.offsetWidth) / 2);
      else if (left < el.scrollLeft) el.scrollLeft = left;
      else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth;
    }
    measure();
  }, [active, options.length, measure, snap]);

  // Sliding underline: track the selected tab's box inside the scroller.
  const placeIndicator = useCallback(() => {
    const el = scrollerRef.current;
    const selected = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!selected) {
      setIndicator(null);
      return;
    }
    const next = { left: selected.offsetLeft, width: selected.offsetWidth };
    setIndicator((prev) => (prev && prev.left === next.left && prev.width === next.width ? prev : next));
  }, []);

  useEffect(() => {
    placeIndicator();
    // Animate only moves after the first placement, never the initial paint.
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(frame);
  }, [active, options.length, placeIndicator]);

  useEffect(() => {
    measure();
    // Web fonts swap after the first measure and widen the labels without resizing the scroller: measure again so the edge fade shows.
    let live = true;
    document.fonts?.ready.then(() => { if (live) { measure(); placeIndicator(); } });
    if (typeof ResizeObserver === "undefined" || !scrollerRef.current) return;
    const observer = new ResizeObserver(() => {
      measure();
      placeIndicator();
    });
    observer.observe(scrollerRef.current);
    return () => { live = false; observer.disconnect(); };
  }, [measure, placeIndicator]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const tabs = Array.from(scrollerRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
    if (tabs.length === 0) return;
    const current = tabs.findIndex((tab) => tab === document.activeElement);
    let next = current < 0 ? 0 : current;
    if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else next = tabs.length - 1;
    event.preventDefault();
    tabs[next].focus();
    const option = options[next];
    if (option && !option.href) onSelect?.(option.value);
  }

  const hasActive = options.some((option) => option.value === active);
  const mask = `linear-gradient(to right, ${fade.left ? "transparent 0, #000 var(--space-xl)" : "#000 0"}, ${
    fade.right ? "#000 calc(100% - var(--space-xl)), transparent 100%" : "#000 100%"
  })`;
  // Pill track (coridian_ 2026-11-14, UI pass 5 D1): every inline segmented control is one rounded glass track with a cyan
  // glass pill on the active segment, the same shape as the app's SegmentedTabBar. `slim` (in-sheet) and `glass` (page tabs) keep their own looks.
  const track = !glass && !slim;
  const anyIcon = options.some((option) => option.icon || option.glyph);
  // Five or more icon tabs in a fill row split the width equally (min-w-0) so they fit a phone.
  const equalFit = mode === "fill" && anyIcon && options.length >= 5;
  const segment =
    mode === "fill"
      ? // Equal shares while the labels fit; a tab never gets narrower than its label (a long label at 320px scrolls the row instead of being cut).
        "flex-1 min-w-fit"
      : mode === "scroll"
        ? // Segments share a short row equally (no empty bordered box after the last tab) and keep their natural width, scrolling, when they overflow.
          "flex-[1_0_auto] min-w-[var(--touch-target-min)]" // basis auto: a bare flex-1 has basis 0, so long labels (WEEK 9) collapsed to the 44px minimum and overlapped their neighbours
        : "shrink-0 min-w-[var(--touch-target-min)]";

  return (
    <div
      className={`${mode === "compact" ? "flex max-w-full self-start" : "flex w-full"}${sticky ? " sticky z-20" : ""}${glass ? " pill-row-glass" : ""}${extraClass ? ` ${extraClass}` : ""}`}
      style={
        glass
          ? undefined
          : slim
          ? { borderBottom: "var(--border-width-default) solid var(--color-border)", background: "transparent", ...(sticky ? { top: 0 } : null) }
          : {
              border: "var(--border-width-default) solid var(--glass-border, var(--color-border))",
              background: "var(--glass-input-bg, var(--color-surface-muted))",
              borderRadius: "var(--radius-segment)",
              padding: "var(--space-xs)",
              ...(sticky ? { top: 0 } : null),
            }
      }
    >
      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        onScroll={measure}
        className={`relative flex min-w-0 overflow-x-auto ${mode === "fill" || mode === "scroll" ? "w-full" : ""}${glass ? " pill-row-glass-scroller" : ""}`}
        style={{
          gap: track ? "var(--space-xs)" : "var(--segmented-gap)",
          scrollbarWidth: "none",
          ...(snap ? { scrollSnapType: "x proximity" } : null),
          WebkitMaskImage: fade.left || fade.right ? mask : undefined,
          maskImage: fade.left || fade.right ? mask : undefined,
        }}
      >
        {options.map((option, index) => {
          const isActive = option.value === active;
          const tabbable = isActive || (!hasActive && index === 0);
          const className = `${segment} relative flex items-center justify-center whitespace-nowrap text-center`;
          const style = {
            // Icon tabs stack icon over label on phones, so they stand a little taller (globals.css); never under the 44px target.
            minHeight: anyIcon ? "var(--segmented-height-icon)" : slim ? "var(--segmented-height-compact)" : "var(--segmented-height)",
            fontSize: `${fontPx}px`,
            fontWeight: isActive ? "var(--font-weight-bold)" : "var(--font-weight-semibold)",
            padding: slim ? `0 ${slimTabInset(options.length)}px` : equalFit ? "0 var(--space-xs)" : mode === "fill" ? "0 min(var(--segmented-padding-x), 0.5rem)" : "0 var(--segmented-padding-x)",
            letterSpacing: "var(--letter-spacing-tight)",
            background: track ? (isActive ? "color-mix(in srgb, var(--color-accent) 16%, transparent)" : "transparent") : isActive && !slim && !glass ? "var(--segmented-active-bg, var(--color-information-soft))" : "transparent",
            color: glass ? undefined : track ? (isActive ? "var(--color-accent)" : "var(--color-text-secondary)") : isActive ? (slim ? "var(--color-text-primary)" : "var(--segmented-active-fg, var(--color-text-primary))") : "var(--color-text-secondary)", // slim has no filled segment, so the on-accent (white in light) active fg would vanish on the sheet
            // The sliding underline replaces the static one once measured (not drawn on the pill track).
            boxShadow: isActive && !indicator && !glass && !track ? "inset 0 -2px 0 var(--color-information)" : "none",
            borderLeft: index === 0 || slim || glass || track ? "none" : "var(--border-width-default) solid var(--color-border)",
            ...(snap ? { scrollSnapAlign: "center" } : null),
            ...(track ? { borderRadius: "var(--radius-segment)", border: `var(--border-width-default) solid ${isActive ? "var(--color-accent)" : "transparent"}` } : null),
          } as const;
          const common = {
            id: tabIdPrefix ? `${tabIdPrefix}-tab-${option.value}` : undefined,
            "aria-controls": tabIdPrefix ? `${tabIdPrefix}-panel-${option.value}` : undefined,
            role: "tab" as const,
            "aria-selected": isActive,
            tabIndex: tabbable ? 0 : -1,
            className,
            style,
          };
          const countPill = option.count ? (
            <span
              className={`inline-flex items-center justify-center text-caption font-extrabold leading-none${
                option.icon || option.glyph ? " absolute right-1 top-1 sm:static" : ""
              }`}
              style={{ minWidth: 16, height: 16, padding: "0 4px", borderRadius: "var(--radius-pill)", background: "var(--color-accent)", color: "var(--color-on-accent)" }}
              aria-label={`${option.count} new`}
            >
              <PulseOnIncrease value={option.count}>{option.count}</PulseOnIncrease>
            </span>
          ) : null;
          // Phones stack the icon over the label so six tabs fit; from sm up they sit side by side.
          const iconNode = option.icon ?? (option.glyph ? <TabGlyph name={option.glyph} /> : null);
          const glyphTopic = option.glyph ? (option.topic ?? topic ?? topicForIcon(option.glyph)) : undefined;
          const content: ReactNode =
            iconNode || countPill ? (
              <span className="inline-flex min-w-[calc(var(--touch-target-min)-2*var(--space-xs))] flex-col items-center justify-center gap-0.5 sm:flex-row sm:gap-1.5">
                {iconNode ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex"
                    style={{ color: glyphTopic ? topicVar(glyphTopic) : "inherit" }}
                  >
                    {iconNode}
                  </span>
                ) : null}
                <span className="inline-flex min-w-0 items-center gap-1">
                  {option.label}
                  {countPill}
                </span>
              </span>
            ) : (
              option.label
            );
          if (option.href) {
            return (
              <Link key={option.value} href={option.href} {...common}>
                {content}
              </Link>
            );
          }
          return (
            <button key={option.value} type="button" onClick={() => onSelect?.(option.value)} {...common}>
              {content}
            </button>
          );
        })}
        {indicator && !glass && !track ? (
          <span
            aria-hidden="true"
            className="tab-indicator"
            data-animate={animate ? "true" : "false"}
            style={{ width: indicator.width, transform: `translateX(${indicator.left}px)` }}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Vertical stack for several tab/filter controls: one shared gap. */
export function TabStack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col" style={{ gap: "var(--segmented-stack-gap)" }}>{children}</div>;
}
