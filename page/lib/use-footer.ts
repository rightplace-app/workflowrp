import { useEffect, useRef } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

export interface FooterItem {
  text: string;
  title?: string;
  tone?: "default" | "muted" | "attention";
  /** The name of a Lucide icon. A RightPlace that does not know it shows the text alone. */
  icon?: string;
  /** Makes the item a button. */
  id?: string;
}

/** This page's part of RightPlace's footer. An older RightPlace, or a browser page, has none. */
export function useFooter(ctx: AppletCtx, label: string, items: FooterItem[], onItem: (id: string) => void): void {
  const said = JSON.stringify({ label: label.slice(0, 80), items });
  const act = useRef(onItem);
  act.current = onItem;

  useEffect(() => {
    void set(ctx, JSON.parse(said));
  }, [ctx, said]);
  useEffect(() => {
    const stop = ctx.sdk.workspaces?.onFooterAction?.(({ id }) => act.current(id));
    return () => {
      stop?.();
      void set(ctx, null);
    };
  }, [ctx]);
}

async function set(ctx: AppletCtx, content: { label: string; items: FooterItem[] } | null): Promise<void> {
  try {
    await ctx.sdk.workspaces?.setFooter?.(content);
  } catch {
    // No footer here: what it says is not needed to work.
  }
}
