import React, { useEffect, useState } from "react";
import type { ASTNode } from "../../../types";
import { Field, MultilineInput, Section, useDebouncedCommit } from "../primitives";
import { updatePromptBlockText } from "../../../utils/astUpdaters";

export interface PromptBlockFormProps {
  node: ASTNode;
  nodeKey: string;
  ast: ASTNode[];
  astPrefix?: string;
  /** Called when the debounced commit fires with the updated AST. */
  onCommit: (updatedAst: ASTNode[]) => void | Promise<unknown>;
}

/**
 * Editor for `type === "prompt_block"` nodes. Replaces a 50-line inline
 * textarea + hand-rolled AST walker that lived inside NodeEditor.tsx.
 *
 * Internal draft state is needed because the commit is debounced — the
 * input must reflect keystrokes immediately even though the AST round-trip
 * is deferred.
 */
export function PromptBlockForm({
  node,
  nodeKey,
  ast,
  astPrefix = "root",
  onCommit,
}: PromptBlockFormProps) {
  const [draft, setDraft] = useState<string>((node.rawText as string) || "");

  useEffect(() => {
    setDraft((node.rawText as string) || "");
  }, [nodeKey, node.rawText]);

  const commit = useDebouncedCommit<string>(
    (text) => {
      const updated = updatePromptBlockText(ast, nodeKey, text, astPrefix);
      return onCommit(updated);
    },
    { debounceMs: 300 }
  );

  return (
    <Section>
      <Field label="Prompt text" htmlFor="rpne-prompt-block-text">
        <MultilineInput
          id="rpne-prompt-block-text"
          value={draft}
          placeholder="Write a prompt…"
          minHeight={120}
          maxHeight={400}
          onChange={(e) => {
            setDraft(e.target.value);
            commit(e.target.value);
          }}
          onBlur={() => commit.flush()}
        />
      </Field>
    </Section>
  );
}
