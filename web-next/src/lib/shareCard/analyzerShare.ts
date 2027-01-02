/**
 * Trade Analyzer share card: the data builder. The analysis is already on
 * screen, so the card is a pure template filled from it: no server call, no
 * quota use. These helpers turn the on-screen verdict + both sides' assets
 * into the TradeIdea shape the trade card draws, plus the offer it makes to
 * the other manager.
 */

import type { TradeAsset, TradeIdea, TradeVerdict } from "@/lib/api";
import { buildPartnerPitch, type PitchAsset, type TradePitch } from "@/lib/tradePitch";

export interface AnalyzerCardInput {
  /** What the user sends (the partner receives these). */
  sendAssets: TradeAsset[];
  /** What the user gets. */
  receiveAssets: TradeAsset[];
  verdict: TradeVerdict;
  partnerName: string;
  partnerAvatarUrl?: string | null;
}

const sum = (assets: TradeAsset[]) => assets.reduce((total, asset) => total + (Number(asset.score) || 0), 0);

/** On-screen analysis -> the TradeIdea the trade card draws. */
export function buildAnalyzerIdea(input: AnalyzerCardInput): TradeIdea {
  const { verdict, sendAssets, receiveAssets } = input;
  return {
    partner_team_name: input.partnerName || "Trade partner",
    partner_team_avatar_url: input.partnerAvatarUrl ?? null,
    rationale: verdict.rationale || "",
    trade_gain: verdict.value_delta,
    confidence_label: verdict.confidence,
    market_realism_label: "",
    reasoning_tags: [],
    category: "",
    value_edge_band: verdict.band,
    impact_tag: "",
    landed_gm_target_player_ids: [],
    send_score: sum(sendAssets),
    receive_score: sum(receiveAssets),
    package: { send: sendAssets, receive: receiveAssets, value_edge: verdict.band, confidence: verdict.confidence },
  };
}

/** A wire asset as the shared pitch builder reads it. */
export const toPitchAsset = (asset: TradeAsset): PitchAsset => ({
  kind: asset.asset_type === "pick" ? "pick" : "player",
  name: asset.name,
  position: asset.position,
  score: asset.score,
  season: asset.season,
  round: asset.round,
  label: asset.label,
});

/** The offer a shared idea makes to the other manager (lib/tradePitch.ts). */
export function ideaPitch(idea: TradeIdea): TradePitch {
  return buildPartnerPitch(idea.package.send.map(toPitchAsset), idea.package.receive.map(toPitchAsset), idea.partner_fit_reason);
}
