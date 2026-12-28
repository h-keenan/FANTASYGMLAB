// Twin file: web-next/src/lib/beginnerLessons.ts and mobile/src/lib/beginnerLessons.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The five beginner lessons: one component on each platform renders any of them from this data. Every number here is a fixed
// illustration and the screens label it "Example". Player names are "J. Surname"; no photos, so people show as initials.
// The lesson keys are the server's (modules/sim/friends.py LESSON_KEYS), used for /v1/sim/learn-progress.

export type LessonKey = "lineup" | "points" | "waivers" | "trades" | "week";

export const LESSON_KEYS: readonly LessonKey[] = ["lineup", "points", "waivers", "trades", "week"];

export interface LessonPlayer {
  name: string;
  /** Sleeper player id, for the photo (the initials show when it does not load). */
  id: string;
  /** "QB", "RB", "WR". */
  pos: string;
  team: string;
  note: string;
  /** Right side tag: a position chip or a status such as "Bench" or "Free". */
  tag: string;
  value?: string;
}

export interface LessonFact {
  label: string;
  value: string;
  strong?: boolean;
}

export interface LessonChoice {
  key: string;
  label: string;
  correct: boolean;
  /** Shown after the choice, whichever it is. */
  feedback: string;
}

export interface LessonExample {
  heading: string;
  /** A short group label above player rows (trades: "You give" / "You get"). */
  groups?: { label: string; players: LessonPlayer[] }[];
  players?: LessonPlayer[];
  /** One player, then label and value lines (points, waivers). */
  facts?: LessonFact[];
  footnote?: string;
  /** Trade fairness meter: 0 favors them, 0.5 fair, 1 favors you. */
  fairness?: { label: string; left: string; middle: string; right: string; at: number };
  /** Week scoreboard. */
  scoreboard?: { week: string; you: { name: string; score: string }; them: { name: string; score: string }; chance: string };
}

export interface Lesson {
  key: LessonKey;
  title: string;
  minutes: number;
  intro: string;
  example: LessonExample;
  tryIt: { question: string; choices: LessonChoice[]; hint?: string };
  /** The button after the lesson. */
  next: string;
}

export const EXAMPLE_LABEL = "Example";
export const TRY_IT_LABEL = "Try it";
export const LESSON_DONE_LABEL = "Finish lessons";
export const NEXT_LESSON_LABEL = "Next lesson";
export const NO_LESSON_ANSWER_HINT = "Pick an answer to continue.";

export const LESSONS: readonly Lesson[] = [
  {
    key: "lineup",
    title: "Your team and lineup",
    minutes: 2,
    intro: "Your lineup is the players you pick each week. Only your starters score points. Players on the bench score nothing. A bye week is a week when a player's team does not play.",
    example: {
      heading: "Example",
      players: [
        { name: "J. Allen", id: "4984", pos: "QB", team: "BUF", note: "Starter", tag: "QB" },
        { name: "J. Gibbs", id: "9221", pos: "RB", team: "DET", note: "Starter", tag: "RB" },
        { name: "P. Nacua", id: "9493", pos: "WR", team: "LAR", note: "Starter", tag: "WR" },
        { name: "C. Lamb", id: "6786", pos: "WR", team: "DAL", note: "Bye week, not playing", tag: "WR" },
        { name: "J. Jefferson", id: "6794", pos: "WR", team: "MIN", note: "On the bench", tag: "Bench" },
      ],
      footnote: "QB is quarterback, RB is running back, WR is wide receiver.",
    },
    tryIt: {
      question: "C. Lamb's team does not play this week, so he scores nothing. What do you do?",
      choices: [
        { key: "swap", label: "Start J. Jefferson instead", correct: true, feedback: "Yes. A player on a bye scores nothing, so you start the bench player who is playing." },
        { key: "keep", label: "Leave Lamb in", correct: false, feedback: "Not quite. Lamb does not play, so he would score nothing. Start J. Jefferson instead." },
      ],
    },
    next: NEXT_LESSON_LABEL,
  },
  {
    key: "points",
    title: "How points work",
    minutes: 2,
    intro: "Your players score points from what they do in their real game. In Simple rules, you get 1 point for every 10 yards and 6 points for a touchdown.",
    example: {
      heading: "Example",
      players: [{ name: "P. Nacua", id: "9493", pos: "WR", team: "LAR", note: "Last Sunday", tag: "WR" }],
      facts: [
        { label: "130 receiving yards", value: "13.0" },
        { label: "1 touchdown", value: "6.0" },
        { label: "Total for your team", value: "19.0", strong: true },
      ],
    },
    tryIt: {
      question: "A player gets 80 yards and 2 touchdowns. How many points?",
      choices: [
        { key: "20", label: "20", correct: true, feedback: "Yes. 8 points for the yards plus 12 for the touchdowns is 20." },
        { key: "14", label: "14", correct: false, feedback: "Not quite. 8 points for the yards plus 12 for the touchdowns is 20." },
        { key: "28", label: "28", correct: false, feedback: "Not quite. 8 points for the yards plus 12 for the touchdowns is 20." },
      ],
      hint: "Hint: 8 points for the yards, 12 for the touchdowns.",
    },
    next: NEXT_LESSON_LABEL,
  },
  {
    key: "waivers",
    title: "Waivers",
    minutes: 2,
    intro: "A free agent is a player nobody in your league owns. To add one you ask on waivers. Waivers are a short wait where requests are ranked, so no one wins just by being fast.",
    example: {
      heading: "Example",
      players: [{ name: "J. Warren", id: "8228", pos: "RB", team: "PIT", note: "Free agent", tag: "Free" }],
      facts: [
        { label: "Your request", value: "Add J. Warren" },
        { label: "Your place in line", value: "4th" },
        { label: "Who goes first", value: "Worst record" },
      ],
      footnote: "If Dan and Maya ask too, the team with the worse record gets him first.",
    },
    tryIt: {
      question: "Two friends ask for the same player. Who gets him?",
      choices: [
        { key: "worst", label: "The team with the worst record", correct: true, feedback: "Yes. The team with the worst record goes first, so being fast does not matter." },
        { key: "first", label: "Whoever asked first", correct: false, feedback: "Not quite. Waivers are ranked, and the team with the worst record goes first." },
      ],
    },
    next: NEXT_LESSON_LABEL,
  },
  {
    key: "trades",
    title: "Trades",
    minutes: 3,
    intro: "A trade swaps players with a friend. Both of you must say yes. We show a fairness meter so you can see if both sides gain.",
    example: {
      heading: "Example trade with Dan",
      groups: [
        {
          label: "You give",
          players: [
            { name: "C. Lamb", id: "6786", pos: "WR", team: "DAL", note: "", tag: "", value: "76" },
            { name: "R. Rice", id: "10229", pos: "WR", team: "KC", note: "", tag: "", value: "74" },
          ],
        },
        { label: "You get", players: [{ name: "J. Gibbs", id: "9221", pos: "RB", team: "DET", note: "", tag: "", value: "88" }] },
      ],
      footnote: "The number is our 0 to 100 rating of each player. Don't just add them up: one star is often worth more than two good players, because you can only start so many.",
      fairness: { label: "Fair, a bit in Dan's favor", left: "Favors Dan", middle: "Fair", right: "Favors you", at: 0.42 },
    },
    tryIt: {
      question: "Would you say yes to this trade?",
      choices: [
        { key: "yes", label: "Yes", correct: true, feedback: "A fair answer. It leans a little to Dan, but you have 4 receivers and only 1 running back, so you each fill a gap." },
        { key: "no", label: "No", correct: true, feedback: "A fair answer too. It leans a little to Dan, so you could ask for a bit more. There is no wrong answer here." },
      ],
    },
    next: NEXT_LESSON_LABEL,
  },
  {
    key: "week",
    title: "Playing a week against a friend",
    minutes: 2,
    intro: "Each week you play one friend. Both lineups score points from real games, and the higher total wins. Set your lineup before Sunday, because it locks when games start.",
    example: {
      heading: "Example",
      scoreboard: { week: "Week 3", you: { name: "You", score: "98.7" }, them: { name: "Dan's Team", score: "95.1" }, chance: "58%" },
    },
    tryIt: {
      question: "You have 98.7 and Dan has 95.1. Who wins the week?",
      choices: [
        { key: "you", label: "You", correct: true, feedback: "Yes. 98.7 is higher than 95.1, so you win the week." },
        { key: "dan", label: "Dan", correct: false, feedback: "Not quite. 98.7 is higher than 95.1, so you win the week." },
      ],
    },
    next: LESSON_DONE_LABEL,
  },
];

export function lessonByKey(key: string | null | undefined): Lesson | null {
  return LESSONS.find((l) => l.key === key) ?? null;
}

export function lessonIndex(key: string): number {
  return LESSONS.findIndex((l) => l.key === key);
}

export function lessonAnchor(key: string): string {
  return `Lesson ${lessonIndex(key) + 1} of ${LESSONS.length}`;
}

/** The lesson after this one, or null after the last. */
export function nextLessonKey(key: string): LessonKey | null {
  const i = lessonIndex(key);
  return i >= 0 && i < LESSONS.length - 1 ? LESSONS[i + 1].key : null;
}

/** What picking a choice means: its feedback and whether it was the answer. Null for an unknown choice. */
export function lessonAnswer(lesson: Lesson, choiceKey: string): { correct: boolean; feedback: string } | null {
  const choice = lesson.tryIt.choices.find((c) => c.key === choiceKey);
  return choice ? { correct: choice.correct, feedback: choice.feedback } : null;
}

export function lessonsDoneLine(done: readonly string[]): string {
  const n = LESSON_KEYS.filter((k) => done.includes(k)).length;
  return `${n} of ${LESSONS.length} done`;
}

/** Initials for a "J. Surname" name: "JA" for "J. Allen". */
export function lessonInitials(name: string): string {
  const parts = name.replace(/\./g, "").split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[parts.length - 1]?.[0] ?? "")).toUpperCase();
}

/** The example player shown next to a team pick ("Examples start with J. Gibbs"): a lesson player on that team, or null. */
export function exampleForTeam(code: string | null | undefined): LessonPlayer | null {
  const wanted = (code ?? "").trim().toUpperCase();
  for (const l of LESSONS) {
    const groups = l.example.groups?.flatMap((g) => g.players) ?? [];
    const hit = [...(l.example.players ?? []), ...groups].find((p) => p.team === wanted);
    if (hit) return hit;
  }
  return null;
}
