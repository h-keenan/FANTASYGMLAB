"use client";

import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { api } from "@/lib/api";
import { HOME_PATH } from "@/lib/retiredRoutes";
import { useRouter } from "@/lib/useAppRouter";

/**
 * The way out of a league Sleeper says no longer exists: the same removal as Account and Home, confirmed in place. Nothing is
 * removed until the person confirms; after it goes they land on Home. App twin: the same action in components/NotReadyState.tsx.
 */
export function RemoveLeagueAction({ leagueId }: { leagueId: string }) {
  const router = useRouter();
  return (
    <ConfirmInPlace
      variant="button"
      mode="sheet"
      keepLabel="Keep it"
      label="Remove this league"
      prompt="Remove this league?"
      confirmLabel="Remove"
      buttonVariant="secondary"
      errorText="Could not remove it. Try again."
      testId="remove-deleted-league"
      onConfirm={async () => {
        const result = await api.removeSavedLeague(leagueId);
        if (!result.ok) return false;
        router.push(HOME_PATH);
        return true;
      }}
    />
  );
}
