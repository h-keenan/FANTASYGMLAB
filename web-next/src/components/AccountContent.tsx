"use client";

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

import type { MeResponse, PushCategory, ReferralStatusResponse } from "@/lib/api";
import { TeamAvatar } from "@/components/TeamAvatar";
import { ReferralCard } from "@/components/ReferralCard";
import { OptionRadioGroup } from "@/components/OptionRadioGroup";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { DENSITY_OPTIONS, THEME_OPTIONS } from "@/lib/displayPreferences";
import {
  EXPERIENCE_LEVEL_OPTIONS,
  type ExperienceLevel,
} from "@/lib/experienceCopy";
import { isBeginnerMode } from "@/lib/desk";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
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
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { ACCOUNT_SECTION_TITLE } from "@/lib/accountSections";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/kit";
import { supportMailto } from "@/lib/support";
import { api } from "@/lib/api";
import { basketballData } from "@/lib/basketball";
import { BB_COPY, BB_PATH } from "@/lib/basketballView";
import { ReportProblemSheet } from "@/components/ReportProblemSheet";
import { REPORT_COPY } from "@/lib/reportProblem";

/** Mirrors mobile/src/screens/MoreScreen.tsx's PUSH_CATEGORY_LABELS exactly
 * — same ten categories, same copy — so a user who's seen this in the app
 * recognizes it here. Order matches modules.push_triggers.
 * TOGGLEABLE_PUSH_CATEGORIES. */
const PUSH_CATEGORY_LABELS: Array<{ value: PushCategory; label: string; description: string }> = [
  { value: "top_priority", label: "Top Priority moves", description: "The single most urgent recommendation for your roster" },
  { value: "watch", label: "Watch items", description: "Worth knowing, not urgent" },
  { value: "recap", label: "Weekly recaps", description: "When a new League Recap is ready" },
  { value: "injury", label: "Injury updates", description: "A status change on your own roster (Questionable, Out, etc.)" },
  { value: "team_situation", label: "Team Situation reminder", description: "A one-time nudge to set rebuilding, competing, or balanced" },
  { value: "trade_followup", label: "Trade follow-ups", description: "Asking whether a trade you shared actually happened" },
  { value: "lineup_lock", label: "Lineup lock reminders", description: "An empty slot or an injured starter shortly before kickoff" },
  { value: "trade_deadline", label: "Trade deadline", description: "Two weeks out, one week out, and the deadline week itself" },
  { value: "waiver_reminder", label: "Waiver reminders", description: "Before waivers process, only when you have a clear need" },
  { value: "weekly_roundup", label: "Weekly roundup", description: "Tuesday after games: what you left on the bench and whether you could have known" },
  { value: "sim_week_ready", label: "Fantasy Sim and basketball alerts", description: "Off by default: when your Fantasy Sim week has been waiting for you, plus basketball pick alerts" },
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
/** The Desk mode: one row that switches the Beginner Desk and the Advanced Desk at once (tabs included). It is the same account
 * preference as Explanations below (experience level): beginner and new_to_fantasy give the Beginner Desk, advanced or unset the
 * Advanced one. Nothing is lost on a switch: every feature stays in More. */
function DeskModeSetting() {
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
        Beginner is simpler words and fewer things. Advanced shows every league and lets you edit your Desk.
      </span>
      {error ? (
        <span role="alert" className="text-xs" style={{ color: "var(--color-danger)" }}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

function ExplanationsSetting() {
  const { level, setLevel } = useExperienceLevel();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active: ExperienceLevel | null = level;

  return (
    <div className="flex flex-col gap-2">
      <span id="account-explanations-label" className="text-sm font-semibold">
        Explanations
      </span>
      <div
        role="radiogroup"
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
              role="radio"
              aria-checked={selected}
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
        <p role="alert" className="text-xs" style={{ color: "var(--color-danger)" }}>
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
  const { density, setDensity, themeMode, setThemeMode, collegeInterest, setCollegeInterest } = useDisplayPreferences();
  return (
    <>
      <OptionRadioGroup id="account-density-label" label="Density" options={DENSITY_OPTIONS} value={density} onChange={setDensity} />
      <OptionRadioGroup id="account-theme-label" label="Theme" options={THEME_OPTIONS} value={themeMode} onChange={setThemeMode} />
      <ToggleRow
        title="College football"
        copy="Show College Scouting in the menu"
        toggle={
          <Toggle
            label="College football"
            checked={collegeInterest === "on"}
            onChange={(next) => setCollegeInterest(next ? "on" : "off")}
          />
        }
      />
    </>
  );
}

/** Row icons are no longer drawn (plain grouped lists); the prop stays so call sites keep naming what a row is. */
type RowGlyph = "mail" | "user" | "card" | "compass" | "sliders" | "bell" | "shield" | "download" | "trash" | "help" | "tour" | "grid" | "doc" | "people" | "gift" | "logout";

function SectionHeading({ id, children, color }: { id: string; children: React.ReactNode; color?: string }) {
  return (
    <h2 id={id} className="grouped-list-title m-0" style={color ? { color } : undefined}>
      {children}
    </h2>
  );
}

/** One grouped card of rows with hairline dividers (never a card per row): the shared Apple-style grouped list look. */
function SettingsGroup({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-labelledby={id}>
      <SectionHeading id={id}>{title}</SectionHeading>
      <div className="grouped-list-card flex flex-col">{children}</div>
    </section>
  );
}

const ROW_DIVIDER = { borderTop: "var(--border-width-default) solid var(--color-border)" } as const;

/** Icon + label + (value | action) row, built on the kit ListRow. A row with an `onPress` / `href` is tappable all over. */
function SettingsRow({
  label,
  value,
  copy,
  onPress,
  href,
  testId,
  children,
}: {
  icon?: RowGlyph;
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
          <span className="text-sm text-right min-w-0" style={{ color: "var(--color-text-secondary)" }}>
            {value}
          </span>
        ) : null}
        {children}
      </span>
    ) : undefined;
  return (
    <ListRow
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
  label,
  value,
  flush,
  children,
}: {
  icon?: RowGlyph;
  label: string;
  value?: string;
  /** Drop the content padding (a list of full-width ListRows). */
  flush?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="settings-row group">
      <summary className="kit-row cursor-pointer list-none" data-divider="false">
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

function ProfileHeader({ user, sleeperUsername }: { user: MeResponse["user"]; sleeperUsername: string }) {
  const plan = planOf(user);
  const name = sleeperUsername || user.email || "Your account";
  return (
    <section aria-label="Profile">
    <div className="flex items-center gap-3 py-2" data-testid="account-profile">
      <TeamAvatar name={name} size={56} ringColor={plan === "pro" ? "var(--color-premium)" : "var(--color-border)"} />
      <div className="flex flex-col min-w-0 flex-1 gap-1">
        <span className="text-lg font-semibold break-words">{name}</span>
        {sleeperUsername && user.email ? (
          <span className="text-xs break-words" style={{ color: "var(--color-text-muted)" }}>
            {user.email}
          </span>
        ) : null}
      </div>
      <span className="text-sm font-semibold shrink-0" style={{ color: plan === "pro" ? "var(--color-premium)" : "var(--color-text-secondary)" }}>
        {plan === "pro" ? "Pro" : plan === "free" ? "Free" : "Unavailable"}
      </span>
    </div>
    </section>
  );
}

function PlanRow({
  plan,
  trialEndsAt,
  billingSource,
  onOpenBillingPortal,
}: {
  plan: Plan;
  trialEndsAt?: string;
  billingSource?: string;
  onOpenBillingPortal: () => Promise<void>;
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
        value={<span className="whitespace-nowrap">{plan === "pro" ? "Pro plan" : plan === "free" ? "Free plan" : "Unavailable"}</span>}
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
                .catch((err) => setError(err instanceof Error ? err.message : BILLING_COPY.portalError))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Opening…" : manage.label}
          </Button>
        ) : plan === "free" ? (
          <ButtonLink href="/premium" variant="primary" size="sm">
            Upgrade to Pro
          </ButtonLink>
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
        <p role="alert" className="text-xs px-4 pb-3" style={{ color: "var(--color-danger)" }}>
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
  pushCategories: Record<PushCategory, boolean>;
  onTogglePushCategory: (category: PushCategory, enabled: boolean) => void;
}) {
  const [togglingPush, setTogglingPush] = useState<PushCategory | null>(null);
  const onCount = PUSH_CATEGORY_LABELS.filter((item) => pushCategories[item.value]).length;
  return (
    <ExpandSetting icon="bell" label="Push notifications" value={`${onCount} of ${PUSH_CATEGORY_LABELS.length} on`}>
      <div className="flex flex-col">
        {PUSH_CATEGORY_LABELS.map((item) => (
          <ListRow
            key={item.value}
            title={item.label}
            subtitle={item.description}
            trailing={
              <Toggle
                checked={pushCategories[item.value]}
                disabled={togglingPush === item.value}
                label={item.label}
                onChange={(next) => {
                  setTogglingPush(item.value);
                  Promise.resolve(onTogglePushCategory(item.value, next)).finally(() => setTogglingPush(null));
                }}
              />
            }
          />
        ))}
      </div>
      <WebPushToggle />
      <NotificationControls />
    </ExpandSetting>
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
            .catch((err) => setError(err instanceof Error ? err.message : fallbackError))
            .finally(() => setBusy(false));
        }}
      />
      {error ? (
        <p role="alert" className="text-xs px-4 pb-3" style={{ color: "var(--color-danger)" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

function DeleteAccountRow({ onDeleteAccount }: { onDeleteAccount: () => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      {!confirming ? (
        <div className="flex flex-col items-center px-4 py-2 text-center">
          <button
            type="button"
            className="w-full font-semibold"
            style={{ minHeight: "var(--touch-target-min)", color: "var(--color-danger)", background: "transparent", border: 0, fontSize: "var(--text-body-lg)" }}
            onClick={() => setConfirming(true)}
          >
            {ACCOUNT_SECTION_TITLE.danger}
          </button>
          <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>Permanently removes your account and data.</span>
        </div>
      ) : null}
      {confirming ? (
        <div className="flex flex-col gap-2 px-4 pb-4">
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {DELETE_ACCOUNT_SUMMARY}
          </p>
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {DELETE_ACCOUNT_STRIPE_NOTE}
          </p>
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {DELETE_ACCOUNT_APP_STORE_NOTE}{" "}
            <a href={APP_STORE_SUBSCRIPTIONS_URL} target="_blank" rel="noopener noreferrer" className="underline">
              Open Subscriptions
            </a>
          </p>
          {error ? (
            <p role="alert" className="text-xs" style={{ color: "var(--color-danger)" }}>
              {error}
            </p>
          ) : null}
          <div className="flex items-center gap-2">
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                setBusy(true);
                setError(null);
                onDeleteAccount().catch((err) => {
                  setError(err instanceof Error && err.message ? err.message : DELETE_ACCOUNT_FAILED);
                  setBusy(false);
                });
              }}
            >
              {busy ? "Deleting…" : "Confirm delete"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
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
          <SettingsRow key="help" icon="help" label="Help & feedback" href={supportMailto({ topic: "account" }, "web")} testId="help-link" />,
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
  communityOptedOut,
  onToggleCommunityOptOut,
  pushCategories,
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
  user: MeResponse["user"];
  communityOptedOut: boolean;
  onToggleCommunityOptOut: (next: boolean) => void;
  pushCategories: Record<PushCategory, boolean> | null;
  onTogglePushCategory: (category: PushCategory, enabled: boolean) => void;
  referral: ReferralStatusResponse | null;
  referralError: string | null;
  onRetryReferral: () => void;
  onOpenBillingPortal: () => Promise<void>;
  onExportData: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [linkedUsername, setLinkedUsername] = useState<string | null>(null);
  const [togglingCommunity, setTogglingCommunity] = useState(false);
  const sleeperUsername = linkedUsername ?? user.sleeper_username ?? "";
  const { level } = useExperienceLevel();
  const { density, themeMode } = useDisplayPreferences();
  const experienceValue = level === null ? "Not set" : EXPERIENCE_LEVEL_OPTIONS[level].title;
  const displayValue = `${DENSITY_OPTIONS.find((o) => o.value === density)?.label ?? ""} · ${THEME_OPTIONS.find((o) => o.value === themeMode)?.label ?? ""}`;

  return (
    <main className="page-shell page-shell-narrow">
      <header className="flex flex-col gap-1">
        <PageTitle page="Account" />
      </header>

      <ProfileHeader user={user} sleeperUsername={sleeperUsername} />

      <SettingsGroup id="account-identity-heading" title="Account">
        <RowList>
          {[
            sleeperUsername ? null : <SettingsRow key="email" icon="mail" label="Email" value={user.email || "—"} />,
            <SettingsRow key="sleeper" icon="user" label="Sleeper username" value={sleeperUsername ? undefined : "Not linked"}>
              <SleeperUsernameRelink current={sleeperUsername} onLinked={setLinkedUsername} />
            </SettingsRow>,
            <PlanRow key="plan" plan={planOf(user)} trialEndsAt={user.trial_ends_at} billingSource={user.billing_source} onOpenBillingPortal={onOpenBillingPortal} />,
          ]}
        </RowList>
      </SettingsGroup>

      {leagueSettings}

      <SavedLeaguesSection />

      <ReferralCard referral={referral} error={referralError} onRetry={onRetryReferral} />

      <SettingsGroup id="account-preferences-heading" title="Preferences">
        <RowList>
          {[
            <ExpandSetting key="exp" icon="compass" label="Experience level" value={experienceValue}>
              <DeskModeSetting />
              <ExplanationsSetting />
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
      ) : null}

      <SettingsGroup id="account-privacy-heading" title="Privacy & data">
        <RowList>
          {[
            <SettingsRow key="community" icon="people" label="Show my trades in the Community Trade Feed">
              <Toggle
                label="Show my trades in the Community Trade Feed"
                checked={!communityOptedOut}
                disabled={togglingCommunity}
                onChange={(show) => {
                  setTogglingCommunity(true);
                  Promise.resolve(onToggleCommunityOptOut(!show)).finally(() => setTogglingCommunity(false));
                }}
              />
            </SettingsRow>,
            <ActionRow key="export" icon="download" label="Export my data" busyLabel="Preparing export…" onRun={onExportData} fallbackError="Could not export your data." />,
          ]}
        </RowList>
      </SettingsGroup>

      <HelpAndLegalGroup />

      <section aria-label="Sign out">
        <div className="grouped-list-card">
          <ConfirmInPlace
            plain
            variant="row"
            mode="tap-again"
            label="Sign out"
            className="block w-full"
            triggerClassName="w-full font-semibold"
            triggerStyle={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", background: "transparent", border: 0, fontSize: "var(--text-body-lg)", cursor: "pointer" }}
            onConfirm={onSignOut}
          />
        </div>
      </section>

      {/* The destructive action is last, on its own, so it is never next to a routine row. */}
      <section aria-label="Delete account">
        <div className="grouped-list-card">
          <DeleteAccountRow onDeleteAccount={onDeleteAccount} />
        </div>
      </section>
    </main>
  );
}
