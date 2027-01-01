import { useEffect, useRef, useState } from "react";
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rightplace/ui";
import { messageOf, type Api, type WorkflowRow } from "../../api.js";
import { Icon } from "../../canvas/view/Icon.tsx";
import type { Ask } from "../../canvas/model/asks.ts";
import { fieldsFor, keptOf, ownOf, typedOf, wantedOf, wrongWith, type RunValue, type SavedRun, type TypedValue } from "../../lib/saved-runs.ts";
import { NAME_MAX } from "../DetailsModal.js";
import type { Resources } from "./use-resources.js";
import { readWorkflow } from "./use-runs.js";
import { ValueFields } from "./ValueFields.js";

const NOTHING: ReadonlySet<string> = new Set();

/** A new saved run, or one to change. `onDone`: it is saved, and with `isRun` it should begin. */
export function RunForm({ methods, rows, resources, run, start, workflow: first, onDone, onClose }: {
  methods: Api;
  rows: readonly WorkflowRow[];
  resources: Resources;
  run?: SavedRun;
  /** The values the fields begin with, in place of those of `run`. */
  start?: readonly RunValue[];
  /** For a new one: the workflow it is made from. */
  workflow?: string | null;
  onDone(run: SavedRun, isRun: boolean): Promise<void>;
  onClose(): void;
}) {
  const [workflow, setWorkflow] = useState(run?.workflow ?? first ?? rows[0]?.id ?? "");
  const [name, setName] = useState(run?.name ?? "");
  const [values, setValues] = useState<TypedValue[]>(() => (start ?? run?.values)?.map(typedOf) ?? []);
  const [script, setScript] = useState<{ asks: readonly Ask[]; wanted: readonly string[]; own: ReadonlySet<string> } | null>(null);
  const [isChecked, setChecked] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** What the fields of the workflow before began with, by name. */
  const began = useRef<ReadonlyMap<string, string>>(new Map());
  const now = useRef("");
  now.current = workflow;
  useEffect(() => {
    if (!workflow) return;
    setScript(null);
    setError("");
    readWorkflow(methods, workflow).then((read) => {
      if (now.current !== workflow) return;
      const wanted = wantedOf(read);
      const { asks } = read;
      setScript({ asks, wanted, own: ownOf(read) });
      // What somebody filled in stays where this workflow has the same field. All else goes with the workflow before.
      const before = began.current;
      const names = [...asks.map((ask) => ask.name), ...wanted];
      began.current = new Map(fieldsFor(wanted, [], asks).map((one) => [one.name, one.text]));
      setValues((had) => fieldsFor(wanted, had.filter((one) => !before.has(one.name) || (names.includes(one.name) && before.get(one.name) !== one.text)), asks));
    }, (failed: unknown) => now.current === workflow && setError(messageOf(failed)));
  }, [methods, workflow]);
  const title = rows.find((row) => row.id === workflow)?.name ?? "";

  const askOf = (of: string) => script?.asks.find((ask) => ask.name === of);

  const save = async (isRun: boolean) => {
    if (isBusy || !script) return;
    setChecked(true);
    if (values.some((one) => wrongWith(one, values, askOf(one.name)) !== "")) return;
    setBusy(true);
    setError("");
    try {
      const saved = await methods.saveRun({ ...(run ? { id: run.id } : {}), name: name.trim() || title, ...(run ? {} : { workflow }), values: keptOf(values, script.asks) });
      await onDone(saved, isRun);
    } catch (failed) {
      setError(messageOf(failed));
      setBusy(false);
    }
  };
  return (
    <section className="comp-workflow-runs" aria-label={run ? "Edit the run" : "New run"}>
      <header className="comp-workflow-runs__head">
        <b>{run ? `Edit ${run.name}` : "New run"}</b>
        <span className="comp-workflow-runs__space" />
        <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
        <Button variant="outline" size="sm" disabled={isBusy || !script} onClick={() => void save(false)}>Save</Button>
        <Button size="sm" disabled={isBusy || !script} onClick={() => void save(true)}><Icon name="Play" size={13} />Save and run</Button>
      </header>
      <div className="comp-workflow-runs__scroll">
        <div className="comp-workflow-run-form">
          <label className="comp-workflow-run-form__field">
            <span>Workflow</span>
            <Select value={workflow} onValueChange={setWorkflow} disabled={run !== undefined}>
              <SelectTrigger aria-label="Workflow"><SelectValue placeholder="Choose a workflow" /></SelectTrigger>
              <SelectContent>{rows.map((row) => <SelectItem key={row.id} value={row.id}>{row.name}</SelectItem>)}</SelectContent>
            </Select>
          </label>
          <label className="comp-workflow-run-form__field">
            <span>Name</span>
            <Input value={name} maxLength={NAME_MAX} placeholder={title} onChange={(event) => setName(event.target.value)} />
          </label>
          {values.length > 0 && <div className="comp-workflow-run-form__values"><b>Values</b><span>What this run begins with. The workflow itself stays as it is.</span></div>}
          {script && values.length === 0 && <NoValues />}
          <ValueFields values={values} onValues={setValues} asks={script?.asks ?? []} wanted={script?.wanted ?? []} own={script?.own ?? NOTHING} resources={resources} isChecked={isChecked} />
          {error && <p className="comp-workflow-run-form__error" role="alert">{error}</p>}
        </div>
      </div>
    </section>
  );
}

/** How a workflow gets fields of its own. */
function NoValues() {
  return (
    <div className="comp-workflow-run-form__none">
      <p>This workflow asks for no values. To let it ask, write a line for each at the top of its script:</p>
      <pre className="comp-workflow-run-form__example">{'@type string $email "Email" "" {required: true}\n@type number $count "How many" 3'}</pre>
    </div>
  );
}
