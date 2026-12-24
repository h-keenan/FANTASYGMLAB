"use client";

import type { MouseEvent } from "react";

import { MAIN_CONTENT_ID } from "@/lib/mainContent";


/**
 * "Skip to content": the first focusable element on every page. Moves focus to the page's <main> (every page
 * component renders exactly one, under its own shell) and falls back to the route wrapper, so keyboard and
 * screen-reader users bypass the header ribbon and navigation. Visually hidden until focused (`.skip-link`).
 */
export function SkipLink() {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.querySelector<HTMLElement>("main") ?? document.getElementById(MAIN_CONTENT_ID);
    if (!target) return;
    event.preventDefault();
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "start" });
  };
  return (
    <a className="skip-link" href={`#${MAIN_CONTENT_ID}`} onClick={onClick}>
      Skip to content
    </a>
  );
}
