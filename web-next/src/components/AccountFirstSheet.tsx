"use client";

import { useEffect } from "react";

import { SignInForm } from "@/components/SignInForm";
import { Sheet } from "@/components/ui/Sheet";
import { rememberReturnPath } from "@/lib/landingEntry";
import { ACCOUNT_FIRST_COPY } from "@/lib/simUsername";

/**
 * The step before the username for a guest or a signed-out visitor: the shared sign-in form (email, Google, Apple) in a sheet. It closes by
 * itself once the person has an account (UsernameGateContext). Google and Apple leave the page, so the way back is remembered first.
 * The app's twin is GuestCreateAccountModal.
 */
export function AccountFirstSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (open) rememberReturnPath();
  }, [open]);
  if (!open) return null;
  return (
    <Sheet open onClose={onClose} title={ACCOUNT_FIRST_COPY.title} description={ACCOUNT_FIRST_COPY.line} size="sm" testId="account-first">
      <SignInForm embedded onSignedIn={() => undefined} />
    </Sheet>
  );
}
