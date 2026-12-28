import { localStorage } from "../../../../shims/storage";
import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { VscLink, VscChevronRight, VscChevronDown } from "react-icons/vsc";
import type { VariableUsage } from "../../utils/astUtils";
import { usePortalContainer, usePortalPositionOffset } from "../../contexts/PortalContext";
import "./VariableTable.css";

// LocalStorage key for column widths
const COLUMN_WIDTHS_KEY = "robinpath-variable-table-column-widths";

interface VariableInfo {
  name: string;
  description?: string;
  initialValue?: any;
  lastValue?: any;
  usages: VariableUsage;
}

interface VariableTableProps {
  variables: VariableInfo[];
  onPanToNode?: (nodeKey: string) => void;
}

interface ColumnWidths {
  name: number;
  description: number;
  value: number;
}

const DEFAULT_WIDTHS: ColumnWidths = {
  name: 25,
  description: 20, // 25% narrower than equal distribution (25 * 0.75 = ~18.75, rounded to 20)
  value: 55,
};

// Pagination for arrays
const ARRAY_PAGE_SIZE = 10;

// Helper to get type string
const getValueType = (value: any): string | null => {
  if (value === undefined) return null;
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
};

// Helper to format value for compact display (no prettify for objects/arrays)
const formatCompactValue = (value: any): string => {
  if (value === undefined) return "";
  if (value === null) return "null";
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
};

// Object Tree Node component
const ObjectTreeNode: React.FC<{
  keyPath: string;
  value: any;
  depth: number;
  onDragStart: (varPath: string) => void;
}> = ({ keyPath, value, depth, onDragStart }) => {
  const [isExpanded, setIsExpanded] = useState(depth < 1);
  const isObject = value !== null && typeof value === "object" && !Array.isArray(value);
  const isArray = Array.isArray(value);
  const hasChildren = isObject || isArray;

  const handleDragStart = (e: React.DragEvent) => {
    e.stopPropagation();
    onDragStart(keyPath);
    e.dataTransfer.setData("application/robinpath-variable", keyPath);
    e.dataTransfer.effectAllowed = "copy";
  };

  if (!hasChildren) {
    return (
      <div
        className="comp-rp-var__tree-leaf"
        style={{ paddingLeft: `${depth * 16}px` }}
        draggable
        onDragStart={handleDragStart}
      >
        <span className="comp-rp-var__tree-key">{keyPath.split(".").pop() || keyPath}:</span>
        <span className="comp-rp-var__tree-value">{formatCompactValue(value)}</span>
      </div>
    );
  }

  return (
    <div className="comp-rp-var__tree-node">
      <div
        className="comp-rp-var__tree-header"
        style={{ paddingLeft: `${depth * 16}px` }}
        onClick={() => setIsExpanded(!isExpanded)}
        draggable
        onDragStart={handleDragStart}
      >
        {isExpanded ? <VscChevronDown /> : <VscChevronRight />}
        <span className="comp-rp-var__tree-key">{keyPath.split(".").pop() || keyPath}</span>
        <span className="comp-rp-var__tree-type">
          {isArray ? `[${value.length}]` : `{${Object.keys(value).length}}`}
        </span>
      </div>
      {isExpanded && (
        <div className="comp-rp-var__tree-children">
          {isObject &&
            Object.entries(value).map(([k, v]) => (
              <ObjectTreeNode
                key={k}
                keyPath={`${keyPath}.${k}`}
                value={v}
                depth={depth + 1}
                onDragStart={onDragStart}
              />
            ))}
          {isArray && (
            <ArrayTable
              keyPath={keyPath}
              array={value}
              onDragStart={onDragStart}
            />
          )}
        </div>
      )}
    </div>
  );
};

// Array Table with pagination
const ArrayTable: React.FC<{
  keyPath: string;
  array: any[];
  onDragStart: (varPath: string) => void;
}> = ({ keyPath, array, onDragStart }) => {
  const [page, setPage] = useState(0);
  const totalPages = Math.ceil(array.length / ARRAY_PAGE_SIZE);
  const startIdx = page * ARRAY_PAGE_SIZE;
  const pageItems = array.slice(startIdx, startIdx + ARRAY_PAGE_SIZE);

  const handleDragStart = (index: number) => (e: React.DragEvent) => {
    e.stopPropagation();
    const varPath = `${keyPath}[${startIdx + index}]`;
    onDragStart(varPath);
    e.dataTransfer.setData("application/robinpath-variable", varPath);
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div className="comp-rp-var__array-table">
      <table>
        <thead>
          <tr>
            <th>Index</th>
            <th>Value</th>
          </tr>
        </thead>
        <tbody>
          {pageItems.map((item, i) => {
            const actualIndex = startIdx + i;
            const isComplex = item !== null && typeof item === "object";
            return (
              <tr
                key={actualIndex}
                draggable
                onDragStart={handleDragStart(i)}
                className="comp-rp-var__array-row"
              >
                <td className="comp-rp-var__array-index">[{actualIndex}]</td>
                <td className="comp-rp-var__array-value">
                  {isComplex ? (
                    <ObjectTreeNode
                      keyPath={`${keyPath}[${actualIndex}]`}
                      value={item}
                      depth={0}
                      onDragStart={onDragStart}
                    />
                  ) : (
                    <span>{formatCompactValue(item)}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {totalPages > 1 && (
        <div className="comp-rp-var__array-pagination">
          <button
            disabled={page === 0}
            onClick={() => setPage(p => p - 1)}
          >
            Prev
          </button>
          <span>
            {page + 1} / {totalPages}
          </span>
          <button
            disabled={page >= totalPages - 1}
            onClick={() => setPage(p => p + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};

// References popup component (rendered via Portal)
const ReferencesPopup: React.FC<{
  usages: VariableUsage;
  onPanToNode?: (nodeKey: string) => void;
  onClose: () => void;
  anchorEl: HTMLElement | null;
}> = ({ usages, onPanToNode, onClose, anchorEl }) => {
  const portalContainer = usePortalContainer();
  const portalOffset = usePortalPositionOffset();
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  // Calculate position based on anchor element
  useEffect(() => {
    if (anchorEl) {
      const rect = anchorEl.getBoundingClientRect();
      setPosition({
        top: rect.bottom + 4,
        left: rect.left,
      });
    }
  }, [anchorEl]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        popupRef.current &&
        !popupRef.current.contains(e.target as Node) &&
        anchorEl &&
        !anchorEl.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose, anchorEl]);

  const popupContent = (
    <div
      ref={popupRef}
      className="comp-rp-var__references-popup"
      style={{
        position: "absolute",
        top: position.top - portalOffset.y,
        left: position.left - portalOffset.x,
        zIndex: 10000,
        pointerEvents: "auto",
      }}
    >
      {usages.set.length > 0 && (
        <div className="comp-rp-var__ref-section">
          <span className="comp-rp-var__ref-badge set">Set</span>
          <div className="comp-rp-var__ref-items">
            {usages.set.map((usage, i) => (
              <button
                key={`set-${i}`}
                className="comp-rp-var__ref-item"
                onClick={() => onPanToNode?.(usage.nodeKey)}
                title={`${usage.context} - Click to focus`}
              >
                <span className="comp-rp-var__ref-line">L{usage.line + 1}</span>
                <span className="comp-rp-var__ref-context">{usage.context}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {usages.referred.length > 0 && (
        <div className="comp-rp-var__ref-section">
          <span className="comp-rp-var__ref-badge referred">Referred</span>
          <div className="comp-rp-var__ref-items">
            {usages.referred.map((usage, i) => (
              <button
                key={`ref-${i}`}
                className="comp-rp-var__ref-item"
                onClick={() => onPanToNode?.(usage.nodeKey)}
                title={`${usage.context} - Click to focus`}
              >
                <span className="comp-rp-var__ref-line">L{usage.line + 1}</span>
                <span className="comp-rp-var__ref-context">{usage.context}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(popupContent, portalContainer);
};

export const VariableTable: React.FC<VariableTableProps> = ({
  variables,
  onPanToNode,
}) => {
  // Column widths state (percentages)
  const [columnWidths, setColumnWidths] = useState<ColumnWidths>(() => {
    try {
      const saved = localStorage.getItem(COLUMN_WIDTHS_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      // Ignore
    }
    return DEFAULT_WIDTHS;
  });

  // Expanded variables (for objects/arrays)
  const [expandedVars, setExpandedVars] = useState<Set<string>>(new Set());

  // References popup state
  const [referencesPopup, setReferencesPopup] = useState<{
    varName: string;
    usages: VariableUsage;
  } | null>(null);
  const linkButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Resizing state
  const [resizing, setResizing] = useState<{
    column: keyof ColumnWidths;
    startX: number;
    startWidth: number;
  } | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  // Save column widths to localStorage
  useEffect(() => {
    localStorage.setItem(COLUMN_WIDTHS_KEY, JSON.stringify(columnWidths));
  }, [columnWidths]);

  // Handle resize
  const handleResizeStart = useCallback(
    (column: keyof ColumnWidths, e: React.MouseEvent) => {
      e.preventDefault();
      setResizing({
        column,
        startX: e.clientX,
        startWidth: columnWidths[column],
      });
    },
    [columnWidths]
  );

  useEffect(() => {
    if (!resizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!tableRef.current) return;
      const tableWidth = tableRef.current.offsetWidth;
      const deltaX = e.clientX - resizing.startX;
      const deltaPercent = (deltaX / tableWidth) * 100;
      const newWidth = Math.max(10, Math.min(60, resizing.startWidth + deltaPercent));

      setColumnWidths((prev) => {
        const diff = newWidth - prev[resizing.column];
        // Adjust value column to compensate
        const newValue = Math.max(10, prev.value - diff);
        return {
          ...prev,
          [resizing.column]: newWidth,
          value: newValue,
        };
      });
    };

    const handleMouseUp = () => {
      setResizing(null);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };
  }, [resizing]);

  // Toggle expanded state for a variable
  const toggleExpanded = useCallback((varName: string) => {
    setExpandedVars((prev) => {
      const next = new Set(prev);
      if (next.has(varName)) {
        next.delete(varName);
      } else {
        next.add(varName);
      }
      return next;
    });
  }, []);

  // Handle drag start for variable
  const handleDragStart = useCallback((varPath: string) => {
    // This is handled by the individual draggable elements
  }, []);

  // Handle row drag start
  const handleRowDragStart = useCallback(
    (varName: string, e: React.DragEvent) => {
      e.dataTransfer.setData("application/robinpath-variable", varName);
      e.dataTransfer.effectAllowed = "copy";
      const nameCell = e.currentTarget.querySelector(".comp-rp-var__name-cell");
      if (nameCell) {
        e.dataTransfer.setDragImage(nameCell as Element, 10, 10);
      }
    },
    []
  );

  // Toggle references popup
  const toggleReferences = useCallback(
    (varName: string, usages: VariableUsage) => {
      if (referencesPopup?.varName === varName) {
        setReferencesPopup(null);
      } else {
        setReferencesPopup({ varName, usages });
      }
    },
    [referencesPopup]
  );

  return (
    <div className="comp-rp-var__table-container">
      <table ref={tableRef} className="comp-rp-var__table">
        <thead>
          <tr>
            <th style={{ width: `${columnWidths.name}%` }}>
              Name
              <div
                className="comp-rp-var__resize-handle"
                onMouseDown={(e) => handleResizeStart("name", e)}
              />
            </th>
            <th style={{ width: `${columnWidths.description}%` }}>
              Description
              <div
                className="comp-rp-var__resize-handle"
                onMouseDown={(e) => handleResizeStart("description", e)}
              />
            </th>
            <th style={{ width: `${columnWidths.value}%` }}>Value</th>
          </tr>
        </thead>
        <tbody>
          {variables.map((v) => {
            const value = v.lastValue !== undefined ? v.lastValue : v.initialValue;
            const varType = getValueType(value);
            const isExpanded = expandedVars.has(v.name);
            const hasUsages = v.usages.set.length > 0 || v.usages.referred.length > 0;
            const isExpandable =
              value !== null && typeof value === "object" && value !== undefined;
            const isArray = Array.isArray(value);
            const isInitial = v.lastValue === undefined && v.initialValue !== undefined;

            return (
              <React.Fragment key={v.name}>
                <tr
                  className={`comp-rp-var__row ${isExpanded ? "expanded" : ""}`}
                  draggable
                  onDragStart={(e) => handleRowDragStart(v.name, e)}
                >
                  <td className="comp-rp-var__name-cell">
                    <div className="comp-rp-var__name-content">
                      {isExpandable && (
                        <button
                          className="comp-rp-var__expand-btn"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            toggleExpanded(v.name);
                          }}
                        >
                          {isExpanded ? <VscChevronDown /> : <VscChevronRight />}
                        </button>
                      )}
                      <span className="comp-rp-var__name">
                        ${v.name}
                        {varType && (
                          <span className="comp-rp-var__type">{varType}</span>
                        )}
                      </span>
                      {hasUsages && (
                        <button
                          ref={(el) => {
                            if (el) linkButtonRefs.current.set(v.name, el);
                          }}
                          className="comp-rp-var__link-btn"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            toggleReferences(v.name, v.usages);
                          }}
                          title="View references"
                        >
                          <VscLink />
                        </button>
                      )}
                    </div>
                    {referencesPopup?.varName === v.name && (
                      <ReferencesPopup
                        usages={referencesPopup.usages}
                        onPanToNode={onPanToNode}
                        onClose={() => setReferencesPopup(null)}
                        anchorEl={linkButtonRefs.current.get(v.name) || null}
                      />
                    )}
                  </td>
                  <td className="comp-rp-var__description">
                    {typeof v.description === "string" ? v.description : ""}
                  </td>
                  <td className="comp-rp-var__value-cell">
                    {value === undefined ? (
                      <span className="comp-rp-var__unset">unset</span>
                    ) : isExpandable && !isExpanded ? (
                      <div
                        className={`comp-rp-var__compact-value ${isInitial ? "initial" : ""}`}
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          toggleExpanded(v.name);
                        }}
                      >
                        {formatCompactValue(value)}
                      </div>
                    ) : !isExpandable ? (
                      <span className={isInitial ? "comp-rp-var__initial" : ""}>
                        {formatCompactValue(value)}
                      </span>
                    ) : null}
                  </td>
                </tr>
                {isExpanded && isExpandable && (
                  <tr className="comp-rp-var__expanded-row">
                    <td colSpan={3}>
                      <div className="comp-rp-var__expanded-content">
                        {isArray ? (
                          <ArrayTable
                            keyPath={v.name}
                            array={value}
                            onDragStart={handleDragStart}
                          />
                        ) : (
                          <div className="comp-rp-var__tree">
                            {Object.entries(value).map(([k, val]) => (
                              <ObjectTreeNode
                                key={k}
                                keyPath={`${v.name}.${k}`}
                                value={val}
                                depth={0}
                                onDragStart={handleDragStart}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
