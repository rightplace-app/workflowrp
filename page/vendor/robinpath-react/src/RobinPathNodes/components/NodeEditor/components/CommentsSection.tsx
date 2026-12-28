import React from "react";
import { AutoSizeTextarea } from "../../ui/AutoSizeTextarea";

interface CommentsSectionProps {
  comments: string;
  inlineComment: string;
  onCommentsChange: (value: string) => void;
  onInlineCommentChange: (value: string) => void;
  nodeType: string;
}

export function CommentsSection({
  comments,
  inlineComment,
  onCommentsChange,
  onInlineCommentChange,
  nodeType,
}: CommentsSectionProps) {
  return (
    <>
      <AutoSizeTextarea
        label="Comments"
        labelClassName="panel-rp-node-editor__label"
        placeholder="Explain your node"
        value={comments}
        onChange={(e) => onCommentsChange(e.target.value)}
        className="comp-rp-autosize-textarea__comments"
        maxHeight={nodeType === "comment" ? 300 : 140}
        minHeight={nodeType === "comment" ? 200 : 80}
      />
      {inlineComment !== undefined && (
        <AutoSizeTextarea
          label="Inline"
          labelClassName="panel-rp-node-editor__label panel-rp-node-editor__label-spacing"
          placeholder="Comment on the same line as code"
          value={inlineComment}
          onChange={(e) => onInlineCommentChange(e.target.value)}
          className="comp-rp-autosize-textarea__comments"
          maxHeight={100}
          minHeight={60}
        />
      )}
    </>
  );
}
