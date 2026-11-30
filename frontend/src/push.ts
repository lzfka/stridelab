export type PushPermissionState = "granted" | "denied" | "default" | "unsupported";

export function getNotificationPermission(): PushPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export function isIosNonStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return isIos && !isStandalone;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration("/sw.js");
    if (existing) return existing;
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

export async function requestBrowserNotificationPermission(): Promise<PushPermissionState> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission === "granted") return "granted";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function subscribeBrowserPush(
  vapidPublicKey: string | null
): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } } | null> {
  if (!vapidPublicKey) return null;
  const reg = await ensureServiceWorker();
  if (!reg || !("pushManager" in reg)) return null;

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }
    const json = sub.toJSON();
    if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
      return {
        endpoint: json.endpoint,
        keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
      };
    }
  } catch {
    // Browser may disallow PushManager in non-HTTPS or private mode; local notification still works
  }
  return null;
}

export async function unsubscribeBrowserPush(): Promise<string | null> {
  const reg = await ensureServiceWorker();
  if (!reg || !("pushManager" in reg)) return null;
  try {
    const sub = await reg.pushManager.getSubscription();
    if (!sub) return null;
    const ep = sub.endpoint;
    await sub.unsubscribe();
    return ep;
  } catch {
    return null;
  }
}

export async function showLocalNotification(payload: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<boolean> {
  if (getNotificationPermission() !== "granted") return false;
  const reg = await ensureServiceWorker();
  if (reg && "showNotification" in reg) {
    try {
      await reg.showNotification(payload.title, {
        body: payload.body,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: payload.tag || "stridelab-agenda",
        data: { url: payload.url || "/?tab=plan" },
      });
      return true;
    } catch {
      // fall through to window.Notification
    }
  }
  try {
    const n = new Notification(payload.title, {
      body: payload.body,
      icon: "/icon-192.png",
      tag: payload.tag || "stridelab-agenda",
    });
    n.onclick = () => {
      window.focus();
      if (payload.url) window.location.href = payload.url;
    };
    return true;
  } catch {
    return false;
  }
}
