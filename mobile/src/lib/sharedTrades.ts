/**
 * Opt-in "Share to community" helpers (pure, no React). Mirrors web-next's
 * communityTradesPresentation.ts / ShareToCommunityToggle payload.
 */

import { toneToken, type ToneToken } from './verdictTone.ts';

export interface SharedTradeAssetInput {
  asset_type: 'player' | 'pick';
  name: string;
  position?: string;
  player_id?: string;
  /** Current NFL team abbreviation when known. */
  team?: string;
}

export interface ShareableVerdict {
  ui_verdict: string;
  band: string;
  rationale: string;
}

export const SHARE_WHY_MAX = 280;
export const SHARE_NAME_MAX = 24;
const SHAREABLE_GRADES = new Set(['ACCEPT', 'DECLINE', 'COUNTER', 'FAIR']);

export function isShareableGrade(grade: string): boolean {
  return SHAREABLE_GRADES.has(grade);
}

export function buildShareBody(
  verdict: ShareableVerdict,
  send: SharedTradeAssetInput[],
  receive: SharedTradeAssetInput[],
  displayName: string,
  anonymous = true,
) {
  return {
    send,
    receive,
    grade: verdict.ui_verdict,
    band: verdict.band,
    why: (verdict.rationale || '').slice(0, SHARE_WHY_MAX),
    display_name: anonymous ? '' : displayName.trim().slice(0, SHARE_NAME_MAX),
    anonymous,
  };
}

export type GradeTone = ToneToken;

/** Shared-trade verdict -> tone token (ACCEPT green, COUNTER accent, DECLINE amber; never red). */
export function gradeTone(grade: string): GradeTone {
  return toneToken(grade.toLowerCase());
}

/** "Name · WR · PHI": position and team when known, never a filler word. Picks are just their name. */
export function assetLabel(asset: SharedTradeAssetInput): string {
  const parts = asset.asset_type === 'pick' ? [asset.name] : [asset.name, asset.position, asset.team];
  return parts.filter(Boolean).join(' · ');
}
