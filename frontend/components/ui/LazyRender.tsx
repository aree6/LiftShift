import { useEffect, useRef, useState } from 'react';

type RootMargin = `${number}px` | `${number}px ${number}px` | `${number}px ${number}px ${number}px` | `${number}px ${number}px ${number}px ${number}px`;

interface LazyRenderProps {
  children: React.ReactNode;
  placeholder?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  rootMargin?: RootMargin;
  threshold?: number;
  once?: boolean;
  /** Render children immediately on first paint (above-fold content). */
  eager?: boolean;
}

export const LazyRender: React.FC<LazyRenderProps> = ({
  children,
  placeholder,
  className,
  style,
  rootMargin = '400px 0px',
  threshold = 0.01,
  once = true,
  eager = false,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(eager);

  useEffect(() => {
    if (eager) return;
    const el = ref.current;
    if (!el) return;
    if (typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      setVisible(true);
      return;
    }

    // Let IntersectionObserver do the first visibility check. Reading
    // getBoundingClientRect here forced a full layout pass during mount on
    // every lazy boundary, which showed up as long interaction tasks.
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
  }, [eager, once, rootMargin, threshold]);

  return (
    <div ref={ref} className={className} style={style}>
      {visible ? children : placeholder ?? null}
    </div>
  );
};
