// The tools of the installed Applets, as steps of a workflow.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf, type Api } from "../api.js";
import { withResources, withTools, type Catalog } from "../canvas/model/catalog.ts";
import { toolSteps, type AppletTools } from "../canvas/model/tool-steps.ts";
import type { Resources } from "../components/runs/use-resources.js";
import { stepCatalog } from "./step-catalog.js";

export interface Tools {
  /** All steps there are. The same object while nothing changed. */
  catalog: Catalog;
  applets: readonly AppletTools[];
  /** What is said while there are none. */
  none: string;
  again(): void;
}

const READING = "They are being read …";
const OLDER = "Update RightPlace to use the tools of your Applets here.";

export function useTools(methods: Api, resources: Resources): Tools {
  const [applets, setApplets] = useState<readonly AppletTools[]>([]);
  const [none, setNone] = useState(READING);
  const last = useRef("");
  const again = useCallback(() => void methods.tools().then((found) => {
    const text = JSON.stringify(found);
    setNone("No installed Applet has tools.");
    if (text === last.current) return;
    last.current = text;
    setApplets(found);
  }, (failed: unknown) => {
    console.warn("[workflow] the tools of the Applets could not be read:", failed);
    // A RightPlace from before this has no such operation, and one in which it was not allowed says so itself.
    setNone(/TOOLS_NOT_ALLOWED|permission/i.test(`${(failed as { code?: unknown } | null)?.code ?? ""} ${messageOf(failed)}`) ? "Workflow needs a permission for this. Choose Review above the page." : OLDER);
  }), [methods]);
  useEffect(again, [again]);
  const catalog = useMemo(() => {
    const base = stepCatalog();
    return applets.length === 0 ? base : withTools(base, toolSteps(applets, [...new Set(base.steps.map((step) => step.group))]));
  }, [applets]);
  const { nameOf, all } = resources;
  return useMemo(() => ({ catalog: withResources(catalog, { nameOf, all: all ?? [] }), applets, none, again }), [catalog, nameOf, all, applets, none, again]);
}
