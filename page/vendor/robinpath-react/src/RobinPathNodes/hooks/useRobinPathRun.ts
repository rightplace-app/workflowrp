import { useCallback, useRef, useEffect } from 'react';
import { useAtom, useSetAtom } from 'jotai';
import type { InstalledModuleInfo, RemoteExecutionResult, ASTNode, ExecutionStep } from '../types';
import type { BlockEvent } from '../types';
import {
  runResultAtom,
  runErrorAtom,
  runLogsAtom,
  executionStepsAtom,
  variablesAtom,
  isRunningAtom,
  hasRunOnceAtom,
  stopRunAtom,
  nodeFlowStateAtom,
  resultDrawerEnabledAtom,
  resultDrawerOpenAtom,
  devToolTabAtom,
  type NodeExecutionState,
} from '../atoms';

/**
 * Convert an engine `branch` label (`if` | `elseif_<n>` | `else`) into
 * the pseudo-node id that useASTToFlow assigns to the branch's label
 * card. The label is a synthetic React Flow node — engine events are
 * keyed to the parent ifBlock, so we have to derive the label key on
 * the client to mark its flow state.
 */
function branchLabelKey(ifKey: string, branch: string | undefined): string | null {
  if (!branch) return null;
  // Mirror useASTToFlow branchKey naming: `${ifKey}-then`, `-else`,
  // `-elseif-N`. The label pseudo-node id is then `${branchKey}-label`.
  if (branch === 'if') return `${ifKey}-then-label`;
  if (branch === 'else') return `${ifKey}-else-label`;
  const m = /^elseif_(\d+)$/.exec(branch);
  if (m) return `${ifKey}-elseif-${m[1]}-label`;
  return null;
}

interface UseRobinPathRunOptions {
  installedModules?: InstalledModuleInfo[];
  onRemoteExecution?: (script: string) => Promise<RemoteExecutionResult>;
  /** Called when user clicks stop. Host should cancel the backend execution. */
  onStopExecution?: () => void;
  /**
   * Subscribe to real-time block events from the host backend.
   * Returns a cleanup function to unsubscribe.
   * If not provided, no real-time block event updates.
   */
  onSubscribeBlockEvents?: (handler: (event: BlockEvent) => void) => (() => void);
}

export function useRobinPathRun(script: string, options?: UseRobinPathRunOptions) {
  const [runResult, setRunResult] = useAtom(runResultAtom);
  const [runError, setRunError] = useAtom(runErrorAtom);
  const [runLogs, setRunLogs] = useAtom(runLogsAtom);
  const [executionSteps, setExecutionSteps] = useAtom(executionStepsAtom);
  const [variables, setVariables] = useAtom(variablesAtom);
  const [isRunning, setIsRunning] = useAtom(isRunningAtom);
  const [hasRunOnce, setHasRunOnce] = useAtom(hasRunOnceAtom);
  const setStopRun = useSetAtom(stopRunAtom);
  const setNodeFlowState = useSetAtom(nodeFlowStateAtom);
  // Result Drawer wiring — when the drawer feature is on, every run
  // auto-opens it on the Result tab so users see output without
  // having to manually switch views. Read via raw store access so
  // we don't add another render-binding for state we only need
  // imperatively inside the run-kickoff callback.
  const setResultDrawerOpen = useSetAtom(resultDrawerOpenAtom);
  const setDevToolTab = useSetAtom(devToolTabAtom);
  const resultDrawerEnabledRef = useRef(false);
  const drawerEnabledLive = useAtom(resultDrawerEnabledAtom)[0];
  resultDrawerEnabledRef.current = drawerEnabledLive;

  const onRemoteExecutionRef = useRef(options?.onRemoteExecution);
  onRemoteExecutionRef.current = options?.onRemoteExecution;

  /** Update node flow state from a block event */
  const processBlockEvent = useCallback((event: BlockEvent) => {
    setNodeFlowState((prev) => {
      const next = new Map(prev);
      const key = event.nodeKey;
      if (key === 'script' || key === 'executor') return next;

      if (event.status === 'start') {
        next.set(key, { status: 'running' });
      } else if (event.status === 'complete') {
        const existing = next.get(key);
        next.set(key, {
          status: 'done',
          durationMs: event.durationMs,
          result: event.result,
          logs: event.logs,
          variables: event.variables,
          // Preserve branch info from branch_taken event
          branch: existing?.branch,
        });
        // If this complete is for an ifBlock that earlier got a
        // branch_taken event, also flip its branch label to done.
        // The label is a synthetic pseudo-node — engine never emits
        // events for it, so we sync it from the parent's lifecycle.
        if (existing?.branch) {
          const labelKey = branchLabelKey(key, existing.branch);
          if (labelKey) next.set(labelKey, { status: 'done', branch: existing.branch });
        }
      } else if (event.status === 'error') {
        if (next.get(key)?.status !== 'done') {
          next.set(key, { status: 'error', durationMs: event.durationMs, error: event.error });
        }
      } else if (event.status === 'branch_taken') {
        // Branch resolved — record which branch was taken, but keep
        // the ifBlock and its branch label `running` until the
        // ifBlock's own `block/complete` event fires. Flipping to
        // `done` immediately on branch_taken made the cyan animated
        // edge from `prev → ifBlock` invisible, because the edge
        // animation gate looks for tgt status `running`.
        const existing = next.get(key) || { status: 'running' as const };
        next.set(key, { ...existing, branch: event.branch || undefined });
        const labelKey = branchLabelKey(key, event.branch);
        if (labelKey) next.set(labelKey, { status: 'running', branch: event.branch || undefined });
      } else if (event.status === 'iteration') {
        next.set(key, { status: 'running', progressCurrent: event.iteration, progressTotal: event.iterationTotal });
      } else if (event.status === 'progress') {
        const bk = event.blockKey || key;
        next.set(bk, { ...(next.get(bk) || { status: 'running' }), status: 'running', progressCurrent: event.progressCurrent, progressTotal: event.progressTotal, progressMessage: event.progressMessage });
      } else if (event.status === 'branch_skipped') {
        if (event.type === 'branch') {
          // Engine fired branch_skipped for one of the ifBlock's
          // branch labels. The `key` here is the ifBlock itself —
          // DO NOT touch its state. The ifBlock parent has its own
          // running → done lifecycle (block/start, block/complete);
          // overwriting it with `skipped` here clobbers the
          // `branch` field that block/complete needs to flip the
          // taken label to done, and also clobbers the ifBlock's
          // running state mid-execution. Only mark the synthetic
          // label pseudo-node for the rejected branch.
          if (event.branch) {
            const labelKey = branchLabelKey(key, event.branch);
            if (labelKey) next.set(labelKey, { status: 'skipped', branch: event.branch });
          }
        } else {
          // Block-level skipped — engine fans these out per child
          // statement inside a rejected subtree. `key` is the child.
          next.set(key, { status: 'skipped' });
        }
      }
      return next;
    });
  }, [setNodeFlowState]);

  const handleRun = useCallback(async (opts?: { decorateNodeKeys?: string[] }) => {
    console.log('[useRobinPathRun] handleRun fired', {
      scriptLen: script?.length ?? 0,
      hasOnRemoteExecution: !!onRemoteExecutionRef.current,
      decorateCount: opts?.decorateNodeKeys?.length ?? 0,
    });
    if (!script || !script.trim()) {
      console.warn('[useRobinPathRun] aborting: script is empty');
      setRunResult(null);
      setRunError(null);
      setRunLogs([]);
      setExecutionSteps([]);
      setVariables({});
      return;
    }

    // Reset all state for new run
    setIsRunning(true);
    setHasRunOnce(true);
    setRunError(null);
    setRunResult(null);
    setRunLogs([]);
    setExecutionSteps([]);
    setVariables({});
    setStopRun(false);
    setNodeFlowState(new Map()); // Reset flow visualization

    // Auto-open the Result Drawer (when the feature is on) and
    // focus the Result tab so the user immediately sees output.
    // Cheap: drawer is already mounted; we just toggle its atom.
    if (resultDrawerEnabledRef.current) {
      setResultDrawerOpen(true);
      setDevToolTab('result');
    }

    // Sequential decoration: when the caller passes node keys, walk
    // them node-by-node — each card paints "running" briefly, then
    // flips to "done" / "error" before the next one starts. The real
    // execution still happens as a single backend call (kicked off
    // in the background here); the per-node animation gives the user
    // the same step-by-step feel as the up-to / from-here partial
    // patterns even for Run All.
    //
    // Streaming hosts (Node ref, browser) provide `onSubscribeBlockEvents`
    // and emit real per-node start/complete/branch events with real
    // timing — the decoration walk would stomp those (firing fake
    // 200ms-paced completes for skipped if-branch children, blowing
    // through `time.sleep` instantly, etc). Disable when streaming.
    const hasStreamingEvents = !!options?.onSubscribeBlockEvents;
    const decorate = hasStreamingEvents ? [] : (opts?.decorateNodeKeys ?? []);
    const STEP_MS = 200; // per-node animation step

    if (onRemoteExecutionRef.current) {
      let runErrored = false;
      let runErrorMsg: string | null = null;
      let runDurationMs: number | undefined;
      let remoteResult: RemoteExecutionResult | null = null;

      // Start the remote call in parallel with the decoration walk.
      // The walk reads the latest `runErrored` flag at the moment it
      // settles each node, so a mid-walk failure flips the remaining
      // nodes to red instead of green.
      const remotePromise: Promise<RemoteExecutionResult | null> =
        onRemoteExecutionRef.current(script).then(
          (r) => {
            remoteResult = r;
            runDurationMs = (r as any).duration;
            if (!r.ok) {
              runErrored = true;
              runErrorMsg = r.error || 'Remote execution failed';
            }
            return r;
          },
          (err) => {
            runErrored = true;
            runErrorMsg = err instanceof Error ? err.message : String(err);
            return null;
          },
        );

      try {
        if (decorate.length > 0) {
          for (let i = 0; i < decorate.length; i++) {
            const key = decorate[i];
            const isLast = i === decorate.length - 1;
            processBlockEvent({
              nodeKey: key,
              type: 'block',
              status: 'start',
              index: i,
              total: decorate.length,
              description: null,
              timestamp: Date.now(),
            });
            await new Promise((r) => setTimeout(r, STEP_MS));
            // The backend doesn't ship per-node results in the
            // decoration walk, but the script's final `$` lives on
            // `remoteResult.output` (or `variables.$`). Hand it to the
            // last decorated node so the Result tab in the node editor
            // shows the script's terminal value.
            const remoteAny = remoteResult as any;
            const finalDollar =
              remoteAny?.variables?.$ ??
              remoteAny?.output ??
              undefined;
            processBlockEvent({
              nodeKey: key,
              type: 'block',
              status: runErrored ? 'error' : 'complete',
              index: i,
              total: decorate.length,
              description: null,
              timestamp: Date.now(),
              durationMs: runDurationMs,
              error: runErrored ? runErrorMsg ?? undefined : undefined,
              ...(isLast && !runErrored && finalDollar !== undefined
                ? { result: finalDollar }
                : {}),
            } as BlockEvent);
          }
        }

        // Make sure we read the final result even if the walk finished
        // before the backend did (or there was no decoration walk at
        // all). Errors from the promise were already captured above.
        await remotePromise;

        if (remoteResult && remoteResult.ok) {
          setRunResult(remoteResult.output ?? null);

          // Pull `logs` + `variables` off the remote result. Both are
          // host-side extensions on top of the typed RemoteExecutionResult
          // (the WP plugin's handleRun ships them; Tauri sidecar likewise).
          // Without these `setRunLogs`/`setVariables` calls the Variable
          // tab and structured Log tab never populated even after a
          // successful run — single-string fallback below is from before
          // hosts grew structured outputs.
          const remoteLogs = (remoteResult as any).logs as
            | Array<{ message: string; nodeKey?: string; timestamp?: number; source?: string }>
            | undefined;
          const remoteVars = (remoteResult as any).variables as
            | Record<string, unknown>
            | undefined;

          if (Array.isArray(remoteLogs) && remoteLogs.length > 0) {
            setRunLogs(
              remoteLogs.map((l) => ({
                message: l.message,
                nodeKey: l.nodeKey,
                timestamp: l.timestamp ?? Date.now(),
                source: l.source ?? 'log',
              })),
            );
          } else if (remoteResult.output) {
            // Legacy single-string output → one synthetic log entry.
            setRunLogs([{ message: remoteResult.output, timestamp: Date.now(), source: 'remote' }]);
          }

          if (remoteVars && typeof remoteVars === 'object') {
            setVariables(remoteVars);
          }

          // If the remote result includes block events (from enhanced
          // execution), process them — and ALSO derive ExecutionStep[]
          // entries so the Dev Tool's Result tab actually populates.
          // Before this, every successful run wrote nodeFlowState but
          // left executionStepsAtom empty, so the Result tab always
          // read "No execution results yet."
          const blockEvents = (remoteResult as any).blockEvents as BlockEvent[] | undefined;
          const steps: ExecutionStep[] = [];
          if (Array.isArray(blockEvents)) {
            for (const event of blockEvents) {
              processBlockEvent(event);
              // Only surface steps that actually carry data. The WP host
              // synthesizes a blockEvent per AST top-level node so the
              // canvas can render green checkmarks, but for non-assignment
              // nodes it has no `result` to attach (the engine doesn't
              // emit per-node values yet). Pushing those into the Result
              // tab printed six rows of literal "undefined" — useless.
              // Skip them and let the synthetic "script" step below carry
              // the real response.
              const evResult = (event as any).result;
              const evVars = (event as any).variables;
              const hasData = evResult !== undefined || (evVars && Object.keys(evVars).length > 0);
              if (event.status === 'complete' && event.nodeKey && hasData) {
                steps.push({
                  nodeKey: event.nodeKey,
                  variables: evVars ?? {},
                  result: evResult,
                  timestamp: (event as any).timestamp ?? Date.now(),
                });
              }
            }
          }

          // Always emit at least one synthetic "script" step on success,
          // even when output/logs/variables are all empty. This is the
          // event-only case (the entire script is wrapped in `on/endon`,
          // so there's literally nothing to report) — but the user still
          // needs to see "ran successfully, returned nothing" instead of
          // the misleading "No execution results yet" empty state, which
          // reads like the run never happened. The empty-state copy in
          // DevToolPanel only fires when executionSteps is truly empty
          // (= the run hasn't started), so this synthesis flips the
          // panel into "ran, no output" the moment Run completes.
          if (steps.length === 0) {
            steps.push({
              nodeKey: 'script',
              variables: remoteVars ?? {},
              result: remoteResult.output ?? null,
              timestamp: Date.now(),
            });
          }
          setExecutionSteps(steps);
        } else if (runErrored && runErrorMsg) {
          // Failure path — the promise handler has already set the
          // flags; mirror the message into runError so the toast and
          // Errors tab pick it up.
          setRunError(runErrorMsg);
          setRunResult(null);
        }
      } catch (err) {
        // Defensive — `remotePromise` swallows its own rejection into
        // `runErrored` flags, so this block only fires for unexpected
        // throws inside the decoration walk itself.
        runErrored = true;
        runErrorMsg = err instanceof Error ? err.message : String(err);
        setRunError(runErrorMsg);
        setRunResult(null);
      } finally {
        setIsRunning(false);
      }
      return;
    }

    console.error('[useRobinPathRun] no onRemoteExecution backend configured');
    setRunError('No execution backend configured. Provide onRemoteExecution prop.');
    setIsRunning(false);
  }, [script, setRunResult, setRunError, setRunLogs, setExecutionSteps, setVariables, setIsRunning, setHasRunOnce, setStopRun, setNodeFlowState, processBlockEvent]);

  const onStopExecutionRef = useRef(options?.onStopExecution);
  useEffect(() => { onStopExecutionRef.current = options?.onStopExecution; }, [options?.onStopExecution]);

  const handleStop = useCallback(() => {
    setStopRun(true);
    setIsRunning(false);
    // Delegate cancellation to the host app
    onStopExecutionRef.current?.();
  }, [setStopRun, setIsRunning]);

  /** Reset flow visualization (call before starting a new run from outside) */
  const resetFlow = useCallback(() => {
    setNodeFlowState(new Map());
  }, [setNodeFlowState]);

  // Listen for real-time block events from the host backend
  const onSubscribeRef = useRef(options?.onSubscribeBlockEvents);
  useEffect(() => { onSubscribeRef.current = options?.onSubscribeBlockEvents; }, [options?.onSubscribeBlockEvents]);

  useEffect(() => {
    if (!onSubscribeRef.current) return;
    const unsubscribe = onSubscribeRef.current(processBlockEvent);
    return () => { unsubscribe?.(); };
  }, [processBlockEvent]);

  return {
    handleRun,
    handleStop,
    isRunning,
    hasRunOnce,
    runResult,
    runError,
    runLogs,
    /** Process a single block event (for SSE/WebSocket/Tauri event listeners) */
    processBlockEvent,
    /** Reset all node flow states */
    resetFlow,
  };
}
