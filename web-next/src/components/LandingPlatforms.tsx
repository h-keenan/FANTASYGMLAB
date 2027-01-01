import { APP_STORE_LINKS, type AppStoreLinks } from "@/lib/appStoreLinks";

/**
 * Where the apps are, in one line. iPhone stays plain "coming soon" text until lib/appStoreLinks.ts has a real App Store URL
 * (never an invented one); Android uses the Play URL with its UTM referrer.
 */
export function LandingPlatforms({ links = APP_STORE_LINKS }: { links?: AppStoreLinks }) {
  return (
    <p className="lv3-apps">
      {links.playStoreUrl ? (
        <a href={links.playStoreUrl} target="_blank" rel="noopener noreferrer" className="tap-link" data-testid="platform-android">
          Android on Google Play
        </a>
      ) : (
        <span data-testid="platform-android">Android coming soon</span>
      )}
      {links.appStoreUrl ? (
        <a href={links.appStoreUrl} target="_blank" rel="noopener noreferrer" className="tap-link" data-testid="platform-ios">
          iPhone on the App Store
        </a>
      ) : (
        <span data-testid="platform-ios">iPhone coming soon</span>
      )}
    </p>
  );
}
