import React from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import PlayerAvatar from './PlayerAvatar';
import ShareCardChrome from './ShareCardChrome';
import { colors, FS, spacing, radii } from '../theme';
import { wrappedShortName, type WrappedShareModel } from '../lib/wrapped';
import type { WrappedPoster } from '../lib/wrappedDeck';

export const WRAPPED_SHARE_HEIGHT = 480;
export const WRAPPED_POSTER_HEIGHT = 560;

/** The card as an exported share graphic (fixed dark palette, captured offscreen). */
export default function WrappedShareCard({ model, shareRef }: { model: WrappedShareModel; shareRef: React.RefObject<View | null> }) {
  return (
    <View style={{ position: 'absolute', left: -2000, top: 0 }} pointerEvents="none">
      <ShareCardChrome ref={shareRef as React.RefObject<View>} kind="Season Wrapped" height={WRAPPED_SHARE_HEIGHT}>
        <AppText style={{ color: colors.accent, fontSize: FS.caption, fontWeight: '800', letterSpacing: 2, marginTop: 6 }}>{model.eyebrow}</AppText>
        <AppText style={{ color: '#f7f8fa', fontSize: FS.headline, fontWeight: '900', marginTop: 2 }}>{model.title}</AppText>
        {model.players.length ? (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
            {model.players.slice(0, 2).map((p) => (
              <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <PlayerAvatar playerId={p.headshot_id} name={p.name} position={p.pos} team={p.team} size={32} monogramOnly />
                <AppText style={{ color: '#f7f8fa', fontWeight: '800', fontSize: FS.label }}>{wrappedShortName(p.name)}</AppText>
              </View>
            ))}
          </View>
        ) : null}
        <AppText style={{ color: '#f7f8fa', fontSize: model.headline.length > 10 ? 34 : 56, fontWeight: '900', marginTop: spacing.md }}>
          {model.headline}
          {model.unit ? <AppText style={{ fontSize: FS.bodyLg, color: '#a8adb7' }}> {model.unit}</AppText> : null}
        </AppText>
        {model.chip ? <AppText style={{ color: '#4ADE80', fontWeight: '700', fontSize: FS.label, marginTop: spacing.xs }}>{model.chip}</AppText> : null}
        {model.rows.slice(0, 4).map((r, i) => (
          <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm }}>
            <AppText style={{ color: '#a8adb7', fontSize: FS.caption, fontWeight: '700' }}>{r.label}</AppText>
            <AppText style={{ color: '#f7f8fa', fontSize: FS.label, fontWeight: '800' }}>{r.value}</AppText>
          </View>
        ))}
        <AppText style={{ color: '#a8adb7', fontSize: FS.caption, marginTop: spacing.md }}>{[model.teamName, model.seasonLabel].filter(Boolean).join(' · ')}</AppText>
      </ShareCardChrome>
    </View>
  );
}

/** The whole season as one exported poster (Share my season): record, outcome, the MVP (initials, like every share image) and up to three tiles, with the standard QR footer. */
export function WrappedPosterShareCard({ poster, shareRef }: { poster: WrappedPoster; shareRef: React.RefObject<View | null> }) {
  return (
    <View style={{ position: 'absolute', left: -2000, top: 0 }} pointerEvents="none">
      <ShareCardChrome ref={shareRef as React.RefObject<View>} kind="Season Wrapped" height={WRAPPED_POSTER_HEIGHT}>
        <AppText style={{ color: colors.accent, fontSize: FS.caption, fontWeight: '800', letterSpacing: 2, marginTop: spacing.sm }}>{poster.eyebrow}</AppText>
        <AppText style={{ color: colors.textPrimary, fontSize: FS.title, fontWeight: '900', marginTop: spacing.xs }}>{poster.teamName}</AppText>
        <AppText style={{ color: colors.textPrimary, fontSize: FS.hero, lineHeight: 48, fontWeight: '900', marginTop: spacing.xs }}>{poster.record}</AppText>
        {poster.outcomeLine ? <AppText style={{ color: colors.textSecondary, fontSize: FS.bodySm, fontWeight: '600' }}>{poster.outcomeLine}</AppText> : null}
        {poster.mvp ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: spacing.lg }}>
            <PlayerAvatar playerId={poster.mvp.player.headshot_id} name={poster.mvp.player.name} position={poster.mvp.player.pos} team={poster.mvp.player.team} size={56} monogramOnly />
            <View>
              <AppText style={{ color: colors.success, fontSize: FS.caption, fontWeight: '800' }}>MVP</AppText>
              <AppText style={{ color: colors.textPrimary, fontSize: FS.bodyLg, fontWeight: '800' }}>{wrappedShortName(poster.mvp.player.name)}</AppText>
              <AppText style={{ color: colors.success, fontSize: FS.label, fontWeight: '700' }}>{`${poster.mvp.pts} pts`}</AppText>
            </View>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.lg }}>
          {poster.tiles.map((t) => (
            <View key={t.label} style={{ flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
              <AppText style={{ color: t.tone === 'good' ? colors.success : colors.textPrimary, fontSize: FS.title, fontWeight: '900' }}>{t.value}</AppText>
              <AppText style={{ color: colors.textTertiary, fontSize: FS.caption, fontWeight: '600', textAlign: 'center' }}>{t.label}</AppText>
            </View>
          ))}
        </View>
      </ShareCardChrome>
    </View>
  );
}
