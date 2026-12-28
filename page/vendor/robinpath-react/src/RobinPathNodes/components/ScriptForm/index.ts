/**
 * Public surface of the manifest-driven form package.
 *
 * Hosts import from this barrel — never from individual files — so the
 * registry / hook / component can move around freely as the package grows
 * (resource pickers, visibility evaluators, etc.).
 */

export { ScriptForm, BUILT_IN_FIELD_RENDERERS } from "./ScriptForm";
export { default } from "./ScriptForm";
export type { ScriptFormProps } from "./ScriptForm";

export { useFilteredManifest } from "./useFilteredManifest";

export {
  evaluateExpression,
  evaluateDisplayOptions,
  useDependencyResolver,
} from "./conditions";
export type {
  ResourceDeps,
  ScriptInputWithConditions,
} from "./conditions";

export type {
  FieldRenderer,
  FieldRendererProps,
  FieldRendererRegistry,
  CredentialOption,
  ResourceOption,
  ValidationError,
  FieldError,
} from "./registry";
