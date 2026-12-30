"use client";

import { useParams } from "next/navigation";

import { EmptyState } from "@/components/EmptyState";
import { ButtonLink } from "@/components/Button";
import { SimGauntletNight } from "@/components/SimGauntletNight";
import { SimLeaguesGate } from "@/components/SimLeaguesGate";
import { GAUNTLET_BACK, GAUNTLET_PATH, parseNight } from "@/lib/simGauntlet";

export default function Page() {
  const params = useParams<{ night: string }>();
  const night = parseNight(params.night);
  return (
    <SimLeaguesGate label="The Gauntlet" heading="Sign in to play The Gauntlet" note="Your entry and place follow your account.">
      {night === null ? (
        <main className="page-shell page-shell-desk flex flex-col gap-4">
          <EmptyState title="That night does not exist" subtitle="There are three knockout nights: 1, 2 and 3." centered>
            <ButtonLink href={GAUNTLET_PATH} variant="secondary">{GAUNTLET_BACK}</ButtonLink>
          </EmptyState>
        </main>
      ) : (
        <SimGauntletNight night={night} />
      )}
    </SimLeaguesGate>
  );
}
