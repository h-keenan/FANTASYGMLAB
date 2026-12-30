import React, { useSyncExternalStore } from 'react';

import { bannerDrawnBy, bannerHosts } from '../lib/simBannerHost';
import { toastPortal } from '../lib/toastPortal';

/**
 * Drawn once inside every top-level pop-up's Modal (SheetModal): the toasts and undo notices handed over by ToastSlot while that pop-up
 * is the topmost shown one (lib/toastPortal.ts). A toast raised under an open pop-up is therefore seen, not hidden behind it.
 */
export default function ToastOutlet({ who }: { who: string }) {
  const top = useSyncExternalStore(bannerHosts.subscribe, bannerHosts.top, () => null);
  useSyncExternalStore(toastPortal.subscribe, toastPortal.version, toastPortal.version);
  if (!bannerDrawnBy(top, who)) return null;
  const entries = toastPortal.entries();
  if (!entries.length) return null;
  return (
    <>
      {entries.map((entry) => (
        <React.Fragment key={entry.id}>{entry.node as React.ReactNode}</React.Fragment>
      ))}
    </>
  );
}
