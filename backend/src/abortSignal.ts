// Shared AbortSignal.timeout guard: older runtimes / edge environments may
// lack AbortSignal.timeout. Degrade to no timeout (undefined signal) instead
// of throwing TypeError during fetch argument evaluation.
export const timeoutSignal = (timeoutMs: number): AbortSignal | undefined => {
  if (typeof AbortSignal === 'undefined') return undefined;
  if (typeof AbortSignal.timeout !== 'function') return undefined;
  return AbortSignal.timeout(timeoutMs);
};

// Merge a per-fetch timeout with an optional external (e.g. client-disconnect
// or route-deadline) signal. Either aborting aborts the merged signal.
// Callers must invoke cleanup() when the fetch settles to drop listeners.
export const mergeTimeoutSignal = (
  timeoutMs: number,
  external?: AbortSignal,
): { signal: AbortSignal | undefined; cleanup: () => void } => {
  const timeout = timeoutSignal(timeoutMs);
  if (!external) return { signal: timeout, cleanup: () => undefined };
  if (external.aborted) return { signal: external, cleanup: () => undefined };
  if (!timeout) return { signal: external, cleanup: () => undefined };
  const ctrl = new AbortController();
  const cancel = (): void => {
    try {
      ctrl.abort();
    } catch {
      // Silent fail
    }
  };
  if (timeout.aborted) {
    cancel();
  } else {
    timeout.addEventListener('abort', cancel, { once: true });
  }
  external.addEventListener('abort', cancel, { once: true });
  return {
    signal: ctrl.signal,
    cleanup: () => {
      timeout.removeEventListener('abort', cancel);
      external.removeEventListener('abort', cancel);
    },
  };
};

// Structural minimum of an Express/Node response needed to abort work when
// the client disconnects mid-request. 'close' also fires after a normal
// finish, so only abort while the response has not ended.
type CloseSignalSource = {
  once: (event: 'close', listener: () => void) => unknown;
  removeListener?: (event: 'close', listener: () => void) => unknown;
  writableEnded?: boolean;
};

export const createCloseAbort = (
  res: CloseSignalSource,
): { signal: AbortSignal; cleanup: () => void } => {
  const controller = new AbortController();
  const onClose = (): void => {
    if (!res.writableEnded) controller.abort();
  };
  res.once('close', onClose);
  return {
    signal: controller.signal,
    cleanup: () => {
      res.removeListener?.('close', onClose);
    },
  };
};
