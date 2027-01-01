"use client";

import { useCallback, type KeyboardEvent } from "react";

/**
 * The one keyboard behaviour for a hand-built `role="radiogroup"` (web only; the ARIA radio pattern, the same keys as
 * components/ui/SegmentedControl.tsx): one Tab stop (roving tabindex: the checked radio, or the first when nothing is checked),
 * Arrow keys move to the next or previous radio and choose it, Home and End jump to the first and last. Choosing is a click
 * on the target radio, so the group's own onClick stays the single place that changes the selection.
 *
 *   const radios = useRadioGroup(options.findIndex((o) => o.key === value));
 *   <div {...radios.group} aria-label="Scoring">
 *     {options.map((o, i) => <button key={o.key} {...radios.item(i)} onClick={...}>...</button>)}
 *   </div>
 *
 * Pass `{ selectOnMove: false }` when choosing has a consequence (it saves, submits a guess, or closes a sheet): the arrows then
 * only move focus and Space or Enter chooses, which is also allowed by the pattern. `checkedIndex` is -1 when nothing is chosen. A radio that is `disabled` or `aria-disabled="true"` is skipped.
 */
export function useRadioGroup(checkedIndex: number, options: { selectOnMove?: boolean } = {}) {
  const selectOnMove = options.selectOnMove ?? true;
  const onKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    const key = event.key;
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(key)) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const current = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[role="radio"]') : null;
    if (!current || !event.currentTarget.contains(current)) return;
    const radios = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute("aria-disabled") !== "true",
    );
    const at = radios.indexOf(current);
    if (at < 0 || radios.length === 0) return;
    let next = at;
    if (key === "ArrowRight" || key === "ArrowDown") next = (at + 1) % radios.length;
    else if (key === "ArrowLeft" || key === "ArrowUp") next = (at - 1 + radios.length) % radios.length;
    else if (key === "Home") next = 0;
    else next = radios.length - 1;
    event.preventDefault();
    const target = radios[next];
    target.focus();
    if (selectOnMove && target.getAttribute("aria-checked") !== "true") target.click();
  }, [selectOnMove]);

  return {
    /** Spread on the group element. */
    group: { role: "radiogroup" as const, onKeyDown },
    /** Spread on radio number `index` (its position in the group). */
    item: (index: number) => ({
      role: "radio" as const,
      "aria-checked": index === checkedIndex,
      tabIndex: index === checkedIndex || (checkedIndex < 0 && index === 0) ? 0 : -1,
    }),
  };
}
