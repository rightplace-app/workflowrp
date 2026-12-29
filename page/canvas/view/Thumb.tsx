/**
 * Shows that there is more above or below, and where one is. It lies over the content and takes no room
 * from it, so nothing moves when a list gets longer. It belongs to the element just before it, and it
 * can be pulled. The element around both needs a position.
 */
import { useLayoutEffect, useRef } from "react";
import type { PointerEvent } from "react";

const SMALLEST = 28;
const EDGE = 2;

export function Thumb() {
  const thumb = useRef<HTMLDivElement>(null);
  const pulled = useRef<{ y: number; top: number } | null>(null);
  const scroller = (): HTMLElement => thumb.current!.previousElementSibling as HTMLElement;

  // Written to the page itself: it follows every step of the wheel, and nothing else has to be drawn for it.
  useLayoutEffect(() => {
    const [bar, box] = [thumb.current!, scroller()];
    const place = () => {
      const { clientHeight: seen, scrollHeight: all, scrollTop, offsetTop } = box;
      bar.hidden = all <= seen + EDGE || seen < 2 * SMALLEST;
      if (bar.hidden) return;
      const height = Math.max(SMALLEST, (seen * seen) / all - 2 * EDGE);
      bar.style.height = `${height}px`;
      bar.style.top = `${offsetTop + EDGE + ((seen - height - 2 * EDGE) * scrollTop) / (all - seen)}px`;
    };
    place();
    const watch = new ResizeObserver(place);
    const again = () => {
      watch.disconnect();
      for (const one of [box, ...box.children]) watch.observe(one);
      place();
    };
    again();
    const children = new MutationObserver(again);
    children.observe(box, { childList: true });
    box.addEventListener("scroll", place, { passive: true });
    return () => {
      watch.disconnect();
      children.disconnect();
      box.removeEventListener("scroll", place);
    };
  }, []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // The keys stay with whoever has them.
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    pulled.current = { y: event.clientY, top: scroller().scrollTop };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pulled.current) return;
    const box = scroller();
    const way = box.clientHeight - event.currentTarget.offsetHeight - 2 * EDGE;
    if (way > 0) box.scrollTop = pulled.current.top + ((event.clientY - pulled.current.y) * (box.scrollHeight - box.clientHeight)) / way;
  };
  const end = () => void (pulled.current = null);
  return <div ref={thumb} hidden className="wf-thumb" aria-hidden="true" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end} />;
}
