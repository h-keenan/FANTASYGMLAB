import { Platform } from 'react-native';

/**
 * A dashed border style that is only dashed where it draws: Android renders a dashed edge on one side only, or on a hairline,
 * as nothing or as a broken line, so there the line is solid (same colour, same place).
 */
export const DASHED_BORDER: 'dashed' | 'solid' = Platform.OS === 'android' ? 'solid' : 'dashed';
