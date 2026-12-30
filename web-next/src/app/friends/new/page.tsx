"use client";

import { FriendLeagueCreate } from "@/components/friends/FriendLeagueCreate";
import { SimLobbyGate } from "@/components/SimLobbyGate";

export default function NewFriendLeaguePage() {
  return (
    <SimLobbyGate>
      <FriendLeagueCreate />
    </SimLobbyGate>
  );
}
