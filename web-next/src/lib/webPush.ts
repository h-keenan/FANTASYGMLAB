/**
 * Browser (Web Push) registration. Web only: the app registers through Expo
 * (mobile/src/lib/pushNotifications.ts). Off by default: the toggle only shows
 * when NEXT_PUBLIC_WEB_PUSH=on and the server reports web push enabled with a
 * VAPID public key (GET /v1/push/web/config). Server side: modules/web_push.py.
 */

export const WEB_PUSH_SW_PATH = "/push-sw.js";

export function webPushFlagOn(env: string | undefined = process.env.NEXT_PUBLIC_WEB_PUSH): boolean {
  return (env ?? "").trim().toLowerCase() === "on";
}

export function webPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

/** VAPID public keys are url-safe base64; PushManager wants raw bytes. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function bytesToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return "";
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface WebPushSubscriptionPayload {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export function subscriptionPayload(sub: PushSubscription): WebPushSubscriptionPayload {
  return {
    endpoint: sub.endpoint,
    p256dh: bytesToBase64Url(sub.getKey("p256dh")),
    auth: bytesToBase64Url(sub.getKey("auth")),
  };
}

export async function currentWebPushSubscription(): Promise<PushSubscription | null> {
  if (!webPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration(WEB_PUSH_SW_PATH);
  return registration ? registration.pushManager.getSubscription() : null;
}

/** Asks for permission (must follow a user tap) and subscribes. Returns null if denied. */
export async function subscribeWebPush(publicKey: string): Promise<WebPushSubscriptionPayload | null> {
  if (!webPushSupported() || !publicKey) return null;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return null;
  const registration = await navigator.serviceWorker.register(WEB_PUSH_SW_PATH);
  await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const sub =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }));
  return subscriptionPayload(sub);
}

/** Drops the browser subscription; returns its endpoint so the server row can be removed. */
export async function unsubscribeWebPush(): Promise<string | null> {
  const sub = await currentWebPushSubscription();
  if (!sub) return null;
  const { endpoint } = sub;
  await sub.unsubscribe();
  return endpoint;
}
