import React from "react";
import { createPortal } from "react-dom";
import { VscChromeClose } from "react-icons/vsc";
import { usePortalContainer } from "../contexts/PortalContext";
import "./ThemeEditor.css";

interface MessageModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  type?: "success" | "error" | "info";
  confirmLabel?: string;
  onConfirm: () => void;
}

export function MessageModal({
  isOpen,
  title,
  message,
  type = "info",
  confirmLabel = "OK",
  onConfirm,
}: MessageModalProps) {
  const portalContainer = usePortalContainer();

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onConfirm();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onConfirm]);

  if (!isOpen) return null;

  return createPortal(
    <div className="comp-rp-message__overlay" onClick={onConfirm}>
      <div
        className="comp-rp-message__content"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="comp-rp-message__header">
          <h2
            className={`comp-rp-message__title comp-rp-message__title-${type}`}
          >
            {title}
          </h2>
          <button
            className="comp-rp-message__close"
            onClick={onConfirm}
            aria-label="Close"
          >
            <VscChromeClose />
          </button>
        </div>
        <div className="comp-rp-message__description">{message}</div>
        <div className="comp-rp-message__footer">
          <button
            className={`comp-rp-message__button comp-rp-message__button-${type}`}
            onClick={onConfirm}
            type="button"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    portalContainer
  );
}
