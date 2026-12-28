// Stands in for `localStorage`, which an Applet page does not have. Kept in
// memory: it lasts as long as the page is open. What must last longer
// (panel sizes, the view) goes through RobinPathNodes' `onUiStateChange`.
const kept = new Map<string, string>();

export const localStorage = {
  getItem: (key: string): string | null => kept.get(key) ?? null,
  setItem: (key: string, value: string): void => void kept.set(key, value),
};
