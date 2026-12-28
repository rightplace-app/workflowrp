import React, { forwardRef } from "react";
import { Input } from "../../ui/Input";

export interface NumberInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "size"
  > {
  onDelete?: () => void;
  width?: string | number;
}

export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(
  function NumberInput(props, ref) {
    return <Input ref={ref} type="number" {...props} />;
  }
);
