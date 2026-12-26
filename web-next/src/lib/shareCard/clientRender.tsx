/**
 * Browser-side Trade Analyzer share card. The analysis is already on the
 * page, so the card is a template filled with it: the same TradeShareCard
 * component the server cards use is drawn to SVG by Satori (lazy-imported on
 * Share only), then rasterized to a PNG on a canvas. No API call, no quota.
 *
 * renderAnalyzerCardSvg is environment-neutral (the sample-PNG script and
 * tests run it in node); only svgToPngBlob needs a DOM.
 */

import type { TradeAsset, TradeVerdict } from "@/lib/api";
import { isPrivacyMode } from "@/lib/privacy";
import { valuationLensLabel } from "@/lib/valuationLens";

import { buildAnalyzerIdea, buildPartnerPitch } from "./analyzerShare";
import { STORY_SIZE, SHARE_FONT_FAMILY, ShareBackdrop, type ShareBrandAssets } from "./frame";
import { TradeShareCard } from "./tradeCard";
import { MultiTradeShareCard } from "./multiTradeCard";
import { SeasonReviewShareCard } from "./seasonReviewCard";
import { BasketballRecapShareCard } from "./basketballRecapCard";
import type { BbRecap } from "@/lib/basketballRecap";
import { WrappedPosterCard, WrappedShareCard } from "./wrappedCard";
import type { WrappedPoster } from "@/lib/wrappedDeck";
import type { WrappedShareModel } from "@/lib/wrapped";
import type { ReviewShareModel } from "@/lib/simReview";
import type { ShareModel } from "@/lib/multiTeamTrade";

export interface AnalyzerCardParams {
  sendAssets: TradeAsset[];
  receiveAssets: TradeAsset[];
  verdict: TradeVerdict;
  lens: string;
  partnerName: string;
  partnerAvatarUrl?: string | null;
  myTeamName?: string | null;
  myAvatarUrl?: string | null;
}

/** Bytes for the static brand assets, loaded by the caller (fetch in the
 * browser, readFile in node). */
export interface ShareStaticAssets {
  yoga: ArrayBuffer;
  lockup: string;
  qr: string;
  fonts: Array<{ name: string; data: ArrayBuffer; weight: 500 | 700 | 800 | 900; style: "normal" }>;
}

const FONT_WEIGHTS = [500, 700, 800, 900] as const;
const ASSET_BASE = "/share-card";
const IMAGE_TIMEOUT_MS = 2500;

/** AbortSignal.timeout is missing on older iOS Safari: use a controller. */
export function timeoutSignal(ms: number): { signal: AbortSignal | undefined; clear: () => void } {
  if (typeof AbortController === "undefined") return { signal: undefined, clear: () => {} };
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, clear: () => clearTimeout(id) };
}

function toDataUri(bytes: Uint8Array, mime: string): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(binary)}`;
}

/** Satori rejects a mislabelled image, and Sleeper's Content-Type does not
 * match its bytes, so the type comes from the file signature. */
export function sniffImageType(bytes: Uint8Array): "image/png" | "image/jpeg" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

export function isAllowedImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (parsed.hostname === "sleepercdn.com" || parsed.hostname.endsWith(".sleepercdn.com"));
  } catch {
    return false;
  }
}

/** Remote image -> data URI, or null (blocked / offline / timeout). Never
 * throws: a missing photo falls back to the ringed disc. */
async function fetchImageDataUri(url: string | null | undefined): Promise<string | null> {
  if (!url || !isAllowedImageUrl(url)) return null;
  try {
    const timer = timeoutSignal(IMAGE_TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(url, { signal: timer.signal });
    } finally {
      timer.clear();
    }
    if (!response.ok) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    const type = sniffImageType(bytes);
    return type ? toDataUri(bytes, type) : null;
  } catch {
    return null;
  }
}

let staticAssets: Promise<ShareStaticAssets> | null = null;

/** Brand lockup, QR, fonts and the layout engine's wasm, fetched once. */
export function loadBrowserAssets(): Promise<ShareStaticAssets> {
  if (!staticAssets) {
    const get = async (name: string) => {
      const response = await fetch(`${ASSET_BASE}/${name}`);
      if (!response.ok) throw new Error(`Missing share asset ${name}`);
      return response.arrayBuffer();
    };
    staticAssets = Promise.all([
      get("yoga.wasm"),
      get("lockup-white.png"),
      get("qr-site.png"),
      ...FONT_WEIGHTS.map((w) => get(`inter-latin-${w}-normal.woff`)),
    ])
      .then(([yoga, lockup, qr, ...fonts]) => ({
        yoga,
        lockup: toDataUri(new Uint8Array(lockup), "image/png"),
        qr: toDataUri(new Uint8Array(qr), "image/png"),
        fonts: fonts.map((data, index) => ({ name: SHARE_FONT_FAMILY, data, weight: FONT_WEIGHTS[index], style: "normal" as const })),
      }))
      .catch((error) => {
        staticAssets = null;
        throw error;
      });
  }
  return staticAssets;
}

let satoriReady: Promise<typeof import("satori/standalone")["default"]> | null = null;

function loadSatori(yoga: ArrayBuffer) {
  if (!satoriReady) {
    satoriReady = import("satori/standalone")
      .then(async (mod) => {
        await mod.init(yoga);
        return mod.default;
      })
      .catch((error) => {
        satoriReady = null;
        throw error;
      });
  }
  return satoriReady;
}

function svgDataUri(svg: string): string {
  return toDataUri(new TextEncoder().encode(svg), "image/svg+xml");
}

/** The story-size (1080x1350) card as SVG text, from the on-screen data. */
export async function renderAnalyzerCardSvg(
  params: AnalyzerCardParams,
  assets: ShareStaticAssets,
  options: { fetchImage?: (url: string | null | undefined) => Promise<string | null> } = {},
): Promise<string> {
  const satori = await loadSatori(assets.yoga);
  const { width, height } = STORY_SIZE;
  const idea = buildAnalyzerIdea({
    sendAssets: params.sendAssets,
    receiveAssets: params.receiveAssets,
    verdict: params.verdict,
    partnerName: params.partnerName,
    partnerAvatarUrl: params.partnerAvatarUrl,
  });
  // Privacy mode masks names on screen, so real photos/avatars stay off the card too.
  const fetchImage = options.fetchImage ?? (isPrivacyMode() ? async () => null : fetchImageDataUri);
  // Player photos are never embedded in a share image: the card draws initials on the position colour.
  const [partnerAvatar, myAvatar] = await Promise.all([
    fetchImage(idea.partner_team_avatar_url),
    fetchImage(params.myAvatarUrl),
  ]);
  const headshots: Record<string, string | null> = {};

  const backdrop = svgDataUri(await satori(<ShareBackdrop width={width} height={height} />, { width, height, fonts: assets.fonts }));
  const brand: ShareBrandAssets = { lockup: assets.lockup, qr: assets.qr, backdrop };
  return satori(
    <TradeShareCard
      idea={idea}
      brand={brand}
      images={{ headshots, partnerAvatar, myAvatar }}
      lens={valuationLensLabel(params.lens)}
      myTeamName={params.myTeamName}
      pitch={buildPartnerPitch(idea.package.send, idea.package.receive, params.partnerName)}
      width={width}
      height={height}
    />,
    { width, height, fonts: assets.fonts },
  );
}

/** Rasterize the SVG on a canvas (browser only). */
export async function svgToPngBlob(svg: string, width: number, height: number): Promise<Blob> {
  const image = new Image();
  image.decoding = "async";
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Could not draw the share card."));
  });
  image.src = svgDataUri(svg);
  await loaded;
  // Safari can fire onload before an SVG image is rasterized (blank first
  // draw): wait for decode() where it exists.
  try {
    await image.decode?.();
  } catch {
    // decode() rejects for some SVGs even though they draw fine.
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not draw the share card.");
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), "image/png");
    } catch {
      resolve(null);
    }
  });
  if (blob) return blob;
  // toBlob returned null (memory pressure / old Safari): go via a data URL.
  const dataUrl = canvas.toDataURL("image/png");
  const comma = dataUrl.indexOf(",");
  if (!dataUrl.startsWith("data:image/png") || comma < 0) throw new Error("Could not draw the share card.");
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: "image/png" });
}

/** Swap each team avatar URL for an embedded data URI (Sleeper CDN only); a
 * failed or blocked one becomes null so the card draws initials. */
export async function embedMultiTradeAvatars(
  model: ShareModel,
  fetchImage: (url: string | null | undefined) => Promise<string | null>,
): Promise<ShareModel> {
  const urls = new Set<string>();
  for (const t of model.teams) if (t.avatarUrl) urls.add(t.avatarUrl);
  for (const e of model.edges) {
    if (e.fromAvatarUrl) urls.add(e.fromAvatarUrl);
    if (e.toAvatarUrl) urls.add(e.toAvatarUrl);
  }
  const list = Array.from(urls);
  const fetched = await Promise.all(list.map((u) => fetchImage(u)));
  const byUrl = new Map(list.map((u, i) => [u, fetched[i]]));
  const swap = (u: string | null) => (u ? byUrl.get(u) ?? null : null);
  return {
    ...model,
    teams: model.teams.map((t) => ({ ...t, avatarUrl: swap(t.avatarUrl) })),
    edges: model.edges.map((e) => ({ ...e, fromAvatarUrl: swap(e.fromAvatarUrl), toAvatarUrl: swap(e.toAvatarUrl) })),
  };
}

/** The multi-team (3 to 6 team) pitch card as SVG text. Team avatars are
 * fetched (Sleeper CDN only) and embedded; a failed one draws initials. */
export async function renderMultiTradeCardSvg(
  rawModel: ShareModel,
  leagueName: string | null | undefined,
  assets: ShareStaticAssets,
  options: { fetchImage?: (url: string | null | undefined) => Promise<string | null> } = {},
): Promise<string> {
  const satori = await loadSatori(assets.yoga);
  // Privacy mode masks names on screen, so real avatars stay off the card too.
  const fetchImage = options.fetchImage ?? (isPrivacyMode() ? async () => null : fetchImageDataUri);
  const model = await embedMultiTradeAvatars(rawModel, fetchImage);
  const { width, height } = STORY_SIZE;
  const backdrop = svgDataUri(await satori(<ShareBackdrop width={width} height={height} />, { width, height, fonts: assets.fonts }));
  const brand: ShareBrandAssets = { lockup: assets.lockup, qr: assets.qr, backdrop };
  return satori(<MultiTradeShareCard model={model} leagueName={leagueName} brand={brand} width={width} height={height} />, { width, height, fonts: assets.fonts });
}

export async function renderMultiTradeCardBlob(model: ShareModel, leagueName: string | null | undefined): Promise<Blob> {
  const assets = await loadBrowserAssets();
  const svg = await renderMultiTradeCardSvg(model, leagueName, assets);
  return svgToPngBlob(svg, STORY_SIZE.width, STORY_SIZE.height);
}

/** Season in Review sizes: the 4:5 feed card and a 9:16 story. */
export const SEASON_REVIEW_SIZES = {
  feed: STORY_SIZE,
  story: { width: 1080, height: 1920 },
} as const;
export type SeasonReviewSize = keyof typeof SEASON_REVIEW_SIZES;

/** The Fantasy Sim Season in Review card as SVG text. Player photos are
 * fetched (Sleeper CDN only) and embedded; a failed one draws initials. */
export async function renderSeasonReviewCardSvg(
  model: ReviewShareModel,
  assets: ShareStaticAssets,
  options: { size?: SeasonReviewSize; fetchImage?: (url: string | null | undefined) => Promise<string | null> } = {},
): Promise<string> {
  const satori = await loadSatori(assets.yoga);
  const { width, height } = SEASON_REVIEW_SIZES[options.size ?? "feed"];
  const headshots: Record<string, string | null> = {}; // no real photos in share images
  const backdrop = svgDataUri(await satori(<ShareBackdrop width={width} height={height} />, { width, height, fonts: assets.fonts }));
  const brand: ShareBrandAssets = { lockup: assets.lockup, qr: assets.qr, backdrop };
  return satori(<SeasonReviewShareCard model={model} brand={brand} width={width} height={height} images={{ headshots }} />, { width, height, fonts: assets.fonts });
}

export async function renderSeasonReviewCardBlob(model: ReviewShareModel, size: SeasonReviewSize = "feed"): Promise<Blob> {
  const assets = await loadBrowserAssets();
  const svg = await renderSeasonReviewCardSvg(model, assets, { size });
  const { width, height } = SEASON_REVIEW_SIZES[size];
  return svgToPngBlob(svg, width, height);
}

/** The basketball week recap card (1080x1350) as SVG text. Initials only, no photos. */
export async function renderBasketballRecapCardSvg(recap: BbRecap, assets: ShareStaticAssets): Promise<string> {
  const satori = await loadSatori(assets.yoga);
  const { width, height } = STORY_SIZE;
  const backdrop = svgDataUri(await satori(<ShareBackdrop width={width} height={height} />, { width, height, fonts: assets.fonts }));
  const brand: ShareBrandAssets = { lockup: assets.lockup, qr: assets.qr, backdrop };
  return satori(<BasketballRecapShareCard recap={recap} brand={brand} width={width} height={height} />, { width, height, fonts: assets.fonts });
}

export async function renderBasketballRecapCardBlob(recap: BbRecap): Promise<Blob> {
  const assets = await loadBrowserAssets();
  const svg = await renderBasketballRecapCardSvg(recap, assets);
  return svgToPngBlob(svg, STORY_SIZE.width, STORY_SIZE.height);
}

/** One Season Wrapped card: players draw initials on the position colour; no real photos are embedded. */
export async function renderWrappedCardBlob(model: WrappedShareModel): Promise<Blob> {
  const assets = await loadBrowserAssets();
  const satori = await loadSatori(assets.yoga);
  const { width, height } = STORY_SIZE;
  const headshots: Record<string, string | null> = {}; // no real photos in share images
  const backdrop = svgDataUri(await satori(<ShareBackdrop width={width} height={height} />, { width, height, fonts: assets.fonts }));
  const brand: ShareBrandAssets = { lockup: assets.lockup, qr: assets.qr, backdrop };
  const svg = await satori(<WrappedShareCard model={model} brand={brand} width={width} height={height} images={{ headshots }} />, { width, height, fonts: assets.fonts });
  return svgToPngBlob(svg, width, height);
}

/** The whole season as one poster (Season Wrapped's "Share my season"); the MVP draws initials, like every share image. */
export async function renderWrappedPosterBlob(poster: WrappedPoster): Promise<Blob> {
  const assets = await loadBrowserAssets();
  const satori = await loadSatori(assets.yoga);
  const { width, height } = STORY_SIZE;
  const backdrop = svgDataUri(await satori(<ShareBackdrop width={width} height={height} />, { width, height, fonts: assets.fonts }));
  const brand: ShareBrandAssets = { lockup: assets.lockup, qr: assets.qr, backdrop };
  const svg = await satori(<WrappedPosterCard poster={poster} brand={brand} width={width} height={height} />, { width, height, fonts: assets.fonts });
  return svgToPngBlob(svg, width, height);
}

/** The whole browser flow: assets -> Satori SVG -> PNG Blob. */
export async function renderAnalyzerCardBlob(params: AnalyzerCardParams): Promise<Blob> {
  const assets = await loadBrowserAssets();
  const svg = await renderAnalyzerCardSvg(params, assets);
  return svgToPngBlob(svg, STORY_SIZE.width, STORY_SIZE.height);
}
