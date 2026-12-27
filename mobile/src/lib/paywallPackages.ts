import { PACKAGE_TYPE, type PurchasesPackage } from 'react-native-purchases';

// Apple App Store Review Guideline 3.1.2 requires a subscription's length to
// be clearly displayed. `pack.product.title` is whatever display name is
// configured in App Store Connect/Play Console — it is not guaranteed to
// spell out the billing period, so the period shown on this screen is
// derived deterministically from RevenueCat's own `packageType` instead of
// trusting store-side copy to mention it. Keeps LIFETIME/CUSTOM/UNKNOWN safe
// (no current FantasyDesk offering uses them, but this must never render
// blank or throw if one is ever added).
export function packagePeriodLabel(type: PurchasesPackage['packageType']): string {
  switch (type) {
    case PACKAGE_TYPE.ANNUAL:
      return 'Annual';
    case PACKAGE_TYPE.SIX_MONTH:
      return '6 Months';
    case PACKAGE_TYPE.THREE_MONTH:
      return '3 Months';
    case PACKAGE_TYPE.TWO_MONTH:
      return '2 Months';
    case PACKAGE_TYPE.MONTHLY:
      return 'Monthly';
    case PACKAGE_TYPE.WEEKLY:
      return 'Weekly';
    case PACKAGE_TYPE.LIFETIME:
      return 'Lifetime';
    default:
      return '';
  }
}

// Matches the billing cadence a periodLabel implies, for an explicit
// "$X.XX / year" (etc.) price line rather than a bare currency amount with
// no stated interval.
export function packagePriceSuffix(type: PurchasesPackage['packageType']): string {
  switch (type) {
    case PACKAGE_TYPE.ANNUAL:
      return '/yr';
    case PACKAGE_TYPE.SIX_MONTH:
      return '/6mo';
    case PACKAGE_TYPE.THREE_MONTH:
      return '/3mo';
    case PACKAGE_TYPE.TWO_MONTH:
      return '/2mo';
    case PACKAGE_TYPE.MONTHLY:
      return '/mo';
    case PACKAGE_TYPE.WEEKLY:
      return '/wk';
    default:
      return '';
  }
}
