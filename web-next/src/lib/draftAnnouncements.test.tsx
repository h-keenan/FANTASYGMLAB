import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAnnouncerForTests, subscribeAnnouncer } from "@/lib/announcer";
import {
  clockWarningCrossed,
  draftPicksMessage,
  ON_CLOCK_MESSAGE,
  PICK_BATCH_MS,
  useDraftAnnouncements,
  type DraftAnnouncePick,
} from "@/lib/draftAnnouncements";

const pick = (n: number, team = "t1", name = `Player ${n}`): DraftAnnouncePick => ({ pick_no: n, team_id: team, player: { name } });
const teamName = (id: string) => `Team ${id}`;

describe("draft announcement text", () => {
  it("says one pick plainly and batches a run", () => {
    expect(draftPicksMessage([pick(4)], teamName)).toBe("Pick 4: Team t1 took Player 4.");
    expect(draftPicksMessage([pick(4), pick(5, "t2")], teamName)).toBe("Pick 4: Team t1 took Player 4. Pick 5: Team t2 took Player 5.");
    expect(draftPicksMessage([pick(1), pick(2), pick(3), pick(4), pick(5)], teamName)).toBe("5 picks made. Latest: Pick 5: Team t1 took Player 5.");
  });

  it("finds the 30 and 10 second marks only when counting down across them", () => {
    expect(clockWarningCrossed(31, 30)).toBe(30);
    expect(clockWarningCrossed(30, 29)).toBeNull();
    expect(clockWarningCrossed(11, 10)).toBe(10);
    expect(clockWarningCrossed(40, 5)).toBe(10);
    expect(clockWarningCrossed(null, 20)).toBeNull();
    expect(clockWarningCrossed(1, 0)).toBeNull();
  });
});

type Props = { ready: boolean; picks: DraftAnnouncePick[]; onClock: boolean; secondsLeft: number | null };
function Probe(props: Props) {
  useDraftAnnouncements({ ...props, teamName });
  return null;
}

describe("useDraftAnnouncements", () => {
  let heard: Array<[string, string]>;
  let off: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    resetAnnouncerForTests();
    heard = [];
    off = subscribeAnnouncer((p, m) => heard.push([p, m.text]));
  });
  afterEach(() => {
    off();
    vi.useRealTimers();
  });
  const base: Props = { ready: true, picks: [pick(1), pick(2)], onClock: false, secondsLeft: null };

  it("says nothing for what was already in the room when it opened", () => {
    render(<Probe {...base} onClock />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(heard).toEqual([]);
  });

  it("speaks each new pick once and batches quick AI picks into one message", () => {
    const { rerender } = render(<Probe {...base} />);
    rerender(<Probe {...base} picks={[...base.picks, pick(3)]} />);
    rerender(<Probe {...base} picks={[...base.picks, pick(3), pick(4, "t2"), pick(5, "t3")]} />);
    rerender(<Probe {...base} picks={[...base.picks, pick(3), pick(4, "t2"), pick(5, "t3")]} />);
    expect(heard).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(PICK_BATCH_MS + 10);
    });
    expect(heard).toEqual([["polite", "Pick 3: Team t1 took Player 3. Pick 4: Team t2 took Player 4. Pick 5: Team t3 took Player 5."]]);
    // a re-render with the same picks says nothing more
    rerender(<Probe {...base} picks={[...base.picks, pick(3), pick(4, "t2"), pick(5, "t3")]} />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(heard).toHaveLength(1);
  });

  it("says once when it becomes your turn, not while it stays your turn", () => {
    const { rerender } = render(<Probe {...base} />);
    rerender(<Probe {...base} onClock secondsLeft={60} />);
    rerender(<Probe {...base} onClock secondsLeft={59} />);
    expect(heard).toEqual([["polite", ON_CLOCK_MESSAGE]]);
  });

  it("warns at 30 and 10 seconds on your own clock only, once each, never per tick", () => {
    const { rerender } = render(<Probe {...base} onClock secondsLeft={45} />);
    heard.length = 0;
    for (let s = 44; s >= 0; s -= 1) rerender(<Probe {...base} onClock secondsLeft={s} />);
    expect(heard).toEqual([
      ["polite", "30 seconds left on your pick."],
      ["assertive", "10 seconds left on your pick."],
    ]);
  });

  it("says nothing about the clock when it is somebody else's turn", () => {
    const { rerender } = render(<Probe {...base} secondsLeft={45} />);
    for (let s = 44; s >= 0; s -= 1) rerender(<Probe {...base} secondsLeft={s} />);
    expect(heard).toEqual([]);
  });

  it("treats what is there when the room becomes ready as old", () => {
    const { rerender } = render(<Probe {...base} ready={false} picks={[]} />);
    rerender(<Probe {...base} ready picks={[pick(1), pick(2), pick(3)]} onClock />);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(heard).toEqual([]);
  });
});
