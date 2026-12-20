import type { ExerciseAsset } from '../data/exerciseAssets';
import {
  createExerciseNameResolver,
  type ExerciseNameResolution,
  type ExerciseNameResolver,
} from './exerciseNameResolver';

// Asset maps are large (thousands of aliases) and fuzzy resolver construction
// is expensive. Share one resolver per loaded assets map across all consumers.
const resolverByAssetsMap = new WeakMap<Map<string, ExerciseAsset>, ExerciseNameResolver>();
const wrappedResolverByAssetsMap = new WeakMap<Map<string, ExerciseAsset>, ExerciseNameResolver>();
const resultCacheByAssetsMap = new WeakMap<Map<string, ExerciseAsset>, Map<string, ExerciseNameResolution>>();

const ensureResolverState = (assetsMap: Map<string, ExerciseAsset>) => {
  let resolver = resolverByAssetsMap.get(assetsMap);
  let resultCache = resultCacheByAssetsMap.get(assetsMap);
  if (!resolver || !resultCache) {
    resolver = createExerciseNameResolver(assetsMap.keys());
    resultCache = new Map();
    resolverByAssetsMap.set(assetsMap, resolver);
    resultCacheByAssetsMap.set(assetsMap, resultCache);
  }
  return { resolver, resultCache };
};

export const getAssetNameResolver = (assetsMap: Map<string, ExerciseAsset>): ExerciseNameResolver => {
  const wrapped = wrappedResolverByAssetsMap.get(assetsMap);
  if (wrapped) return wrapped;

  const { resolver, resultCache } = ensureResolverState(assetsMap);
  const cachedResolver: ExerciseNameResolver = {
    resolve(rawName: string) {
      const cached = resultCache.get(rawName);
      if (cached) return cached;
      const result = resolver.resolve(rawName);
      if (resultCache.size < 8192) resultCache.set(rawName, result);
      return result;
    },
  };
  wrappedResolverByAssetsMap.set(assetsMap, cachedResolver);
  return cachedResolver;
};

export const seedAssetNameResolutions = (
  assetsMap: Map<string, ExerciseAsset>,
  resolutions: ReadonlyMap<string, ExerciseNameResolution>,
): void => {
  const { resultCache } = ensureResolverState(assetsMap);
  for (const [rawName, resolution] of resolutions) {
    if (resultCache.size < 8192) resultCache.set(rawName, resolution);
  }
};
