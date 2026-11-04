import { BASE_PATH } from "@/site";

// Browser features that make the game behave like an installed iPad app. Each one is optional and fails quietly.

type FullscreenDocument = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FullscreenRoot = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
const quietly = (result: unknown) => { void Promise.resolve(result).catch(() => {}); };

// Launched from the home screen (no Safari toolbar).
export const isStandalone = () => window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
// iPadOS Safari reports itself as a Mac; multi-touch gives it away.
export const isIPad = () => /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const canFullscreen = () => { const doc = document as FullscreenDocument; return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled); };
export const isFullscreen = () => { const doc = document as FullscreenDocument; return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement); };
export function toggleFullscreen() {
  const doc = document as FullscreenDocument, root = document.documentElement as FullscreenRoot;
  try {
    if (isFullscreen()) quietly(doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.());
    else quietly(root.requestFullscreen ? root.requestFullscreen({ navigationUI: "hide" }) : root.webkitRequestFullscreen?.());
  } catch { /* Not allowed from here. */ }
}
export function onFullscreenChange(listener: () => void) {
  document.addEventListener("fullscreenchange", listener); document.addEventListener("webkitfullscreenchange", listener);
  return () => { document.removeEventListener("fullscreenchange", listener); document.removeEventListener("webkitfullscreenchange", listener); };
}

// Keep the screen on during a match (needs HTTPS or localhost). Returns a release function.
export function keepAwake() {
  let lock: WakeLockSentinel | null = null, active = true;
  const request = () => {
    if (!active || document.hidden || !("wakeLock" in navigator)) return;
    navigator.wakeLock.request("screen").then(sentinel => { if (active) lock = sentinel; else quietly(sentinel.release()); }).catch(() => {});
  };
  const visible = () => { if (!document.hidden) request(); };
  request();
  document.addEventListener("visibilitychange", visible);
  return () => { active = false; document.removeEventListener("visibilitychange", visible); if (lock) quietly(lock.release()); lock = null; };
}

// Safari's edge swipe goes back a page. During a match, keep an extra history entry so the swipe pauses instead of leaving.
export function guardBackSwipe(onBack: () => void) {
  if (history.state?.astroMatch !== true) history.pushState({ astroMatch: true }, "");
  const pop = () => { onBack(); history.pushState({ astroMatch: true }, ""); };
  window.addEventListener("popstate", pop);
  return () => window.removeEventListener("popstate", pop);
}

// One-time setup when the app opens.
export function setUpAppShell(unlockAudio: () => void) {
  // Game sounds mix with music already playing instead of stopping it.
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) try { session.type = "ambient"; } catch { /* Older Safari. */ }
  // Safari only shows :active press states once a touch listener exists.
  const noop = () => {};
  document.addEventListener("touchstart", noop, { passive: true });
  // Safari can suspend audio after an interruption; any touch brings it back.
  document.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
  if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/`, updateViaCache: "none" }).catch(() => {});
  }
  return () => { document.removeEventListener("touchstart", noop); document.removeEventListener("pointerdown", unlockAudio, { capture: true }); };
}
