"use client";

import { useState } from "react";

import { Button } from "@/components/Button";
import { CommunityTab } from "@/components/CommunityTab";
import { FriendsTab } from "@/components/friends/FriendsPage";
import { SocialChats } from "@/components/friends/SocialChats";
import { useFriendsCount, useFriendsStore } from "@/components/friends/useFriends";
import { PageTitle } from "@/components/PageTitle";
import { PillRow } from "@/components/PillRow";
import { FRIENDS_SHARE_LABEL } from "@/lib/simFriends";
import { NO_SOCIAL_COUNTS, SOCIAL_SHARE_LINK, SOCIAL_TITLE, socialTabFrom, socialTabs, socialTabText, type SocialTab } from "@/lib/simSocial";
import { socialHref } from "@/lib/placeRoutes";
import { usePlace } from "@/lib/usePlace";
import { useBottomPillContext } from "@/lib/useBottomPillContext";
import { useSearchParams } from "@/lib/useSearchParams";
import { useRouter } from "@/lib/useAppRouter";

/**
 * Social: one home for people (route /friends; `/community` opens its Community tab). Tabs: Friends, Chats, Community, deep-linkable with
 * `?tab=`. With friends switched off the page is Community alone. On phones the tabs live in the bottom bar (useBottomPillContext); the
 * in-page row only shows when the bar is not there. Tabs carry counts (Friends = requests plus league invites, Chats = unread).
 * Mobile twin: mobile/src/screens/FriendsScreen.tsx.
 */
export function SocialPage() {
  const router = useRouter();
  const params = useSearchParams();
  const counts = useFriendsCount();
  const { store, snap } = useFriendsStore();
  const [linkOpen, setLinkOpen] = useState(false);
  const live = snap.phase !== "off" && counts.status !== "off";
  const tab = socialTabFrom(params?.get("tab"), live);
  const models = socialTabs(live, { ...NO_SOCIAL_COUNTS, count: snap.data?.badge ?? counts.count, chat_unread: counts.chatUnread });
  const { place } = usePlace(false);
  const go = (key: string) => router.replace(socialHref(key as SocialTab, place), { scroll: false });
  const pillOwnsTabs = useBottomPillContext(
    live
      ? { id: "social", label: "Social sections", tabs: models.map((m) => ({ key: m.key, label: m.label, badge: m.badge || undefined })), activeKey: tab, onSelect: go }
      : null,
  );
  const canShare = live && tab === "friends" && snap.phase === "ready" && Boolean(snap.data);
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <PageTitle page={SOCIAL_TITLE} hideHeading />
      {/* The header carries the page's one title (its h1); the body only keeps the share action. */}
      {canShare ? (
        <div className="flex items-center justify-end gap-3">
          <Button variant="secondary" size="sm" onClick={() => setLinkOpen(true)} aria-label={FRIENDS_SHARE_LABEL} data-testid="friends-share">{SOCIAL_SHARE_LINK}</Button>
        </div>
      ) : null}
      {live && !pillOwnsTabs ? (
        <PillRow glass variant="scroll" ariaLabel="Social sections" active={tab} onSelect={go} options={models.map((m) => ({ label: socialTabText(m), value: m.key }))} />
      ) : null}
      {tab === "friends" && live ? <FriendsTab store={store} snap={snap} linkOpen={linkOpen} onLinkClose={() => setLinkOpen(false)} /> : null}
      {tab === "chats" && live ? <SocialChats /> : null}
      {tab === "community" ? <CommunityTab /> : null}
    </main>
  );
}
