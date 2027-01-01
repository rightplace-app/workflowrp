import { useState } from "react";
import { Button, Modal } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { Ask } from "../../canvas/model/asks.ts";
import { Icon } from "../../canvas/view/Icon.tsx";
import { fieldsFor, keptOf, readyOf, titled, typedOf, wrongWith, type RunValue, type TypedValue } from "../../lib/saved-runs.ts";
import { useFocusBack } from "../../lib/use-focus-back.js";
import { useResources } from "./use-resources.js";
import { ValueFields } from "./ValueFields.js";

const NOTHING: ReadonlySet<string> = new Set();

/** What the workflow asks for, before it runs in the editor. `last`: what was filled in the last time. */
export function RunValues({ ctx, name, asks, last, onRun, onClose }: { ctx: AppletCtx; name: string; asks: readonly Ask[]; last: readonly RunValue[]; onRun(values: RunValue[]): void; onClose(): void }) {
  const resources = useResources(ctx);
  const [values, setValues] = useState<TypedValue[]>(() => fieldsFor([], last.filter((one) => asks.some((ask) => ask.name === one.name)).map(typedOf), asks));
  const [isChecked, setChecked] = useState(false);
  useFocusBack();
  const run = () => {
    setChecked(true);
    if (values.some((one) => wrongWith(one, values, asks.find((ask) => ask.name === one.name)) !== "")) return;
    onRun(titled(readyOf(keptOf(values, asks), asks).values, (id) => (resources.all ? resources.nameOf(id) : null)));
  };
  return (
    <Modal open onClose={onClose} size="sm" aria-label={`Run ${name}`}>
      <Modal.Header>{`Run ${name}`}</Modal.Header>
      <Modal.Body>
        <div className="comp-workflow-run-values">
          <ValueFields values={values} onValues={setValues} asks={asks} wanted={[]} own={NOTHING} resources={resources} isChecked={isChecked} onEnter={run} />
        </div>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline" size="lg" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button size="lg" className="flex-1" onClick={run}><Icon name="Play" size={14} />Run</Button>
      </Modal.Footer>
    </Modal>
  );
}
