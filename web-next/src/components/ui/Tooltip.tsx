"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import "./ui.css";

/**
 * THE tooltip (Apple dark look; twin of mobile/src/components/Tooltip.tsx). A short plain-language hint on a control that
 * has no room for a label. It shows on hover and keyboard focus, and toggles on tap (touch has no hover); Escape or a tap
 * elsewhere hides it. One or two lines only: longer help is an InfoMark, which opens the shared sheet. The wrapped control
 * stays the focus target and gets `aria-describedby`.
 */
export function Tooltip({ text, children, testId = "tooltip" }: { text: string; children: ReactNode; testId?: string }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!shown) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setShown(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setShown(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [shown]);
  return (
    <span
      ref={root}
      className="ui-tooltip"
      data-testid={testId}
      aria-describedby={shown ? id : undefined}
      onMouseEnter={() => setShown(true)}
      onMouseLeave={() => setShown(false)}
      onFocus={() => setShown(true)}
      onBlur={() => setShown(false)}
      onClick={() => setShown((s) => !s)}
    >
      {children}
      {shown ? (
        <span id={id} role="tooltip" className="ui-tooltip-bubble">
          {text}
        </span>
      ) : null}
    </span>
  );
}
