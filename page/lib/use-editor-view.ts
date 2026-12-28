import { useCallback, useEffect, useRef, useState } from "react";
import { getAppletUiState, setAppletUiState, type AppletCtx } from "@rightplace/applet-sdk/v2";
import type { EditMode, EditorSettings } from "../vendor/robinpath-react/entry.js";

const KEY = "workflow:editor-view";
const SAVE_AFTER_MS = 500;
const KEPT = ["nodeViewStyle", "navigatorMode", "navigatorWidth", "nodeEditorWidth", "sideCodePanelWidth", "codeLayoutPreference", "showMiniMap"] as const;

/** How the person likes the editor: nodes or code, and the sizes of its panels. The same for every workflow. */
export interface EditorView {
  mode?: EditMode;
  settings?: Partial<EditorSettings>;
}

/**
 * `undefined` until the kept view is read. A change does not render: the editor
 * holds its own view once it is shown, and the next one begins with the last.
 */
export function useEditorView(ctx: AppletCtx): [EditorView | undefined, (change: EditorView) => void] {
  const [read, setRead] = useState(false);
  const now = useRef<EditorView>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let live = true;
    const found = (kept: EditorView) => {
      if (!live) return;
      now.current = kept;
      setRead(true);
    };
    getAppletUiState<EditorView>(ctx, KEY, {}).then((kept) => found(kept ?? {}), () => found({}));
    return () => {
      live = false;
    };
  }, [ctx]);

  const keep = useCallback((change: EditorView) => {
    const settings = change.settings && (Object.fromEntries(KEPT.map((name) => [name, change.settings?.[name]])) as Partial<EditorSettings>);
    now.current = { ...now.current, ...(change.mode && { mode: change.mode }), ...(settings && { settings }) };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setAppletUiState(ctx, KEY, now.current).catch((error) => console.warn("[workflow] the editor's view was not kept:", error));
    }, SAVE_AFTER_MS);
  }, [ctx]);

  return [read ? now.current : undefined, keep];
}
