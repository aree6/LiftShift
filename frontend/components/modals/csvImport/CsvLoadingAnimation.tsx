import React from 'react';
import { DotLottieReact, setWasmUrl } from '@lottiefiles/dotlottie-react';
import wasmUrl from '@lottiefiles/dotlottie-web/dotlottie-player.wasm?url';
import { CSV_LOADING_ANIMATION_SRC, assetPath } from '../../../constants';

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
  return (
    <div
      className={className}
      style={{ width: size, height: size }}
      aria-label="Loading"
      role="img"
    >
      <DotLottieReact
        src={assetPath(CSV_LOADING_ANIMATION_SRC)}
        loop
        autoplay
        style={{ width: '100%', height: '100%' }}
      />
    </div>
  );
};
