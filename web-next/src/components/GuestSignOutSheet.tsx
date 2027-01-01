"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { SignInForm } from "@/components/SignInForm";
import { Sheet } from "@/components/ui/Sheet";
import { GUEST_SIGN_IN_EXISTING, GUEST_SIGN_OUT } from "@/lib/guestSignOutCopy";
import { rememberReturnPath } from "@/lib/landingEntry";

/** Keep a guest's leagues: the shared sign-in form, which turns the guest into a real account in place. Google and Apple leave the page, so the way back is remembered. */
export function GuestCreateAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <Sheet open onClose={onClose} title="Create a free account" description="Your leagues and settings stay with you." size="sm" testId="guest-create-account">
      <SignInForm embedded onSignedIn={onClose} />
    </Sheet>
  );
}

/**
 * Leaving guest mode, asked properly: a guest has no email or password, so signing out loses their leagues for good. The way to keep them comes
 * first. `reason` is what they pressed: "Sign out", or "Sign in to an existing account". Same words as the app (lib/guestSignOutCopy.ts).
 */
export function GuestSignOutSheet({
  open,
  reason = "sign-out",
  onClose,
  onLeave,
}: {
  open: boolean;
  reason?: "sign-out" | "existing";
  onClose: () => void;
  onLeave: () => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const copy = reason === "existing" ? GUEST_SIGN_IN_EXISTING : GUEST_SIGN_OUT;
  if (!open) return null;
  if (creating)
    return (
      <GuestCreateAccountSheet
        open
        onClose={() => {
          setCreating(false);
          onClose();
        }}
      />
    );
  return (
    <Sheet open onClose={onClose} title={copy.title} description={copy.message} size="sm" testId="guest-sign-out">
      <div className="flex flex-col gap-3">
        <Button
          fullWidth
          onClick={() => {
            rememberReturnPath();
            setCreating(true);
          }}
        >
          Create a free account
        </Button>
        <Button
          fullWidth
          variant="danger"
          loading={leaving}
          onClick={() => {
            setLeaving(true);
            void onLeave().finally(() => setLeaving(false));
          }}
        >
          {copy.confirm}
        </Button>
        <Button fullWidth variant="ghost" onClick={onClose}>
          {copy.cancel}
        </Button>
      </div>
    </Sheet>
  );
}
