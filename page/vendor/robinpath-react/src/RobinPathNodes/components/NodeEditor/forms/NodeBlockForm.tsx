import React from "react";
import type { ASTNode } from "../../../types";
import { Field, TextInput, Section } from "../primitives";

export interface NodeBlockFormProps {
  node: ASTNode;
  onChange: (data: { label?: string; icon?: string }) => void;
}

/**
 * Editor for `type === "node"` canvas blocks. Label + icon are the only two
 * editable fields. Previously this was 50 lines of inline-styled JSX glued
 * into NodeEditor.tsx (lines 1447–1493 in the pre-refactor file).
 */
export function NodeBlockForm({ node, onChange }: NodeBlockFormProps) {
  return (
    <Section>
      <Field label="Label" htmlFor="rpne-node-block-label">
        <TextInput
          id="rpne-node-block-label"
          value={(node.label as string) || ""}
          placeholder="Node label"
          onChange={(e) => onChange({ label: e.target.value })}
        />
      </Field>
      <Field
        label="Icon key"
        htmlFor="rpne-node-block-icon"
        help="Identifier from the host's icon set. Leave empty to use the default."
      >
        <TextInput
          id="rpne-node-block-icon"
          value={(node.icon as string) || ""}
          placeholder="icon key (optional)"
          onChange={(e) => onChange({ icon: e.target.value })}
        />
      </Field>
    </Section>
  );
}
