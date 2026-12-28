/**
 * Hook for n8n-style flow execution visualization.
 * Connects block events from the CLI server to the nodeFlowStateAtom.
 *
 * Usage in host app:
 *   const { onBlockEvent, resetFlow } = useFlowExecution();
 *   // Pass onBlockEvent as the onBlock callback to executeScriptStream
 *   // Call resetFlow before starting a new run
 */

import { useCallback } from 'react';
import { useSetAtom } from 'jotai';
import { nodeFlowStateAtom, type NodeExecutionState } from '../atoms/execution';
import type { BlockEvent } from '../types';

export function useFlowExecution() {
  const setFlowState = useSetAtom(nodeFlowStateAtom);

  /** Reset all node states to idle before a new run */
  const resetFlow = useCallback(() => {
    setFlowState(new Map());
  }, [setFlowState]);

  /** Process a block event and update node flow state */
  const onBlockEvent = useCallback((event: BlockEvent) => {
    setFlowState((prev) => {
      const next = new Map(prev);
      const nodeKey = event.nodeKey;

      switch (event.status) {
        case 'start': {
          next.set(nodeKey, {
            status: 'running',
          });
          break;
        }
        case 'complete': {
          if (nodeKey === 'script') break; // skip script summary for node state
          next.set(nodeKey, {
            status: 'done',
            durationMs: event.durationMs,
            result: event.result,
            logs: event.logs,
            variables: event.variables,
          });
          break;
        }
        case 'error': {
          if (nodeKey === 'script') break;
          const existing = next.get(nodeKey);
          // Don't overwrite done state with retry errors
          if (existing?.status === 'done') break;
          next.set(nodeKey, {
            status: 'error',
            durationMs: event.durationMs,
            error: event.error,
          });
          break;
        }
        case 'branch_taken': {
          next.set(nodeKey, {
            ...(next.get(nodeKey) || { status: 'running' }),
            branch: event.branch || undefined,
          });
          break;
        }
        case 'branch_skipped': {
          // Don't overwrite — the node might have a taken branch already
          break;
        }
        case 'iteration': {
          next.set(nodeKey, {
            status: 'running',
            progressCurrent: event.iteration,
            progressTotal: event.iterationTotal,
          });
          break;
        }
        case 'progress': {
          const current = next.get(event.blockKey || nodeKey);
          next.set(event.blockKey || nodeKey, {
            ...(current || { status: 'running' }),
            status: 'running',
            progressCurrent: event.progressCurrent,
            progressTotal: event.progressTotal,
            progressMessage: event.progressMessage,
          });
          break;
        }
        case 'paused': {
          // Keep current state but could add paused indicator
          break;
        }
        case 'cancelled': {
          next.set(nodeKey, {
            status: 'error',
            error: 'Cancelled',
          });
          break;
        }
      }

      return next;
    });
  }, [setFlowState]);

  return { onBlockEvent, resetFlow };
}
