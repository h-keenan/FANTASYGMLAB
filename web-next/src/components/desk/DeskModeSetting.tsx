"use client";

import { useState } from "react";

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { isBeginnerMode } from "@/lib/desk";

/** The Desk mode: one row that switches the Beginner Desk and the Advanced Desk at once (tabs included). It is the same account
 * preference as Explanations below (experience level): beginner and new_to_fantasy give the Beginner Desk, advanced or unset the
 * Advanced one. Nothing is lost on a switch: every feature stays in More. */
export function DeskModeSetting() {
  const { level, setLevel } = useExperienceLevel();
  const [error, setError] = useState<string | null>(null);
  const beginner = isBeginnerMode(level);
  const pick = (next: boolean) => {
    if (next === beginner) return;
    setError(null);
    setLevel(next ? "beginner" : "advanced").catch(() => setError("Couldn't save this setting. Try again."));
  };
  return (
    <div className="flex flex-col gap-2" data-testid="desk-mode-setting">
      <span id="account-desk-mode-label" className="text-sm font-semibold">
        Desk
      </span>
      <SegmentedControl
        ariaLabel="Desk"
        active={beginner ? "beginner" : "advanced"}
        onChange={(v) => pick(v === "beginner")}
        options={[
          { key: "beginner", label: "Beginner" },
          { key: "advanced", label: "Advanced" },
        ]}
      />
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Beginner is simpler words and fewer things. Advanced shows every league and lets you choose what shows on your Desk.
      </span>
      {error ? (
        <span role="alert" className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

