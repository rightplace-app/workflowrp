import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, useConfirm, useToast } from "@rightplace/ui";
import {
  getAppletUiState, setAppletUiState, useAppletQuery, useSidebarHost, type AppletCtx, type SidebarAction, type SidebarHostMenuItem,
} from "@rightplace/applet-sdk/v2";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { api, messageOf, type WorkflowRow } from "./api.js";
import { NameModal } from "./components/NameModal.js";
import { WorkflowMenu } from "./components/WorkflowMenu.js";
import { WorkflowSkeleton, WorkflowView } from "./components/WorkflowView.js";
import { copyWorkflowContext, placeOf } from "./lib/copy-context.js";
import { CopyContextIcon } from "./lib/CopyContextIcon.js";
import { useEditorView } from "./lib/use-editor-view.js";
import { buildWorkflowSidebarModel, LIST_BLOCK, NEW_WORKFLOW } from "./lib/workflow-host-sidebar.js";

/** How long RightPlace may take to show the menu before the page draws its own. */
const HOST_SIDEBAR_WAIT_MS = 1_000;
const NO_FEATURES: readonly string[] = [];

export default function App({ ctx }: { ctx: AppletCtx }) {
  const methods = useMemo(() => api(ctx), [ctx]);
  const place = useMemo(() => placeOf(ctx), [ctx]);
  const toast = useToast();
  const confirm = useConfirm();
  const { data: rows, error } = useAppletQuery(ctx, useCallback(() => methods.list(), [methods]));
  const [openId, setOpenId] = useOpenWorkflow(ctx);
  const [view, keepView] = useEditorView(ctx);
  const [naming, setNaming] = useState<"new" | WorkflowRow | null>(null);
  const flushOpen = useRef<(() => Promise<void>) | null>(null);
  /** Made here and not in the list yet. */
  const justMade = useRef<string | null>(null);

  // Keep something open: the kept workflow, else the newest one.
  useEffect(() => {
    if (openId === undefined || !rows) return;
    const listed = rows.some((row) => row.id === openId);
    if (listed && justMade.current === openId) justMade.current = null;
    if (listed || (openId !== null && openId === justMade.current)) return;
    const next = rows[0]?.id ?? null;
    if (next !== openId) setOpenId(next);
  }, [rows, openId, setOpenId]);

  const create = async (name: string) => {
    const made = await methods.create({ name });
    justMade.current = made.id;
    setOpenId(made.id);
    setNaming(null);
  };
  const rename = async (row: WorkflowRow, name: string) => {
    if (row.id === openId) await flushOpen.current?.();
    if (name !== row.name) await methods.update(row.id, { name });
    setNaming(null);
  };
  const remove = async (row: WorkflowRow) => {
    const yes = await confirm({
      title: `Delete “${row.name}”?`,
      description: "The workflow and its script are deleted. This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
      kind: "workflow.delete",
    });
    if (!yes) return;
    try {
      // A save on its way must not write the folder again after it is gone.
      if (row.id === openId) await flushOpen.current?.();
      await methods.remove(row.id);
      if (row.id === openId) setOpenId(rows?.find((other) => other.id !== row.id)?.id ?? null);
    } catch (failed) {
      toast({ title: "Not deleted", message: messageOf(failed), severity: "error" });
    }
  };
  const copyContext = async (row: WorkflowRow) => {
    try {
      const why = await copyWorkflowContext(ctx, row);
      if (why === null) toast({ title: "Context copied", message: "Paste it into your agent's chat.", severity: "success" });
      else toast({ title: "Copied without an rpid", message: why, severity: "warning" });
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const menuOf = (row: WorkflowRow): SidebarHostMenuItem[] => [
    { label: "Copy context", icon: CopyContextIcon, onAction: () => void copyContext(row) },
    { separator: true },
    { label: "Rename", icon: Pencil, onAction: () => setNaming(row) },
    { label: "Delete", icon: Trash2, danger: true, onAction: () => void remove(row) },
  ];

  const features = ctx.sdk.workspaces?.capabilities?.sidebarFeatures ?? NO_FEATURES;
  const model = useMemo(
    () => buildWorkflowSidebarModel({ rows, failed: Boolean(error), openId: openId ?? null, place, features }),
    [rows, error, openId, place, features],
  );
  const { hostSidebar } = useSidebarHost({
    ctx,
    model,
    onAction: (action: SidebarAction, host) => {
      if ((action.type === "toolbar" || action.type === "emptyAction") && action.id === NEW_WORKFLOW) setNaming("new");
      else if (action.type === "select") setOpenId(action.id);
      else if (action.type === "contextMenu" && action.blockId === LIST_BLOCK) {
        const row = rows?.find((entry) => entry.id === action.id);
        host.presentMenu(action.token, row ? menuOf(row) : [{ label: "New workflow", icon: Plus, onAction: () => setNaming("new") }]);
      }
    },
  });
  const ownMenu = useOwnMenu(hostSidebar, typeof ctx.sdk.workspaces?.setSidebar === "function");

  return (
    <div className="page-workflow">
      {ownMenu && rows && rows.length > 0 && (
        <WorkflowMenu rows={rows} openId={openId ?? null} resourceId={ctx.resourceId} onOpen={setOpenId} onNew={() => setNaming("new")} onRename={setNaming} />
      )}
      <main className="page-workflow__main">
        {openId && rows && view ? (
          <WorkflowView key={openId} ctx={ctx} methods={methods} id={openId} view={view} onViewChange={keepView} flushRef={flushOpen} onCopyContext={(row) => void copyContext(row)} onDelete={(row) => void remove(row)} />
        ) : !rows && error ? (
          <p className="page-workflow__message" role="alert">The workflows could not be read: {messageOf(error)}</p>
        ) : !rows || !view || openId === undefined || rows.length > 0 ? (
          <WorkflowSkeleton />
        ) : (
          <div className="page-workflow__empty">
            <h2>No workflows yet</h2>
            <p>A workflow is a list of steps written in RobinPath.</p>
            <Button onClick={() => setNaming("new")}><Plus /> New workflow</Button>
          </div>
        )}
      </main>
      {naming === "new" && <NameModal title="New workflow" action="Create" onSubmit={create} onClose={() => setNaming(null)} />}
      {naming && naming !== "new" && <NameModal title="Rename workflow" action="Rename" initial={naming.name} onSubmit={(name) => rename(naming, name)} onClose={() => setNaming(null)} />}
    </div>
  );
}

/** The open workflow, kept in Applet State. `undefined` until the kept value is read. */
function useOpenWorkflow(ctx: AppletCtx): [string | null | undefined, (id: string | null) => void] {
  const key = `workflow:${ctx.resourceId}:open`;
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const found = (kept: string | null) => live && setId((now) => (now === undefined ? kept : now));
    getAppletUiState(ctx, key, "").then((kept) => found(kept || null), () => found(null));
    return () => {
      live = false;
    };
  }, [ctx, key]);
  const open = useCallback(
    (next: string | null) => {
      setId(next);
      setAppletUiState(ctx, key, next ?? "").catch((error) => console.warn("[workflow] the open workflow was not kept:", error));
    },
    [ctx, key],
  );
  return [id, open];
}

function useOwnMenu(hostSidebar: boolean, possible: boolean): boolean {
  const [waited, setWaited] = useState(!possible);
  useEffect(() => {
    if (waited) return;
    const timer = setTimeout(() => setWaited(true), HOST_SIDEBAR_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waited]);
  return waited && !hostSidebar;
}
