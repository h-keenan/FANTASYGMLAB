import { createContext, type ComponentType } from 'react';

/**
 * The banner layer every pop-up draws inside its own Modal, handed down from App.tsx. A slot instead of an import: the shared
 * sheet must not load the Fantasy Sim's banner code (SimMoments itself opens sheets, so importing it back is a cycle).
 */
export const BannerSlotContext = createContext<ComponentType<{ who: string }> | null>(null);
