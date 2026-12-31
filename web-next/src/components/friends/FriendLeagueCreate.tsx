"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { SkeletonCard } from "@/components/Skeleton";
import { SegmentedControl, Surface } from "@/components/ui/kit";
import { Tag } from "@/components/ui/Tag";
import { DeskColumns, DeskGrid } from "@/components/ui/DeskColumns";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { readFavoriteTeam } from "@/lib/favoriteTeam";
import {
  CREATE_BODY,
  CREATE_CTA,
  CREATE_NAME_HINT,
  CREATE_NAME_LABEL,
  CREATE_RULES_LABEL,
  CREATE_SIZE_LABEL,
  AGE_RECHECK_MESSAGE, CREATE_TITLE,
  FRIEND_DEFAULT_INVITES,
  FRIEND_INVITE_SIZES,
  FRIEND_NAME_MAX,
  RULES_CHOICES,
  friendReasonMessage,
  friendsForTeams,
  isUpsellReason,
  nameBlock,
  sizeNote,
  teamsForFriends,
  type FriendRules,
} from "@/lib/friendLeagues";
import { useRouter } from "@/lib/useAppRouter";
import { BirthdayCheck, FriendUpsell, failureText, muted } from "./FriendParts";
import { useFriendOptions } from "./useFriendOptions";

/** Step 4 of the approved flow: name the league, pick how many friends, pick the rules, create it. Mobile twin: mobile/src/components/friends/FriendLeagueCreate.tsx. */
export function FriendLeagueCreate() {
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const state = useFriendOptions();
  const [name, setName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [friends, setFriends] = useState(FRIEND_DEFAULT_INVITES);
  const [rules, setRules] = useState<FriendRules>("simple");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ reason: string; upsell: { title: string; body: string } | null } | null>(null);
  const [needAge, setNeedAge] = useState(false);
  const [ageOk, setAgeOk] = useState(false);
  const [ageBlocked, setAgeBlocked] = useState(false);

  if (state.status === "loading") return <main className="page-shell page-shell-desk"><DeskGrid className="gap-4"><SkeletonCard lines={6} /><div className="desk-only"><SkeletonCard lines={6} /></div></DeskGrid></main>;
  if (state.status === "error") return <main className="page-shell page-shell-desk"><ErrorState compact message="Couldn't check friends leagues. Check your connection and try again." onRetry={state.reload} /></main>;
  if (state.status === "unavailable") {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title="Friends leagues are not here yet" subtitle={friendReasonMessage("friend_leagues_unavailable")} centered />
      </main>
    );
  }
  const { options } = state;
  const sizes = options.team_counts.map(friendsForTeams).filter((n) => FRIEND_INVITE_SIZES.includes(n));
  const blockedAge = options.age === "under_13" || ageBlocked;
  const block = nameBlock(name);
  const upsell = refused ?? (options.can_create ? null : { reason: options.why_not || "premium_required", upsell: options.upsell ?? null });

  // `passed` is the answer from the check that just closed: the state it set is not readable in this same call yet.
  const create = async (passed = ageOk) => {
    setBusy(true);
    setError(null);
    try {
      const fav = readFavoriteTeam();
      const res = await api.createFriendLeague({
        name: name.trim(),
        teams: teamsForFriends(friends),
        rules,
        sport: "football",
        ...(firstName.trim() ? { display_name: firstName.trim(), team_name: firstName.trim() } : {}),
        ...(fav ? { fav_team: fav } : {}),
      });
      if (res.ok && res.league) {
        router.replace(`/friends/${res.league.code}/invite`);
        return;
      }
      if (res.reason === "age_check_required") {
        // Asking again after the person already passed the check would show nothing at all: say what happened instead.
        if (passed) setError(AGE_RECHECK_MESSAGE);
        else setNeedAge(true);
      } else if (isUpsellReason(res.reason)) setRefused({ reason: res.reason, upsell: res.upsell ?? null });
      else setError(friendReasonMessage(res.reason, res.field));
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  const press = () => {
    if (options.age !== "13_plus" && !ageOk) setNeedAge(true);
    else void create();
  };

  if (needAge && !ageOk) {
    return (
      <main className="page-shell flex flex-col gap-4">
        <h1 className="text-xl font-extrabold">{CREATE_TITLE}</h1>
        <BirthdayCheck
          onPassed={() => {
            setAgeOk(true);
            setNeedAge(false);
            void create(true);
          }}
          onBlocked={() => {
            setAgeBlocked(true);
            setNeedAge(false);
          }}
        />
      </main>
    );
  }

  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <DeskGrid className="gap-4">
      <div className="desk-span flex flex-col gap-1">
        <h1 className="text-xl font-extrabold">{CREATE_TITLE}</h1>
        <p className="text-sm" style={muted}>{CREATE_BODY}</p>
      </div>
      {upsell ? <div className="desk-span"><FriendUpsell reason={upsell.reason} upsell={upsell.upsell} /></div> : null}
      {blockedAge ? <p role="alert" className="desk-span text-sm" style={muted}>{friendReasonMessage("age_blocked")}</p> : null}
      <Surface>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-2 text-sm font-semibold">
            {CREATE_NAME_LABEL}
            <Input value={name} maxLength={FRIEND_NAME_MAX} placeholder="Sunday Regulars" autoComplete="off" onChange={(e) => setName(e.target.value)} />
            <span className="text-caption font-normal" style={muted}>{CREATE_NAME_HINT}</span>
          </label>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            Your first name
            <Input value={firstName} maxLength={20} placeholder="Alex" autoComplete="off" onChange={(e) => setFirstName(e.target.value)} />
            <span className="text-caption font-normal" style={muted}>Optional. Friends see it on your invite.</span>
          </label>
        </div>
      </Surface>
      <Surface>
        <div className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{CREATE_SIZE_LABEL}</h2>
          <SegmentedControl ariaLabel={CREATE_SIZE_LABEL} options={sizes.map((n) => ({ key: String(n), label: String(n) }))} active={String(friends)} onChange={(key) => setFriends(Number(key))} />
          <p className="text-sm" style={muted}>{sizeNote(friends)}</p>
        </div>
      </Surface>
      <Surface className="desk-span">
        <div className="flex flex-col gap-3" role="radiogroup" aria-label={CREATE_RULES_LABEL}>
          <h2 className="text-sm font-semibold">{CREATE_RULES_LABEL}</h2>
          {RULES_CHOICES.map((choice) => (
            <button
              key={choice.key}
              type="button"
              role="radio"
              aria-checked={rules === choice.key}
              disabled={!choice.live}
              onClick={() => setRules(choice.key)}
              className="flex min-h-11 items-start gap-3 rounded-xl p-3 text-left"
              style={{ border: `1px solid ${rules === choice.key ? "var(--color-accent)" : "var(--color-border)"}`, opacity: choice.live ? 1 : 0.7 }}
            >
              <span className="mt-1 inline-block h-4 w-4 flex-none rounded-full" aria-hidden="true" style={{ border: "2px solid var(--color-accent)", background: rules === choice.key ? "var(--color-accent)" : "transparent" }} />
              <span className="flex flex-col gap-1">
                <span className="flex items-center gap-2 text-sm font-bold">
                  {choice.title}
                  {choice.badge ? <Tag label={choice.badge} tone="positive" /> : null}
                </span>
                <span className="text-sm" style={muted}>{choice.body}</span>
              </span>
            </button>
          ))}
        </div>
      </Surface>
      {error ? <div className="desk-span"><ErrorState compact message={error} /></div> : null}
      <div className="desk-span desk-prose mx-auto w-full">
      <Button fullWidth loading={busy} disabled={Boolean(block) || blockedAge || Boolean(upsell)} disabledReason={blockedAge ? friendReasonMessage("age_blocked") : (block ?? undefined)} onClick={() => void requireUsername(() => press(), "Save and create")}>
        {CREATE_CTA}
      </Button>
      </div>
      </DeskGrid>
    </main>
  );
}
