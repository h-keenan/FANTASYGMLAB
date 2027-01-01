"use client";

import { useEffect, useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { SIM_SWITCHES_NONE, type Place, type SimSwitches } from "@/lib/headerPlace";
import { readChatSwitch, readSimSwitches } from "@/lib/simSwitches";

/**
 * Which switchable Sim pages are on, for the side menu and the phone "Where to go" sheet (they list the same rows: lib/headerPlace.ts
 * placeMenuGroup). Read once for everyone and kept a minute, through the same reads the pages use (lib/simSwitches.ts); a switch that has not
 * answered is off, so no row flashes in and then out. It reads nothing outside a Sim place.
 */
const TTL_MS = 60_000;
type Account = Pick<SimSwitches, "daily" | "gauntlet">;

let account: Account = { daily: false, gauntlet: false };
let chats: Record<string, boolean> = {};
let loadedAt = 0;
let inflight = false;
const chatAsked = new Set<string>();
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function loadAccount() {
  if (inflight || Date.now() - loadedAt < TTL_MS) return;
  inflight = true;
  void readSimSwitches({ daily: () => Promise.resolve(api.getDaily()), gauntlet: () => Promise.resolve(api.getGauntlet()) }).then((next) => {
    inflight = false;
    loadedAt = Date.now();
    if (next.daily !== account.daily || next.gauntlet !== account.gauntlet) {
      account = next;
      emit();
    }
  });
}

function loadChat(id: string) {
  if (chatAsked.has(id)) return;
  chatAsked.add(id);
  void readChatSwitch(() => Promise.resolve(api.getLeagueHome(id))).then((on) => {
    if (on) {
      chats = { ...chats, [id]: true };
      emit();
    } else {
      chatAsked.delete(id); // off, or the read failed: the next visit to the league asks again
    }
  });
}

/** The switches for a place: nothing on until answered; `chat` is that league's own. */
export function useSimSwitches(place: Place): SimSwitches {
  const sim = place.kind === "simHome" || place.kind === "solo" || place.kind === "simLeague";
  const leagueId = place.kind === "simLeague" ? place.id : null;
  useEffect(() => {
    if (!sim) return;
    loadAccount();
    if (leagueId) loadChat(leagueId);
  }, [sim, leagueId]);
  const acct = useSyncExternalStore(subscribe, () => account, () => account);
  const chatMap = useSyncExternalStore(subscribe, () => chats, () => chats);
  if (!sim) return SIM_SWITCHES_NONE;
  return { daily: acct.daily, gauntlet: acct.gauntlet, chat: leagueId ? chatMap[leagueId] === true : false };
}

/** Tests only: forget what was read, so the next render asks again. */
export function resetSimSwitchesForTests() {
  account = { daily: false, gauntlet: false };
  chats = {};
  loadedAt = 0;
  inflight = false;
  chatAsked.clear();
  emit();
}
