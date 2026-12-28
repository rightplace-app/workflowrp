import { useState } from "react";
import { Button, Input, Modal } from "@rightplace/ui";
import { messageOf } from "../api.js";

export const NAME_MAX = 120;

/** Asks for a workflow's name, for New and Rename. `onSubmit` closes it when it succeeds. */
export function NameModal({ title, action, initial = "", onSubmit, onClose }: { title: string; action: string; initial?: string; onSubmit: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit(name.trim());
    } catch (failed) {
      setError(messageOf(failed));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" aria-label={title}>
      <Modal.Header>{title}</Modal.Header>
      <Modal.Body>
        <label className="comp-workflow-name-modal__field">
          <span>Name</span>
          <Input
            autoFocus
            className="comp-workflow-name-modal__input"
            value={name}
            maxLength={NAME_MAX}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) void submit();
            }}
          />
        </label>
        {error && <p className="comp-workflow-name-modal__error" role="alert">{error}</p>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline" size="lg" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button size="lg" className="flex-1" disabled={!name.trim() || busy} onClick={() => void submit()}>{action}</Button>
      </Modal.Footer>
    </Modal>
  );
}
