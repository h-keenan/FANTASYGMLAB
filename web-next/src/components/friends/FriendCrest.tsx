import { Crest } from "@/components/Crest";
import { personCrestSeed } from "@/lib/simCrest";
import { friendCrestLetter, friendHandle, type FriendPerson } from "@/lib/simFriends";

/**
 * A person on the Friends pages: a circle in the colour of the username (`personCrestSeed`: the same person is the same colour in every list, leaderboard and chat), with the
 * first letter of the username. Decorative, the @username is printed beside it. Mobile twin: mobile/src/components/friends/FriendCrest.tsx.
 */
export function FriendCrest({ person, size = 40 }: { person: Pick<FriendPerson, "username" | "crest_seed">; size?: number }) {
  return <Crest kind="person" name={friendCrestLetter(person.username)} seed={personCrestSeed(person.username, person.crest_seed)} size={size} />;
}

export { friendHandle };
