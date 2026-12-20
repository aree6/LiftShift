import LZString from 'lz-string';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ text?: string }>) => void) | null;
  postMessage: (message: { compressed?: string; error?: string }) => void;
};

scope.onmessage = (event) => {
  try {
    const text = typeof event.data?.text === 'string' ? event.data.text : '';
    scope.postMessage({ compressed: LZString.compressToUTF16(text) });
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
