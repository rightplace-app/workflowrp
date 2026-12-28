import React from "react";
import { DeleteButton } from "./DeleteButton";

export interface RowListProps<T> {
  items: T[];
  renderRow: (
    item: T,
    index: number,
    helpers: { remove: () => void }
  ) => React.ReactNode;
  onAdd?: () => void;
  onRemove?: (index: number) => void;
  addLabel?: string;
  emptyLabel?: string;
  showIndex?: boolean;
  showRemove?: boolean;
  minItems?: number;
  className?: string;
}

export function RowList<T>({
  items,
  renderRow,
  onAdd,
  onRemove,
  addLabel = "Add row",
  emptyLabel = "No entries.",
  showIndex = true,
  showRemove = true,
  minItems = 0,
  className = "",
}: RowListProps<T>) {
  const canRemove = (i: number) =>
    showRemove && !!onRemove && items.length > minItems;

  return (
    <div className={`rpne-row-list ${className}`.trim()}>
      {items.length === 0 && (
        <div className="rpne-row-list__empty">{emptyLabel}</div>
      )}
      {items.map((item, i) => {
        const remove = () => onRemove?.(i);
        return (
          <div className="rpne-row-list__row" key={i}>
            {showIndex && (
              <div className="rpne-row-list__index" aria-hidden>
                [{i}]
              </div>
            )}
            <div className="rpne-row-list__body">
              {renderRow(item, i, { remove })}
            </div>
            {canRemove(i) && (
              <DeleteButton
                onClick={remove}
                ariaLabel={`Remove row ${i + 1}`}
              />
            )}
          </div>
        );
      })}
      {onAdd && (
        <button
          type="button"
          className="rpne-row-list__add"
          onClick={onAdd}
        >
          <span className="rpne-row-list__add-icon" aria-hidden>
            +
          </span>
          <span>{addLabel}</span>
        </button>
      )}
    </div>
  );
}
