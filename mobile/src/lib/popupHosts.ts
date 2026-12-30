import type { NestedLayerHost } from './nestedLayers';

/**
 * The layer host of every shown top-level pop-up, by the id it registered with lib/simBannerHost.ts (bannerHosts.top() is the topmost).
 * Something that lives at the app root but must appear ABOVE an open pop-up (the confirm dialog, components/DialogHost.tsx) adds itself
 * as a layer of that pop-up's Modal instead of opening a second native Modal.
 */
export const popupHosts = new Map<string, NestedLayerHost>();
