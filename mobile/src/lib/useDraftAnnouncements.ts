import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

import { createDraftAnnouncer, joinDraftSpeech, type DraftAnnounceInput } from './draftAnnounce';

/** Quick AI picks and the turn change that follows them land within this window and are read as one message. */
export const DRAFT_SPEECH_BATCH_MS = 900;

/**
 * Speaks the draft room's news to a screen reader (rules in lib/draftAnnounce.ts): your turn once, each new pick once (a run
 * of quick picks as one message), and 30 and 10 seconds left on your own clock only. Runs on both platforms: the draft room has
 * no text to hang a live region on, and a polite announcement is the same call on each. Does nothing while no screen reader runs.
 */
export function useDraftAnnouncements(input: DraftAnnounceInput): void {
  const announcer = useRef(createDraftAnnouncer()).current;
  const buffer = useRef<{ picks: string[]; alerts: string[] }>({ picks: [], alerts: [] });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const picksKey = input.picks.map((p) => p.id).join(',');
  useEffect(() => {
    const speech = announcer.next(input);
    if (speech.picks.length === 0 && speech.alerts.length === 0) return;
    buffer.current.picks.push(...speech.picks);
    buffer.current.alerts.push(...speech.alerts);
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      const { picks, alerts } = buffer.current;
      buffer.current = { picks: [], alerts: [] };
      const message = joinDraftSpeech(picks, alerts);
      if (!message) return;
      AccessibilityInfo.isScreenReaderEnabled()
        .then((on) => {
          if (on) AccessibilityInfo.announceForAccessibility(message);
        })
        .catch(() => {});
    }, DRAFT_SPEECH_BATCH_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the announcer reads the whole input; it re-runs on what can change what it says
  }, [announcer, picksKey, input.onClock, input.secondsLeft, input.turnKey]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
}
