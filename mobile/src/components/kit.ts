/**
 * THE kit: the primitives new screens are built from (docs/ui-patterns.md, "UI kit"). Twin of web-next/src/components/ui/kit.ts.
 *
 *   Surface           the card: GlassCard (glass, radius 20, variant / padding / onPress)
 *   ListRow           the list row (avatar, title, subtitle, value or chip, chevron, divider)
 *   Chip              the filter chip (44pt)
 *   Button            the button (five variants)
 *   SegmentedControl  THE tab / segment control for two to four options (the preferred tab control)
 *   Tabs              sheet-style tabs with lazily rendered panels, for a surface that has more to say than one screen
 *
 * Long or scrolling tab strips keep using SegmentedTabBar. Do not add another tab control: extend SegmentedControl.
 */
export { default as Surface } from './GlassCard';
export { default as ListRow, type ListRowProps } from './ListRow';
export { default as Chip } from './Chip';
export { default as Button } from './Button';
export { default as SegmentedControl, type SegmentedControlOption } from './SegmentedControl';
export { default as Tabs } from './Tabs';
