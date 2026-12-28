"use client";

import { useParams } from "next/navigation";

import { FriendLeagueHome } from "@/components/friends/FriendLeagueHome";
import { SimLobbyGate } from "@/components/SimLobbyGate";
import { friendNormalizeCode } from "@/lib/friendLeagues";

export default function FriendLeaguePage() {
  const params = useParams<{ code: string }>();
  return (
    <SimLobbyGate>
      <FriendLeagueHome code={friendNormalizeCode(decodeURIComponent(params.code))} />
    </SimLobbyGate>
  );
}
