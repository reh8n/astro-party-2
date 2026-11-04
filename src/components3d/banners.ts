// Big on-screen texts (world banners like REVERSE ALL, event banners, the kill feed) always run out by themselves on the
// device: each one is shown for a fixed time from when this device first saw it, whatever the Mac keeps sending.
export const WORLD_BANNER_MS = 2400, EVENT_BANNER_MS = 2600, FEED_MS = 5000;

export type ShownBanner = { id: number; text: string; color: string; since: number };
// shown: the banner on screen now. dismissed: one a new phase cleared (the Mac may still repeat it for a moment).
export type BannerState = { shown: ShownBanner | null; dismissed: number };
export const noBanner: BannerState = { shown: null, dismissed: -1 };

// A snapshot arrived. A null banner changes nothing (the timer ends it, so it can fade out); a new id replaces the
// current one and restarts it, even with the same text (two REVERSE ALLs in a row both show).
export function bannerFromSnap(state: BannerState, incoming: { id: number; text: string; color: string } | null, now: number): BannerState {
  if (!incoming || incoming.id === state.shown?.id || incoming.id === state.dismissed) return state;
  return { shown: { ...incoming, since: now }, dismissed: state.dismissed };
}
// A new phase starts (countdown, scoreboard…): clear the banner and ignore the old one if it's still being sent.
export const bannerPhaseChange = (state: BannerState): BannerState => ({ shown: null, dismissed: state.shown?.id ?? state.dismissed });
// Is something that started at `since` still on screen `ms` later?
export const stillShown = (since: number, now: number, ms: number) => now - since < ms;
export const worldBannerOn = (state: BannerState, now: number) => !!state.shown && stillShown(state.shown.since, now, WORLD_BANNER_MS);
