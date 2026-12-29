/**
 * What lies above the canvas and belongs to a step: the list of values under a field, and the list of
 * steps beside the card for a new one. It goes with the canvas when that moves, but is never made smaller.
 */
import type { ReactNode } from "react";
import type { Box, Layout } from "../../layout/types.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { ValueAt } from "../../state/types.ts";
import { useEditorValue } from "../../state/use-editor.ts";
import { ValueInput } from "../values/ValueInput.tsx";
import { ValueList } from "../values/ValueList.tsx";
import { AddList, heightOf } from "./AddList.tsx";
import type { Area, Camera, Size } from "./camera.ts";
import { useCamera } from "./camera-store.ts";
import type { CameraStore } from "./camera-store.ts";
import { useDesk } from "./context.ts";
import { fieldIn } from "./field-spot.ts";
import type { FieldSpot } from "./field-spot.ts";

export interface OverProps {
  layout: Layout;
  ctx: Ctx;
  camera: CameraStore;
  window: Size;
}

/** How wide the list of values is. */
const LIST = 304;

const onScreen = ({ x, y, zoom }: Camera, area: Area): Area => ({ x: area.x * zoom + x, y: area.y * zoom + y, w: area.w * zoom, h: area.h * zoom });

/** The list of a field goes out of sight with it. It is kept, for the keys still go through it. */
function Beside({ field, window, children }: { field: Area; window: Size; children: ReactNode }) {
  const isSeen = field.x < window.w && field.x + field.w > 0 && field.y < window.h && field.y + field.h > 0;
  return <div style={isSeen ? undefined : { visibility: "hidden" }}>{children}</div>;
}

export function Over(props: OverProps) {
  const { editor } = useDesk();
  const at = useEditorValue(editor, ({ typing }) => (typing?.where === "card" ? typing.at : null));
  const place = useEditorValue(editor, ({ adding }) => adding?.place ?? null);
  if (at) return <TypingOver {...props} at={at} />;
  return place ? <AddingOver {...props} /> : null;
}

/** The box that shows this value, and where in it. The condition of a way stands on the label of that way. */
export function findField(layout: Layout, at: ValueAt, text: string, measure: Parameters<typeof fieldIn>[3]): { box: Box; spot: FieldSpot } | null {
  const own = layout.boxOf(at.step);
  const spot = own && fieldIn(own, at, text, measure);
  if (own && spot) return { box: own, spot };
  for (const box of layout.boxes) {
    if (box.kind !== "way" || box.step?.id !== at.step) continue;
    const onLabel = fieldIn(box, at, text, measure);
    if (onLabel) return { box, spot: onLabel };
  }
  return null;
}

function TypingOver({ layout, ctx, camera, window, at }: OverProps & { at: ValueAt }) {
  const { editor, measure } = useDesk();
  const now = useCamera(camera);
  const text = useEditorValue(editor, ({ typing }) => typing?.text ?? "");
  const found = findField(layout, at, text, measure);
  if (found) {
    const { box, spot } = found;
    const field = onScreen(now, { x: box.x + 1 + spot.x, y: box.y + 1 + spot.y, w: spot.w, h: 22 });
    // Beside a block, and not over its first steps, when there is room on one side of it.
    const block = box.kind === "frame" ? onScreen(now, { x: box.x, y: box.y + spot.y - 6, w: box.w, h: 34 }) : null;
    const isBeside = block !== null && Math.max(window.w - block.x - block.w, block.x) >= LIST + 20;
    return <Beside field={field} window={window}><ValueList editor={editor} ctx={ctx} anchor={isBeside ? block : field} bounds={window} beside={isBeside} gap={5} /></Beside>;
  }
  // The card does not show this value, for example the title of a step that has none yet: a field of its own, below the words.
  const box = layout.boxOf(at.step);
  if (!box) return null;
  const { x, y, w } = onScreen(now, { x: box.x + 34, y: box.y + (box.kind === "frame" ? box.head : box.h) + 4, w: 236, h: 36 });
  const wide = Math.max(w, 200);
  return (
    <>
      <div className="wf-loose" style={{ left: x, top: y, width: wide }}>
        <ValueInput editor={editor} ctx={ctx} at={at} where="card" />
      </div>
      <Beside field={{ x, y, w: wide, h: 36 }} window={window}><ValueList editor={editor} ctx={ctx} anchor={{ x, y, w: wide, h: 36 }} bounds={window} /></Beside>
    </>
  );
}

/** Under the last card and the list of steps below it. The list may be closed: then its room stays, so nothing jumps. */
export function Under({ layout, camera, children }: { layout: Layout; camera: CameraStore; children: ReactNode }) {
  const { x, y, zoom } = useCamera(camera);
  return <div className="wf-under" style={{ left: x + (layout.width / 2) * zoom, top: y + layout.height * zoom + 8 + heightOf(Infinity, true) + 22 }}>{children}</div>;
}

function AddingOver({ layout, ctx, camera, window }: OverProps) {
  const { editor } = useDesk();
  const now = useCamera(camera);
  const box = layout.boxes.find((one) => one.kind === "write");
  // In an empty workflow there is nothing below the card that the list could hide.
  const isFirst = layout.boxes.length === 2;
  if (!box) return null;
  const card = onScreen(now, box);
  return <Beside field={card} window={window}><AddList editor={editor} ctx={ctx} anchor={card} bounds={window} below={isFirst} /></Beside>;
}

