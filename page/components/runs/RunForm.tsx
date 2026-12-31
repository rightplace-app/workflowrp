import { useEffect, useRef, useState } from "react";
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rightplace/ui";
import { messageOf, type Api, type WorkflowRow } from "../../api.js";
import { Icon } from "../../canvas/view/Icon.tsx";
import { fieldsFor, ownOf, typedOf, valueOf, wantedOf, wrongWith, type SavedRun, type TypedValue } from "../../lib/saved-runs.ts";
import { NAME_MAX } from "../DetailsModal.js";
import type { Resources } from "./use-resources.js";
import { readWorkflow } from "./use-runs.js";
import { ValueFields } from "./ValueFields.js";

const NOTHING: ReadonlySet<string> = new Set();

/** A new saved run, or one to change. `onDone`: it is saved, and with `isRun` it should begin. */
export function RunForm({ methods, rows, resources, run, isGoing = false, workflow: first, onDone, onClose }: {
  methods: Api;
  rows: readonly WorkflowRow[];
  resources: Resources;
  run?: SavedRun;
  /** It runs or waits now: until then it stays one of this workflow. */
  isGoing?: boolean;
  /** For a new one: the workflow it is made from. */
  workflow?: string | null;
  onDone(run: SavedRun, isRun: boolean): Promise<void>;
  onClose(): void;
}) {
  const [workflow, setWorkflow] = useState(run?.workflow ?? first ?? rows[0]?.id ?? "");
  const [name, setName] = useState(run?.name ?? "");
  const [values, setValues] = useState<TypedValue[]>(() => run?.values.map(typedOf) ?? []);
  const [script, setScript] = useState<{ wanted: readonly string[]; own: ReadonlySet<string> } | null>(null);
  const [isChecked, setChecked] = useState(false);
  const [isBusy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const asked = useRef<readonly string[]>([]);
  const now = useRef("");
  now.current = workflow;
  useEffect(() => {
    if (!workflow) return;
    setScript(null);
    setError("");
    readWorkflow(methods, workflow).then((read) => {
      if (now.current !== workflow) return;
      const wanted = wantedOf(read);
      setScript({ wanted, own: ownOf(read) });
      // Those the workflow before needed and nobody filled in go with it.
      const before = asked.current;
      asked.current = wanted;
      setValues((had) => fieldsFor(wanted, had.filter((one) => one.text !== "" || !before.includes(one.name) || wanted.includes(one.name))));
    }, (failed: unknown) => now.current === workflow && setError(messageOf(failed)));
  }, [methods, workflow]);
  const title = rows.find((row) => row.id === workflow)?.name ?? "";

  const save = async (isRun: boolean) => {
    if (isBusy || !script) return;
    setChecked(true);
    if (values.some((one) => wrongWith(one, values) !== "")) return;
    setBusy(true);
    setError("");
    try {
      const saved = await methods.saveRun({ ...(run ? { id: run.id } : {}), name: name.trim() || title, workflow, values: values.map(valueOf) });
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
            <Select value={workflow} onValueChange={setWorkflow} disabled={isGoing}>
              <SelectTrigger aria-label="Workflow"><SelectValue placeholder="Choose a workflow" /></SelectTrigger>
              <SelectContent>{rows.map((row) => <SelectItem key={row.id} value={row.id}>{row.name}</SelectItem>)}</SelectContent>
            </Select>
            {isGoing && <p className="comp-workflow-run-form__none">It runs now. Another workflow can be chosen when that is over.</p>}
          </label>
          <label className="comp-workflow-run-form__field">
            <span>Name</span>
            <Input value={name} maxLength={NAME_MAX} placeholder={title} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="comp-workflow-run-form__values">
            <b>Values</b>
            <span>Set at the top when it runs. The workflow itself stays as it is.</span>
          </div>
          {script && values.length === 0 && <p className="comp-workflow-run-form__none">This workflow needs no values. You can still set one: it can be read under its name in the workflow.</p>}
          <ValueFields values={values} onValues={setValues} wanted={script?.wanted ?? []} own={script?.own ?? NOTHING} resources={resources} isChecked={isChecked} />
          <button type="button" className="comp-workflow-run-form__add" onClick={() => setValues([...values, { name: "", kind: "text", text: "" }])}><Icon name="Plus" size={14} />Add a value</button>
          {error && <p className="comp-workflow-run-form__error" role="alert">{error}</p>}
        </div>
      </div>
    </section>
  );
}
