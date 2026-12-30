import { getLastLeague } from './lastLeague';

/** Opens Today for the last league opened (else Leagues). For code that has no screen to hand (a push tap with no target of its own). */
export async function openToday(nav: { navigate: (name: string, params?: object) => void }): Promise<void> {
  const last = await getLastLeague();
  if (last) nav.navigate('Dashboard', last);
  else nav.navigate('Home');
}
