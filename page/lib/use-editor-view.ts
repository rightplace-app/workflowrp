import { useCallback, useEffect, useRef, useState } from "react";
import { getAppletUiState, setAppletUiState, type AppletCtx } from "@rightplace/applet-sdk/v2";
import { readView, type EditorView } from "./editor-view.js";

const KEY = "workflow:editor-view";
const SAVE_AFTER_MS = 500;

/**
 * How the person likes the editor, the same for every workflow. `undefined`
 * until the kept view is read. A change does not render: the editor holds its
 * own view once it is shown, and the next one begins with the last.
 */
export function useEditorView(ctx: AppletCtx): [EditorView | undefined, (change: EditorView) => void] {
  const [read, setRead] = useState(false);
  const now = useRef<EditorView>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let live = true;
    const found = (kept: unknown) => {
      if (!live) return;
      now.current = readView(kept);
      setRead(true);
    };
    getAppletUiState<unknown>(ctx, KEY, {}).then(found, () => found({}));
    return () => {
      live = false;
    };
  }, [ctx]);

  const keep = useCallback((change: EditorView) => {
    now.current = { ...now.current, ...change };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setAppletUiState(ctx, KEY, now.current).catch((error) => console.warn("[workflow] the editor's view was not kept:", error));
    }, SAVE_AFTER_MS);
  }, [ctx]);

  return [read ? now.current : undefined, keep];
}
