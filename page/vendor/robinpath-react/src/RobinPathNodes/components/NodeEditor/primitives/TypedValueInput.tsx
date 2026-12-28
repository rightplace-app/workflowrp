import React from "react";
import type { ArgValue } from "../../../types";
import {
  TypeSelector,
  createTypeCategories,
} from "../../ui/TypeSelector";
import { TextInput } from "./TextInput";
import { NumberInput } from "./NumberInput";
import { MultilineInput } from "./MultilineInput";
import { ReadOnly } from "./ReadOnly";

/**
 * Canonical "pick a type, edit a value" row used by every per-kind form that
 * deals with AST `ArgValue`s. Replaces the parallel implementations that
 * lived in CommandArgsForm / ForLoopNodeForm / NodeForm.
 */

export type TypedValueKind =
  | "string"
  | "number"
  | "literal"
  | "var"
  | "subexpr"
  | "lastValue"
  | "object"
  | "array";

const DEFAULT_TYPES: TypedValueKind[] = [
  "lastValue",
  "subexpr",
  "var",
  "string",
  "number",
  "literal",
];

export interface TypedValueInputProps {
  value: ArgValue | null | undefined;
  onChange: (next: ArgValue) => void;
  allowedTypes?: TypedValueKind[];
  placeholder?: string;
  /** Free-form string that consumers can pass to scope the input (e.g. a row id). */
  inputId?: string;
  /** Optional list of known variable names; reserved for future variable-picker. */
  variableNames?: string[];
}

function displayString(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function readKind(arg: ArgValue | null | undefined): TypedValueKind {
  const t = (arg?.type ?? "string") as TypedValueKind;
  if (DEFAULT_TYPES.includes(t)) return t;
  return "string";
}

/**
 * Build a fresh ArgValue for the requested type, carrying over whatever
 * payload makes sense. Type transitions never throw — invalid data falls
 * back to an empty value of the new kind.
 */
function coerceTo(prev: ArgValue | null | undefined, next: TypedValueKind): ArgValue {
  const carry = displayString(
    prev?.value ?? prev?.name ?? prev?.code ?? ""
  );
  switch (next) {
    case "string":
      return { type: "string", value: carry };
    case "literal":
      return { type: "literal", value: carry };
    case "number": {
      const n = Number(carry);
      return { type: "number", value: Number.isFinite(n) ? n : 0 };
    }
    case "var":
      return { type: "var", name: carry.replace(/^\$/, "") };
    case "subexpr":
      return { type: "subexpr", code: carry };
    case "lastValue":
      return { type: "lastValue" };
    case "object":
      return { type: "object", properties: {} };
    case "array":
      return { type: "array", elements: [] };
    default:
      return { type: "string", value: carry };
  }
}

export function TypedValueInput({
  value,
  onChange,
  allowedTypes = DEFAULT_TYPES,
  placeholder,
  inputId,
}: TypedValueInputProps) {
  const kind = readKind(value);
  const categories = React.useMemo(
    () => createTypeCategories(allowedTypes),
    [allowedTypes]
  );

  const handleTypeChange = (next: string) => {
    onChange(coerceTo(value, next as TypedValueKind));
  };

  const renderEditor = () => {
    switch (kind) {
      case "string":
        return (
          <TextInput
            id={inputId}
            value={displayString(value?.value)}
            placeholder={placeholder ?? "text"}
            onChange={(e) =>
              onChange({ type: "string", value: e.target.value })
            }
          />
        );
      case "literal":
        return (
          <TextInput
            id={inputId}
            value={displayString(value?.value)}
            placeholder={placeholder ?? "literal"}
            onChange={(e) =>
              onChange({ type: "literal", value: e.target.value })
            }
          />
        );
      case "number":
        return (
          <NumberInput
            id={inputId}
            value={displayString(value?.value)}
            placeholder={placeholder ?? "0"}
            onChange={(e) => {
              const raw = e.target.value;
              const n = raw === "" ? "" : Number(raw);
              onChange({
                type: "number",
                value: n === "" || Number.isNaN(n) ? raw : n,
              });
            }}
          />
        );
      case "var":
        return (
          <TextInput
            id={inputId}
            value={String(value?.name ?? "")}
            placeholder={placeholder ?? "variable"}
            onChange={(e) =>
              onChange({
                type: "var",
                name: e.target.value.replace(/^\$/, ""),
              })
            }
            style={{ fontFamily: "var(--robinpath-mono-font)" }}
          />
        );
      case "subexpr":
        return (
          <MultilineInput
            id={inputId}
            value={String(value?.code ?? "")}
            placeholder={placeholder ?? "expression"}
            minHeight={28}
            maxHeight={160}
            onChange={(e) =>
              onChange({ type: "subexpr", code: e.target.value })
            }
            style={{ fontFamily: "var(--robinpath-mono-font)" }}
          />
        );
      case "lastValue":
        return <ReadOnly value="last command result" />;
      case "object":
        return (
          <MultilineInput
            id={inputId}
            value={(() => {
              try {
                return JSON.stringify(value?.properties ?? {}, null, 2);
              } catch {
                return "{}";
              }
            })()}
            placeholder="{ }"
            minHeight={48}
            maxHeight={200}
            onChange={(e) => {
              try {
                const parsed = JSON.parse(e.target.value || "{}");
                onChange({ type: "object", properties: parsed });
              } catch {
                // Keep last valid state; rely on parent for error surface.
              }
            }}
            style={{ fontFamily: "var(--robinpath-mono-font)" }}
          />
        );
      case "array":
        return (
          <MultilineInput
            id={inputId}
            value={(() => {
              try {
                return JSON.stringify(value?.elements ?? [], null, 2);
              } catch {
                return "[]";
              }
            })()}
            placeholder="[ ]"
            minHeight={48}
            maxHeight={200}
            onChange={(e) => {
              try {
                const parsed = JSON.parse(e.target.value || "[]");
                onChange({
                  type: "array",
                  elements: Array.isArray(parsed) ? parsed : [],
                });
              } catch {
                // ditto
              }
            }}
            style={{ fontFamily: "var(--robinpath-mono-font)" }}
          />
        );
      default:
        return <ReadOnly value={displayString(value)} />;
    }
  };

  return (
    <div className="rpne-typed-value">
      <div className="rpne-typed-value__type">
        <TypeSelector
          value={kind}
          onChange={handleTypeChange}
          categories={categories}
        />
      </div>
      <div className="rpne-typed-value__value">{renderEditor()}</div>
    </div>
  );
}
