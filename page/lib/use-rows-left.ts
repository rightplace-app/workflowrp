// How the sidebar was left: which workflows show their parts, and whether the approvals or the agents stood in
// the place of a workflow. Kept in Applet State, for this Resource.
import { useCallback, useEffect, useRef, useState } from "react";
import { getAppletUiState, setAppletUiState, type AppletCtx } from "@rightplace/applet-sdk/v2";
import { readRowsLeft, type RowsLeft } from "./rows-left.js";

const SAVE_AFTER_MS = 500;

/** `undefined` until it is read. A change does not render: the page holds its own state from then on. */
export function useRowsLeft(ctx: AppletCtx): [RowsLeft | undefined, (now: Omit<RowsLeft, "isKept">) => void] {
  const key = `workflow:${ctx.resourceId}:rows`;
  const [left, setLeft] = useState<RowsLeft | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const found = (kept: unknown) => live && setLeft(readRowsLeft(kept));
    getAppletUiState<unknown>(ctx, key, null).then(found, () => found(null));
    return () => {
      live = false;
    };
  }, [ctx, key]);
  const keep = useCallback((now: Omit<RowsLeft, "isKept">) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setAppletUiState(ctx, key, now).catch((error) => console.warn("[workflow] the open rows were not kept:", error));
    }, SAVE_AFTER_MS);
  }, [ctx, key]);
  return [left, keep];
}
