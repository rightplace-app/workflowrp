import { useState } from "react";
import { Button, Input, Modal, Textarea } from "@rightplace/ui";
import { messageOf } from "../api.js";
import { useFocusBack } from "../lib/use-focus-back.js";

export const NAME_MAX = 120;
const DESCRIPTION_MAX = 2000;

export interface Details {
  name: string;
  description: string;
}

/** Asks for a workflow's name and description, for New and Details. `onSubmit` closes it when it succeeds. */
export function DetailsModal({ title, action, initial, onSubmit, onClose }: { title: string; action: string; initial?: Details; onSubmit: (details: Details) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useFocusBack();
  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit({ name: name.trim(), description });
    } catch (failed) {
      setError(messageOf(failed));
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" aria-label={title}>
      <Modal.Header>{title}</Modal.Header>
      <Modal.Body>
        <div className="comp-workflow-details-modal__fields">
          <label className="comp-workflow-details-modal__field">
            <span>Name</span>
            <Input
              autoFocus
              className="comp-workflow-details-modal__name"
              value={name}
              maxLength={NAME_MAX}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) void submit();
              }}
            />
          </label>
          <label className="comp-workflow-details-modal__field">
            <span>Description</span>
            <Textarea
              className="comp-workflow-details-modal__description"
              placeholder="What this workflow is for"
              rows={3}
              value={description}
              maxLength={DESCRIPTION_MAX}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
        </div>
        {error && <p className="comp-workflow-details-modal__error" role="alert">{error}</p>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="outline" size="lg" className="flex-1" onClick={onClose}>Cancel</Button>
        <Button size="lg" className="flex-1" disabled={!name.trim() || busy} onClick={() => void submit()}>{action}</Button>
      </Modal.Footer>
    </Modal>
  );
}
