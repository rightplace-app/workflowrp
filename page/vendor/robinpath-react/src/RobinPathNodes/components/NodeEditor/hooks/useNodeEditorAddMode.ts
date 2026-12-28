import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { useAtom } from "jotai";
import type { ASTNode, InstalledModuleInfo, SearchableFunctionField, CategoryDescriptor } from "../../../types";
import { type NodeMetadata } from "../../../utils/metadataUtils";
import { recentlyUsedNodesAtom, type RecentNodeUsage } from "../../../atoms";
import { useRobinPathOps } from "../../../contexts/RobinPathOpsContext";
import { createNode } from "../nodeFactory";

function fuzzyMatch(text: string, search: string): boolean {
  if (!search) return true;
  const searchLower = search.toLowerCase();
  const textLower = text.toLowerCase();
  let searchIndex = 0;
  for (let i = 0; i < textLower.length; i++) {
    if (textLower[i] === searchLower[searchIndex]) {
      searchIndex++;
      if (searchIndex === searchLower.length) return true;
    }
  }
  return false;
}

/**
 * Match-quality score: exact > prefix > word-start > substring > fuzzy.
 * Used to rank search rows so an exact name match floats above a fuzzy
 * subsequence hit. Without this, a query of `"say"` puts `say` after
 * any module/function whose name happens to fuzzy-match the letters
 * `s`, `a`, `y` in order (e.g. `setEnvironment` → `s…a…y…`).
 */
function matchScore(text: string, search: string): number {
  if (!search) return 1;
  const t = text.toLowerCase();
  const s = search.toLowerCase();
  if (t === s) return 1000;
  if (t.startsWith(s)) return 700 - (t.length - s.length); // shorter wins
  // Word-start match — `userId` matched by `id`.
  const wordStart = new RegExp(`(^|[^a-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
  if (wordStart.test(text)) return 400;
  if (t.includes(s)) return 200;
  if (fuzzyMatch(text, search)) return 50 - text.length / 100; // longer fuzzy hits last
  return 0;
}

/** Best score across a set of candidate strings. */
function bestScore(candidates: string[], search: string): number {
  let best = 0;
  for (const c of candidates) {
    const sc = matchScore(c, search);
    if (sc > best) best = sc;
  }
  return best;
}

function calculateRecentScore(usage: RecentNodeUsage): number {
  const now = new Date();
  const lastUsed = new Date(usage.lastUsed);
  const daysDiff = Math.floor((now.getTime() - lastUsed.getTime()) / (1000 * 60 * 60 * 24));
  const multiplier = Math.max(0.1, 100 / Math.pow(2, daysDiff));
  return usage.count * multiplier;
}

/** Shape the picker actually consumes for a module row. Extended beyond
 *  the legacy `{ name, description }` to carry category + rich metadata
 *  for icons, colours, titles, and per-category sort order. */
interface AddModuleRow {
  name: string;            // shortName — what the picker displays and keys by
  description?: string;
  category?: string;
  icon?: string;           // from moduleMetadata.icon (lucide name or URL)
  color?: string;          // from moduleMetadata.color
  title?: string;          // from moduleMetadata.title (human label)
  summary?: string;        // from moduleMetadata.summary
  status?: string;         // stable / beta / experimental
}

function toAddModuleRow(mod: InstalledModuleInfo): AddModuleRow {
  const meta = mod.moduleMetadata;
  return {
    name: mod.shortName,
    description: meta?.summary ?? meta?.description ?? mod.description,
    category: meta?.category ?? mod.category,
    icon: meta?.icon,
    color: meta?.color,
    title: meta?.title,
    summary: meta?.summary,
    status: typeof meta?.status === 'string' ? meta.status : undefined,
  };
}

const DEFAULT_SEARCHABLE_FIELDS: SearchableFunctionField[] = ['name', 'description'];

export function useNodeEditorAddMode(
  addContext: { fromKey?: string; toKey?: string; preSelectedModule?: string; preSelectedMethod?: string } | null | undefined
) {
  const {
    moduleLookup,
    categoryRegistry,
    labels,
    searchableFunctionFields,
  } = useRobinPathOps();
  const [addModules, setAddModules] = useState<AddModuleRow[]>([]);
  const [selectedModule, setSelectedModule] = useState<string | null>(null);
  const [moduleMethods, setModuleMethods] = useState<Array<{
    name: string;
    params: string;
    description?: string;
    summary?: string;
    title?: string;
    action?: string;
    icon?: string;
    sideEffects?: string[];
    capability?: string;
    deprecated?: boolean;
    experimental?: boolean;
  }>>([]);
  const [selectedMethod, setSelectedMethod] = useState<string | null>(null);
  const [addFormValues, setAddFormValues] = useState<Record<string, unknown>>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<{
    modules: AddModuleRow[];
    methods: Array<{ name: string; moduleName: string; fullName: string; summary?: string; action?: string }>;
  }>({ modules: [], methods: [] });

  // Recently used nodes tracking
  const [recentlyUsedNodes, setRecentlyUsedNodes] = useAtom(recentlyUsedNodesAtom);

  const recordNodeUsage = useCallback((nodeType: string) => {
    setRecentlyUsedNodes((prev) => {
      const existing = prev.find((n) => n.nodeType === nodeType);
      const now = new Date().toISOString();
      let updated: RecentNodeUsage[];
      if (existing) {
        updated = prev.map((n) =>
          n.nodeType === nodeType ? { ...n, count: n.count + 1, lastUsed: now } : n
        );
      } else {
        updated = [...prev, { nodeType, count: 1, lastUsed: now }];
      }
      return updated
        .sort((a, b) => calculateRecentScore(b) - calculateRecentScore(a))
        .slice(0, 20);
    });
  }, [setRecentlyUsedNodes]);

  const scoredRecentlyUsedNodes = useMemo(() => {
    return recentlyUsedNodes
      .map((usage) => ({ ...usage, score: calculateRecentScore(usage) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }, [recentlyUsedNodes]);

  // Group modules by category. When a host-supplied registry is present,
  // order groups by the registry's `order` and skip categories that have
  // no modules. Unregistered categories fall through to "uncategorized"
  // labelled via `labels.uncategorized` (default "Other").
  const uncategorizedLabel = labels?.uncategorized ?? 'Other';
  const groupedModules = useMemo(() => {
    const groups: Record<string, AddModuleRow[]> = {};
    addModules.forEach((mod) => {
      const rawCategory = mod.category && mod.category.length > 0 ? mod.category : null;
      // If the module has a category that's not in the registry (when a
      // registry is provided), bucket it as uncategorized. This keeps
      // the picker clean when a host declares its known categories.
      let bucketKey: string;
      if (!rawCategory) {
        bucketKey = uncategorizedLabel;
      } else if (categoryRegistry && !categoryRegistry[rawCategory]) {
        bucketKey = uncategorizedLabel;
      } else {
        bucketKey = rawCategory;
      }
      if (!groups[bucketKey]) groups[bucketKey] = [];
      groups[bucketKey].push(mod);
    });

    // Sort categories per registry.order (lower = first). Uncategorized
    // always goes last. Unregistered-but-present category names fall
    // back to alphabetical.
    const entries = Object.entries(groups);
    entries.sort((a, b) => {
      const [aKey] = a;
      const [bKey] = b;
      if (aKey === uncategorizedLabel && bKey !== uncategorizedLabel) return 1;
      if (bKey === uncategorizedLabel && aKey !== uncategorizedLabel) return -1;
      const aOrder = categoryRegistry?.[aKey]?.order ?? Number.MAX_SAFE_INTEGER;
      const bOrder = categoryRegistry?.[bKey]?.order ?? Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return aKey.localeCompare(bKey);
    });
    return Object.fromEntries(entries);
  }, [addModules, categoryRegistry, uncategorizedLabel]);

  // Default-expanded state derived from registry (host controls which
  // categories are open on first paint).
  const defaultExpanded = useMemo<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = { 'Recently Used': true };
    for (const key of Object.keys(groupedModules)) {
      const desc: CategoryDescriptor | undefined = categoryRegistry?.[key];
      out[key] = desc?.defaultExpanded ?? true;
    }
    return out;
  }, [groupedModules, categoryRegistry]);

  useEffect(() => {
    if (!searchTerm || !searchTerm.trim()) {
      setSearchResults({ modules: [], methods: [] });
      return;
    }

    const fields = searchableFunctionFields ?? DEFAULT_SEARCHABLE_FIELDS;

    // Score every candidate so exact / prefix / word-start hits rank
    // above fuzzy subsequence hits. Sorting by score keeps the obvious
    // result (e.g. `say` for query "say") at the top of the list.
    const scoredModules = addModules
      .map((mod) => {
        const candidates = [mod.name];
        if (mod.title) candidates.push(mod.title);
        if (mod.description) candidates.push(mod.description);
        return { mod, score: bestScore(candidates, searchTerm) };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    const matchedModules = scoredModules.map((x) => x.mod);

    const scoredMethods: Array<{
      name: string;
      moduleName: string;
      fullName: string;
      summary?: string;
      action?: string;
      _score: number;
    }> = [];
    addModules.forEach((mod) => {
      const info = moduleLookup.getModuleInfo(mod.name);
      if (info && info.methods) {
        info.methods.forEach((method: string) => {
          const fullName = `${mod.name}.${method}`;
          const meta = moduleLookup.getFunctionMetadata(fullName) as Record<string, unknown> | null;

          const candidates: string[] = [];
          if (fields.includes('name')) { candidates.push(method); candidates.push(fullName); }
          if (fields.includes('title') && typeof meta?.title === 'string') candidates.push(meta.title as string);
          if (fields.includes('summary') && typeof meta?.summary === 'string') candidates.push(meta.summary as string);
          if (fields.includes('description') && typeof meta?.description === 'string') candidates.push(meta.description as string);
          if (fields.includes('tags') && Array.isArray(meta?.tags)) candidates.push(...(meta.tags as string[]));
          if (fields.includes('keywords') && Array.isArray(meta?.keywords)) candidates.push(...(meta.keywords as string[]));

          const score = bestScore(candidates, searchTerm);
          if (score > 0) {
            scoredMethods.push({
              name: method,
              moduleName: mod.name,
              fullName,
              summary: typeof meta?.summary === 'string' ? (meta.summary as string) : undefined,
              action: typeof meta?.action === 'string' ? (meta.action as string) : undefined,
              _score: score,
            });
          }
        });
      }
    });
    scoredMethods.sort((a, b) => b._score - a._score);
    const matchedMethods = scoredMethods.map(({ _score: _s, ...rest }) => {
      void _s;
      return rest;
    });

    setSearchResults({ modules: matchedModules, methods: matchedMethods });
  }, [searchTerm, addModules, moduleLookup, searchableFunctionFields]);

  useEffect(() => {
    if (addContext) {
      const rich = moduleLookup.getAllModules();
      setAddModules(rich.map(toAddModuleRow));

      if (addContext.preSelectedModule && addContext.preSelectedMethod) {
        setSelectedModule(addContext.preSelectedModule);
        setSelectedMethod(addContext.preSelectedMethod);
      } else if (addContext.preSelectedModule) {
        setSelectedModule(addContext.preSelectedModule);
        setSelectedMethod(null);
        setAddFormValues({});
      } else {
        setSelectedModule(null);
        setSelectedMethod(null);
        setAddFormValues({});
      }
    }
  }, [addContext, moduleLookup]);

  useEffect(() => {
    if (!selectedModule) {
      setModuleMethods([]);
      return;
    }

    const info = moduleLookup.getModuleInfo(selectedModule);
    if (info && info.methods) {
      const methodsWithMeta = info.methods.map((methodName: string) => {
        const funcName = `${selectedModule}.${methodName}`;
        const meta = moduleLookup.getFunctionMetadata(funcName) as Record<string, unknown> | null;

        let paramsDisplay = "";
        const params = (meta?.parameters as Array<{ name: string }> | undefined) ?? undefined;
        if (params && params.length > 0) {
          paramsDisplay = `(${params.map((p) => p.name).join(", ")})`;
        }

        return {
          name: methodName,
          params: paramsDisplay,
          description: typeof meta?.description === 'string' ? (meta.description as string) : undefined,
          summary: typeof meta?.summary === 'string' ? (meta.summary as string) : undefined,
          title: typeof meta?.title === 'string' ? (meta.title as string) : undefined,
          action: typeof meta?.action === 'string' ? (meta.action as string) : undefined,
          icon: typeof meta?.icon === 'string' ? (meta.icon as string) : undefined,
          sideEffects: Array.isArray(meta?.sideEffects) ? (meta.sideEffects as string[]) : undefined,
          capability: typeof meta?.capability === 'string' ? (meta.capability as string) : undefined,
          deprecated: meta?.deprecated === true,
          experimental: meta?.experimental === true,
        };
      });
      setModuleMethods(methodsWithMeta);
    } else {
      setModuleMethods([]);
    }
  }, [selectedModule, moduleLookup]);

  const methodMetadata = useMemo((): NodeMetadata | null => {
    if (!selectedModule || !selectedMethod) return null;
    const funcName = `${selectedModule}.${selectedMethod}`;
    const funcMeta = moduleLookup.getFunctionMetadata(funcName);
    return {
      moduleName: selectedModule,
      functionMetadata: funcMeta || undefined,
    };
  }, [selectedModule, selectedMethod, moduleLookup]);

  const prevMethodRef = useRef<string | null>(null);

  useEffect(() => {
    const currentMethod = selectedModule && selectedMethod ? `${selectedModule}.${selectedMethod}` : null;
    if (currentMethod !== prevMethodRef.current) {
      prevMethodRef.current = currentMethod;
      if (methodMetadata?.functionMetadata?.parameters) {
        const initialValues: Record<string, any> = {};
        methodMetadata.functionMetadata.parameters.forEach((param: any) => {
          if (param.defaultValue !== undefined) {
            initialValues[param.name] = param.defaultValue;
            initialValues[`${param.name}_type`] = param.formInputType || "string";
          }
        });
        setAddFormValues(initialValues);
      } else {
        setAddFormValues({});
      }
    }
  }, [selectedModule, selectedMethod, methodMetadata]);

  const previewNode = useMemo(() => {
    if (!addContext || !selectedModule || !selectedMethod) return null;

    // Build the same arg array shape the real-add path uses, then ask
    // the factory to construct the node. After this change, preview
    // and real-add produce structurally identical nodes for the same
    // form input — fixing the historical drift where the preview
    // always emitted a `command` even when the real add would emit a
    // `think` or `assignment`.
    const args: any[] = [];
    if (methodMetadata?.functionMetadata?.parameters) {
      const params = methodMetadata.functionMetadata.parameters;
      params.forEach((param) => {
        const val = addFormValues[param.name];
        if (val !== undefined) {
          let argType = "literal";
          if (param.formInputType === "number") argType = "number";
          else if (param.formInputType === "checkbox") argType = "literal";
          else argType = "string";

          if (argType === "string") {
            args.push({ type: "string", value: String(val) });
          } else if (argType === "number") {
            args.push({ type: "number", value: Number(val) });
          } else {
            args.push({ type: "literal", value: val });
          }
        } else if (param.required) {
          args.push({ type: "literal", value: null });
        }
      });
    }

    if (selectedModule === "core" && selectedMethod === "think") {
      const promptVal = addFormValues["prompt"];
      const intoVal = addFormValues["into"];
      return createNode("think", {
        prompt: typeof promptVal === "string" ? promptVal : "",
        into: typeof intoVal === "string" ? intoVal : "",
      });
    }
    if (selectedModule === "core" && selectedMethod === "set" && args.length === 2) {
      return createNode("assignment", { args });
    }
    return createNode("command", {
      module: selectedModule,
      method: selectedMethod,
      args,
    });
  }, [addContext, selectedModule, selectedMethod, methodMetadata, addFormValues]);

  return {
    addModules,
    selectedModule,
    setSelectedModule,
    moduleMethods,
    selectedMethod,
    setSelectedMethod,
    methodMetadata,
    addFormValues,
    setAddFormValues,
    searchTerm,
    setSearchTerm,
    searchResults,
    groupedModules,
    defaultExpanded,
    previewNode,
    scoredRecentlyUsedNodes,
    recordNodeUsage,
  };
}
