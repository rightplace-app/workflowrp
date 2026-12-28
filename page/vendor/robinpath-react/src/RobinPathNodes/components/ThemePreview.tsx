import React, { useState } from "react";
import {
  VscMenu,
  VscColorMode,
  VscChromeClose,
  VscSymbolMethod,
  VscChevronDown,
  VscChevronRight,
  VscAdd,
  VscRemove,
} from "react-icons/vsc";
import { PiTreeStructure } from "react-icons/pi";
import { MdCenterFocusWeak } from "react-icons/md";
import { CiPlay1 } from "react-icons/ci";
import { EditorPreview } from "./EditorPreview";
import "./ThemePreview.css";

type PreviewMode = "default" | "editor" | "scrollbar" | "selection";

interface ThemePreviewProps {
  variables: Record<string, string>;
  previewMode?: PreviewMode;
}

interface TooltipState {
  show: boolean;
  content: string;
  x: number;
  y: number;
}

export function ThemePreview({
  variables,
  previewMode = "default",
}: ThemePreviewProps) {
  const [tooltip, setTooltip] = useState<TooltipState>({
    show: false,
    content: "",
    x: 0,
    y: 0,
  });

  // If preview mode is editor, show editor preview
  if (previewMode === "editor") {
    return <EditorPreview variables={variables} />;
  }

  // If preview mode is scrollbar, show scrollbar preview
  if (previewMode === "scrollbar") {
    return (
      <div className="comp-rp-theme__preview-container">
        <div
          className="comp-rp-theme-preview__scrollbar-wrapper"
          style={{
            backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
            border: `1px solid ${variables["--robinpath-border-main"] || "#3a3a3a"}`,
            borderRadius: variables["--robinpath-radius-lg"] || "0.375rem",
          }}
        >
          <div className="comp-rp-theme-preview__scrollbar-title">
            <span style={{ color: variables["--robinpath-text-main"] || "#e4e4e7" }}>
              Scrollbar Preview
            </span>
          </div>
          <div
            className="comp-rp-theme-preview__scrollbar-content"
            style={{
              backgroundColor: variables["--robinpath-bg-main"] || "#09090b",
              scrollbarWidth: "auto",
              scrollbarColor: `${variables["--robinpath-scrollbar-thumb-bg"] || "#3f3f46"} ${variables["--robinpath-scrollbar-track-bg"] || "#18181b"}`,
            }}
          >
            <style>
              {`
                .comp-rp-theme-preview__scrollbar-content::-webkit-scrollbar {
                  width: ${variables["--robinpath-scrollbar-width"] || "8px"};
                  height: ${variables["--robinpath-scrollbar-width"] || "8px"};
                }
                .comp-rp-theme-preview__scrollbar-content::-webkit-scrollbar-track {
                  background: ${variables["--robinpath-scrollbar-track-bg"] || "#18181b"};
                  border-radius: ${variables["--robinpath-scrollbar-thumb-radius"] || "4px"};
                }
                .comp-rp-theme-preview__scrollbar-content::-webkit-scrollbar-thumb {
                  background: ${variables["--robinpath-scrollbar-thumb-bg"] || "#3f3f46"};
                  border-radius: ${variables["--robinpath-scrollbar-thumb-radius"] || "4px"};
                }
                .comp-rp-theme-preview__scrollbar-content::-webkit-scrollbar-thumb:hover {
                  background: ${variables["--robinpath-scrollbar-thumb-hover-bg"] || "#52525b"};
                }
              `}
            </style>
            {/* Sample content to make scrollbar visible */}
            {Array.from({ length: 30 }).map((_, i) => (
              <div
                key={i}
                className="comp-rp-theme-preview__scrollbar-item"
                style={{
                  color: variables["--robinpath-text-dim"] || "#a1a1aa",
                  borderBottom: `1px solid ${variables["--robinpath-border-dim"] || "#27272a"}`,
                }}
              >
                <span style={{ color: variables["--robinpath-text-main"] || "#e4e4e7" }}>
                  Item {i + 1}
                </span>
                <span style={{ color: variables["--robinpath-text-muted"] || "#71717a" }}>
                  Sample content for scrollbar preview
                </span>
              </div>
            ))}
          </div>
          <div className="comp-rp-theme-preview__scrollbar-info">
            <div className="comp-rp-theme-preview__scrollbar-info-row">
              <span style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa" }}>Track:</span>
              <span
                className="comp-rp-theme-preview__scrollbar-swatch"
                style={{ backgroundColor: variables["--robinpath-scrollbar-track-bg"] || "#18181b" }}
              />
            </div>
            <div className="comp-rp-theme-preview__scrollbar-info-row">
              <span style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa" }}>Thumb:</span>
              <span
                className="comp-rp-theme-preview__scrollbar-swatch"
                style={{ backgroundColor: variables["--robinpath-scrollbar-thumb-bg"] || "#3f3f46" }}
              />
            </div>
            <div className="comp-rp-theme-preview__scrollbar-info-row">
              <span style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa" }}>Hover:</span>
              <span
                className="comp-rp-theme-preview__scrollbar-swatch"
                style={{ backgroundColor: variables["--robinpath-scrollbar-thumb-hover-bg"] || "#52525b" }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // If preview mode is selection, show selection preview
  if (previewMode === "selection") {
    return (
      <div className="comp-rp-theme__preview-container">
        <div
          className="comp-rp-theme__preview-selection-wrapper"
          style={{
            backgroundColor: variables["--robinpath-bg-canvas"] || "#09090b",
            padding: "1.5rem",
            borderRadius: variables["--robinpath-radius-lg"] || "0.375rem",
          }}
        >
          <div
            className="comp-rp-theme__preview-selection-title"
            style={{ color: variables["--robinpath-text-main"] || "#e4e4e7", marginBottom: "1rem" }}
          >
            Selection Preview
          </div>

          {/* Unselected node */}
          <div style={{ marginBottom: "1.5rem" }}>
            <div
              style={{
                color: variables["--robinpath-text-dim"] || "#a1a1aa",
                fontSize: "0.75rem",
                marginBottom: "0.5rem",
              }}
            >
              Unselected Node
            </div>
            <div
              style={{
                backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
                border: `1px solid ${variables["--robinpath-border-main"] || "#3f3f46"}`,
                borderRadius: "0.5rem",
                padding: "0.75rem",
                maxWidth: "180px",
              }}
            >
              <span style={{ color: variables["--robinpath-text-main"] || "#e4e4e7", fontSize: "0.875rem" }}>
                math.add
              </span>
            </div>
          </div>

          {/* Selected node */}
          <div style={{ marginBottom: "1.5rem" }}>
            <div
              style={{
                color: variables["--robinpath-text-dim"] || "#a1a1aa",
                fontSize: "0.75rem",
                marginBottom: "0.5rem",
              }}
            >
              Selected Node
            </div>
            <div style={{ position: "relative", display: "inline-block" }}>
              <div
                style={{
                  backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
                  border: `1px solid ${variables["--robinpath-border-main"] || "#3f3f46"}`,
                  borderRadius: "0.5rem",
                  padding: "0.75rem",
                  maxWidth: "180px",
                }}
              >
                <span style={{ color: variables["--robinpath-text-main"] || "#e4e4e7", fontSize: "0.875rem" }}>
                  math.add
                </span>
              </div>
              {/* Selection border overlay */}
              <div
                style={{
                  position: "absolute",
                  inset: "-2px",
                  border: `2px solid ${variables["--robinpath-selection-box-border"] || variables["--robinpath-accent-blue"] || "#60a5fa"}`,
                  borderRadius: "0.5rem",
                  pointerEvents: "none",
                }}
              />
            </div>
          </div>

          {/* Multi-selection box */}
          <div>
            <div
              style={{
                color: variables["--robinpath-text-dim"] || "#a1a1aa",
                fontSize: "0.75rem",
                marginBottom: "0.5rem",
              }}
            >
              Multi-Selection Box
            </div>
            <div
              style={{
                width: "150px",
                height: "80px",
                border: `1px solid ${variables["--robinpath-selection-box-border"] || variables["--robinpath-accent-blue"] || "#60a5fa"}`,
                backgroundColor: variables["--robinpath-selection-box-bg"] || "rgba(96, 165, 250, 0.15)",
                borderRadius: "0.25rem",
              }}
            />
          </div>

          {/* Color swatches */}
          <div style={{ marginTop: "1.5rem", paddingTop: "1rem", borderTop: `1px solid ${variables["--robinpath-border-dim"] || "#27272a"}` }}>
            <div className="comp-rp-theme-preview__scrollbar-info-row">
              <span style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa", minWidth: "80px" }}>Border:</span>
              <span
                className="comp-rp-theme-preview__scrollbar-swatch"
                style={{ backgroundColor: variables["--robinpath-selection-box-border"] || variables["--robinpath-accent-blue"] || "#60a5fa" }}
              />
            </div>
            <div className="comp-rp-theme-preview__scrollbar-info-row">
              <span style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa", minWidth: "80px" }}>Background:</span>
              <span
                className="comp-rp-theme-preview__scrollbar-swatch"
                style={{ backgroundColor: variables["--robinpath-selection-box-bg"] || "rgba(96, 165, 250, 0.15)" }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Default mode: show full UI preview

  const showTooltip = (e: React.MouseEvent, varNames: string[]) => {
    const content = varNames
      .map((varName) => {
        const value = variables[varName] || "default";
        return `${varName}: ${value}`;
      })
      .join("\n");
    setTooltip({
      show: true,
      content,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const hideTooltip = () => {
    setTooltip({ show: false, content: "", x: 0, y: 0 });
  };

  const updateTooltipPosition = (e: React.MouseEvent) => {
    if (tooltip.show) {
      setTooltip((prev) => ({ ...prev, x: e.clientX, y: e.clientY }));
    }
  };
  return (
    <div className="comp-rp-theme__preview-container">
      {tooltip.show && (
        <div
          className="comp-rp-theme__preview-tooltip"
          style={{
            left: `${tooltip.x + 10}px`,
            top: `${tooltip.y + 10}px`,
          }}
        >
          <pre>{tooltip.content}</pre>
        </div>
      )}
      <div
        className="comp-rp-theme__preview-wrapper"
        style={{
          border: `1px solid ${variables["--robinpath-border-main"] || "#3a3a3a"
            }`,
          borderRadius: variables["--robinpath-radius-lg"] || "0.375rem",
        }}
        onMouseEnter={(e) =>
          showTooltip(e, ["--robinpath-border-main", "--robinpath-radius-lg"])
        }
        onMouseMove={updateTooltipPosition}
        onMouseLeave={hideTooltip}
      >
        {/* Tab Bar */}
        <div
          className="comp-rp-theme__preview-tabs"
          style={{
            backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
            borderBottom: `1px solid ${variables["--robinpath-border-dim"] || "#27272a"
              }`,
          }}
          onMouseEnter={(e) =>
            showTooltip(e, ["--robinpath-bg-card", "--robinpath-border-dim"])
          }
          onMouseMove={updateTooltipPosition}
          onMouseLeave={hideTooltip}
        >
          <button
            className="comp-rp-theme__preview-tab comp-rp-theme__preview-tab-active"
            style={{
              backgroundColor: variables["--robinpath-bg-active"] || "#27272a",
              border: `1px solid ${variables["--robinpath-text-muted"] || "#71717a"
                }`,
              color: variables["--robinpath-text-main"] || "#fafafa",
            }}
            onMouseEnter={(e) =>
              showTooltip(e, [
                "--robinpath-bg-active",
                "--robinpath-text-muted",
                "--robinpath-text-main",
              ])
            }
            onMouseMove={updateTooltipPosition}
            onMouseLeave={hideTooltip}
          >
            main
          </button>
          <div
            className="comp-rp-theme__preview-tab"
            style={{
              backgroundColor:
                variables["--robinpath-bg-section-dim"] || "#222222",
              border: `1px solid ${variables["--robinpath-border-main"] || "#3f3f46"
                }`,
              color: variables["--robinpath-text-dim"] || "#a1a1aa",
            }}
            onMouseEnter={(e) =>
              showTooltip(e, [
                "--robinpath-bg-section-dim",
                "--robinpath-border-main",
                "--robinpath-text-dim",
              ])
            }
            onMouseMove={updateTooltipPosition}
            onMouseLeave={hideTooltip}
          >
            <span>def greet</span>
            <button
              className="comp-rp-theme__preview-tab-close"
              style={{
                color: variables["--robinpath-text-muted"] || "#71717a",
              }}
              onMouseEnter={(e) => {
                e.stopPropagation();
                showTooltip(e, ["--robinpath-text-muted"]);
              }}
              onMouseMove={updateTooltipPosition}
              onMouseLeave={hideTooltip}
            >
              ×
            </button>
          </div>
          <div
            className="comp-rp-theme__preview-tab"
            style={{
              backgroundColor:
                variables["--robinpath-bg-section-dim"] || "#222222",
              border: `1px solid ${variables["--robinpath-border-main"] || "#3f3f46"
                }`,
              color: variables["--robinpath-text-dim"] || "#a1a1aa",
            }}
            onMouseEnter={(e) =>
              showTooltip(e, [
                "--robinpath-bg-section-dim",
                "--robinpath-border-main",
                "--robinpath-text-dim",
              ])
            }
            onMouseMove={updateTooltipPosition}
            onMouseLeave={hideTooltip}
          >
            <span>for $arrayLiteral</span>
            <button
              className="comp-rp-theme__preview-tab-close"
              style={{
                color: variables["--robinpath-text-muted"] || "#71717a",
              }}
              onMouseEnter={(e) => {
                e.stopPropagation();
                showTooltip(e, ["--robinpath-text-muted"]);
              }}
              onMouseMove={updateTooltipPosition}
              onMouseLeave={hideTooltip}
            >
              ×
            </button>
          </div>
          <div className="comp-rp-theme__preview-tabs-menu-container">
            <button
              className="comp-rp-theme__preview-tabs-menu-button"
              style={{
                backgroundColor:
                  variables["--robinpath-bg-section-highlight"] || "#27272a",
                border: `1px solid ${variables["--robinpath-border-main"] || "#3f3f46"
                  }`,
                color: variables["--robinpath-text-dim"] || "#a1a1aa",
              }}
              onMouseEnter={(e) =>
                showTooltip(e, [
                  "--robinpath-bg-section-highlight",
                  "--robinpath-border-main",
                  "--robinpath-text-dim",
                ])
              }
              onMouseMove={updateTooltipPosition}
              onMouseLeave={hideTooltip}
            >
              <VscMenu />
            </button>
          </div>
        </div>

        {/* Breadcrumb Preview */}
        <div
          className="comp-rp-theme__preview-breadcrumb"
          style={{
            backgroundColor: variables["--robinpath-bg-breadcrumb"] || "#1e1e22",
            borderBottom: `1px solid ${variables["--robinpath-border-main"] || "#27272a"}`,
            padding: "0.375rem 0.75rem",
            display: "flex",
            alignItems: "center",
            gap: "0.375rem",
            fontSize: "0.75rem",
          }}
          onMouseEnter={(e) =>
            showTooltip(e, [
              "--robinpath-bg-breadcrumb",
              "--robinpath-text-breadcrumb-main",
              "--robinpath-text-breadcrumb-dim",
              "--robinpath-border-main",
            ])
          }
          onMouseMove={updateTooltipPosition}
          onMouseLeave={hideTooltip}
        >
          <span
            style={{
              color: variables["--robinpath-text-breadcrumb-dim"] || "#a1a1aa",
            }}
          >
            main
          </span>
          <span
            style={{
              color: variables["--robinpath-text-breadcrumb-dim"] || "#71717a",
            }}
          >
            /
          </span>
          <span
            style={{
              color: variables["--robinpath-text-breadcrumb-main"] || "#fafafa",
              fontWeight: 600,
            }}
          >
            def greet
          </span>
        </div>

        {/* Main Content Area */}
        <div
          className="comp-rp-theme__preview-main"
          style={{
            backgroundColor: variables["--robinpath-bg-main"] || "#09090b",
          }}
          onMouseEnter={(e) => showTooltip(e, ["--robinpath-bg-main"])}
          onMouseMove={updateTooltipPosition}
          onMouseLeave={hideTooltip}
        >
          {/* Navigator Sidebar */}
          <div
            className="pane-rp-ast-navigator pane-rp-ast-navigator__panel"
            style={{
              backgroundColor: variables["--robinpath-bg-canvas"] || "#0d0d11",
              borderRight: `1px solid ${variables["--robinpath-border-main"] || "#3a3a3a"
                }`,
            }}
            onMouseEnter={(e) =>
              showTooltip(e, ["--robinpath-bg-canvas", "--robinpath-border-main"])
            }
            onMouseMove={updateTooltipPosition}
            onMouseLeave={hideTooltip}
          >
            <div
              className="comp-rp-sidebar__header pane-rp-ast-navigator__header"
              style={{
                color: variables["--robinpath-text-muted"] || "#71717a",
                borderBottomColor: variables["--robinpath-border-dim"] || "#27272a",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "0.5rem 0.75rem",
              }}
              onMouseEnter={(e) => {
                e.stopPropagation();
                showTooltip(e, ["--robinpath-text-muted", "--robinpath-border-dim"]);
              }}
              onMouseMove={updateTooltipPosition}
              onMouseLeave={hideTooltip}
            >
              <span>Navigator</span>
            </div>
            <div className="pane-rp-ast-navigator__content">
              {/* ALL Accordion */}
              <div className="comp-rp-accordion__group">
                <div
                  className="comp-rp-accordion__header"
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    showTooltip(e, ["--robinpath-text-muted"]);
                  }}
                  onMouseMove={updateTooltipPosition}
                  onMouseLeave={hideTooltip}
                >
                  <VscChevronDown
                    style={{ color: variables["--robinpath-text-muted"] || "#71717a", fontSize: "0.8rem" }}
                  />
                  <div className="comp-rp-accordion__title comp-rp-nav__section-label">
                    <span style={{ color: variables["--robinpath-text-muted"] || "#71717a" }}>ALL</span>
                    <span
                      className="comp-rp-nav__count"
                      style={{
                        color: variables["--robinpath-text-muted"] || "#71717a",
                        backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
                        borderColor: variables["--robinpath-border-dim"] || "#27272a"
                      }}
                    >4</span>
                  </div>
                </div>

                <div className="comp-rp-nav-tree">
                  {/* All Nodes (Active) */}
                  <div
                    className="comp-rp-nav-tree__node active"
                    style={{
                      backgroundColor: variables["--robinpath-bg-active"] || "#27272a",
                      borderColor: variables["--robinpath-accent-cyan"] || "#00ffff",
                    }}
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      showTooltip(e, ["--robinpath-bg-active", "--robinpath-accent-cyan"]);
                    }}
                    onMouseMove={updateTooltipPosition}
                    onMouseLeave={hideTooltip}
                  >
                    <span
                      className="comp-rp-nav-tree__label"
                      style={{ color: variables["--robinpath-accent-cyan"] || "#00ffff", fontWeight: 500 }}
                    >All Nodes</span>
                  </div>

                  {/* set value */}
                  <div className="comp-rp-nav-tree__node">
                    <div className="comp-rp-nav-tree__expand"></div>
                    <span
                      className="comp-rp-nav-tree__label"
                      style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa" }}
                    >set value</span>
                    <span
                      className="comp-rp-nav-tree__type"
                      style={{
                        color: variables["--robinpath-text-muted"] || "#71717a",
                        backgroundColor: variables["--robinpath-bg-card"] || "#18181b"
                      }}
                    >assignment</span>
                  </div>

                  {/* if */}
                  <div className="comp-rp-nav-tree__node">
                    <VscChevronRight
                      className="comp-rp-nav-tree__expand"
                      style={{ color: variables["--robinpath-text-muted"] || "#71717a" }}
                    />
                    <span
                      className="comp-rp-nav-tree__label"
                      style={{ color: variables["--robinpath-text-dim"] || "#a1a1aa" }}
                    >if</span>
                    <span
                      className="comp-rp-nav-tree__type"
                      style={{
                        color: variables["--robinpath-text-muted"] || "#71717a",
                        backgroundColor: variables["--robinpath-bg-card"] || "#18181b"
                      }}
                    >ifBlock</span>
                  </div>
                </div>
              </div>

              {/* Other Accordions */}
              {["FUNCTIONS", "DO", "TOGETHER", "CONDITIONALS"].map((header, idx) => (
                <div key={header} className="comp-rp-accordion__group">
                  <div className="comp-rp-accordion__header">
                    <VscChevronRight
                      style={{ color: variables["--robinpath-text-muted"] || "#71717a", fontSize: "0.8rem" }}
                    />
                    <div className="comp-rp-accordion__title comp-rp-nav__section-label">
                      <span style={{ color: variables["--robinpath-text-muted"] || "#71717a" }}>{header}</span>
                      <span
                        className="comp-rp-nav__count"
                        style={{
                          color: variables["--robinpath-text-muted"] || "#71717a",
                          backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
                          borderColor: variables["--robinpath-border-dim"] || "#27272a"
                        }}
                      >{idx === 1 ? "1" : "0"}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Zoom Controls */}

          {/* Main Content */}
          <div className="comp-rp-theme__preview-content">
            {/* Canvas Area with Grid */}
            <div
              className="comp-rp-theme__preview-canvas-area"
              style={{
                backgroundColor:
                  variables["--robinpath-bg-canvas"] || "#0d0d11",
                backgroundImage: `linear-gradient(to right, ${variables["--robinpath-overlay-medium"] ||
                  "rgba(255, 255, 255, 0.06)"
                  } 1px, transparent 1px),
                  linear-gradient(to bottom, ${variables["--robinpath-overlay-medium"] ||
                  "rgba(255, 255, 255, 0.06)"
                  } 1px, transparent 1px)`,
                backgroundSize: "40px 40px",
                border: `1px solid ${variables["--robinpath-border-main"] || "#3a3a3a"
                  }`,
                borderRadius: variables["--robinpath-radius-lg"] || "0.375rem",
              }}
              onMouseEnter={(e) =>
                showTooltip(e, [
                  "--robinpath-bg-canvas",
                  "--robinpath-overlay-medium",
                  "--robinpath-border-main",
                  "--robinpath-radius-lg",
                ])
              }
              onMouseMove={updateTooltipPosition}
              onMouseLeave={hideTooltip}
            >
              {/* Zoom Controls */}
              <div className="comp-rp-ast-zoom-controls">
                <button
                  className="comp-rp-ast-zoom-button"
                  style={{
                    backgroundColor: variables["--robinpath-bg-button-canvas"] || "#18181b",
                    border: `1px solid ${variables["--robinpath-border-button-canvas"] || "#3f3f46"}`,
                    color: variables["--robinpath-text-button-canvas"] || "#fafafa",
                  }}
                >
                  <VscAdd size={14} />
                </button>
                <button
                  className="comp-rp-ast-zoom-button"
                  style={{
                    backgroundColor: variables["--robinpath-bg-button-canvas"] || "#18181b",
                    border: `1px solid ${variables["--robinpath-border-button-canvas"] || "#3f3f46"}`,
                    color: variables["--robinpath-text-button-canvas"] || "#fafafa",
                  }}
                >
                  <VscRemove size={14} />
                </button>
                <button
                  className="comp-rp-ast-zoom-button"
                  style={{
                    backgroundColor: variables["--robinpath-bg-button-canvas"] || "#18181b",
                    border: `1px solid ${variables["--robinpath-border-button-canvas"] || "#3f3f46"}`,
                    color: variables["--robinpath-text-button-canvas"] || "#fafafa",
                  }}
                >
                  <MdCenterFocusWeak size={14} />
                </button>
                <button
                  className="comp-rp-ast-zoom-button"
                  style={{
                    backgroundColor: variables["--robinpath-bg-button-canvas"] || "#18181b",
                    border: `1px solid ${variables["--robinpath-border-button-canvas"] || "#3f3f46"}`,
                    color: variables["--robinpath-text-button-canvas"] || "#fafafa",
                  }}
                >
                  <PiTreeStructure size={14} />
                </button>
              </div>

              {/* Selection Box Preview */}
              <div
                className="comp-rp-theme__preview-selection-box"
                style={{
                  position: "absolute",
                  right: "20px",
                  top: "20px",
                  width: "80px",
                  height: "60px",
                  border: `1px solid ${variables["--robinpath-selection-box-border"] ||
                    variables["--robinpath-accent-blue"] ||
                    "#60a5fa"
                    }`,
                  backgroundColor:
                    variables["--robinpath-selection-box-bg"] ||
                    "rgba(96, 165, 250, 0.15)",
                  borderRadius: "2px",
                }}
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  showTooltip(e, [
                    "--robinpath-selection-box-bg",
                    "--robinpath-selection-box-border",
                  ]);
                }}
                onMouseMove={updateTooltipPosition}
                onMouseLeave={hideTooltip}
              />
              {/* Sample Node on Canvas - Using NodeRenderer structure */}
              <div
                className="comp-rp-ast-node"
                style={{
                  position: "relative",
                }}
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  showTooltip(e, [
                    "--robinpath-bg-card",
                    "--robinpath-border-main",
                    "--robinpath-radius-lg",
                    "--robinpath-text-main",
                    "--robinpath-text-dim",
                    "--robinpath-bg-code",
                  ]);
                }}
                onMouseMove={updateTooltipPosition}
                onMouseLeave={hideTooltip}
              >
                <div className="comp-rp-ast-node__wrapper">
                  <div
                    className="comp-rp-ast-node__box"
                    style={{
                      backgroundColor:
                        variables["--robinpath-bg-card"] || "#18181b",
                      border: `1px solid ${variables["--robinpath-border-main"] || "#3a3a3a"
                        }`,
                      borderRadius:
                        variables["--robinpath-radius-lg"] || "0.5rem",
                    }}
                  >
                    <div className="comp-rp-ast-node__title-bar node-type-command">
                      <div className="u-flex-center u-flex-1">
                        <span
                          className="comp-rp-ast-node__type-icon"
                          style={{
                            color:
                              variables["--robinpath-text-main"] || "#fafafa",
                          }}
                        >
                          <CiPlay1 />
                        </span>
                        <span
                          className="comp-rp-ast-node__label comp-rp-ast-node__label--small"
                          style={{
                            color:
                              variables["--robinpath-text-main"] || "#fafafa",
                          }}
                        >
                          log
                        </span>
                      </div>
                      <div className="u-flex-center">
                        <span
                          className="comp-rp-ast-node__type-label"
                          style={{
                            color:
                              variables["--robinpath-text-dim"] || "#71717a",
                          }}
                        >
                          RUN
                        </span>
                      </div>
                    </div>
                    <div className="comp-rp-ast-node__content-padding">
                      <div
                        className="comp-rp-ast-node__command-args"
                        style={{
                          backgroundColor:
                            variables["--robinpath-bg-code"] ||
                            "rgba(0, 0, 0, 0.3)",
                          color:
                            variables["--robinpath-text-main"] || "#fafafa",
                        }}
                      >
                        <span className="comp-rp-ast-node__command-arg">
                          "Hello"
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* NodeEditor Mock UI */}
            <div
              className="comp-rp-theme__preview-node-editor"
              style={{
                backgroundColor: variables["--robinpath-bg-card"] || "#18181b",
                border: `1px solid ${variables["--robinpath-border-main"] || "#3a3a3a"
                  }`,
                borderRadius: variables["--robinpath-radius-lg"] || "0.375rem",
              }}
              onMouseEnter={(e) =>
                showTooltip(e, [
                  "--robinpath-bg-card",
                  "--robinpath-border-main",
                  "--robinpath-radius-lg",
                ])
              }
              onMouseMove={updateTooltipPosition}
              onMouseLeave={hideTooltip}
            >
              {/* NodeEditor Header */}
              <div
                className="panel-rp-node-editor__header"
                style={{
                  borderBottom: `1px solid ${variables["--robinpath-border-main"] || "#27272a"
                    }`,
                  backgroundColor:
                    variables["--robinpath-bg-card"] || "#18181b",
                }}
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  showTooltip(e, [
                    "--robinpath-border-main",
                    "--robinpath-bg-card",
                  ]);
                }}
                onMouseMove={updateTooltipPosition}
                onMouseLeave={hideTooltip}
              >
                <div className="panel-rp-node-editor__header-content">
                  <div className="panel-rp-node-editor__header-row">
                    <div className="u-flex-center">
                      <span
                        className="panel-rp-node-editor__title-icon"
                        style={{
                          color:
                            variables["--robinpath-accent-blue"] || "#60a5fa",
                        }}
                        onMouseEnter={(e) => {
                          e.stopPropagation();
                          showTooltip(e, ["--robinpath-accent-blue"]);
                        }}
                        onMouseMove={updateTooltipPosition}
                        onMouseLeave={hideTooltip}
                      >
                        <VscSymbolMethod />
                      </span>
                      <div
                        className="panel-rp-node-editor__title"
                        style={{
                          color:
                            variables["--robinpath-text-main"] || "#fafafa",
                        }}
                        onMouseEnter={(e) => {
                          e.stopPropagation();
                          showTooltip(e, ["--robinpath-text-main"]);
                        }}
                        onMouseMove={updateTooltipPosition}
                        onMouseLeave={hideTooltip}
                      >
                        Command Node
                      </div>
                    </div>
                    <div
                      className="panel-rp-node-editor__nodekey"
                      style={{
                        color: variables["--robinpath-text-dim"] || "#71717a",
                      }}
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        showTooltip(e, ["--robinpath-text-dim"]);
                      }}
                      onMouseMove={updateTooltipPosition}
                      onMouseLeave={hideTooltip}
                    >
                      root.0
                    </div>
                  </div>
                </div>
                <button
                  className="panel-rp-node-editor__close"
                  style={{
                    color: variables["--robinpath-text-dim"] || "#a1a1aa",
                  }}
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    showTooltip(e, ["--robinpath-text-dim"]);
                  }}
                  onMouseMove={updateTooltipPosition}
                  onMouseLeave={hideTooltip}
                >
                  <VscChromeClose />
                </button>
              </div>

              {/* NodeEditor Tabs */}
              <div
                className="panel-rp-node-editor__tabs"
                style={{
                  backgroundColor:
                    variables["--robinpath-bg-card"] || "#18181b",
                  borderBottom: `1px solid ${variables["--robinpath-border-main"] || "#27272a"
                    }`,
                }}
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  showTooltip(e, [
                    "--robinpath-bg-card",
                    "--robinpath-border-main",
                  ]);
                }}
                onMouseMove={updateTooltipPosition}
                onMouseLeave={hideTooltip}
              >
                <button
                  className="panel-rp-node-editor__tab active"
                  style={{
                    color: variables["--robinpath-text-main"] || "#fafafa",
                    borderBottom: `2px solid ${variables["--robinpath-border-focus"] || "#3b82f6"
                      }`,
                  }}
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    showTooltip(e, [
                      "--robinpath-text-main",
                      "--robinpath-border-focus",
                    ]);
                  }}
                  onMouseMove={updateTooltipPosition}
                  onMouseLeave={hideTooltip}
                >
                  Configure
                </button>
                <button
                  className="panel-rp-node-editor__tab"
                  style={{
                    color: variables["--robinpath-text-dim"] || "#a1a1aa",
                  }}
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    showTooltip(e, ["--robinpath-text-dim"]);
                  }}
                  onMouseMove={updateTooltipPosition}
                  onMouseLeave={hideTooltip}
                >
                  Info
                </button>
                <button
                  className="panel-rp-node-editor__tab"
                  style={{
                    color: variables["--robinpath-text-dim"] || "#a1a1aa",
                  }}
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    showTooltip(e, ["--robinpath-text-dim"]);
                  }}
                  onMouseMove={updateTooltipPosition}
                  onMouseLeave={hideTooltip}
                >
                  Code
                </button>
                <button
                  className="panel-rp-node-editor__tab"
                  style={{
                    color: variables["--robinpath-text-dim"] || "#a1a1aa",
                  }}
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    showTooltip(e, ["--robinpath-text-dim"]);
                  }}
                  onMouseMove={updateTooltipPosition}
                  onMouseLeave={hideTooltip}
                >
                  Debug
                </button>
              </div>

              {/* Metadata Display (Simplified) */}
              <div
                className="comp-rp-theme__preview-metadata"
                style={{
                  backgroundColor:
                    variables["--robinpath-bg-card"] || "#18181b",
                }}
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  showTooltip(e, ["--robinpath-bg-card"]);
                }}
                onMouseMove={updateTooltipPosition}
                onMouseLeave={hideTooltip}
              >
                <div className="comp-rp-metadata__section-wrapper">
                  <div className="comp-rp-metadata__section-header">
                    <span
                      className="comp-rp-metadata__section-title"
                      style={{
                        color: variables["--robinpath-text-dim"] || "#71717a",
                      }}
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        showTooltip(e, ["--robinpath-text-dim"]);
                      }}
                      onMouseMove={updateTooltipPosition}
                      onMouseLeave={hideTooltip}
                    >
                      Function Metadata
                    </span>
                    <button
                      className="comp-rp-metadata__toggle"
                      style={{
                        color: variables["--robinpath-text-dim"] || "#71717a",
                      }}
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        showTooltip(e, ["--robinpath-text-dim"]);
                      }}
                      onMouseMove={updateTooltipPosition}
                      onMouseLeave={hideTooltip}
                    >
                      ▼
                    </button>
                  </div>
                  <div className="comp-rp-metadata__section-content-wrapper">
                    <div
                      className="comp-rp-metadata__section-card"
                      style={{
                        backgroundColor:
                          variables["--robinpath-bg-active"] || "#2a2a2a",
                        border: `1px solid ${variables["--robinpath-border-main"] || "#27272a"
                          }`,
                      }}
                      onMouseEnter={(e) => {
                        e.stopPropagation();
                        showTooltip(e, [
                          "--robinpath-bg-active",
                          "--robinpath-border-main",
                        ]);
                      }}
                      onMouseMove={updateTooltipPosition}
                      onMouseLeave={hideTooltip}
                    >
                      <div className="comp-rp-metadata__field">
                        <span
                          className="comp-rp-metadata__field-label"
                          style={{
                            color:
                              variables["--robinpath-text-dim"] || "#71717a",
                          }}
                        >
                          Description
                        </span>
                        <span
                          className="comp-rp-metadata__description"
                          style={{
                            color:
                              variables["--robinpath-text-main"] || "#fafafa",
                          }}
                        >
                          Executes a command with the given arguments.
                        </span>
                      </div>
                      <div className="comp-rp-metadata__field">
                        <span
                          className="comp-rp-metadata__field-label"
                          style={{
                            color:
                              variables["--robinpath-text-dim"] || "#71717a",
                          }}
                        >
                          Parameters
                        </span>
                        <div className="comp-rp-metadata__parameters">
                          <div
                            className="comp-rp-metadata__parameter"
                            style={{
                              backgroundColor:
                                variables["--robinpath-bg-section"] ||
                                "#252525",
                              border: `1px solid ${variables["--robinpath-border-section"] ||
                                "#343434"
                                }`,
                            }}
                            onMouseEnter={(e) => {
                              e.stopPropagation();
                              showTooltip(e, [
                                "--robinpath-bg-section",
                                "--robinpath-border-section",
                              ]);
                            }}
                            onMouseMove={updateTooltipPosition}
                            onMouseLeave={hideTooltip}
                          >
                            <div
                              className="comp-rp-metadata__parameter-header"
                              style={{
                                backgroundColor:
                                  variables[
                                  "--robinpath-bg-section-highlight"
                                  ] || "#3a3a3a",
                                borderBottom: `1px solid ${variables["--robinpath-border-section"] ||
                                  "#343434"
                                  }`,
                              }}
                              onMouseEnter={(e) => {
                                e.stopPropagation();
                                showTooltip(e, [
                                  "--robinpath-bg-section-highlight",
                                  "--robinpath-border-section",
                                ]);
                              }}
                              onMouseMove={updateTooltipPosition}
                              onMouseLeave={hideTooltip}
                            >
                              <span
                                className="comp-rp-metadata__parameter-name"
                                style={{
                                  color:
                                    variables["--robinpath-text-main"] ||
                                    "#fafafa",
                                }}
                              >
                                command
                              </span>
                            </div>
                            <div
                              className="comp-rp-metadata__parameter-details"
                              style={{
                                backgroundColor:
                                  variables["--robinpath-bg-card"] || "#18181b",
                              }}
                            >
                              <div className="comp-rp-metadata__parameter-detail">
                                <span
                                  className="comp-rp-metadata__detail-label"
                                  style={{
                                    color:
                                      variables["--robinpath-text-dim"] ||
                                      "#71717a",
                                  }}
                                >
                                  Data Type
                                </span>
                                <span
                                  className="comp-rp-metadata__detail-value"
                                  style={{
                                    color:
                                      variables["--robinpath-text-main"] ||
                                      "#fafafa",
                                  }}
                                >
                                  string
                                </span>
                              </div>
                              <div className="comp-rp-metadata__parameter-detail">
                                <span
                                  className="comp-rp-metadata__detail-label"
                                  style={{
                                    color:
                                      variables["--robinpath-text-dim"] ||
                                      "#71717a",
                                  }}
                                >
                                  Required
                                </span>
                                <span
                                  className="comp-rp-metadata__required required"
                                  style={{
                                    backgroundColor: "rgba(34, 197, 94, 0.2)",
                                    color: "#22c55e",
                                  }}
                                >
                                  true
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
