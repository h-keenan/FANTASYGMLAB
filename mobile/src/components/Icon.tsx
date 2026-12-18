import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import { ICON_GRID, ICON_STROKE_WIDTH, iconA11y, resolveIconSize, type IconName, type IconPx, type IconSize } from '../lib/iconNames';
import { ICON_PATHS } from '../lib/iconPaths';
import { useThemeMode } from '../context/ThemeModeContext';

/**
 * THE generic UI icon (chevrons, close, check, ...). Draws the shared 24-grid path table (lib/iconPaths.ts, byte-identical with web)
 * with react-native-svg. Color comes from the `color` prop and defaults to the theme's secondary text. Decorative (hidden from
 * assistive tech) unless `accessibilityLabel` is passed; when the icon is the only content of a Pressable, label the Pressable instead.
 * Twin: web-next/src/components/ui/Icon.tsx.
 */
export type IconProps = {
  name: IconName;
  /** sm 16 / md 20 / lg 24 (or the matching pixel token). */
  size?: IconSize | IconPx;
  color?: string;
  accessibilityLabel?: string;
};

export default function Icon({ name, size, color, accessibilityLabel }: IconProps) {
  const { colors } = useThemeMode();
  const px = resolveIconSize(size);
  const tint = color ?? colors.textSecondary;
  const a11y = iconA11y(accessibilityLabel);
  const a11yProps = a11y.hidden
    ? ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const)
    : ({ accessible: true, accessibilityRole: 'image', accessibilityLabel: a11y.label } as const);
  return (
    <Svg
      width={px}
      height={px}
      viewBox={`0 0 ${ICON_GRID} ${ICON_GRID}`}
      fill="none"
      stroke={tint}
      strokeWidth={ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...a11yProps}
    >
      {ICON_PATHS[name].map((e, i) => {
        const paint = e.filled ? { fill: tint, stroke: 'none' } : {};
        const attrs = e.attrs as Record<string, never>;
        return e.tag === 'circle' ? <Circle key={i} {...attrs} {...paint} /> : <Path key={i} {...attrs} {...paint} />;
      })}
    </Svg>
  );
}

export { Icon };
