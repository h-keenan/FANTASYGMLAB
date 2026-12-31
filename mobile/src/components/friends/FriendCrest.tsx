import React from 'react';

import SimCrest from '../SimCrest';
import { friendCrestLetter, type FriendPerson } from '../../lib/simFriends';

/** A person on the Friends pages: the crest drawn from the server's crest seed, with the first letter of the username. Web twin: web-next/src/components/friends/FriendCrest.tsx. */
export function FriendCrest({ person, size = 40 }: { person: Pick<FriendPerson, 'username' | 'crest_seed'>; size?: number }) {
  return <SimCrest name={person.crest_seed} letter={friendCrestLetter(person.username)} size={size} />;
}
