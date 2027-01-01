"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Presence } from "@/components/ui/Presence";
import { ToastIcon, useToastWrapped } from "@/components/ui/ToastParts";
import { announce } from "@/lib/announcer";
import { UNDO_TOAST_MS } from "@/lib/confirmInPlace";

/** After a hover or focus hold, the countdown never restarts with less than this left. */
const UNDO_RESUME_MIN_MS = 3000;

import "./ui.css";

/**
 * The low-stakes alternative to ConfirmInPlace: do the removal in the UI at
 * once, show "Removed X. Undo" for a few seconds, and only then commit it.
 * Use for things that are trivial to put back (a GM target, a trade asset).
 */
export function UndoToast({ message, onUndo, onDone, durationMs = UNDO_TOAST_MS }: { message: string; onUndo: () => void; onDone: () => void; durationMs?: number }) {
  const doneRef = useRef(onDone);
  const undoRef = useRef(onUndo);
  const textRef = useRef<HTMLSpanElement>(null);
  const wrapped = useToastWrapped(textRef, message);
  useEffect(() => {
    doneRef.current = onDone;
    undoRef.current = onUndo;
  }, [onDone, onUndo]);

  // The countdown is paused while the pointer is over the toast or focus is inside it, and starts again (never shorter than
  // UNDO_RESUME_MIN_MS) when both have left. Only the timer pauses: the removal is still committed when it ends, and leaving the
  // page still flushes it (useUndoableRemoval), so an undo window never loses a removal.
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const remainingRef = useRef(durationMs);
  const holdsRef = useRef({ hover: false, focus: false });
  const clear = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);
  const start = useCallback(
    (ms: number) => {
      clear();
      remainingRef.current = ms;
      startedAtRef.current = Date.now();
      timerRef.current = window.setTimeout(() => doneRef.current(), ms);
    },
    [clear],
  );
  const hold = useCallback(
    (kind: "hover" | "focus", on: boolean) => {
      const holds = holdsRef.current;
      const wasHeld = holds.hover || holds.focus;
      holds[kind] = on;
      const isHeld = holds.hover || holds.focus;
      if (isHeld && !wasHeld) {
        if (timerRef.current === null) return;
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
        clear();
      } else if (!isHeld && wasHeld) {
        start(Math.max(remainingRef.current, UNDO_RESUME_MIN_MS));
      }
    },
    [clear, start],
  );
  useEffect(() => {
    start(durationMs);
    return clear;
  }, [durationMs, start, clear]);

  // The toast sits at the end of the page, so a keyboard user could not Tab to Undo before it goes: Command/Control+Z (outside a
  // text field, where it keeps its own meaning) presses it, and the announcement says so.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "z" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return;
      event.preventDefault();
      undoRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    announce(`${message}. Undo is available. Press Control Z or Command Z to undo.`);
  }, [message]);

  return (
    <div
      className="ui-toast"
      data-wrapped={wrapped || undefined}
      onPointerEnter={() => hold("hover", true)}
      onPointerLeave={() => hold("hover", false)}
      onFocus={() => hold("focus", true)}
      onBlur={() => hold("focus", false)}
    >
      <ToastIcon tone="success" />
      <span ref={textRef} className="ui-toast-text">{message}</span>
      <button type="button" className="ui-toast-undo" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

/**
 * Where a toast lives: a fixed, centred slot above the bottom chrome that every toast rises into and fades out of
 * (components/ui/Presence.tsx), so a toast never pops in or vanishes between frames. Children are kept on screen during
 * the exit, so pass the toast while it is showing and nothing after.
 */
export function ToastSlot({ show, children }: { show: boolean; children?: ReactNode }) {
  return (
    <Presence show={show} variant="rise" appear className="ui-toast-slot" testId="toast-slot">
      {children}
    </Presence>
  );
}

/**
 * Deferred-commit removal. `schedule(item)` hides it (call your own
 * optimistic state update first), shows the toast and, when the toast
 * expires, runs `commit(item)`. Undo calls `restore(item)` instead. A newer
 * removal commits the previous one right away; leaving the page flushes it,
 * so an undo window never loses a removal.
 */
export function useUndoableRemoval<T>({
  message,
  commit,
  restore,
  durationMs = UNDO_TOAST_MS,
}: {
  message: (item: T) => string;
  commit: (item: T) => void | Promise<void>;
  restore: (item: T) => void;
  durationMs?: number;
}): { schedule: (item: T) => void; toast: ReactNode } {
  const [pending, setPending] = useState<{ item: T; seq: number } | null>(null);
  const seqRef = useRef(0);
  const pendingRef = useRef<T | null>(null);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  const flush = useCallback(() => {
    const item = pendingRef.current;
    pendingRef.current = null;
    if (item !== null) void commitRef.current(item);
  }, []);

  useEffect(() => flush, [flush]); // leaving the page commits

  const schedule = useCallback(
    (item: T) => {
      flush();
      pendingRef.current = item;
      seqRef.current += 1;
      setPending({ item, seq: seqRef.current });
    },
    [flush],
  );

  const toast = (
    <ToastSlot show={pending !== null}>
      {pending !== null ? (
      <UndoToast
        key={pending.seq}
        message={message(pending.item)}
        durationMs={durationMs}
        onUndo={() => {
          const item = pendingRef.current;
          pendingRef.current = null;
          setPending(null);
          if (item !== null) restore(item);
        }}
        onDone={() => {
          flush();
          setPending(null);
        }}
      />
      ) : null}
    </ToastSlot>
  );

  return { schedule, toast };
}
