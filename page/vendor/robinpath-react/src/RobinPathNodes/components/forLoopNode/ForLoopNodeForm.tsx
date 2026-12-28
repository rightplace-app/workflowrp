import React, { useCallback, useMemo } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import type { ASTNode, ArgValue } from "../../types";
import { onNodeClickAtom, selectedNodeKeyAtom } from "../../atoms";
import { getNodeLabel } from "../../utils/nodeUtils";
import { VariableSelectorInput } from "../assignmentNode/VariableSelectorInput";
import { CustomSelect } from "../ui/CustomSelect";
import {
  Field,
  RowList,
  Section,
  TextInput,
  TypedValueInput,
  type TypedValueKind,
} from "../NodeEditor/primitives";

type LoopType = "array" | "variable" | "range";

type ArrayElementKind = "number" | "string" | "literal";
interface ArrayElement {
  type: ArrayElementKind;
  value: unknown;
}

interface ForLoopFormData {
  varName: string;
  loopType: LoopType;
  elements?: ArrayElement[];
  iterableVar?: string;
  rangeFrom?: string;
  rangeTo?: string;
  rangeStep?: string;
}

interface ForLoopNodeFormProps {
  node: ASTNode;
  nodeKey?: string | null;
  ast?: ASTNode[];
  onChange?: (data: ForLoopFormData) => void;
}

const ARRAY_ELEMENT_TYPES: TypedValueKind[] = ["number", "string", "literal"];

function exprToString(e: unknown): string {
  if (e == null) return "";
  if (typeof e !== "object") return String(e);
  const obj = e as { type?: string; value?: unknown; name?: string };
  if (obj.type === "number" || obj.type === "string" || obj.type === "literal") {
    return obj.value == null ? "" : String(obj.value);
  }
  if (obj.type === "var") return `$${obj.name ?? ""}`;
  if (obj.type === "lastValue") return "$";
  return obj.value === undefined ? "" : String(obj.value);
}

function asArrayElement(arg: ArgValue): ArrayElement {
  const kind = (arg.type ?? "string") as ArrayElementKind;
  if (kind === "number") {
    const n = typeof arg.value === "number" ? arg.value : Number(arg.value ?? 0);
    return { type: "number", value: Number.isFinite(n) ? n : 0 };
  }
  if (kind === "literal") {
    return { type: "literal", value: arg.value ?? null };
  }
  return { type: "string", value: arg.value == null ? "" : String(arg.value) };
}

export function ForLoopNodeForm({
  node,
  nodeKey,
  ast,
  onChange,
}: ForLoopNodeFormProps) {
  const onNodeClick = useAtomValue(onNodeClickAtom);
  const setSelectedNodeKey = useSetAtom(selectedNodeKeyAtom);

  const data = useMemo<ForLoopFormData>(() => {
    const varName = (node.varName as string) || "";
    const iterable = (node.iterable || node.iterableExpr) as
      | { type?: string; name?: string; elements?: Array<{ type?: string; value?: unknown }> }
      | undefined;

    if (node.from != null || node.to != null || node.step != null) {
      return {
        varName,
        loopType: "range",
        rangeFrom: exprToString(node.from),
        rangeTo: exprToString(node.to),
        rangeStep: exprToString(node.step),
      };
    }
    if (iterable?.type === "arrayLiteral") {
      const elements: ArrayElement[] = (iterable.elements ?? [])
        .filter((el) => el?.type === "number" || el?.type === "string" || el?.type === "literal")
        .map((el) => ({ type: el.type as ArrayElementKind, value: el.value }));
      return { varName, loopType: "array", elements };
    }
    if (iterable) {
      const iterableVar =
        iterable.type === "var"
          ? iterable.name ?? ""
          : exprToString(iterable).replace(/^\$/, "");
      return { varName, loopType: "variable", iterableVar };
    }
    return { varName, loopType: "array", elements: [] };
  }, [node]);

  const emit = useCallback(
    (overrides: Partial<ForLoopFormData>) => {
      onChange?.({ ...data, ...overrides });
    },
    [onChange, data]
  );

  const handleLoopTypeChange = useCallback(
    (next: LoopType) => {
      if (next === data.loopType) return;
      const seeds: Partial<ForLoopFormData> =
        next === "array"
          ? {
              elements:
                data.elements?.length
                  ? data.elements
                  : [{ type: "number", value: 0 }],
              iterableVar: undefined,
              rangeFrom: undefined,
              rangeTo: undefined,
              rangeStep: undefined,
            }
          : next === "variable"
            ? {
                iterableVar: data.iterableVar || "items",
                elements: undefined,
                rangeFrom: undefined,
                rangeTo: undefined,
                rangeStep: undefined,
              }
            : {
                rangeFrom: data.rangeFrom || "0",
                rangeTo: data.rangeTo || "10",
                rangeStep: data.rangeStep || "",
                elements: undefined,
                iterableVar: undefined,
              };
      emit({ loopType: next, ...seeds });
    },
    [data, emit]
  );

  const bodyNodes = useMemo(() => {
    if (!nodeKey || !Array.isArray(node.body)) return [];
    return (node.body as ASTNode[]).map((bodyNode, index) => ({
      node: bodyNode,
      key: `${nodeKey}-${index}`,
      label: getNodeLabel(bodyNode),
    }));
  }, [node.body, nodeKey]);

  const handleBodyNodeClick = useCallback(
    (bodyNode: ASTNode, bodyNodeKey: string) => {
      onNodeClick?.(bodyNode, bodyNodeKey);
      setSelectedNodeKey(bodyNodeKey);
    },
    [onNodeClick, setSelectedNodeKey]
  );

  const elements = data.elements ?? [];

  return (
    <Section>
      <Field label="Loop variable" required help="The variable bound to each iteration.">
        <VariableSelectorInput
          label=""
          value={data.varName}
          onChange={(v) => emit({ varName: v.replace(/^\$/, "") })}
          ast={ast || []}
          placeholder="e.g. i"
          required
        />
      </Field>

      <Field label="Loop type" htmlFor="rpne-forloop-type">
        <CustomSelect
          id="rpne-forloop-type"
          width="100%"
          value={data.loopType}
          onChange={(v) => handleLoopTypeChange(v as LoopType)}
          options={[
            { value: "array", label: "Array literal" },
            { value: "variable", label: "Variable" },
            { value: "range", label: "Range (from / to / step)" },
          ]}
        />
      </Field>

      {data.loopType === "array" && (
        <Field label="Array elements">
          <RowList<ArrayElement>
            items={elements}
            addLabel="Add element"
            emptyLabel="No elements. Add one to start iterating."
            onAdd={() =>
              emit({
                elements: [...elements, { type: "number", value: 0 }],
              })
            }
            onRemove={(i) => {
              const next = [...elements];
              next.splice(i, 1);
              emit({ elements: next });
            }}
            renderRow={(element, i) => (
              <TypedValueInput
                value={{ type: element.type, value: element.value } as ArgValue}
                onChange={(next) => {
                  const updated = [...elements];
                  updated[i] = asArrayElement(next);
                  emit({ elements: updated });
                }}
                allowedTypes={ARRAY_ELEMENT_TYPES}
              />
            )}
          />
        </Field>
      )}

      {data.loopType === "variable" && (
        <Field label="Iterate over" required>
          <VariableSelectorInput
            label=""
            value={data.iterableVar ?? ""}
            onChange={(v) => emit({ iterableVar: v.replace(/^\$/, "") })}
            ast={ast || []}
            placeholder="$myArray"
            required
          />
        </Field>
      )}

      {data.loopType === "range" && (
        <>
          <Field label="From" htmlFor="rpne-forloop-from">
            <TextInput
              id="rpne-forloop-from"
              value={data.rangeFrom ?? ""}
              placeholder="0"
              onChange={(e) => emit({ rangeFrom: e.target.value })}
            />
          </Field>
          <Field label="To" htmlFor="rpne-forloop-to">
            <TextInput
              id="rpne-forloop-to"
              value={data.rangeTo ?? ""}
              placeholder="10"
              onChange={(e) => emit({ rangeTo: e.target.value })}
            />
          </Field>
          <Field
            label="Step"
            htmlFor="rpne-forloop-step"
            help="Optional. Defaults to 1."
          >
            <TextInput
              id="rpne-forloop-step"
              value={data.rangeStep ?? ""}
              placeholder="(optional)"
              onChange={(e) => emit({ rangeStep: e.target.value })}
            />
          </Field>
        </>
      )}

      <Field label="Loop body">
        {nodeKey && onNodeClick && (
          <button
            type="button"
            onClick={() => onNodeClick(node, nodeKey)}
            className="rpne-forloop-edit-body"
          >
            Edit loop body
          </button>
        )}
        {bodyNodes.length > 0 && (
          <div className="rpne-forloop-body-list">
            {bodyNodes.map(({ node: bodyNode, key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => handleBodyNodeClick(bodyNode, key)}
                className="rpne-forloop-body-button"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </Field>
    </Section>
  );
}
