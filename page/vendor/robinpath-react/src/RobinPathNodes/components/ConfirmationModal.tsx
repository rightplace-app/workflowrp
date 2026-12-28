import React from 'react';

interface ConfirmationModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Confirm button label. Defaults to "Delete" for back-compat with
   *  the original delete-node call site; pass through anywhere the
   *  destructive verb differs (e.g. "Reset", "Reorganize"). */
  confirmLabel?: string;
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen, title, message, onConfirm, onCancel, confirmLabel = "Delete"
}) => {
  const confirmBtnRef = React.useRef<HTMLButtonElement>(null);

  // Escape cancels, Enter confirms. Capture phase + stopPropagation is
  // important: the graph section's global keydown handler binds Enter
  // to "run script", so without capturing here Enter-to-confirm would
  // trigger a run instead of dismissing the dialog.
  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.stopPropagation();
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    // Focus the confirm button so spacebar also works and screen readers
    // announce the danger action.
    confirmBtnRef.current?.focus();
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onCancel, onConfirm]);

  if (!isOpen) return null;

  return (
    <div className="comp-rp-confirmation__overlay" onClick={onCancel}>
      <div className="comp-rp-confirmation__box" onClick={(e) => e.stopPropagation()}>
        <h3 className="comp-rp-confirmation__title">{title}</h3>
        <p className="comp-rp-confirmation__message">{message}</p>
        <div className="comp-rp-confirmation__actions">
          <button className="comp-rp-confirmation__cancel" onClick={onCancel}>Cancel</button>
          <button ref={confirmBtnRef} className="comp-rp-confirmation__confirm" onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
};
