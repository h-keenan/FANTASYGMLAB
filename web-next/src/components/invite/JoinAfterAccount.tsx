"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { InviteSkeleton } from "@/components/invite/SimInvite";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { lobbyReasonMessage } from "@/lib/simLobby";
import { INVITE_COPY, inviteTeamName } from "@/lib/simInvite";
import { forgetJoinIntent, joinIntentFor } from "@/lib/simJoinIntent";

/**
 * A person who pressed "Create free account and join" (or "I already have an account") on the invite page and is signed in now: join the
 * league ONCE, because they asked to, with the username step first when usernames are on. The ask is forgotten before the request goes, so a
 * refresh, a second tab or a failed join never repeats it; on a failure the lobby page opens with the reason and its own Join league button.
 * Someone who just opens a link while signed in has no ask stored and is never joined without tapping.
 */
export function JoinAfterAccount({ code, children }: { code: string; children: ReactNode }) {
  const requireUsername = useRequireUsername();
  // Read once, when the page first draws signed in (never on the server: this only mounts after the session is known).
  const [asked] = useState(() => joinIntentFor(code));
  const [phase, setPhase] = useState<"joining" | "done">(asked ? "joining" : "done");
  const [note, setNote] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!asked || started.current) return;
    started.current = true;
    forgetJoinIntent();
    void (async () => {
      try {
        const gated = await requireUsername(async () => {
          const me = await api.getMyUsername().catch(() => null);
          return api.joinSimLobby(code, inviteTeamName(me?.username));
        }, "Save and join");
        if (!gated.ran) setNote(INVITE_COPY.joinFailed);
        else if (gated.value && !gated.value.ok && gated.value.reason !== "already_joined") setNote(`${INVITE_COPY.joinFailed} ${lobbyReasonMessage(gated.value.reason)}`);
      } catch {
        setNote(INVITE_COPY.joinFailed);
      }
      setPhase("done");
    })();
  }, [asked, code, requireUsername]);

  if (phase !== "done") return <InviteSkeleton />;
  return (
    <>
      {note ? <p role="alert" className="page-shell pb-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{note}</p> : null}
      {children}
    </>
  );
}
