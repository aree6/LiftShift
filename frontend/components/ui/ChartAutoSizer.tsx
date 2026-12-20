import React, { useEffect, useRef, useState } from 'react';

interface ChartSize {
  width: number;
  height: number;
}

interface ChartAutoSizerProps {
  className?: string;
  style?: React.CSSProperties;
  children: (size: ChartSize) => React.ReactNode;
}

/**
 * Drop-in chart sizer that feeds numeric width/height to Recharts without
 * Recharts' ResponsiveContainer synchronous getBoundingClientRect(). That
 * read forced a full layout of the newly committed view inside a passive
 * effect; ResizeObserver reports the already-computed content box instead.
 */
export const ChartAutoSizer: React.FC<ChartAutoSizerProps> = ({ className, style, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<ChartSize | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof ResizeObserver === 'undefined') {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
      }
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      if (width <= 0 || height <= 0) return;
      setSize((prev) => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className} style={{ width: '100%', height: '100%', ...style }}>
      {size ? children(size) : null}
    </div>
  );
};
