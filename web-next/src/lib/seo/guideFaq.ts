import { GUIDE_STEPS, type GuideStep, type GuideStepKey } from "@/lib/firstLeagueGuide";

const QUESTIONS: Record<GuideStepKey, string> = {
  place: "Where can I play fantasy football?",
  redraft: "Which league type should a beginner pick?",
  create: "How do I create a fantasy football league?",
  people: "How do I get people into my league?",
  connect: "How do I connect my league to FantasyDesk?",
};

function answer(step: GuideStep): string {
  const parts = [...(step.platforms ?? []).map((p) => p.text), ...step.paragraphs];
  if (step.defaultsNote) parts.push(step.defaultsNote);
  return parts.join(" ");
}

/** FAQ for the guide's structured data. Every answer is text the guide page already shows in that step. */
export const GUIDE_FAQ: readonly { q: string; a: string }[] = GUIDE_STEPS.map((s) => ({ q: QUESTIONS[s.key], a: answer(s) }));
