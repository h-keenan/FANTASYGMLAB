import React, { useMemo, useRef, useState } from 'react';
import { Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PressableScale from './PressableScale';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

import AppText from './AppText';
import Button from './Button';
import { CARD_WIDTH } from './ShareCardChrome';
import SimReviewShareCard, { SIM_REVIEW_CARD_HEIGHT } from './SimReviewShareCard';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { shareLink } from '../lib/shareLinks';
import { reviewShareLines, type ReviewSection, type ReviewShareModel } from '../lib/simReview';
import { radii, scrim, spacing, type ThemeColors, FS } from '../theme';
import { TapOutside } from './PopupBackdrop';

const PREVIEW_SCALE = 0.82;
// Title, padding, the three buttons and the backdrop's own padding around the preview.
const SHEET_CHROME_HEIGHT = 300;
const MIN_PREVIEW_SCALE = 0.4;

/** Preview + share sheet for the Season in Review PNG, with a plain-text fallback. */
export default function SimReviewShareModal({
  visible,
  onClose,
  model,
  sections,
  title = 'Share your season',
  textLines,
}: {
  visible: boolean;
  onClose: () => void;
  model: ReviewShareModel;
  sections: readonly ReviewSection[];
  /** The sheet title (a week result reuses this card). */
  title?: string;
  /** Replaces the plain-text share lines (the season text mentions the grade). */
  textLines?: string[];
}) {
  const { colors } = useThemeMode();
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // The preview shrinks to what is left of the screen (a small phone), so the buttons are never pushed off the bottom.
  const scale = Math.max(MIN_PREVIEW_SCALE, Math.min(PREVIEW_SCALE, (height - insets.top - insets.bottom - SHEET_CHROME_HEIGHT) / SIM_REVIEW_CARD_HEIGHT, (width - spacing.lg * 4) / CARD_WIDTH));
  const styles = useMemo(() => createStyles(colors, scale), [colors, scale]);
  const cardRef = useRef<View>(null);
  const [capturing, setCapturing] = useState(false);

  const onShareImage = async () => {
    if (!cardRef.current) return;
    setCapturing(true);
    try {
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile', width: CARD_WIDTH * 3, height: SIM_REVIEW_CARD_HEIGHT * 3 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: title });
      // Image sharing is unavailable on this device: share the text and link instead of doing nothing.
      else onShareText();
    } catch {
      // Capture or the image share failed: fall back to the same text and link share.
      onShareText();
    } finally {
      setCapturing(false);
    }
  };

  const onShareText = () => {
    const lines = textLines ?? [`${[model.headline, model.record].filter(Boolean).join(", ")}. Grade ${model.letter}.`, ...reviewShareLines(sections), '', 'Play Fantasy Sim on FantasyDesk.', shareLink('recap')];
    Share.share({ message: lines.join('\n') }).catch(() => {});
  };

  return (
    <SheetModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TapOutside style={styles.backdrop} onPress={onClose}>
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose}>
          <AppText style={styles.title}>{title}</AppText>
          <View style={styles.previewWrap}>
            <View style={styles.previewScaled}>
              <SimReviewShareCard ref={cardRef} model={model} />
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

function createStyles(colors: ThemeColors, scale: number) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: scrim, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    sheet: { backgroundColor: colors.backgroundElevated, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.cardBorder, padding: spacing.lg, alignItems: 'center', width: '100%', maxWidth: 400 },
    title: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.md },
    previewWrap: { width: CARD_WIDTH * scale, height: SIM_REVIEW_CARD_HEIGHT * scale, overflow: 'hidden' },
    previewScaled: { width: CARD_WIDTH, height: SIM_REVIEW_CARD_HEIGHT, transform: [{ scale }], transformOrigin: '0 0' },
    primary: { width: '100%', marginTop: spacing.md },
    secondary: { paddingVertical: spacing.sm, marginTop: spacing.xs },
    secondaryText: { color: colors.accent, fontSize: FS.label, fontWeight: '600' },
    closeText: { color: colors.textSecondary, fontSize: FS.label, fontWeight: '600' },
  });
}
