import React, { useState, useEffect } from "react";
import { PiTreeStructure } from "react-icons/pi";
import { FiMaximize2 } from "react-icons/fi";
import { useAtomValue } from "jotai";
import { reactFlowInstanceAtom } from "../atoms";

interface ZoomControlsProps {
  transformRef: React.RefObject<any>;
  onTransformChange: (ref: any) => void;
  layoutMode: "horizontal" | "vertical";
  onSettingChange: (settings: { layoutMode?: "horizontal" | "vertical" }) => void;
  containerRef?: React.RefObject<HTMLDivElement>;
  nodesContainerRef?: React.RefObject<HTMLDivElement>;
  useReactFlow?: boolean;
}

/**
 * ZoomControls - Zoom in/out, percentage display, fit-to-view, reset, layout toggle.
 * Supports both legacy TransformWrapper and React Flow canvases.
 */
export function ZoomControls({
  transformRef,
  onTransformChange,
  layoutMode,
  onSettingChange,
  containerRef,
  nodesContainerRef,
  useReactFlow: isReactFlow = false,
}: ZoomControlsProps) {
  const rfInstance = useAtomValue(reactFlowInstanceAtom);
  const [zoomPercent, setZoomPercent] = useState(100);

  // Poll zoom level for display
  useEffect(() => {
    const interval = setInterval(() => {
      if (isReactFlow && rfInstance) {
        const viewport = rfInstance.getViewport();
        setZoomPercent(Math.round(viewport.zoom * 100));
      } else if (transformRef.current?.state) {
        setZoomPercent(Math.round(transformRef.current.state.scale * 100));
      }
    }, 200);
    return () => clearInterval(interval);
  }, [transformRef, isReactFlow, rfInstance]);

  const handleZoomIn = () => {
    if (isReactFlow && rfInstance) {
      rfInstance.zoomIn({ duration: 200 });
      return;
    }
    if (!transformRef.current || !containerRef?.current) {
      transformRef.current?.zoomIn();
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    const { positionX, positionY, scale } = transformRef.current.state;
    const newScale = Math.min(scale * 1.2, 3);
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const sc = newScale / scale;
    const newX = cx - (cx - positionX) * sc;
    const newY = cy - (cy - positionY) * sc;
    transformRef.current.setTransform(newX, newY, newScale, 200);
    transformRef.current.state = { positionX: newX, positionY: newY, scale: newScale };
    setTimeout(() => onTransformChange(transformRef.current), 250);
  };

  const handleZoomOut = () => {
    if (isReactFlow && rfInstance) {
      rfInstance.zoomOut({ duration: 200 });
      return;
    }
    if (!transformRef.current || !containerRef?.current) {
      transformRef.current?.zoomOut();
      return;
    }
    const rect = containerRef.current.getBoundingClientRect();
    const { positionX, positionY, scale } = transformRef.current.state;
    const newScale = Math.max(scale * 0.8, 0.4);
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const sc = newScale / scale;
    const newX = cx - (cx - positionX) * sc;
    const newY = cy - (cy - positionY) * sc;
    transformRef.current.setTransform(newX, newY, newScale, 200);
    transformRef.current.state = { positionX: newX, positionY: newY, scale: newScale };
    setTimeout(() => onTransformChange(transformRef.current), 250);
  };

  const handleResetZoom = () => {
    if (isReactFlow && rfInstance) {
      rfInstance.setViewport({ x: 0, y: 0, zoom: 1 }, { duration: 300 });
      return;
    }
    if (!transformRef.current) return;
    transformRef.current.setTransform(0, 0, 1, 300);
    setTimeout(() => {
      if (transformRef.current) {
        transformRef.current.state = { positionX: 0, positionY: 0, scale: 1 };
        onTransformChange(transformRef.current);
      }
    }, 350);
  };

  const handleFitToView = () => {
    if (isReactFlow && rfInstance) {
      rfInstance.fitView({ padding: 0.3, maxZoom: 1.2, duration: 300 });
      return;
    }
    if (!transformRef.current || !nodesContainerRef?.current) {
      handleResetZoom();
      return;
    }
    const wrapper = nodesContainerRef.current.querySelector('.comp-rp-ast-main-nodes-wrapper') as HTMLElement | null;
    if (wrapper && wrapper.children.length > 0) {
      transformRef.current.zoomToElement(wrapper, 1, 300);
      setTimeout(() => onTransformChange(transformRef.current), 350);
    } else {
      transformRef.current.centerView(1, 300);
      setTimeout(() => onTransformChange(transformRef.current), 350);
    }
  };

  const handleToggleLayout = () => {
    const newLayoutMode = layoutMode === "horizontal" ? "vertical" : "horizontal";
    onSettingChange({ layoutMode: newLayoutMode });
    setTimeout(() => {
      handleFitToView();
    }, 200);
  };

  return (
    <div className="comp-rp-ast-zoom-controls">
      <button
        className="comp-rp-ast-zoom-button"
        onClick={handleZoomIn}
        title="Zoom In (Ctrl+=)"
        aria-label="Zoom In"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      {/* Zoom percentage display */}
      <button
        className="comp-rp-ast-zoom-button comp-rp-ast-zoom__percent"
        onClick={handleResetZoom}
        title="Reset to 100% (Ctrl+0)"
        aria-label="Reset Zoom"
      >
        <span>{zoomPercent}%</span>
      </button>

      <button
        className="comp-rp-ast-zoom-button"
        onClick={handleZoomOut}
        title="Zoom Out (Ctrl+-)"
        aria-label="Zoom Out"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M3 8H13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      <button
        className="comp-rp-ast-zoom-button"
        onClick={handleFitToView}
        title="Fit to View (Ctrl+1)"
        aria-label="Fit to View"
      >
        <FiMaximize2 size={14} />
      </button>

      <button
        className={`comp-rp-ast-zoom-button ${layoutMode === "horizontal" ? "active" : ""}`}
        onClick={handleToggleLayout}
        title={layoutMode === "horizontal" ? "Switch to Vertical" : "Switch to Horizontal"}
        aria-label="Toggle Layout"
      >
        <PiTreeStructure size={14} className={`comp-rp-layout-icon ${layoutMode}`} />
      </button>
    </div>
  );
}
