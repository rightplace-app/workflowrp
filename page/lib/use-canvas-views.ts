import { useEffect, useMemo, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { CanvasViews, type StateRow } from "./canvas-views.js";

function stateRow(ctx: AppletCtx): StateRow {
  const scopeKey = `workflow:${ctx.resourceId}:canvas-views`;
  return {
    async read() {
      const state = ctx.sdk.appletState;
      if (!state) throw new Error("Applet State is not available");
      const { snapshot, compareAndSet } = state;
      if (snapshot && compareAndSet) {
        const { session, values } = await snapshot({ scopeKeys: [scopeKey] });
        const value = values[scopeKey] ?? null;
        return { value, replace: (valueJson) => compareAndSet({ session, changes: [{ scopeKey, expectedValueJson: value, valueJson }] }) };
      }
      return { value: await state.get({ scopeKey }), replace: async (valueJson) => (await state.set({ scopeKey, valueJson }), true) };
    },
  };
}

/** The views kept for this Resource; `undefined` until they are read. */
export function useCanvasViews(ctx: AppletCtx): CanvasViews | undefined {
  const views = useMemo(() => new CanvasViews(stateRow(ctx)), [ctx]);
  const [read, setRead] = useState<CanvasViews | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const ready = () => live && setRead(views);
    views.load().then(ready, (error) => {
      console.warn("[workflow] the kept views were not read:", error);
      ready();
    });
    const leave = () => {
      if (document.visibilityState === "hidden") void views.flush();
    };
    document.addEventListener("visibilitychange", leave);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", leave);
      void views.flush();
    };
  }, [views]);
  return read === views ? read : undefined;
}
