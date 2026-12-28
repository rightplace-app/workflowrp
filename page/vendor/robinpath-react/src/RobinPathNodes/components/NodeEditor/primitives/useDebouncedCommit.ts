import { useCallback, useEffect, useRef } from "react";

/**
 * Uniform commit policy for every NodeEditor form.
 *
 *   const commit = useDebouncedCommit(onChange, { debounceMs: 300 });
 *   commit(nextValues);     // debounced
 *   commit.flush();         // run any pending commit immediately (blur / Enter)
 *   commit.cancel();        // drop pending commit (reset)
 *
 * Replaces the three competing strategies that lived in NodeForm (150 ms),
 * AssignmentNodeForm (300 ms), and ForLoopNodeForm (no debounce).
 */
export interface DebouncedCommit<T> {
  (value: T): void;
  flush: () => void;
  cancel: () => void;
}

export interface UseDebouncedCommitOptions {
  debounceMs?: number;
}

export function useDebouncedCommit<T>(
  onCommit: (value: T) => void | Promise<unknown>,
  { debounceMs = 300 }: UseDebouncedCommitOptions = {}
): DebouncedCommit<T> {
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<{ value: T } | null>(null);
  const onCommitRef = useRef(onCommit);

  useEffect(() => {
    onCommitRef.current = onCommit;
  }, [onCommit]);

  const flush = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    if (pending) {
      pendingRef.current = null;
      onCommitRef.current(pending.value);
    }
  }, []);

  const cancel = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRef.current = null;
  }, []);

  useEffect(() => () => cancel(), [cancel]);

  const commit = useCallback(
    (value: T) => {
      pendingRef.current = { value };
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const pending = pendingRef.current;
        pendingRef.current = null;
        if (pending) onCommitRef.current(pending.value);
      }, debounceMs);
    },
    [debounceMs]
  );

  const decorated = commit as DebouncedCommit<T>;
  decorated.flush = flush;
  decorated.cancel = cancel;
  return decorated;
}
