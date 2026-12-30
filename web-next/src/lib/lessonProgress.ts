/**
 * Saving a lesson's progress, one rule for the app and the site (byte-identical twin): the first pick saves it, a save that
 * failed is tried again on the next pick, a save in flight or already done is never sent twice, and a failure is reported so the
 * screen can say the lesson may not show as done.
 */
export const LESSON_SAVE_FAILED = "Your progress did not save. You can keep going; this lesson may not show as done.";

export interface LessonSaver {
  /** Call on every pick: sends the save when it has not gone through yet. */
  onPick: () => void;
}

export function createLessonSaver(save: () => Promise<unknown>, onFailedChange: (failed: boolean) => void): LessonSaver {
  let saved = false;
  let inFlight = false;
  return {
    onPick() {
      if (saved || inFlight) return;
      inFlight = true;
      onFailedChange(false);
      save().then(
        () => {
          saved = true;
          inFlight = false;
        },
        () => {
          inFlight = false;
          onFailedChange(true);
        },
      );
    },
  };
}
