/**
 * Which steps the canvas shows now, for the bar at the edge of the step list. It is read from what stands
 * on the page: the canvas moves many times a second, and must not have to tell anybody each time.
 */

/** Calls `tell` at once and after each change with the ids of the steps in sight, at most once for each picture. */
export function watchSight(canvas: HTMLElement, tell: (ids: ReadonlySet<string>) => void): () => void {
  let frame = 0;
  const look = () => {
    frame = 0;
    const { top, bottom, left, right } = canvas.getBoundingClientRect();
    const ids = new Set<string>();
    for (const element of canvas.querySelectorAll<HTMLElement>("[data-rp-id]")) {
      const box = element.getBoundingClientRect();
      if (box.bottom > top && box.top < bottom && box.right > left && box.left < right) ids.add(element.dataset.rpId!);
    }
    tell(ids);
  };
  const soon = () => {
    if (frame === 0) frame = requestAnimationFrame(look);
  };
  const changes = new MutationObserver(soon);
  changes.observe(canvas, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  const size = new ResizeObserver(soon);
  size.observe(canvas);
  soon();
  return () => {
    cancelAnimationFrame(frame);
    changes.disconnect();
    size.disconnect();
  };
}
