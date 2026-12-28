import React, { useState, useRef, useEffect } from "react";
import {
  VscLayoutSidebarRight,
  VscLayoutSidebarLeft,
  VscLayoutPanel,
  VscWindow,
  VscComment,
  VscKebabVertical,
} from "react-icons/vsc";
import { getNodeLabel, getNodeIcon } from "../../../utils/nodeUtils";
import type { ASTNode } from "../../../types";
import { type NodeMetadata } from "../../../utils/metadataUtils";

interface NodeEditorHeaderProps {
  selectedNode: ASTNode | null;
  nodeKey: string | null;
  metadata: NodeMetadata | null;
  placement: "right" | "left" | "bottom" | "floating" | "mini";
  onPlacementChange: (update: Record<string, unknown>) => void;
  onClose: () => void;
  titleOverride?: string;
  showPlacementControls?: boolean;
  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;
}

const PLACEMENT_OPTIONS: Array<{
  key: "left" | "bottom" | "right" | "floating" | "mini";
  label: string;
  icon: React.ComponentType<{ size?: number }>;
}> = [
  { key: "left", label: "Dock Left", icon: VscLayoutSidebarLeft },
  { key: "bottom", label: "Dock Bottom", icon: VscLayoutPanel },
  { key: "right", label: "Dock Right", icon: VscLayoutSidebarRight },
  { key: "floating", label: "Floating", icon: VscWindow },
  { key: "mini", label: "Mini Popup", icon: VscComment },
];

export function NodeEditorHeader({
  selectedNode,
  nodeKey,
  metadata,
  placement,
  onPlacementChange,
  onClose,
  titleOverride,
  showPlacementControls = true,
  availableNodeEditorPosition = [],
}: NodeEditorHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleClick(e: MouseEvent) {
      if (
        triggerRef.current && !triggerRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [menuOpen]);

  const filteredOptions = availableNodeEditorPosition.length === 0
    ? PLACEMENT_OPTIONS
    : PLACEMENT_OPTIONS.filter((o) => availableNodeEditorPosition.includes(o.key));

  const fnMeta = metadata?.functionMetadata as { title?: string } | undefined;
  const humanTitle = fnMeta?.title ?? (selectedNode ? getNodeLabel(selectedNode) : undefined);

  return (
    <div className="panel-rp-node-editor__header">
      <div className="panel-rp-node-editor__header-content">
        {titleOverride ? (
          <div className="panel-rp-node-editor__title">{titleOverride}</div>
        ) : selectedNode ? (
          <div className="panel-rp-node-editor__header-row">
            <div className="u-flex-center">
              {!metadata?.moduleName && (
                <span
                  className={`panel-rp-node-editor__title-icon node-type-${selectedNode.type}`}
                >
                  {getNodeIcon(selectedNode.type, selectedNode)}
                </span>
              )}

              <div className="panel-rp-node-editor__title-block">
                <div className="panel-rp-node-editor__title">
                  {humanTitle}
                </div>
              </div>
            </div>
            {/* Internal `nodeKey` (e.g. "root-2") is intentionally NOT
                rendered — it's an implementation detail, not user-facing
                content. Available in Debug tab if needed. */}
          </div>
        ) : null}
      </div>

      {showPlacementControls && filteredOptions.length > 1 && (
        <div className="panel-rp-node-editor__placement-controls">
          <button
            ref={triggerRef}
            className="panel-rp-node-editor__placement-trigger"
            onClick={() => setMenuOpen(!menuOpen)}
            title="Editor placement"
          >
            <VscKebabVertical size={14} />
          </button>
          {menuOpen && (
            <div
              ref={dropdownRef}
              className="panel-rp-node-editor__placement-dropdown"
            >
              {filteredOptions.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.key}
                    className={`panel-rp-node-editor__placement-dropdown-item ${placement === opt.key ? "active" : ""}`}
                    onClick={() => {
                      onPlacementChange({ placement: opt.key });
                      setMenuOpen(false);
                    }}
                  >
                    <Icon size={14} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <button
        className="panel-rp-node-editor__close"
        onClick={onClose}
        aria-label="Close editor"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M12 4L4 12M4 4l8 8"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}
