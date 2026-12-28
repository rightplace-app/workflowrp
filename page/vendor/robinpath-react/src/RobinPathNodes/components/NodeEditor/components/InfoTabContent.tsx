import React from "react";
import {
  VscCommentDiscussion,
  VscNote,
  VscTag,
  VscBook,
} from "react-icons/vsc";
import type { ASTNode } from "../../../types";
import { updateDecoratorValue, type DecoratorInfo } from "../../../utils/metadataUtils";
import { MetadataDisplay } from "../../MetadataDisplay";
import { MetadataInputSection } from "./MetadataInputSection";
import { InfoAccordion } from "./InfoAccordion";
import { AutoSizeTextarea } from "../../ui/AutoSizeTextarea";

interface InfoTabContentProps {
  node: ASTNode;
  nodeKey: string;
  ast: ASTNode[];
  fullAst?: ASTNode[];
  metadata: {
    decoratorMetadata?: DecoratorInfo[];
    functionMetadata?: unknown;
    moduleMetadata?: unknown;
    moduleName?: string;
    metaCommandData?: Record<string, unknown>;
  } | null;
  loadingMetadata: boolean;
  onChange?: (script: string, ast: ASTNode[]) => void;
  script?: string;
  updateCodeAndNotify: (ast: ASTNode[]) => Promise<unknown>;
  comments: string;
  inlineComment: string;
  onCommentsChange: (value: string) => void;
  onInlineCommentChange: (value: string) => void;
}

const BLOCK_METADATA_TYPES = [
  "do",
  "node",
  "define",
  "assignment",
  "forLoop",
  "ifBlock",
  "together",
  "onBlock",
];

export function InfoTabContent({
  node,
  nodeKey,
  ast,
  fullAst,
  metadata,
  loadingMetadata,
  onChange,
  script,
  updateCodeAndNotify,
  comments,
  inlineComment,
  onCommentsChange,
  onInlineCommentChange,
}: InfoTabContentProps) {
  const handleDecoratorChange = async (
    decorator: DecoratorInfo,
    newValue: string
  ) => {
    if (newValue === String(decorator.value)) return;
    if (!onChange || !script || !ast || !node || !nodeKey) return;

    const updatedNode = updateDecoratorValue(
      node,
      decorator.name,
      newValue,
      decorator.decoratorIndex
    );

    const updatedAST = JSON.parse(JSON.stringify(ast));
    const updateNode = (
      nodes: ASTNode[],
      key: string,
      parentKey: string = "root"
    ): boolean => {
      for (let i = 0; i < nodes.length; i++) {
        const currentKey = `${parentKey}-${i}`;
        if (currentKey === key) {
          nodes[i] = updatedNode;
          return true;
        }
        const currentNode = nodes[i];
        if (currentNode.type === "define" && currentNode.body)
          if (updateNode(currentNode.body, key, currentKey)) return true;
        if (currentNode.type === "forLoop" && currentNode.body)
          if (updateNode(currentNode.body, key, currentKey)) return true;
        if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body)
          if (updateNode(currentNode.body, key, currentKey)) return true;
        if (currentNode.type === "onBlock" && currentNode.body)
          if (updateNode(currentNode.body, key, currentKey)) return true;
        if (currentNode.type === "ifBlock") {
          if (currentNode.thenBranch && updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
          if (currentNode.elseBranch && updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
          if (currentNode.elseifBranches) {
            for (let j = 0; j < currentNode.elseifBranches.length; j++) {
              if (updateNode(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
            }
          }
        }
        if (currentNode.type === "together" && currentNode.blocks) {
          for (let j = 0; j < currentNode.blocks.length; j++) {
            const block = currentNode.blocks[j];
            if (block.body && updateNode(block.body, key, `${currentKey}-do-${j}`)) return true;
          }
        }
      }
      return false;
    };
    updateNode(updatedAST, nodeKey);
    await updateCodeAndNotify(updatedAST);
  };

  const moduleName = metadata?.moduleName;
  const showBlockMeta = BLOCK_METADATA_TYPES.includes(node.type);
  const decoratorList = metadata?.decoratorMetadata ?? [];
  const hasFunctionDetails =
    !loadingMetadata &&
    metadata &&
    (metadata.functionMetadata || metadata.moduleMetadata);

  // Identity row absorbs into the Metadata accordion's header as the
  // info slot — the type badge, module name and node-key path read
  // as supporting context for whichever block's metadata is open.
  const metadataInfo = (
    <span className="comp-rp-node-info__identity">
      <span
        className={`panel-rp-node-editor__type-badge panel-rp-node-editor__type-badge-${node.type}`}
      >
        {node.type}
      </span>
      {moduleName && (
        <span className="comp-rp-node-info__module">{moduleName}</span>
      )}
      <span className="comp-rp-node-info__path" title={nodeKey}>
        {nodeKey}
      </span>
    </span>
  );

  return (
    <div className="comp-rp-node-info">
      {/* Metadata first — title + description, with the identity badges
          riding on the accordion header so they're always visible. */}
      <InfoAccordion
        id="block-meta"
        label="Metadata"
        icon={VscNote}
        info={metadataInfo}
        defaultOpen
      >
        {showBlockMeta ? (
          <MetadataInputSection
            node={node}
            nodeKey={nodeKey}
            ast={ast}
            fullAst={fullAst}
            decoratorMetadata={metadata?.decoratorMetadata}
            onChange={onChange}
            script={script}
            updateCodeAndNotify={updateCodeAndNotify}
          />
        ) : (
          <div className="comp-rp-node-info__empty">
            This node type has no editable metadata.
          </div>
        )}
      </InfoAccordion>

      {/* Comments — block + inline */}
      <InfoAccordion
        id="comments"
        label="Comments"
        icon={VscCommentDiscussion}
        defaultOpen
      >
        <div className="comp-rp-node-info__fields comp-rp-node-info__fields--stacked">
          <AutoSizeTextarea
            placeholder="Explain your node"
            value={comments}
            onChange={(e) => onCommentsChange(e.target.value)}
            className="comp-rp-autosize-textarea__comments"
            maxHeight={node.type === "comment" ? 300 : 140}
            minHeight={node.type === "comment" ? 200 : 80}
          />
          {inlineComment !== undefined && (
            <AutoSizeTextarea
              label="Inline"
              labelClassName="comp-rp-node-info__field-label"
              placeholder="Comment on the same line as code"
              value={inlineComment}
              onChange={(e) => onInlineCommentChange(e.target.value)}
              className="comp-rp-autosize-textarea__comments"
              maxHeight={100}
              minHeight={60}
            />
          )}
        </div>
      </InfoAccordion>

      {/* Decorators — `@name → input` rows */}
      {decoratorList.length > 0 && (
        <InfoAccordion
          id="decorators"
          label="Decorators"
          icon={VscTag}
          badge={decoratorList.length}
          defaultOpen
        >
          <div className="comp-rp-node-info__fields">
            {decoratorList.map((decorator: DecoratorInfo, idx: number) => (
              <div
                key={`${decorator.name}-${idx}`}
                className="comp-rp-node-info__field"
              >
                <label className="comp-rp-node-info__field-label">
                  @{decorator.name}
                </label>
                <input
                  type="text"
                  className="comp-rp-node-info__field-input"
                  defaultValue={String(decorator.value || "")}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onBlur={(e) => handleDecoratorChange(decorator, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                />
              </div>
            ))}
          </div>
        </InfoAccordion>
      )}

      {/* Reference — function / module metadata; closed by default
          since it's reference material, not editable. */}
      {hasFunctionDetails && (
        <InfoAccordion
          id="reference"
          label="Reference"
          icon={VscBook}
          defaultOpen={false}
        >
          <MetadataDisplay type="metadata" value={metadata} />
        </InfoAccordion>
      )}

      {/* Code position demoted to a muted footnote — useful for
          debugging, not worth its own accordion. */}
      {node.codePos && (
        <div className="comp-rp-node-info__footnote">
          <span className="comp-rp-node-info__footnote-label">Position</span>
          <span className="comp-rp-node-info__footnote-value">
            L{node.codePos.startRow + 1}:{node.codePos.startCol}
            <span className="comp-rp-node-info__footnote-dash">–</span>
            L{node.codePos.endRow + 1}:{node.codePos.endCol}
          </span>
        </div>
      )}
    </div>
  );
}
