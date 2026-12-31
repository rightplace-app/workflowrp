// All Resources of the person, with their projects: to choose one as a value, and to say which one a value names.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

export interface ResourceRow { id: string; name: string; type: string; projectId: string; projectName: string | null }
export interface Resources {
  /** `null` until they are read. */
  all: readonly ResourceRow[] | null;
  nameOf(id: string): string | null;
  again(): void;
}

/** `type`: only those of one type. */
export async function readResources({ sdk }: AppletCtx, type?: string): Promise<ResourceRow[]> {
  const [found, projects] = await Promise.all([type ? sdk.resources!.listByType(type) : sdk.resources!.list(), sdk.projects?.list().catch(() => []) ?? []]);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  return found.map(({ id, name, type: is, projectId }) => ({ id, name, type: is, projectId, projectName: names.get(projectId) ?? null }));
}

export function useResources(ctx: AppletCtx): Resources {
  const [all, setAll] = useState<readonly ResourceRow[] | null>(null);
  const again = useCallback(() => void readResources(ctx).then(setAll, (error: unknown) => console.warn("[workflow] the Resources could not be read:", error)), [ctx]);
  useEffect(again, [again]);
  return useMemo(() => {
    const names = new Map(all?.map((one) => [one.id, one.name]));
    // Until they are read nobody can say that one is gone.
    return { all, again, nameOf: (id) => names.get(id) ?? (all ? null : "…") };
  }, [all, again]);
}
