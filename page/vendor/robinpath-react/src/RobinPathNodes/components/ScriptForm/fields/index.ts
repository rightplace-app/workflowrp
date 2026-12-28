/**
 * Default registry of field renderers shipped with `<ScriptForm>`.
 *
 * Hosts can spread this object and override any kind:
 *
 *   const renderers = { ...DEFAULT_FIELD_RENDERERS, resource: MyCustomResource };
 *
 * The `resource` and `array` renderers in particular are common
 * override targets — see their per-file headers for guidance.
 */

import type { FieldRendererRegistry } from "../registry";

import MultilineField from "./MultilineField";
import JsonField from "./JsonField";
import MultiSelectField from "./MultiSelectField";
import ArrayField from "./ArrayField";
import DateField from "./DateField";
import DateTimeField from "./DateTimeField";
import ResourceField from "./ResourceField";
import ExpressionField from "./ExpressionField";

export const DEFAULT_FIELD_RENDERERS: FieldRendererRegistry = {
  multiline: MultilineField,
  json: JsonField,
  multiselect: MultiSelectField,
  array: ArrayField,
  date: DateField,
  datetime: DateTimeField,
  resource: ResourceField,
  expression: ExpressionField,
};

export {
  MultilineField,
  JsonField,
  MultiSelectField,
  ArrayField,
  DateField,
  DateTimeField,
  ResourceField,
  ExpressionField,
};
