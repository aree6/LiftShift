import { useEffect, useState } from 'react';

let cachedViewportWidth = typeof window !== 'undefined' ? window.innerWidth : 0;

const readIsMobile = (breakpoint: number): boolean => {
  if (typeof window === 'undefined') return false;
  return cachedViewportWidth < breakpoint;
};

type BreakpointSubscription = {
  listeners: Set<() => void>;
};

// One listener set per breakpoint shared by every mounted useIsMobile caller.
const breakpointSubscriptions = new Map<number, BreakpointSubscription>();
let resizeListenersAttached = false;

const attachViewportListeners = (): void => {
  if (resizeListenersAttached || typeof window === 'undefined') return;
  resizeListenersAttached = true;
  const refresh = () => {
    cachedViewportWidth = window.innerWidth;
    breakpointSubscriptions.forEach((subscription) => {
      subscription.listeners.forEach((fn) => fn());
    });
  };
  window.addEventListener('resize', refresh, { passive: true });
  window.addEventListener('orientationchange', refresh, { passive: true });
};

const subscribeToBreakpoint = (breakpoint: number, listener: () => void): (() => void) => {
  attachViewportListeners();
  let subscription = breakpointSubscriptions.get(breakpoint);
  if (!subscription) {
    subscription = { listeners: new Set() };
    breakpointSubscriptions.set(breakpoint, subscription);
  }

  subscription.listeners.add(listener);
  return () => {
    const current = breakpointSubscriptions.get(breakpoint);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      breakpointSubscriptions.delete(breakpoint);
    }
  };
};

// Hook to detect mobile view. Initializes from a cached viewport width so
// mounting many cards never triggers synchronous layout reads in effects.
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
