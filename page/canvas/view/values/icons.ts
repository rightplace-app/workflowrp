import type { ValueKind } from "../../model/edit.ts";
import type { ValueRow } from "../../state/editor.ts";

/** The picture of each kind of value, by its name in `view/Icon.tsx`. */
export const KIND_ICONS: Record<ValueKind, string> = { text: "Type", number: "Hash", flag: "Check", name: "Variable", list: "List", object: "Braces", formula: "Sigma", empty: "Minus" };

/** The same for a row of the list. A name that is given has a pencil when it changes one that is there. */
export const rowIcon = (kind: ValueRow["kind"]): string => (kind === "rename" ? "Pencil" : kind === "here" || kind === "keep" ? "Variable" : KIND_ICONS[kind]);
