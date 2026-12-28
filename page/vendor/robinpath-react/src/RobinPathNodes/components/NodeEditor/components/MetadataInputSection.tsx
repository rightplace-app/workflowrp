import React from "react";
import type { ASTNode } from "../../../types";
import type { DecoratorInfo } from "../../../utils/metadataUtils";

interface MetadataInputSectionProps {
  node: ASTNode;
  nodeKey: string;
  ast: ASTNode[];
  fullAst?: ASTNode[];
  decoratorMetadata?: DecoratorInfo[];
  onChange?: (script: string, ast: ASTNode[]) => void;
  script?: string;
  updateCodeAndNotify: (ast: ASTNode[]) => Promise<unknown>;
}

type DecoratorArg = { name: string; args?: Array<{ type?: string; value?: unknown }> };

export function MetadataInputSection({
  node,
  nodeKey,
  ast,
  fullAst,
  decoratorMetadata,
  onChange,
  script,
  updateCodeAndNotify,
}: MetadataInputSectionProps) {
  // Get existing values from props
  type DecoratorWithArgs = { name: string; args?: Array<{ type?: string; value?: unknown }> };
  const decorators = node.decorators as DecoratorWithArgs[] | undefined;
  const existingTitle = decoratorMetadata?.find((d) => d.name === "title")?.value ||
                        decorators?.find((d) => d.name === "title")?.args?.[0]?.value || "";
  const existingDescription = decoratorMetadata?.find((d) => d.name === "description" || d.name === "desc")?.value ||
                              decorators?.find((d) => d.name === "description" || d.name === "desc")?.args?.[0]?.value || "";

  const [title, setTitle] = React.useState(String(existingTitle || ""));
  const [description, setDescription] = React.useState(String(existingDescription || ""));
  const titleTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const descriptionTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);

  // Track the last values we sent to handle race conditions
  // These refs persist across renders and aren't affected by stale AST props
  const lastSentTitleRef = React.useRef<string | null>(null);
  const lastSentDescRef = React.useRef<string | null>(null);
  const lastNodeKeyRef = React.useRef<string | null>(null);

  // Reset refs only when switching to a different node
  React.useEffect(() => {
    if (lastNodeKeyRef.current !== nodeKey) {
      lastNodeKeyRef.current = nodeKey;
      lastSentTitleRef.current = null;
      lastSentDescRef.current = null;
      setTitle(String(existingTitle || ""));
      setDescription(String(existingDescription || ""));
    }
  }, [nodeKey, existingTitle, existingDescription]);

  // Sync local state with props when values change from external source
  // (only if we haven't sent updates - i.e., refs are null)
  React.useEffect(() => {
    if (lastSentTitleRef.current === null) {
      setTitle(String(existingTitle || ""));
    }
    if (lastSentDescRef.current === null) {
      setDescription(String(existingDescription || ""));
    }
  }, [existingTitle, existingDescription]);

  const addOrUpdateDecorator = React.useCallback(async (decoratorName: string, value: string) => {
    if (!onChange || !script || !ast || !node || !nodeKey) return;

    // Track what we're sending
    if (decoratorName === "title") {
      lastSentTitleRef.current = value;
    } else if (decoratorName === "description") {
      lastSentDescRef.current = value;
    }

    // Check if we're editing the parent function node itself (func-name format, exactly 2 parts)
    // vs a child node inside a function (func-name-index format, 3+ parts)
    const isFuncKey = nodeKey.startsWith("func-");
    const funcKeyParts = nodeKey.split("-");
    const isParentFuncNode = isFuncKey && funcKeyParts.length === 2;
    const isChildInFunc = isFuncKey && funcKeyParts.length >= 3;

    // For parent function node, we update directly in fullAst
    if (isParentFuncNode && fullAst) {
      const funcName = funcKeyParts[1];
      const fullASTCopy = JSON.parse(JSON.stringify(fullAst));

      const findAndUpdateDefine = (nodes: ASTNode[]): boolean => {
        for (let i = 0; i < nodes.length; i++) {
          const nodeItem = nodes[i];
          if (nodeItem.type === "define" && nodeItem.name === funcName) {
            const targetNode = nodeItem;
            if (!targetNode.decorators) {
              targetNode.decorators = [];
            }

            // Get current values
            const decoratorsList = targetNode.decorators as DecoratorArg[];
            const astTitle = decoratorsList.find((d) => d.name === "title")?.args?.[0]?.value || "";
            const astDesc = decoratorsList.find((d) => d.name === "description" || d.name === "desc")?.args?.[0]?.value || "";
            const currentTitle = lastSentTitleRef.current !== null ? lastSentTitleRef.current : astTitle;
            const currentDesc = lastSentDescRef.current !== null ? lastSentDescRef.current : astDesc;

            // Filter and rebuild decorators
            const otherDecorators = decoratorsList.filter((d) =>
              d.name !== "title" && d.name !== "description" && d.name !== "desc"
            );
            const newDecorators: DecoratorArg[] = [];
            if (String(currentTitle).trim()) {
              newDecorators.push({ name: "title", args: [{ type: "string", value: currentTitle }] });
            }
            if (String(currentDesc).trim()) {
              newDecorators.push({ name: "description", args: [{ type: "string", value: currentDesc }] });
            }
            (targetNode as { decorators: DecoratorArg[] }).decorators = [...newDecorators, ...otherDecorators];
            return true;
          }
          // Recurse into nested structures
          if (nodeItem.type === "define" && nodeItem.body) {
            if (findAndUpdateDefine(nodeItem.body)) return true;
          }
          if (nodeItem.type === "forLoop" && nodeItem.body) {
            if (findAndUpdateDefine(nodeItem.body)) return true;
          }
          if ((nodeItem.type === "do" || nodeItem.type === "node") && nodeItem.body) {
            if (findAndUpdateDefine(nodeItem.body)) return true;
          }
          if (nodeItem.type === "onBlock" && nodeItem.body) {
            if (findAndUpdateDefine(nodeItem.body)) return true;
          }
          if (nodeItem.type === "ifBlock") {
            if (nodeItem.thenBranch && findAndUpdateDefine(nodeItem.thenBranch)) return true;
            if (nodeItem.elseBranch && findAndUpdateDefine(nodeItem.elseBranch)) return true;
            if (nodeItem.elseifBranches) {
              for (let j = 0; j < nodeItem.elseifBranches.length; j++) {
                if (findAndUpdateDefine(nodeItem.elseifBranches[j].body)) return true;
              }
            }
          }
        }
        return false;
      };

      if (findAndUpdateDefine(fullASTCopy)) {
        await updateCodeAndNotify(fullASTCopy);
      }
      return;
    }

    // Helper function to update decorators on a node
    const updateNodeDecorators = (nodes: ASTNode[], key: string, parentKey: string = "root"): boolean => {
      for (let i = 0; i < nodes.length; i++) {
        const currentKey = `${parentKey}-${i}`;
        if (currentKey === key) {
          const targetNode = nodes[i];
          if (!targetNode.decorators) {
            targetNode.decorators = [];
          }

          // Get current values - use our tracked refs if set, otherwise from AST
          const decoratorsList = targetNode.decorators as DecoratorArg[];
          const astTitle = decoratorsList.find((d) => d.name === "title")?.args?.[0]?.value || "";
          const astDesc = decoratorsList.find((d) => d.name === "description" || d.name === "desc")?.args?.[0]?.value || "";

          const currentTitle = lastSentTitleRef.current !== null ? lastSentTitleRef.current : astTitle;
          const currentDesc = lastSentDescRef.current !== null ? lastSentDescRef.current : astDesc;

          // Filter out ALL title and description decorators
          const otherDecorators = decoratorsList.filter((d) =>
            d.name !== "title" && d.name !== "description" && d.name !== "desc"
          );

          // Build fresh decorators array with current values. The
          // `type: "string"` is REQUIRED — without it the printer
          // emits the value as a bare identifier (e.g. `@title myTitle`)
          // instead of a quoted string (`@title "myTitle"`), which then
          // round-trips to a different shape and the form appears to
          // "lose" the value on the next read.
          const newDecorators: DecoratorArg[] = [];
          if (String(currentTitle).trim()) {
            newDecorators.push({
              name: "title",
              args: [{ type: "string", value: currentTitle }]
            });
          }
          if (String(currentDesc).trim()) {
            newDecorators.push({
              name: "description",
              args: [{ type: "string", value: currentDesc }]
            });
          }

          (targetNode as { decorators: DecoratorArg[] }).decorators = [...newDecorators, ...otherDecorators];
          return true;
        }

        const currentNode = nodes[i];
        if (currentNode.type === "define" && currentNode.body)
          if (updateNodeDecorators(currentNode.body, key, currentKey)) return true;
        if (currentNode.type === "forLoop" && currentNode.body)
          if (updateNodeDecorators(currentNode.body, key, currentKey)) return true;
        if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body)
          if (updateNodeDecorators(currentNode.body, key, currentKey)) return true;
        if (currentNode.type === "onBlock" && currentNode.body)
          if (updateNodeDecorators(currentNode.body, key, currentKey)) return true;
        if (currentNode.type === "ifBlock") {
          if (currentNode.thenBranch && updateNodeDecorators(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
          if (currentNode.elseBranch && updateNodeDecorators(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
          if (currentNode.elseifBranches) {
            for (let j = 0; j < currentNode.elseifBranches.length; j++) {
              if (updateNodeDecorators(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
            }
          }
        }
        if (currentNode.type === "together" && currentNode.blocks) {
          for (let j = 0; j < currentNode.blocks.length; j++) {
            const block = currentNode.blocks[j];
            if (block.body && updateNodeDecorators(block.body, key, `${currentKey}-do-${j}`)) return true;
          }
        }
      }
      return false;
    };

    // CRITICAL: Check if we're editing a parent block (do/forLoop/define) in a tab view
    // In this case, we MUST update in fullAst directly to avoid key collision
    // The problem: parent block key (e.g., "root-0") collides with first child in body
    // because both use "root-0" as their key in their respective contexts
    const isParentBlockInTab = fullAst && fullAst !== ast &&
      ["do", "node", "forLoop", "define"].includes(node.type) &&
      !isFuncKey;

    if (isParentBlockInTab) {
      const fullASTCopy = JSON.parse(JSON.stringify(fullAst));
      if (updateNodeDecorators(fullASTCopy, nodeKey)) {
        await updateCodeAndNotify(fullASTCopy);
        return;
      }
    }

    // Normal case: update in ast
    const updatedAST = JSON.parse(JSON.stringify(ast));

    // Normalize key for child nodes in func-* tabs
    let normalizedKey = nodeKey;
    if (isChildInFunc) {
      normalizedKey = funcKeyParts.slice(2).join("-");
      normalizedKey = `root-${normalizedKey}`;
    }

    const foundInAst = updateNodeDecorators(updatedAST, normalizedKey);

    // Handle func-* keys: merge updated AST back into fullAst
    let finalUpdatedAST = updatedAST;
    if (fullAst && fullAst !== ast && isChildInFunc) {
      const funcName = funcKeyParts[1];
      const fullASTCopy = JSON.parse(JSON.stringify(fullAst));
      const findAndUpdateFunction = (nodes: ASTNode[]): boolean => {
        for (let i = 0; i < nodes.length; i++) {
          const nodeItem = nodes[i];
          if (nodeItem.type === "define" && nodeItem.name === funcName) {
            nodeItem.body = updatedAST;
            return true;
          }
          if (nodeItem.type === "define" && nodeItem.body) {
            if (findAndUpdateFunction(nodeItem.body)) return true;
          }
          if (nodeItem.type === "forLoop" && nodeItem.body) {
            if (findAndUpdateFunction(nodeItem.body)) return true;
          }
          if ((nodeItem.type === "do" || nodeItem.type === "node") && nodeItem.body) {
            if (findAndUpdateFunction(nodeItem.body)) return true;
          }
          if (nodeItem.type === "onBlock" && nodeItem.body) {
            if (findAndUpdateFunction(nodeItem.body)) return true;
          }
          if (nodeItem.type === "ifBlock") {
            if (nodeItem.thenBranch && findAndUpdateFunction(nodeItem.thenBranch)) return true;
            if (nodeItem.elseBranch && findAndUpdateFunction(nodeItem.elseBranch)) return true;
            if (nodeItem.elseifBranches) {
              for (let j = 0; j < nodeItem.elseifBranches.length; j++) {
                if (findAndUpdateFunction(nodeItem.elseifBranches[j].body)) return true;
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

    await updateCodeAndNotify(finalUpdatedAST);
  }, [onChange, script, ast, fullAst, node, nodeKey, updateCodeAndNotify]);

  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    setTitle(newValue);

    if (titleTimeoutRef.current) clearTimeout(titleTimeoutRef.current);
    titleTimeoutRef.current = setTimeout(() => {
      addOrUpdateDecorator("title", newValue);
    }, 500);
  };

  const handleDescriptionChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newValue = e.target.value;
    setDescription(newValue);

    if (descriptionTimeoutRef.current) clearTimeout(descriptionTimeoutRef.current);
    descriptionTimeoutRef.current = setTimeout(() => {
      addOrUpdateDecorator("description", newValue);
    }, 500);
  };

  // Cleanup timeouts on unmount
  React.useEffect(() => {
    return () => {
      if (titleTimeoutRef.current) clearTimeout(titleTimeoutRef.current);
      if (descriptionTimeoutRef.current) clearTimeout(descriptionTimeoutRef.current);
    };
  }, []);

  return (
    <div className="comp-rp-node-info__fields comp-rp-node-info__fields--block-meta">
      <div className="comp-rp-node-info__field comp-rp-node-info__field--stack">
        <label
          className="comp-rp-node-info__field-label"
          htmlFor={`metadata-title-${nodeKey}`}
        >
          Title
        </label>
        <input
          id={`metadata-title-${nodeKey}`}
          type="text"
          className="comp-rp-node-info__field-input"
          value={title}
          onChange={handleTitleChange}
          placeholder="Untitled block"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
      </div>
      <div className="comp-rp-node-info__field comp-rp-node-info__field--stack">
        <label
          className="comp-rp-node-info__field-label"
          htmlFor={`metadata-description-${nodeKey}`}
        >
          Description
        </label>
        <textarea
          id={`metadata-description-${nodeKey}`}
          className="comp-rp-node-info__field-textarea"
          value={description}
          onChange={handleDescriptionChange}
          placeholder="Add a short description"
          rows={3}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
      </div>
    </div>
  );
}
