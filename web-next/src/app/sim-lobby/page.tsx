"use client";

import { SimLobbyGate } from "@/components/SimLobbyGate";
import { SimLobbyHub } from "@/components/SimLobbyContent";

export default function SimLobbyPage() {
  return (
    <SimLobbyGate>
      <SimLobbyHub />
    </SimLobbyGate>
  );
}
