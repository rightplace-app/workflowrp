import React, { useEffect, useMemo, useRef, useState } from "react";
import type { ASTNode } from "../../types";
import { VariableSelectorInput } from "./VariableSelectorInput";
import { CustomSelect } from "../ui/CustomSelect";
import { cleanTemplateString } from "../../utils/nodeUtils";
import {
  Field,
  MultilineInput,
  NumberInput,
  ReadOnly,
  Section,
  TextInput,
  useDebouncedCommit,
} from "../NodeEditor/primitives";
import "./AssignmentNodeForm.css";

interface AssignmentNodeFormProps {
  node: ASTNode;
  ast?: ASTNode[];
  onChange?: (data: any) => void;
}

type AssignmentType = "literal" | "lastValue" | "commandResult" | "variable";
type LiteralValueType =
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "object"
  | "array";

interface AssignmentFormData {
  targetName: string;
  assignmentType: AssignmentType;
  literalValue: string;
  literalValueType: LiteralValueType;
  commandResult: string;
  variableName: string;
  isSet: boolean;
  hasAs: boolean;
  isImplicit: boolean;
}

/**
 * Accepts a drop carrying `application/robinpath-variable` (variable pill
 * from the navigator) and forwards the bare variable name to `onAccept`.
 * Stops propagation so the form-root fallback doesn't also fire.
 */
function DropTarget({
  onAccept,
  children,
}: {
  onAccept: (varName: string) => void;
  children: React.ReactNode;
}) {
  const [isOver, setIsOver] = useState(false);
  const onDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("application/robinpath-variable")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    if (!isOver) setIsOver(true);
  };
  const onDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsOver(false);
  };
  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const varName = e.dataTransfer.getData("application/robinpath-variable");
    if (!varName) return;
    e.preventDefault();
    e.stopPropagation();
    setIsOver(false);
    onAccept(varName);
  };
  return (
    <div
      className={`comp-rp-assignment__drop-target${isOver ? " comp-rp-assignment__drop-target--drag-over" : ""}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {children}
    </div>
  );
}

function inferLiteralType(value: unknown): LiteralValueType {
  if (value === null) return "null";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (Array.isArray(value)) return "array";
  if (typeof value === "object") return "object";
  return "string";
}

function extractArgValue(arg: any): any {
  if (!arg) return null;
  if (arg.type === "string" || arg.type === "number" || arg.type === "literal") {
    return arg.value;
  }
  if (arg.type === "array" && typeof arg.code === "string") {
    try {
      return JSON.parse(`[${arg.code}]`);
    } catch {
      return `[${arg.code}]`;
    }
  }
  if (arg.type === "object" && typeof arg.code === "string") {
    try {
      return JSON.parse(`{${arg.code}}`);
    } catch {
      return `{${arg.code}}`;
    }
  }
  if (arg.type === "arrayLiteral" && arg.elements) {
    return arg.elements.map(extractArgValue);
  }
  if (arg.type === "objectLiteral" && arg.properties) {
    const obj: Record<string, any> = {};
    for (const prop of arg.properties) {
      const key = typeof prop.key === "string" ? prop.key : prop.key?.value;
      obj[key] = extractArgValue(prop.value);
    }
    return obj;
  }
  return arg.value ?? null;
}

function formatLiteralValue(value: any, type: LiteralValueType): string {
  if (value === null || value === undefined) return "";
  if (type === "object" || type === "array") {
    const cleaned = JSON.parse(
      JSON.stringify(value, (_k, v) =>
        typeof v === "string" ? cleanTemplateString(v) : v
      )
    );
    return JSON.stringify(cleaned, null, 2);
  }
  return String(cleanTemplateString(value));
}

function extractFromAssignCommand(node: ASTNode): AssignmentFormData {
  const args = node.args || [];
  const targetArg: any = args[0];
  const valueArg: any = args[1];

  let assignmentType: AssignmentType = "literal";
  let literalValue: any = undefined;
  let literalValueType: LiteralValueType = "string";
  let commandResult = "";
  let variableName = "";

  if (valueArg) {
    if (valueArg.type === "lastValue") assignmentType = "lastValue";
    else if (valueArg.type === "string") {
      literalValue = cleanTemplateString(valueArg.value);
      literalValueType = "string";
    } else if (valueArg.type === "number") {
      literalValue = valueArg.value;
      literalValueType = "number";
    } else if (valueArg.type === "literal") {
      literalValue = cleanTemplateString(valueArg.value);
      literalValueType = inferLiteralType(literalValue);
    } else if (valueArg.type === "subexpr") {
      assignmentType = "commandResult";
      commandResult = valueArg.code || "";
    } else if (valueArg.type === "var") {
      assignmentType = "variable";
      variableName = valueArg.name || "";
    } else if (valueArg.type === "command") {
      assignmentType = "commandResult";
      commandResult = "";
    }
  }

  return {
    targetName: targetArg?.name || "",
    assignmentType,
    literalValue: formatLiteralValue(literalValue, literalValueType),
    literalValueType,
    commandResult,
    variableName,
    isSet: node.name === "set",
    hasAs: node.name === "set",
    isImplicit: false,
  };
}

function extractFromAssignmentNode(node: ASTNode): AssignmentFormData {
  let assignmentType: AssignmentType = "literal";
  let commandResult = "";
  let variableName = "";
  let literalValue: any = undefined;
  let literalValueType: LiteralValueType = "string";

  const cmd = node.command as any;

  if (node.isLastValue) {
    assignmentType = "lastValue";
  } else if (node.literalValue !== undefined) {
    assignmentType = "literal";
  } else if (cmd) {
    if (cmd.type === "command" && cmd.name === "_subexpr" && cmd.args?.[0]?.type === "subexpr") {
      assignmentType = "commandResult";
      commandResult = cmd.args[0].code || "";
    } else if (cmd.type === "command" && cmd.name === "_var" && cmd.args?.[0]?.type === "var") {
      assignmentType = "variable";
      variableName = cmd.args[0].name || "";
    } else if (cmd.type === "command" && cmd.name === "_array") {
      assignmentType = "literal";
      literalValueType = "array";
      const arrayArgs = cmd.args || [];
      const raw = arrayArgs.find((a: any) => a.type === "array" && typeof a.code === "string");
      if (raw) {
        try {
          literalValue = JSON.parse(`[${raw.code}]`);
        } catch {
          literalValue = `[${raw.code}]`;
        }
      } else {
        const arrLit = arrayArgs.find((a: any) => a.type === "arrayLiteral");
        literalValue = arrLit?.elements
          ? arrLit.elements.map(extractArgValue)
          : arrayArgs.map(extractArgValue);
      }
    } else if (cmd.type === "command" && cmd.name === "_object") {
      assignmentType = "literal";
      literalValueType = "object";
      const objArgs = cmd.args || [];
      const raw = objArgs.find((a: any) => a.type === "object" && typeof a.code === "string");
      if (raw) {
        try {
          literalValue = JSON.parse(`{${raw.code}}`);
        } catch {
          literalValue = `{${raw.code}}`;
        }
      } else {
        const named = objArgs.find((a: any) => a.type === "namedArgs");
        const objLit = objArgs.find((a: any) => a.type === "objectLiteral");
        if (named?.args) {
          const obj: Record<string, any> = {};
          for (const [key, val] of Object.entries(named.args)) {
            obj[key] = extractArgValue(val);
          }
          literalValue = obj;
        } else if (objLit?.properties) {
          const obj: Record<string, any> = {};
          for (const [key, val] of Object.entries(objLit.properties)) {
            obj[key] = extractArgValue(val);
          }
          literalValue = obj;
        } else {
          literalValue = {};
        }
      }
    } else if (cmd.type === "command" && cmd.name === "_literal") {
      assignmentType = "literal";
      const litArg = cmd.args?.[0];
      if (litArg) {
        literalValue = litArg.value;
        literalValueType = inferLiteralType(literalValue);
      }
    } else {
      assignmentType = "commandResult";
      commandResult = "";
    }
  }

  if (literalValue === undefined && node.literalValue !== undefined) {
    literalValue = node.literalValue;
  }

  if (literalValueType === "string" && literalValue !== undefined) {
    if (node.literalValueType) {
      literalValueType = node.literalValueType as LiteralValueType;
    } else {
      literalValueType = inferLiteralType(literalValue);
    }
  }

  return {
    targetName: (node.targetName as string) || "",
    assignmentType,
    literalValue: formatLiteralValue(literalValue, literalValueType),
    literalValueType,
    commandResult,
    variableName,
    isSet: (node.isSet as boolean) || false,
    hasAs: (node.hasAs as boolean) || false,
    isImplicit: (node.isImplicit as boolean) || false,
  };
}

function buildUpdate(
  data: AssignmentFormData,
  fallbackLiteralValue: unknown
): any {
  const out: any = {
    targetName: data.targetName,
    isSet: data.isSet,
    hasAs: data.hasAs,
    isImplicit: data.isImplicit,
  };

  if (data.assignmentType === "lastValue") {
    out.isLastValue = true;
  } else if (data.assignmentType === "literal") {
    out.isLastValue = false;
    let parsed: any = data.literalValue;
    try {
      if (data.literalValueType === "null") parsed = null;
      else if (data.literalValueType === "boolean")
        parsed = data.literalValue === "true";
      else if (data.literalValueType === "number") {
        parsed = parseFloat(data.literalValue);
        if (Number.isNaN(parsed)) parsed = fallbackLiteralValue;
      } else if (
        data.literalValueType === "object" ||
        data.literalValueType === "array"
      ) {
        parsed = JSON.parse(data.literalValue);
      } else {
        parsed = String(data.literalValue);
      }
    } catch {
      parsed = fallbackLiteralValue;
    }
    out.literalValue = parsed;
    out.literalValueType = data.literalValueType;
  } else if (data.assignmentType === "commandResult") {
    out.isLastValue = false;
    out.commandResult = data.commandResult || "";
  } else if (data.assignmentType === "variable") {
    out.isLastValue = false;
    out.variableName = data.variableName || "";
  }

  return out;
}

export function AssignmentNodeForm({
  node,
  ast,
  onChange,
}: AssignmentNodeFormProps) {
  const isAssignCommand =
    node.type === "command" && (node.name === "assign" || node.name === "set");

  const extracted = useMemo<AssignmentFormData>(
    () => (isAssignCommand ? extractFromAssignCommand(node) : extractFromAssignmentNode(node)),
    [node, isAssignCommand]
  );

  const [data, setData] = useState<AssignmentFormData>(extracted);
  const prevNodeRef = useRef(node);
  const isResettingRef = useRef(false);

  useEffect(() => {
    if (prevNodeRef.current !== node) {
      isResettingRef.current = true;
      setData(extracted);
      prevNodeRef.current = node;
      Promise.resolve().then(() => {
        isResettingRef.current = false;
      });
    }
  }, [node, extracted]);

  const commit = useDebouncedCommit<AssignmentFormData>(
    (next) => {
      if (isResettingRef.current) return;
      const out = buildUpdate(next, (node as any).literalValue);
      // Only the name changed: the value is left alone, because this form does not know all of it.
      const sameValue = (["assignmentType", "literalValue", "literalValueType", "commandResult", "variableName"] as const).every((key) => next[key] === extracted[key]);
      onChange?.(sameValue ? { targetName: out.targetName, isSet: out.isSet, hasAs: out.hasAs, isImplicit: out.isImplicit } : out);
    },
    { debounceMs: 300 }
  );

  const update = (patch: Partial<AssignmentFormData>) => {
    const next = { ...data, ...patch };
    setData(next);
    commit(next);
  };

  // Drag-and-drop fallback at the form root (drops that miss every field).
  const [isDragOver, setIsDragOver] = useState(false);
  const isRootEvent = (e: React.DragEvent<HTMLDivElement>) =>
    e.target === e.currentTarget;
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes("application/robinpath-variable")) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (isRootEvent(e) && !isDragOver) setIsDragOver(true);
  };
  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false);
  };
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isRootEvent(e)) return;
    const varName = e.dataTransfer.getData("application/robinpath-variable");
    if (!varName) return;
    e.preventDefault();
    setIsDragOver(false);
    update({ assignmentType: "variable", variableName: varName });
    commit.flush();
  };

  return (
    <Section>
      <div
        className={`comp-rp-assignment__node-form${isDragOver ? " comp-rp-assignment__node-form--drag-over" : ""}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <Field label="Target variable" required htmlFor="rpne-assign-target">
          <DropTarget onAccept={(v) => update({ targetName: v })}>
            <TextInput
              id="rpne-assign-target"
              value={data.targetName}
              placeholder="e.g. result"
              onBlur={() => commit.flush()}
              onChange={(e) =>
                update({ targetName: e.target.value.replace(/^\$/, "") })
              }
            />
          </DropTarget>
        </Field>

        <Field label="Assignment type" required htmlFor="rpne-assign-type">
          <CustomSelect
            id="rpne-assign-type"
            value={data.assignmentType}
            onChange={(v) => update({ assignmentType: v as AssignmentType })}
            options={[
              { value: "literal", label: "Literal value" },
              { value: "variable", label: "Variable" },
              { value: "lastValue", label: "Last value ($)" },
              ...(data.assignmentType === "commandResult" ? [{ value: "commandResult", label: "Result of a command" }] : []),
            ]}
          />
        </Field>

        {data.assignmentType === "literal" && (
          <>
            <Field label="Value type" required htmlFor="rpne-assign-value-type">
              <CustomSelect
                id="rpne-assign-value-type"
                value={data.literalValueType}
                onChange={(v) =>
                  update({ literalValueType: v as LiteralValueType })
                }
                options={[
                  { value: "string", label: "String" },
                  { value: "number", label: "Number" },
                  { value: "boolean", label: "Boolean" },
                  { value: "null", label: "Null" },
                  { value: "object", label: "Object" },
                  { value: "array", label: "Array" },
                ]}
              />
            </Field>

            <Field label="Value" required htmlFor="rpne-assign-value">
              {data.literalValueType === "null" ? (
                <ReadOnly value="null" />
              ) : data.literalValueType === "boolean" ? (
                <CustomSelect
                  id="rpne-assign-value"
                  value={String(data.literalValue || "true")}
                  onChange={(v) => update({ literalValue: v })}
                  options={[
                    { value: "true", label: "true" },
                    { value: "false", label: "false" },
                  ]}
                />
              ) : data.literalValueType === "object" ||
                data.literalValueType === "array" ? (
                <MultilineInput
                  id="rpne-assign-value"
                  value={data.literalValue || ""}
                  placeholder={`Enter ${data.literalValueType} as JSON…`}
                  minHeight={100}
                  maxHeight={240}
                  onBlur={() => commit.flush()}
                  onChange={(e) => update({ literalValue: e.target.value })}
                />
              ) : data.literalValueType === "number" ? (
                <DropTarget
                  onAccept={(v) =>
                    update({ assignmentType: "variable", variableName: v })
                  }
                >
                  <NumberInput
                    id="rpne-assign-value"
                    value={data.literalValue || ""}
                    placeholder="Enter number…"
                    onBlur={() => commit.flush()}
                    onChange={(e) => update({ literalValue: e.target.value })}
                  />
                </DropTarget>
              ) : (
                <DropTarget
                  onAccept={(v) =>
                    update({ assignmentType: "variable", variableName: v })
                  }
                >
                  <TextInput
                    id="rpne-assign-value"
                    value={data.literalValue || ""}
                    placeholder={`Enter ${data.literalValueType} value…`}
                    onBlur={() => commit.flush()}
                    onChange={(e) => update({ literalValue: e.target.value })}
                  />
                </DropTarget>
              )}
            </Field>
          </>
        )}

        {data.assignmentType === "variable" && (
          <Field label="Source variable" required>
            <DropTarget onAccept={(v) => update({ variableName: v })}>
              <VariableSelectorInput
                label=""
                required
                value={data.variableName}
                onChange={(v) => update({ variableName: v })}
                ast={ast}
                placeholder="Select or enter a variable…"
              />
            </DropTarget>
          </Field>
        )}

        {data.assignmentType === "commandResult" && <ReadOnly value="Change the command in Code." />}

        {data.assignmentType === "lastValue" && (
          <ReadOnly value="Uses the last value ($) — result of the previous statement." />
        )}
      </div>
    </Section>
  );
}
