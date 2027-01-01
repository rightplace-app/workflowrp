// What a step of a tool needs from the page: the Resources to choose from, and the kinds there are.
import { useCallback, useMemo, type ReactNode } from "react";
import { ResourceChoiceContext, ResourceKindsContext, type ResourceChoice } from "../canvas/view/values/ToolFields.tsx";
import type { Tools } from "../lib/use-tools.js";
import type { Resources } from "./runs/use-resources.js";
import { ResourcePicker } from "./runs/ValueFields.js";

export function ToolPlaces({ tools, resources, children }: { tools: Tools; resources: Resources; children: ReactNode }) {
  const choose = useCallback(({ value, types, label, onValue }: ResourceChoice) => (
    <ResourcePicker resources={types.length === 0 ? resources : { ...resources, all: resources.all?.filter((one) => types.includes(one.type)) ?? null }} value={value} label={label} onValue={onValue} />
  ), [resources]);
  const kinds = useMemo(() => tools.applets.flatMap(({ name, resourceTypes }) => resourceTypes.map((type) => ({ type, name: resourceTypes.length > 1 ? `${name}: ${type}` : name })))
    .filter((one, index, all) => all.findIndex((other) => other.type === one.type) === index).sort((a, b) => a.name.localeCompare(b.name)), [tools.applets]);
  return <ResourceChoiceContext.Provider value={choose}><ResourceKindsContext.Provider value={kinds}>{children}</ResourceKindsContext.Provider></ResourceChoiceContext.Provider>;
}
