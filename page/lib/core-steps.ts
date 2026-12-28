// The steps of the language itself in Add Node. The editor's source describes
// only the modules; these have the same form, and `core` is the module name
// the editor writes without a prefix.
import type { InstalledModule } from "../vendor/robinpath-react/entry.js";

const steps = {
  log: {
    title: "Log",
    summary: "Write a message or a value.",
    parameters: [{ name: "message", title: "Message", dataType: "any", required: true, placeholder: "Text, a number or $variable" }],
  },
  set: {
    title: "Set a variable",
    summary: "Give a variable a value.",
    parameters: [
      { name: "variable", title: "Variable", dataType: "string", required: true, placeholder: "total" },
      { name: "value", title: "Value", dataType: "any", required: true, placeholder: "Text, a number or $variable" },
    ],
  },
  if: {
    title: "If",
    summary: "Go on only when something is true.",
    parameters: [{ name: "condition", title: "Condition", dataType: "boolean", required: true, formInputType: "expression" }],
  },
  for: {
    title: "For each",
    summary: "Do the same steps for each item of a list.",
    parameters: [
      { name: "variable", title: "Name for the item", dataType: "string", required: true, defaultValue: "item" },
      { name: "list", title: "List", dataType: "string", required: true, placeholder: "$orders or [1, 2, 3]" },
    ],
  },
};

export const CORE_STEPS: InstalledModule = {
  name: "core",
  shortName: "core",
  version: "",
  description: "The steps of the language itself.",
  category: "Basic steps",
  moduleMetadata: { title: "Basic steps", summary: "The steps of the language itself." },
  functions: Object.keys(steps),
  // Under its full name: the form of a `log` that is there already is not this one, it can take more than one value.
  functionMetadata: Object.fromEntries(Object.entries(steps).map(([name, step]) => [`core.${name}`, step])),
};
