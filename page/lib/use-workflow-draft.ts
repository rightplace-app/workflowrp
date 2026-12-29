import { useCallback, useEffect, useRef, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { isNotFound, messageOf, type Api, type Workflow } from "../api.js";
import { isFromTab, listenToWindows, willSave } from "./saved-here.ts";

const SAVE_AFTER_MS = 800;
const FIELDS = ["name", "description", "script"] as const;
type Edit = Partial<Pick<Workflow, (typeof FIELDS)[number]>>;

/** Edits a closed editor could not save, by Resource and workflow; shown again when it is opened. */
const held = new Map<string, Edit>();

export type SaveState = "saved" | "unsaved" | "saving" | "failed";

export interface WorkflowDraft {
  /** What the person sees: the stored workflow with the edits not saved yet. */
  shown: Workflow | null;
  state: SaveState;
  error: string;
  missing: boolean;
  /** The script was changed elsewhere while this page has an unsaved one. */
  conflict: boolean;
  /** Goes up with every script of somebody else that is shown. While it stays, the script comes from this page. */
  revision: number;
  /** Who wrote the one that came last: this app in another tab, or somebody else. */
  from: "tab" | "elsewhere";
  /** `seen`: the revision the change was made on. When somebody else's script came in between, the person is asked. */
  edit(edit: Edit, seen?: number): void;
  /** Saves what is waiting now. */
  flush(): Promise<void>;
  keepMine(): void;
  useTheirs(): void;
}

/**
 * One open workflow. Edits are saved a moment after typing stops. Saves and
 * reads run one after another, so a read never undoes a save, and a change
 * made elsewhere (an agent, another tab) never overwrites unsaved text.
 */
export function useWorkflowDraft(ctx: AppletCtx, methods: Api, id: string): WorkflowDraft {
  const [shown, setShown] = useState<Workflow | null>(null);
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [conflict, setConflictState] = useState(false);
  const [taking, setTaking] = useState<{ revision: number; from: WorkflowDraft["from"] }>({ revision: 0, from: "elsewhere" });
  const stored = useRef<Workflow | null>(null);
  const pending = useRef<Edit>({});
  const conflicted = useRef(false);
  const taken = useRef(0);
  /** Only to tell this tab from another one. */
  const [me] = useState(() => ({}));
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const key = `${ctx.resourceId ?? ""}/${id}`;

  const hasPending = () => Object.keys(pending.current).length > 0;
  const setConflict = useCallback((on: boolean) => {
    conflicted.current = on;
    setConflictState(on);
  }, []);
  const takeOver = useCallback((script: string) => {
    taken.current += 1;
    setTaking({ revision: taken.current, from: isFromTab(key, script, me) ? "tab" : "elsewhere" });
  }, [key, me]);

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    chain.current = chain.current.then(async () => {
      if (conflicted.current || !hasPending()) return;
      const patch = { ...pending.current };
      pending.current = {};
      if (patch.name !== undefined && !patch.name.trim()) delete patch.name; // never sent empty
      if (Object.keys(patch).length === 0) {
        setState("saved");
        return;
      }
      setState("saving");
      try {
        if (patch.script !== undefined) willSave(key, patch.script, me);
        const saved = await methods.update(id, patch);
        stored.current = saved;
        // The text stays as typed: only what the save decided is taken over.
        setShown((now) => now && { ...now, icon: saved.icon, updatedAt: saved.updatedAt });
        setError("");
        setState(hasPending() ? "unsaved" : "saved");
      } catch (failed) {
        pending.current = { ...patch, ...pending.current };
        if (isNotFound(failed)) setMissing(true);
        setError(messageOf(failed));
        setState("failed");
      }
    });
    return chain.current;
  }, [methods, id, key, me]);

  const edit = useCallback(
    (change: Edit, seen?: number) => {
      if (!stored.current) return;
      if (change.script !== undefined && seen !== undefined && seen !== taken.current) setConflict(true);
      pending.current = { ...pending.current, ...change };
      setShown((now) => now && { ...now, ...change });
      setState("unsaved");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
    },
    [flush, setConflict],
  );

  useEffect(() => {
    let live = true;
    listenToWindows();
    const read = () => {
      chain.current = chain.current.then(async () => {
        if (!live) return;
        try {
          const next = await methods.get(id);
          if (!live) return;
          const before = stored.current;
          stored.current = next;
          setMissing(false);
          if (!before) {
            const kept = held.get(key);
            held.delete(key);
            if (kept) {
              pending.current = kept;
              setState("unsaved");
              if (kept.script !== undefined && kept.script !== next.script) setConflict(true);
            }
            setShown({ ...next, ...pending.current });
            return;
          }
          const mine = pending.current;
          if (next.script !== before.script) {
            if (mine.script === undefined) takeOver(next.script);
            else if (next.script !== mine.script) setConflict(true);
          }
          setShown((now) => {
            if (!now) return { ...next, ...mine };
            const merged: Workflow = { ...next, name: now.name, description: now.description, script: now.script };
            for (const field of FIELDS) if (mine[field] === undefined && next[field] !== before[field]) merged[field] = next[field];
            return merged;
          });
        } catch (failed) {
          if (!live) return;
          if (isNotFound(failed)) setMissing(true);
          else if (!stored.current) setError(messageOf(failed));
        }
      });
    };
    read();
    let stop: (() => void) | undefined;
    void Promise.resolve(ctx.sdk.dataChanges?.subscribe(read)).then(
      (off) => {
        if (live) stop = off;
        else off?.();
      },
      (failed) => console.warn("[workflow] changes made elsewhere are not followed:", failed),
    );
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      live = false;
      stop?.();
      document.removeEventListener("visibilitychange", onHide);
      void flush().then(() => {
        if (hasPending()) held.set(key, pending.current);
      });
    };
  }, [ctx, methods, id, key, flush, setConflict, takeOver]);

  const keepMine = useCallback(() => {
    setConflict(false);
    void flush();
  }, [flush, setConflict]);

  const useTheirs = useCallback(() => {
    const { script: _mine, ...rest } = pending.current;
    pending.current = rest;
    setConflict(false);
    setShown((now) => now && stored.current && { ...now, script: stored.current.script });
    takeOver(stored.current?.script ?? "");
    setState(hasPending() ? "unsaved" : "saved");
    void flush();
  }, [flush, setConflict, takeOver]);

  return { shown, state, error, missing, conflict, ...taking, edit, flush, keepMine, useTheirs };
}
