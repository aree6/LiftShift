import { useEffect, useState } from 'react';

const readIsMobile = (breakpoint: number): boolean => {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < breakpoint;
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
    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
      const onChange = () => setIsMobile((prev) => (prev === mq.matches ? prev : mq.matches));
      mq.addEventListener?.('change', onChange);
      return () => mq.removeEventListener?.('change', onChange);
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [breakpoint]);

  return isMobile;
};
