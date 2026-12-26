"use client";

import { useParams } from "next/navigation";

import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyDetail } from "@/components/SimLobbyContent";
import { lobbyNormalizeCode } from "@/lib/simLobby";

// The share link (lib/simLobby lobbyJoinLink) lands here: the same lobby view as /sim-lobby/<code>.
export default function JoinLobbyPage() {
  const params = useParams<{ code: string }>();
  return (
    <SimLobbyGate>
      <SimLobbyDetail code={lobbyNormalizeCode(decodeURIComponent(params.code))} />
    </SimLobbyGate>
  );
}
