import React, { useEffect, useRef, useState } from 'react';

type RootMargin = `${number}px` | `${number}px ${number}px` | `${number}px ${number}px ${number}px` | `${number}px ${number}px ${number}px ${number}px`;

const parseRootMarginPx = (rootMargin: string): { vertical: number; horizontal: number } => {
  const nums = rootMargin.trim().split(/\s+/).map((part) => parseFloat(part));
  if (nums.some((n) => !Number.isFinite(n))) return { vertical: 400, horizontal: 0 };
  let top = 0;
  let right = 0;
  let bottom = 0;
  let left = 0;
  if (nums.length === 1) {
    top = right = bottom = left = nums[0];
  } else if (nums.length === 2) {
    top = bottom = nums[0];
    right = left = nums[1];
  } else if (nums.length === 3) {
    top = nums[0];
    right = left = nums[1];
    bottom = nums[2];
  } else {
    [top, right, bottom, left] = nums;
  }
  return {
    vertical: Math.max(Math.abs(top), Math.abs(bottom)),
    horizontal: Math.max(Math.abs(right), Math.abs(left)),
  };
};

interface LazyRenderProps {
  children: React.ReactNode;
  placeholder?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  rootMargin?: RootMargin;
  threshold?: number;
  once?: boolean;
  preloadPx?: number;
}

export const LazyRender: React.FC<LazyRenderProps> = ({
  children,
  placeholder,
  className,
  style,
  rootMargin = '400px 0px',
  threshold = 0.01,
  once = true,
  preloadPx,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (typeof window !== 'undefined') {
      const rect = el.getBoundingClientRect();
      const marginPx = parseRootMarginPx(rootMargin);
      const verticalPreloadPx = preloadPx ?? marginPx.vertical;
      const horizontalPreloadPx = preloadPx ?? marginPx.horizontal;
      const inPreloadBand =
        rect.top <= window.innerHeight + verticalPreloadPx &&
        rect.bottom >= -verticalPreloadPx &&
        rect.left <= window.innerWidth + horizontalPreloadPx &&
        rect.right >= -horizontalPreloadPx;
      if (inPreloadBand) {
        setVisible(true);
        if (once) return;
      }
    }

    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }

    const obs = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting);
        if (!hit) return;
        setVisible(true);
        if (once) obs.disconnect();
      },
      { root: null, rootMargin, threshold }
    );

    obs.observe(el);
    return () => obs.disconnect();
  }, [once, preloadPx, rootMargin, threshold]);

  return (
    <div ref={ref} className={className} style={style}>
      {visible ? children : placeholder ?? null}
    </div>
  );
};
