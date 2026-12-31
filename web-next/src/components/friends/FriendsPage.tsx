"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { FriendCrest } from "@/components/friends/FriendCrest";
import { useFriendsStore } from "@/components/friends/useFriends";
import { Input } from "@/components/Input";
import { PageTitle } from "@/components/PageTitle";
import { SectionHeading } from "@/components/SectionHeading";
import { SimBirthFields } from "@/components/SimBirthFields";
import { SkeletonList } from "@/components/Skeleton";
import { Toggle } from "@/components/Toggle";
import { CompactModule } from "@/components/ui/CompactModule";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { Icon } from "@/components/ui/Icon";
import { ListRow, Surface } from "@/components/ui/kit";
import { Sheet } from "@/components/ui/Sheet";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { EMPTY_BIRTH, birthBody, type BirthPick } from "@/lib/simBirth";
import { shareInvite } from "@/lib/shareInvite";
import {
  FRIENDS_ACCEPT,
  FRIENDS_ADD,
  FRIENDS_ALLOW_LABEL,
  FRIENDS_ALLOW_OFF,
  FRIENDS_ALLOW_ON,
  FRIENDS_BLOCK,
  FRIENDS_BLOCK_PROMPT,
  FRIENDS_CANCEL,
  FRIENDS_DECLINE,
  FRIENDS_EMPTY_BODY,
  FRIENDS_EMPTY_TITLE,
  FRIENDS_FIND_BUTTON,
  FRIENDS_FIND_LABEL,
  FRIENDS_INVITES,
  FRIENDS_KEEP,
  FRIENDS_LINK_COPIED,
  FRIENDS_LINK_NOTE,
  FRIENDS_LINK_RESET,
  FRIENDS_LINK_RESET_NOTE,
  FRIENDS_LINK_SHARE_TEXT,
  FRIENDS_LINK_TITLE,
  FRIENDS_LIST,
  FRIENDS_NAME_PLACEHOLDER,
  FRIENDS_REMOVE,
  FRIENDS_REMOVE_PROMPT,
  FRIENDS_REQUESTS,
  FRIENDS_SAVE_AND_ADD,
  FRIENDS_SENT,
  FRIENDS_SEE_MORE,
  FRIENDS_SHARE_LABEL,
  FRIENDS_SUGGESTED,
  FRIENDS_TITLE,
  FRIENDS_UNDER_13,
  FRIENDS_VIEW,
  friendFindAction,
  friendHandle,
  friendLinkUrl,
  friendSubLine,
  friendsTotalLine,
  type FriendLeagueInvite,
  type FriendListRow,
  type FriendPerson,
} from "@/lib/simFriends";
import type { FriendsStore } from "@/lib/simFriendsStore";

const muted = { color: "var(--color-text-secondary)" } as const;

/** One person: crest, @username and their line, with whatever buttons the row has. */
function PersonRow({ person, line, trailing, onPress, label }: { person: FriendPerson; line?: string; trailing?: ReactNode; onPress?: () => void; label?: string }) {
  return (
    <ListRow
      avatar={<FriendCrest person={person} />}
      title={friendHandle(person.username)}
      subtitle={line ?? friendSubLine(person)}
      trailing={trailing}
      chevron={Boolean(onPress) && !trailing}
      onPress={onPress}
      ariaLabel={label}
    />
  );
}

function SectionBlock({ title, count, children, testId }: { title: string; count?: string; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title} data-testid={testId}>
      <SectionHeading action={count ? <span className="text-sm font-bold" style={{ color: "var(--color-accent)" }}>{count}</span> : undefined}>{title}</SectionHeading>
      {children}
    </section>
  );
}

/** The age question, once, before anything about friends is shown. Only month and year leave the screen and nothing is kept on the device. */
function AgeStep({ store, error }: { store: FriendsStore; error: string }) {
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [busy, setBusy] = useState(false);
  const body = birthBody(birth);
  return (
    <main className="page-shell flex flex-col gap-4">
      <PageTitle page={FRIENDS_TITLE} />
      <Surface testId="friends-age">
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            if (!body || busy) return;
            setBusy(true);
            await store.submitAge(body);
            setBirth(EMPTY_BIRTH);
            setBusy(false);
          }}
        >
          <SimBirthFields value={birth} onChange={setBirth} invalid={Boolean(error)} />
          {error ? <p role="alert" className="m-0 text-sm" style={muted}>{error}</p> : null}
          <Button type="submit" fullWidth loading={busy} disabled={!body}>Continue</Button>
        </form>
      </Surface>
    </main>
  );
}

/** Your link: share it, make a new one, and the switch for who can send you a request. */
function LinkSheet({ open, onClose, store, link, allow, busy }: { open: boolean; onClose: () => void; store: FriendsStore; link: { token: string; path: string }; allow: boolean; busy: string[] }) {
  const requireUsername = useRequireUsername();
  const [note, setNote] = useState("");
  const url = link.path ? friendLinkUrl(link.path) : "";
  return (
    <Sheet open={open} onClose={onClose} title={FRIENDS_LINK_TITLE} description={FRIENDS_LINK_NOTE} size="sm" testId="friends-link-sheet">
      <div className="flex flex-col gap-4">
        <Surface padding="md">
          <p className="m-0 break-all text-sm" style={muted} data-testid="friends-link-url">{url}</p>
        </Surface>
        <Button
          fullWidth
          disabled={!url}
          onClick={async () => {
            const gated = await requireUsername(() => shareInvite(`${FRIENDS_LINK_SHARE_TEXT}: ${url}`), "Save and share");
            if (gated.ran && gated.value === "copied") setNote(FRIENDS_LINK_COPIED);
            else setNote("");
          }}
        >
          {FRIENDS_SHARE_LABEL}
        </Button>
        {note ? <p role="status" className="m-0 text-center text-sm" style={muted}>{note}</p> : null}
        <ConfirmInPlace
          variant="row"
          mode="ask"
          label={FRIENDS_LINK_RESET}
          prompt={FRIENDS_LINK_RESET_NOTE}
          confirmLabel={FRIENDS_LINK_RESET}
          keepLabel={FRIENDS_KEEP}
          buttonVariant="secondary"
          disabled={busy.includes("link")}
          onConfirm={() => store.resetLink()}
          testId="friends-link-reset"
        />
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-bold">{FRIENDS_ALLOW_LABEL}</span>
            <span className="text-xs" style={muted}>{allow ? FRIENDS_ALLOW_ON : FRIENDS_ALLOW_OFF}</span>
          </div>
          <Toggle checked={allow} label={FRIENDS_ALLOW_LABEL} disabled={busy.includes("settings")} onChange={(next) => void store.setAllowRequests(next)} />
        </div>
      </div>
    </Sheet>
  );
}

/** A friend: remove or block, each asked in place. */
function FriendSheet({ person, open, onClose, store }: { person: FriendListRow | null; open: boolean; onClose: () => void; store: FriendsStore }) {
  const shown = person;
  if (!shown) return null;
  return (
    <Sheet open={open} onClose={onClose} title={friendHandle(shown.username)} description={friendSubLine(shown) || undefined} size="sm" testId="friend-sheet">
      <div className="flex flex-col gap-3">
        <div className="flex justify-center"><FriendCrest person={shown} size={72} /></div>
        <ConfirmInPlace
          variant="row"
          mode="ask"
          label={FRIENDS_REMOVE}
          prompt={FRIENDS_REMOVE_PROMPT}
          confirmLabel={FRIENDS_REMOVE}
          keepLabel={FRIENDS_KEEP}
          onConfirm={async () => {
            const ok = await store.remove(shown);
            if (ok) onClose();
            return ok;
          }}
          testId="friend-remove"
        />
        <ConfirmInPlace
          variant="row"
          mode="ask"
          label={FRIENDS_BLOCK}
          prompt={FRIENDS_BLOCK_PROMPT}
          confirmLabel={FRIENDS_BLOCK}
          keepLabel={FRIENDS_KEEP}
          onConfirm={async () => {
            const ok = await store.block(shown);
            if (ok) onClose();
            return ok;
          }}
          testId="friend-block"
        />
      </div>
    </Sheet>
  );
}

function InviteRow({ invite }: { invite: FriendLeagueInvite }) {
  return (
    <PersonRow
      person={invite}
      line={invite.sub || `${invite.league.name}, ${invite.league.seats_filled} of ${invite.league.seats_total} seats`}
      trailing={<ButtonLink href={`/sim-lobby/${encodeURIComponent(invite.league.code)}`} size="sm" aria-label={`${FRIENDS_VIEW} ${invite.league.name}`}>{FRIENDS_VIEW}</ButtonLink>}
    />
  );
}

/**
 * The Friends page: find by exact username, your link, requests, league invites, friends, requests you sent and suggestions. The words and
 * every rule come from lib/simFriends.ts and lib/simFriendsStore.ts, the same ones the app uses. Mobile twin: mobile/src/screens/FriendsScreen.tsx.
 */
export function FriendsPage() {
  const { store, snap } = useFriendsStore();
  const requireUsername = useRequireUsername();
  const [name, setName] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [picked, setPicked] = useState<FriendListRow | null>(null);
  const [pickedOpen, setPickedOpen] = useState(false);
  const asked = useRef(false);

  // After the age answer comes the username step (once, when none is saved). Closing it is fine: the buttons ask again when used.
  useEffect(() => {
    if (snap.phase !== "ready" || asked.current) return;
    asked.current = true;
    void requireUsername(() => true, FRIENDS_SAVE_AND_ADD);
  }, [snap.phase, requireUsername]);

  if (snap.phase === "loading") {
    return (
      <main className="page-shell">
        <PageTitle page={FRIENDS_TITLE} />
        <SkeletonList label="Loading friends" count={4} />
      </main>
    );
  }
  if (snap.phase === "error") {
    return (
      <main className="page-shell">
        <PageTitle page={FRIENDS_TITLE} />
        <ErrorState bare message={snap.error} onRetry={() => void store.load()} />
      </main>
    );
  }
  if (snap.phase === "off") {
    return (
      <main className="page-shell">
        <PageTitle page={FRIENDS_TITLE} />
        <EmptyState title="Friends are not available yet" subtitle="Check back soon." centered />
      </main>
    );
  }
  if (snap.phase === "under_13") {
    return (
      <main className="page-shell">
        <PageTitle page={FRIENDS_TITLE} />
        <EmptyState title={FRIENDS_TITLE} subtitle={FRIENDS_UNDER_13} centered />
      </main>
    );
  }
  if (snap.phase === "age") return <AgeStep store={store} error={snap.ageError} />;

  const d = snap.data;
  if (!d) return null;
  const busy = snap.busy;
  const isBusy = (key: string) => busy.includes(key);
  const found = snap.find;
  const action = found.person ? friendFindAction(found.person.state) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void requireUsername(() => store.find(name), FRIENDS_SAVE_AND_ADD);
  };

  const findBlock = (
    <div className="flex flex-col gap-2" data-testid="friends-find">
      <form className="flex items-center gap-2" onSubmit={submit} role="search">
        <label className="relative flex min-w-0 flex-1 items-center">
          <span className="sr-only">{FRIENDS_FIND_LABEL}</span>
          <span className="pointer-events-none absolute left-3" style={{ color: "var(--color-text-muted)" }}><Icon name="search" size="md" /></span>
          <Input
            className="w-full pl-10"
            value={name}
            placeholder={FRIENDS_FIND_LABEL}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            onChange={(e) => {
              setName(e.target.value);
              if (found.status !== "idle") store.clearFind();
            }}
            data-testid="friends-find-input"
            aria-label={FRIENDS_FIND_LABEL}
          />
        </label>
        <button type="button" onClick={() => setLinkOpen(true)} aria-label={FRIENDS_SHARE_LABEL} className="glass-input inline-flex shrink-0 items-center justify-center" style={{ width: "var(--control-min-height)", height: "var(--control-min-height)", color: "var(--color-text-primary)" }} data-testid="friends-share">
          <Icon name="share" size="md" />
        </button>
        <button type="submit" hidden aria-hidden="true" tabIndex={-1}>{FRIENDS_FIND_BUTTON}</button>
      </form>
      {found.status === "busy" ? <p role="status" className="m-0 text-sm" style={muted}>Looking</p> : null}
      {found.status === "error" ? <p role="alert" className="m-0 text-sm" style={muted} data-testid="friends-find-error">{found.message}</p> : null}
      {found.person && action ? (
        <Surface padding="none" testId="friends-found">
          <PersonRow
            person={found.person}
            line={action.line}
            trailing={
              action.kind === "none" ? undefined : (
                <Button
                  size="sm"
                  loading={isBusy(`${action.kind}:${found.person.username.toLowerCase()}`)}
                  onClick={() => {
                    const person = found.person!;
                    void requireUsername(() => (action.kind === "accept" ? store.accept(person) : store.send(person)), FRIENDS_SAVE_AND_ADD);
                  }}
                >
                  {action.label}
                </Button>
              )
            }
          />
        </Surface>
      ) : null}
    </div>
  );

  const requests = d.requests_in.length ? (
    <SectionBlock title={FRIENDS_REQUESTS} testId="friends-requests">
      <Surface padding="none">
        {d.requests_in.map((p) => (
          <PersonRow
            key={p.username}
            person={p}
            trailing={
              <span className="flex items-center gap-2">
                <Button size="sm" loading={isBusy(`accept:${p.username.toLowerCase()}`)} onClick={() => void requireUsername(() => store.accept(p), FRIENDS_SAVE_AND_ADD)} aria-label={`${FRIENDS_ACCEPT} ${friendHandle(p.username)}`}>{FRIENDS_ACCEPT}</Button>
                <button type="button" onClick={() => void store.decline(p)} disabled={isBusy(`decline:${p.username.toLowerCase()}`)} aria-label={`${FRIENDS_DECLINE} ${friendHandle(p.username)}`} className="glass-input inline-flex items-center justify-center rounded-full" style={{ width: "var(--touch-target-min)", height: "var(--touch-target-min)", color: "var(--color-text-secondary)" }}>
                  <Icon name="close" size="md" />
                </button>
              </span>
            }
          />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  const invites = d.league_invites.length ? (
    <SectionBlock title={FRIENDS_INVITES} testId="friends-invites">
      <Surface padding="none">
        {d.league_invites.map((i) => (
          <InviteRow key={`${i.username}:${i.league.code}`} invite={i} />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  const list = (
    <SectionBlock title={FRIENDS_LIST} count={friendsTotalLine(d.friends.total)} testId="friends-list">
      {d.friends.items.length ? (
        <>
          <Surface padding="none">
            {d.friends.items.map((p) => (
              <PersonRow key={p.username} person={p} onPress={() => { setPicked(p); setPickedOpen(true); }} label={`${friendHandle(p.username)}, ${friendSubLine(p)}`} />
            ))}
          </Surface>
          {d.friends.has_more ? (
            <Button variant="secondary" fullWidth loading={isBusy("more")} onClick={() => void store.loadMore()}>{FRIENDS_SEE_MORE}</Button>
          ) : null}
        </>
      ) : (
        <EmptyState title={FRIENDS_EMPTY_TITLE} subtitle={FRIENDS_EMPTY_BODY} />
      )}
    </SectionBlock>
  );

  const sent = d.requests_out.length ? (
    <CompactModule
      id="friends.sent"
      title={FRIENDS_SENT}
      label={FRIENDS_SENT}
      parts={[{ key: "n", text: d.requests_out.length === 1 ? "1 waiting" : `${d.requests_out.length} waiting`, strong: true }]}
      persist={false}
      testId="friends-sent"
    >
      <Surface padding="none">
        {d.requests_out.map((p) => (
          <PersonRow key={p.username} person={p} line={p.sub || "Waiting for an answer"} trailing={<Button size="sm" variant="ghost" loading={isBusy(`cancel:${p.username.toLowerCase()}`)} onClick={() => void store.cancel(p)} aria-label={`${FRIENDS_CANCEL} request to ${friendHandle(p.username)}`}>{FRIENDS_CANCEL}</Button>} />
        ))}
      </Surface>
    </CompactModule>
  ) : null;

  const suggestions = snap.suggestions.length ? (
    <SectionBlock title={FRIENDS_SUGGESTED} testId="friends-suggestions">
      <Surface padding="none">
        {snap.suggestions.map((p) => (
          <PersonRow key={p.username} person={p} trailing={<Button size="sm" variant="secondary" loading={isBusy(`send:${p.username.toLowerCase()}`)} onClick={() => void requireUsername(() => store.send(p), FRIENDS_SAVE_AND_ADD)} aria-label={`${FRIENDS_ADD} ${friendHandle(p.username)}`}>{FRIENDS_ADD}</Button>} />
        ))}
      </Surface>
    </SectionBlock>
  ) : null;

  return (
    <main className="page-shell flex flex-col gap-4">
      <PageTitle page={FRIENDS_TITLE} hideHeading />
      <h1 className="text-xl font-extrabold">{FRIENDS_TITLE}</h1>
      {snap.notice ? <p role="alert" className="m-0 text-sm" style={muted} data-testid="friends-notice">{snap.notice}</p> : null}
      <DeskColumns
        sideSize="wide"
        main={
          <>
            {findBlock}
            {requests}
            {invites}
            {list}
          </>
        }
        side={
          <>
            {sent}
            {suggestions}
          </>
        }
      />
      <LinkSheet open={linkOpen} onClose={() => setLinkOpen(false)} store={store} link={d.link} allow={d.allow_requests} busy={busy} />
      <FriendSheet person={picked} open={pickedOpen} onClose={() => setPickedOpen(false)} store={store} />
    </main>
  );
}
