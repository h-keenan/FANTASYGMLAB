import { SimCrest } from "@/components/SimCrest";
import { friendCrestLetter, friendHandle, type FriendPerson } from "@/lib/simFriends";

/**
 * A person on the Friends pages: the crest drawn from the server's crest seed (the same name always draws the same crest), with the first
 * letter of the username on it. Decorative, the @username is printed beside it. Mobile twin: mobile/src/components/friends/FriendCrest.tsx.
 */
export function FriendCrest({ person, size = 40 }: { person: Pick<FriendPerson, "username" | "crest_seed">; size?: number }) {
  return <SimCrest name={person.crest_seed} letter={friendCrestLetter(person.username)} size={size} />;
}

export { friendHandle };
