"use client";

import { useParams } from "next/navigation";

import { FriendInvite } from "@/components/friends/FriendInvite";
import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyDetail } from "@/components/SimLobbyContent";
import { lobbyNormalizeCode } from "@/lib/simLobby";

// The share link lands here. A friends league code shows the friend invite view (works signed out); every other code is an
// ordinary Fantasy Sim lobby and renders the same lobby view as /sim-lobby/<code>, exactly as before.
export default function JoinLobbyPage() {
  const params = useParams<{ code: string }>();
  const code = lobbyNormalizeCode(decodeURIComponent(params.code));
  return (
    <FriendInvite
      code={code}
      fallback={
        <SimLobbyGate>
          <SimLobbyDetail code={code} />
        </SimLobbyGate>
      }
    />
  );
}
