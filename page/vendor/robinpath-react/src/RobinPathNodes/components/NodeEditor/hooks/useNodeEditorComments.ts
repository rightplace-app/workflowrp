import { useState, useEffect, useRef, useCallback } from "react";
import type { ASTNode } from "../../../types";

interface UseNodeEditorCommentsOptions {
  selectedNode: ASTNode | null;
  nodeKey: string | null;
  ast: ASTNode[] | null;
  onAstUpdate: (ast: ASTNode[]) => Promise<unknown>;
}

/**
 * Helper to traverse AST and update comments on a specific node
 */
function updateNodeCommentsInAST(
  nodes: ASTNode[],
  targetKey: string,
  newCommentText: string,
  isInline: boolean,
  parentKey: string = "root"
): boolean {
  for (let i = 0; i < nodes.length; i++) {
    const currentKey = `${parentKey}-${i}`;
    if (currentKey === targetKey) {
      const node = nodes[i];
      const trimmedText = (newCommentText || '').trim();
      const commentsArray = (node.comments || []) as Array<{
        text?: string;
        inline?: boolean;
        codePos?: unknown;
      }>;

      const regularComments = commentsArray.filter((c) => !c.inline);
      const inlineComments = commentsArray.filter((c) => c.inline);

      if (isInline) {
        // Update inline comment
        if (trimmedText) {
          if (inlineComments.length === 0) {
            inlineComments.push({
              text: trimmedText,
              codePos: node.codePos || { startRow: 0, startCol: 0, endRow: 0, endCol: 0 },
              inline: true,
            });
          } else {
            inlineComments[0].text = trimmedText;
          }
        } else {
          inlineComments.length = 0;
        }
      } else {
        // Update regular comment
        if (trimmedText) {
          if (regularComments.length === 0) {
            regularComments.push({
              text: trimmedText,
              codePos: node.codePos || { startRow: 0, startCol: 0, endRow: 0, endCol: 0 },
              inline: false,
            });
          } else {
            regularComments[0].text = trimmedText;
          }
        } else {
          regularComments.length = 0;
        }
      }

      (node as { comments?: unknown[] }).comments = [...regularComments, ...inlineComments];
      return true;
    }

    // Recurse into nested structures
    const currentNode = nodes[i];
    if (currentNode.type === "define" && currentNode.body) {
      if (updateNodeCommentsInAST(currentNode.body, targetKey, newCommentText, isInline, currentKey)) return true;
    }
    if (currentNode.type === "forLoop" && currentNode.body) {
      if (updateNodeCommentsInAST(currentNode.body, targetKey, newCommentText, isInline, currentKey)) return true;
    }
    if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
      if (updateNodeCommentsInAST(currentNode.body, targetKey, newCommentText, isInline, currentKey)) return true;
    }
    if (currentNode.type === "onBlock" && currentNode.body) {
      if (updateNodeCommentsInAST(currentNode.body, targetKey, newCommentText, isInline, currentKey)) return true;
    }
    if (currentNode.type === "ifBlock") {
      if (currentNode.thenBranch && updateNodeCommentsInAST(currentNode.thenBranch, targetKey, newCommentText, isInline, `${currentKey}-then`)) return true;
      if (currentNode.elseBranch && updateNodeCommentsInAST(currentNode.elseBranch, targetKey, newCommentText, isInline, `${currentKey}-else`)) return true;
      if (currentNode.elseifBranches) {
        for (let j = 0; j < currentNode.elseifBranches.length; j++) {
          if (updateNodeCommentsInAST(currentNode.elseifBranches[j].body, targetKey, newCommentText, isInline, `${currentKey}-elseif-${j}`)) return true;
        }
      }
    }
    if (currentNode.type === "together" && currentNode.blocks) {
      for (let j = 0; j < currentNode.blocks.length; j++) {
        const block = currentNode.blocks[j];
        if (block.body && updateNodeCommentsInAST(block.body, targetKey, newCommentText, isInline, `${currentKey}-do-${j}`)) return true;
      }
    }
  }
  return false;
}

export function useNodeEditorComments({
  selectedNode,
  nodeKey,
  ast,
  onAstUpdate,
}: UseNodeEditorCommentsOptions) {
  const [comments, setComments] = useState<string>("");
  const [inlineComment, setInlineComment] = useState<string>("");

  const commentsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inlineCommentTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isUpdatingCommentsRef = useRef<boolean>(false);
  const isUpdatingInlineCommentRef = useRef<boolean>(false);
  const previousNodeKeyRef = useRef<string | null>(null);
  const commentsRef = useRef<string>("");
  const inlineCommentRef = useRef<string>("");

  // Keep refs in sync with state
  useEffect(() => {
    commentsRef.current = comments;
  }, [comments]);

  useEffect(() => {
    inlineCommentRef.current = inlineComment;
  }, [inlineComment]);

  // Sync state with selected node
  useEffect(() => {
    if (!selectedNode) {
      setComments("");
      setInlineComment("");
      previousNodeKeyRef.current = null;
      commentsRef.current = "";
      inlineCommentRef.current = "";
      return;
    }

    const nodeKeyChanged = previousNodeKeyRef.current !== nodeKey;

    const extractComments = (
      node: ASTNode
    ): { regular: string; inline: string } => {
      const regularComments: string[] = [];
      let inlineCommentText = "";

      if (
        node.comments &&
        Array.isArray(node.comments) &&
        node.comments.length > 0
      ) {
        (node.comments as Array<string | { inline?: boolean; text?: string }>).forEach((c) => {
          const commentObj = typeof c === 'string' ? { text: c } : c;
          if (commentObj.inline === true) {
            inlineCommentText = commentObj.text || "";
          } else {
            regularComments.push(commentObj.text || "");
          }
        });
      }

      return {
        regular: regularComments.join("\n"),
        inline: inlineCommentText,
      };
    };

    const { regular: nodeRegularComments, inline: nodeInlineComment } =
      extractComments(selectedNode);

    const shouldResetRegularComments =
      nodeKeyChanged ||
      (!isUpdatingCommentsRef.current &&
        nodeRegularComments !== commentsRef.current);
    const shouldResetInlineComment =
      nodeKeyChanged ||
      (!isUpdatingInlineCommentRef.current &&
        nodeInlineComment !== inlineCommentRef.current);

    if (shouldResetRegularComments) {
      setComments(nodeRegularComments);
      commentsRef.current = nodeRegularComments;
    }

    if (shouldResetInlineComment) {
      setInlineComment(nodeInlineComment);
      inlineCommentRef.current = nodeInlineComment;
    }

    previousNodeKeyRef.current = nodeKey;
  }, [selectedNode, nodeKey]);

  // Handle regular comment change with debouncing
  const handleCommentsChange = useCallback(
    (newValue: string) => {
      setComments(newValue);
      isUpdatingCommentsRef.current = true;

      if (commentsTimeoutRef.current) {
        clearTimeout(commentsTimeoutRef.current);
      }

      commentsTimeoutRef.current = setTimeout(async () => {
        if (!ast || !selectedNode || !nodeKey) {
          isUpdatingCommentsRef.current = false;
          return;
        }

        const updatedAST = JSON.parse(JSON.stringify(ast));
        updateNodeCommentsInAST(updatedAST, nodeKey, newValue, false);
        await onAstUpdate(updatedAST);
        isUpdatingCommentsRef.current = false;
      }, 300);
    },
    [ast, selectedNode, nodeKey, onAstUpdate]
  );

  // Handle inline comment change with debouncing
  const handleInlineCommentChange = useCallback(
    (newValue: string) => {
      // Strip newlines from inline comments
      const sanitizedValue = newValue.replace(/\n/g, "");
      setInlineComment(sanitizedValue);
      isUpdatingInlineCommentRef.current = true;

      if (inlineCommentTimeoutRef.current) {
        clearTimeout(inlineCommentTimeoutRef.current);
      }

      inlineCommentTimeoutRef.current = setTimeout(async () => {
        if (!ast || !selectedNode || !nodeKey) {
          isUpdatingInlineCommentRef.current = false;
          return;
        }

        const updatedAST = JSON.parse(JSON.stringify(ast));
        updateNodeCommentsInAST(updatedAST, nodeKey, sanitizedValue, true);
        await onAstUpdate(updatedAST);
        isUpdatingInlineCommentRef.current = false;
      }, 300);
    },
    [ast, selectedNode, nodeKey, onAstUpdate]
  );

  // Cleanup timeouts on unmount
  useEffect(() => {
    return () => {
      if (commentsTimeoutRef.current) clearTimeout(commentsTimeoutRef.current);
      if (inlineCommentTimeoutRef.current) clearTimeout(inlineCommentTimeoutRef.current);
    };
  }, []);

  return {
    comments,
    inlineComment,
    handleCommentsChange,
    handleInlineCommentChange,
  };
}
