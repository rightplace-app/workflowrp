import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  useLayoutEffect,
} from "react";
import type { ASTNode } from "../../types";
import "./VariableSelectorInput.css";

interface VariableSelectorInputProps {
  value: string;
  onChange: (value: string) => void;
  ast?: ASTNode[];
  placeholder?: string;
  label?: string | React.ReactNode;
  labelClassName?: string;
  required?: boolean;
  onDelete?: () => void;
}

/**
 * Extract all variable names from AST.
 *
 * Exported so the new structured condition editor (ConditionEditor)
 * can reuse the same scope-discovery logic without duplicating the
 * walker. Single source of truth for "what `$variables` exist here".
 *
 * Known v1 limitation: the ifBlock branch reads the legacy field names
 * (`thenBranch`, `elseifBranches`, `elseBranch`) but the runtime AST
 * actually uses `body / elseIfBranches / elseBody`. Variables assigned
 * inside if-branches are therefore missed today. Tracked separately;
 * fixing here would change behavior of the existing assignment node
 * autocomplete and is out of scope for this commit.
 */
export function extractVariablesFromAST(ast: ASTNode[]): Set<string> {
  const variables = new Set<string>();

  const traverse = (nodes: ASTNode[]) => {
    for (const node of nodes) {
      // Skip invalid nodes
      if (!node || typeof node !== "object") continue;

      // Extract from assignment nodes. Two field-name shapes exist
      // depending on the parser version: legacy `targetName` and the
      // newer `variable`. Check both so the picker surfaces variables
      // assigned via either shape (`set $score = 10` produces
      // `{variable: "score"}` in current builds).
      if (node.type === "assignment") {
        const name = (node as any).variable ?? (node as any).targetName;
        if (typeof name === "string" && name) {
          variables.add(name);
        }
      }

      // Extract from command args
      if (node.type === "command" && node.args) {
        for (const arg of node.args) {
          if (
            arg &&
            typeof arg === "object" &&
            (arg as { type?: string; name?: string }).type === "var" &&
            (arg as { type?: string; name?: string }).name
          ) {
            variables.add((arg as { name: string }).name);
          }
        }
      }

      // Extract from forLoop
      if (node.type === "forLoop" && (node.varName || node.variable)) {
        variables.add(node.varName || node.variable!);
      }

      // Extract from define params
      if (node.type === "define" && (node.paramNames || node.parameters)) {
        for (const param of (node.paramNames || node.parameters || [])) {
          variables.add(param);
        }
      }

      // Recursively check children
      if (node.type === "define" && node.body && Array.isArray(node.body)) {
        traverse(node.body);
      }
      if (node.type === "forLoop" && node.body && Array.isArray(node.body)) {
        traverse(node.body);
      }
      if (node.type === "ifBlock") {
        if (node.thenBranch && Array.isArray(node.thenBranch))
          traverse(node.thenBranch);
        if (node.elseifBranches && Array.isArray(node.elseifBranches)) {
          for (const branch of node.elseifBranches) {
            if (branch && branch.body && Array.isArray(branch.body))
              traverse(branch.body);
          }
        }
        if (node.elseBranch && Array.isArray(node.elseBranch))
          traverse(node.elseBranch);
      }
      if (node.type === "do" && node.body && Array.isArray(node.body)) {
        traverse(node.body);
      }
      if (node.type === "node" && node.body && Array.isArray(node.body)) {
        traverse(node.body);
      }
      if (node.type === "assignment" && node.command) {
        const cmd = node.command;
        if (cmd && typeof cmd === "object") {
          traverse([cmd]);
        }
      }
    }
  };

  traverse(ast);
  return variables;
}

export function VariableSelectorInput({
  value,
  onChange,
  ast = [],
  placeholder = "Select or enter variable name...",
  label,
  labelClassName = "",
  required,
  onDelete,
}: VariableSelectorInputProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [inputValue, setInputValue] = useState(String(value || "").replace(/^\$/, ""));
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Extract variables from AST
  const variables = useMemo(() => {
    if (!ast || ast.length === 0) return [];
    const vars = extractVariablesFromAST(ast);
    return Array.from(vars).sort();
  }, [ast]);

  // Filter variables based on input
  const filteredVariables = useMemo(() => {
    if (!inputValue || !inputValue.trim()) return variables;
    const lowerInput = inputValue.toLowerCase();
    return variables.filter((v) => v.toLowerCase().includes(lowerInput));
  }, [variables, inputValue]);

  // Update input value when value prop changes
  useEffect(() => {
    setInputValue(String(value || "").replace(/^\$/, ""));
  }, [value]);

  // Calculate dropdown position (above or below) and apply directly to DOM
  useLayoutEffect(() => {
    if (isOpen && containerRef.current && dropdownRef.current) {
      const containerRect = containerRef.current.getBoundingClientRect();
      const dropdownHeight = 200; // max-height
      const spaceBelow = window.innerHeight - containerRect.bottom;
      const spaceAbove = containerRect.top;

      // Show above if there's not enough space below but enough space above
      const shouldShowAbove =
        spaceBelow < dropdownHeight && spaceAbove > spaceBelow;

      if (shouldShowAbove) {
        dropdownRef.current.classList.add(
          "comp-rp-variable-selector__dropdown-above"
        );
      } else {
        dropdownRef.current.classList.remove(
          "comp-rp-variable-selector__dropdown-above"
        );
      }
    }
  }, [isOpen, filteredVariables.length]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value.replace(/^\$/, "");
    setInputValue(newValue);
    onChange(newValue);
    setIsOpen(true);
  };

  const handleSelectVariable = (varName: string) => {
    setInputValue(varName);
    onChange(varName);
    setIsOpen(false);
  };

  const handleInputFocus = () => {
    setIsOpen(true);
  };

  const inputComponent = (
    <div className="comp-rp-variable-selector" ref={containerRef}>
      <div className="comp-rp-variable-selector__input-wrapper">
        <span className="comp-rp-variable-selector__prefix">$</span>
        <input
          type="text"
          className="comp-rp-variable-selector__input"
          value={inputValue}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          placeholder={placeholder}
          style={{ paddingRight: onDelete ? "2rem" : undefined }}
        />
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="comp-rp-variable-selector__delete-button"
            aria-label="Delete"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M4 4L12 12M12 4L4 12"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}
      </div>
      {isOpen && filteredVariables.length > 0 && (
        <div ref={dropdownRef} className="comp-rp-variable-selector__dropdown">
          {filteredVariables.map((varName) => (
            <div
              key={varName}
              className={`comp-rp-variable-selector__option ${
                inputValue === varName ? "selected" : ""
              }`}
              onClick={() => handleSelectVariable(varName)}
            >
              ${varName}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (label) {
    return (
      <div className="comp-rp-variable-selector__wrapper">
        <div className={`comp-rp-variable-selector__label ${labelClassName}`}>
          {label}
          {required && (
            <span className="comp-rp-variable-selector__required">*</span>
          )}
        </div>
        <div className="comp-rp-variable-selector__value">
          {inputComponent}
        </div>
      </div>
    );
  }

  return inputComponent;
}
