import React, { useEffect, useMemo, useCallback, useRef, useState } from "react";
import { useForm, useFieldArray, Controller } from "react-hook-form";
import type { NodeMetadata } from "../utils/metadataUtils";
import type { ASTNode } from "../types";
import "./NodeForm.css";
import { AutoSizeTextarea } from "./ui/AutoSizeTextarea";
import { Input } from "./ui/Input";
import { Select } from "./ui/Select";
import { cleanTemplateString } from "../utils/nodeUtils";
import { VariableSelectorInput } from "./assignmentNode/VariableSelectorInput";
import { TypeSelector, createTypeCategories } from "./ui/TypeSelector";
import { InfoAccordion } from "./NodeEditor/components/InfoAccordion";
import { INPUT_TYPES } from "../constants/ui";
import { ConditionEditor } from "./NodeEditor/ConditionEditor";
import { friendlyConditionText, synthesizeManifestFromSource } from "./NodeEditor/conditionAst";
import type { ScriptManifest } from "../utils/scriptManifest";
import { Field, DeleteButton } from "./NodeEditor/primitives";

const ALL_TYPES = INPUT_TYPES;

/**
 * Convert a camelCase / snake_case identifier into a Title Case label.
 * Acronyms up to 3 consecutive capitals are preserved (`postId` → `Post ID`,
 * `apiURL` → `Api URL`, `fieldName` → `Field Name`). Underscores split words.
 */
function humanizeIdentifier(id: string): string {
  if (!id) return '';
  const KNOWN_ACRONYMS = new Set(['id', 'url', 'api', 'css', 'html', 'json', 'xml', 'wp', 'acf', 'seo', 'sql', 'ui', 'ux', 'http', 'https', 'rest']);
  return id
    .replace(/_+/g, ' ')                // snake_case → snake case
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2') // camelCase → camel Case
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2') // ABCdef → AB Cdef
    .trim()
    .split(/\s+/)
    .map((w) => {
      const lower = w.toLowerCase();
      if (KNOWN_ACRONYMS.has(lower)) return lower.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

interface NodeFormProps {
  metadata: NodeMetadata;
  node?: ASTNode | null;
  nodeKey?: string | null;
  onChange?: (data: any) => void;
  ast?: ASTNode[];
  /** Raw script source. Forwarded to expression-typed fields so the
   *  structured ConditionEditor can synthesize a manifest from `@type`
   *  decorators and surface those variables in the picker. */
  script?: string;
}

interface FormData {
  [key: string]: any;
}

// Helper function to extract value from an Arg object for form display
const extractArgValue = (arg: any, formInputType: string): any => {
  if (!arg || typeof arg !== "object") {
    return { type: "literal", value: cleanTemplateString(arg) };
  }

  // If it's already a formatted value from the form, return it
  if (arg.type && arg.hasOwnProperty("value") && !arg.hasOwnProperty("code") && !arg.hasOwnProperty("name")) {
    // But we need to handle special types that have 'name' or 'code'
  }

  // Handle Arg types
  if (arg.type === "string" && arg.value !== undefined) {
    return { type: formInputType === "textarea" ? "textarea" : "string", value: cleanTemplateString(arg.value) };
  }
  if (arg.type === "number" && arg.value !== undefined) {
    return { type: "number", value: arg.value };
  }
  if (arg.type === "literal" && arg.value !== undefined) {
    // For JSON/code/textarea inputs, stringify objects/arrays
    if (
      formInputType === "json" ||
      formInputType === "code" ||
      formInputType === "textarea"
    ) {
      if (typeof arg.value === "object" && arg.value !== null) {
        // Recursively strip TEMPLATE prefix from object values before stringifying
        const cleanObj = JSON.parse(
          JSON.stringify(arg.value, (key, val) => {
            if (typeof val === "string") {
              return cleanTemplateString(val);
            }
            return val;
          })
        );
        return { type: formInputType === "textarea" ? "textarea" : "literal", value: JSON.stringify(cleanObj, null, 2) };
      }
    }
    return { type: formInputType === "textarea" ? "textarea" : "literal", value: cleanTemplateString(arg.value) };
  }
  if (arg.type === "var") {
    return { type: "var", value: arg.name };
  }
  if (arg.type === "lastValue") {
    return { type: "lastValue", value: "" };
  }
  if (arg.type === "subexpr") {
    return { type: "subexpr", value: arg.code };
  }
  if (arg.type === "object" && arg.code) {
    return { type: "object", value: arg.code };
  }
  if (arg.type === "array" && arg.code) {
    return { type: "array", value: arg.code };
  }

  // Fallback: try to get value property or stringify
  if (arg.value !== undefined) {
    return { type: arg.type || "literal", value: arg.value };
  }

  return { type: "literal", value: JSON.stringify(arg) };
};

export const NodeForm = React.memo(
  function NodeForm({ metadata, node, nodeKey, onChange, ast, script }: NodeFormProps) {
    const functionMetadata = metadata.functionMetadata;

    if (
      !functionMetadata ||
      !functionMetadata.parameters ||
      functionMetadata.parameters.length === 0
    ) {
      return (
        <div className="comp-rp-node-form">
          <div className="comp-rp-node-form__empty">
            No parameters available for this function
          </div>
        </div>
      );
    }

    const parameters = functionMetadata.parameters;

    // Serialize node.args to detect changes even if node object reference is the same
    const nodeArgsKey =
      node && (node.type === "command" || node.type === "commandCall") ? JSON.stringify(node.args) : "";

    const defaultValues: FormData = useMemo(() => {
      const values: FormData = {};

      // For command nodes, map args array to parameters
      let nodeArgs: any[] = [];
      let namedArgs: Record<string, any> = {};

      if (node && (node.type === "command" || node.type === "commandCall") && node.args) {
        // Check if args are named (using namedArgs type)
        const firstArg = node.args[0];
        if (firstArg && firstArg.type === "namedArgs" && firstArg.args) {
          namedArgs = firstArg.args;
        } else {
          // Positional arguments
          nodeArgs = node.args;
        }
      }

      // Track how many regular (non-variable) parameters we've processed
      let regularParamIndex = 0;

      parameters.forEach((param: any) => {
        const paramName = param.name;
        let nodeValue: any = undefined;

        if (param.children) {
          // Variable arguments
          if (namedArgs[paramName] !== undefined) {
            const namedValue = namedArgs[paramName];
            if (Array.isArray(namedValue)) {
              values[paramName] = namedValue.map((arg: any) =>
                extractArgValue(arg, param.children.formInputType)
              );
            } else {
              values[paramName] = [
                extractArgValue(namedValue, param.children.formInputType),
              ];
            }
          } else {
            const remainingArgs = nodeArgs.slice(regularParamIndex);
            if (remainingArgs.length > 0) {
              values[paramName] = remainingArgs.map((arg: any) =>
                extractArgValue(arg, param.children.formInputType)
              );
            } else if (param.defaultValue !== undefined && Array.isArray(param.defaultValue) && param.defaultValue.length > 0) {
              // Use defaultValue from parameter metadata to pre-populate fields
              const childFormInputType = param.children?.formInputType || "textarea";
              values[paramName] = param.defaultValue.map((defaultVal: any) => {
                // Convert primitive default values to the form field format
                if (typeof defaultVal === 'string') {
                  return { type: childFormInputType === "textarea" ? "textarea" : "string", value: defaultVal };
                } else if (typeof defaultVal === 'number') {
                  return { type: "number", value: defaultVal };
                } else if (typeof defaultVal === 'object' && defaultVal !== null) {
                  // If it's already in the expected format, use it
                  if (defaultVal.type && defaultVal.hasOwnProperty('value')) {
                    return defaultVal;
                  }
                  return { type: "literal", value: JSON.stringify(defaultVal, null, 2) };
                }
                return { type: "string", value: String(defaultVal) };
              });
            } else {
              values[paramName] = [];
            }
          }
        } else {
          // Regular parameter
          if (namedArgs[paramName] !== undefined) {
            nodeValue = namedArgs[paramName];
          } else if (nodeArgs.length > regularParamIndex) {
            nodeValue = nodeArgs[regularParamIndex];
            regularParamIndex++;
          } else if (node && node[paramName] !== undefined) {
            nodeValue = node[paramName];
          }

          if (nodeValue !== undefined) {
            const extracted = extractArgValue(
              nodeValue,
              param.formInputType
            );
            values[paramName] = extracted.value;
            values[`${paramName}_type`] = extracted.type;
          } else {
            values[`${paramName}_type`] = param.formInputType || "string";
            values[paramName] =
              param.defaultValue !== undefined
                ? param.defaultValue
                : param.formInputType === "checkbox"
                  ? false
                  : param.formInputType === "number"
                    ? 0
                    : "";
          }
        }
      });

      return values;
    }, [node, parameters, nodeArgsKey]);

    const {
      register,
      control,
      getValues,
      setValue,
      reset,
      clearErrors,
      watch,
      formState: { errors, touchedFields, isDirty },
    } = useForm<FormData>({
      defaultValues,
      mode: "onBlur",
      // Once a field has errored, re-run validation on every keystroke
      // so the error clears the moment the user types a valid value.
      // (Matches the Linear / Notion inline-validation UX — staying in
      // onBlur mode means the error sticks even after a correct value.)
      reValidateMode: "onChange",
    });

    // Track previous nodeKey to detect node switching
    const prevNodeKeyRef = useRef(nodeKey);

    // Ref for the form container to focus first input
    const formRef = useRef<HTMLDivElement>(null);

    // Reset form when node/defaults change
    useEffect(() => {
      const nodeKeyChanged = prevNodeKeyRef.current !== nodeKey;
      const currentValues = getValues();
      const valuesMatch = JSON.stringify(currentValues) === JSON.stringify(defaultValues);

      if (nodeKeyChanged) {
        // Hard reset when switching nodes
        reset(defaultValues);
        prevNodeKeyRef.current = nodeKey;
      } else if (!valuesMatch && !isDirty && !pendingSubmitRef.current) {
        // Only reset if values don't match AND form hasn't been touched by user
        // This prevents overwriting user's active typing while allowing external updates
        reset(defaultValues);
      }
    }, [defaultValues, reset, getValues, nodeKey, isDirty]);

    // Focus first value input only when adding a new node (node is null)
    // Excludes type selector dropdowns - we want to focus the actual value fields
    useEffect(() => {
      // Only auto-focus when in add mode (no existing node)
      if (formRef.current && !node) {
        // Small delay to ensure DOM is ready after reset
        const timeoutId = setTimeout(() => {
          const firstInput = formRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
            'input:not([type="checkbox"]):not(.comp-rp-command-args-form__type-select), textarea:not(.comp-rp-command-args-form__type-select)'
          );
          if (firstInput) {
            firstInput.focus();
          }
        }, 50);
        return () => clearTimeout(timeoutId);
      }
    }, [nodeKey, node]);

    // Debounced submit logic
    const pendingSubmitRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const triggerSubmit = useCallback(() => {
      if (!onChange) return;

      if (pendingSubmitRef.current) {
        clearTimeout(pendingSubmitRef.current);
      }

      // A step that is not in the script yet costs nothing to change, and
      // "Add Node" may be clicked at once: it must find what was typed.
      if (!node) {
        clearErrors();
        onChange(getValues());
        return;
      }

      // 150 ms is short enough that the canvas/code update lands
      // before the user looks elsewhere, but still coalesces fast
      // typing into a single AST mutation. The previous 500 ms made
      // every form edit feel laggy and was the main source of the
      // "it didn't update" perception.
      pendingSubmitRef.current = setTimeout(() => {
        const values = getValues();
        clearErrors();
        onChange(values);
        pendingSubmitRef.current = null;
      }, 150);
    }, [getValues, onChange, clearErrors, node]);

    // Cleanup timeout
    useEffect(() => {
      return () => {
        if (pendingSubmitRef.current) {
          clearTimeout(pendingSubmitRef.current);
        }
      };
    }, []);

    // Split parameters into required and optional groups (n8n pattern)
    const requiredParams = parameters.filter((p: any) => p.required !== false);
    const optionalParams = parameters.filter((p: any) => p.required === false);

    const renderParam = (param: any) => {
      const paramName = param.name;
      const hasChildren = !!param.children;

      if (hasChildren) {
        return (
          <VariableArgumentField
            key={paramName}
            param={param}
            control={control}
            register={register}
            errors={errors}
            touchedFields={touchedFields}
            triggerSubmit={triggerSubmit}
            getValues={getValues}
            setValue={setValue}
            watch={watch}
            ast={ast}
          />
        );
      } else {
        return (
          <RegularParameterField
            key={paramName}
            param={param}
            control={control}
            register={register}
            errors={errors}
            touchedFields={touchedFields}
            triggerSubmit={triggerSubmit}
            setValue={setValue}
            watch={watch}
            ast={ast}
            script={script}
          />
        );
      }
    };

    // Render layout:
    //  - Required + optional → required flat, optional in a collapsible
    //    "Optional Fields" accordion (matches the Info-tab pattern).
    //  - Only optional, nothing else → render flat without the accordion
    //    so the form doesn't open with everything hidden behind a chevron.
    const hasRequired = requiredParams.length > 0;
    const hasOptional = optionalParams.length > 0;

    return (
      <div className="comp-rp-node-form" ref={formRef}>
        {hasRequired && (
          <div className="comp-rp-node-form__form">
            {requiredParams.map(renderParam)}
          </div>
        )}

        {hasOptional && hasRequired && (
          <InfoAccordion
            id="optional-fields"
            label="Optional Fields"
            badge={optionalParams.length}
            defaultOpen={false}
          >
            <div className="comp-rp-node-form__form">
              {optionalParams.map(renderParam)}
            </div>
          </InfoAccordion>
        )}

        {hasOptional && !hasRequired && (
          <div className="comp-rp-node-form__form">
            {optionalParams.map(renderParam)}
          </div>
        )}
      </div>
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.node === nextProps.node &&
      prevProps.metadata === nextProps.metadata &&
      prevProps.onChange === nextProps.onChange
    );
  }
);


interface RegularParameterFieldProps {
  param: any;
  control: any;
  register: any;
  errors: any;
  touchedFields: any;
  triggerSubmit: () => void;
  setValue: any;
  watch: any;
  ast?: ASTNode[];
  script?: string;
}

function RegularParameterField({
  param,
  control,
  register,
  errors,
  touchedFields,
  triggerSubmit,
  setValue,
  watch,
  ast,
  script,
}: RegularParameterFieldProps) {
  const paramName = param.name;
  const isRequired = param.required !== false;
  const error = errors[paramName];
  const isTouched = touchedFields[paramName];
  const allowedTypes = param.allowedTypes || ALL_TYPES;
  const [isDragOver, setIsDragOver] = useState(false);

  // Watch the type value reactively so component re-renders when type changes
  const currentType = watch(`${paramName}_type`) || param.formInputType || "string";
  const formInputType = param.formInputType || "text";

  // Check if this input allows variables
  const allowsVariable = allowedTypes.includes('var');

  const handleDragOver = (e: React.DragEvent) => {
    if (!allowsVariable) return;
    if (e.dataTransfer.types.includes('application/robinpath-variable')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    if (!allowsVariable) return;
    if (e.dataTransfer.types.includes('application/robinpath-variable')) {
      e.preventDefault();
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    // Only set drag over to false if we're leaving the container
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!allowsVariable) return;
    e.preventDefault();
    setIsDragOver(false);

    const varName = e.dataTransfer.getData('application/robinpath-variable');
    if (!varName) return;

    // Snapshot the current value + type so we can interpolate instead
    // of replace when the user is dragging onto a non-empty string.
    //
    // Rules:
    //   1. Empty value / "var" type already → replace with $a (var).
    //   2. Existing string OR template value → wrap in a backtick
    //      template and append "$a" inline. `"hello"` + drop $a
    //      becomes `` `hello $a` `` so the runtime interpolates.
    //   3. Number / other non-string type → fall back to replace.
    //
    // The wrapped value uses literal backticks. On next save the
    // printer emits `…` (see phpAstPrinter.formatStringValue) and
    // the parser re-reads it with `isTemplate: true`. Round-trip
    // is byte-stable.
    const rawCurrent = watch(paramName);
    const currentStr = typeof rawCurrent === 'string' ? rawCurrent : String(rawCurrent ?? '');
    const currentFieldType = (watch(`${paramName}_type`) as string | undefined) || param.formInputType || 'string';
    const interpolatable = currentFieldType === 'string' || currentFieldType === 'var';

    if (interpolatable && currentStr.trim() !== '' && currentStr !== varName) {
      // Strip outer backticks if user is appending to an existing
      // template so we don't end up with nested backticks.
      const inner = /^`(.*)`$/s.exec(currentStr.trim());
      const base = inner ? inner[1] : currentStr;
      // If the field currently holds a bare variable reference
      // (type === 'var'), it'll be a value like `$existing`; weave
      // it into the template as text so both vars interpolate.
      const baseText = currentFieldType === 'var' && /^\$\w+$/.test(base.trim())
        ? base.trim()
        : base;
      const merged = `\`${baseText} ${varName}\``;
      setValue(`${paramName}_type`, 'string', { shouldDirty: true });
      setValue(paramName, merged, { shouldDirty: true });
      triggerSubmit();
      return;
    }

    // Default: replace with the variable token (existing behavior).
    setValue(`${paramName}_type`, 'var', { shouldDirty: true });
    setValue(paramName, varName, { shouldDirty: true });
    triggerSubmit();
  };

  const renderInput = () => {
    const showTypeSelector = !hideTypeSelector && allowedTypes.length > 1;
    // Type selector lives ABOVE the input row (and only for optional
    // params). Required params have a single fixed type per metadata, so
    // exposing the picker just clutters the form.
    const showTypeSelectorAbove = showTypeSelector && !isRequired;

    return (
      <>
        {showTypeSelectorAbove && (
          <div className="comp-rp-node-form__type-selector-row">
            <Controller
              name={`${paramName}_type`}
              control={control}
              render={({ field: typeField }) => (
                <TypeSelector
                  value={typeField.value}
                  onChange={(newType) => {
                    typeField.onChange(newType);
                  }}
                  categories={createTypeCategories(allowedTypes)}
                  className="comp-rp-command-args-form__type-select"
                />
              )}
            />
          </div>
        )}
      <div
        className={`comp-rp-node-form__variable-item-row ${isDragOver ? 'drag-over' : ''} ${allowsVariable ? 'allows-variable' : ''} no-type-selector`}
        onDragOver={handleDragOver}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <Controller
          key={`${paramName}-${currentType}`}
          name={paramName}
          control={control}
          rules={{
            required: isRequired,
          }}
          render={({ field }) => {
            // currentType is watched at component level, key forces re-mount on type change

            if (currentType === "lastValue") {
              return (
                <div className="comp-rp-node-form__variable-item-input-main">
                  <div className="comp-rp-node-form__last-value-placeholder">$</div>
                </div>
              );
            }

            if (currentType === "var") {
              return (
                <div className="comp-rp-node-form__variable-item-input-main">
                  <VariableSelectorInput
                    value={field.value}
                    onChange={(val) => {
                      field.onChange(val);
                      triggerSubmit();
                    }}
                    ast={ast}
                    placeholder="Select or enter variable name..."
                  />
                </div>
              );
            }

            if (currentType === "varname") {
              // Strip $ prefix if present for display
              const displayValue = (field.value || "").replace(/^\$/, "");
              return (
                <div className="comp-rp-node-form__variable-item-input-main">
                  <div className="comp-rp-varname__input-wrapper">
                    <span className="comp-rp-varname__prefix">$</span>
                    <input
                      type="text"
                      className="comp-rp-input comp-rp-varname__input"
                      value={displayValue}
                      onChange={(e) => {
                        // Store with $ prefix
                        const rawValue = e.target.value.replace(/^\$/, "");
                        field.onChange(`$${rawValue}`);
                        triggerSubmit();
                      }}
                      onBlur={field.onBlur}
                      name={field.name}
                      placeholder="varName"
                    />
                  </div>
                </div>
              );
            }

            {/* ── Select / Dropdown ── */}
            if (formInputType === "select" || currentType === "dropdown") {
              const rawChoices = param.choices ?? param.options ?? param.allowedTypes ?? [];
              const options = (rawChoices as Array<unknown>).map((opt) => {
                if (opt && typeof opt === "object") {
                  const o = opt as { value: unknown; label?: string };
                  const value = String(o.value);
                  return { value, label: o.label ?? value };
                }
                const value = String(opt);
                return { value, label: value };
              });
              return (
                <div className="comp-rp-node-form__variable-item-input-main">
                  <Select
                    value={field.value ?? param.defaultValue ?? ""}
                    onChange={(e) => {
                      field.onChange(e.target.value, { shouldDirty: true });
                      triggerSubmit();
                    }}
                    onBlur={field.onBlur}
                    name={field.name}
                    className="comp-rp-node-form__select"
                  >
                    <option value="" disabled>Select...</option>
                    {options.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </Select>
                </div>
              );
            }

            {/* ── Checkbox / Toggle ── */}
            if (formInputType === "checkbox") {
              return (
                <div className="comp-rp-node-form__variable-item-input-main">
                  <label className="comp-rp-node-form__toggle">
                    <input
                      type="checkbox"
                      checked={!!field.value}
                      onChange={(e) => {
                        field.onChange(e.target.checked, { shouldDirty: true });
                        triggerSubmit();
                      }}
                      onBlur={field.onBlur}
                      name={field.name}
                      className="comp-rp-node-form__toggle-input"
                    />
                    <span className="comp-rp-node-form__toggle-track">
                      <span className="comp-rp-node-form__toggle-thumb" />
                    </span>
                    <span className="comp-rp-node-form__toggle-label">
                      {field.value ? "On" : "Off"}
                    </span>
                  </label>
                </div>
              );
            }

            {/* ── Number ── */}
            if (formInputType === "number" || currentType === "number") {
              return (
                <div className="comp-rp-node-form__variable-item-input-main">
                  <Input
                    {...field}
                    value={field.value ?? ""}
                    type="number"
                    onChange={(e) => {
                      const val = e.target.value === "" ? "" : Number(e.target.value);
                      field.onChange(val, { shouldDirty: true });
                      triggerSubmit();
                    }}
                    className="comp-rp-node-form__input"
                    placeholder={param.defaultValue !== undefined ? String(param.defaultValue) : "0"}
                  />
                </div>
              );
            }

            if (
              currentType === "textarea" ||
              currentType === "literal" ||
              currentType === "code" ||
              currentType === "object" ||
              currentType === "array" ||
              currentType === "subexpr" ||
              formInputType === "textarea" ||
              formInputType === "json" ||
              formInputType === "code"
            ) {
              // Ensure value is a string - convert objects to JSON
              const displayValue = typeof field.value === 'object' && field.value !== null
                ? JSON.stringify(field.value, null, 2)
                : (field.value || "");
              const isJson = formInputType === "json" || currentType === "object";
              const isCode = formInputType === "code" || currentType === "code" || currentType === "subexpr";
              return (
                <AutoSizeTextarea
                  value={displayValue}
                  onChange={(e) => {
                    const newValue = e.target ? e.target.value : e;
                    field.onChange(newValue, { shouldDirty: true });
                    triggerSubmit();
                  }}
                  onBlur={field.onBlur}
                  name={field.name}
                  className={isCode || isJson ? "comp-rp-node-form__code" : ""}
                  placeholder={
                    isJson
                      ? '{ "key": "value" }'
                      : isCode
                        ? "expression code"
                        : currentType === "array"
                          ? '[ item1, item2, ... ]'
                          : "Enter text..."
                  }
                  maxHeight={260}
                  minHeight={isJson || currentType === "array" ? 160 : formInputType === "textarea" ? 140 : 98}
                />
              );
            }

            // Expression input — renders the SAME structured ConditionEditor
            // we use in the docked editor's IfBlockSimpleEditor, so adding a
            // new if/elseif/while/for is visually consistent with editing one.
            // Without this branch the field falls through to a plain text
            // input and the user sees `$x > 10` placeholder instead of the
            // chip / operator-dropdown / typed-right-operand UX.
            if (formInputType === "expression" || currentType === "expression") {
              const exprValue = typeof field.value === "string" ? field.value : "";
              return (
                <NodeFormExpressionField
                  value={exprValue}
                  onChange={(next) => {
                    field.onChange(next, { shouldDirty: true });
                    triggerSubmit();
                  }}
                  ast={ast}
                  script={script}
                />
              );
            }

            // Default: text input
            const safeValue = typeof field.value === 'object' && field.value !== null
              ? JSON.stringify(field.value)
              : field.value;

            return (
              <Input
                {...field}
                value={safeValue}
                type="text"
                onChange={(e) => {
                  field.onChange(e.target.value, { shouldDirty: true });
                  triggerSubmit();
                }}
                className="comp-rp-node-form__input"
                placeholder={
                  typeof param.placeholder === 'string' && param.placeholder
                    ? param.placeholder
                    : displayLabel
                }
              />
            );
          }}
        />
      </div>
      </>
    );
  };

  // Ensure label is a string, not an object. Precedence:
  //   1. explicit param.title      (human-readable)
  //   2. explicit param.label      (legacy)
  //   3. humanised param.name      (camelCase → Space Case, acronyms preserved)
  const displayLabel =
    (typeof param.title === 'string' && param.title) ||
    (typeof param.label === 'string' && param.label) ||
    humanizeIdentifier(paramName);
  const isCheckbox = formInputType === "checkbox";
  const isSelect = formInputType === "select" || currentType === "dropdown";

  // For select/checkbox, hide the type selector — the formInputType already determines the widget
  const hideTypeSelector = isCheckbox || isSelect;

  // Expression fields render their own "if / elseif / else" accordion
  // shell (matching the docked IfBlockSimpleEditor), so the generic
  // "Condition *" auto-label + description above would just duplicate
  // information the structured row already conveys. Skip them.
  const isExpression = formInputType === "expression";

  return (
    <div className={`comp-rp-node-form__field ${isCheckbox ? 'comp-rp-node-form__field-checkbox' : ''}`}>
      {!isCheckbox && !isExpression && (
        <div>
          <label className="comp-rp-node-form__label">
            {displayLabel}
            {isRequired && (
              <span className="comp-rp-node-form__required">*</span>
            )}
          </label>
        </div>
      )}
      {!isCheckbox && !isExpression && param.description && typeof param.description === 'string' && (
        <span className="comp-rp-node-form__description">
          {param.description}
        </span>
      )}
      {isCheckbox ? (
        // Checkbox renders its own label inline via the toggle
        <>{renderInput()}</>
      ) : (
        renderInput()
      )}
      {isCheckbox && (
        <label className="comp-rp-node-form__label comp-rp-node-form__label-checkbox">
          {displayLabel}
        </label>
      )}
      {error && isTouched && (
        <div className="comp-rp-node-form__error">
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="comp-rp-node-form__error-icon"
          >
            <path
              d="M8 4V8M8 12H8.01M15 8C15 11.866 11.866 15 8 15C4.13401 15 1 11.866 1 8C1 4.13401 4.13401 1 8 1C11.866 1 15 4.13401 15 8Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="comp-rp-node-form__error-text">
            {error.message || "This field is required"}
          </span>
        </div>
      )}
    </div>
  );
}

// Separate component for each variable argument item to properly watch its type
interface VariableArgumentItemProps {
  index: number;
  paramName: string;
  childParam: any;
  allowedTypes: string[];
  control: any;
  watch: any;
  triggerSubmit: () => void;
  onRemove: (index: number) => void;
  ast?: ASTNode[];
  isDragOver: boolean;
  dragHandlers: any;
}

function VariableArgumentItem({
  index,
  paramName,
  childParam,
  allowedTypes,
  control,
  watch,
  triggerSubmit,
  onRemove,
  ast,
  isDragOver,
  dragHandlers,
}: VariableArgumentItemProps) {
  const fieldName = `${paramName}.${index}`;
  const fieldPath = `${fieldName}.value`;
  const typePath = `${fieldName}.type`;
  const showTypeSelector = allowedTypes.length > 1;

  // Watch type at component level for proper reactivity
  const currentType = watch(typePath) || "string";

  return (
    <div
      className={`rpne-typed-value${isDragOver ? " drag-over" : ""}`}
      {...dragHandlers}
    >
      {showTypeSelector && (
        <div className="rpne-typed-value__type">
          <Controller
            name={typePath}
            control={control}
            render={({ field: typeField }) => (
              <TypeSelector
                value={typeField.value}
                onChange={(newType) => typeField.onChange(newType)}
                categories={createTypeCategories(allowedTypes)}
              />
            )}
          />
        </div>
      )}
      <div className="rpne-typed-value__value">
        <Controller
          key={`${fieldPath}-${currentType}`}
          name={fieldPath}
          control={control}
          rules={{ required: childParam.required !== false }}
          render={({ field }) => {
            if (currentType === "lastValue") {
              return (
                <div className="comp-rp-node-form__last-value-placeholder">
                  $
                </div>
              );
            }

            if (currentType === "var") {
              return (
                <VariableSelectorInput
                  value={field.value}
                  onChange={(val) => {
                    field.onChange(val);
                    triggerSubmit();
                  }}
                  ast={ast}
                  placeholder="Select or enter variable name..."
                />
              );
            }

            if (
              currentType === "literal" ||
              currentType === "code" ||
              currentType === "object" ||
              currentType === "array" ||
              currentType === "subexpr" ||
              currentType === "textarea"
            ) {
              const displayValue =
                typeof field.value === "object" && field.value !== null
                  ? JSON.stringify(field.value, null, 2)
                  : field.value || "";
              return (
                <AutoSizeTextarea
                  value={displayValue}
                  onChange={(e) => {
                    const newValue = e.target ? e.target.value : e;
                    field.onChange(newValue, { shouldDirty: true });
                    triggerSubmit();
                  }}
                  onBlur={field.onBlur}
                  name={field.name}
                  placeholder={
                    currentType === "subexpr" || currentType === "code"
                      ? "expression code"
                      : currentType === "object"
                        ? '{ "key": "value" }'
                        : currentType === "array"
                          ? "[ item1, item2, ... ]"
                          : "value"
                  }
                  maxHeight={200}
                  minHeight={
                    currentType === "object" || currentType === "array" ? 80 : 38
                  }
                />
              );
            }

            const inputType =
              currentType === "number"
                ? "number"
                : currentType === "checkbox"
                  ? "checkbox"
                  : "text";
            const safeValue =
              typeof field.value === "object" && field.value !== null
                ? JSON.stringify(field.value)
                : field.value;

            return (
              <Input
                {...field}
                value={safeValue}
                type={inputType}
                onChange={(e) => {
                  let val: any = e.target.value;
                  if (currentType === "number") {
                    val = val === "" ? "" : Number(val);
                  } else if (currentType === "checkbox") {
                    val = e.target.checked;
                  }
                  field.onChange(val);
                  triggerSubmit();
                }}
                className={
                  currentType === "checkbox"
                    ? "comp-rp-node-form__checkbox"
                    : "comp-rp-node-form__input"
                }
                placeholder={
                  currentType === "var" ? "variable name" : "value"
                }
              />
            );
          }}
        />
      </div>
    </div>
  );
}

interface VariableArgumentFieldProps {
  param: any;
  control: any;
  register: any;
  errors: any;
  touchedFields: any;
  triggerSubmit: () => void;
  getValues: any;
  setValue: any;
  watch: any;
  ast?: ASTNode[];
}

function VariableArgumentField({
  param,
  control,
  register,
  errors,
  touchedFields,
  triggerSubmit,
  getValues,
  setValue,
  watch,
  ast,
}: VariableArgumentFieldProps) {
  const paramName = param.name;
  const childParam = param.children;
  const isRequired = param.required !== false;
  const allowedTypes = childParam.allowedTypes || ALL_TYPES;
  const MAX_ITEMS = 25;
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Check if this input allows variables
  const allowsVariable = allowedTypes.includes('var');

  const { fields, append, remove } = useFieldArray({
    control,
    name: paramName,
  });

  const handleAppend = () => {
    if (fields.length >= MAX_ITEMS) return;
    append(getDefaultChildValue());
    triggerSubmit();
  };

  const handleRemove = (index: number) => {
    remove(index);
    triggerSubmit();
  };

  const createDragHandlers = (index: number) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!allowsVariable) return;
      if (e.dataTransfer.types.includes('application/robinpath-variable')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    },
    onDragEnter: (e: React.DragEvent) => {
      if (!allowsVariable) return;
      if (e.dataTransfer.types.includes('application/robinpath-variable')) {
        e.preventDefault();
        setDragOverIndex(index);
      }
    },
    onDragLeave: (e: React.DragEvent) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX;
      const y = e.clientY;
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
        setDragOverIndex(null);
      }
    },
    onDrop: (e: React.DragEvent) => {
      if (!allowsVariable) return;
      e.preventDefault();
      setDragOverIndex(null);

      const varName = e.dataTransfer.getData('application/robinpath-variable');
      if (varName) {
        const fieldName = `${paramName}.${index}`;
        setValue(`${fieldName}.type`, 'var', { shouldDirty: true });
        setValue(`${fieldName}.value`, varName, { shouldDirty: true });
        triggerSubmit();
      }
    },
  });

  const getDefaultChildValue = () => {
    return { type: "string", value: "" };
  };

  if (errors[paramName]) {
    console.warn("errors", paramName, errors[paramName]);
  }

  // Ensure label is a string, not an object. Precedence:
  //   1. explicit param.title      (human-readable)
  //   2. explicit param.label      (legacy)
  //   3. humanised param.name      (camelCase → Space Case, acronyms preserved)
  const displayLabel =
    (typeof param.title === 'string' && param.title) ||
    (typeof param.label === 'string' && param.label) ||
    humanizeIdentifier(paramName);

  const showLabel = param.name !== "args";
  const description =
    typeof param.description === "string" && param.description ? param.description : undefined;

  const list = (
    <div className="rpne-row-list">
      {fields.map((field, index) => (
        <div className="rpne-row-list__row" key={field.id}>
          <div className="rpne-row-list__index" aria-hidden>
            [{index}]
          </div>
          <div className="rpne-row-list__body">
            <VariableArgumentItem
              index={index}
              paramName={paramName}
              childParam={childParam}
              allowedTypes={allowedTypes}
              control={control}
              watch={watch}
              triggerSubmit={triggerSubmit}
              onRemove={handleRemove}
              ast={ast}
              isDragOver={dragOverIndex === index}
              dragHandlers={createDragHandlers(index)}
            />
          </div>
          {fields.length > 0 && (
            <DeleteButton
              onClick={() => handleRemove(index)}
              ariaLabel={`Remove ${childParam.name || "argument"} ${index + 1}`}
            />
          )}
        </div>
      ))}

      <button
        type="button"
        onClick={handleAppend}
        className="rpne-row-list__add"
        disabled={fields.length >= MAX_ITEMS}
      >
        <span className="rpne-row-list__add-icon" aria-hidden>
          +
        </span>
        <span>
          Add {childParam.name || "argument"}
          {fields.length >= MAX_ITEMS ? " (max 25)" : ""}
        </span>
      </button>
    </div>
  );

  return (
    <div className="comp-rp-node-form__field comp-rp-node-form__variable-field">
      {showLabel ? (
        <Field
          label={displayLabel}
          required={isRequired}
          help={description}
        >
          {list}
        </Field>
      ) : (
        list
      )}

      {errors[paramName] && touchedFields[paramName] && (
        <div className="comp-rp-node-form__error">
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="comp-rp-node-form__error-icon"
          >
            <path
              d="M8 4V8M8 12H8.01M15 8C15 11.866 11.866 15 8 15C4.13401 15 1 11.866 1 8C1 4.13401 4.13401 1 8 1C11.866 1 15 4.13401 15 8Z"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="comp-rp-node-form__error-text">
            {errors[paramName].message || "Invalid input"}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Adapter that lets `formInputType: "expression"` parameters reuse the
 * structured `ConditionEditor` from the docked editor. Without this, the
 * Add Node panel would render a plain text input with a `$x > 10`
 * placeholder — visually divorced from the chip / operator-dropdown /
 * typed-right-operand experience the user sees once the node is on the
 * canvas.
 *
 * The field stores a raw RobinPath expression string (e.g. `$age > 18`).
 * We wrap it in a `subexpr` envelope going IN (so the analyzer can
 * structure it) and unwrap to the bare `code` going OUT (so the host's
 * downstream handling — handleAddNode, the AST builder — gets a string,
 * which is what the existing path expects for unknown / generic inputs).
 */
function NodeFormExpressionField({
  value,
  onChange,
  ast,
  script,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Accepted for prop-symmetry with the other field renderers but
   *  intentionally unused — see comment below. */
  onBlur?: () => void;
  ast?: ASTNode[];
  script?: string;
}) {
  // Synthetic AST condition fed to the editor. The string `value` is
  // the raw expression on the form; wrapping it in `{type: "subexpr",
  // code}` lets the editor's `analyzeCondition` route it through the
  // `trySimpleParse` lattice and surface as structured rows.
  const condition = useMemo(
    () => ({ type: "subexpr" as const, code: value || "" }),
    [value]
  );

  // Synthesize a manifest from the script's `@type` decorators so the
  // operand picker surfaces those variables (Age, Country, Tier, …).
  // Without this the picker would only show variables the AST extractor
  // finds (e.g. `set $foo = 5` style assignments), which misses the
  // most common case for a fresh script: declared form inputs that
  // haven't been used in any statement yet.
  const formManifest = useMemo<ScriptManifest | undefined>(() => {
    if (!script) return undefined;
    const synth = synthesizeManifestFromSource(script);
    return synth.inputs.length > 0
      ? (synth as ScriptManifest)
      : undefined;
  }, [script]);

  // Friendly summary text shown in the collapsed accordion header,
  // matching what `IfBlockSimpleEditor` renders in the docked editor:
  // "Age is more than 18" rather than "$age > 18", and "Pick a field…"
  // when the row is empty. Keeps the Add Node + Edit experiences
  // visually identical.
  const friendlyText = friendlyConditionText(condition, formManifest, value || "");
  const displayText = friendlyText.trim();

  // We deliberately do NOT call `field.onBlur` here. The structured
  // editor has many internal sub-controls (chip, operator dropdown,
  // operand input, picker) and the user's focus moves between them
  // organically while picking values. Calling onBlur on every internal
  // focusout marks the field as "touched", which then triggers the
  // "This field is required" message before the user has had a chance
  // to fill anything in.

  // Render the SAME `cond-chain` / `cond-branch` accordion shell that
  // `IfBlockSimpleEditor` uses in the docked editor. Add Node mode
  // can't actually configure elseif/else branches yet (those would
  // need bodies which aren't created until after the node is added)
  // so the chain is a single always-expanded `if` row. Click target
  // is intentionally a no-op — there's nothing to collapse to.
  return (
    <div style={{ display: "block", width: "100%" }}>
      {/* Section label matching the docked IfBlockSimpleEditor's
          "WHEN THIS RUNS" header — UPPERCASE, tracked, text-dim,
          consistent with every other section label in the editor.
          Wrapping in a block-level div instead of a fragment because
          NodeForm's field row uses flex layout — sibling label +
          chain would render side-by-side instead of stacking. */}
      <div className="panel-rp-node-editor__label">
        When this runs
      </div>
      <div className="cond-chain">
      <div className="cond-branch cond-branch--if cond-branch--expanded">
        <div
          className="cond-branch__head"
          style={{ cursor: "default" }}
        >
          <span
            className="cond-branch__caret"
            aria-hidden
            style={{ transform: "rotate(90deg)" }}
          >
            ▶
          </span>
          <span
            className="cond-branch__keyword"
            style={{ color: "var(--robinpath-accent-blue, #60a5fa)" }}
          >
            if
          </span>
          <span className="cond-branch__summary">
            {displayText || (
              <span className="cond-branch__placeholder">Pick a field…</span>
            )}
          </span>
          <span className="cond-branch__count" title="no actions yet">
            no actions yet
          </span>
        </div>
        <div className="cond-branch__body">
          <ConditionEditor
            condition={condition}
            conditionText={value || ""}
            ast={ast}
            formManifest={formManifest}
            onChange={(next) => {
              // Strip the subexpr envelope; downstream consumers
              // (handleAddNode, etc.) expect the bare expression text.
              onChange(next.code ?? "");
            }}
          />
        </div>
      </div>
      {/* Footer hint — `elseif` / `else` branches need bodies that
          aren't created until after the node lands on the canvas, so
          the buttons here are disabled stubs that point the user to
          the docked editor. Keeps the visual rhythm matching the
          docked editor without promising functionality we can't
          deliver in Add mode yet. */}
      <div className="cond-chain__footer">
        <button
          type="button"
          disabled
          title="Add the node first, then configure elseif from the canvas"
          style={{
            background: "transparent",
            color: "var(--robinpath-text-dim)",
            border: "1px dashed var(--robinpath-bg-active)",
            borderRadius: "var(--robinpath-radius-sm)",
            padding: "3px 8px",
            fontSize: "var(--robinpath-font-size-xs)",
            cursor: "not-allowed",
            opacity: 0.5,
          }}
        >
          + elseif
        </button>
        <button
          type="button"
          disabled
          title="Add the node first, then configure else from the canvas"
          style={{
            background: "transparent",
            color: "var(--robinpath-text-dim)",
            border: "1px dashed var(--robinpath-bg-active)",
            borderRadius: "var(--robinpath-radius-sm)",
            padding: "3px 8px",
            fontSize: "var(--robinpath-font-size-xs)",
            cursor: "not-allowed",
            opacity: 0.5,
          }}
        >
          + else
        </button>
      </div>
      </div>
    </div>
  );
}
