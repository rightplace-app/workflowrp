import React, { useEffect, useMemo, useState } from "react";
import { VscSearch, VscClose, VscPackage, VscChevronRight } from "react-icons/vsc";
import type { Template, TemplatesProvider } from "./templates";

interface TemplatesBrowseProps {
  /** Host transport — fetches the ready-to-use template list. */
  templatesProvider: TemplatesProvider;
  /** Called when the user clicks a card. The parent slides in the
   *  confirm panel showing template details + inputs form. */
  onSelect: (tpl: Template) => void;
  /** URL of the standalone Templates page so the empty-state can link
   *  out to where modules can be installed. Optional — when missing
   *  the empty state shows generic copy without the link. */
  templatesPageUrl?: string;
}

// Single-source-of-truth for the loading state. The browse pane is a
// modest list — a spinner or skeleton would be heavier than the actual
// payload, so we just show "Loading templates…" text and let the cards
// pop in. Failures fall through to an inline error and a retry link.
type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; templates: Template[] }
  | { kind: "error"; message: string };

/** Card list shown when the Add Node panel's tab strip is on
 *  "Templates". Hides itself entirely when the host didn't wire up a
 *  templatesProvider — that's enforced upstream in AddModePanel; this
 *  component renders unconditionally once mounted. */
export function TemplatesBrowse({
  templatesProvider,
  onSelect,
  templatesPageUrl,
}: TemplatesBrowseProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [query, setQuery] = useState("");
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    templatesProvider
      .listReady()
      .then((tpls) => {
        if (cancelled) return;
        setState({ kind: "ready", templates: Array.isArray(tpls) ? tpls : [] });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const message = e instanceof Error ? e.message : "Failed to load templates";
        setState({ kind: "error", message });
      });
    return () => {
      cancelled = true;
    };
  }, [templatesProvider, reloadTick]);

  const filtered = useMemo(() => {
    if (state.kind !== "ready") return [] as Template[];
    const q = query.trim().toLowerCase();
    if (q === "") return state.templates;
    return state.templates.filter((t) => {
      const title = (t.name || "").toLowerCase();
      const desc = (t.description || "").toLowerCase();
      const cat = (t.category || "").toLowerCase();
      return title.includes(q) || desc.includes(q) || cat.includes(q);
    });
  }, [state, query]);

  return (
    <div className="rp-add-templates">
      <div className="rp-add-templates__search">
        <VscSearch className="rp-add-templates__search-icon" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search templates…"
          className="rp-add-templates__search-input"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            className="rp-add-templates__search-clear"
            onClick={() => setQuery("")}
            aria-label="Clear search"
          >
            <VscClose />
          </button>
        )}
      </div>

      {state.kind === "loading" && (
        <div className="rp-add-templates__status">Loading templates…</div>
      )}

      {state.kind === "error" && (
        <div className="rp-add-templates__status rp-add-templates__status--error">
          {state.message}{" "}
          <button
            type="button"
            className="rp-add-templates__retry"
            onClick={() => setReloadTick((n) => n + 1)}
          >
            Retry
          </button>
        </div>
      )}

      {state.kind === "ready" && filtered.length === 0 && (
        <div className="rp-add-templates__empty">
          {state.templates.length === 0 ? (
            <>
              <p className="rp-add-templates__empty-title">No ready templates yet.</p>
              <p className="rp-add-templates__empty-body">
                Install module dependencies on the{" "}
                {templatesPageUrl ? (
                  <a href={templatesPageUrl} className="rp-add-templates__empty-link">
                    Templates page
                  </a>
                ) : (
                  <strong>Templates page</strong>
                )}{" "}
                to unlock more.
              </p>
            </>
          ) : (
            <p className="rp-add-templates__empty-title">
              No templates match &ldquo;{query}&rdquo;.
            </p>
          )}
        </div>
      )}

      {state.kind === "ready" && filtered.length > 0 && (
        <div className="rp-add-templates__list">
          {filtered.map((tpl) => (
            <TemplateCard key={tpl.id} tpl={tpl} onClick={() => onSelect(tpl)} />
          ))}
        </div>
      )}
    </div>
  );
}

// ── Inline TemplateCard — mirrors the visual of the standalone
//    Templates page's card (`TemplatesPage.tsx:257-437`), but stripped
//    of the per-card "Needs setup" pill and busy-state spinner since
//    every entry shown here is already filtered to ready ones. The
//    whole card is the click target — there's no separate "Use"
//    button, just a passive chip that flips on hover.
function TemplateCard({ tpl, onClick }: { tpl: Template; onClick: () => void }) {
  const title = humanize(tpl.name);
  const desc = previewLine(tpl.description);
  const fullDesc = (tpl.description || "").replace(/\s+/g, " ").trim();

  return (
    <button
      type="button"
      className="rp-tpl-card"
      onClick={onClick}
      title={fullDesc || undefined}
    >
      <div className="rp-tpl-card__meta">
        {tpl.category && <span className="rp-tpl-card__chip">{categoryLabel(tpl.category)}</span>}
        {!!tpl.isOfficial && (
          <span
            className="rp-tpl-card__chip"
            title="Reviewed and maintained by the RobinPath team"
          >
            Official
          </span>
        )}
        {tpl.installs > 0 && (
          <span className="rp-tpl-card__installs">
            {tpl.installs.toLocaleString()}{" "}
            {tpl.installs === 1 ? "install" : "installs"}
          </span>
        )}
      </div>
      <div className="rp-tpl-card__head">
        <span className="rp-tpl-card__icon">
          {tpl.iconUrl ? (
            <img src={tpl.iconUrl} alt="" />
          ) : (
            <VscPackage />
          )}
        </span>
        <h3 className="rp-tpl-card__title">{title}</h3>
      </div>
      {desc && <p className="rp-tpl-card__desc">{desc}</p>}
      <div className="rp-tpl-card__cta">
        Use template <VscChevronRight />
      </div>
    </button>
  );
}

// `welcome_email` → "Welcome email"; `send-slack-msg` → "Send slack msg".
// Lightweight — TemplatesPage has a richer version but this scope
// (Add Node card label) doesn't justify importing it.
function humanize(name: string): string {
  const s = name.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// First sentence or first 140 chars of the description, whichever is
// shorter. Mirrors `previewLine` in TemplatesPage so visual rhythm is
// the same.
function previewLine(desc: string | null | undefined): string {
  if (!desc) return "";
  const cleaned = desc.replace(/\s+/g, " ").trim();
  const dot = cleaned.indexOf(". ");
  if (dot > 0 && dot < 120) return cleaned.slice(0, dot + 1);
  return cleaned.length > 140 ? cleaned.slice(0, 137).trimEnd() + "…" : cleaned;
}

// Category labels — fall back to capitalising the slug when the host
// hasn't shipped a richer category registry mapping.
function categoryLabel(cat: string): string {
  return cat
    .split(/[-_/]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
