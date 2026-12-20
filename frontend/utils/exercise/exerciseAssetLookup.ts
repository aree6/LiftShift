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

// Cache for fingerprint matcher
let matcherCache: ReturnType<typeof createFingerprintMatcher> | null = null;
let matcherRef: Map<string, ExerciseAsset> | null = null;

// Cache for lowercase lookups
let lowerCache: Map<string, ExerciseAsset> | null = null;
let lowerRef: Map<string, ExerciseAsset> | null = null;

// Resolved-asset results keyed by raw input for the active catalog map. The
// catalog has thousands of names; resolving a miss with the fuzzy matcher on
// every set in a data scan is needlessly expensive.
let resultRef: Map<string, ExerciseAsset> | null = null;
let resultCache = new Map<string, ExerciseAsset | null>();

const getLowerMap = (assetsMap: Map<string, ExerciseAsset>): Map<string, ExerciseAsset> => {
  if (lowerRef === assetsMap && lowerCache) return lowerCache;
  const m = new Map<string, ExerciseAsset>();
  assetsMap.forEach((v, k) => m.set(k.toLowerCase(), v));
  lowerCache = m;
  lowerRef = assetsMap;
  return m;
};

const getMatcher = (assetsMap: Map<string, ExerciseAsset>) => {
  if (matcherRef === assetsMap && matcherCache) return matcherCache;
  matcherCache = createFingerprintMatcher(Array.from(assetsMap.keys()));
  matcherRef = assetsMap;
  return matcherCache;
};

export const getExerciseAssetPrewarmQueries = (
  assetsMap: Map<string, ExerciseAsset>,
  rawNames: readonly string[],
): string[] => {
  const lower = getLowerMap(assetsMap);
  const missing = new Set<string>();
  for (const raw of rawNames) {
    const normalized = stripExerciseSourceLabel(raw);
    if (!normalized) continue;
    if (assetsMap.has(normalized) || lower.has(normalized.toLowerCase())) continue;
    missing.add(normalized);
  }
  return Array.from(missing);
};

export const seedExerciseAssetLookupResults = (
  assetsMap: Map<string, ExerciseAsset>,
  rawNames: readonly string[],
  resolvedByNormalized: ReadonlyMap<string, string | null>,
): void => {
  if (resultRef !== assetsMap) {
    resultRef = assetsMap;
    resultCache = new Map();
  }
  const lower = getLowerMap(assetsMap);
  for (const raw of rawNames) {
    const normalized = stripExerciseSourceLabel(raw);
    if (!resolvedByNormalized.has(normalized)) continue;
    const resolvedName = resolvedByNormalized.get(normalized);
    const asset = resolvedName
      ? assetsMap.get(resolvedName) ?? lower.get(resolvedName.toLowerCase())
      : undefined;
    if (resultCache.size < 4096) resultCache.set(raw, asset ?? null);
  }
};

export const createExerciseAssetLookup = (assetsMap: Map<string, ExerciseAsset>): ExerciseAssetLookup => {
  const lower = getLowerMap(assetsMap);
  if (resultRef !== assetsMap) {
    resultRef = assetsMap;
    resultCache = new Map();
  }
  let localMatcher: ReturnType<typeof createFingerprintMatcher> | null = null;
  const getLazyMatcher = () => {
    if (!localMatcher) localMatcher = getMatcher(assetsMap);
    return localMatcher;
  };

  const resolveName = (rawName: string): MatchResult => getLazyMatcher().match(stripExerciseSourceLabel(rawName));

  const getAsset = (rawName: string): ExerciseAsset | undefined => {
    const cached = resultCache.get(rawName);
    if (cached !== undefined) return cached ?? undefined;

    const normalizedName = stripExerciseSourceLabel(rawName);
    // Fast path: exact match
    const exact = assetsMap.get(normalizedName);
    if (exact) {
      if (resultCache.size < 4096) resultCache.set(rawName, exact);
      return exact;
    }

    // Fast path: case-insensitive match
    const lowerAsset = lower.get(normalizedName.toLowerCase());
    if (lowerAsset) {
      if (resultCache.size < 4096) resultCache.set(rawName, lowerAsset);
      return lowerAsset;
    }

    // Use fingerprint matcher for fuzzy matching only when fast paths miss.
    const resolved = getLazyMatcher().match(normalizedName);
    const asset =
      resolved.method !== 'none' && resolved.name
        ? assetsMap.get(resolved.name) ?? lower.get(resolved.name.toLowerCase())
        : undefined;
    if (resultCache.size < 4096) resultCache.set(rawName, asset ?? null);
    return asset;
  };

  return { resolveName, getAsset };
};
