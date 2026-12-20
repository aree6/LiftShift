import { createFingerprintMatcher } from './exerciseFingerprint';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ names?: string[]; queries?: string[] }>) => void) | null;
  postMessage: (message: { results?: Array<string | null>; error?: string }) => void;
};

scope.onmessage = (event) => {
  try {
    const names = Array.isArray(event.data?.names) ? event.data.names : [];
    const queries = Array.isArray(event.data?.queries) ? event.data.queries : [];
    const matcher = createFingerprintMatcher(names);
    const results = queries.map((query) => {
      const match = matcher.match(query);
      return match.method !== 'none' && match.name ? match.name : null;
    });
    scope.postMessage({ results });
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
