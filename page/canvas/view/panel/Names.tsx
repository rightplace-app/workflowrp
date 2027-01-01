/** Where the names of a step come from, where its result is used, and who calls a function or sends an event. */
import { callersOf, inPart, makersOf, usersOf } from "../../model/names.ts";
import type { Maker } from "../../model/names.ts";
import { findStep, placeOfStep } from "../../model/read.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part, Step } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { GoRow, Pill, Section } from "./Section.tsx";
import { nSteps } from "./shown.ts";

interface Props { editor: CanvasEditor; ctx: Ctx; step: Step }

const MAKERS = 3;
const USERS = 4;

const Rest = ({ count }: { count: number }) => (count > 0 ? <div className="wf-panel__rest">and {nSteps(count)} more</div> : null);

const placeIn = ({ script }: Ctx, id: string): number => findStep(script, id)?.text.from ?? 0;

/** "$order is one item of", "$i is the place in", "$total is made by". */
function howWords(ctx: Ctx, name: string, { id, how }: Maker): string {
  if (how !== "loop") return "is made by";
  const loop = findStep(ctx.script, id);
  if (loop?.kind === "for") return loop.makes[1]?.name === name ? "is the place in" : "is one item of";
  return loop?.kind === "count" ? "is the number of" : "is given by";
}

export function NamesFrom({ editor, ctx, step }: Props) {
  const all = makersOf(ctx.script, step.id);
  if (all.length === 0) return null;
  const here = placeOfStep(ctx.script, step.id)?.part.id;
  // What a function or an event gets has no step. These names stand together in one line.
  const inputs = all.filter(({ by }) => by.every((one) => one.how === "input"));
  const isPart = (id: string) => ctx.script.parts.some((part) => part.kind !== "main" && part.id === id);
  const asked = inputs.filter(({ name, by }) => ctx.script.asks.some((ask) => `$${ask.name}` === name) && !isPart(by[0].id));
  const given = inputs.filter((one) => !asked.includes(one));
  const made = all.filter((one) => !inputs.includes(one));
  const giver = ctx.script.parts.find((one) => one.id === given[0]?.by[0].id);
  return (
    <Section title="Where its names come from">
      {giver && (
        <div className="wf-panel__given">
          {given.map(({ name }) => <Pill key={name} name={name} />)}
          <button type="button" className="wf-link wf-value-quiet" onClick={() => editor.choose(giver.id)}>given to this {giver.kind === "on" ? "event" : "function"}</button>
        </div>
      )}
      {asked.length > 0 && (
        <div className="wf-panel__given">
          {asked.map(({ name }) => <Pill key={name} name={name} />)}
          <button type="button" className="wf-link wf-value-quiet" onClick={() => editor.choose(asked[0].by[0].id)}>asked for before the workflow runs</button>
        </div>
      )}
      {made.map(({ name, by }) => {
        const steps = by.filter((one) => one.how !== "input");
        // The nearest ones, in the order in which they stand in the script.
        const near = steps.slice(0, MAKERS).sort((a, b) => placeIn(ctx, a.id) - placeIn(ctx, b.id));
        return (
          <div key={name} className="wf-panel__name">
            <div className="wf-panel__named"><Pill name={name} /><span className="wf-value-quiet">{howWords(ctx, name, steps[0])}</span></div>
            {near.map((one) => (one.id === step.id
              ? <GoRow key={one.id} editor={editor} ctx={ctx} id={one.id} text={one.when || "this step"} still />
              : <GoRow key={one.id} editor={editor} ctx={ctx} id={one.id} quiet={[inPart(ctx.script, one.id, here), one.when].filter(Boolean).join(", ")} />))}
            <Rest count={steps.length - MAKERS} />
          </div>
        );
      })}
    </Section>
  );
}

export function UsedIn({ editor, ctx, step }: Props) {
  // The item of a loop is read by nearly every step in it. Of a block only the result counts.
  const users = usersOf(ctx.script, step.id).filter(({ id, name }) => id !== step.id && (step.ways.length === 0 || name === step.result?.name));
  const once = users.filter(({ id }, index) => users.findIndex((one) => one.id === id) === index);
  if (once.length === 0) return null;
  const here = placeOfStep(ctx.script, step.id)?.part.id;
  return (
    <Section title="Where its result is used">
      {once.slice(0, USERS).map(({ id, when }) => <GoRow key={id} editor={editor} ctx={ctx} id={id} quiet={[inPart(ctx.script, id, here), when].filter(Boolean).join(", ")} />)}
      <Rest count={once.length - USERS} />
    </Section>
  );
}

export function CalledFrom({ editor, ctx, part }: { editor: CanvasEditor; ctx: Ctx; part: Part }) {
  const callers = callersOf(ctx.script, part);
  const isEvent = part.kind === "on";
  return (
    <Section title={isEvent ? "Sent by" : "Called from"}>
      {callers.slice(0, USERS).map((id) => <GoRow key={id} editor={editor} ctx={ctx} id={id} quiet={inPart(ctx.script, id, part.id)} />)}
      <Rest count={callers.length - USERS} />
      {callers.length === 0 && <div className="wf-value-quiet">{isEvent ? "No step of this workflow sends it." : "Nothing yet. It is offered under “Your functions” when a step is added."}</div>}
    </Section>
  );
}
