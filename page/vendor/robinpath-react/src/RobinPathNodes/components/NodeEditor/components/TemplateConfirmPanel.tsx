import React, { useMemo, useState } from "react";
import { VscChevronRight, VscArrowLeft } from "react-icons/vsc";
import type { Template, TemplatesProvider, UseTemplateBody } from "./templates";
import { useRobinPathOpsSafe } from "../../../contexts/RobinPathOpsContext";

interface TemplateConfirmPanelProps {
  template: Template;
  templatesProvider: TemplatesProvider;
  /** Click handler for the "back" affordance — caller decides whether
   *  to return to the list or close the panel. */
  onBack: () => void;
}

/** Inline detail view shown after the user clicks a template card.
 *  Compact alternative to the full TemplateDetailDrawer used by the
 *  standalone Templates page — no portal, no overlay, just swaps the
 *  list view inside the same Add Node panel area.
 *
 *  Renders:
 *    - Title + description + readme excerpt
 *    - Inputs form (when the template declares SETUP variables)
 *    - Prerequisites bullet list (when present)
 *    - Single "Use template" CTA
 *
 *  The host's `templatesProvider.use()` is called on confirm. On
 *  success we navigate via the returned `navigateUrl`; the page reload
 *  implicitly closes Add Node. On failure the error is surfaced inline
 *  so the user can adjust inputs and retry. */
export function TemplateConfirmPanel({
  template,
  templatesProvider,
  onBack,
}: TemplateConfirmPanelProps) {
  const inputs = template.inputs ?? [];
  const prerequisites = template.prerequisites ?? [];
  const requiredModules = Array.isArray(template.requiredModules) ? template.requiredModules : [];
  const [values, setValues] = useState<Record<string, unknown>>(() => seedDefaults(inputs));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // In-editor splice flow is active when BOTH the host wired an
  // `onInsertCode` callback AND the provider exposes a `resolve` method.
  // Otherwise we fall through to today's `use()` + full-page navigate,
  // which is what the standalone Templates page and any host without an
  // active script buffer want.
  const onInsertCode = useRobinPathOpsSafe()?.onInsertCode;
  const canInsert = !!onInsertCode && typeof templatesProvider.resolve === "function";

  // ── Prerequisites (required-modules checklist) ──────────────────────
  // Render the "What this template needs" section when the host supplied
  // BOTH the installed-modules snapshot AND an install transport. Without
  // either we can't know what's missing or how to fix it, so the section
  // stays hidden and the user is expected to install modules elsewhere.
  const installedFromHost = useMemo(
    () => new Set(templatesProvider.installedFullNames ?? []),
    [templatesProvider.installedFullNames],
  );
  const installModule = templatesProvider.installModule;
  const canManagePrereqs = requiredModules.length > 0 && !!installModule;

  // Locally-installed-during-this-session set. The host's
  // `installedFullNames` snapshot is fed by an async fetch and may not
  // refresh before this panel re-renders; tracking just-installed
  // additions in local state lets the row flip to "Installed" the moment
  // the install resolves, no waiting on the host's data round-trip.
  const [justInstalled, setJustInstalled] = useState<Set<string>>(new Set());
  const [installing, setInstalling] = useState<Set<string>>(new Set());
  const [installErrors, setInstallErrors] = useState<Record<string, string>>({});

  const effectivelyInstalled = useMemo(() => {
    const s = new Set(installedFromHost);
    for (const m of justInstalled) s.add(m);
    return s;
  }, [installedFromHost, justInstalled]);

  const missingModules = requiredModules.filter((m) => !effectivelyInstalled.has(m));
  const prereqsReady = missingModules.length === 0;
  const insertDisabled = busy || (canManagePrereqs && !prereqsReady);

  const installOne = async (fullName: string): Promise<boolean> => {
    if (!installModule) return false;
    setInstallErrors((prev) => {
      if (!prev[fullName]) return prev;
      const next = { ...prev };
      delete next[fullName];
      return next;
    });
    setInstalling((prev) => {
      const next = new Set(prev);
      next.add(fullName);
      return next;
    });
    try {
      await installModule(fullName);
      setJustInstalled((prev) => {
        const next = new Set(prev);
        next.add(fullName);
        return next;
      });
      return true;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Install failed";
      setInstallErrors((prev) => ({ ...prev, [fullName]: message }));
      return false;
    } finally {
      setInstalling((prev) => {
        const next = new Set(prev);
        next.delete(fullName);
        return next;
      });
    }
  };

  const [bulkRunning, setBulkRunning] = useState(false);
  const installAllMissing = async () => {
    if (bulkRunning || missingModules.length === 0) return;
    setBulkRunning(true);
    for (const fullName of missingModules) {
      const ok = await installOne(fullName);
      if (!ok) break;
    }
    setBulkRunning(false);
  };

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);

    const body: UseTemplateBody = {
      scope: template.scope,
      name: template.name,
      language: template.language,
      inputs: values,
    };

    try {
      if (canInsert && onInsertCode && templatesProvider.resolve) {
        const { scriptCode } = await templatesProvider.resolve(body);
        if (typeof scriptCode !== "string" || scriptCode.trim() === "") {
          throw new Error("Template resolve returned no scriptCode.");
        }
        onInsertCode(scriptCode);
        // Pop back to the template list so the panel doesn't sit on a
        // stale confirm view after the splice. The host typically closes
        // Add Node on the next interaction; if not, the user can browse
        // for another template from the same panel.
        onBack();
        return;
      }

      const result = await templatesProvider.use(body);
      if (result?.navigateUrl) {
        // Full-page navigation — Add Node closes implicitly on reload.
        window.location.assign(result.navigateUrl);
        return;
      }
      // Host handles navigation themselves (e.g. desktop app routing).
      // Nothing left to do here — panel will unmount when the host
      // closes the editor.
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to use template");
      setBusy(false);
    }
  };

  return (
    <div className="rp-tpl-confirm">
      <button type="button" className="rp-tpl-confirm__back" onClick={onBack} disabled={busy}>
        <VscArrowLeft /> Templates
      </button>

      <header className="rp-tpl-confirm__head">
        <h2 className="rp-tpl-confirm__title">{humanize(template.name)}</h2>
        {template.description && (
          <p className="rp-tpl-confirm__desc">{template.description}</p>
        )}
        <div className="rp-tpl-confirm__chips">
          {template.category && <span className="rp-tpl-card__chip">{template.category}</span>}
          {!!template.isOfficial && <span className="rp-tpl-card__chip">Official</span>}
        </div>
      </header>

      {/* Unified "Before you insert" section — collapses the old split
          between "What this template needs" (auto-installable modules)
          and "Prerequisites" (free-text caveats). Both belong in the
          same mental bucket — things the user must satisfy before the
          template makes sense — so they share one header and live next
          to each other. The free-text rows render as italic caveat
          notes BELOW the module list so the actionable rows stay at
          the top of the section. */}
      {(canManagePrereqs || prerequisites.length > 0) && (
        <section className="rp-tpl-confirm__section">
          <header className="rp-tpl-prereq__header">
            <h3 className="rp-tpl-prereq__title">Before you insert</h3>
            {canManagePrereqs && (
              <span
                className={
                  "rp-tpl-prereq__status" +
                  (prereqsReady ? " rp-tpl-prereq__status--ok" : "")
                }
              >
                {prereqsReady ? "Ready" : `${missingModules.length} to install`}
              </span>
            )}
          </header>

          {canManagePrereqs && (
            <ul className="rp-tpl-prereq__list">
              {requiredModules.map((fullName) => {
                const ok = effectivelyInstalled.has(fullName);
                const isInstalling = installing.has(fullName);
                const errorMsg = installErrors[fullName];
                const { display, slug } = humanizeModuleName(fullName);
                return (
                  <li key={fullName} className="rp-tpl-prereq__row">
                    <span
                      aria-hidden
                      className={
                        "rp-tpl-prereq__icon" +
                        (ok ? " rp-tpl-prereq__icon--ok" : "")
                      }
                    >
                      {ok ? "✓" : "○"}
                    </span>
                    <div className="rp-tpl-prereq__body">
                      <span className="rp-tpl-prereq__name">{display}</span>
                      <code className="rp-tpl-prereq__slug">{slug}</code>
                      {errorMsg && (
                        <span role="alert" className="rp-tpl-prereq__error">
                          {errorMsg}
                        </span>
                      )}
                    </div>
                    <div className="rp-tpl-prereq__action">
                      {ok ? (
                        <span className="rp-tpl-prereq__pill">Installed</span>
                      ) : (
                        <button
                          type="button"
                          className="rp-tpl-prereq__install"
                          onClick={() => { void installOne(fullName); }}
                          disabled={isInstalling || bulkRunning}
                        >
                          {isInstalling ? "Installing…" : errorMsg ? "Retry" : "Install"}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {canManagePrereqs && !prereqsReady && missingModules.length > 1 && (
            <button
              type="button"
              className="rp-tpl-prereq__install-all"
              onClick={() => { void installAllMissing(); }}
              disabled={bulkRunning || installing.size > 0}
            >
              {bulkRunning ? "Installing…" : `Install all ${missingModules.length}`}
            </button>
          )}

          {prerequisites.length > 0 && (
            <ul className="rp-tpl-prereq__notes">
              {prerequisites.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {template.readme && (
        <section className="rp-tpl-confirm__section">
          <h3 className="rp-tpl-confirm__section-title">About</h3>
          <p className="rp-tpl-confirm__readme">{excerpt(template.readme, 600)}</p>
        </section>
      )}

      {inputs.length > 0 && (
        <section className="rp-tpl-confirm__section">
          <h3 className="rp-tpl-prereq__title">Setup</h3>
          <div className="rp-tpl-confirm__form">
            {inputs.map((inp) => (
              <label key={inp.name} className="rp-tpl-confirm__field">
                <span className="rp-tpl-confirm__field-label">
                  {inp.label || humanize(inp.name)}
                  {inp.required && <span className="rp-tpl-confirm__required"> *</span>}
                </span>
                {inp.description && (
                  <span className="rp-tpl-confirm__field-hint">{inp.description}</span>
                )}
                <input
                  type="text"
                  className="rp-tpl-confirm__input"
                  value={asInputValue(values[inp.name])}
                  onChange={(e) =>
                    setValues((prev) => ({ ...prev, [inp.name]: e.target.value }))
                  }
                  disabled={busy}
                  placeholder={
                    inp.default !== undefined && inp.default !== null
                      ? String(inp.default)
                      : undefined
                  }
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {error && <div className="rp-tpl-confirm__error">{error}</div>}

      <footer className="rp-tpl-confirm__footer">
        <button
          type="button"
          className="rp-tpl-confirm__cta"
          onClick={handleConfirm}
          disabled={insertDisabled}
          title={
            canManagePrereqs && !prereqsReady
              ? `Install ${missingModules.length} required module${missingModules.length === 1 ? "" : "s"} first`
              : undefined
          }
        >
          {busy
            ? (canInsert ? "Inserting…" : "Setting up…")
            : (canInsert ? "Insert template" : "Use template")}
          {!busy && <VscChevronRight />}
        </button>
      </footer>
    </div>
  );
}

// Reusable module-name humanizer kept in sync with the standalone
// TemplatesPage's `humanizeModuleName`. Lives here instead of being
// imported from the WP host so core-react stays host-agnostic.
//   @robinpath/post:php   → { display: "Post (PHP)",   slug: "@robinpath/post:php" }
//   @robinpath/woocommerce → { display: "Woocommerce", slug: "@robinpath/woocommerce" }
const MODULE_SHOUTY: Record<string, string> = {
  ai: "AI", api: "API", crm: "CRM", html: "HTML", http: "HTTP",
  json: "JSON", pdf: "PDF", rest: "REST", rss: "RSS", seo: "SEO",
  sms: "SMS", sql: "SQL", svg: "SVG", url: "URL", wp: "WP",
  openai: "OpenAI", github: "GitHub", linkedin: "LinkedIn",
  youtube: "YouTube", tiktok: "TikTok",
};
const MODULE_LANG: Record<string, string> = {
  php: "PHP", nodejs: "NodeJS", node: "NodeJS", rust: "Rust",
  python: "Python", py: "Python", go: "Go",
};
function humanizeModuleName(fullName: string): { display: string; slug: string } {
  const afterScope = fullName.replace(/^@[^/]+\//, "");
  const colon = afterScope.indexOf(":");
  const namePart = colon > 0 ? afterScope.slice(0, colon) : afterScope;
  const langPart = colon > 0 ? afterScope.slice(colon + 1).toLowerCase() : "";
  const titled = namePart
    .split("-")
    .map((w) => MODULE_SHOUTY[w.toLowerCase()] ?? (w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
  const langLabel = MODULE_LANG[langPart];
  return {
    display: langLabel ? `${titled} (${langLabel})` : titled,
    slug: fullName,
  };
}

function seedDefaults(inputs: NonNullable<Template["inputs"]>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const inp of inputs) {
    if (inp.default !== undefined && inp.default !== null) {
      out[inp.name] = inp.default;
    }
  }
  return out;
}

// Cast through `unknown` so React's controlled-input warning doesn't
// fire when the host seeds a non-string default (boolean, number).
function asInputValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  return String(v);
}

function humanize(name: string): string {
  const s = name.replace(/[-_]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function excerpt(md: string, max: number): string {
  // Strip the first markdown heading + collapse whitespace, then clamp.
  // Anything richer would need a full markdown renderer; that lives in
  // the standalone TemplateDetailDrawer and is overkill for this card.
  const stripped = md.replace(/^#.+\n?/, "").replace(/\s+/g, " ").trim();
  return stripped.length > max ? stripped.slice(0, max - 1).trimEnd() + "…" : stripped;
}
