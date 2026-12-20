import {
  createExerciseNameResolver,
  type ExerciseNameMuscleInfo,
  type ExerciseNameResolver,
} from '../../exercise/exerciseNameResolver';
import { stripExerciseSourceLabel } from '../../exercise/exerciseSourceLabel';
import { loadExerciseCatalog, normalizeExerciseKey } from '../../exercise/exerciseCatalog';

export interface ExerciseMuscleData {
  name: string;
  equipment: string;
  primary_muscle: string;
  secondary_muscle: string;
}

let exerciseMuscleCache: Map<string, ExerciseMuscleData> | null = null;

/** Synchronous access to the already-loaded map (null before first load). */
export const getCachedExerciseMuscleData = (): Map<string, ExerciseMuscleData> | null => exerciseMuscleCache;

export const loadExerciseMuscleData = async (): Promise<Map<string, ExerciseMuscleData>> => {
  if (exerciseMuscleCache) return exerciseMuscleCache;

  try {
    const catalog = await loadExerciseCatalog();
    const map = new Map<string, ExerciseMuscleData>();

    for (const row of catalog.rows) {
      const data: ExerciseMuscleData = {
        name: row.name,
        equipment: row.equipment ?? '',
        primary_muscle: row.primary_muscle ?? '',
        secondary_muscle: row.secondary_muscle ?? '',
      };

      // Keys are lowercase; register the normalized key and every observed
      // spelling so exact lookups resolve to the same canonical entry.
      map.set(row.key, data);
      for (const alias of row.aliases) {
        map.set(alias.toLowerCase(), data);
      }
    }

    exerciseMuscleCache = map;
    return map;
  } catch (error) {
    console.error('Failed to load exercise muscle data:', error);
    return new Map();
  }
};

// Cached resolver for fuzzy exercise name matching
let exerciseResolverCache: ExerciseNameResolver | null = null;
let exerciseResolverRef: Map<string, ExerciseMuscleData> | null = null;

const getExerciseResolver = (muscleData: Map<string, ExerciseMuscleData>): ExerciseNameResolver => {
  if (exerciseResolverRef === muscleData && exerciseResolverCache) {
    return exerciseResolverCache;
  }
  // Create resolver from the canonical names (values, not keys which are lowercased)
  const canonicalNames: string[] = [];
  const candidateMuscles = new Map<string, ExerciseNameMuscleInfo>();
  for (const data of new Set(muscleData.values())) {
    canonicalNames.push(data.name);
    candidateMuscles.set(data.name, {
      primary_muscle: data.primary_muscle,
      secondary_muscle: data.secondary_muscle,
    });
  }

  exerciseResolverCache = createExerciseNameResolver(canonicalNames, { candidateMuscles });
  exerciseResolverRef = muscleData;
  return exerciseResolverCache;
};

const lookupResultCache = new WeakMap<Map<string, ExerciseMuscleData>, Map<string, ExerciseMuscleData | null>>();

export const seedExerciseMuscleLookupResults = (
  muscleData: Map<string, ExerciseMuscleData>,
  results: ReadonlyMap<string, ExerciseMuscleData | null>,
): void => {
  let mapCache = lookupResultCache.get(muscleData);
  if (!mapCache) {
    mapCache = new Map();
    lookupResultCache.set(muscleData, mapCache);
  }
  for (const [title, data] of results) {
    if (mapCache.size < 8192) mapCache.set(title, data);
  }
};

/**
 * Look up exercise muscle data with fuzzy name matching.
 * This handles variations in exercise names from different CSV sources.
 */
export const lookupExerciseMuscleData = (
  exerciseTitle: string,
  muscleData: Map<string, ExerciseMuscleData>
): ExerciseMuscleData | undefined => {
  if (!exerciseTitle || muscleData.size === 0) return undefined;

  let mapCache = lookupResultCache.get(muscleData);
  if (!mapCache) {
    mapCache = new Map();
    lookupResultCache.set(muscleData, mapCache);
  }
  if (mapCache.has(exerciseTitle)) {
    return mapCache.get(exerciseTitle) ?? undefined;
  }

  const normalizedTitle = stripExerciseSourceLabel(exerciseTitle);

  // Try exact lowercase and normalized matches first (fast paths)
  const exactMatch =
    muscleData.get(normalizedTitle.toLowerCase()) ??
    muscleData.get(normalizeExerciseKey(normalizedTitle));
  if (exactMatch) {
    mapCache.set(exerciseTitle, exactMatch);
    return exactMatch;
  }

  // Use fuzzy resolver for non-exact matches
  const resolver = getExerciseResolver(muscleData);
  const resolution = resolver.resolve(normalizedTitle);

  if (resolution.method !== 'none' && resolution.name) {
    const resolved =
      muscleData.get(resolution.name.toLowerCase()) ??
      muscleData.get(normalizeExerciseKey(resolution.name));
    mapCache.set(exerciseTitle, resolved ?? null);
    return resolved;
  }

  mapCache.set(exerciseTitle, null);
  return undefined;
};
