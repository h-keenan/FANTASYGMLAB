"use client";

import { useParams } from "next/navigation";

import { FriendInvite } from "@/components/friends/FriendInvite";
import { InviteSkeleton, SimInviteSignedOut } from "@/components/invite/SimInvite";
import { JoinAfterAccount } from "@/components/invite/JoinAfterAccount";
import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyDetail } from "@/components/SimLobbyContent";
import { useAuth } from "@/context/AuthContext";
import { lobbyNormalizeCode } from "@/lib/simLobby";
import { isRealCode } from "@/lib/simReal";

// The share link lands here. Signed out: the invite card (league, who saved the seat, seats, what FantasyDesk is) and the account step, which
// brings the person back here and joins them once. Signed in: a friends league code shows the friend invite view; every other code is an
// ordinary Fantasy Sim lobby and renders the same lobby view as /sim-lobby/<code>, exactly as before (a join only ever follows a tap).
export default function JoinLobbyPage() {
  const params = useParams<{ code: string }>();
  const code = lobbyNormalizeCode(decodeURIComponent(params.code));
  const { session, loading } = useAuth();
  if (loading) return <InviteSkeleton />;
  // A real NFL league has no signed-out preview: its link goes straight to the lobby page, which asks to sign in first and comes back here.
  if (isRealCode(code)) return <SimLobbyGate><SimLobbyDetail code={code} /></SimLobbyGate>;
  if (!session) return <SimInviteSignedOut code={code} />;
  return (
    <FriendInvite
      code={code}
      fallback={
        <SimLobbyGate>
          <JoinAfterAccount code={code}>
            <SimLobbyDetail code={code} />
          </JoinAfterAccount>
        </SimLobbyGate>
      }
    />
  );
}
