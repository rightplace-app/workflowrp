import React, { forwardRef } from "react";
import { Input } from "../../ui/Input";

export interface TextInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "size"
  > {
  onDelete?: () => void;
  width?: string | number;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  function TextInput(props, ref) {
    return <Input ref={ref} type="text" {...props} />;
  }
);
