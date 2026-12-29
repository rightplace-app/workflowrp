/**
 * Whether a box says the same as before. After every edit all steps are new objects, and the layout makes
 * new boxes. What looks the same must not be drawn again, so what is compared is what one sees.
 */
export function isSameBox(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((one, index) => isSameBox(one, b[index]));
  const [first, second] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(first);
  return keys.length === Object.keys(second).length && keys.every((key) =>
    // Of a step or a way only its id counts: what it says is in the lines of the box.
    key === "step" || key === "way" ? idOf(first[key]) === idOf(second[key]) : isSameBox(first[key], second[key]));
}

const idOf = (thing: unknown): unknown => (typeof thing === "object" && thing !== null ? (thing as { id?: unknown }).id : thing);
