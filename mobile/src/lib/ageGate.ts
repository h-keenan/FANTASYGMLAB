import AsyncStorage from '@react-native-async-storage/async-storage';
import { AGE_BLOCK_KEY, ageBlockActive } from './ageBlock';

const KEY = 'fgl:age-gate-passed';
export const MINIMUM_AGE = 13;

/**
 * COPPA age-gate: FantasyDesk isn't directed at children, but with no age
 * check at all a signup flow (email, Apple, Google) can't distinguish an
 * adult from a child. This is a device-local, one-time gate shown before
 * LoginScreen's actual auth UI — a neutral date-of-birth entry, not a "I am
 * 13+" checkbox (which the FTC treats as coaching the answer, not a real
 * age check). Nothing about the entered date is persisted anywhere, on
 * device or server: only a plain "this device already cleared the gate" flag,
 * so a returning adult isn't asked again every launch, or the time an under-13
 * answer was given (ageBlock.ts), so a second birthday can't undo it.
 */
export async function hasPassedAgeGate(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === 'true';
  } catch {
    return false;
  }
}

export async function setPassedAgeGate(): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, 'true');
  } catch {
    // Best-effort — worst case the gate shows again next launch.
  }
}

/** True while an earlier under-13 answer on this device still stands. */
export async function isAgeBlocked(): Promise<boolean> {
  try {
    return ageBlockActive(await AsyncStorage.getItem(AGE_BLOCK_KEY), Date.now());
  } catch {
    return false;
  }
}

export async function setAgeBlocked(): Promise<void> {
  try {
    await AsyncStorage.setItem(AGE_BLOCK_KEY, String(Date.now()));
  } catch {
    // Best-effort: the block still holds for this visit.
  }
}

export function calculateAge(birthDate: Date, today: Date = new Date()): number {
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age -= 1;
  }
  return age;
}
