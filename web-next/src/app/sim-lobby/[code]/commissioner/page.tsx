"use client";

import { useParams } from "next/navigation";

import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyCommissioner } from "@/components/SimCommissioner";
import { lobbyNormalizeCode } from "@/lib/simLobby";

export default function SimLobbyCommissionerPage() {
  const params = useParams<{ code: string }>();
  return (
    <SimLobbyGate>
      <SimLobbyCommissioner code={lobbyNormalizeCode(decodeURIComponent(params.code))} />
    </SimLobbyGate>
  );
}
