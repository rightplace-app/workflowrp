import React, { forwardRef } from "react";
import { AutoSizeTextarea } from "../../ui/AutoSizeTextarea";

export interface MultilineInputProps
  extends Omit<
    React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    "size"
  > {
  onDelete?: () => void;
  maxHeight?: number;
  minHeight?: number;
}

export const MultilineInput = forwardRef<
  HTMLTextAreaElement,
  MultilineInputProps
>(function MultilineInput(props, ref) {
  return <AutoSizeTextarea ref={ref} {...props} />;
});
