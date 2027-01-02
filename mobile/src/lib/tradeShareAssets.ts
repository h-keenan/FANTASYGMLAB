import type { DraftPickAsset, PresentationAsset, RankedPlayer } from './api';
import type { PitchAsset } from './tradePitch';

/** The app's own asset shapes as the shared pitch builder (lib/tradePitch.ts) reads them. */
export const playerPitchAsset = (p: RankedPlayer): PitchAsset => ({ kind: 'player', name: p.name, position: p.position, score: p.score });
export const pickPitchAsset = (p: DraftPickAsset): PitchAsset => ({ kind: 'pick', score: p.score, season: p.season, round: p.round, label: p.label });

/** The draft picks in an idea's side, so a shared offer never leaves one out. */
export function shareAssetsToPicks(assets: PresentationAsset[]): DraftPickAsset[] {
  return assets
    .filter((asset) => asset.asset_type === 'pick')
    .map((asset, index) => ({
      pick_id: `${asset.label ?? 'pick'}-${index}`,
      label: asset.label ?? null,
      score: asset.score ?? null,
      season: Number(asset.season) || null,
      round: Number(asset.round) || null,
      original_roster_id: '',
      owner_roster_id: '',
      original_team_name: null,
      owner_team_name: null,
      pick_tier: null,
      projected_pick_range: null,
    }));
}
