import { createExerciseNameResolver, type ExerciseNameResolution } from './exerciseNameResolver';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{
    names?: string[];
    queries?: string[];
    primaryMuscles?: string[];
    secondaryMuscles?: string[];
  }>) => void) | null;
  postMessage: (message: { results?: ExerciseNameResolution[]; error?: string }) => void;
};

scope.onmessage = (event) => {
  try {
    const names = Array.isArray(event.data?.names) ? event.data.names : [];
    const queries = Array.isArray(event.data?.queries) ? event.data.queries : [];
    const primaryMuscles = event.data?.primaryMuscles;
    const secondaryMuscles = event.data?.secondaryMuscles;
    let candidateMuscles: Map<string, { primary_muscle?: string; secondary_muscle?: string }> | undefined;
    if (Array.isArray(primaryMuscles) && Array.isArray(secondaryMuscles)) {
      candidateMuscles = new Map();
      for (let i = 0; i < names.length; i++) {
        candidateMuscles.set(names[i], {
          primary_muscle: primaryMuscles[i],
          secondary_muscle: secondaryMuscles[i],
        });
      }
    }
    const resolver = createExerciseNameResolver(names, candidateMuscles ? { candidateMuscles } : undefined);
    scope.postMessage({ results: queries.map((query) => resolver.resolve(query)) });
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
