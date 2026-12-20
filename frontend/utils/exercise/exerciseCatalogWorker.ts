import Papa from 'papaparse';
import { buildExerciseCatalog, type ExerciseCatalogRow, type RawCatalogRow } from './exerciseCatalogBuilder';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ text?: string }>) => void) | null;
  postMessage: (message: { rows?: ExerciseCatalogRow[]; error?: string }) => void;
};

scope.onmessage = (event) => {
  try {
    const text = typeof event.data?.text === 'string' ? event.data.text : '';
    const parsed = Papa.parse<RawCatalogRow>(text, {
      header: true,
      skipEmptyLines: true,
    });
    const catalog = buildExerciseCatalog(parsed.data);
    if (catalog.rows.length === 0) {
      scope.postMessage({ error: 'Exercise catalog is empty or unparseable' });
      return;
    }
    scope.postMessage({ rows: catalog.rows });
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
