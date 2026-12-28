import React, { useState, useMemo, useCallback, useRef, useEffect } from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type { ASTNode, ArgValue } from "../../types";
import { placementAtom, onSettingChangeAtom, nodeFlowStateAtom } from "../../atoms";
import { useNodeEditorResize } from "./hooks/useNodeEditorResize";
import { useNodeEditorMetadata } from "./hooks/useNodeEditorMetadata";
import { useNodeEditorComments } from "./hooks/useNodeEditorComments";
import { useNodeEditorActions } from "./hooks/useNodeEditorActions";
import { useNodeEditorAddMode } from "./hooks/useNodeEditorAddMode";
import { NodeEditorHeader } from "./components/NodeEditorHeader";
import { NodeEditorTabs } from "./components/NodeEditorTabs";
import { MetadataInputSection } from "./components/MetadataInputSection";
import { AddModePanel } from "./components/AddModePanel";
import { InfoTabContent } from "./components/InfoTabContent";
import { MultiSelectionView } from "./MultiSelectionView";
import { SetMultipleEditor } from "./SetMultipleEditor";
import { NodeSourcePreview } from "./NodeSourcePreview";
import { Select } from "../ui/Select";
import { ConfirmationModal } from "../ConfirmationModal";
import { NodeEditorProps, TabType } from "./types";
import { ScriptForm } from "../ScriptForm/ScriptForm";
import "./NodeEditor.css";

// Re-import original components from parent directory
import { NodeForm } from "../NodeForm";
import { AssignmentNodeForm } from "../assignmentNode/AssignmentNodeForm";
import { SimpleNodeEditorFor } from "./SimpleNodeEditors";
import { synthesizeManifestFromSource } from "./conditionAst";
import { ForLoopNodeForm } from "../forLoopNode/ForLoopNodeForm";
import { NodeBlockForm, PromptBlockForm } from "./forms";
import { ObjectEditor } from "../ObjectEditor";
import { MetadataDisplay } from "../MetadataDisplay";
import RobinPathEditor from "../../../RobinPathEditor";
import { formatValue, cleanTemplateString } from "../../utils/nodeUtils";
import { reconstructCodeFromASTNode, astNodeToCode, findNodeInAST } from "../../utils/astUtils";
import { blockStepCode, createNode } from "./nodeFactory";
import { useRobinPathOps } from "../../contexts/RobinPathOpsContext";
import { updateDecoratorValue, type DecoratorInfo } from "../../utils/metadataUtils";
import {
  formValueToArg,
  newArg,
  updateNodeFromFormData,
  updateAssignmentNodeFromFormData,
  updateAssignCommandFromFormData,
  applyAssignmentFormDataToCommandNode,
  updateForLoopNodeFromFormData,
  updateNodeBlockFromFormData,
} from "../../utils/astUpdaters";

export function NodeEditor({
  selectedNode,
  nodeKey,
  selectedNodeKeys = [],
  addContext,
  script,
  ast,
  fullAst,
  eventAst,
  astPrefix = "root",
  onClose,
  onChange,
  onScriptChange,
  onNodeSelect,
  availableNodeEditorPosition = [],
  formManifest,
  formValues,
  onFormChange,
  listCredentials,
  onCreateCredential,
  onDeleteSelected,
}: NodeEditorProps) {
  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Don't close if we're in an input or textarea
        const target = e.target as HTMLElement;
        const isInput =
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable ||
          target.closest(".ace_editor");

        if (isInput) {
          // If it's an input, maybe blur it? 
          // But usually Escape just closes the modal/editor if it's the top-level handler
          return;
        }

        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Helper to find a node by key in AST
  const findNodeByKey = useCallback((key: string, nodes: ASTNode[]): ASTNode | null => {
    const findInNodes = (nodeList: ASTNode[], parentKey: string): ASTNode | null => {
      for (let i = 0; i < nodeList.length; i++) {
        const node = nodeList[i];
        const nodeKey = `${parentKey}-${i}`;
        if (nodeKey === key) return node;
        if (node.body) {
          const found = findInNodes(node.body, nodeKey);
          if (found) return found;
        }
        if (node.thenBranch) {
          const found = findInNodes(node.thenBranch, `${nodeKey}-then`);
          if (found) return found;
        }
        if (node.elseBranch) {
          const found = findInNodes(node.elseBranch, `${nodeKey}-else`);
          if (found) return found;
        }
        if (node.elseifBranches) {
          for (let j = 0; j < node.elseifBranches.length; j++) {
            if (node.elseifBranches[j].body) {
              const found = findInNodes(node.elseifBranches[j].body, `${nodeKey}-elseif-${j}`);
              if (found) return found;
            }
          }
        }
        if (node.blocks) {
          for (let j = 0; j < node.blocks.length; j++) {
            if (node.blocks[j].body) {
              const found = findInNodes(node.blocks[j].body, `${nodeKey}-do-${j}`);
              if (found) return found;
            }
          }
        }
      }
      return null;
    };
    return findInNodes(nodes, astPrefix);
  }, [astPrefix]);

  // If selectedNode doesn't have codePos, try to find the actual node from AST
  // This handles the case when a newly added node is selected before AST is fully updated
  // AST-lookup with reference stability.
  //
  // Every time the AST atom is reassigned (after a form commit, paste,
  // etc.) `JSON.parse(JSON.stringify(ast))` upstream produces a brand-new
  // tree where every node ref differs even when the node's content is
  // identical to before. A naive lookup returns one of those new refs,
  // which cascades through `metadata` (memoised on selectedNode ref),
  // `handleNodeFormChange` (deps include selectedNode), and finally
  // through NodeForm's memo comparator — every keystroke would commit,
  // re-render the form, and the just-committed input lost focus.
  //
  // We hash the looked-up node's content. If it matches the previous
  // hash, we reuse the previous ref so downstream memos see no change.
  // The form/code views still update on real edits because the hash
  // differs there.
  const resolvedNodeRef = React.useRef<{ hash: string; node: ASTNode | null }>({
    hash: "",
    node: null,
  });
  const resolvedSelectedNode = useMemo(() => {
    if (!selectedNode) {
      resolvedNodeRef.current = { hash: "", node: null };
      return null;
    }
    let candidate: ASTNode | null = selectedNode;
    if (nodeKey && ast) {
      const found = findNodeByKey(nodeKey, ast) ?? findNodeInAST(nodeKey, fullAst ?? []);
      if (found) candidate = found;
    }
    // Hash the parts that drive the form: name/type/args/decorators.
    // Excludes codePos so position-only re-parses (which preserve
    // values) don't churn the ref.
    const c = candidate as any;
    const hash = JSON.stringify({
      t: c?.type,
      n: c?.name,
      a: c?.args,
      d: c?.decorators,
      e: c?.eventName,
    });
    if (hash === resolvedNodeRef.current.hash && resolvedNodeRef.current.node) {
      return resolvedNodeRef.current.node;
    }
    resolvedNodeRef.current = { hash, node: candidate };
    return candidate;
  }, [selectedNode, nodeKey, ast, fullAst, findNodeByKey]);

  // Check if multiple nodes are selected
  const isMultiSelection = selectedNodeKeys.length > 1;
  const [placement] = useAtom(placementAtom);
  const onSettingChange = useSetAtom(onSettingChangeAtom);
  const [activeTab, setActiveTab] = useState<TabType>("configure");
  const flowState = useAtomValue(nodeFlowStateAtom);
  const nodeFlowEntry = nodeKey ? flowState.get(nodeKey) : undefined;
  const [editorError, setEditorError] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Reset to configure tab when entering add mode (prevents showing code tab from previous edit mode)
  useEffect(() => {
    if (addContext) {
      setActiveTab("configure");
    }
  }, [addContext]);

  // Ref to keep track of the latest onNodeSelect callback
  const onNodeSelectRef = useRef(onNodeSelect);
  useEffect(() => {
    onNodeSelectRef.current = onNodeSelect;
  }, [onNodeSelect]);

  const { width, height, startResize } = useNodeEditorResize(placement);
  const { onParseAST, showDebugTab } = useRobinPathOps();
  // Credential-hint plumbing was removed when the SETUP-rows panel
  // (do/doBlock literal-vs-vault editor) moved out of the node panel
  // entirely. Credential picking now lives on the per-automation
  // Settings/Inputs page; the visual node editor stays focused on
  // step structure and module-call arguments.

  const { metadata, loadingMetadata } = useNodeEditorMetadata(
    resolvedSelectedNode,
    nodeKey,
    script
  );

  const { updateCodeAndNotify, handleConvertASTToCode } = useNodeEditorActions(
    script,
    onChange,
    setEditorError
  );

  const {
    comments,
    inlineComment,
    handleCommentsChange,
    handleInlineCommentChange,
  } = useNodeEditorComments({
    selectedNode: resolvedSelectedNode,
    nodeKey,
    ast,
    onAstUpdate: updateCodeAndNotify,
  });

  const {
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
  } = useNodeEditorAddMode(addContext);

  // Why one step could not be added says nothing about the next.
  useEffect(() => setEditorError(null), [addContext, selectedModule, selectedMethod]);

  // Seed the expansion map from the hook's registry-derived defaults.
  // Only fill in keys the user hasn't toggled yet — once a key is set,
  // the user's choice wins over the registry default. This handles the
  // case where categories arrive AFTER the initial render (async module
  // list), so every new category still gets its default expanded state.
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setExpandedCategories((prev) => {
      let next = prev;
      let changed = false;
      for (const [key, val] of Object.entries(defaultExpanded)) {
        if (!(key in prev)) {
          if (!changed) { next = { ...prev }; changed = true; }
          next[key] = val;
        }
      }
      return changed ? next : prev;
    });
  }, [defaultExpanded]);

  const nodeCode = useMemo(() => {
    return reconstructCodeFromASTNode(resolvedSelectedNode, script);
  }, [resolvedSelectedNode, script]);

  const previewNodeCode = useMemo(() => {
    return reconstructCodeFromASTNode(previewNode, script);
  }, [previewNode, script]);

  // Actions
  const handleAddNode = useCallback(async () => {
    console.log('[handleAddNode] Called with:', {
      hasOnChange: !!onChange,
      hasScript: script !== undefined,
      hasAst: !!ast,
      astLength: ast?.length,
      addContext,
      selectedModule,
      selectedMethod,
      astPrefix,
    });

    if (
      !onChange ||
      script === undefined ||
      !ast ||
      !addContext ||
      !selectedModule ||
      !selectedMethod
    ) {
      console.log('[handleAddNode] Early return - missing required values');
      return;
    }

    try {
      const args: any[] = [];
      console.log('[handleAddNode] methodMetadata:', methodMetadata);
      console.log('[handleAddNode] addFormValues:', addFormValues);
      if (methodMetadata?.functionMetadata?.parameters) {
        const params = methodMetadata.functionMetadata.parameters;
        console.log('[handleAddNode] params:', params);
        params.forEach((param) => {
          const val = addFormValues[param.name];
          console.log('[handleAddNode] param:', param.name, 'val:', val, 'formInputType:', param.formInputType, 'hasChildren:', !!param.children);

          // Handle variable arguments (params with children)
          if (param.children) {
            if (Array.isArray(val)) {
              val.forEach((childVal: any) => {
                console.log('[handleAddNode] childVal:', childVal);
                const arg = formValueToArg(childVal, param.children.formInputType);
                console.log('[handleAddNode] child arg result:', arg);
                if (arg) args.push(arg);
              });
            }
          } else if (val !== undefined) {
            // Skip optional params the user left blank. Without this,
            // an empty text input on an optional field (e.g. think's
            // `into` capture target) emits a positional `""` arg, and
            // commands like `think "prompt" ""` fail to parse on the
            // server (HTTP 422). Required params still emit through
            // the `else if (param.required)` branch below if val is
            // undefined; if a required field is somehow blank we keep
            // the prior behavior of letting `formValueToArg` build the
            // empty arg so the server-side error is surfaced.
            const isBlank =
              typeof val === "string" && val.trim() === "" && !param.required;
            if (isBlank) {
              return;
            }
            // Use the shared helper to convert form value to AST argument
            // Use the type from the form if available
            const arg = newArg(param, val, addFormValues[`${param.name}_type`] as string | undefined);
            console.log('[handleAddNode] arg result:', arg);
            if (arg) {
              // Special case: for 'set' command's first argument, ensure it's a 'var' type
              if (selectedModule === "core" && selectedMethod === "set" && param.name === "variable" && arg.type === "string") {
                args.push({ type: "var", name: arg.value });
              } else {
                args.push(arg);
              }
            }
          } else if (param.required) {
            args.push({ type: "literal", value: null });
          }
        });
      }

      // All three branches (think / set / generic command) route through
      // one factory so the preview path and the real-add path can never
      // drift. The factory also encodes defaults — fresh think nodes
      // ship with `outputType: null`, `stream: false` instead of
      // undefined keys that surprised the Configure tab.
      let newNode: ASTNode;
      const blockCode = selectedModule === "core" ? blockStepCode(selectedMethod, addFormValues) : null;
      if (blockCode) {
        // The parser would name an `endif` or a line the person never typed.
        const steps = ((await onParseAST(blockCode).catch(() => [])) ?? []) as ASTNode[];
        if (steps.length !== 1) throw new Error("This step cannot be read. Check what is typed.");
        newNode = { ...steps[0], codePos: undefined } as ASTNode;
      } else if (selectedModule === "core" && selectedMethod === "think") {
        const promptVal = addFormValues["prompt"];
        const intoVal = addFormValues["into"];
        newNode = createNode("think", {
          prompt: typeof promptVal === "string" ? promptVal : "",
          into: typeof intoVal === "string" ? intoVal : "",
        });
      } else if (
        selectedModule === "core" &&
        selectedMethod === "set" &&
        args.length === 2
      ) {
        newNode = createNode("assignment", { args });
      } else {
        newNode = createNode("command", {
          module: selectedModule,
          method: selectedMethod,
          args,
        });
      }

      let inserted = false;
      let newNodeKey: string | null = null;

      // Determine target key and insertion mode
      // insertBefore is true when:
      // 1. toKey equals fromKey (explicit "add before" from context menu)
      // 2. fromKey is a synthetic tab-parent-* key and toKey is set (insert at start of body)
      const isFromTabParent = addContext.fromKey?.startsWith("tab-parent-");
      const isExplicitAddBefore = addContext.toKey && addContext.toKey === addContext.fromKey;
      const targetKey = isFromTabParent && addContext.toKey ? addContext.toKey : addContext.fromKey;
      const insertBefore = isExplicitAddBefore || (isFromTabParent && !!addContext.toKey);

      // Check if target is in event AST (keys start with "event-")
      const isEventTarget = targetKey?.startsWith("event-");

      console.log('[handleAddNode] Debug info:', {
        astLength: ast?.length,
        targetKey,
        insertBefore,
        astPrefix,
        fullAstLength: fullAst?.length,
        eventAstLength: eventAst?.length,
        isEventTarget,
        newNodeType: newNode.type,
        newNodeName: newNode.name || newNode.targetName,
      });

      // Use astPrefix for key generation (e.g., "root" for main, "ast-0" for def tabs)
      // For event targets, use "event" as prefix
      const keyPrefix = isEventTarget ? "event" : astPrefix;

      // Work with eventAst when target is in event blocks, otherwise use regular ast
      const workingAst = isEventTarget ? eventAst : ast;
      if (!workingAst) {
        console.error('[handleAddNode] No AST available for target');
        return;
      }
      const newAst = JSON.parse(JSON.stringify(workingAst));

      if (!targetKey) {
        newAst.push(newNode);
        newNodeKey = `${keyPrefix}-${newAst.length - 1}`;
        inserted = true;
      } else if (targetKey === astPrefix) {
        // The "+" sits on the tab anchor itself (empty def/do/for/node
        // body). Treat as "add as the first child of this body" so the
        // node lands inside the open block, not appended to main.
        newAst.push(newNode);
        newNodeKey = `${keyPrefix}-${newAst.length - 1}`;
        inserted = true;
      } else {
        const insertNode = (
          nodes: ASTNode[],
          parentKey: string = keyPrefix
        ): boolean => {
          for (let i = 0; i < nodes.length; i++) {
            const currentKey = `${parentKey}-${i}`;
            if (currentKey === targetKey) {
              // Insert before or after based on insertBefore flag
              const insertIndex = insertBefore ? i : i + 1;
              nodes.splice(insertIndex, 0, newNode);
              newNodeKey = `${parentKey}-${insertIndex}`;
              return true;
            }
            const node = nodes[i];
            if (node.type === "define" && node.body) {
              if (insertNode(node.body, currentKey)) return true;
            }
            if (node.type === "forLoop" && node.body) {
              if (insertNode(node.body, currentKey)) return true;
            }
            if ((node.type === "do" || node.type === "node") && node.body) {
              if (insertNode(node.body, currentKey)) return true;
            }
            if (node.type === "ifBlock") {
              if (
                node.thenBranch &&
                insertNode(node.thenBranch, `${currentKey}-then`)
              )
                return true;
              if (node.elseifBranches) {
                for (let j = 0; j < node.elseifBranches.length; j++) {
                  if (
                    insertNode(
                      node.elseifBranches[j].body,
                      `${currentKey}-elseif-${j}`
                    )
                  )
                    return true;
                }
              }
              if (
                node.elseBranch &&
                insertNode(node.elseBranch, `${currentKey}-else`)
              )
                return true;
            }
            if (node.type === "together" && node.blocks) {
              for (let j = 0; j < node.blocks.length; j++) {
                const block = node.blocks[j];
                if (
                  block.body &&
                  insertNode(block.body, `${currentKey}-do-${j}`)
                )
                  return true;
              }
            }
            if (node.type === "onBlock" && node.body) {
              if (insertNode(node.body, currentKey)) return true;
            }
          }
          return false;
        };

        if (targetKey.includes("-label-")) {
          const parts = targetKey.split("-label-");
          const parentId = parts[0];
          const labelText = parts[1];

          console.log("[handleAddNode] Label key detected:", {
            targetKey,
            parentId,
            labelText,
            keyPrefix,
            astPrefix,
            parentIdMatchesKeyPrefix: parentId === keyPrefix,
            newAstLength: newAst.length,
          });

          // Special case: If parentId === keyPrefix, we're adding directly to the current context's body
          // This happens when we're in a def/for/do tab and clicking the plus button on empty body
          if (parentId === keyPrefix) {
            console.log("[handleAddNode] Special case: adding directly to body");
            newAst.push(newNode);
            newNodeKey = `${keyPrefix}-${newAst.length - 1}`;
            inserted = true;
            console.log("[handleAddNode] Inserted:", { newNodeKey, newAstLength: newAst.length });
          }

          if (!inserted) {
          const findParentAndInsert = (
            nodes: ASTNode[],
            parentKeyPrefix: string = keyPrefix
          ): boolean => {
            for (let i = 0; i < nodes.length; i++) {
              const currentKey = `${parentKeyPrefix}-${i}`;
              if (currentKey === parentId) {
                const node = nodes[i];
                if (node.type === "ifBlock") {
                  const elseifMatch = labelText.match(/^elseif-(\d+)$/);
                  if (elseifMatch) {
                    const idx = parseInt(elseifMatch[1], 10);
                    if (!node.elseifBranches) node.elseifBranches = [];
                    while (node.elseifBranches.length <= idx) {
                      node.elseifBranches.push({ condition: null, body: [] });
                    }
                    const branch = node.elseifBranches[idx];
                    if (!branch.body) branch.body = [];
                    branch.body.push(newNode);
                    newNodeKey = `${currentKey}-elseif-${idx}-${branch.body.length - 1}`;
                    return true;
                  }
                  if (labelText === "if" || labelText.startsWith("if")) {
                    if (!node.thenBranch) node.thenBranch = [];
                    node.thenBranch.push(newNode);
                    newNodeKey = `${currentKey}-then-${node.thenBranch.length - 1}`;
                    return true;
                  } else if (labelText === "else") {
                    if (!node.elseBranch) node.elseBranch = [];
                    node.elseBranch.push(newNode);
                    newNodeKey = `${currentKey}-else-${node.elseBranch.length - 1}`;
                    return true;
                  }
                } else if (node.type === "together") {
                  if (labelText.startsWith("do")) {
                    const match = labelText.match(/do (\d+)/);
                    if (match) {
                      const index = parseInt(match[1]) - 1;
                      if (node.blocks && node.blocks[index]) {
                        if (!node.blocks[index].body)
                          node.blocks[index].body = [];
                        node.blocks[index].body.push(newNode);
                        newNodeKey = `${currentKey}-do-${index}-${node.blocks[index].body.length - 1}`;
                        return true;
                      }
                    }
                  }
                } else if (node.type === "onBlock") {
                  if (!node.body) node.body = [];
                  node.body.push(newNode);
                  newNodeKey = `${currentKey}-${node.body.length - 1}`;
                  return true;
                } else if (node.type === "define") {
                  if (!node.body) node.body = [];
                  node.body.push(newNode);
                  newNodeKey = `${currentKey}-${node.body.length - 1}`;
                  return true;
                } else if (node.type === "forLoop") {
                  if (!node.body) node.body = [];
                  node.body.push(newNode);
                  newNodeKey = `${currentKey}-${node.body.length - 1}`;
                  return true;
                } else if (node.type === "do" || node.type === "node") {
                  if (!node.body) node.body = [];
                  node.body.push(newNode);
                  newNodeKey = `${currentKey}-${node.body.length - 1}`;
                  return true;
                }
                return false;
              }
              const currentNode = nodes[i];
              if (currentNode.type === "define" && currentNode.body) {
                if (findParentAndInsert(currentNode.body, currentKey))
                  return true;
              }
              if (currentNode.type === "forLoop" && currentNode.body) {
                if (findParentAndInsert(currentNode.body, currentKey))
                  return true;
              }
              if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
                if (findParentAndInsert(currentNode.body, currentKey))
                  return true;
              }
              if (currentNode.type === "ifBlock") {
                if (
                  currentNode.thenBranch &&
                  findParentAndInsert(currentNode.thenBranch, `${currentKey}-then`)
                )
                  return true;
                if (
                  currentNode.elseBranch &&
                  findParentAndInsert(currentNode.elseBranch, `${currentKey}-else`)
                )
                  return true;
                if (currentNode.elseifBranches) {
                  for (let j = 0; j < currentNode.elseifBranches.length; j++) {
                    if (
                      findParentAndInsert(
                        currentNode.elseifBranches[j].body,
                        `${currentKey}-elseif-${j}`
                      )
                    )
                      return true;
                  }
                }
              }
              if (
                currentNode.type === "together" &&
                currentNode.blocks
              ) {
                for (let j = 0; j < currentNode.blocks.length; j++) {
                  const block = currentNode.blocks[j];
                  if (
                    block.body &&
                    findParentAndInsert(block.body, `${currentKey}-do-${j}`)
                  )
                    return true;
                }
              }
            }
            return false;
          };
          inserted = findParentAndInsert(newAst);
          }
        } else {
          inserted = insertNode(newAst);
        }
      }

      console.log('[handleAddNode] After insert:', {
        inserted,
        newAstLength: newAst.length,
      });

      let finalUpdatedAST = newAst;
      let mergedIntoFullAst = false;
      if (
        fullAst &&
        fullAst !== ast &&
        astPrefix !== "root" &&
        astPrefix.startsWith("func-")
      ) {
        const funcName = astPrefix.replace("func-", "");
        console.log('[handleAddNode] Attempting to merge into fullAst for func:', funcName);
        const fullASTCopy = JSON.parse(JSON.stringify(fullAst));
        const findAndUpdateFunction = (nodes: ASTNode[]): boolean => {
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (node.type === "define" && node.name === funcName) {
              node.body = newAst;
              return true;
            }
            if (node.type === "define" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
          }
          return false;
        };
        if (findAndUpdateFunction(fullASTCopy)) {
          finalUpdatedAST = fullASTCopy;
          mergedIntoFullAst = true;
        }
        console.log('[handleAddNode] Merge result:', { mergedIntoFullAst });
      } else if (
        fullAst &&
        fullAst !== ast &&
        astPrefix !== "root"
      ) {
        // Handle def/for/do block tabs (astPrefix like "ast-0", "root-0", etc.)
        // Find the node by key and update its body
        console.log('[handleAddNode] Attempting to merge into fullAst for block tab:', astPrefix);
        const fullASTCopy = JSON.parse(JSON.stringify(fullAst));

        const findAndUpdateByKey = (nodes: ASTNode[], keyPrefix: string = "root"): boolean => {
          for (let i = 0; i < nodes.length; i++) {
            const currentKey = `${keyPrefix}-${i}`;
            const node = nodes[i];

            if (currentKey === astPrefix) {
              // Found the node — replace (or initialise) its body. The
              // previous `node.body !== undefined` guard silently
              // dropped the merge when adding the FIRST node into an
              // empty def/for/do, which made the new node land at the
              // root of the script instead of inside the block.
              node.body = newAst;
              console.log('[handleAddNode] Updated body for node at key:', currentKey);
              return true;
            }

            // Recurse into nested structures
            if (node.type === "define" && node.body) {
              if (findAndUpdateByKey(node.body, currentKey)) return true;
            }
            if (node.type === "forLoop" && node.body) {
              if (findAndUpdateByKey(node.body, currentKey)) return true;
            }
            if ((node.type === "do" || node.type === "node") && node.body) {
              if (findAndUpdateByKey(node.body, currentKey)) return true;
            }
          }
          return false;
        };

        if (findAndUpdateByKey(fullASTCopy)) {
          finalUpdatedAST = fullASTCopy;
          mergedIntoFullAst = true;
        }
        console.log('[handleAddNode] Block merge result:', { mergedIntoFullAst, astPrefix });
      } else if (isEventTarget && fullAst) {
        // Handle event AST - combine main AST with updated event AST
        console.log('[handleAddNode] Merging event AST with fullAst');
        // newAst is the updated eventAst, fullAst is the main AST
        finalUpdatedAST = [...fullAst, ...newAst];
        mergedIntoFullAst = true;
        console.log('[handleAddNode] Event merge result:', { mergedIntoFullAst, fullAstLength: fullAst.length, eventAstLength: newAst.length });
      }

      // Generate code for the new node and insert it into the script
      const newNodeCode = blockCode ?? astNodeToCode(newNode);
      // A block has several lines, each as far in as the first.
      const indented = (indent: string) => newNodeCode.split('\n').map((line) => line && indent + line).join('\n');
      let newScript = script || '';
      console.log('[handleAddNode] Generated code for new node:', newNodeCode);

      // Find the insertion point in the script text
      const findCodePosNode = (nodes: ASTNode[], prefix: string, target: string): ASTNode | null => {
        for (let i = 0; i < nodes.length; i++) {
          const key = `${prefix}-${i}`;
          if (key === target) return nodes[i];
          const n = nodes[i];
          if (n.body) { const f = findCodePosNode(n.body, key, target); if (f) return f; }
          if (n.thenBranch) { const f = findCodePosNode(n.thenBranch, `${key}-then`, target); if (f) return f; }
          if (n.elseBranch) { const f = findCodePosNode(n.elseBranch, `${key}-else`, target); if (f) return f; }
          if (n.elseifBranches) {
            for (let j = 0; j < n.elseifBranches.length; j++) {
              if (n.elseifBranches[j].body) { const f = findCodePosNode(n.elseifBranches[j].body, `${key}-elseif-${j}`, target); if (f) return f; }
            }
          }
          if (n.blocks) {
            for (let j = 0; j < n.blocks.length; j++) {
              if (n.blocks[j].body) { const f = findCodePosNode(n.blocks[j].body, `${key}-do-${j}`, target); if (f) return f; }
            }
          }
        }
        return null;
      };

      if (targetKey === astPrefix && fullAst) {
        // Empty parent block (`+` on the tab anchor itself). The body
        // is empty so workingAst has no codePos to anchor against —
        // look up the parent (def / for / do / node) in fullAst and
        // insert just before its closing keyword.
        const parentNode = findCodePosNode(fullAst, 'root', astPrefix);
        if (parentNode?.codePos) {
          const lines = newScript.split('\n');
          const headerLine = lines[parentNode.codePos.startRow] || '';
          const baseIndent = headerLine.match(/^(\s*)/)?.[1] || '';
          const bodyIndent = baseIndent + '  ';
          // Drop the new code on the line immediately above the
          // parent's closing line (codePos.endRow points at that
          // closing line, eg `end`).
          lines.splice(parentNode.codePos.endRow, 0, indented(bodyIndent));
          newScript = lines.join('\n');
        } else {
          newScript = newScript ? newScript + '\n' + newNodeCode : newNodeCode;
        }
      } else if (targetKey && targetKey.includes('-label-') && fullAst) {
        // Branch-label key (`parentId-label-{if|elseif-N|else}` or
        // `parentId-label-do N`) — drop the new code right after the
        // matching header line inside the parent's codePos range.
        const parts = targetKey.split('-label-');
        const parentId = parts[0];
        const labelText = parts[1];
        const parentNode = findCodePosNode(fullAst, 'root', parentId);
        if (parentNode?.codePos) {
          const lines = newScript.split('\n');
          const startRow = parentNode.codePos.startRow;
          const endRow = parentNode.codePos.endRow;
          const baseIndent =
            (lines[startRow] || '').match(/^(\s*)/)?.[1] || '';
          const bodyIndent = baseIndent + '  ';

          // Locate the branch header line. `if` shares the parent's
          // start row; elseif / else / do scan inward for their
          // keyword.
          let headerRow = startRow;
          const elseifMatch = labelText.match(/^elseif-(\d+)$/);
          if (elseifMatch) {
            const idx = parseInt(elseifMatch[1], 10);
            let count = 0;
            for (let r = startRow + 1; r < endRow; r++) {
              const trimmed = (lines[r] || '').trim();
              if (/^elseif\b/.test(trimmed)) {
                if (count === idx) {
                  headerRow = r;
                  break;
                }
                count++;
              }
            }
          } else if (labelText === 'else') {
            for (let r = startRow + 1; r < endRow; r++) {
              if (/^else\b/.test((lines[r] || '').trim())) {
                headerRow = r;
                break;
              }
            }
          } else if (/^do\s+\d+$/.test(labelText)) {
            const idx = parseInt(labelText.split(' ')[1], 10) - 1;
            let count = 0;
            for (let r = startRow + 1; r < endRow; r++) {
              if (/^do\b/.test((lines[r] || '').trim())) {
                if (count === idx) {
                  headerRow = r;
                  break;
                }
                count++;
              }
            }
          }
          // Insert on the line immediately after the branch header.
          lines.splice(headerRow + 1, 0, indented(bodyIndent));
          newScript = lines.join('\n');
        } else {
          newScript = newScript ? newScript + '\n' + newNodeCode : newNodeCode;
        }
      } else if (targetKey && !targetKey.includes('-label-') && workingAst) {
        const origTargetNode = findCodePosNode(workingAst, keyPrefix, targetKey);
        if (origTargetNode?.codePos) {
          const lines = newScript.split('\n');
          const insertLineIdx = insertBefore ? origTargetNode.codePos.startRow : origTargetNode.codePos.endRow + 1;
          const refLine = lines[origTargetNode.codePos.startRow] || '';
          const indent = refLine.match(/^(\s*)/)?.[1] || '';
          lines.splice(insertLineIdx, 0, indented(indent));
          newScript = lines.join('\n');
        } else {
          newScript = newScript ? newScript + '\n' + newNodeCode : newNodeCode;
        }
      } else {
        // No target or label key — append to end
        newScript = newScript ? newScript + '\n' + newNodeCode : newNodeCode;
      }

      // Parse the updated script to get fresh AST with correct positions
      let finalAST: ASTNode[] = finalUpdatedAST;
      try {
        const parsed = await onParseAST(newScript);
        if (Array.isArray(parsed)) finalAST = parsed as ASTNode[];
      } catch (err) {
        // Written, it would make the whole script unreadable.
        throw new Error(`This step cannot be added: ${err instanceof Error ? err.message : String(err)}`);
      }

      console.log('[handleAddNode] Calling onChange with new script length:', newScript.length, 'AST length:', finalAST.length);
      if (onChange) {
        onChange(newScript, finalAST);
        setEditorError(null);

        // Record node usage for recently used tracking
        const nodeType = selectedModule === "core" ? selectedMethod : `${selectedModule}.${selectedMethod}`;
        recordNodeUsage(nodeType);

        // Select the newly added node instead of closing
        if (newNodeKey) {
          setTimeout(() => {
            console.log('[handleAddNode] Selecting newly added node:', newNodeKey);
            if (onNodeSelectRef.current) {
              onNodeSelectRef.current({ node: newNode, key: newNodeKey });
            }
          }, 100);
        } else {
          onClose();
        }
      }
    } catch (e: any) {
      console.error("Error adding node:", e);
      setEditorError(e.message || "Failed to add node");
    }
  }, [onChange, script, ast, addContext, selectedModule, selectedMethod, methodMetadata, addFormValues, onClose, astPrefix, fullAst, eventAst, onParseAST, recordNodeUsage]);

  const confirmDelete = useCallback(async () => {
    setShowDeleteConfirm(false);
    if (!onChange || !script || !ast || !resolvedSelectedNode || !nodeKey) return;

    const newAst = JSON.parse(JSON.stringify(ast));
    const deleteNode = (
      nodes: ASTNode[],
      keyToDelete: string,
      parentKey: string = astPrefix
    ): boolean => {
      for (let i = 0; i < nodes.length; i++) {
        const currentKey = `${parentKey}-${i}`;
        if (currentKey === keyToDelete) {
          nodes.splice(i, 1);
          return true;
        }
        const node = nodes[i];
        if (node.type === "define" && node.body) {
          if (deleteNode(node.body, keyToDelete, currentKey))
            return true;
        }
        if (node.type === "forLoop" && node.body) {
          if (deleteNode(node.body, keyToDelete, currentKey))
            return true;
        }
        if ((node.type === "do" || node.type === "node") && node.body) {
          if (deleteNode(node.body, keyToDelete, currentKey))
            return true;
        }
        if (node.type === "ifBlock") {
          if (
            node.thenBranch &&
            deleteNode(node.thenBranch, keyToDelete, `${currentKey}-then`)
          )
            return true;
          if (
            node.elseBranch &&
            deleteNode(node.elseBranch, keyToDelete, `${currentKey}-else`)
          )
            return true;
          if (node.elseifBranches) {
            for (let j = 0; j < node.elseifBranches.length; j++) {
              if (
                deleteNode(
                  node.elseifBranches[j].body,
                  keyToDelete,
                  `${currentKey}-elseif-${j}`
                )
              )
                return true;
            }
          }
        }
        if (node.type === "together" && node.blocks) {
          for (let j = 0; j < node.blocks.length; j++) {
            const block = node.blocks[j];
            if (
              block.body &&
              deleteNode(block.body, keyToDelete, `${currentKey}-do-${j}`)
            )
              return true;
          }
        }
        if (node.type === "onBlock" && node.body) {
          if (deleteNode(node.body, keyToDelete, currentKey))
            return true;
        }
      }
      return false;
    };

    if (deleteNode(newAst, nodeKey)) {
      let finalUpdatedAST = newAst;
      if (
        fullAst &&
        fullAst !== ast &&
        astPrefix !== "root" &&
        astPrefix.startsWith("func-")
      ) {
        const funcName = astPrefix.replace("func-", "");
        const fullASTCopy = JSON.parse(JSON.stringify(fullAst));
        const findAndUpdateFunction = (nodes: ASTNode[]): boolean => {
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (node.type === "define" && node.name === funcName) {
              node.body = newAst;
              return true;
            }
            if (node.type === "define" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
          }
          return false;
        };
        if (findAndUpdateFunction(fullASTCopy)) {
          finalUpdatedAST = fullASTCopy;
        }
      }
      const success = await updateCodeAndNotify(finalUpdatedAST);
      if (success) onClose();
    }
  }, [onChange, script, ast, selectedNode, nodeKey, astPrefix, fullAst, onClose, updateCodeAndNotify]);

  const handleNodeFormChange = useCallback(
    async (data: any) => {
      if (
        !onChange ||
        !script ||
        !ast ||
        !resolvedSelectedNode ||
        !nodeKey
      )
        return;

      // Use actual metadata if available, otherwise fallback to generic
      // args metadata for commands. Accept both AST type aliases ("command"
      // and "commandCall") — without "commandCall" the form panel renders
      // for a bare command node (e.g. `log "hello"`), the user types,
      // triggerSubmit fires, but functionMetadata is null here, the function
      // early-returns, no AST mutation happens, and the canvas stays stale.
      // updateNodeFromFormData below already handles both type names.
      const isCommandNode =
        resolvedSelectedNode.type === "command" ||
        resolvedSelectedNode.type === "commandCall";
      const functionMetadata = metadata?.functionMetadata || (isCommandNode ? {
        description: resolvedSelectedNode.name,
        parameters: [
          {
            name: "args",
            label: "Arguments",
            dataType: "any",
            formInputType: "json",
            required: false,
            children: {
              name: "arg",
              dataType: "any",
              formInputType: "string",
              required: false
            }
          }
        ]
      } : null);

      if (!functionMetadata) return;

      const updatedAST = updateNodeFromFormData(
        ast,
        nodeKey,
        resolvedSelectedNode!,
        data,
        functionMetadata,
        astPrefix
      );
      let finalUpdatedAST = updatedAST;
      if (fullAst && fullAst !== ast && nodeKey.startsWith("func-")) {
        const funcName = nodeKey.split("-")[1];
        const fullASTCopy = JSON.parse(JSON.stringify(fullAst));
        const findAndUpdateFunction = (nodes: ASTNode[]): boolean => {
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (node.type === "define" && node.name === funcName) {
              node.body = updatedAST;
              return true;
            }
            if (node.type === "define" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if (node.type === "forLoop" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if ((node.type === "do" || node.type === "node") && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if (node.type === "onBlock" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if (node.type === "ifBlock") {
              if (node.thenBranch && findAndUpdateFunction(node.thenBranch))
                return true;
              if (node.elseBranch && findAndUpdateFunction(node.elseBranch))
                return true;
              if (node.elseifBranches) {
                for (let j = 0; j < node.elseifBranches.length; j++) {
                  if (findAndUpdateFunction(node.elseifBranches[j].body)) return true;
                }
              }
            }
          }
          return false;
        };
        if (findAndUpdateFunction(fullASTCopy)) {
          finalUpdatedAST = fullASTCopy;
        }
      }
      updateCodeAndNotify(finalUpdatedAST);
    },
    [onChange, script, ast, fullAst, selectedNode, nodeKey, metadata, updateCodeAndNotify, astPrefix]
  );

  const handleNodeObjectChange = useCallback(
    async (updatedNode: ASTNode) => {
      if (!onChange || !script || !ast || !resolvedSelectedNode || !nodeKey) return;
      const updatedAST = JSON.parse(JSON.stringify(ast));
      let normalizedKey = nodeKey;
      if (nodeKey.startsWith("func-")) {
        const parts = nodeKey.split("-");
        if (parts.length >= 3) {
          normalizedKey = parts.slice(2).join("-");
          normalizedKey = `root-${normalizedKey}`;
        }
      }
      const updateNode = (
        nodes: ASTNode[],
        key: string,
        parentKey: string = astPrefix
      ): boolean => {
        for (let i = 0; i < nodes.length; i++) {
          const currentKey = `${parentKey}-${i}`;
          if (currentKey === key) {
            if (nodes[i].codePos && !updatedNode.codePos) {
              updatedNode.codePos = nodes[i].codePos;
            }
            nodes[i] = updatedNode;
            return true;
          }
          const currentNode = nodes[i];
          if (currentNode.type === "define" && currentNode.body) if (updateNode(currentNode.body, key, currentKey)) return true;
          if (currentNode.type === "forLoop" && currentNode.body) if (updateNode(currentNode.body, key, currentKey)) return true;
          if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) if (updateNode(currentNode.body, key, currentKey)) return true;
          if (currentNode.type === "onBlock" && currentNode.body) if (updateNode(currentNode.body, key, currentKey)) return true;
          if (currentNode.type === "ifBlock") {
            if (currentNode.thenBranch && updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
            if (currentNode.elseBranch && updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
            if (currentNode.elseifBranches) {
              for (let j = 0; j < currentNode.elseifBranches.length; j++) {
                if (updateNode(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
              }
            }
          }
        }
        return false;
      };
      updateNode(updatedAST, normalizedKey);
      let finalUpdatedAST = updatedAST;
      if (fullAst && fullAst !== ast && nodeKey.startsWith("func-")) {
        const funcName = nodeKey.split("-")[1];
        const fullASTCopy = JSON.parse(JSON.stringify(fullAst));
        const findAndUpdateFunction = (nodes: ASTNode[]): boolean => {
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i];
            if (node.type === "define" && node.name === funcName) {
              node.body = updatedAST;
              return true;
            }
            if (node.type === "define" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if (node.type === "forLoop" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if ((node.type === "do" || node.type === "node") && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if (node.type === "onBlock" && node.body) {
              if (findAndUpdateFunction(node.body)) return true;
            }
            if (node.type === "ifBlock") {
              if (node.thenBranch && findAndUpdateFunction(node.thenBranch))
                return true;
              if (node.elseBranch && findAndUpdateFunction(node.elseBranch))
                return true;
              if (node.elseifBranches) {
                for (let j = 0; j < node.elseifBranches.length; j++) {
                  if (findAndUpdateFunction(node.elseifBranches[j].body)) return true;
                }
              }
            }
          }
          return false;
        };
        if (findAndUpdateFunction(fullASTCopy)) {
          finalUpdatedAST = fullASTCopy;
        }
      }
      updateCodeAndNotify(finalUpdatedAST);
    },
    [onChange, script, ast, fullAst, selectedNode, nodeKey, updateCodeAndNotify, astPrefix]
  );

  const handleCommandFormChange = useCallback(
    async (data: any) => {
      if (
        !onChange ||
        !script ||
        !ast ||
        !resolvedSelectedNode ||
        !nodeKey ||
        !metadata?.functionMetadata
      )
        return;
      const updatedAST = updateNodeFromFormData(
        ast,
        `${nodeKey}-0`,
        resolvedSelectedNode.command!,
        data,
        metadata.functionMetadata,
        astPrefix
      );
      updateCodeAndNotify(updatedAST);
    },
    [onChange, script, ast, resolvedSelectedNode, nodeKey, metadata, updateCodeAndNotify, astPrefix]
  );

  // In a block's own tab `ast` is only what is inside the block; the block itself is in `fullAst`.
  const isBlockTab = !!fullAst && fullAst !== ast && !astPrefix.startsWith("func-");

  const handleForLoopFormChange = useCallback(
    async (data: any) => {
      if (!onChange || !script || !ast || !resolvedSelectedNode || !nodeKey) return;
      const updatedAST = isBlockTab
        ? updateForLoopNodeFromFormData(fullAst!, nodeKey, data, "root")
        : updateForLoopNodeFromFormData(ast, nodeKey, data, astPrefix);
      updateCodeAndNotify(updatedAST);
    },
    [onChange, script, ast, fullAst, isBlockTab, selectedNode, nodeKey, updateCodeAndNotify, astPrefix]
  );

  const handleNodeBlockFormChange = useCallback(
    async (data: { label?: string; icon?: string }) => {
      if (!onChange || !script || !ast || !resolvedSelectedNode || !nodeKey) return;
      const updatedAST = isBlockTab
        ? updateNodeBlockFromFormData(fullAst!, nodeKey, data, "root")
        : updateNodeBlockFromFormData(ast, nodeKey, data, astPrefix);
      updateCodeAndNotify(updatedAST);
    },
    [onChange, script, ast, fullAst, isBlockTab, selectedNode, nodeKey, updateCodeAndNotify, astPrefix]
  );

  // Used by external sync logic (host's onChange may re-enter; this ref tells
  // the rest of NodeEditor that the prompt_block edit is mid-debounce so it
  // won't reset the form during the round-trip).
  const isUpdatingPromptRef = React.useRef(false);

  // Styles
  const editorStyle = useMemo(() => {
    const style: React.CSSProperties = {};
    if (placement === "right" || placement === "left") {
      style.width = width;
      style.flex = `0 0 ${width}px`;
    } else if (placement === "bottom") {
      style.height = height;
      style.flex = `0 0 ${height}px`;
      style.width = "100%";
    }
    return style;
  }, [placement, width, height]);

  const resizeHandleStyle = useMemo(() => {
    const style: React.CSSProperties = {};
    const handleSize = 10;
    if (placement === "right") {
      style.left = -handleSize / 2;
      style.width = handleSize;
      style.height = "100%";
      style.top = 0;
      style.cursor = "col-resize";
    } else if (placement === "left") {
      style.right = -handleSize / 2;
      style.width = handleSize;
      style.height = "100%";
      style.top = 0;
      style.cursor = "col-resize";
    } else if (placement === "bottom") {
      style.top = -handleSize / 2;
      style.height = handleSize;
      style.width = "100%";
      style.left = 0;
      style.cursor = "row-resize";
    }
    return style;
  }, [placement]);

  // Helper to find nodes by key in AST - generates keys the same way as renderNodes
  const findNodesByKeys = useCallback((keys: string[], nodes: ASTNode[]): { node: ASTNode; nodeKey: string }[] => {
    const result: { node: ASTNode; nodeKey: string }[] = [];
    const findInNodes = (nodeList: ASTNode[], parentKey: string) => {
      for (let i = 0; i < nodeList.length; i++) {
        const node = nodeList[i];
        const nodeKey = `${parentKey}-${i}`;

        if (keys.includes(nodeKey)) {
          result.push({ node, nodeKey });
        }

        // Check children with the same key generation pattern as renderNodes
        if (node.body) findInNodes(node.body, nodeKey);
        if (node.thenBranch) findInNodes(node.thenBranch, `${nodeKey}-then`);
        if (node.elseBranch) findInNodes(node.elseBranch, `${nodeKey}-else`);
        if (node.elseifBranches) {
          node.elseifBranches.forEach((branch, branchIdx: number) => {
            if (branch.body) findInNodes(branch.body, `${nodeKey}-elseif-${branchIdx}`);
          });
        }
      }
    };
    findInNodes(nodes, "root");
    return result;
  }, []);

  // SET MULTIPLE bundle — synthetic node from the canvas. Render the
  // dedicated bundle editor (one accordion per assignment) instead of
  // the regular per-node forms.
  if (
    !addContext &&
    selectedNode &&
    (selectedNode as any).type === "setMultipleBundle"
  ) {
    const bundle = selectedNode as any as {
      children: ASTNode[];
      childKeys: string[];
    };
    return (
      <SetMultipleEditor
        bundle={bundle}
        bundleKey={nodeKey ?? null}
        script={script}
        ast={ast}
        fullAst={fullAst}
        astPrefix={astPrefix}
        onChange={onChange}
        onClose={onClose}
        availableNodeEditorPosition={availableNodeEditorPosition}
      />
    );
  }

  // Multi-selection view
  if (isMultiSelection && !addContext) {
    const selectedNodes = findNodesByKeys(selectedNodeKeys, fullAst || ast || []);
    return (
      <div
        className={`panel-rp-node-editor placement-${placement}`}
        style={{ height: "100%", width: "100%" }}
      >
        <NodeEditorHeader
          selectedNode={null}
          nodeKey={null}
          metadata={null}
          placement={placement}
          onPlacementChange={onSettingChange}
          onClose={onClose}
          titleOverride={`${selectedNodeKeys.length} Nodes Selected`}
          availableNodeEditorPosition={availableNodeEditorPosition}
          showPlacementControls={false}
        />
        <div className="panel-rp-node-editor__content">
          <MultiSelectionView
            selectedNodes={selectedNodes}
            onNodeSelect={onNodeSelect}
          />
        </div>
      </div>
    );
  }

  if (!resolvedSelectedNode && !addContext) {
    return null;
  }

  // Add Mode Render
  if (addContext) {
    return (
      <AddModePanel
        placement={placement}
        onSettingChange={onSettingChange}
        onClose={onClose}
        addModules={addModules}
        selectedModule={selectedModule}
        setSelectedModule={setSelectedModule}
        moduleMethods={moduleMethods}
        selectedMethod={selectedMethod}
        setSelectedMethod={setSelectedMethod}
        methodMetadata={methodMetadata}
        addFormValues={addFormValues}
        setAddFormValues={setAddFormValues}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        searchResults={searchResults}
        groupedModules={groupedModules}
        scoredRecentlyUsedNodes={scoredRecentlyUsedNodes}
        expandedCategories={expandedCategories}
        setExpandedCategories={setExpandedCategories}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        script={script}
        onScriptChange={onScriptChange}
        onNodeSelect={onNodeSelect}
        fullAst={fullAst}
        ast={ast}
        handleAddNode={handleAddNode}
        error={editorError}
        availableNodeEditorPosition={availableNodeEditorPosition}
        previewNodeCode={previewNodeCode}
      />
    );
  }

  // Regular Edit Mode Render
  return (
    <div
      className={`panel-rp-node-editor placement-${placement}`}
      style={{ height: "100%", width: "100%" }}
    >
      <NodeEditorHeader
        selectedNode={resolvedSelectedNode}
        nodeKey={nodeKey}
        metadata={metadata}
        placement={placement}
        onPlacementChange={onSettingChange}
        onClose={onClose}
        availableNodeEditorPosition={availableNodeEditorPosition}
        showPlacementControls={false}
      />
      <NodeEditorTabs
        activeTab={activeTab}
        onTabChange={setActiveTab}
        showDebugTab={showDebugTab}
        showFormTab={!!formManifest && formManifest.inputs.length > 0}
        formInputCount={formManifest?.inputs.length ?? 0}
      />

      {editorError && (
        <div className="panel-rp-node-editor__error" style={{ margin: '0 1.25rem 1rem' }}>
          {editorError}
        </div>
      )}

      <div className="panel-rp-node-editor__content">
        {activeTab === "configure" && (
          <>
            {resolvedSelectedNode.type === "forLoop" && (
              <div className="panel-rp-node-editor__section">
                <div className="panel-rp-node-editor__label">Loop Properties:</div>
                <div className="panel-rp-node-editor__value">
                  <ForLoopNodeForm node={resolvedSelectedNode} nodeKey={nodeKey} ast={ast} onChange={handleForLoopFormChange} />
                </div>
              </div>
            )}

            {resolvedSelectedNode.type === "node" && (
              <NodeBlockForm
                node={resolvedSelectedNode}
                onChange={handleNodeBlockFormChange}
              />
            )}

            {resolvedSelectedNode.type !== "comment" &&
              (resolvedSelectedNode.type === "assignment" ||
                (resolvedSelectedNode.type === "command" && resolvedSelectedNode.name === "assign") ||
                (resolvedSelectedNode.type === "command" && resolvedSelectedNode.name === "set") ||
                resolvedSelectedNode.type === "command" ||
                // `commandCall` is the parser's preferred shape for
                // module-method calls (`log`, `say`, `emit`, `module.fn`,
                // …) — semantically identical to `command` here, just a
                // different label. Without this, clicking any
                // commandCall on the canvas opens an empty Configure tab
                // because the gate drops through entirely. Other places
                // in the codebase already alias the two (see
                // `nodeUtils.tsx` getNodeIcon / getNodeTypeLabel).
                resolvedSelectedNode.type === "commandCall") && (
                <div className="panel-rp-node-editor__section">
                  {resolvedSelectedNode.type === "assignment" ||
                   (resolvedSelectedNode.type === "command" && resolvedSelectedNode.name === "assign") ||
                   (resolvedSelectedNode.type === "command" && resolvedSelectedNode.name === "set") ? (
                    <div className="panel-rp-node-editor__value">
                      <AssignmentNodeForm
                        node={resolvedSelectedNode}
                        ast={ast}
                        onChange={async (data) => {
                          if (!onChange || !script || !ast || !resolvedSelectedNode || !nodeKey) return;
                          // For assign/set commands we hold a live ref to
                          // the node (`resolvedSelectedNode` shares object
                          // identity with the full AST), so mutate args in
                          // place and hand the FULL ast to the converter.
                          // Cloning a sub-tab body subset and feeding it to
                          // PatchPlanner would mark the unrelated top-level
                          // statements as deletions and wipe the script.
                          if (
                            resolvedSelectedNode.type === "command" &&
                            (resolvedSelectedNode.name === "assign" ||
                              resolvedSelectedNode.name === "set")
                          ) {
                            applyAssignmentFormDataToCommandNode(resolvedSelectedNode, data);
                            await updateCodeAndNotify(fullAst || ast);
                            return;
                          }
                          const updatedAST = updateAssignmentNodeFromFormData(ast, nodeKey, data, astPrefix);
                          await updateCodeAndNotify(updatedAST);
                        }}
                      />
                    </div>
                  ) : (
                    <div className="panel-rp-node-editor__value">
                      <NodeForm
                        // `getNodeMetadataSync` always returns a non-null
                        // object (at minimum `{}`) when a node is
                        // selected, so the previous `metadata || {…}`
                        // fallback never triggered for built-in
                        // commandCalls like `log` / `say` / `print` —
                        // the form rendered "No parameters available"
                        // even though we wanted the generic args row.
                        // Gate on `functionMetadata` presence instead.
                        metadata={metadata?.functionMetadata ? metadata : {
                          functionMetadata: {
                            description: resolvedSelectedNode.name,
                            parameters: [
                              {
                                name: "args",
                                label: "Arguments",
                                dataType: "any",
                                formInputType: "json",
                                required: false,
                                children: {
                                  name: "arg",
                                  dataType: "any",
                                  formInputType: "string",
                                  required: false
                                }
                              }
                            ]
                          }
                        }}
                        nodeKey={nodeKey}
                        node={resolvedSelectedNode}
                        onChange={handleNodeFormChange}
                        ast={fullAst || ast}
                      />
                    </div>
                  )}
                </div>
              )}

            {/* Simple editors for the AST node types that fall through
                the assignment / command gate above — ifBlock, forBlock,
                doBlock, defineFunction, togetherBlock, onBlock, emit,
                expressionStatement. Without these, every block-shaped
                node opened with an empty Configure tab.
                Mutations live-edit `resolvedSelectedNode` (which shares
                identity with the host's full AST) and re-emit through
                `onAstToCode` via `updateCodeAndNotify` — same pattern
                as the assignment branch. */}
            {SimpleNodeEditorFor({
              // The node in the tree that is written back: `resolvedSelectedNode`
              // may be an older copy, or the header card of a block's own tab.
              node: (nodeKey && findNodeInAST(nodeKey, fullAst || ast || [])) || resolvedSelectedNode,
              onCommit: () => updateCodeAndNotify(fullAst || ast || []),
              // Surrounding AST for the structured ConditionEditor's
              // $variable autocomplete (operand inputs in if/elseif rows).
              ast: fullAst || ast || [],
              // v3: type-aware right operand uses the manifest to pick
              // the right input (number / select / collapsed-bool); live
              // TRUE/FALSE badges use formValues to evaluate against the
              // user's current Form-tab inputs.
              //
              // Fallback path: when the host doesn't supply a manifest
              // (or its own extractor returns null) but the script has
              // plain `@type` decorators in source, synthesize a minimal
              // manifest so the typed dispatcher still kicks in. Cheap
              // regex scan, runs only when the host hasn't provided one.
              formManifest:
                formManifest && formManifest.inputs && formManifest.inputs.length > 0
                  ? formManifest
                  : script
                    ? synthesizeManifestFromSource(script)
                    : formManifest,
              formValues,
            })}

            {resolvedSelectedNode.type === "prompt_block" && nodeKey && ast && (
              <PromptBlockForm
                node={resolvedSelectedNode}
                nodeKey={nodeKey}
                ast={ast}
                astPrefix={astPrefix}
                onCommit={(updated) => {
                  isUpdatingPromptRef.current = true;
                  return Promise.resolve(updateCodeAndNotify(updated)).finally(
                    () => {
                      isUpdatingPromptRef.current = false;
                    }
                  );
                }}
              />
            )}

          </>
        )}

        {activeTab === "result" && (
          <div className="panel-rp-node-editor__section">
            <div
              style={{
                fontSize: "0.7rem",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                color: "var(--robinpath-text-muted, #71717a)",
                marginBottom: "0.5rem",
              }}
            >
              Last value ($)
            </div>
            {nodeFlowEntry?.result !== undefined ? (
              <pre
                style={{
                  margin: 0,
                  padding: "0.5rem 0.625rem",
                  background: "var(--robinpath-bg-input, #1f1f23)",
                  border: "1px solid var(--robinpath-border-main, #3a3a3a)",
                  borderRadius: "0.25rem",
                  color: "var(--robinpath-text-main, #e4e4e7)",
                  fontSize: "0.75rem",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  maxHeight: "320px",
                  overflow: "auto",
                  fontFamily: "inherit",
                }}
              >
                {(() => {
                  const v = nodeFlowEntry.result;
                  if (v === null) return "null";
                  if (typeof v === "string") return v;
                  try {
                    return JSON.stringify(v, null, 2);
                  } catch {
                    return String(v);
                  }
                })()}
              </pre>
            ) : (
              <div
                style={{
                  fontSize: "0.75rem",
                  color: "var(--robinpath-text-muted, #71717a)",
                  fontStyle: "italic",
                }}
              >
                {nodeFlowEntry?.status === "running"
                  ? "Running…"
                  : nodeFlowEntry?.status === "error"
                  ? nodeFlowEntry.error || "Error"
                  : nodeFlowEntry?.status === "done"
                  ? "Ran with no return value"
                  : "Run this node to see its last value."}
              </div>
            )}
            {nodeFlowEntry?.durationMs != null && (
              <div
                style={{
                  marginTop: "0.5rem",
                  fontSize: "0.7rem",
                  color: "var(--robinpath-text-muted, #71717a)",
                }}
              >
                {nodeFlowEntry.durationMs}ms
              </div>
            )}
          </div>
        )}

        {activeTab === "info" && (
          <InfoTabContent
            node={resolvedSelectedNode}
            nodeKey={nodeKey}
            ast={ast}
            fullAst={fullAst}
            metadata={metadata}
            loadingMetadata={loadingMetadata}
            onChange={onChange}
            script={script}
            updateCodeAndNotify={updateCodeAndNotify}
            comments={comments}
            inlineComment={inlineComment}
            onCommentsChange={handleCommentsChange}
            onInlineCommentChange={handleInlineCommentChange}
          />
        )}

        {activeTab === "debug" && (
          <>
            {/* Day-10: per-node source preview. Shows the script slice
                that THIS node occupies (via codePos). Answers the user's
                literal request — "each block have debug you can see what
                that block contains of code." Falls back gracefully when
                the node has no codePos (synthetic / mid-mutation). */}
            <div className="panel-rp-node-editor__section">
              <NodeSourcePreview node={resolvedSelectedNode} script={script ?? ""} />
            </div>
            <div className="panel-rp-node-editor__section">
              <ObjectEditor value={resolvedSelectedNode} onChange={handleNodeObjectChange} label="Full Node:" />
            </div>
            <div className="panel-rp-node-editor__section">
              <button onClick={() => handleConvertASTToCode(ast, fullAst)} className="panel-rp-node-editor__convert-button">Convert AST to Code</button>
            </div>
          </>
        )}

        {/* Form tab — only renders when the script declares form inputs.
            Same `<ScriptForm>` the in-page Form view and RunAutomationModal
            use, so a value typed here is visible everywhere through the
            shared values map the host owns. Hosts that don't pass
            `formManifest` (or pass an empty one) won't see this tab
            because `showFormTab` is gated on `inputs.length > 0`. */}
        {activeTab === "form" && formManifest && formManifest.inputs.length > 0 && (
          <div className="panel-rp-node-editor__section">
            <ScriptForm
              manifest={formManifest}
              values={formValues ?? {}}
              onChange={(next) => onFormChange?.(next)}
              listCredentials={listCredentials}
              onCreateCredential={onCreateCredential}
            />
          </div>
        )}
      </div>

      {/* Panel-level footer — Delete is destructive, so it lives at
          the bottom of the panel, NOT inline under the configure form.
          When the parent provides `onDeleteSelected`, we route through
          the shared `useNodeDeletion` source-splice path (handles
          decorators and flat block openers correctly). Falls back to
          the legacy in-component AST-splice + confirmation modal only
          if the parent didn't wire the callback. */}
      <div className="panel-rp-node-editor__panel-footer">
        <button
          className="panel-rp-node-editor__delete-button"
          onClick={() => {
            if (onDeleteSelected && resolvedSelectedNode) {
              onDeleteSelected(resolvedSelectedNode);
              onClose();
              return;
            }
            // Legacy fallback (no source-splice wired) — keep the
            // confirmation modal to avoid surprise deletes.
            setShowDeleteConfirm(true);
          }}
        >
          Delete Node
        </button>
      </div>

      {/* Confirmation modal only fires when the parent didn't provide
          `onDeleteSelected`. Modern callers (RobinPathGraphSection)
          always wire it; this branch survives only for embedded usages
          that haven't migrated yet. */}
      {!onDeleteSelected && (
        <ConfirmationModal
          isOpen={showDeleteConfirm}
          title="Delete Node"
          message="Are you sure you want to delete this node? This action cannot be undone."
          onConfirm={confirmDelete}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </div>
  );
}
