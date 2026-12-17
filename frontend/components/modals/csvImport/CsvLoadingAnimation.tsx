import React, { useEffect, useState } from 'react';
import { DotLottieReact, setWasmUrl } from '@lottiefiles/dotlottie-react';
import wasmUrl from '@lottiefiles/dotlottie-web/dotlottie-player.wasm?url';
import { CSV_LOADING_ANIMATION_SRC, assetPath } from '../../../constants';
import { PuzzleLoadingAnimation } from './PuzzleLoadingAnimation';

// Serve the player WASM from our own origin instead of jsDelivr/unpkg. Those
// CDNs are blocked or unreachable on some networks; dotlottie-web then logs
// "Primary/Backup WASM URL failed" + "WASM loading failed from all sources."
// to console.error and the animation never starts.
setWasmUrl(wasmUrl);

type CsvLoadingAnimationProps = {
  className?: string;
  size?: number;
};

export const CsvLoadingAnimation: React.FC<CsvLoadingAnimationProps> = ({
  className,
  size = 160,
}) => {
  const [data, setData] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    // Fetch the Lottie JSON ourselves so a flaky network / transient 5xx
    // degrades to the built-in SVG fallback instead of dotlottie-web logging
    // "Failed to load animation data from URL: ..." via console.error.
    fetch(assetPath(CSV_LOADING_ANIMATION_SRC), { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        if (!cancelled) setData(text);
      })
      .catch(() => {
        // Keep the SVG fallback; abort on unmount lands here too.
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  return (
    <div
      className={className}
      style={{ width: size, height: size }}
      aria-label="Loading"
      role="img"
    >
      {data ? (
        <DotLottieReact
          data={data}
          loop
          autoplay
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <PuzzleLoadingAnimation size={size} />
      )}
    </div>
  );
};
