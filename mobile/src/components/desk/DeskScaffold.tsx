import React, { useMemo, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOrbClearance } from '../../lib/orbLayout';
import { FOOTER_SCROLL } from '../../lib/footerScroll';
import { spacing } from '../../theme';

/** The page frame of The Desk, Edit and Learn: no navigator header (they carry their own large title), safe-area top, bar clearance, one scroll. */
export default function DeskScaffold({ children, testID }: { children: ReactNode; testID?: string }) {
  const insets = useSafeAreaInsets();
  const clearance = useOrbClearance();
  const content = useMemo(() => ({ paddingTop: insets.top + spacing.lg, paddingBottom: clearance, paddingHorizontal: spacing.lg, gap: spacing.xl }), [insets.top, clearance]);
  return (
    <View style={styles.root} testID={testID}>
      <ScrollView {...FOOTER_SCROLL} style={styles.root} contentContainerStyle={content} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, backgroundColor: 'transparent' } });
