import { useEffect, useRef, useState } from "react";
import { Button, Input, useConfirm, useToast } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { Plus, Send } from "lucide-react";
import { messageOf, type AgentRow, type Api } from "../api.js";
import { clockWords } from "../lib/run/words.ts";
import type { Agents } from "../lib/use-agents.js";
import { AgentFace, programName } from "./AgentFace.js";
import { ConnectAgent } from "./ConnectAgent.js";

export const STATES: Record<AgentRow["state"], string> = { ready: "Ready", later: "Answers when its turn ends", off: "Not connected" };
export const AgentState = ({ state }: { state: AgentRow["state"] }) => <span className={`comp-workflow-agents__state comp-workflow-agents__state--${state}`}>{STATES[state]}</span>;

const LOOK_MS = 2_000;

export interface AgentsListProps { ctx: AppletCtx; methods: Api; agents: Agents; /** Beside the editor there is less room. */ isNarrow?: boolean; /** Begins with the window that connects one. */ isConnecting?: boolean }

/** Who answers the questions of these workflows. The same list stands in the editor and on a page of its own. */
export function AgentsList({ ctx, methods, agents, isNarrow = false, isConnecting: isAsked = false }: AgentsListProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const [isConnecting, setConnecting] = useState(isAsked);
  // An agent is about to appear, or goes away.
  const { again } = agents;
  useEffect(() => {
    const timer = setInterval(() => void again(), LOOK_MS);
    return () => clearInterval(timer);
  }, [again]);
  const allowed = agents.agents.filter((agent) => agent.isAllowed);
  const waiting = agents.agents.length - allowed.length;
  const act = async (what: () => Promise<unknown>) => {
    try {
      await what();
      await agents.again();
      return true;
    } catch (failed) {
      toast({ title: "Not done", message: messageOf(failed), severity: "error" });
      return false;
    }
  };
  const remove = async (agent: AgentRow) => {
    const yes = await confirm({ title: `Remove “${agent.name}”?`, description: "It gets no questions any more. Steps that ask for this name wait until another agent has it.", confirmLabel: "Remove", variant: "danger", kind: "workflow.agent.remove" });
    if (yes) await act(() => methods.removeAgent(agent.connectionId));
  };
  const rename = async (agent: AgentRow, name: string) => {
    const other = agents.agents.find((one) => one.name === name && one.connectionId !== agent.connectionId);
    if (!other) return act(() => methods.changeAgent(agent.connectionId, { name }));
    const yes = await confirm({ title: `Give the name “${name}” to this agent?`, description: "The agent that has the name now is removed. Steps that ask for the name ask this one from now on.", confirmLabel: "Give the name", kind: "workflow.agent.takeOver" });
    return yes && act(() => methods.changeAgent(agent.connectionId, { name, takeOver: true }));
  };
  return (
    <div className={`comp-workflow-agents${isNarrow ? " comp-workflow-agents--narrow" : ""}`}>
      {agents.error && <p className="comp-workflow-agents__none" role="alert">The agents could not be read: {agents.error}</p>}
      {allowed.length === 0 && !agents.error && <p className="comp-workflow-agents__none">No agent answers questions here yet.</p>}
      {allowed.map((agent) => (
        <OneAgent key={agent.connectionId} ctx={ctx} methods={methods} agent={agent} onRename={(name) => rename(agent, name)} onRemove={() => void remove(agent)} />
      ))}
      <Button variant="outline" className="comp-workflow-agents__add" onClick={() => setConnecting(true)}><Plus /> Connect an agent{waiting > 0 && ` (${waiting})`}</Button>
      {isConnecting && <ConnectAgent ctx={ctx} agents={agents} onConnect={(agent) => act(() => methods.changeAgent(agent.connectionId, { isAllowed: true }))} onTake={(agent) => act(() => methods.takeAgent(agent))} onRefuse={(agent) => act(() => methods.removeAgent(agent.connectionId))} onClose={() => setConnecting(false)} />}
    </div>
  );
}

function OneAgent({ ctx, methods, agent, onRename, onRemove }: { ctx: AppletCtx; methods: Api; agent: AgentRow; onRename: (name: string) => Promise<boolean>; onRemove: () => void }) {
  const [name, setName] = useState<string | null>(null);
  const rename = async () => {
    const wanted = name?.trim() ?? "";
    if (wanted === "" || wanted === agent.name || (await onRename(wanted))) setName(null);
  };
  return (
    <div className="comp-workflow-agents__one" data-rp-id={agent.connectionId} data-rp-type="workflow.agent" data-rp-label={agent.name} data-rp-source={ctx.resourceId}>
      <AgentFace ctx={ctx} connectionId={agent.connectionId} name={agent.name} size={32} />
      <div className="comp-workflow-agents__who">
        {name === null ? <b>{agent.name}</b> : (
          <Input
            autoFocus aria-label="Name in your workflows" value={name} maxLength={60}
            onChange={(event) => setName(event.target.value)} onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) void rename();
              if (event.key === "Escape") setName(null);
            }}
          />
        )}
        <span>{programName(agent.program)}{agent.title && agent.title !== agent.name ? ` · ${agent.title}` : ""}</span>
      </div>
      <AgentState state={agent.state} />
      <div className="comp-workflow-agents__buttons">
        <Test methods={methods} agent={agent} />
        <Button variant="ghost" onClick={() => setName(agent.name)}>Rename</Button>
        <Button variant="ghost" onClick={onRemove}>Remove</Button>
      </div>
    </div>
  );
}

/** Asks something small, to see that a question arrives and an answer comes back. */
function Test({ methods, agent }: { methods: Api; agent: AgentRow }) {
  const [said, setSaid] = useState("");
  const asked = useRef<string | null>(null);
  const take = () => {
    if (asked.current) void methods.dropQuestion(asked.current).catch(() => undefined);
    asked.current = null;
  };
  // Whoever leaves the page still wants the answer: it stands among the last questions then. The backend clears what nobody answers.
  useEffect(() => () => void (asked.current = null), []);
  const test = async () => {
    const id = `test-${crypto.randomUUID()}`;
    const from = Date.now();
    asked.current = id;
    setSaid("Asking …");
    try {
      const state = await methods.askAgent({ id, agent: agent.name, workflow: "Test", text: "Can you read this? This is only a test.", format: "boolean" });
      if (state !== "sent") return setSaid("Not reached");
      setSaid("Waiting …");
      while (asked.current === id) {
        await new Promise((done) => setTimeout(done, 1_500));
        if (asked.current === id && Object.hasOwn(await methods.answers([id]), id)) {
          asked.current = null;
          setSaid(`Answered in ${Math.round((Date.now() - from) / 1000)} s`);
        }
      }
    } catch (failed) {
      setSaid(messageOf(failed));
      if (asked.current === id) take();
    }
  };
  const isBusy = said.endsWith("…");
  return (
    <>
      <span className="comp-workflow-agents__said" role="status">{said}</span>
      <Button variant="outline" onClick={() => (isBusy ? (take(), setSaid("")) : void test())}><Send /> {isBusy ? "Cancel" : "Test"}</Button>
    </>
  );
}

/** The page of the sidebar's "Agents": the list, and what was asked last. */
export function AgentsView(props: AgentsListProps) {
  const { agents: { questions }, ctx } = props;
  return (
    <section className="comp-workflow-approvals" aria-label="Agents">
      <h2 className="comp-workflow-approvals__title">Agents</h2>
      <p className="comp-workflow-approvals__none">They answer the questions of these workflows.</p>
      <div className="comp-workflow-approvals__card"><AgentsList {...props} /></div>
      {questions.length > 0 && <h2 className="comp-workflow-approvals__title comp-workflow-asked__title">Last questions</h2>}
      {questions.map((one) => (
        <div key={one.id} className="comp-workflow-asked" data-rp-id={one.id} data-rp-type="workflow.question" data-rp-label={one.text.slice(0, 200)} data-rp-source={ctx.resourceId}>
          <span>{clockWords(one.at)}</span>
          <AgentFace ctx={ctx} connectionId={one.connectionId} name={one.name} size={20} />
          <span className="comp-workflow-asked__text" title={one.text}>{one.text}</span>
          <b title={one.answer}>{one.answer}</b>
          <span>{Math.max(0, Math.round((one.answeredAt - one.at) / 1000))} s, {one.workflow}</span>
        </div>
      ))}
    </section>
  );
}
