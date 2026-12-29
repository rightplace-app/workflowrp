import type { ReactNode } from "react";
import { Icon } from "../Icon.tsx";

/** One line below a field: why it is not saved (red), or what may be wrong with it (amber). */
export function Message({ kind, children }: { kind: "bad" | "warn"; children: ReactNode }) {
  return <div className={`wf-value-message wf-value-message--${kind}`} role="status"><Icon name="TriangleAlert" size={15} /><span>{children}</span></div>;
}
