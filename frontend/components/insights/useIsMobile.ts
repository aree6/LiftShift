import { useEffect, useState } from 'react';

const readIsMobile = (breakpoint: number): boolean => {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < breakpoint;
};

type BreakpointSubscription = {
  listeners: Set<() => void>;
  cleanup: () => void;
};

// One MediaQueryList listener per breakpoint shared by every mounted
// useIsMobile caller. Previously each instance (cards, rows, charts) attached
// its own matchMedia listener — dozens on a single dashboard tab.
const breakpointSubscriptions = new Map<number, BreakpointSubscription>();

const subscribeToBreakpoint = (breakpoint: number, listener: () => void): (() => void) => {
  let subscription = breakpointSubscriptions.get(breakpoint);
  if (!subscription) {
    const listeners = new Set<() => void>();
    const notify = () => {
      listeners.forEach((fn) => fn());
    };
    let cleanup = () => {};
    if (typeof window !== 'undefined') {
      if (typeof window.matchMedia === 'function') {
        const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
        mq.addEventListener?.('change', notify);
        cleanup = () => mq.removeEventListener?.('change', notify);
      } else {
        window.addEventListener('resize', notify);
        cleanup = () => window.removeEventListener('resize', notify);
      }
    }
    subscription = { listeners, cleanup };
    breakpointSubscriptions.set(breakpoint, subscription);
  }

  subscription.listeners.add(listener);
  return () => {
    const current = breakpointSubscriptions.get(breakpoint);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      current.cleanup();
      breakpointSubscriptions.delete(breakpoint);
    }
  };
};

// Hook to detect mobile view. Initializes from the real viewport so mobile
// doesn't render desktop layout first and then remount charts on the effect.
export const useIsMobile = (breakpoint: number = 768): boolean => {
  const [isMobile, setIsMobile] = useState(() => readIsMobile(breakpoint));

  useEffect(() => {
    const update = () => {
      const next = readIsMobile(breakpoint);
      setIsMobile((prev) => (prev === next ? prev : next));
    };
    update();
    return subscribeToBreakpoint(breakpoint, update);
  }, [breakpoint]);

  return isMobile;
};
