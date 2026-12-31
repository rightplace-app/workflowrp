import { useState } from "react";
import { Button, Modal, useToast } from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { Copy } from "lucide-react";
import { messageOf, type AgentRow } from "../api.js";
import { copyConnectLine } from "../lib/connect-line.js";
import type { Agents } from "../lib/use-agents.js";
import { useFocusBack } from "../lib/use-focus-back.js";
import { AgentFace, programName } from "./AgentFace.js";

/** The agents that offered themselves, and the line that makes one do so. */
export function ConnectAgent({ ctx, agents, onConnect, onRefuse, onClose }: { ctx: AppletCtx; agents: Agents; onConnect: (agent: AgentRow) => Promise<boolean>; onRefuse: (agent: AgentRow) => Promise<boolean>; onClose: () => void }) {
  const toast = useToast();
  const [isCopied, setCopied] = useState(false);
  useFocusBack();
  const offered = agents.agents.filter((agent) => !agent.isAllowed);
  const copy = async () => {
    try {
      await copyConnectLine(ctx);
      setCopied(true);
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" aria-label="Connect an agent">
      <Modal.Header>Connect an agent</Modal.Header>
      <Modal.Body>
        <div className="comp-workflow-connect">
          {offered.length > 0 && <h3>Wants to answer</h3>}
          {offered.map((agent) => (
            <div key={agent.connectionId} className="comp-workflow-connect__one" data-rp-id={agent.connectionId} data-rp-type="workflow.agent" data-rp-label={agent.name} data-rp-source={ctx.resourceId}>
              <AgentFace ctx={ctx} connectionId={agent.connectionId} name={agent.name} />
              <div className="comp-workflow-agents__who"><b>{agent.name}</b><span>{programName(agent.program)}</span></div>
              <Button variant="ghost" onClick={() => void onRefuse(agent)}>Refuse</Button>
              <Button onClick={() => void onConnect(agent).then((isDone) => isDone && onClose())}>Connect</Button>
            </div>
          ))}
          <h3>{offered.length > 0 ? "Another agent" : "Your agent"}</h3>
          <div className="comp-workflow-connect__line">
            <span>{isCopied ? "Paste it into the agent's chat. Then it appears here." : "Paste a line into its chat, and it appears here."}</span>
            <Button variant={isCopied || offered.length > 0 ? "outline" : "default"} onClick={() => void copy()}><Copy /> {isCopied ? "Copied" : "Copy the line"}</Button>
          </div>
        </div>
      </Modal.Body>
    </Modal>
  );
}
