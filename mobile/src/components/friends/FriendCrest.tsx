import React from 'react';

import Crest from '../Crest';
import { personCrestSeed } from '../../lib/simCrest';
import { friendCrestLetter, type FriendPerson } from '../../lib/simFriends';

/** A person on the Friends pages: a circle in the colour of the username (`personCrestSeed`: one person, one colour everywhere), with the first letter of the username. Web twin: web-next/src/components/friends/FriendCrest.tsx. */
export function FriendCrest({ person, size = 40 }: { person: Pick<FriendPerson, 'username' | 'crest_seed'>; size?: number }) {
  return <Crest kind="person" name={friendCrestLetter(person.username)} seed={personCrestSeed(person.username, person.crest_seed)} size={size} />;
}
