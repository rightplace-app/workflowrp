import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { Api } from "../api.js";
import { createDraft, type Draft, type DraftState } from "./draft.ts";
import { listenToWindows } from "./saved-here.ts";

export type WorkflowDraft = DraftState & Pick<Draft, "edit" | "flush" | "isSaved" | "again" | "keepMine" | "useTheirs">;

/** The name of a workflow among all that this window has open. */
export const draftKey = (ctx: AppletCtx, id: string): string => `${ctx.resourceId ?? ""}/${id}`;

/** One open workflow, tied to the page: `draft.ts` has the rules by which it is saved and read. */
export function useWorkflowDraft(ctx: AppletCtx, methods: Api, id: string): WorkflowDraft {
  const now = useRef(methods);
  now.current = methods;
  const [draft] = useState(() => createDraft({ key: draftKey(ctx, id), read: () => now.current.get(id), write: (edit, ifUpdatedAt) => now.current.update(id, edit, ifUpdatedAt) }));
  const state = useSyncExternalStore(draft.subscribe, draft.get);

  useEffect(() => {
    let live = true;
    listenToWindows();
    draft.open();
    let stop: (() => void) | undefined;
    void Promise.resolve(ctx.sdk.dataChanges?.subscribe(draft.heard)).then(
      (off) => {
        if (live) stop = off;
        else off?.();
      },
      (failed) => console.warn("[workflow] changes made elsewhere are not followed:", failed),
    );
    const onHide = () => {
      if (document.visibilityState === "hidden") void draft.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      live = false;
      stop?.();
      document.removeEventListener("visibilitychange", onHide);
      draft.close();
    };
  }, [ctx, draft]);

  return { ...state, edit: draft.edit, flush: draft.flush, isSaved: draft.isSaved, again: draft.again, keepMine: draft.keepMine, useTheirs: draft.useTheirs };
}
