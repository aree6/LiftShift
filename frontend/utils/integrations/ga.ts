import { initAnalytics, trackPageView as trackUnifiedPageView } from './analytics';
import { installGlobalClickCapture } from './analyticsClickCapture';

let initStarted = false;
let initScheduled = false;
let visibilityHooked = false;

const runInit = (): void => {
  if (initStarted) return;
  initStarted = true;
  initAnalytics();
};

const scheduleInit = (): void => {
  if (initScheduled || initStarted) return;
  initScheduled = true;
  if (typeof window === 'undefined') return;
  const idle = (window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof idle === 'function') {
    idle(() => runInit(), { timeout: 2500 });
  } else {
    window.setTimeout(runInit, 1500);
  }
};

/**
 * Installs click capture immediately (cheap, event-queued), but defers the
 * analytics SDK/script bootstrap to idle so PostHog + GA never compete with
 * first paint. Hidden-tab boots where requestIdleCallback may not fire are
 * covered by the visibilitychange fallback.
 */
export const initGA = () => {
  installGlobalClickCapture();
  scheduleInit();
  if (!visibilityHooked && typeof document !== 'undefined') {
    visibilityHooked = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) runInit();
    }, { once: true });
  }
};

export const trackPageView = (path: string) => {
  trackUnifiedPageView(path);
};
