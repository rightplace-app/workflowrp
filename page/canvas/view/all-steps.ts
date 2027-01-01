/** What "All steps" shows: every step there is, in groups, and the larger groups under headings. */
import type { Catalog, CatalogStep, CatalogValue } from "../model/catalog.ts";
import { atomKey, draftSentence } from "../model/sentence.ts";

export interface StepGroup {
  name: string;
  icon: string;
  /** Whose steps they are: of the language itself, of its modules, or of an installed Applet. */
  section: "basic" | "modules" | "applets";
  count: number;
  /** `name` is empty where a group needs no headings. */
  heads: { name: string; steps: CatalogStep[] }[];
}

/** The order of the groups, and the picture of those whose first step has another one. */
const OWN = "Your functions";
const PICTURES: Record<string, string> = { Together: "Layers", Notes: "StickyNote", [OWN]: "Workflow" };

/** The names of the steps in the order in which they stand. A step that is missing here comes under "More". */
const HEADS: Record<string, [string, string][]> = {
  Math: [
    ["Calculating", "math.add math.subtract math.multiply math.divide math.mod math.pow math.sqrt"],
    ["Rounding", "math.round math.floor math.ceil math.abs"],
    ["Smallest and largest", "math.min math.max"],
    ["By chance", "math.random"],
    ["Angles and fixed numbers", "math.sin math.cos math.tan math.pi math.e"],
  ],
  Text: [
    ["Joining and splitting", "string.concat string.join string.split string.repeat"],
    ["Changing", "string.replace string.trim string.upper string.lower string.padLeft string.padRight string.reverse"],
    ["Parts of a text", "string.substring string.slice string.charAt"],
    ["Looking into a text", "string.contains string.startsWith string.endsWith string.length string.indexOf string.lastIndexOf string.charCodeAt"],
  ],
  Lists: [
    ["New lists", "array.create array.range array.concat"],
    ["Adding and changing", "array.push array.unshift array.set"],
    ["Taking out", "array.get array.first array.last array.slice"],
    ["The whole list", "array.sort array.reverse array.unique array.flatten array.join array.keys array.values"],
    ["Looking into a list", "array.length array.contains array.indexOf"],
  ],
  "JSON and objects": [
    ["Objects", "object.keys object.values object.entries object.keyLength object.merge object.clone"],
    ["JSON", "json.parse json.stringify json.isValid"],
  ],
  Time: [
    ["Now", "time.now time.timestamp"],
    ["Counting days", "time.addDays time.diffDays"],
    ["Text and dates", "time.format"],
    ["Waiting", "time.sleep"],
  ],
};

function headsOf(group: string, steps: CatalogStep[]): StepGroup["heads"] {
  if (steps[0]?.tool) {
    const names = [...new Set(steps.map((step) => step.tool!.heading))];
    return names.map((name) => ({ name: names.length > 1 ? name : "", steps: steps.filter((step) => step.tool!.heading === name) }));
  }
  if (!HEADS[group]) return [{ name: "", steps }];
  const left = new Map(steps.map((step) => [step.id, step]));
  const heads = HEADS[group].map(([name, ids]) => ({ name, steps: ids.split(" ").flatMap((id) => {
    const step = left.get(id);
    left.delete(id);
    return step ?? [];
  }) }));
  return [...heads, { name: "More", steps: [...left.values()] }].filter((head) => head.steps.length > 0);
}

/** The steps of the language, then your own functions, then the modules, then the tools of the Applets. A second name for a step is found by typing it, and is not listed. */
export function stepGroups({ steps }: Catalog): StepGroup[] {
  const groups = new Map<string, CatalogStep[]>();
  for (const step of steps) if (!step.sameAs && !step.isOld) groups.set(step.group, [...(groups.get(step.group) ?? []), step]);
  const rank = ({ module }: CatalogStep): number => (module === "core" ? 0 : module === "own" ? 1 : module === "applet" ? 3 : 2);
  return [...groups].sort(([, a], [, b]) => rank(a[0]) - rank(b[0])).map(([name, some]) => ({
    name, icon: PICTURES[name] ?? some[0].icon, section: (["basic", "basic", "modules", "applets"] as const)[rank(some[0])], count: some.length, heads: headsOf(name, some),
  }));
}

/** The headings on the left, which fold with the groups below them. */
export const SECTIONS: readonly { id: string; name: string; has(group: StepGroup): boolean }[] = [
  { id: "basic", name: "Basic steps", has: (group) => group.section === "basic" },
  { id: "modules", name: "Modules", has: (group) => group.section === "modules" },
  { id: "applets", name: "Applets", has: (group) => group.section === "applets" },
];
/** How a heading among the steps of a group is kept when it is folded. */
export const headId = (group: string, head: string): string => `${group}/${head}`;

/** The steps of a group, without those below a folded heading. */
export const stepsIn = (group: StepGroup, folded: ReadonlySet<string> = new Set()): CatalogStep[] => group.heads.flatMap((head) => (folded.has(headId(group.name, head.name)) ? [] : head.steps));

/** Where the arrows come from one group to another: folded ones are passed over. `null`: there is none that way. */
export function groupAfter(groups: readonly StepGroup[], folded: ReadonlySet<string>, from: number, by: number): number | null {
  const open = groups.flatMap((group, index) => (SECTIONS.some(({ id, has }) => has(group) && folded.has(id)) ? [] : [index]));
  if (open.length === 0) return null;
  const at = open.indexOf(from);
  // From one that is folded away the nearest in that direction comes next.
  if (at < 0) return (by > 0 ? open.find((index) => index > from) : open.findLast((index) => index < from)) ?? null;
  return open[Math.max(0, Math.min(open.length - 1, at + by))];
}

/** The values of the example of a step, by their keys; `null` when it has none. */
export function exampleOf(step: CatalogStep): Record<string, string> | null {
  const values = step.values.filter((value) => value.example !== undefined && (value.required || value.offered));
  return values.length > 0 ? Object.fromEntries(values.map((value) => [value.key, value.example!])) : null;
}

/** The values of a step as its sentence names them and in the order of the sentence, then those it does not show. */
export function valuesOf(step: CatalogStep): (Pick<CatalogValue, "key" | "help" | "required"> & { name: string })[] {
  const gaps = draftSentence(step, {}).atoms.filter((atom) => atom.t === "g");
  const at = ({ key }: CatalogValue): number => gaps.findIndex((gap) => gap.key === key || gap.key === atomKey(step, key));
  const small = (label: string): string => (/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);
  // The fields of a tool are told one by one, and not as the one object that they are.
  const own = (step.tool?.fields ?? []).map(({ name, label, help, required }) => ({ key: `field:${name}`, name: small(label), help, required }));
  return [...step.values.filter((value) => value.key !== step.tool?.fieldsKey).map((value) => ({ value, at: at(value) })).sort((a, b) => (a.at < 0 ? Infinity : a.at) - (b.at < 0 ? Infinity : b.at) || 0)
    .map(({ value: { key, label, help, required }, at: index }) => ({ key, help, required, name: gaps[index]?.s ?? small(label) })), ...own];
}
