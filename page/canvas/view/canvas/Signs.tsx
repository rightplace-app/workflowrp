/** The small signs at the edge of a card. What they mean is said when one points at them, and to screen readers with the step. */
import { Icon } from "../Icon.tsx";
import type { Failure } from "./item.ts";
import type { News } from "./signs.ts";

/** Somebody else changed this step. `at`: in the last row of its card, or on its lower or upper edge where that has no free place. */
export function Changed({ news, at }: { news: News | null; at: "row" | "low" | "high" | "small" }) {
  if (!news) return null;
  return <span className={`wf-news wf-news--${at}`} title={news.tip}><Icon name="Bot" size={14} />{at !== "small" && <span className="wf-news__word">{news.word}</span>}</span>;
}

/**
 * One sign in red for all that is wrong: the last run failed here, or a value is not saved. `inside`: what is
 * said when it failed in a step inside. Where the menu stands too, it comes in its place with the pointer.
 */
export function Bad({ failed, inside, unsaved }: Pick<Failure, "failed" | "unsaved"> & { inside?: string }) {
  const words = [unsaved, failed || inside].filter(Boolean).join("\n");
  return words === "" ? null : <span className="wf-fail" title={words}><Icon name={unsaved ? "TriangleAlert" : "CircleX"} size={unsaved ? 15 : 16} /></span>;
}
