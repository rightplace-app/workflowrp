import React, { useEffect, useState } from "react";
import { Field } from "./Field";
import { TextInput } from "./TextInput";
import { useDebouncedCommit } from "./useDebouncedCommit";
import { displayVar, parseVar } from "../nodeShape/varName";

/**
 * Variable-name input that speaks the DSL convention (`$name`).
 *
 * The AST stores bare names (`hello`); the DSL — and therefore the code
 * the user sees in the editor — writes them with a `$` prefix (`$hello`).
 * Without this primitive, every editor had to remember to prefix on
 * display and strip on commit, and most didn't (ThinkBlock did, DoBlock
 * and ForBlock didn't — mental-model mismatch).
 *
 * Contract: value/onChange both work in **bare** form (no `$`). The
 * primitive prefixes for display and strips on commit, so callers stay
 * decoupled from the display rule.
 */
export interface VariableInputProps {
  label: React.ReactNode;
  /** Stored AST value: bare (no `$`). */
  value: string;
  /** Called with the bare value on blur (after stripping `$`). */
  onChange: (next: string) => void;
  placeholder?: string;
  optional?: boolean;
  required?: boolean;
  disabled?: boolean;
}

export function VariableInput({
  label,
  value,
  onChange,
  placeholder = "$varName",
  optional,
  required,
  disabled,
}: VariableInputProps) {
  // Local draft: a `$`-prefixed string. Synced to `value` when the
  // node identity changes underneath us (the AST replaces nodes on
  // parse round-trip, so the controlled-value identity flips after
  // save). Commits via useDebouncedCommit so a user typing `$ord_id`
  // doesn't trigger 7 round-trips through onAstToCode → parse on every
  // keystroke; blur and Enter flush immediately.
  const [draft, setDraft] = useState<string>(displayVar(value));
  useEffect(() => {
    setDraft(displayVar(value));
  }, [value]);

  const debounced = useDebouncedCommit<string>(
    (next) => {
      const bare = parseVar(next);
      if (bare !== value) onChange(bare);
    },
    { debounceMs: 300 }
  );

  const commit = () => debounced.flush();

  return (
    <Field label={label} required={required} help={optional ? "Optional." : undefined}>
      <TextInput
        value={draft}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          debounced(next);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          // Enter commits without losing focus elsewhere. Esc reverts
          // the draft AND cancels any pending debounced commit.
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            debounced.cancel();
            setDraft(displayVar(value));
          }
        }}
        placeholder={placeholder}
        disabled={disabled}
      />
    </Field>
  );
}
