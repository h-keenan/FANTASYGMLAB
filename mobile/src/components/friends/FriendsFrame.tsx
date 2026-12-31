import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

import GridBackground from '../GridBackground';
import KeyboardAvoid from '../KeyboardAvoid';
import { FOOTER_SCROLL } from '../../lib/footerScroll';
import { useOrbClearance } from '../../lib/orbLayout';
import { spacing } from '../../theme';

/** The page frame of the Friends screens: the app background, one scrolling column under the header, clear of the orb. */
export function FriendsFrame({ children, header }: { children: React.ReactNode; /** The Social page's title and tab row, scrolling with the page. */ header?: React.ReactNode }) {
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const styles = useMemo(() => StyleSheet.create({ root: { flex: 1, backgroundColor: 'transparent' }, content: { paddingHorizontal: spacing.lg, gap: spacing.md } }), []);
  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={{ flex: 1 }}>
        <ScrollView {...FOOTER_SCROLL} style={{ flex: 1 }} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight + spacing.md }]} keyboardShouldPersistTaps="handled">
          {header}
          {children}
        </ScrollView>
      </KeyboardAvoid>
    </View>
  );
}
