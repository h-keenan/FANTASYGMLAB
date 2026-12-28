"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/Button";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { trackSwitchAccepted, trackSwitchDismissed, trackSwitchOffered } from "@/lib/beginnerAnalytics";
import { SWITCH_PROMPT, showsSwitchPrompt } from "@/lib/beginnerBridge";
import { readSwitchOffer, settleSwitchOffer } from "@/lib/bridgeOfferWeb";

const subscribeNothing = () => () => undefined;
// A string, so React sees the same value until the stored offer actually changes.
const offerSnapshot = (): string => JSON.stringify(readSwitchOffer());
const serverSnapshot = (): string => "";

/**
 * "Switch to the full tools?": ONE short prompt on Today, shown once after a beginner connects a real league
 * (lib/importAnalytics.ts leaves the offer). "Switch" sets experience_level to advanced through the existing setter; nothing
 * ever switches silently. "Not now" is remembered, so it is not asked again. An advanced or unanswered account never sees it.
 * Mobile twin: components/SwitchToFullToolsPrompt.tsx.
 */
export function SwitchToFullToolsPrompt() {
  const { level, setLevel } = useExperienceLevel();
  const [failed, setFailed] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [now] = useState(() => Date.now());
  // Storage does not exist on the server, so it is read through a store: the server snapshot is "nothing to offer".
  const raw = useSyncExternalStore(subscribeNothing, offerSnapshot, serverSnapshot);
  const offer = raw ? (JSON.parse(raw) as { stamp: string | null; dismissed: boolean }) : null;
  const visible = !answered && offer !== null && showsSwitchPrompt(level, offer.stamp, offer.dismissed, now);
  useEffect(() => {
    if (visible && level) trackSwitchOffered(level);
  }, [visible, level]);
  if (!visible || !level) return null;

  const accept = async () => {
    setFailed(false);
    try {
      await setLevel("advanced");
      trackSwitchAccepted(level);
      settleSwitchOffer(false);
      setAnswered(true);
    } catch {
      // The save failed and the level was restored: keep the prompt so the user can try again.
      setFailed(true);
    }
  };
  const dismiss = () => {
    trackSwitchDismissed(level);
    settleSwitchOffer(true);
    setAnswered(true);
  };

  return (
    <section className="glass-surface flex flex-col gap-2 p-4" aria-label={SWITCH_PROMPT.title} data-testid="switch-prompt" style={{ boxShadow: "inset 0 0 0 1px color-mix(in srgb, var(--color-accent) 40%, transparent)" }}>
      <h2 className="m-0 text-title-sm font-extrabold">{SWITCH_PROMPT.title}</h2>
      <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {SWITCH_PROMPT.body}
      </p>
      {failed ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
          Could not save that. Try again.
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button variant="primary" onClick={accept} data-testid="switch-accept">
          {SWITCH_PROMPT.accept}
        </Button>
        <Button variant="secondary" onClick={dismiss} data-testid="switch-dismiss">
          {SWITCH_PROMPT.dismiss}
        </Button>
      </div>
    </section>
  );
}
