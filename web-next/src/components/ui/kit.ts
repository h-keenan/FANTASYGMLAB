/**
 * THE kit: the primitives new screens are built from (docs/ui-patterns.md, "UI kit"). Twin of mobile/src/components/kit.ts.
 *
 *   Surface           the card (glass, radius 20, variant / padding / onPress)
 *   ListRow           the list row (avatar, title, subtitle, value or chip, chevron, divider)
 *   Chip              the filter chip (44px)
 *   Button            the button (five variants; `Button` lives one folder up)
 *   SegmentedControl  THE tab / segment control for two to four options (the preferred tab control)
 *   Tabs              sheet-style tabs with lazily rendered panels, for a surface that has more to say than one screen
 *
 * Long or scrolling tab strips keep using PillRow. Do not add another tab control: extend SegmentedControl.
 */
export { Surface } from "./Surface";
export { ListRow, type ListRowProps } from "./ListRow";
export { Chip } from "./Chip";
export { SegmentedControl, type SegmentedControlOption } from "./SegmentedControl";
export { Button, ButtonLink, type ButtonVariant } from "../Button";
export { Tabs } from "../Tabs";
