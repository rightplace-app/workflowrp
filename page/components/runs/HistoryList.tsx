import { useEffect, useState } from "react";
import type { Past, PastWhole } from "../../lib/run/history.ts";
import type { Run } from "../../lib/run/types.ts";
import { tookWords } from "../../lib/run/words.ts";
import { valueWords } from "../../lib/saved-runs.ts";
import { StateIcon, whenWords } from "./RunOutcome.js";
import type { Resources } from "./use-resources.js";
import type { Runs } from "./use-runs.js";

/** What came of a saved run, the newest first. `undefined` until it is read. */
export function useHistory({ history, ended, last }: Runs, saved: string): readonly Past[] | undefined {
  const [found, setFound] = useState<readonly Past[] | undefined>(undefined);
  const newest = last.get(saved)?.id;
  useEffect(() => {
    let isLive = true;
    history.of(saved).then((all) => isLive && setFound(all), () => isLive && setFound((now) => now ?? []));
    return () => void (isLive = false);
  }, [history, saved, ended, newest]);
  return found;
}

/** The chosen one with its log. `whole` is `null` when it can not be read. `isOld`: it is still the one before, and nothing may be done with it. */
export function useWhole({ history }: Runs, id: string | null): { whole: PastWhole | null; isOld: boolean } | null {
  const [found, setFound] = useState<{ id: string; whole: PastWhole | null } | null>(null);
  useEffect(() => {
    if (id === null) return setFound(null);
    let isLive = true;
    history.whole(id).then((whole) => isLive && setFound({ id, whole }), () => isLive && setFound({ id, whole: null }));
    return () => void (isLive = false);
  }, [history, id]);
  // Until it is read, the one before stays: an empty place would flash.
  return id === null || !found ? null : { whole: found.whole, isOld: found.id !== id };
}

/** `live`: the run that goes on, or that ended just now and is not read from the history yet. */
export function HistoryList({ all: stored, live = null, chosen, resources, isNarrow = false, onChoose }: { all: readonly Past[] | undefined; live?: Run | null; chosen: string | null; resources: Resources; isNarrow?: boolean; onChoose(id: string): void }) {
  const isNew = live !== null && live.state !== "refused" && stored !== undefined && !stored.some((past) => past.id === live.id);
  const all = isNew ? [{ ...live, saved: "", values: live.values ?? [] }, ...stored] : stored;
  if (!all) return <div className="comp-workflow-skeleton__bar" aria-label="Loading" />;
  if (all.length === 0) return <p className="comp-workflow-run-form__none">It has not run on this computer yet.</p>;
  return (
    <ul className="comp-workflow-run-history">
      {all.map((past) => (
        <li key={past.id}>
          <button type="button" className={`comp-workflow-run-history__one${past.id === chosen ? " comp-workflow-run-history__one--on" : ""}`} aria-current={past.id === chosen} data-rp-id={past.id} data-rp-type="workflow.run" data-rp-label={whenWords(past.startedAt)} onClick={() => onChoose(past.id)}>
            <StateIcon state={past.state} />
            <span className="comp-workflow-run-history__when">{whenWords(past.startedAt)}</span>
            {!isNarrow && <span className="comp-workflow-run-cut">{past.values.map((one) => valueWords(one, resources.nameOf)).join(", ")}</span>}
            <span className="comp-workflow-runs__space" />
            {!isNarrow && past.by === "widget" && <span className="comp-workflow-run-quiet">Widget</span>}
            <span className="comp-workflow-run-quiet">{past.endedAt === null ? "" : tookWords(past.endedAt - past.startedAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
