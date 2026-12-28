"use client";

import { Button } from "@/components/Button";
import { Sheet } from "@/components/ui/Sheet";

/**
 * THE confirm dialog (Apple dark look; twin of mobile's `useDialog().confirm`). A small centred dialog on the shared
 * Sheet (so it joins the one-pop-up-at-a-time stack, traps focus and closes on Escape or the scrim) with a short question
 * and two buttons. `destructive` paints the confirm button red, only for deleting or signing out. Prefer ConfirmInPlace
 * when the control can confirm where it stands.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Sheet
      className="ui-confirm-dialog"
      open={open}
      onClose={onCancel}
      title={title}
      description={message}
      size="sm"
      testId="confirm-dialog"
      footer={
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? "danger" : "primary"} className="flex-1" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      {null}
    </Sheet>
  );
}
