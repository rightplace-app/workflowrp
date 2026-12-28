/**
 * Public surface for the form-builder.
 *
 * Hosts can either embed `<FormBuilder>` directly (rare — most should
 * use the `formBuilder` prop on `<RobinPathNodes>` and let the library
 * mount it inside the Configure tab) or import the lower-level
 * helpers (`serializeConfigBlock`, `parseConfigBlock`, …) to drive
 * config-block I/O outside the editor (CLI tools, batch migrations).
 */

export { FormBuilder } from "./FormBuilder";

export {
  parseConfigBlock,
  serializeConfigBlock,
  replaceConfigBlock,
  regenerateDecoratorsAndSetters,
  computeFieldsHash,
} from "./lib/configBlock";

export type {
  FormConfig,
  FormField,
  FormFieldKind,
  FormMeta,
  ParseResult,
} from "./lib/formConfig.types";

export {
  parseInputsFromSource,
  buildManifestFromSource,
  readCurrentValue,
  rewriteSetters,
  formatLiteral,
} from "./lib/sourceRewrite";
