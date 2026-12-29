/** What the panel is about, and what its head says. */
import type { CatalogStep } from "../../model/catalog.ts";
import { draftFields } from "../../model/fields.ts";
import { itemOf } from "../../model/identity.ts";
import { numbersOf } from "../../model/names.ts";
import { findStep } from "../../model/read.ts";
import { atomKey, draftSentence, partSentence, say, sentence, verbOf } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part, Section, Step } from "../../model/types.ts";
import { missingIn } from "../../state/statement.ts";
import type { EditorState, Unfinished } from "../../state/types.ts";

export type Shown =
  | { is: "step"; id: string; step: Step }
  | { is: "draft"; id: string; draft: Unfinished; entry: CatalogStep }
  | { is: "part"; id: string; part: Part }
  | { is: "section"; id: string; section: Section }
  | { is: "several"; id: string; ids: string[] };

/** `null` when nothing is chosen, or when it is gone. */
export function shownOf(ctx: Ctx, { chosen, unfinished }: Pick<EditorState, "chosen" | "unfinished">): Shown | null {
  const [id] = chosen;
  if (id === undefined) return null;
  if (chosen.length > 1) return { is: "several", id: "several", ids: chosen };
  const step = findStep(ctx.script, id);
  if (step) return { is: "step", id, step };
  const draft = unfinished.find((one) => one.id === id);
  const entry = draft && ctx.catalog.byId.get(draft.entry);
  if (draft && entry) return { is: "draft", id, draft, entry };
  const part = ctx.script.parts.find((one) => one.id === id);
  if (part) return { is: "part", id, part };
  const item = itemOf(ctx.script, id)?.item;
  return item?.type === "section" ? { is: "section", id, section: item } : null;
}

/** What a step is called at the top: the title a person gave it, else its verb. "Set" alone would say too little. */
export function titleOf(step: Step, ctx: Ctx): string {
  const own = step.marks.find((mark) => mark.name === "title")?.text;
  if (own) return own;
  if (step.kind === "set" && step.result) return `Set ${step.result.name}${step.result.path}`;
  if (step.kind === "code") return "A piece of script";
  return verbOf(step, ctx) || say(sentence(step, ctx).atoms);
}

export interface Head { icon: string; title: string; sub: string }

const SUBS = { main: "workflow", def: "function", on: "event" } as const;

export function headOf(shown: Shown, ctx: Ctx): Head {
  switch (shown.is) {
    case "step": return { icon: sentence(shown.step, ctx).icon, title: titleOf(shown.step, ctx), sub: `step ${numbersOf(ctx.script).get(shown.id) ?? ""}`.trim() };
    case "draft": {
      const { atoms, icon } = draftSentence(shown.entry, shown.draft.values);
      return { icon, title: atoms.filter((atom) => atom.t === "b").map((atom) => atom.s).join(" ") || shown.entry.name, sub: "new step" };
    }
    case "part": {
      const { kind, name } = shown.part;
      return { icon: partSentence(shown.part, ctx).icon, title: kind === "main" ? ctx.title || "Start" : name, sub: SUBS[kind] };
    }
    case "section": return { icon: "Heading", title: shown.section.text.split("\n")[0], sub: "heading" };
    case "several": return { icon: "Layers", title: `${shown.ids.length} steps chosen`, sub: "" };
  }
}

export const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);

const listed = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** "Still needed: Text and List." */
export function neededWords(entry: CatalogStep, values: Readonly<Record<string, string>>): string {
  const fields = draftFields(entry, values);
  const labels = missingIn(entry, values).map((key) => fields.find((field) => field.key === atomKey(entry, key))?.label ?? key);
  return labels.length === 0 ? "" : `Still needed: ${listed([...new Set(labels)])}.`;
}
