"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { Surface } from "@/components/ui/kit";
import { UsernamePopup } from "@/components/UsernamePopup";
import { api } from "@/lib/api";
import { useSettleSource } from "@/lib/useSettle";
import { USERNAME_BUTTONS, USERNAME_COPY, nextChangeText, usernameLabel, type UsernameMe } from "@/lib/simUsername";

/**
 * Your username on your profile: "@name" with Change, or "Pick a username" when you have none, in the same popup (button "Save"), and when it can
 * be changed next. Shows nothing at all for a guest (a username needs an account), while the feature is off or the service is down. Twin: mobile/src/components/UsernameProfileRow.tsx.
 */
export function UsernameProfileRow({ guest = false }: { guest?: boolean }) {
  const [me, setMe] = useState<UsernameMe | null>(null);
  const [open, setOpen] = useState(false);
  const [answered, setAnswered] = useState(false);
  useSettleSource(answered);
  useEffect(() => {
    let live = true;
    api.getMyUsername().then(
      (m) => live && (setMe(m), setAnswered(true)),
      () => live && setAnswered(true),
    );
    return () => {
      live = false;
    };
  }, []);
  if (!me || guest) return null;
  const name = me.hidden ? "" : me.username || "";
  const wait = nextChangeText(me);
  return (
    <Surface padding="md" className="mt-2 flex flex-col gap-1" testId="username-row">
      <div className="flex min-h-11 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" data-testid="username-current">
          {name ? usernameLabel(name) : me.hidden ? USERNAME_COPY.hiddenNote : USERNAME_COPY.none}
        </span>
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)} disabled={Boolean(name) && me.can_change === false}>
          {name ? USERNAME_COPY.profileChange : USERNAME_COPY.profilePick}
        </Button>
      </div>
      {name && wait ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{wait}</p> : null}
      <UsernamePopup
        open={open}
        buttonLabel={USERNAME_BUTTONS.save}
        current={me}
        onDone={(saved, next) => {
          setOpen(false);
          if (saved && next) setMe(next);
        }}
      />
    </Surface>
  );
}
