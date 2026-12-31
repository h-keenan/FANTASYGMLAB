// Usernames (server: modules/sim/usernames.py, behind USERNAMES_ENABLED). The text and the logic of the "Pick a username" popup and of the gate
// that asks for one before a multiplayer or social action. Pure TypeScript with no imports: web-next/src/lib and mobile/src/lib hold the same bytes.
// Nothing here is enforced by the server yet: a person without a username is only ASKED, and the action goes ahead when the service is down.
// SHARED BEGIN
export type UsernameMe = {
  ok: boolean;
  reason?: string;
  message?: string;
  username?: string | null;
  handle?: string | null;
  hidden?: boolean;
  needs_username?: boolean;
  can_change?: boolean;
  can_change_at?: string | null;
  free_correction_until?: string | null;
};

export type UsernameCheck = {
  ok: boolean;
  reason?: string;
  message?: string;
  available?: boolean;
  username?: string;
  suggestions?: string[];
};

export type UsernameSuggestions = { ok: boolean; reason?: string; message?: string; suggestions?: string[] };

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 15;
export const CHECK_DELAY_MS = 400;

export const ACCOUNT_FIRST_COPY = {
  title: "Create a free account",
  line: "You need an account to play or chat with other people. Next you pick your username.",
};

export const USERNAME_COPY = {
  title: "Pick a username",
  line: "This is what other players will see.",
  helper: "3 to 15 letters, numbers or underscores",
  ideasLabel: "Need an idea?",
  footer: "You can change it later in your profile.",
  placeholder: "yourname",
  fieldLabel: "Username",
  checking: "Seeing if it is free",
  saveFailed: "Could not save that username. Try again.",
  takenJustNow: "That name was just taken. Pick another.",
  profileTitle: "Username",
  profilePick: "Pick a username",
  profileChange: "Change",
  reportAction: "Report username",
  reportWhat: "What are you reporting?",
  reportTeam: "Team name",
  reportUsername: "Username",
  hiddenNote: "This username was hidden. Pick a new one.",
  none: "No username yet",
} as const;

export const USERNAME_BUTTONS = { join: "Save and join", create: "Save and create", save: "Save" } as const;

/** "@name is free" */
export function freeText(name: string): string {
  return `@${name} is free`;
}

/** How a username reads on a row: "@name", or "Player" when it is hidden for you (never an @ in front of that). Empty when there is none. */
export function usernameLabel(name: string | null | undefined): string {
  if (!name) return "";
  return name === "Player" ? "Player" : `@${name}`;
}

/** A row's second line with the username first: "@name" or "@name · You". Undefined when there is nothing to say. */
export function subtitleWith(username: string | null | undefined, rest?: string | null): string | undefined {
  const parts = [usernameLabel(username), rest || ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : undefined;
}

/** The name a new Fantasy Sim team gets when nobody typed one. It names no one. */
export const DEFAULT_TEAM_NAME = "Your Team";

/** True when a row should be headed by the username: the team name is the untouched default and there is a username to show instead. */
export function headedByUsername(teamName: string, username: string | null | undefined): boolean {
  return teamName === DEFAULT_TEAM_NAME && !!username;
}

/** What was typed, without a leading @ or spaces around it. */
export function cleanUsernameInput(raw: string): string {
  return String(raw ?? "").trim().replace(/^@+/, "").trim();
}

/** The same shape rules as the server, so a person gets an answer while typing without a request. Null when the shape is fine. */
export function shapeIssue(text: string): string | null {
  if (!text) return null;
  if (!/^[A-Za-z0-9_]+$/.test(text)) return "Use only letters, numbers and underscores.";
  if (!/^[A-Za-z]/.test(text)) return "Start with a letter.";
  if (text.includes("__") || text.endsWith("_")) return "No double or ending underscores.";
  if (text.length > USERNAME_MAX) return "Use 3 to 15 characters.";
  return null;
}

/** True when the text is worth sending to the server for a check. */
export function worthChecking(text: string): boolean {
  return text.length >= USERNAME_MIN && shapeIssue(text) === null;
}

export type CheckView = {
  kind: "idle" | "waiting" | "checking" | "free" | "taken" | "invalid" | "unavailable";
  message: string;
  suggestions: string[];
};

export const IDLE_VIEW: CheckView = { kind: "idle", message: "", suggestions: [] };

/** How a typed name reads before anything is sent: nothing, a shape problem, or "waiting for the check". */
export function localView(text: string): CheckView {
  if (!text) return IDLE_VIEW;
  const issue = shapeIssue(text);
  if (issue) return { kind: "invalid", message: issue, suggestions: [] };
  return { kind: "waiting", message: "", suggestions: [] };
}

/** How the server's answer to a check reads. A missing answer (service down) is "unavailable": it never blocks anything. */
export function viewFromCheck(text: string, answer: UsernameCheck | null | undefined): CheckView {
  // Too many checks never stops a person from saving: saving has its own limit and the server judges the name again.
  if (!answer || answer.reason === "unavailable" || answer.reason === "rate_limited") return { kind: "unavailable", message: "", suggestions: [] };
  if (answer.available) return { kind: "free", message: freeText(answer.username || text), suggestions: [] };
  const suggestions = (answer.suggestions ?? []).slice(0, 3);
  if (answer.reason === "taken") return { kind: "taken", message: answer.message || "That name is taken.", suggestions };
  return { kind: "invalid", message: answer.message || "That name can't be used. Please pick another.", suggestions: [] };
}

/** True when the Save button may be pressed: a name the check called free, or (the service is down) one that has the right shape. */
export function canSave(text: string, view: CheckView): boolean {
  if (!worthChecking(text)) return false;
  return view.kind === "free" || view.kind === "unavailable";
}

/** The three ideas to show while the field is empty. */
export function ideaNames(answer: UsernameSuggestions | null | undefined): string[] {
  return answer && answer.ok ? (answer.suggestions ?? []).slice(0, 3) : [];
}

/** Hands out numbers so that only the newest answer is used: `begin()` before a request, `isCurrent(id)` when it returns. */
export function createLatest() {
  let latest = 0;
  return {
    begin(): number {
      latest += 1;
      return latest;
    },
    cancel(): void {
      latest += 1;
    },
    isCurrent(id: number): boolean {
      return id === latest;
    },
  };
}

/** "You can change it again on Mar 31." for a username that was changed lately; null when it can be changed now. */
export function nextChangeText(me: UsernameMe | null | undefined, locale?: string): string | null {
  if (!me || !me.can_change_at) return null;
  const when = new Date(me.can_change_at);
  if (Number.isNaN(when.getTime())) return null;
  const day = when.toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  return `You can change it again on ${day}.`;
}

/** Whether this answer says the person should be asked for a username. An unavailable service or a switched-off feature is never "yes". */
export function meNeedsName(me: UsernameMe | null | undefined): boolean {
  return Boolean(me && me.ok && me.needs_username);
}

export type GateDeps = {
  /** True for a guest or a signed-out visitor: they create an account first, a username always belongs to an account. */
  needsAccount?: () => boolean;
  /** Opens the create-account step. Resolves true once this person has an account, false when it was closed. */
  askAccount?: () => Promise<boolean>;
  /** True when this person should be asked. Must not throw; a failure means "no". */
  needsUsername: () => Promise<boolean>;
  /** Opens the popup with this button label. Resolves true once a username was saved, false when it was closed. */
  ask: (buttonLabel: string) => Promise<boolean>;
};

export type GateResult<T> = { ran: boolean; value?: T };

/** How long a tap waits for the username service before the action just goes ahead. */
export const GATE_SLOW_MS = 2500;

function neededInTime(deps: GateDeps, slowMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), slowMs);
    const answer = (needed: boolean) => {
      clearTimeout(timer);
      resolve(needed);
    };
    deps.needsUsername().then(answer, () => answer(false));
  });
}

/**
 * The one gate for multiplayer and social actions: `requireUsername(action, buttonLabel)`. Somebody without an account creates one first. Runs the action at once when no name is needed;
 * otherwise opens the popup and, once a username is saved, runs the action exactly once without another tap. Closing the popup cancels the
 * action quietly (`ran: false`). If the username service fails or is slow, the action goes ahead. A second tap while the first is still being
 * looked at does nothing, so one press never joins or creates twice.
 */
export function createGate(deps: GateDeps, slowMs: number = GATE_SLOW_MS) {
  let deciding = false;
  return async function requireUsername<T>(action: () => T | Promise<T>, buttonLabel: string): Promise<GateResult<T>> {
    if (deciding) return { ran: false };
    deciding = true;
    try {
      if (deps.needsAccount?.() && !(await deps.askAccount?.())) return { ran: false };
      if (await neededInTime(deps, slowMs)) {
        let saved = false;
        try {
          saved = await deps.ask(buttonLabel);
        } catch {
          saved = true; // the popup could not open: never block the action
        }
        if (!saved) return { ran: false };
      }
    } finally {
      deciding = false;
    }
    return { ran: true, value: await action() };
  };
}

/**
 * Remembers what the server said about this person for the session, so the gate asks the server once, not at every tap.
 * `fetchMe` returns null when the feature is off or the service is down (never throws), or `{ ok: false, reason: "no_session" }` when nobody is signed in. A person who has a username is remembered for good;
 * "off" or "down" is remembered for a minute; a person who needs a name is asked again every time, until they save one.
 */
export function createUsernameSession(fetchMe: () => Promise<UsernameMe | null>, now: () => number = Date.now) {
  let hasName = false;
  let offUntil = 0;
  // Bumped by `reset`: an answer that comes back after the account changed belongs to the old account and is dropped.
  let account = 0;
  /** One read of the server. "changed" when the account changed while it ran (the answer is dropped and asked again). */
  async function ask(): Promise<boolean | "changed"> {
    if (hasName || now() < offUntil) return false;
    const mine = account;
    let me: UsernameMe | null = null;
    try {
      me = await fetchMe();
    } catch {
      me = null;
    }
    if (mine !== account) return "changed";
    // Nobody is signed in yet (an invite opened signed out): nothing to judge, and not "service off", so the next ask is a real one.
    if (me && me.reason === "no_session") return false;
    if (!me || !me.ok) {
      offUntil = now() + 60_000;
      return false;
    }
    if (!meNeedsName(me)) {
      hasName = true;
      return false;
    }
    return true;
  }
  return {
    async needs(): Promise<boolean> {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const answer = await ask();
        if (answer !== "changed") return answer;
      }
      return false;
    },
    saved(): void {
      hasName = true;
    },
    reset(): void {
      account += 1;
      hasName = false;
      offUntil = 0;
    },
  };
}
// SHARED END
