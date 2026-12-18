import React from 'react';

export type PreloadableComponent<C extends React.ComponentType<any>> = C & {
  /** Warm the underlying module chunk. Resolves even on failure (best effort). */
  preload: () => Promise<void>;
};

/**
 * Like React.lazy, but with an explicit preload hook backed by the same
 * loader/promise the render path uses. Once preloaded, the component renders
 * synchronously on first mount (no Suspense fallback delay) while still
 * keeping the modal code out of the initial bundle.
 */
export function createPreloadableComponent<C extends React.ComponentType<any>>(
  loader: () => Promise<{ default: C }>,
): PreloadableComponent<C> {
  let Loaded: C | null = null;
  let loadPromise: Promise<void> | null = null;

  const load = (): Promise<void> => {
    if (!loadPromise) {
      loadPromise = loader()
        .then((mod) => {
          Loaded = mod.default;
        })
        .catch((err) => {
          // Allow a later render/preload attempt to retry after a failed fetch.
          loadPromise = null;
          throw err;
        });
    }
    return loadPromise;
  };

  const Component = (props: React.ComponentProps<C>): React.ReactElement => {
    if (Loaded) return React.createElement(Loaded as React.ComponentType<any>, props);
    throw load();
  };

  Component.displayName = 'PreloadableModal';
  const preload = (): Promise<void> => load().catch(() => undefined);
  return Object.assign(Component, { preload }) as unknown as PreloadableComponent<C>;
}
