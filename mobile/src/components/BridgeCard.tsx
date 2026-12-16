import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { trackBridgeCardTapped, trackBridgeCardViewed } from '../lib/beginnerAnalytics';
import { BRIDGE_CARD, bridgeCardSummary, bridgeMilestone, showsBridgeCard } from '../lib/beginnerBridge';
import { GUIDE_APP_ROUTE } from '../lib/firstLeagueGuide';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { spacing, FS } from '../theme';

/**
 * "Ready for a real league?" (twin of web-next's BridgeCard): ONE compact card on the practice-season home, for
 * new_to_fantasy and beginner accounts only, once three weeks are finished or the season is done. It opens the existing
 * "Start your first league" guide screen, not a second guide. Rules and copy: lib/beginnerBridge.ts.
 */
export default function BridgeCard({ game }: { game: { phase?: string | null; week?: number | null } }) {
  const { level } = useExperienceLevel();
  const { colors } = useThemeMode();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const milestone = bridgeMilestone(game);
  const visible = showsBridgeCard(level, milestone) && milestone !== null;
  useEffect(() => {
    if (visible && milestone) trackBridgeCardViewed(milestone);
  }, [visible, milestone]);
  if (!visible || !milestone) return null;
  return (
    <CompactModule id="sim.bridge_card" testID="bridge-card" title={BRIDGE_CARD.title} icon="today" parts={[{ key: 's', text: bridgeCardSummary(milestone) }]}>
      <View style={styles.body}>
        <AppText style={{ fontSize: FS.body, color: colors.textSecondary }}>{BRIDGE_CARD.body}</AppText>
        <Button
          label={BRIDGE_CARD.cta}
          onPress={() => {
            trackBridgeCardTapped(milestone);
            navigation.navigate(GUIDE_APP_ROUTE);
          }}
        />
      </View>
    </CompactModule>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm },
});
