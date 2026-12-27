"use client";

import "./ui.css";

export { ToastSlot, UndoToast } from "@/components/ui/UndoToast";

/**
 * THE notice toast (Apple dark look; twin of mobile/src/components/NoticeToast.tsx). One short line, solid card, announced
 * politely; an error keeps a danger edge and a success a green one, nothing else changes. Render it inside `ToastSlot` so it
 * rises above the bottom bar and fades out. For "Removed X. Undo" use UndoToast.
 */
export function Toast({ message, tone = "info" }: { message: string; tone?: "info" | "success" | "error" }) {
  return (
    <div className="ui-toast" role={tone === "error" ? "alert" : "status"} aria-live="polite" data-tone={tone} data-testid="notice-toast">
      <span className="ui-toast-text">{message}</span>
    </div>
  );
}
