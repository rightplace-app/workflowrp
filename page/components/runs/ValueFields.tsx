import { useId } from "react";
import * as RightPlaceUI from "@rightplace/ui";
import { Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rightplace/ui";
import { Icon } from "../../canvas/view/Icon.tsx";
import { KINDS, withKind, wrongWith, type RunValue, type TypedValue, type ValueKind } from "../../lib/saved-runs.ts";
import { valueWords } from "../../lib/saved-runs.ts";
import type { Resources } from "./use-resources.js";

// Taken from the whole module: a page that imports a name an older RightPlace does not have would not load at all there.
const { ResourceSelect } = RightPlaceUI as Partial<Pick<typeof RightPlaceUI, "ResourceSelect">>;

/** RightPlace's own list of Resources, with a search field on top and the projects below. */
export function ResourcePicker({ resources, value, label, onValue }: { resources: Resources; value: string; label: string; onValue(id: string): void }) {
  const rows = resources.all ?? [];
  if (ResourceSelect) return <ResourceSelect className="comp-workflow-run-resource" resources={[...rows]} value={value} onValueChange={onValue} onOpenChange={(open) => open && resources.again()} aria-label={label} placeholder="Choose a Resource" searchPlaceholder="Search Resources" />;
  return (
    <Select value={value} onValueChange={onValue}>
      <SelectTrigger aria-label={label}><SelectValue placeholder="Choose a Resource" /></SelectTrigger>
      <SelectContent>{rows.map((one) => <SelectItem key={one.id} value={one.id}>{one.name}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** The field for a value of this kind. */
export function ValueInput({ typed, resources, wrong, onText, onEnter }: { typed: TypedValue; resources: Resources; wrong: string; onText(text: string): void; onEnter?(): void }) {
  const label = `$${typed.name}`;
  if (typed.kind === "resource") return <ResourcePicker resources={resources} value={typed.text} label={label} onValue={onText} />;
  if (typed.kind === "yesno") {
    return (
      <Select value={typed.text} onValueChange={onText}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="yes">Yes</SelectItem><SelectItem value="no">No</SelectItem></SelectContent>
      </Select>
    );
  }
  return (
    <Input
      aria-label={label} aria-invalid={wrong !== ""} value={typed.text} placeholder={typed.kind === "other" ? '["a", "b"]' : ""} inputMode={typed.kind === "number" ? "decimal" : undefined}
      onChange={(event) => onText(event.target.value)} onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && onEnter?.()}
    />
  );
}

export interface ValueFieldsProps {
  values: readonly TypedValue[];
  onValues(values: TypedValue[]): void;
  /** The names the workflow needs: they stay. */
  wanted: readonly string[];
  /** The names it sets itself. */
  own: ReadonlySet<string>;
  resources: Resources;
  /** Everything that is wrong is said, also of fields nobody was in yet. */
  isChecked: boolean;
}

/** The values of a saved run, with their names and kinds. */
export function ValueFields({ values, onValues, wanted, own, resources, isChecked }: ValueFieldsProps) {
  const change = (at: number, next: TypedValue) => onValues(values.map((one, index) => (index === at ? next : one)));
  return (
    <>
      {values.map((typed, at) => {
        // The first with this name: another one that is being named like it keeps its field.
        const isWanted = wanted.includes(typed.name) && values.findIndex((one) => one.name === typed.name) === at;
        const wrong = isChecked || typed.text !== "" ? wrongWith(typed, values) : "";
        return (
          <div key={isWanted ? typed.name : `own ${at}`} className="comp-workflow-run-value">
            <div className="comp-workflow-run-value__name">
              {isWanted ? <span className="comp-workflow-run-value__chip" title={`$${typed.name}`}>${typed.name}</span>
                : <Input aria-label="Name of the value" placeholder="name" value={typed.name} onChange={(event) => change(at, { ...typed, name: event.target.value.replace(/^\$/, "").trim() })} />}
              <div className="comp-workflow-run-value__kind">
                <Select value={typed.kind} onValueChange={(kind) => change(at, withKind(typed, kind as ValueKind))}>
                  <SelectTrigger aria-label={`Kind of $${typed.name}`}><SelectValue /></SelectTrigger>
                  <SelectContent>{KINDS.map(({ kind, label }) => <SelectItem key={kind} value={kind}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="comp-workflow-run-value__field">
              <ValueInput typed={typed} resources={resources} wrong={wrong} onText={(text) => change(at, { ...typed, text })} />
              {wrong ? <span className="comp-workflow-run-value__wrong">{wrong}</span>
                : own.has(typed.name) && <span className="comp-workflow-run-value__note">The workflow sets ${typed.name} itself, so this counts only until then.</span>}
            </div>
            {!isWanted && <button type="button" className="comp-workflow-run-button" title="Leave this value out" aria-label={`Leave $${typed.name} out`} onClick={() => onValues(values.filter((_, index) => index !== at))}><Icon name="X" /></button>}
          </div>
        );
      })}
    </>
  );
}

/** Values to read only. */
export function ValueChips({ values, resources }: { values: readonly RunValue[]; resources: Resources }) {
  const id = useId();
  if (values.length === 0) return null;
  return (
    <ul className="comp-workflow-run-chips">
      {values.map((one) => {
        const words = valueWords(one, resources.nameOf);
        return <li key={`${id} ${one.name}`} title={`$${one.name}: ${words}`}><span className="comp-workflow-run-value__chip">${one.name}</span><span className="comp-workflow-run-cut">{words}</span></li>;
      })}
    </ul>
  );
}
