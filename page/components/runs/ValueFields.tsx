import { useId } from "react";
import * as RightPlaceUI from "@rightplace/ui";
import { Checkbox, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "@rightplace/ui";
import type { Ask } from "../../canvas/model/asks.ts";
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

const DATES: Record<string, string> = { date: "date", datetime: "datetime-local" };
const chosenIn = (text: string): unknown[] => {
  try {
    const list: unknown = JSON.parse(text);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

/** The field for a value of this kind. `ask`: what the workflow says of it. */
export function ValueInput({ typed, ask, resources, wrong, onText, onEnter }: { typed: TypedValue; ask?: Ask; resources: Resources; wrong: string; onText(text: string): void; onEnter?(): void }) {
  const label = ask?.label ?? `$${typed.name}`;
  // Left empty, the value counts that the script gives it itself.
  const initial = ask && typed.kind !== "text" && typed.kind !== "other" && ask.initial !== undefined ? String(ask.initial) : "";
  const placeholder = ask?.placeholder || initial || (typed.kind === "other" ? '["a", "b"]' : "");
  if (ask?.kind === "multiselect" && ask.choices.length > 0) {
    const chosen = chosenIn(typed.text);
    return (
      <div className="comp-workflow-run-choices" role="group" aria-label={label}>
        {ask.choices.map((one) => (
          <label key={one}><Checkbox checked={chosen.includes(one)} onCheckedChange={(isOn) => onText(JSON.stringify(ask.choices.filter((other) => (other === one ? isOn === true : chosen.includes(other)))))} />{one}</label>
        ))}
      </div>
    );
  }
  if (ask && typed.kind === "text" && ask.choices.length > 0) {
    return (
      <Select value={typed.text} onValueChange={onText}>
        <SelectTrigger aria-label={label} aria-invalid={wrong !== ""}><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent>{ask.choices.filter((one) => one !== "").map((one) => <SelectItem key={one} value={one}>{one}</SelectItem>)}</SelectContent>
      </Select>
    );
  }
  if (ask?.kind === "multiline" || (ask && typed.kind === "other")) return <Textarea aria-label={label} aria-invalid={wrong !== ""} rows={4} value={typed.text} placeholder={placeholder} onChange={(event) => onText(event.target.value)} />;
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
      aria-label={label} aria-invalid={wrong !== ""} value={typed.text} placeholder={placeholder} type={DATES[ask?.kind ?? ""]} inputMode={typed.kind === "number" ? "decimal" : undefined}
      onChange={(event) => onText(event.target.value)} onKeyDown={(event) => event.key === "Enter" && !event.nativeEvent.isComposing && onEnter?.()}
    />
  );
}

/** One value the workflow asks for: under its own label, with what the script says of it. */
export function AskField({ ask, typed, ...field }: { ask: Ask; typed: TypedValue; resources: Resources; wrong: string; onText(text: string): void; onEnter?(): void }) {
  return (
    <div className="comp-workflow-run-ask">
      <div className="comp-workflow-run-ask__head">
        <b title={`$${ask.name}`}>{ask.label}</b>
        {typed.kind !== "yesno" && <span>{ask.isRequired ? "Required" : "Optional"}</span>}
      </div>
      <ValueInput typed={typed} ask={ask} {...field} />
      {field.wrong && <span className="comp-workflow-run-value__wrong">{field.wrong}</span>}
      {(ask.help || ask.kind === "credential") && <span className="comp-workflow-run-value__note">{ask.help || "Only its name. Never put a password here."}</span>}
    </div>
  );
}

export interface ValueFieldsProps {
  values: readonly TypedValue[];
  onValues(values: TypedValue[]): void;
  /** What the workflow asks for. */
  asks: readonly Ask[];
  /** The names it reads besides, and nobody gives a value: they stay. */
  wanted: readonly string[];
  /** The names it sets itself. */
  own: ReadonlySet<string>;
  resources: Resources;
  /** Everything that is wrong is said, also of fields nobody was in yet. */
  isChecked: boolean;
  onEnter?(): void;
}

/** The values of a saved run, with their names and kinds. */
export function ValueFields({ values, onValues, asks, wanted, own, resources, isChecked, onEnter }: ValueFieldsProps) {
  const change = (at: number, next: TypedValue) => onValues(values.map((one, index) => (index === at ? next : one)));
  return (
    <>
      {values.map((typed, at) => {
        const setText = (text: string) => change(at, { ...typed, text });
        const ask = values.findIndex((one) => one.name === typed.name) === at ? asks.find((one) => one.name === typed.name) : undefined;
        if (ask) return <AskField key={`ask ${ask.name}`} ask={ask} typed={typed} resources={resources} wrong={isChecked || typed.text !== "" ? wrongWith(typed, values, ask) : ""} onText={setText} onEnter={onEnter} />;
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
              <ValueInput typed={typed} resources={resources} wrong={wrong} onText={setText} onEnter={onEnter} />
              {wrong ? <span className="comp-workflow-run-value__wrong">{wrong}</span>
                : own.has(typed.name) ? <span className="comp-workflow-run-value__note">The workflow sets ${typed.name} itself, so this counts only until then.</span>
                : !isWanted && typed.name !== "" && <span className="comp-workflow-run-value__note">The workflow does not ask for ${typed.name}.</span>}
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
