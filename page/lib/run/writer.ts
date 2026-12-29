import { bytesOf, TEXT_MAX_BYTES } from "./frames.ts";

/**
 * Writes lines to the program, one call after the other: a "Stop" must not come to it before the run it is
 * for. Lines that wait meanwhile go together, as many as fit.
 */
export function createWriter(send: (text: string) => Promise<unknown>): (line: string) => Promise<void> {
  const waiting: { line: string; bytes: number; done(): void; failed(error: unknown): void }[] = [];
  let isWriting = false;
  const writeAll = async () => {
    isWriting = true;
    while (waiting.length > 0) {
      let bytes = 0;
      const tooMany = waiting.findIndex((one) => (bytes += one.bytes) > TEXT_MAX_BYTES);
      const now = waiting.splice(0, tooMany < 0 ? waiting.length : Math.max(tooMany, 1));
      try {
        await send(now.map((one) => one.line).join(""));
        for (const one of now) one.done();
      } catch (error) {
        for (const one of now) one.failed(error);
      }
    }
    isWriting = false;
  };
  return (line) => {
    const written = new Promise<void>((done, failed) => waiting.push({ line, bytes: bytesOf(line), done, failed }));
    if (!isWriting) void writeAll();
    return written;
  };
}
