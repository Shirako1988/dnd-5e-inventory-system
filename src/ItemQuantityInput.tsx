import { useState } from "react";
import type { InventoryItem } from "./App";

type Props = {
  item: InventoryItem;
  disabled: boolean;
  className: string;
  onCommit: (baseline: InventoryItem, quantity: number) => void;
};

export default function ItemQuantityInput({ item, disabled, className, onCommit }: Props) {
  const [edit, setEdit] = useState<{ value: string; baseline: InventoryItem } | null>(null);

  return (
    <input
      disabled={disabled}
      className={className}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={`Menge für ${item.name}`}
      title="Beim Verlassen speichern · Esc verwirft"
      value={edit?.value ?? String(item.quantity)}
      onChange={(event) => {
        const value = event.currentTarget.value;
        setEdit((current) => ({ value, baseline: current?.baseline ?? item }));
      }}
      onBlur={() => {
        setEdit(null);
        if (!edit || !/^\d+$/.test(edit.value)) return;
        const quantity = Number(edit.value);
        if (Number.isSafeInteger(quantity) && quantity !== edit.baseline.quantity) {
          onCommit(edit.baseline, quantity);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") setEdit(null);
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
