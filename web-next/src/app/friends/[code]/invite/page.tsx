"use client";

import { useParams } from "next/navigation";

import { FriendLeagueInvite } from "@/components/friends/FriendLeagueInvite";
import { SimLobbyGate } from "@/components/SimLobbyGate";
import { friendNormalizeCode } from "@/lib/friendLeagues";

export default function FriendLeagueInvitePage() {
  const params = useParams<{ code: string }>();
  return (
    <SimLobbyGate>
      <FriendLeagueInvite code={friendNormalizeCode(decodeURIComponent(params.code))} />
    </SimLobbyGate>
  );
}
