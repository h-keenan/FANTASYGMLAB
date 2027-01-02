"use client";

import { topicVar } from "@/lib/destinationAccent";
import { TILE_GLYPH, type Topic } from "@/lib/topicColors";
import { IconTileFrame } from "@/components/ui/ExpandHeader";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { EXPORT_DATA_LABEL } from "@/lib/pageCopy";
import { planOf, type Plan } from "@/lib/plan";
import {
  APP_STORE_SUBSCRIPTIONS_URL,
  DELETE_ACCOUNT_APP_STORE_NOTE,
  DELETE_ACCOUNT_FAILED,
  DELETE_ACCOUNT_STRIPE_NOTE,
  DELETE_ACCOUNT_SUMMARY,
} from "@/lib/accountDeletionCopy";
import { PageTitle } from "@/components/PageTitle";
import { useEffect, useState, type ReactNode } from "react";

import type { MeResponse, PushCategories, PushCategory, ReferralStatusResponse } from "@/lib/api";
import { SkeletonCard } from "@/components/Skeleton";
import { Crest } from "@/components/Crest";
import { ReferralCard } from "@/components/ReferralCard";
import { OptionRadioGroup } from "@/components/OptionRadioGroup";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { DENSITY_OPTIONS, THEME_OPTIONS } from "@/lib/displayPreferences";
import { OLED_BLACK_DESCRIPTION, OLED_BLACK_LABEL } from "@/lib/oledBlackCopy";
import {
  EXPERIENCE_LEVEL_OPTIONS,
  type ExperienceLevel,
} from "@/lib/experienceCopy";
import { trialEndLabel } from "@/lib/trialCopy";
import { APPLE_SUBSCRIPTIONS_URL, BILLING_COPY, GOOGLE_SUBSCRIPTIONS_URL, manageBilling } from "@/lib/billingSource";
import { Button, ButtonLink } from "@/components/Button";
import { OnboardingCarousel } from "@/components/OnboardingCarousel";
import { trackOnboarding } from "@/lib/onboardingAnalytics";
import { Toggle } from "@/components/Toggle";
import { NotificationControls } from "@/components/NotificationControls";
import { WebPushToggle } from "@/components/WebPushToggle";
import { SavedLeaguesSection } from "@/components/SavedLeaguesSection";
import { SleeperUsernameRelink } from "@/components/SleeperUsernameRelink";
import { GuestCreateAccountSheet, GuestSignOutSheet } from "@/components/GuestSignOutSheet";
import { GUEST_SIGN_IN_EXISTING } from "@/lib/guestSignOutCopy";
import { rememberReturnPath } from "@/lib/landingEntry";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { ACCOUNT_SECTION_TITLE } from "@/lib/accountSections";
import { Icon } from "@/components/ui/Icon";
import { ListRow, Surface } from "@/components/ui/kit";
import { TeamPicker } from "@/components/TeamPicker";
import { readFavoriteTeam, writeFavoriteTeam } from "@/lib/favoriteTeam";
import { findTeam } from "@/lib/onboardingFlow";
import { UsernameProfileRow } from "@/components/UsernameProfileRow";
import { FriendsProfileRow } from "@/components/friends/FriendsEntry";
import { supportMailto } from "@/lib/support";
import { api } from "@/lib/api";
import { basketballData } from "@/lib/basketball";
import { BB_COPY, BB_PATH } from "@/lib/basketballView";
import { ReportProblemSheet } from "@/components/ReportProblemSheet";
import { REPORT_COPY } from "@/lib/reportProblem";
import { withSimLeaguesSetting } from "@/lib/simAlerts";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { CHANGE_NOT_SAVED } from "@/lib/changeNotSaved";
import { useRadioGroup } from "@/lib/useRadioGroup";

/** Mirrors mobile/src/screens/MoreScreen.tsx's PUSH_CATEGORY_LABELS exactly
 * — same ten categories, same copy — so a user who's seen this in the app
 * recognizes it here. Order matches modules.push_triggers.
 * TOGGLEABLE_PUSH_CATEGORIES. */
const PUSH_CATEGORY_LABELS: Array<{ value: PushCategory; label: string; description: string }> = [
  { value: "top_priority", label: "Top Priority moves", description: "The single most urgent recommendation for your roster" },
  { value: "watch", label: "Watch items", description: "Less important updates" },
  { value: "recap", label: "Weekly recaps", description: "When a new League Recap is ready" },
  { value: "injury", label: "Injury updates", description: "A status change on your own roster (Questionable, Out, etc.)" },
  { value: "team_situation", label: "Team Situation reminder", description: "A one-time nudge to set rebuilding, competing, or balanced" },
  { value: "trade_followup", label: "Trade follow-ups", description: "Asking whether a trade you shared actually happened" },
  { value: "lineup_lock", label: "Lineup lock reminders", description: "An empty slot or an injured starter shortly before kickoff" },
  { value: "trade_deadline", label: "Trade deadline", description: "Two weeks out, one week out, and the deadline week itself" },
  { value: "waiver_reminder", label: "Waiver reminders", description: "The day before waivers process, and when a free agent you can add right now would help your lineup. Only when you have a clear need" },
  { value: "weekly_roundup", label: "Weekly roundup", description: "Tuesday after games: what you left on the bench and whether you could have known" },
  { value: "sim_week_ready", label: "Fantasy Sim and basketball alerts", description: "A Fantasy Sim week waiting for you, and basketball picks. Off by default." },
];

/** Same wording the onboarding picker uses (lib/experienceCopy.ts
 * EXPERIENCE_LEVEL_OPTIONS) — previously this spelled its own
 * "Beginner"/"Advanced" labels, which didn't match onboarding's "New to
 * dynasty"/"I know my stuff" for the same two values. Fixed 2026-10-27. */
const EXPLANATION_OPTIONS: Array<{ value: ExperienceLevel; label: string; description: string }> = (
  Object.keys(EXPERIENCE_LEVEL_OPTIONS) as ExperienceLevel[]
).map((value) => ({
  value,
  label: EXPERIENCE_LEVEL_OPTIONS[value].title,
  description: EXPERIENCE_LEVEL_OPTIONS[value].body,
}));

/** The onboarding carousel's "How much dynasty experience do you have?"
 * answer, editable later. Reads/writes through ExperienceLevelContext (the
 * same /v1/preferences field), so the change applies across the app right
 * away. An unanswered account (null) shows "Not set" with no option
 * selected (it gets beginner-lite help until answered). */
function ExplanationsSetting() {
  const { level, setLevel } = useExperienceLevel();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active: ExperienceLevel | null = level;
  const radios = useRadioGroup(EXPLANATION_OPTIONS.findIndex((o) => o.value === active), { selectOnMove: false });

  return (
    <div className="flex flex-col gap-2">
      <span id="account-explanations-label" className="text-sm font-semibold">
        Explanations
      </span>
      <div
        {...radios.group}
        aria-labelledby="account-explanations-label"
        className="flex flex-col"
        style={{ border: "var(--border-width-default) solid var(--color-border)" }}
      >
        {EXPLANATION_OPTIONS.map((option, index) => {
          const selected = active === option.value;
          return (
            <button
              key={option.value}
              type="button"
              {...radios.item(index)}
              disabled={saving}
              onClick={() => {
                if (selected) return;
                setSaving(true);
                setError(null);
                setLevel(option.value)
                  .catch(() => setError("Couldn't save this setting. Try again."))
                  .finally(() => setSaving(false));
              }}
              className="flex items-center justify-between gap-3 p-3 text-left"
              style={{
                borderTop: index === 0 ? "none" : "var(--border-width-default) solid var(--color-border)",
                background: selected ? "var(--color-action-soft)" : "transparent",
              }}
            >
              <span className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm">{option.label}</span>
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {option.description}
                </span>
              </span>
              <span
                className="px-2.5 py-1 text-xs font-bold"
                style={{
                  border: "var(--border-width-default) solid var(--color-border)",
                  color: selected ? "var(--color-success)" : "var(--color-text-muted)",
                }}
              >
                {selected ? "On" : "Off"}
              </span>
            </button>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ToggleRow({ title, copy, toggle }: { title: string; copy: string; toggle: ReactNode }) {
  return (
    <div
      className="flex items-center justify-between gap-3 p-3"
      style={{ border: "var(--border-width-default) solid var(--color-border)" }}
    >
      <div className="flex flex-col gap-0.5 min-w-0">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {copy}
        </span>
      </div>
      {toggle}
    </div>
  );
}

/** Density (Guided/Compact), theme (Night/Day/Auto) and the college
 * football switch. Same options and copy as the app's Account screen;
 * density and theme sync through /v1/preferences, so a choice made in
 * either place follows the account. College is per-browser, like the app. */
function DisplaySettings() {
  const { density, setDensity, themeMode, setThemeMode, oledBlack, setOledBlack, collegeInterest, setCollegeInterest } = useDisplayPreferences();
  return (
    <>
      <OptionRadioGroup id="account-density-label" label="Density" options={DENSITY_OPTIONS} value={density} onChange={setDensity} />
      <OptionRadioGroup id="account-theme-label" label="Theme" options={THEME_OPTIONS} value={themeMode} onChange={setThemeMode} />
      <ToggleRow
        title={OLED_BLACK_LABEL}
        copy={OLED_BLACK_DESCRIPTION}
        toggle={<Toggle checked={oledBlack} label={OLED_BLACK_LABEL} onChange={setOledBlack} />}
      />
      <ToggleRow
        title="College football"
        copy="Show College Scouting in the menu"
        toggle={
          <Toggle
            checked={collegeInterest === "on"}
            stateLabel={collegeInterest === "on" ? "On" : "Off"}
            onChange={(next) => setCollegeInterest(next ? "on" : "off")}
          />
        }
      />
    </>
  );
}

type RowGlyph = "mail" | "user" | "card" | "compass" | "sliders" | "bell" | "shield" | "download" | "trash" | "help" | "tour" | "grid" | "doc" | "people" | "gift" | "logout" | "flag";

const GLYPH_PATHS: Record<RowGlyph, string> = {
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 20c0-4 4-6 8-6s8 2 8 6",
  card: "M3 6h18v12H3zM3 10h18",
  compass: "M12 21a9 9 0 100-18 9 9 0 000 18zM15.5 8.5l-2 5-5 2 2-5z",
  sliders: "M4 8h10M18 8h2M4 16h2M10 16h10M14 6v4M6 14v4",
  bell: "M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4",
  shield: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13",
  help: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17v.1",
  tour: "M12 21a9 9 0 100-18 9 9 0 000 18zM10 8.5v7l6-3.5z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  doc: "M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5",
  people: "M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-3 3-5 6-5s6 2 6 5M17 11a2.5 2.5 0 100-5M18 15c2 .5 3 2 3 5",
  gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-5-3-4 0M12 7c2-4 5-3 4 0",
  logout: "M10 4H5v16h5M15 8l4 4-4 4M19 12H9",
  flag: "M6 3.5V21M6 4.5h11.5l-2.5 3.8 2.5 3.7H6",
};

/** Each row glyph's topic (lib/topicColors.ts): the settings kinds. A state colour passed as `color` (Delete's red, the Pro plan's gold) wins. */
const ROW_TOPIC: Record<RowGlyph, Topic> = {
  mail: "help",
  user: "account",
  card: "account",
  compass: "account",
  sliders: "display",
  bell: "notifications",
  shield: "privacy",
  download: "export",
  trash: "account",
  help: "help",
  tour: "help",
  grid: "help",
  doc: "legal",
  people: "social",
  gift: "pro",
  logout: "session",
  flag: "account",
};

function Glyph({ name, color }: { name: RowGlyph; color?: string }) {
  return (
    <IconTileFrame color={color ?? topicVar(ROW_TOPIC[name])}>
      <svg width={TILE_GLYPH} height={TILE_GLYPH} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={GLYPH_PATHS[name]} />
      </svg>
    </IconTileFrame>
  );
}

function SectionHeading({ id, children, color }: { id: string; children: React.ReactNode; color?: string }) {
  return (
    <h2 id={id} className="text-xs font-bold  px-1" style={{ color: color ?? "var(--color-text-muted)", letterSpacing: "0.03em" }}>
      {children}
    </h2>
  );
}

/** One grouped glass surface of icon rows with hairline dividers (never a card per row). */
function SettingsGroup({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby={id}>
      <SectionHeading id={id}>{title}</SectionHeading>
      <Surface padding="none" className="flex flex-col">{children}</Surface>
    </section>
  );
}

/** One part of the page that did not load: what failed and its own Try again, in the warning tone (not red: nothing was lost). */
function PartFailed({ title, message, onRetry, testId, bare = false }: { title: string; message: string; onRetry?: () => void; testId: string; bare?: boolean }) {
  const body = (
    <div role="alert" className="flex flex-col items-start gap-2 p-4" data-testid={testId}>
      <p className="m-0 text-sm font-semibold">{title}</p>
      <p className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
  return bare ? body : <Surface padding="none">{body}</Surface>;
}

const ROW_DIVIDER = { borderTop: "var(--border-width-default) solid var(--color-border)" } as const;

/** Icon + label + (value | action) row, built on the kit ListRow. A row with an `onPress` / `href` is tappable all over. */
function SettingsRow({
  icon,
  iconColor,
  label,
  value,
  copy,
  onPress,
  href,
  testId,
  children,
}: {
  icon: RowGlyph;
  iconColor?: string;
  label: string;
  value?: React.ReactNode;
  copy?: string;
  onPress?: () => void;
  href?: string;
  testId?: string;
  children?: React.ReactNode;
}) {
  const trailing =
    children || (value && typeof value !== "string") ? (
      <span className="flex items-center gap-2">
        {value ? (
          <span className="text-sm text-right min-w-0 break-words" style={{ color: "var(--color-text-secondary)" }}>
            {value}
          </span>
        ) : null}
        {children}
      </span>
    ) : undefined;
  return (
    <ListRow
      avatar={<Glyph name={icon} color={iconColor} />}
      title={label}
      subtitle={copy}
      value={trailing ? undefined : (value as string | undefined)}
      trailing={trailing}
      onPress={onPress}
      href={href}
      divider={false}
      testId={testId}
    />
  );
}

/** A row that opens its controls on tap (native details: content stays in the DOM, keyboard accessible). */
function ExpandSetting({
  icon,
  label,
  value,
  flush,
  children,
}: {
  icon: RowGlyph;
  label: string;
  value?: string;
  /** Drop the content padding (a list of full-width ListRows). */
  flush?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="settings-row group">
      <summary className="kit-row cursor-pointer list-none" data-divider="false">
        <span aria-hidden="true" className="flex shrink-0 items-center justify-center" style={{ width: 40, height: 40 }}>
          <Glyph name={icon} />
        </span>
        <span className="kit-row-main">
          <span className="kit-row-title">{label}</span>
        </span>
        {value ? (
          <span className="kit-row-trailing">
            <span className="kit-row-value">{value}</span>
          </span>
        ) : null}
        <span className="kit-row-chevron" aria-hidden="true">
          <Icon name="chevron-right" size="sm" />
        </span>
      </summary>
      <div className={flush ? "flex flex-col" : "flex flex-col gap-3 px-4 pb-4"}>{children}</div>
    </details>
  );
}

function RowList({ children }: { children: React.ReactNode[] }) {
  return (
    <>
      {children
        .filter(Boolean)
        .map((child, index) => (
          <div key={index} style={index === 0 ? undefined : ROW_DIVIDER}>
            {child}
          </div>
        ))}
    </>
  );
}

function ProfileHeader({ user, sleeperUsername, guest }: { user: MeResponse["user"]; sleeperUsername: string; guest: boolean }) {
  const plan = planOf(user);
  const name = sleeperUsername || user.email || "Your account";
  return (
    <section aria-label="Profile">
    <Surface padding="md" className="flex items-center gap-3" testId="account-profile">
      <span className="inline-flex shrink-0 rounded-full" style={{ padding: 2, boxShadow: `inset 0 0 0 2px ${plan === "pro" ? "var(--color-premium)" : "var(--color-border)"}` }}>
        <Crest kind="person" name={name} size={52} />
      </span>
      <div className="flex flex-col min-w-0 flex-1 gap-1">
        <span className="text-lg font-bold break-words">{name}</span>
        {sleeperUsername && user.email ? (
          <span className="text-xs break-words" style={{ color: "var(--color-text-muted)" }}>
            {user.email}
          </span>
        ) : null}
      </div>
      <span
        className="text-xs font-bold px-2 py-1 shrink-0"
        style={{
          color: plan === "pro" ? "var(--color-premium)" : "var(--color-text-secondary)",
          border: `var(--border-width-default) solid ${plan === "pro" ? "var(--color-premium)" : "var(--color-border)"}`,
          borderRadius: "var(--radius-pill)",
        }}
      >
        {plan === "pro" ? "Pro" : plan === "free" ? "Free" : "Unavailable"}
      </span>
    </Surface>
    <UsernameProfileRow guest={guest} />
    <FriendsProfileRow />
    </section>
  );
}

function PlanRow({
  plan,
  trialEndsAt,
  billingSource,
  onOpenBillingPortal,
  onRetry,
}: {
  plan: Plan;
  trialEndsAt?: string;
  billingSource?: string;
  onOpenBillingPortal: () => Promise<void>;
  /** Read the account again when the plan could not be confirmed. */
  onRetry?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trial = trialEndLabel(trialEndsAt);
  const manage = manageBilling(billingSource, "web");
  return (
    <div>
      <SettingsRow
        icon="card"
        iconColor={plan === "pro" ? "var(--color-premium)" : undefined}
        label="Plan"
        value={plan === "pro" ? "Pro plan" : plan === "free" ? "Free plan" : undefined}
        copy={plan === "unknown" ? "We could not confirm your plan. Nothing has changed." : undefined}
      >
        {plan === "pro" && manage.action === "store_settings" ? (
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={APPLE_SUBSCRIPTIONS_URL} variant="primary" size="sm" target="_blank" rel="noopener noreferrer">
              {BILLING_COPY.openAppStore}
            </ButtonLink>
            <ButtonLink href={GOOGLE_SUBSCRIPTIONS_URL} variant="primary" size="sm" target="_blank" rel="noopener noreferrer">
              {BILLING_COPY.openGooglePlay}
            </ButtonLink>
          </div>
        ) : plan === "pro" ? (
          <Button
            variant="primary"
            size="sm"
            type="button"
            loading={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              onOpenBillingPortal()
                .catch((err) => setError(toUserErrorMessage(err, BILLING_COPY.portalError)))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Opening…" : manage.label}
          </Button>
        ) : plan === "free" ? (
          <ButtonLink href="/premium" variant="primary" size="sm">
            Upgrade to Pro
          </ButtonLink>
        ) : onRetry ? (
          <Button variant="secondary" size="sm" type="button" onClick={onRetry} className="whitespace-nowrap">
            Try again
          </Button>
        ) : null}
      </SettingsRow>
      {plan === "pro" && manage.note ? (
        <p className="text-xs px-4 pb-3" style={{ color: "var(--color-text-secondary)" }}>
          {manage.note}
        </p>
      ) : null}
      {trial && plan === "pro" ? (
        <p className="text-xs font-bold px-4 pb-3" style={{ color: "var(--color-premium)" }}>
          {trial}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs px-4 pb-3" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function PushSettings({
  pushCategories,
  onTogglePushCategory,
}: {
  pushCategories: PushCategories;
  onTogglePushCategory: (category: PushCategory, enabled: boolean) => void | Promise<void>;
}) {
  const [togglingPush, setTogglingPush] = useState<PushCategory | null>(null);
  const [pushNote, setPushNote] = useState<string | null>(null);
  const rows = withSimLeaguesSetting(PUSH_CATEGORY_LABELS, pushCategories);
  const onCount = rows.filter((item) => pushCategories[item.value]).length;
  return (
    <ExpandSetting icon="bell" label="Push notifications" value={`${onCount} of ${rows.length} on`}>
      <Surface padding="none" className="flex flex-col">
        {rows.map((item) => (
          <ListRow
            key={item.value}
            title={item.label}
            subtitle={item.description}
            trailing={
              <Toggle
                checked={Boolean(pushCategories[item.value])}
                disabled={togglingPush === item.value}
                stateLabel={pushCategories[item.value] ? "On" : "Off"}
                label={item.label}
                onChange={(next) => {
                  setTogglingPush(item.value);
                  setPushNote(null);
                  Promise.resolve(onTogglePushCategory(item.value, next))
                    .catch(() => setPushNote(`${item.label}: ${CHANGE_NOT_SAVED}`))
                    .finally(() => setTogglingPush(null));
                }}
              />
            }
          />
        ))}
      </Surface>
      {pushNote ? (
        <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
          {pushNote}
        </p>
      ) : null}
      <WebPushToggle />
      <NotificationControls />
    </ExpandSetting>
  );
}

/** A guest has no email or password: the way to keep their leagues comes first on the page, then the way back to an account they already have. */
function GuestAccountGroup({ onLeave }: { onLeave: (reason: "sign-out" | "existing") => Promise<void> }) {
  const [open, setOpen] = useState<"create" | "existing" | null>(null);
  return (
    <SettingsGroup id="account-guest-heading" title="You are using a guest account">
      <RowList>
        {[
          <SettingsRow key="create" icon="user" label="Create a free account" copy="Keeps your leagues. Without one, signing out or clearing this browser loses them.">
            <Button size="sm" onClick={() => { rememberReturnPath(); setOpen("create"); }}>Create account</Button>
          </SettingsRow>,
          <SettingsRow key="existing" icon="logout" label={GUEST_SIGN_IN_EXISTING.row} copy={GUEST_SIGN_IN_EXISTING.rowDescription}>
            <Button size="sm" variant="secondary" onClick={() => setOpen("existing")}>Log in</Button>
          </SettingsRow>,
        ]}
      </RowList>
      <GuestCreateAccountSheet open={open === "create"} onClose={() => setOpen(null)} />
      <GuestSignOutSheet reason="existing" open={open === "existing"} onClose={() => setOpen(null)} onLeave={() => onLeave("existing")} />
    </SettingsGroup>
  );
}

function ActionRow({
  icon,
  label,
  busyLabel,
  onRun,
  fallbackError,
}: {
  icon: RowGlyph;
  label: string;
  busyLabel: string;
  onRun: () => Promise<void>;
  fallbackError: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <SettingsRow
        icon={icon}
        label={busy ? busyLabel : label}
        onPress={() => {
          if (busy) return;
          setBusy(true);
          setError(null);
          onRun()
            .catch((err) => setError(toUserErrorMessage(err, fallbackError)))
            .finally(() => setBusy(false));
        }}
      />
      {error ? (
        <p role="alert" className="text-xs px-4 pb-3" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function DeleteAccountRow({ onDeleteAccount }: { onDeleteAccount: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);

  return (
    <div style={{ background: "color-mix(in srgb, var(--color-danger) 6%, transparent)" }}>
      <SettingsRow icon="trash" iconColor="var(--color-danger)" label={ACCOUNT_SECTION_TITLE.danger} copy="Permanently removes your account and data.">
        {/* A big, permanent action: it asks in a bottom pop-up (the notes that used to open under the row sit inside it). */}
        <ConfirmInPlace
          variant="button"
          mode="sheet"
          size="sm"
          label="Delete account"
          prompt={`Delete your account? ${DELETE_ACCOUNT_SUMMARY}`}
          confirmLabel="Confirm delete"
          keepLabel="Keep it"
          errorText={error ?? DELETE_ACCOUNT_FAILED}
          details={
            <>
              <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {DELETE_ACCOUNT_STRIPE_NOTE}
              </p>
              <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {DELETE_ACCOUNT_APP_STORE_NOTE}{" "}
                <a href={APP_STORE_SUBSCRIPTIONS_URL} target="_blank" rel="noopener noreferrer" className="underline">
                  Open Subscriptions
                </a>
              </p>
            </>
          }
          testId="delete-account"
          onConfirm={async () => {
            setError(null);
            try {
              await onDeleteAccount();
            } catch (err) {
              setError(toUserErrorMessage(err, DELETE_ACCOUNT_FAILED));
              return false;
            }
          }}
        />
      </SettingsRow>
    </div>
  );
}

const LEGAL_LINKS: Array<{ pageKey: string; label: string }> = [
  { pageKey: "about_disclaimer", label: "About / Disclaimer" },
  { pageKey: "terms", label: "Terms of Use" },
  { pageKey: "privacy", label: "Privacy Policy" },
  { pageKey: "subscription_terms", label: "Subscription Terms" },
  { pageKey: "refund", label: "Refunds and Cancellation" },
  { pageKey: "no_affiliation", label: "No-Affiliation Disclaimer" },
];

/** True only when the server's basketball flag is on (the week answers ok): with it off there is no entry point at all. */
function useBasketballEntry(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    // The api object may be partial in tests; a missing client or a failed read just means no entry.
    Promise.resolve(api.basketball?.getWeek())
      .then((body) => live && setOn(basketballData(body ?? null) !== null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return on;
}

function HelpAndLegalGroup() {
  const [replaying, setReplaying] = useState(false);
  const [reporting, setReporting] = useState(false);
  const basketball = useBasketballEntry();
  return (
    <SettingsGroup id="account-help-heading" title="Help & legal">
      <RowList>
        {[
          ...(basketball ? [<SettingsRow key="basketball" icon="grid" label={BB_COPY.entry} copy={BB_COPY.entryHint} href={BB_PATH} testId="basketball-entry" />] : []),
          <SettingsRow key="features" icon="grid" label="See everything FantasyDesk can do" href="/features" />,
          <SettingsRow
            key="tour"
            icon="tour"
            label="Replay the tour"
            onPress={() => {
              trackOnboarding("replayed");
              setReplaying(true);
            }}
          />,
          <SettingsRow key="help" icon="mail" label="Help & feedback" href={supportMailto({ topic: "account" }, "web")} testId="help-link" />,
          <SettingsRow key="report" icon="help" label={REPORT_COPY.entry} copy={REPORT_COPY.entryHint} onPress={() => setReporting(true)} />,
          <ExpandSetting key="legal" icon="doc" label="Legal" flush>
            {LEGAL_LINKS.map((item) => (
              <ListRow key={item.pageKey} title={item.label} href={`/legal/${item.pageKey}`} />
            ))}
          </ExpandSetting>,
        ]}
      </RowList>
      {replaying ? <OnboardingCarousel replay onDone={() => setReplaying(false)} /> : null}
      <ReportProblemSheet open={reporting} onClose={() => setReporting(false)} screen="account" />
    </SettingsGroup>
  );
}

export function AccountContent({
  user,
  guest = false,
  onGuestLeave = async () => undefined,
  userError = null,
  onRetryUser,
  communityOptedOut,
  communityError = null,
  onRetryCommunity,
  onToggleCommunityOptOut,
  pushCategories,
  pushError = null,
  onRetryPush,
  onTogglePushCategory,
  referral,
  referralError,
  onRetryReferral,
  onOpenBillingPortal,
  onExportData,
  onDeleteAccount,
  onSignOut,
  leagueSettings,
}: {
  /** League settings for the league My Team linked from (?league=); absent when Account is opened directly. */
  leagueSettings?: React.ReactNode;
  /** null while the account details are loading or failed (userError): the rest of the page, Sign out and Delete included, still shows. */
  user: MeResponse["user"] | null;
  /** "Continue as guest": no username row until they create an account. */
  guest?: boolean;
  userError?: string | null;
  onRetryUser?: () => void;
  /** null while loading or failed (communityError). */
  communityOptedOut: boolean | null;
  communityError?: string | null;
  onRetryCommunity?: () => void;
  /** Reject to say the change was not saved: the switch is put back and the row says so. */
  onToggleCommunityOptOut: (next: boolean) => void | Promise<void>;
  /** null while loading; with pushError set the Notifications group shows the failure and a Try again. */
  pushCategories: PushCategories | null;
  pushError?: string | null;
  onRetryPush?: () => void;
  onTogglePushCategory: (category: PushCategory, enabled: boolean) => void | Promise<void>;
  referral: ReferralStatusResponse | null;
  referralError: string | null;
  onRetryReferral: () => void;
  onOpenBillingPortal: () => Promise<void>;
  onExportData: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onSignOut: () => void;
  /** A guest leaving for good: to the front page, or on to the log in pop-up for the account they already have. */
  onGuestLeave?: (reason: "sign-out" | "existing") => Promise<void>;
}) {
  const [linkedUsername, setLinkedUsername] = useState<string | null>(null);
  const [togglingCommunity, setTogglingCommunity] = useState(false);
  const [communityNote, setCommunityNote] = useState<string | null>(null);
  const sleeperUsername = linkedUsername ?? user?.sleeper_username ?? "";
  const { level } = useExperienceLevel();
  const { density, themeMode } = useDisplayPreferences();
  const experienceValue = level === null ? "Not set" : EXPERIENCE_LEVEL_OPTIONS[level].title;
  const [guestLeaving, setGuestLeaving] = useState(false);
  // The favorite team from the welcome steps, changeable any time. Local to this browser (lib/favoriteTeam.ts); storage is only readable after the first render.
  const [favoriteTeam, setFavoriteTeam] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage is not readable during the first render
    setFavoriteTeam(readFavoriteTeam());
  }, []);
  const favoriteTeamValue = findTeam(favoriteTeam)?.name ?? "Not set";
  const displayValue = `${DENSITY_OPTIONS.find((o) => o.value === density)?.label ?? ""} · ${THEME_OPTIONS.find((o) => o.value === themeMode)?.label ?? ""}`;

  return (
    <main className="page-shell page-shell-narrow page-shell-desk">
      <header className="flex flex-col gap-1">
        <PageTitle page="Account" />
      </header>

      <DeskColumns
        sideSize="half"
        main={
      <>
      {user ? (
        <>
          <ProfileHeader user={user} sleeperUsername={sleeperUsername} guest={guest} />
          {guest ? <GuestAccountGroup onLeave={onGuestLeave} /> : null}

          <SettingsGroup id="account-identity-heading" title="Account">
            <RowList>
              {[
                sleeperUsername || guest ? null : <SettingsRow key="email" icon="mail" label="Email" value={user.email || "—"} />,
                <SettingsRow key="sleeper" icon="user" label="Sleeper username" value={sleeperUsername ? undefined : "Not linked"}>
                  <SleeperUsernameRelink current={sleeperUsername} onLinked={setLinkedUsername} />
                </SettingsRow>,
                <PlanRow key="plan" plan={planOf(user)} trialEndsAt={user.trial_ends_at} billingSource={user.billing_source} onOpenBillingPortal={onOpenBillingPortal} onRetry={onRetryUser} />,
              ]}
            </RowList>
          </SettingsGroup>
        </>
      ) : userError ? (
        <PartFailed title="Your account details did not load" message={userError} onRetry={onRetryUser} testId="account-details-failed" />
      ) : (
        <SkeletonCard lines={3} />
      )}

      {leagueSettings}

      <SavedLeaguesSection />

      <ReferralCard referral={referral} error={referralError} onRetry={onRetryReferral} />
      <SettingsGroup id="account-preferences-heading" title="Preferences">
        <RowList>
          {[
            <ExpandSetting key="exp" icon="compass" label="Experience level" value={experienceValue}>
              <ExplanationsSetting />
            </ExpandSetting>,
            <ExpandSetting key="team" icon="flag" label="Favorite team" value={favoriteTeamValue}>
              <TeamPicker
                value={favoriteTeam}
                onPick={(code) => {
                  setFavoriteTeam(code);
                  writeFavoriteTeam(code);
                }}
              />
            </ExpandSetting>,
            <ExpandSetting key="display" icon="sliders" label="Display" value={displayValue}>
              <DisplaySettings />
            </ExpandSetting>,
          ]}
        </RowList>
      </SettingsGroup>

      {pushCategories ? (
        <SettingsGroup id="account-notifications-heading" title="Notifications">
          <PushSettings pushCategories={pushCategories} onTogglePushCategory={onTogglePushCategory} />
        </SettingsGroup>
      ) : pushError ? (
        <SettingsGroup id="account-notifications-heading" title="Notifications">
          <PartFailed title="Your notification settings did not load" message={pushError} onRetry={onRetryPush} testId="notifications-failed" bare />
        </SettingsGroup>
      ) : null}

      </>
        }
        side={
      <>
      <SettingsGroup id="account-privacy-heading" title="Privacy & data">
        <RowList>
          {[
            <div key="community">
              <SettingsRow icon="people" label="Show my trades in the Social feed">
                {communityOptedOut === null ? (
                  communityError ? (
                    <Button variant="secondary" size="sm" onClick={onRetryCommunity}>
                      Try again
                    </Button>
                  ) : null
                ) : (
                  <Toggle
                    label="Show my trades in the Social feed"
                    checked={!communityOptedOut}
                    disabled={togglingCommunity}
                    stateLabel={communityOptedOut ? "Off" : "On"}
                    onChange={(show) => {
                      setTogglingCommunity(true);
                      setCommunityNote(null);
                      Promise.resolve(onToggleCommunityOptOut(!show))
                        .catch(() => setCommunityNote(CHANGE_NOT_SAVED))
                        .finally(() => setTogglingCommunity(false));
                    }}
                  />
                )}
              </SettingsRow>
              {communityOptedOut === null && communityError ? (
                <p role="alert" className="text-xs px-4 pb-3" style={{ color: "var(--color-warning)" }}>
                  {communityError}
                </p>
              ) : null}
              {communityNote ? (
                <p role="alert" className="text-xs px-4 pb-3" style={{ color: "var(--color-warning)" }}>
                  {communityNote}
                </p>
              ) : null}
            </div>,
            <ActionRow key="export" icon="download" label={EXPORT_DATA_LABEL} busyLabel="Preparing export…" onRun={onExportData} fallbackError="Could not export your data." />,
            <DeleteAccountRow key="delete" onDeleteAccount={onDeleteAccount} />,
          ]}
        </RowList>
      </SettingsGroup>

      <HelpAndLegalGroup />

      <section aria-label="Sign out">
      <Surface padding="none">
        <SettingsRow icon="logout" label="Session">
          {guest ? (
            <Button variant="secondary" onClick={() => setGuestLeaving(true)}>
              Sign out
            </Button>
          ) : (
            <ConfirmInPlace label="Sign out" buttonVariant="secondary" onConfirm={onSignOut} />
          )}
        </SettingsRow>
      </Surface>
      </section>
      <GuestSignOutSheet open={guestLeaving} onClose={() => setGuestLeaving(false)} onLeave={() => onGuestLeave("sign-out")} />
      </>
        }
      />
    </main>
  );
}
