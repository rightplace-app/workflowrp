import React, { forwardRef } from "react";
import { CustomSelect, type CustomSelectOption } from "./CustomSelect";
import "./Select.css";

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string | React.ReactNode;
  labelClassName?: string;
  required?: boolean;
  width?: string | number;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      className = "",
      label,
      labelClassName = "",
      required,
      width,
      children,
      ...props
    },
    _ref
  ) {
    const options: CustomSelectOption[] = [];
    React.Children.forEach(children, (child) => {
      if (!React.isValidElement<React.OptionHTMLAttributes<HTMLOptionElement>>(child)) return;
      const { value, disabled, children: text } = child.props;
      options.push({ value: String(value ?? ""), label: text, disabled });
    });
    return (
      <CustomSelect
        value={String(props.value ?? "")}
        onChange={(value) => props.onChange?.({ target: { value } } as React.ChangeEvent<HTMLSelectElement>)}
        options={options}
        label={label}
        labelClassName={labelClassName}
        required={required}
        disabled={props.disabled}
        className={className}
        width={width}
        id={props.id}
        name={props.name}
      />
    );
  }
);
