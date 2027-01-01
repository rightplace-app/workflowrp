import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { createEditor, type CanvasEditor } from "../canvas/state/editor.ts";
import { setEditor, type CanvasViews } from "./canvas-views.js";
import type { EditorView } from "./editor-view.js";
import type { Catalog } from "../canvas/model/catalog.ts";
import { partsOf, partWith, rowFor, type Part } from "./workflow-parts.js";

const KEEP_AFTER_MS = 500;

export interface EditorPlace {
  ctx: AppletCtx;
  /** The workflow that is open, and its script as the page has it. */
  id: string;
  script: string;
  /** Goes up when the script is one that somebody else wrote. */
  revision: number;
  /** Who that was. */
  from: "tab" | "elsewhere";
  /** The script it was made on, when that is not the one that was shown: what the person changed in it is not the work of somebody else. */
  over: string | null;
  /** `seen` is the revision this change was made on. */
  onScript(script: string, seen: number): void;
  /** The part that is shown, by the id of its row in the sidebar. */
  part: string;
  onPart(part: string): void;
  onParts(id: string, parts: Part[], readable: boolean): void;
  view: EditorView;
  onView(change: EditorView): void;
  views: CanvasViews;
  /** All steps there are. */
  catalog: Catalog;
}

/**
 * The one editor of an open workflow, tied to the page around it: the script
 * goes both ways, the sidebar and the editor show the same part, and what is
 * folded, chosen or not finished is kept until the workflow is opened again.
 */
export function useWorkflowEditor(place: EditorPlace): CanvasEditor {
  const { ctx, id, script, revision, from, part, view, views } = place;
  const now = useRef(place);
  now.current = place;
  const seen = useRef(revision);

  const [editor] = useState(() => {
    const { clipboard } = ctx.sdk;
    const made = createEditor({
      script,
      onChange: (text) => now.current.onScript(text, seen.current),
      catalog: place.catalog,
      panel: view.panel ?? true,
      list: view.list ?? false,
      kept: views.of(id)?.editor,
      ...(clipboard ? { clipboard: { read: () => clipboard.read(), write: (text) => clipboard.write(text) } } : {}),
    });
    const first = partWith(made.get().script, part);
    if (first) made.openPart(first.id);
    made.chooseKept(views.of(id)?.editor);
    return made;
  });

  // The tools of the Applets come a moment later, and when one is installed.
  const shown = useRef(place.catalog);
  useEffect(() => {
    if (shown.current === place.catalog) return;
    shown.current = place.catalog;
    editor.setCatalog(place.catalog);
  }, [editor, place.catalog]);

  // Every script the page has, also one that came from here. It is told at once, so that nothing is written on an old one.
  useLayoutEffect(() => {
    const by = seen.current === revision ? "own" : from;
    seen.current = revision;
    editor.receive(script, by, by === "own" ? null : now.current.over);
  }, [editor, script, revision, from]);

  // The sidebar chooses a part. When there is none for the row any more, the row goes back to what is shown.
  useEffect(() => {
    const { script: read, part: shown } = editor.get();
    const wanted = partWith(read, part);
    // When the editor went there itself, it stays as it is: opening a part closes the card for a new step, and a new function has one open.
    if (wanted) wanted.id !== shown && editor.openPart(wanted.id);
    else now.current.onPart(rowFor(read, shown).id);
  }, [editor, part]);

  const told = useRef("");
  const follow = useCallback(() => {
    const { script: read, part: shown } = editor.get();
    const parts = partsOf(read);
    const isReadable = !read.problems.some((problem) => problem.locks);
    const said = JSON.stringify([parts, isReadable]);
    if (said !== told.current) {
      told.current = said;
      now.current.onParts(id, parts, isReadable);
    }
    const row = rowFor(read, shown).id;
    if (row !== now.current.part) now.current.onPart(row);
  }, [editor, id]);

  useEffect(() => {
    let before = editor.get();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keep = () => {
      clearTimeout(timer);
      views.change(setEditor(id, editor.kept()));
    };
    const stop = editor.subscribe(() => {
      const next = editor.get();
      if (next.script !== before.script || next.part !== before.part) follow();
      if (next.panel !== before.panel) now.current.onView({ panel: next.panel });
      if (next.list !== before.list) now.current.onView({ list: next.list });
      if (next.folds !== before.folds || next.chosen !== before.chosen || next.unfinished !== before.unfinished || next.unsaved !== before.unsaved || next.typing !== before.typing || next.adding !== before.adding || next.begun !== before.begun || next.script !== before.script) {
        clearTimeout(timer);
        timer = setTimeout(keep, KEEP_AFTER_MS);
      }
      before = next;
    });
    follow();
    // The page can go away in the middle of a word. The word is kept, and the field stays open.
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      keep();
      void views.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onHide);
      keep();
    };
  }, [editor, id, views, follow]);

  // Leaving the workflow leaves the field, too. This runs before the page saves for the last time.
  useLayoutEffect(() => () => void editor.leave(), [editor]);
  return editor;
}
