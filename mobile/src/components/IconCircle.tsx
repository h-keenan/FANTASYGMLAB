import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { TabIconName } from '../lib/tabIcons';
import TabIcon from './TabIcon';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** A bare glyph in a fixed square (Apple dark look: no tinted disc, no icon tile; same as IconTile). The name is kept
 * so the callers (GM Orb sheet, Home quick actions, Recap stories, banners, More rows) need no change; `size` is the
 * box the glyph is centred in, so row layouts stay put. */
export default function IconCircle({
  name,
  tab,
  color,
  size = 32,
  iconSize,
  style,
}: {
  name: IconName;
  /** Custom registry glyph (lib/tabIcons.ts); wins over `name`. */
  tab?: TabIconName;
  color: string;
  /** Disc diameter; the icon defaults to half of it. */
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[
        styles.circle,
        { width: size, height: size },
        style,
      ]}
    >
      {tab ? (
        <TabIcon name={tab} size={iconSize ?? Math.round(size * 0.6)} color={color} />
      ) : (
        <Ionicons name={name} size={iconSize ?? Math.round(size * 0.6)} color={color} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center' },
});
