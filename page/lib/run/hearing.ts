/**
 * Takes each piece of the program's output once.
 *
 * RightPlace can hand out every piece several times: when the Workflow tab was closed and opened again, or its
 * page was loaded anew, what listened for the pages before still sends to the new one (Core,
 * `appletPageBridge.ts`, "event.subscribe"). The copies of a piece come right after it, and nothing in them
 * tells a copy from the same text written twice. So they are counted: the page asks the program for something
 * under a name that nobody else uses. As often as the piece with that name comes, so often comes every piece.
 */

/** `mark`: how the names begin that only answers to this page have in them, each of them once. */
export function onceEach(mark: string): (piece: string) => boolean {
  let last: string | null = null;
  let isCounted = false;
  let times = 0;
  let copies = 1;
  return (piece) => {
    if (piece !== last) {
      last = piece;
      times = 1;
      isCounted = piece.includes(mark);
      if (isCounted) copies = 1;
      return true;
    }
    times++;
    if (isCounted) copies = times;
    if (times <= copies) return false;
    // More often than it is handed out: the program wrote the same once more.
    times = 1;
    return true;
  };
}
