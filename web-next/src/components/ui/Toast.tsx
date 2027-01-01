"use client";

import { useEffect } from "react";

import { announce } from "@/lib/announcer";

import "./ui.css";

export { ToastSlot, UndoToast } from "@/components/ui/UndoToast";

/**
 * THE notice toast (Apple dark look; twin of mobile/src/components/NoticeToast.tsx). One short line, solid card, announced
 * politely (through the shared announcer in the root layout, because a toast mounts already filled and a live region that
 * appears with its text is often skipped; the toast itself is not a live region, so nothing is spoken twice); an error keeps a danger edge and a success a green one, nothing else changes. Render it inside `ToastSlot` so it
 * rises above the bottom bar and fades out. For "Removed X. Undo" use UndoToast.
 */
export function Toast({ message, tone = "info" }: { message: string; tone?: "info" | "success" | "error" }) {
  useEffect(() => {
    announce(message, tone === "error" ? "assertive" : "polite");
  }, [message, tone]);
  return (
    <div className="ui-toast" data-tone={tone} data-testid="notice-toast">
      <span className="ui-toast-text">{message}</span>
    </div>
  );
}
