import type { ExerciseAsset } from '../data/exerciseAssets';
import {
  createFingerprintMatcher,
  type MatchResult,
} from './exerciseFingerprint';
import { stripExerciseSourceLabel } from './exerciseSourceLabel';

export interface ExerciseAssetLookup {
  resolveName: (rawName: string) => MatchResult;
  getAsset: (rawName: string) => ExerciseAsset | undefined;
}

// Caches keyed per assets map so placeholder/empty maps from a view's first
// render cannot evict the full-catalog matcher/indexes.
const matcherCache = new WeakMap<Map<string, ExerciseAsset>, ReturnType<typeof createFingerprintMatcher>>();
const lowerCache = new WeakMap<Map<string, ExerciseAsset>, Map<string, ExerciseAsset>>();
const resolvedAssetCache = new WeakMap<Map<string, ExerciseAsset>, Map<string, ExerciseAsset | null>>();
const resolvedNameCache = new WeakMap<Map<string, ExerciseAsset>, Map<string, MatchResult>>();

const getLowerMap = (assetsMap: Map<string, ExerciseAsset>): Map<string, ExerciseAsset> => {
  const cached = lowerCache.get(assetsMap);
  if (cached) return cached;
  const m = new Map<string, ExerciseAsset>();
  assetsMap.forEach((v, k) => m.set(k.toLowerCase(), v));
  lowerCache.set(assetsMap, m);
  return m;
};

const getMatcher = (assetsMap: Map<string, ExerciseAsset>) => {
  const cached = matcherCache.get(assetsMap);
  if (cached) return cached;
  const matcher = createFingerprintMatcher(Array.from(assetsMap.keys()));
  matcherCache.set(assetsMap, matcher);
  return matcher;
};

export const createExerciseAssetLookup = (assetsMap: Map<string, ExerciseAsset>): ExerciseAssetLookup => {
  const lower = getLowerMap(assetsMap);
  let resolvedAssets = resolvedAssetCache.get(assetsMap);
  if (!resolvedAssets) {
    resolvedAssets = new Map();
    resolvedAssetCache.set(assetsMap, resolvedAssets);
  }
  let resolvedNames = resolvedNameCache.get(assetsMap);
  if (!resolvedNames) {
    resolvedNames = new Map();
    resolvedNameCache.set(assetsMap, resolvedNames);
  }
  // Build the fingerprint matcher lazily: most exact/case-insensitive lookups
  // never need the fuzzy index, and tab switches remount lists that look up
  // many names immediately.
  let matcher: ReturnType<typeof createFingerprintMatcher> | null = null;
  const ensureMatcher = () => {
    if (!matcher) matcher = getMatcher(assetsMap);
    return matcher;
  };

  const resolveName = (rawName: string): MatchResult => {
    const cached = resolvedNames.get(rawName);
    if (cached) return cached;
    const result = ensureMatcher().match(stripExerciseSourceLabel(rawName));
    if (resolvedNames.size < 4000) resolvedNames.set(rawName, result);
    return result;
  };

  const getAsset = (rawName: string): ExerciseAsset | undefined => {
    if (assetsMap.size === 0) return undefined;
    const normalizedName = stripExerciseSourceLabel(rawName);
    if (resolvedAssets.has(normalizedName)) return resolvedAssets.get(normalizedName) ?? undefined;

    // Fast path: exact match
    if (assetsMap.has(normalizedName)) {
      const asset = assetsMap.get(normalizedName);
      resolvedAssets.set(normalizedName, asset ?? null);
      return asset;
    }
    
    // Fast path: case-insensitive match
    const lowerAsset = lower.get(normalizedName.toLowerCase());
    if (lowerAsset) {
      resolvedAssets.set(normalizedName, lowerAsset);
      return lowerAsset;
    }
    
    // Use fingerprint matcher for fuzzy matching
    const resolved = ensureMatcher().match(normalizedName);
    const asset = resolved.method !== 'none' && resolved.name
      ? (assetsMap.get(resolved.name) ?? lower.get(resolved.name.toLowerCase()))
      : undefined;
    if (resolvedAssets.size < 4000) resolvedAssets.set(normalizedName, asset ?? null);
    return asset;
  };

  return { resolveName, getAsset };
};
