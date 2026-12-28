// Template metadata + host transport used by the Templates tab inside
// the Add Node panel. Mirrors the relevant slice of the shape that
// `frontend-src/src/pages/TemplatesPage.tsx` already consumes from the
// WP REST endpoint `GET /robinpath-wp/v1/templates/registry`, kept
// minimal so other hosts (Tauri desktop) can fulfil the contract
// without inventing fields.
//
// IMPORTANT: this file lives in robinpath-react (host-agnostic), so it
// must NOT know about WP REST URLs, nonces, or fetch. Hosts implement
// `TemplatesProvider` and inject it via `ops.templatesProvider`.

export interface TemplateInput {
  name: string;
  type?: string;
  label?: string;
  description?: string;
  default?: unknown;
  required?: boolean;
}

export interface Template {
  /** Stable id used as a React key. `theme:scope/name` for file-backed,
   *  `platform:<n>` for catalog rows. */
  id: string;
  /** Module-style scope, e.g. "robinpath" or "user-defined". */
  scope: string;
  /** Short identifier within scope, e.g. "welcome-email". */
  name: string;
  /** Full identifier `@scope/name:lang` used by `requiredModules`. */
  fullName: string;
  /** Source language — `php` today, `js` reserved. */
  language: string;
  description: string | null;
  category: string | null;
  iconUrl?: string | null;
  /** Modules this template depends on, in the same `@scope/name:lang`
   *  format the modules endpoint emits. */
  requiredModules: string[];
  installs: number;
  isOfficial: number;
  /** Long-form Markdown docs surfaced in the confirm panel. */
  readme?: string | null;
  /** Typed SETUP variable schema. Drives the install form. */
  inputs?: TemplateInput[] | null;
  /** Human-readable prerequisites — e.g. "WooCommerce plugin activated". */
  prerequisites?: string[] | null;
}

/** Body shape posted to the host's "use template" endpoint. */
export interface UseTemplateBody {
  scope: string;
  name: string;
  language: string;
  title?: string;
  description?: string;
  inputs?: Record<string, unknown>;
}

/** Successful "use template" result — the host created an automation
 *  and returns its id so the picker can navigate the user to it. */
export interface UseTemplateResult {
  scriptId: number;
  /** Optional URL the picker should navigate to. Hosts that already
   *  manage their own routing can omit this and the picker stays put. */
  navigateUrl?: string;
}

/**
 * Host-supplied transport for the Templates tab. The host is responsible
 * for:
 *   - Auth (WP nonce, OAuth, whatever)
 *   - Pre-filtering to templates the user *can* use (i.e. required modules
 *     are installed) — the picker trusts the list and renders every entry
 *   - Navigation after `use()` succeeds — either via `navigateUrl` in the
 *     return value or by handling it in the host's own onNavigate callback
 *
 * The picker calls `list()` once on mount and reads the cached array on
 * subsequent renders. Hosts that want live updates can return a new
 * array instance on each call; the picker debounces internally.
 */
export interface TemplatesProvider {
  /** Return the list of templates the user can install right now. The
   *  host must filter by readiness — the picker shows every entry. */
  listReady(): Promise<Template[]>;
  /** Provision an automation from the template + collected inputs. */
  use(body: UseTemplateBody): Promise<UseTemplateResult>;
  /** Optional: return the template's resolved scriptCode (with SETUP
   *  inputs already applied) WITHOUT creating a new automation. When the
   *  host also provides `RobinPathOps.onInsertCode`, the Add Node panel
   *  picks the in-editor splice flow instead of the `use()` + navigate
   *  flow. Hosts that don't wire this keep today's "spawn new automation"
   *  behavior. */
  resolve?(body: UseTemplateBody): Promise<{ scriptCode: string }>;
  /** Optional list of full-names (`@scope/name:lang`) of modules
   *  installed in the host. When supplied alongside `installModule`,
   *  the confirm panel renders a "What this template needs" checklist
   *  against the template's `requiredModules` and blocks the Insert
   *  CTA until everything is satisfied. */
  installedFullNames?: string[];
  /** Optional: install a single module by its full-name. The confirm
   *  panel calls this when the user clicks Install on a row. Throw on
   *  failure so the panel can surface an inline error. After resolve,
   *  the host should refresh whatever it feeds `installedFullNames`. */
  installModule?(fullName: string): Promise<void>;
  /** Optional URL the empty-state link points at when no templates
   *  are ready. WP host wires `?page=robinpath-wp-templates`; desktop
   *  host can leave this out and the empty-state collapses to plain
   *  text. */
  templatesPageUrl?: string;
}

/** True when every required module is present in the host's set.
 *  Exported for hosts that need to filter client-side using the same
 *  rule the standalone Templates page applies. */
export function isTemplateReady(tpl: Template, installedSet: Set<string>): boolean {
  if (!tpl.requiredModules || tpl.requiredModules.length === 0) return true;
  return tpl.requiredModules.every((m) => installedSet.has(m));
}
