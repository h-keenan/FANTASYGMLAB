import React, { useMemo, useRef, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

import AppText from './AppText';
import BasketballRecapShareCard, { BB_RECAP_CARD_HEIGHT } from './BasketballRecapShareCard';
import Button from './Button';
import PressableScale from './PressableScale';
import { CARD_WIDTH } from './ShareCardChrome';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { BB_RECAP_COPY, bbRecapShareLines, type BbRecap } from '../lib/basketballRecap';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { shareLink } from '../lib/shareLinks';
import { radii, scrim, spacing, type ThemeColors, FS } from '../theme';
import { TapOutside } from './PopupBackdrop';

const PREVIEW_SCALE = 0.82;

/** Preview + share sheet for the week recap PNG, with a plain-text fallback. Twin of web's useShareImage flow. */
export default function BasketballRecapShareModal({ visible, onClose, recap }: { visible: boolean; onClose: () => void; recap: BbRecap }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const cardRef = useRef<View>(null);
  const [capturing, setCapturing] = useState(false);

  const onShareText = () => {
    const lines = [...bbRecapShareLines(recap, abbreviatePlayerName), shareLink('recap')];
    Share.share({ message: lines.join('\n') }).catch(() => {});
  };

  const onShareImage = async () => {
    if (!cardRef.current) return;
    setCapturing(true);
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile', width: CARD_WIDTH * 3, height: BB_RECAP_CARD_HEIGHT * 3 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: BB_RECAP_COPY.shareTitle });
      else onShareText();
    } catch {
      onShareText();
    } finally {
      setCapturing(false);
    }
  };

  return (
    <SheetModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TapOutside style={styles.backdrop} onPress={onClose}>
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose}>
          <AppText style={styles.title}>{BB_RECAP_COPY.shareTitle}</AppText>
          <View style={styles.previewWrap}>
            <View style={styles.previewScaled}>
              <BasketballRecapShareCard ref={cardRef} recap={recap} />
            </View>
          </View>
          <Button label="Share image" onPress={onShareImage} loading={capturing} style={styles.primary} />
          <PressableScale style={styles.secondary} onPress={onShareText}>
            <AppText style={styles.secondaryText}>Share as text instead</AppText>
          </PressableScale>
          <PressableScale style={styles.secondary} onPress={onClose}>
            <AppText style={styles.closeText}>Cancel</AppText>
          </PressableScale>
        </SwipeDismissCard>
      </TapOutside>
    </SheetModal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: scrim, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    sheet: { backgroundColor: colors.backgroundElevated, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.cardBorder, padding: spacing.lg, alignItems: 'center', width: '100%', maxWidth: 400 },
    title: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.md },
    previewWrap: { width: CARD_WIDTH * PREVIEW_SCALE, height: BB_RECAP_CARD_HEIGHT * PREVIEW_SCALE, overflow: 'hidden' },
    previewScaled: { width: CARD_WIDTH, height: BB_RECAP_CARD_HEIGHT, transform: [{ scale: PREVIEW_SCALE }], transformOrigin: '0 0' },
    primary: { width: '100%', marginTop: spacing.md },
    secondary: { paddingVertical: spacing.sm, marginTop: spacing.xs },
    secondaryText: { color: colors.accent, fontSize: FS.label, fontWeight: '600' },
    closeText: { color: colors.textSecondary, fontSize: FS.label, fontWeight: '600' },
  });
}
