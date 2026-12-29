/**
 * The value list of the panel. It looks for the field with the cursor by itself, so the panel needs one
 * line for it: `<ListBelow editor={editor} ctx={ctx} where="panel" />`, as the last thing in the element
 * around its scrolling part. That element needs a position. It follows when the panel is scrolled.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import { CLOSE } from "./place.ts";
import type { Box, Size } from "./place.ts";
import { ValueList } from "./ValueList.tsx";

interface Seen { anchor: Box; bounds: Size }

const isSameSeen = (a: Seen | null, b: Seen | null): boolean => JSON.stringify(a) === JSON.stringify(b);

export function ListBelow({ editor, ctx, where }: { editor: CanvasEditor; ctx: Ctx; where: "card" | "panel" }) {
  const { typing } = useEditor(editor);
  const mark = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState<Seen | null>(null);
  const isOpen = typing?.where === where;

  const measure = () => {
    const around = mark.current?.offsetParent;
    const input = around?.querySelector(`textarea[data-wf-typing][data-wf-in="${where}"]`);
    const field = input?.closest(".wf-value-box") ?? input?.closest(".wf-value-input");
    if (!around || !field) return setSeen(null);
    const [out, box] = [around.getBoundingClientRect(), field.getBoundingClientRect()];
    const next = { anchor: { x: box.left - out.left - around.clientLeft, y: box.top - out.top - around.clientTop, w: box.width, h: box.height }, bounds: { w: around.clientWidth, h: around.clientHeight } };
    setSeen((now) => (isSameSeen(now, next) ? now : next));
  };
  // After every letter: the field may have become higher, or a line below another one may have come or gone.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const around = mark.current?.offsetParent;
    if (!around || !isOpen) return;
    const watch = new ResizeObserver(measure);
    watch.observe(around);
    around.addEventListener("scroll", measure, true);
    return () => {
      watch.disconnect();
      around.removeEventListener("scroll", measure, true);
    };
  }, [isOpen, where]);

  return (
    <>
      <span ref={mark} className="wf-value-mark" />
      {isOpen && seen && <ValueList editor={editor} ctx={ctx} anchor={seen.anchor} bounds={seen.bounds} gap={where === "panel" ? CLOSE : undefined} />}
    </>
  );
}
