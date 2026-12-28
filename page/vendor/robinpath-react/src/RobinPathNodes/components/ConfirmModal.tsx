import React from "react";
import { createPortal } from "react-dom";
import { usePortalContainer } from "../contexts/PortalContext";
import "./ThemeEditor.css";

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  isOpen,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const portalContainer = usePortalContainer();

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return createPortal(
    <div className="comp-rp-confirm__overlay" onClick={onCancel}>
      <div
        className="comp-rp-confirm__content"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="comp-rp-confirm__header">
          <h2 className="comp-rp-confirm__title">{title}</h2>
        </div>
        <div className="comp-rp-confirm__description">{message}</div>
        <div className="comp-rp-confirm__footer">
          <button
            className="comp-rp-confirm__cancel"
            onClick={onCancel}
            type="button"
          >
            {cancelLabel}
          </button>
          <button
            className="comp-rp-confirm__continue"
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
