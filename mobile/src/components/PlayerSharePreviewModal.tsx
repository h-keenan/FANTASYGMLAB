import React, { useMemo, useRef, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import Button from './Button';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

import { useThemeMode } from '../context/ThemeModeContext';
import type { SubRating } from '../lib/subRatings';
import type { UsageTrend } from '../lib/api';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import PlayerShareCard, { CARD_HEIGHT, CARD_WIDTH } from './PlayerShareCard';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
import { shareLink } from '../lib/shareLinks';
import { TapOutside } from './PopupBackdrop';

const PREVIEW_SCALE = 0.82;

interface Props {
  visible: boolean;
  onClose: () => void;
  playerId: string;
  tier?: string | null;
  name: string;
  position?: string | null;
  team?: string | null;
  overallRating: number | null;
  subRatings: SubRating[];
  value?: number | null;
  usageTrend?: UsageTrend | null;
  age?: number | null;
  overallRank?: number | null;
  positionRank?: number | null;
}

/** Preview + share sheet for the real branded single-player PNG card, plus a
 * fallback plain-text share — the exact same structure as
 * TradeSharePreviewModal, just captured off PlayerShareCard instead of
 * TradeShareCard. See that component's comments for why the capture waits
 * on image-settle + two animation frames before snapshotting. */
export default function PlayerSharePreviewModal({
  visible,
  onClose,
  playerId,
  tier,
  name,
  position,
  team,
  overallRating,
  subRatings,
  value,
  usageTrend,
  age,
  overallRank,
  positionRank,
}: Props) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const cardRef = useRef<View>(null);
  const [capturing, setCapturing] = useState(false);
  // See TradeShareCard/TradeSharePreviewModal's identical imagesReadyRef
  // comment: captureRef does not wait for in-flight <Image> loads, so the
  // portrait's readiness is tracked here and awaited before capture.
  const imagesReadyRef = useRef(false);

  const waitForImagesReady = async (timeoutMs = 4000) => {
    const start = Date.now();
    while (!imagesReadyRef.current && Date.now() - start < timeoutMs) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };

  const onShareImage = async () => {
    if (!cardRef.current) return;
    setCapturing(true);
    try {
      await waitForImagesReady();
      // Same two-animation-frame yield TradeSharePreviewModal uses — gives
      // the native layer time to actually paint the settled image before
      // the native snapshot runs.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const uri = await captureRef(cardRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
        width: CARD_WIDTH * 3,
        height: CARD_HEIGHT * 3,
      });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `Share ${name}` });
      }
    } catch {
      // Fall through silently — the text-share fallback below still works.
    } finally {
      setCapturing(false);
    }
  };

  const onShareText = () => {
    const ratingLines = subRatings
      .filter((item) => item.rating !== null && item.rating !== undefined && Number.isFinite(item.rating))
      .map((item) => `${item.label} ${Math.round(item.rating as number)}`)
      .join(' · ');
    const lines = [
      `${name}${position ? ` (${position})` : ''}${team ? ` - ${team}` : ''}`,
      overallRating !== null ? `${overallRating} OVR` : '',
      ratingLines,
      '',
      'Analyzed with FantasyDesk',
    ].filter(Boolean);
    Share.share({ message: [...lines, '', shareLink('player')].join('\n') }).catch(() => {});
  };

  return (
    <SheetModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TapOutside style={styles.backdrop} onPress={onClose}>
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose}>
          <AppText style={styles.title}>Share this player</AppText>
          <View style={styles.previewWrap}>
            <View style={styles.previewScaled}>
              <PlayerShareCard
                ref={cardRef}
                playerId={playerId}
                tier={tier}
                name={name}
                position={position}
                team={team}
                overallRating={overallRating}
                subRatings={subRatings}
                value={value}
                usageTrend={usageTrend}
                age={age}
                overallRank={overallRank}
                positionRank={positionRank}
                onReadyChange={(ready) => {
                  imagesReadyRef.current = ready;
                }}
              />
            </View>
          </View>
          <Button label="Share image" onPress={onShareImage} loading={capturing} style={styles.primaryButton} />
          <PressableScale style={styles.secondaryButton} onPress={onShareText}>
            <AppText style={styles.secondaryButtonText}>Share as text instead</AppText>
          </PressableScale>
          <PressableScale style={styles.closeButton} onPress={onClose}>
            <AppText style={styles.closeButtonText}>Cancel</AppText>
          </PressableScale>
        </SwipeDismissCard>
      </TapOutside>
    </SheetModal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: spacing.lg,
    alignItems: 'center',
    width: '100%',
    maxWidth: 400,
  },
  title: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.md },
  // Same post-scale-clip trick TradeSharePreviewModal uses: the card renders
  // at its real CARD_WIDTH/CARD_HEIGHT (so react-native-view-shot captures
  // it full-resolution via cardRef), then gets visually shrunk to fit the
  // modal via a corner-anchored transform, with the wrapper sized to the
  // post-scale dimensions to clip the oversized layout box down to exactly
  // that size.
  previewWrap: {
    width: CARD_WIDTH * PREVIEW_SCALE,
    height: CARD_HEIGHT * PREVIEW_SCALE,
    overflow: 'hidden',
  },
  previewScaled: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    transform: [{ scale: PREVIEW_SCALE }],
    transformOrigin: '0 0',
  },
  primaryButton: { width: '100%', marginTop: spacing.md },
  secondaryButton: { paddingVertical: spacing.sm, marginTop: spacing.xs },
  secondaryButtonText: { color: colors.accent, fontSize: FS.label, fontWeight: '600' },
  closeButton: { paddingVertical: spacing.sm },
  closeButtonText: { color: colors.textSecondary, fontSize: FS.label, fontWeight: '600' },
  });
}
