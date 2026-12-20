/**
 * "Report a problem": the shared categories, copy and request shape. Pure and import-free, byte-identical on web and mobile
 * (twin file of the same name under mobile/src/lib and web-next/src/lib). Category keys match modules.problem_report.CATEGORIES, which rejects anything else.
 */

export const REPORT_CATEGORIES = [
  { key: "wrong_data", label: "Something looks wrong" },
  { key: "broken", label: "Something is broken" },
  { key: "slow", label: "It is slow or stuck" },
  { key: "idea", label: "An idea" },
  { key: "other", label: "Something else" },
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number]["key"];

export const REPORT_MIN_LENGTH = 3;
export const REPORT_MAX_LENGTH = 1000;

export const REPORT_COPY = {
  entry: "Report a problem",
  entryHint: "Tell us what went wrong",
  title: "Report a problem",
  description: "Pick what fits and tell us a little more. It goes to the team, not to anyone else.",
  categoryLabel: "What kind of problem?",
  messageLabel: "What happened?",
  messagePlaceholder: "A sentence or two is plenty",
  attached: "Sent with your note",
  send: "Send report",
  sending: "Sending...",
  thanks: "Thanks, we got it. We read every report.",
  failed: "Could not send that. Try again in a moment.",
  tooShort: "Add a short note so we know what to look at.",
} as const;

export interface ReportContext {
  /** Fixed id of where the user was, such as "account" or "trade_history". */
  screen: string;
  platform: "web" | "ios" | "android";
  build: string;
}

/** The line shown under the box so people see what is attached. */
export function attachedLine(ctx: ReportContext): string {
  const where = ctx.screen ? ctx.screen.replace(/_/g, " ") : "unknown screen";
  return `${REPORT_COPY.attached}: ${where}, ${ctx.platform} ${ctx.build}`.trim();
}

export function canSendReport(message: string): boolean {
  return message.trim().length >= REPORT_MIN_LENGTH;
}

export function reportBody(category: ReportCategory, message: string, ctx: ReportContext) {
  return {
    category,
    message: message.trim().slice(0, REPORT_MAX_LENGTH),
    screen: ctx.screen,
    platform: ctx.platform,
    app_build: ctx.build,
  };
}
