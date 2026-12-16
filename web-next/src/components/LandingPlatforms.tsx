import { LandingConnectLink } from "@/components/LandingConnectLink";
import { APP_STORE_LINKS, type AppStoreLinks } from "@/lib/appStoreLinks";

/**
 * The three equal platform buttons on the logged-out landing. Server component, so they are in the static HTML.
 * iPhone & iPad stays a disabled "coming soon" tile until lib/appStoreLinks.ts has a real App Store URL (never an
 * invented one); Android uses the Play URL with its UTM referrer; Mac & Windows has no native app, so it opens the
 * web app's existing connect / sign-in entry.
 */
export function LandingPlatforms({ links = APP_STORE_LINKS }: { links?: AppStoreLinks }) {
  return (
    <section aria-label="Choose your device" className="lpx-platforms">
      {links.appStoreUrl ? (
        <a href={links.appStoreUrl} target="_blank" rel="noopener noreferrer" className="lpx-btn onboarding-glass" data-testid="platform-ios">
          <b>iPhone &amp; iPad</b>
          <span>Download on the App Store</span>
        </a>
      ) : (
        <div className="lpx-btn lpx-btn-off onboarding-glass" aria-disabled="true" role="group" aria-label="iPhone and iPad: App Store coming soon" data-testid="platform-ios">
          <b>iPhone &amp; iPad</b>
          <span>App Store: coming soon</span>
        </div>
      )}
      {links.playStoreUrl ? (
        <a href={links.playStoreUrl} target="_blank" rel="noopener noreferrer" className="lpx-btn onboarding-glass" data-testid="platform-android">
          <b>Android</b>
          <span>Get it on Google Play</span>
        </a>
      ) : (
        <div className="lpx-btn lpx-btn-off onboarding-glass" aria-disabled="true" role="group" aria-label="Android: Google Play coming soon" data-testid="platform-android">
          <b>Android</b>
          <span>Google Play: coming soon</span>
        </div>
      )}
      <LandingConnectLink className="lpx-btn lpx-btn-web onboarding-glass" data-testid="platform-web">
        <b>Mac &amp; Windows</b>
        <span>Open in your browser</span>
      </LandingConnectLink>
    </section>
  );
}
