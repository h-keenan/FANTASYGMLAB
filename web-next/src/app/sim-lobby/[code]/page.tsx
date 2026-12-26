"use client";

import { useParams } from "next/navigation";

import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyDetail } from "@/components/SimLobbyContent";
import { lobbyNormalizeCode } from "@/lib/simLobby";

export default function SimLobbyCodePage() {
  const params = useParams<{ code: string }>();
  return (
    <SimLobbyGate>
      <SimLobbyDetail code={lobbyNormalizeCode(decodeURIComponent(params.code))} />
    </SimLobbyGate>
  );
}
