"use client";

import { useEffect, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { FriendCrest } from "@/components/friends/FriendCrest";
import { PageTitle } from "@/components/PageTitle";
import { SimBirthFields } from "@/components/SimBirthFields";
import { SkeletonCard } from "@/components/Skeleton";
import { Surface } from "@/components/ui/kit";
import { useAuth } from "@/context/AuthContext";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { createSingleFlight } from "@/lib/latestRequest";
import { EMPTY_BIRTH, birthBody, type BirthPick } from "@/lib/simBirth";
import { simErrorText } from "@/lib/simErrorText";
import { createCommandIds } from "@/lib/simLeagues";
import {
  FRIEND_ADD_BAD_LINK,
  FRIEND_ADD_BUTTON,
  FRIEND_ADD_DONE,
  FRIEND_ADD_OPEN,
  FRIEND_ADD_SIGNED_OUT,
  FRIEND_ADD_SIGN_IN,
  FRIEND_ADD_TITLE,
  FRIENDS_ACTION_FAILED,
  FRIENDS_LOAD_ERROR,
  FRIENDS_SAVE_AND_ADD,
  FRIENDS_UNDER_13,
  friendHandle,
  friendLinkView,
  friendReasonText,
  friendsErrorOff,
  type FriendFound,
  type FriendLinkView,
} from "@/lib/simFriends";
import { useRouter } from "@/lib/useAppRouter";

const muted = { color: "var(--color-text-secondary)" } as const;

/** The sign-in wall for a Friends page: signed out people sign in (or make an account) and come back to this very page. */
export function FriendsSignedOut({ body }: { body: string }) {
  return (
    <main className="page-shell flex flex-col gap-4">
      <PageTitle page={FRIEND_ADD_TITLE} />
      <EmptyState title={FRIEND_ADD_TITLE} subtitle={body} centered>
        <ButtonLink className="mt-2 self-center" href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()}>{FRIEND_ADD_SIGN_IN}</ButtonLink>
      </EmptyState>
    </main>
  );
}

type Loaded = { view: FriendLinkView; person: FriendFound | null; message: string };

/**
 * /friends/add/<token>: who the link belongs to and one button to add them. Signed out, it asks to sign in or make an account and brings the
 * person back here (the same return path the invite links use); the link itself stays in the address. Mobile twin: mobile/src/screens/FriendAddScreen.tsx.
 */
export function FriendAddPage({ token }: { token: string }) {
  const { session, loading } = useAuth();
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [added, setAdded] = useState(false);
  const [ageAsked, setAgeAsked] = useState(false);
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [flight] = useState(() => createSingleFlight());
  const [ids] = useState(() => createCommandIds());
  const signedIn = Boolean(session);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    api
      .getFriendLink(token)
      .then((res) => {
        if (!live) return;
        setFailed("");
        setLoaded({ view: friendLinkView(res), person: res.person ?? null, message: res.message ?? "" });
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (friendsErrorOff(e)) setLoaded({ view: "off", person: null, message: "" });
        else setFailed(simErrorText(e, FRIENDS_LOAD_ERROR));
      });
    return () => {
      live = false;
    };
  }, [signedIn, token, attempt]);

  if (loading) return <main className="page-shell"><SkeletonCard lines={4} /></main>;
  if (!signedIn) return <FriendsSignedOut body={FRIEND_ADD_SIGNED_OUT} />;
  if (failed) {
    return (
      <main className="page-shell">
        <PageTitle page={FRIEND_ADD_TITLE} />
        <ErrorState bare message={failed} onRetry={() => { setFailed(""); setLoaded(null); setAttempt((n) => n + 1); }} />
      </main>
    );
  }
  if (!loaded) return <main className="page-shell"><PageTitle page={FRIEND_ADD_TITLE} /><SkeletonCard lines={4} /></main>;

  const { view, person } = loaded;
  if (view === "off") return <main className="page-shell"><PageTitle page={FRIEND_ADD_TITLE} /><EmptyState title="Friends are not available yet" subtitle="Check back soon." centered /></main>;
  if (view === "gone") return <main className="page-shell"><PageTitle page={FRIEND_ADD_TITLE} /><EmptyState title={FRIEND_ADD_TITLE} subtitle={FRIEND_ADD_BAD_LINK} centered /></main>;
  if (view === "under_13") return <main className="page-shell"><PageTitle page={FRIEND_ADD_TITLE} /><EmptyState title={FRIEND_ADD_TITLE} subtitle={FRIENDS_UNDER_13} centered /></main>;
  if (view === "failed" || (!person && view !== "age")) return <main className="page-shell"><PageTitle page={FRIEND_ADD_TITLE} /><ErrorState bare message={loaded.message || FRIENDS_LOAD_ERROR} onRetry={() => { setLoaded(null); setAttempt((n) => n + 1); }} /></main>;

  const needAge = view === "age" || ageAsked;
  const sendAge = () => {
    const body = birthBody(birth);
    if (!body) return;
    void flight.run(async () => {
      setBusy(true);
      setError("");
      try {
        const res = await api.postFriendsAge(body).catch((e: unknown) => ({ ok: false, reason: "x", message: simErrorText(e, FRIENDS_ACTION_FAILED) }));
        if (res.ok) {
          setBirth(EMPTY_BIRTH);
          setAgeAsked(false);
          setLoaded(null);
          setAttempt((n) => n + 1);
        } else if (res.reason === "under_13") {
          setBirth(EMPTY_BIRTH);
          setLoaded({ view: "under_13", person: null, message: "" });
        } else setError(friendReasonText(res.reason, res.message)); // what was typed stays, so it can be fixed or sent again
      } finally {
        setBusy(false);
      }
    });
  };

  const add = () => {
    void flight.run(async () => {
      setBusy(true);
      setError("");
      try {
        await requireUsername(async () => {
          const res = await api.addFriendByLink(token, ids.idFor("add"));
          if (res.ok || res.reason === "already_friends") {
            ids.settle("add");
            setAdded(true);
          } else if (res.reason === "age_needed") setAgeAsked(true);
          else setError(friendReasonText(res.reason, res.message));
        }, FRIENDS_SAVE_AND_ADD);
      } catch (e) {
        setError(simErrorText(e, FRIENDS_ACTION_FAILED));
      } finally {
        setBusy(false);
      }
    });
  };

  if (needAge) {
    return (
      <main className="page-shell flex flex-col gap-4">
        <PageTitle page={FRIEND_ADD_TITLE} />
        <Surface testId="friend-add-age">
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); sendAge(); }}>
            <SimBirthFields value={birth} onChange={setBirth} />
            {error ? <p role="alert" className="m-0 text-sm" style={muted} data-testid="friend-add-age-error">{error}</p> : null}
            <Button type="submit" fullWidth loading={busy} disabled={!birthBody(birth)}>Continue</Button>
          </form>
        </Surface>
      </main>
    );
  }

  const done = added || view === "already";
  const who = person ? friendHandle(person.username) : "";
  return (
    <main className="page-shell flex flex-col gap-4">
      <PageTitle page={FRIEND_ADD_TITLE} />
      <Surface variant="primary" testId="friend-add-card">
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          {person ? <FriendCrest person={person} size={72} /> : null}
          <h1 className="m-0 text-xl font-extrabold" data-testid="friend-add-who">{who}</h1>
          <p className="m-0 text-sm" style={muted}>
            {done ? FRIEND_ADD_DONE : view === "self" ? "This is your own link." : view === "requested" ? "You already asked this person." : "Shared a friend link with you."}
          </p>
          {error ? <p role="alert" className="m-0 text-sm" style={muted} data-testid="friend-add-error">{error}</p> : null}
          {done ? (
            <Button fullWidth onClick={() => router.push("/friends")}>{FRIEND_ADD_OPEN}</Button>
          ) : view === "ready" ? (
            <Button fullWidth loading={busy} onClick={add}>{FRIEND_ADD_BUTTON}</Button>
          ) : (
            <Button fullWidth variant="secondary" onClick={() => router.push("/friends")}>{FRIEND_ADD_OPEN}</Button>
          )}
        </div>
      </Surface>
    </main>
  );
}
