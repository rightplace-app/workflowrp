/**
 * One open workflow between the page and the disk: what is typed is saved a moment later, and what
 * somebody else writes meanwhile (an agent, another tab) is shown. Neither goes over the other without a word:
 *
 * - Nothing is saved over a version that this page has not read. With every save goes which one it has read,
 *   and the backend refuses it when there is another one by now. When that one can not be read, it is said,
 *   and it is tried again.
 * - When both have changed the script, the person is asked.
 * - As soon as the disk says what the page shows, nothing is left to save or to ask.
 *
 * Saves and reads run one after another. Nothing here knows React, so all of it can be tested without a page.
 */
import { isChangedSince, isNotFound, messageOf, type Workflow } from "../api.ts";
import { isFromTab, willSave } from "./saved-here.ts";

export const SAVE_AFTER_MS = 800;
/** After so long a version that could not be read is asked for again, the last of these again and again. */
const READ_AGAIN_MS = [1_000, 3_000, 10_000, 30_000];

const FIELDS = ["name", "description", "script"] as const;
export type Edit = Partial<Pick<Workflow, (typeof FIELDS)[number]>>;
export type SaveState = "saved" | "unsaved" | "saving" | "failed";

export interface DraftState {
  /** What the person sees: the stored workflow with the edits that are not saved yet. */
  shown: Workflow | null;
  state: SaveState;
  /** Why it could not be saved. */
  error: string;
  /** The workflow, or what somebody else wrote into it, could not be read, also not at a second try: why. "" when it could. */
  unread: string;
  /** It was deleted elsewhere. */
  missing: boolean;
  /** The script was changed elsewhere, too. Nothing is saved until the person has said which one counts. */
  conflict: boolean;
  /** Goes up with every script of somebody else that is shown. While it stays, the script comes from this page. */
  revision: number;
  /** Who wrote the one that came last: this app in another tab, or somebody else. */
  from: "tab" | "elsewhere";
  /** The script on which that one was made, when it is not the one that was shown before it. */
  over: string | null;
}

export interface Draft {
  get(): DraftState;
  subscribe(listener: () => void): () => void;
  /** Reads the workflow. Also after `close`, when the page comes back. */
  open(): void;
  /** Saves what is waiting. What can not be saved is there again when the workflow is opened the next time. */
  close(): void;
  /** Something was changed in this Resource, here or elsewhere. */
  heard(): void;
  /** `seen`: the revision the change was made on. When somebody else's script came in between, the person is asked. */
  edit(edit: Edit, seen?: number): void;
  /** Saves what is waiting now. */
  flush(): Promise<void>;
  /** Nothing is typed that is not stored. */
  isSaved(): boolean;
  /** What "Try again" does: reads what could not be read, and saves what could not be saved. */
  again(): void;
  keepMine(): void;
  useTheirs(): void;
}

export interface DraftOptions {
  /** The Resource and the id of the workflow. */
  key: string;
  read(): Promise<Workflow>;
  /** `ifUpdatedAt`: when the version that was read is not the one that is there any more, nothing is written and `isChangedSince` is thrown. */
  write(edit: Edit, ifUpdatedAt: number): Promise<Workflow>;
  /** Runs something later, and gives a way to call it off. Only the tests have another one. */
  later?(run: () => void, ms: number): () => void;
}

/* ------------------------------------------------- what could not be saved */

interface Held { pending: Edit; base: string; error: string }

/** Edits a closed editor could not save, by Resource and workflow. */
const held = new Map<string, Held>();
const heldListeners = new Set<() => void>();
const hold = (key: string, one: Held | null): void => {
  if (one ? false : !held.delete(key)) return;
  if (one) held.set(key, one);
  for (const listener of [...heldListeners]) listener();
};
export const isHeld = (key: string): boolean => held.has(key);
export function onHeld(listener: () => void): () => void {
  heldListeners.add(listener);
  return () => void heldListeners.delete(listener);
}

const inTime = (run: () => void, ms: number): (() => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export function createDraft({ key, read, write, later = inTime }: DraftOptions): Draft {
  /** Only to tell this tab from another one. */
  const me = {};
  const listeners = new Set<() => void>();
  let state: DraftState = { shown: null, state: "saved", error: "", unread: "", missing: false, conflict: false, revision: 0, from: "elsewhere", over: null };

  /** What is on the disk, as far as this page knows. */
  let stored: Workflow | null = null;
  let pending: Edit = {};
  /** What is on its way there. */
  let sending: Edit | null = null;
  /** The stored script on which the one that is not saved was made. */
  let base = "";
  /** The script of somebody else, while the person is asked. */
  let other: string | null = null;
  /** This was sent, and no answer came. It may be on the disk or not. */
  let unanswered: string | null = null;
  /** The disk may say something that this page has not read. */
  let isUnsure = false;
  let whyUnread = "";
  let isOpen = false;

  let chain: Promise<void> = Promise.resolve();
  /** Something was heard during a save: one looks when it is over. */
  let isHeard = false;
  let stopSaving: (() => void) | null = null;
  let stopReading: (() => void) | null = null;
  let tries = 0;

  const set = (change: Partial<DraftState>): void => {
    const next = { ...state, ...change };
    if ((Object.keys(next) as (keyof DraftState)[]).every((name) => Object.is(next[name], state[name]))) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };
  const hasPending = (): boolean => Object.keys(pending).length > 0;
  /** What the disk says when all that is on its way has come there. */
  const willBe = (field: (typeof FIELDS)[number]): string | undefined => sending?.[field] ?? stored?.[field];

  /** What is not saved, in the words of the state. An error stays until something is saved or there is nothing to save. */
  const settle = (change: Partial<DraftState> = {}): void => {
    const error = hasPending() ? (change.error ?? state.error) : "";
    set({ ...change, error, conflict: other !== null, state: sending ? "saving" : !hasPending() ? "saved" : error !== "" ? "failed" : "unsaved" });
  };
  const saveSoon = (): void => {
    stopSaving?.();
    stopSaving = later(() => void flush(), SAVE_AFTER_MS);
  };
  /** Shows the script of somebody else. `over`: the one it was made on. */
  const takeOver = (script: string, over: string | null): Partial<DraftState> =>
    ({ shown: { ...state.shown!, script }, revision: state.revision + 1, from: isFromTab(key, script, me) ? "tab" : "elsewhere", over });

  /** The workflow as it was just read. */
  const take = (next: Workflow): void => {
    const before = stored;
    stored = next;
    isUnsure = false;
    tries = 0;
    stopReading?.();
    stopReading = null;
    const change: Partial<DraftState> = { missing: false, unread: "" };
    if (!before) {
      const kept = held.get(key);
      hold(key, null);
      if (kept) {
        pending = { ...kept.pending };
        base = kept.base;
        change.error = kept.error;
      }
      change.shown = { ...next, ...pending };
    } else {
      const shown = { ...state.shown!, icon: next.icon, updatedAt: next.updatedAt };
      for (const field of ["name", "description"] as const) if (pending[field] === undefined) shown[field] = next[field];
      change.shown = shown;
    }
    for (const field of ["name", "description"] as const) if (pending[field] === next[field]) delete pending[field];

    const { script } = next;
    const mine = change.shown.script;
    // It was written by this page, though nobody said so.
    if (unanswered !== null && script === unanswered) base = script;
    unanswered = null;
    if (script === mine) {
      delete pending.script;
      other = null;
    } else if (pending.script === undefined && other === null) {
      set({ shown: change.shown });
      Object.assign(change, takeOver(script, null));
    } else if (script === base) other = null;
    else {
      other = script;
      pending.script = mine;
    }
    settle(change);
  };

  /** Reads it. False when that was not possible; then it is tried again after a while. */
  const refresh = async (): Promise<boolean> => {
    try {
      take(await read());
      return true;
    } catch (failed) {
      if (isNotFound(failed)) {
        other = null; // Nothing is left to choose between.
        settle({ missing: true, unread: "" });
        return false;
      }
      isUnsure = true;
      whyUnread = messageOf(failed) || "The workflow could not be read";
      // What goes well at the second try is not worth a word.
      if (!stored || tries > 0) settle({ unread: whyUnread });
      stopReading?.();
      stopReading = isOpen ? later(() => void look(), READ_AGAIN_MS[Math.min(tries++, READ_AGAIN_MS.length - 1)]) : null;
      return false;
    }
  };

  const look = (): Promise<void> => {
    chain = chain.then(async () => {
      if (!isOpen) return;
      // A save waited for this. It is no failure any more when it can be read.
      const wasHeldUp = whyUnread !== "" && state.error === whyUnread;
      if (!(await refresh())) return;
      if (wasHeldUp) settle({ error: "" });
      if (hasPending() && other === null && state.error === "") saveSoon();
    });
    return chain;
  };

  const send = async (): Promise<void> => {
    for (let times = 0; times < 3; times++) {
      if (state.missing || other !== null || !hasPending()) return;
      // Something is there that this page has never seen.
      if (isUnsure && !(await refresh())) return settle({ error: whyUnread });
      if (state.missing || other !== null || !hasPending() || (await saveOnce())) return;
    }
    // Somebody else writes all the time.
    saveSoon();
  };
  /** One save. False when there is another version by now than the one that was read: then nothing was written. */
  const saveOnce = async (): Promise<boolean> => {
    const patch = { ...pending };
    if (patch.name !== undefined && !patch.name.trim()) delete patch.name; // never sent empty
    pending = {};
    if (Object.keys(patch).length === 0) return settle(), true;
    const madeOn = base;
    sending = patch;
    isHeard = false;
    settle();
    let error = "";
    let [isGone, isLate] = [false, false];
    try {
      if (patch.script !== undefined) willSave(key, patch.script, me);
      const saved = await write(patch, stored!.updatedAt);
      // The text stays as typed: only what the save decided is taken over.
      stored = patch.script === undefined ? { ...saved, script: stored!.script } : saved;
      if (patch.script !== undefined) base = patch.script;
      else if (saved.script !== stored.script) isHeard = true;
      set({ shown: { ...state.shown!, icon: saved.icon, updatedAt: saved.updatedAt } });
    } catch (failed) {
      pending = { ...patch, ...pending };
      base = madeOn;
      isGone = isNotFound(failed);
      isLate = isChangedSince(failed);
      if (!isGone) isUnsure = true;
      if (!isGone && !isLate) {
        // It may have come there all the same. So one looks.
        unanswered = patch.script ?? null;
        isHeard = true;
      }
      if (!isLate) error = messageOf(failed) || "The workflow could not be saved";
    }
    sending = null;
    settle({ error, ...(isGone ? { missing: true } : {}) });
    if (isHeard && !isGone && !isLate) await refresh();
    return !isLate;
  };
  const flush = (): Promise<void> => {
    stopSaving?.();
    stopSaving = null;
    chain = chain.then(send);
    return chain;
  };

  return {
    get: () => state,
    isSaved: () => !hasPending() && other === null && state.error === "" && !state.missing,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    open() {
      isOpen = true;
      if (stored) hold(key, null);
      void look();
    },
    close() {
      isOpen = false;
      stopReading?.();
      stopReading = null;
      void flush().then(() => {
        if (!isOpen && !state.missing && hasPending()) hold(key, { pending, base, error: state.error });
      });
    },
    heard() {
      if (sending) isHeard = true;
      else void look();
    },
    edit(change, seen) {
      if (!stored || !state.shown) return;
      if (change.script !== undefined && pending.script === undefined && other === null) {
        base = willBe("script")!;
        if (seen !== undefined && seen !== state.revision) other = base;
      }
      pending = { ...pending, ...change };
      // Back to what the disk says: nothing is left to save.
      if (!isUnsure) for (const field of FIELDS) if (pending[field] !== undefined && pending[field] === willBe(field)) {
        delete pending[field];
        if (field === "script") other = null;
      }
      settle({ shown: { ...state.shown, ...change }, error: "" });
      if (hasPending()) saveSoon();
      else stopSaving?.();
    },
    flush,
    again() {
      if (state.missing) return;
      if (hasPending()) void flush();
      else void look();
    },
    keepMine() {
      if (other === null || !stored || !state.shown) return;
      other = null;
      const { script } = state.shown;
      if (script !== stored.script) [pending.script, base] = [script, stored.script];
      settle({ error: "" });
      void flush();
    },
    useTheirs() {
      if (other === null || !stored) return;
      const script = other;
      const over = base;
      other = null;
      delete pending.script;
      // A save of this page is on its way.
      if (script !== stored.script) [pending.script, base] = [script, stored.script];
      settle({ ...takeOver(script, over), error: "" });
      void flush();
    },
  };
}
